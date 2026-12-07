import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {createOddsService} from '../supabase/functions/bracket-api/odds-service.js';

const migrations=['202610270003_odds_cache.sql','202612060001_nfl_agent_budget.sql','202612070001_odds_budget_per_user.sql','202612070002_odds_refund_and_agent_cap.sql']
  .map(name=>new URL(`../supabase/migrations/${name}`,import.meta.url));
const users=Array.from({length:6},(_,i)=>`${String(i+1).padStart(8,'0')}-1111-4111-8111-${String(i+1).padStart(12,'0')}`);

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
  const call=(sql,args)=>asRole('service_role',async()=>(await db.query(`select ${sql} as result`,args)).rows[0].result);
  const spent=async()=>(await db.query('select coalesce(sum(credits),0)::int as n from public.odds_credit_reservations')).rows[0].n;
  return {db,asRole,call,spent};
}

test('a refund gives the credit back once, only while the lease is held',async()=>{
  const {db,asRole,call,spent}=await setup();
  try{
    const board=await call('public.reserve_odds_request($1,$2,$3)',[users[0],'board:nfl:all',3]);
    assert.equal(board.status,'leased');
    assert.equal(await spent(),3);
    assert.equal(await call('public.refund_odds_request($1,$2)',['board:nfl:all',board.leaseId]),true);
    assert.equal(await spent(),0);
    assert.equal(await call('public.refund_odds_request($1,$2)',['board:nfl:all',board.leaseId]),false,'a second refund does nothing');
    // The refunded account can reserve its full allowance again.
    assert.equal((await call('public.reserve_odds_request($1,$2,$3)',[users[0],'board:nfl:all',3])).status,'leased');
    assert.equal((await call('public.reserve_odds_request($1,$2,$3)',[users[0],'board:nhl:all',3])).status,'leased');
    // A plain release keeps the credit; a refund after it finds no lease and changes nothing.
    const kept=await call('public.reserve_odds_request($1,$2,$3)',[users[1],'board:mlb:all',3]);
    await call('public.release_odds_lease($1,$2)',['board:mlb:all',kept.leaseId]);
    assert.equal(await call('public.refund_odds_request($1,$2)',['board:mlb:all',kept.leaseId]),false);
    assert.equal(await spent(),9);
    for(const role of ['anon','authenticated'])await assert.rejects(()=>asRole(role,()=>db.query('select public.refund_odds_request($1,$2)',['board:nfl:all',board.leaseId])));
  }finally{await db.close();}
});

test('each account may make at most 30 explanation calls a day',async t=>{
  const now=new Date(),hourIntoDay=(now-Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()))/36e5;
  if(hourIntoDay<1.1){t.skip('in the first UTC hour every call today is also inside the hourly window');return;}
  const {db,call}=await setup();
  try{
    // 30 calls earlier today but more than an hour ago, so only the daily cap can refuse the next one.
    // The table is closed even to service_role, so seed it as the owner.
    await db.query(`insert into public.nfl_agent_calls(user_id,reserved_at)
      select $1::uuid,d+(e-d)*i/30.0 from generate_series(0,29) as i,
        (select date_trunc('day',clock_timestamp() at time zone 'UTC') at time zone 'UTC' as d,
                clock_timestamp()-interval '65 minutes' as e) as bounds`,[users[2]]);
    assert.equal(await call('public.reserve_nfl_agent_call($1)',[users[2]]),false);
    assert.equal(await call('public.reserve_nfl_agent_call($1)',[users[3]]),true,'another account is unaffected');
  }finally{await db.close();}
});

function serviceWith(fetcher){
  const calls=[];
  const repository={
    reserve:async()=>({status:'leased',leaseId:'lease'}),
    complete:async()=>{calls.push('complete');},
    release:async()=>{calls.push('release');},
    refund:async()=>{calls.push('refund');},
  };
  return {calls,service:createOddsService({apiKey:'test-key',repository,fetcher})};
}
const board=()=>new URLSearchParams({sport:'nfl'});

test('the odds service refunds only when the provider certainly did not charge',async()=>{
  for(const [label,fetcher,expected] of [
    ['an error answer',async()=>new Response('{}',{status:500}),'refund'],
    ['a connection failure',async()=>{throw new TypeError('network');},'refund'],
    ['an invalid successful answer',async()=>new Response('{"not":"a board"}',{status:200}),'release'],
    // Stands in for the 12-second timeout: the request's own signal reports that it was aborted.
    ['a timeout',async(_url,{signal})=>{Object.defineProperty(signal,'aborted',{value:true});throw new DOMException('aborted','AbortError');},'release'],
  ]){
    const {calls,service}=serviceWith(fetcher);
    await assert.rejects(()=>service.query(users[0],board()),error=>error.status===503,label);
    assert.deepEqual(calls,[expected],label);
  }
  const {calls,service}=serviceWith(async()=>new Response('[]',{status:200}));
  assert.deepEqual((await service.query(users[0],board())).data,[]);
  assert.deepEqual(calls,['complete'],'a successful fetch is neither refunded nor released');
});
