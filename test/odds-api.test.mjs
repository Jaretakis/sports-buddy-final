import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createUserHandler} from '../supabase/functions/bracket-api/user-handler.js';

const userId='11111111-1111-4111-8111-111111111111';
function makeHandler({oddsService,repositoryFor=()=>({})}={}){
  return createUserHandler({
    commit:'a'.repeat(40),
    authenticate:async token=>token==='valid'?{id:userId}:null,
    repositoryFor,
    oddsService,
  });
}
function request(url,token='valid'){
  return new Request('https://backend.example'+url,{headers:token?{Authorization:`Bearer ${token}`}:undefined});
}

test('anonymous odds requests are rejected before repository creation',async()=>{
  let repositories=0;
  const response=await makeHandler({repositoryFor:()=>{repositories++;return {};}})(request('/api/odds',null));
  assert.equal(response.status,401);
  assert.equal(repositories,0);
});

test('authenticated odds requests pass verified user and URL parameters to the odds service',async()=>{
  let call;
  const response=await makeHandler({
    repositoryFor:()=>{throw new Error('odds route should not create the bracket repository');},
    oddsService:{query:async(...args)=>{call=args;return {data:[],fetchedAt:'2026-10-27T12:00:00.000Z',cached:true};}},
  })(request('/api/odds?sport=nfl&market=h2h'));
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{data:[],fetchedAt:'2026-10-27T12:00:00.000Z',cached:true});
  assert.equal(call[0],userId);
  assert.equal(call[1].get('sport'),'nfl');
  assert.equal(call[1].get('market'),'h2h');
});

test('missing odds service is reported as unavailable',async()=>{
  const response=await makeHandler()(request('/api/odds?sport=nfl'));
  assert.equal(response.status,503);
  assert.match((await response.json()).error.message,/unavailable/i);
});
