import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';

const migrations=['202610270003_odds_cache.sql','202612070001_odds_budget_per_user.sql']
  .map(name=>new URL(`../supabase/migrations/${name}`,import.meta.url));
const users=Array.from({length:6},(_,i)=>`${String(i+1).padStart(8,'0')}-1111-4111-8111-${String(i+1).padStart(12,'0')}`);
const known='a'.repeat(32),madeUp='b'.repeat(32);

async function setup(){
  const db=new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;
    insert into auth.users values ${users.map(id=>`('${id}')`).join(',')};`);
  for(const migration of migrations)await db.exec(await readFile(migration,'utf8'));
  const asRole=async(role,fn)=>{
    await db.exec('begin;');
    try{await db.exec(`set local role ${role}`);const result=await fn();await db.exec('commit');return result;}
    catch(error){await db.exec('rollback');throw error;}
  };
  const reserve=(user,key,cost)=>asRole('service_role',async()=>
    (await db.query('select public.reserve_odds_request($1,$2,$3) as result',[user,key,cost])).rows[0].result);
  const complete=(key,leaseId,data)=>asRole('service_role',()=>db.query(
    'select public.complete_odds_request($1::text,$2::uuid,$3::jsonb,$4::timestamptz)',[key,leaseId,JSON.stringify(data),new Date().toISOString()]));
  return {db,asRole,reserve,complete};
}

test('a prop request must name an event from a loaded board for that sport',async()=>{
  const {db,reserve,complete}=await setup();
  try{
    assert.equal((await reserve(users[0],`prop:nfl:${known}:player_pass_yds`,1)).status,'unknown_event');
    const board=await reserve(users[0],'board:nfl:all',3);
    assert.equal(board.status,'leased');
    await complete('board:nfl:all',board.leaseId,[{id:known.toUpperCase(),home_team:'A',away_team:'B',bookmakers:[]}]);
    assert.equal((await reserve(users[1],`prop:nfl:${madeUp}:player_pass_yds`,1)).status,'unknown_event');
    assert.equal((await reserve(users[1],`prop:nhl:${known}:player_points`,1)).status,'unknown_event','another sport\'s board does not count');
    assert.equal((await reserve(users[1],`prop:nfl:${known}:player_pass_yds`,1)).status,'leased');
    const {rows}=await db.query('select coalesce(sum(credits),0)::int as spent from public.odds_credit_reservations');
    assert.equal(rows[0].spent,4,'refused props reserve no credits');
  }finally{await db.close();}
});

test('each account may reserve at most 6 credits a day, and cache hits stay free',async()=>{
  const {db,reserve,complete}=await setup();
  try{
    const nfl=await reserve(users[2],'board:nfl:all',3);
    await complete('board:nfl:all',nfl.leaseId,[{id:known,home_team:'A',away_team:'B',bookmakers:[]}]);
    assert.equal((await reserve(users[2],'board:nhl:all',3)).status,'leased');
    assert.equal((await reserve(users[2],'board:mlb:all',3)).status,'user_budget_exceeded');
    assert.equal((await reserve(users[2],`prop:nfl:${known}:player_pass_yds`,1)).status,'user_budget_exceeded');
    assert.equal((await reserve(users[2],'board:nfl:all',3)).status,'cached');
    assert.equal((await reserve(users[3],'board:mlb:all',3)).status,'leased','another account keeps its own allowance');
    assert.equal((await reserve(users[4],'board:cfb:all',3)).status,'leased','12 shared credits are allowed');
    assert.equal((await reserve(users[5],'board:basketball:all',3)).status,'budget_exceeded','the shared 12-credit cap still applies');
  }finally{await db.close();}
});

test('the replaced function stays service-role only',async()=>{
  const {db,asRole}=await setup();
  try{
    for(const role of ['anon','authenticated'])await assert.rejects(()=>asRole(role,()=>db.query("select public.reserve_odds_request($1,'board:nfl:all',3)",[users[0]])));
    for(const role of ['anon','authenticated'])await assert.rejects(()=>asRole(role,()=>db.query('select * from public.odds_credit_reservations')));
  }finally{await db.close();}
});

test('the odds service explains the new refusals without contacting the provider',async()=>{
  const {createOddsService}=await import('../supabase/functions/bracket-api/odds-service.js');
  for(const [status,code,text] of [['user_budget_exceeded',429,/your account/],['unknown_event',400,/Load this sport/]]){
    let fetched=false;
    const service=createOddsService({apiKey:'test-key',fetcher:async()=>{fetched=true;},repository:{reserve:async()=>({status})}});
    await assert.rejects(()=>service.query(users[0],new URLSearchParams({sport:'nfl',eventId:known,market:'player_pass_yds'})),
      error=>error.status===code&&text.test(error.message));
    assert.equal(fetched,false);
  }
});
