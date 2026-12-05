import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOddsRepository} from '../supabase/functions/bracket-api/odds-repository.js';

test('odds repository maps private cache and quota operations to the service RPCs',async()=>{
  const calls=[];
  const repository=createOddsRepository({rpc:async(name,args)=>{calls.push([name,args]);return {data:{status:'ok'},error:null};}});
  const result=await repository.reserve('user-id','board:nfl:all',3);
  await repository.complete('board:nfl:all','lease-id',[], '2026-10-27T12:00:00.000Z');
  await repository.release('board:nfl:all','lease-id');
  assert.equal(result.status,'ok');
  assert.deepEqual(calls,[
    ['reserve_odds_request',{p_user_id:'user-id',p_cache_key:'board:nfl:all',p_credit_cost:3}],
    ['complete_odds_request',{p_cache_key:'board:nfl:all',p_lease_id:'lease-id',p_data:[],p_fetched_at:'2026-10-27T12:00:00.000Z'}],
    ['release_odds_lease',{p_cache_key:'board:nfl:all',p_lease_id:'lease-id'}],
  ]);
});

test('odds repository hides database error details',async()=>{
  const repository=createOddsRepository({rpc:async()=>({data:null,error:{message:'private credential detail'}})});
  await assert.rejects(()=>repository.reserve('user-id','board:nfl:all',3),error=>{
    assert.equal(error.message,'Odds storage is unavailable.');
    return true;
  });
});
