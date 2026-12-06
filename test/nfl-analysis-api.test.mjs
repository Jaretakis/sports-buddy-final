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

test('raw provider scores, event state, and conflicting settlement metadata block analysis after cache sanitization',async t=>{
  const {createOddsService}=await import('../supabase/functions/bracket-api/odds-service.js');
  for(const [kind,patch] of Object.entries({
    completed:e=>e.completed=true,
    scored:e=>e.scores=[{name:home,score:'0'}],
    homeScore:e=>e.homeScore=0,
    away_score:e=>e.away_score=0,
    live:e=>e.state='in',
    postponed:e=>e.status='postponed',
    nestedStatus:e=>e.status={type:{state:'post',completed:true}},
    marketRule:e=>e.bookmakers[0].markets[0].settlementRuleId='a-different-rule',
    bookExpiry:e=>e.bookmakers[0].settlementExpiresAt='2026-01-01T00:00:00Z',
    outcomeCheck:e=>e.bookmakers[0].markets[0].outcomes[0].settlementCheckedAt='2026-02-01T00:00:00Z'
  }))await t.test(kind,async()=>{
    const b=board();patch(b.data[0]);
    let cached,networkCalls=0,agentCalls=0;
    const odds=createOddsService({apiKey:'fixture',now:()=>now,fetcher:async()=>{networkCalls++;return Response.json(b.data);},
      repository:{reserve:async()=>cached??{status:'leased',leaseId:'lease'},complete:async(_key,_lease,data,fetchedAt)=>{cached={status:'cached',data,fetchedAt};},release:async()=>{}}});
    const protectedBoard=id=>odds.query(id,new URLSearchParams({sport:'nfl'}));
    for(const loadQuotes of [async()=>b,protectedBoard,protectedBoard]){
      const {analysis}=await (await handler({loadQuotes,explain:async()=>{agentCalls++;}})(request())).json();
      assert.equal(analysis.verdict,'unavailable');assert.equal(analysis.metrics,null);
    }
    assert.equal(networkCalls,1);assert.equal(agentCalls,0);
  });
});

test('a second observed result for the event blocks its open quotes even when that result has no priced markets',async()=>{
  const b=board();b.data.push({...b.data[0],completed:true,bookmakers:[]});
  const {analysis}=await (await handler({loadQuotes:async()=>b})(request())).json();assert.equal(analysis.verdict,'unavailable');
});
