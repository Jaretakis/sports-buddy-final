import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';

const migration=new URL('../supabase/migrations/202610270003_odds_cache.sql',import.meta.url);
const users=Array.from({length:14},(_,i)=>`${String(i+1).padStart(8,'0')}-1111-4111-8111-${String(i+1).padStart(12,'0')}`);

test('odds cache and quota RPC are service-role only and enforce atomic budgets and cache-hit rate limits',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;
      insert into auth.users values ${users.map(id=>`('${id}')`).join(',')};`);
    await db.exec(await readFile(migration,'utf8'));
    const asRole=async(role,fn)=>{
      await db.exec('begin;');
      try{await db.exec(`set local role ${role}`);const result=await fn();await db.exec('commit');return result;}
      catch(error){await db.exec('rollback');throw error;}
    };
    for(const table of ['odds_cache','odds_requests','odds_credit_reservations','odds_cache_leases']){
      for(const role of ['anon','authenticated'])await assert.rejects(()=>asRole(role,()=>db.query(`select * from public.${table}`)));
    }
    for(const role of ['anon','authenticated'])await assert.rejects(()=>asRole(role,()=>db.query("select public.reserve_odds_request($1,'board:nfl:all',3)",[users[0]])));
    const reserved=async(user,key,cost)=>asRole('service_role',async()=>{
      const result=await db.query('select public.reserve_odds_request($1,$2,$3) as result',[user,key,cost]);
      return result.rows[0].result;
    });
    const first=await reserved(users[0],'board:nfl:all',3);
    assert.equal(first.status,'leased');
    const concurrent=await Promise.all([
      reserved(users[1],'prop:nfl:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:player_pass_yds',1),
      reserved(users[2],'prop:nfl:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:player_pass_yds',1),
    ]);
    assert.equal(concurrent.filter(value=>value.status==='leased').length,1);
    assert.equal(concurrent.filter(value=>value.status==='pending').length,1);
    const lease=concurrent.find(value=>value.status==='leased');
    await asRole('service_role',()=>db.query('select public.complete_odds_request($1::text,$2::uuid,$3::jsonb,$4::timestamptz)',[
      'prop:nfl:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:player_pass_yds',lease.leaseId,'{"ok":true}',new Date().toISOString(),
    ]));
    const hit=await reserved(users[3],'prop:nfl:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:player_pass_yds',1);
    assert.equal(hit.status,'cached');
    assert.equal(hit.data.ok,true);
    assert.ok(hit.fetchedAt);
    const hotUser=users[4];
    for(let i=0;i<9;i++)assert.equal((await reserved(hotUser,'prop:nfl:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:player_pass_yds',1)).status,'cached');
    assert.equal((await reserved(hotUser,'prop:nfl:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:player_pass_yds',1)).status,'cached');
    assert.equal((await reserved(hotUser,'prop:nfl:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:player_pass_yds',1)).status,'rate_limited');
    const quotaUsers=users.slice(5);
    const allowed=[];
    for(let i=0;i<8;i++)allowed.push(await reserved(quotaUsers[i%quotaUsers.length],`prop:nfl:${(i+1).toString(16).padStart(32,'0')}:player_pass_yds`,1));
    assert.equal(allowed.filter(value=>value.status==='leased').length,8);
    assert.equal((await reserved(quotaUsers[0],'prop:nfl:ffffffffffffffffffffffffffffffff:player_pass_yds',1)).status,'budget_exceeded');
    await asRole('service_role',()=>db.query(`insert into public.odds_credit_reservations(cache_key,credits,reserved_at)
      select 'monthly-seed-'||i,3,(date_trunc('month',clock_timestamp() at time zone 'UTC') at time zone 'UTC')+interval '1 day'
      from generate_series(1,150) as i`));
    assert.equal((await reserved(quotaUsers[1],'prop:nfl:eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee:player_pass_yds',1)).status,'budget_exceeded');
    await asRole('service_role',()=>db.query(`update public.odds_cache_leases set lease_until=clock_timestamp()-interval '1 second'
      where cache_key='board:nfl:all' and lease_id=$1`,[first.leaseId]));
    await assert.rejects(()=>asRole('service_role',()=>db.query(
      'select public.complete_odds_request($1::text,$2::uuid,$3::jsonb,$4::timestamptz)',
      ['board:nfl:all',first.leaseId,'[]',new Date().toISOString()],
    )));
  }finally{await db.close();}
});
