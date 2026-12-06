import {test} from 'node:test';
import assert from 'node:assert/strict';
import {board,forecast,handler,request,selected,home,away,now,updated} from './helpers/nfl-analysis.mjs';
test('analysis route authorizes, bounds and strictly validates requests before loading a provider',async()=>{
  let loads=0;const h=handler({loadQuotes:async()=>{loads++;return board();}});
  assert.equal((await h(request(selected,'anonymous'))).status,401);
  assert.equal((await h(request(selected,'valid','GET'))).status,405);
  for(const body of [{...selected,win:.99},{...selected,tieSettlement:'push'},{...selected,userId:'x'},null,[],{...selected,market:{}},{...selected,question:'x'.repeat(601)}])
    assert.equal((await h(request(body))).status,400);
  assert.equal((await h(request({...selected,question:'x'.repeat(6000)}))).status,413);
  assert.equal((await handler({},true)(request())).status,503);assert.equal(loads,0);
});
test('real route computes the exact authoritative side, model, price and settlement evidence',async()=>{
  const h=handler({loadQuotes:async(id)=>{assert.equal(id,'private-account-id');return board();}});
  for(const [selection,odds,verdict] of [[home,110,'potential-value'],[away,-120,'no-edge']]){
    const response=await h(request({...selected,selection,expectedOdds:odds,expectedUpdated:updated}));assert.equal(response.status,200);
    const {analysis,agent}=await response.json();assert.equal(analysis.verdict,verdict);assert.equal(analysis.quote.odds,odds);assert.equal(analysis.quote.selection,selection);
    assert.match(analysis.quote.settlementSource,/draftkings\.com/);assert.equal(analysis.metrics.recommendedStake,null);assert.equal(agent.status,'unconfigured');
  }
});
test('missing, changed, ambiguous or unsupported selections never call inference',async()=>{
  let explanations=0;const opts={explain:()=>{explanations++;},reserveBudget:async()=>true};
  for(const where of [{eventId:'other'},{selection:'Other team'},{bookKey:'fanduel'},{expectedOdds:-160},{expectedUpdated:'2026-12-06T14:50:00Z'},{market:'spreads',line:3.5},{market:'player_pass_yds',selection:'Over',participant:'Someone',line:200.5}]){
    const {analysis}=await (await handler(opts)(request({...selected,...where}))).json();assert.equal(analysis.verdict,'unavailable');assert.equal(analysis.metrics,null);
  }
  const b=board();b.data[0].bookmakers.push({...b.data[0].bookmakers[0],key:'fanduel',title:'FanDuel'});
  const {bookKey,...noBook}=selected;
  assert.equal((await (await handler({...opts,loadQuotes:async()=>b})(request(noBook))).json()).analysis.verdict,'unavailable');
  for(const missing of [{loadQuotes:async()=>{throw Error('provider secret');}},{loadForecasts:async()=>({...forecast,games:[]})},{clock:()=>now+16*60*1000}]){
    const result=await (await handler({...opts,...missing})(request())).json();assert.equal(result.analysis.verdict,'unavailable');assert.doesNotMatch(JSON.stringify(result),/provider secret/);
  }
  assert.equal(explanations,0);
});
