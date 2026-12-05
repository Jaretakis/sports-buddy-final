import test from 'node:test';
import assert from 'node:assert/strict';
import {createShell} from './helpers.mjs';

test('hosted workspace hides provider key entry and uses authenticated backend odds',async t=>{
  const {window,api}=await createShell();t.after(()=>window.close());
  let calls=0;
  window.SPORTS_BUDDY_HOST={mode:'hosted',ready:true,signedIn:true,requestOdds:async params=>{
    calls++;assert.deepEqual(JSON.parse(JSON.stringify(params)),{sport:'mlb'});
    return {data:[],fetchedAt:'2026-10-27T15:00:00Z',cached:true};
  }};
  window.fetch=async()=>{throw Error('Hosted odds must not use direct provider fetch.');};
  api.showBetting('mlb');api.getBetting('mlb').tab='props';api.render();
  assert.equal(window.document.getElementById('odds-api-key'),null);
  assert.equal(window.document.querySelector('[data-bet-action="api-games"]').disabled,false);
  await api.refreshBetting('api-games');
  assert.equal(calls,1);
  assert.equal(api.getBetting('mlb').fetched,'2026-10-27T15:00:00Z');
  assert.match(api.getBetting('mlb').provider,/cached/i);
});

test('hosted signed-out view offers Google login instead of a provider key',async t=>{
  const {window,api}=await createShell();t.after(()=>window.close());
  window.SPORTS_BUDDY_HOST={mode:'hosted',ready:true,signedIn:false};
  api.showBetting('mlb');api.getBetting('mlb').tab='props';api.render();
  assert.equal(window.document.getElementById('odds-api-key'),null);
  assert.equal(window.document.querySelector('.api-connection a').getAttribute('href'),'/login');
});
