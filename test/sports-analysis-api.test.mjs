import {test} from 'node:test';
import assert from 'node:assert/strict';
import '../sports-buddy/src/sports-advisor-core.js';
import {board,forecast,now,selected,updated} from './helpers/nfl-analysis.mjs';
import {createUserHandler} from '../supabase/functions/bracket-api/user-handler.js';
import {createSportsAnalysisService} from '../supabase/functions/bracket-api/sports-analysis-service.js';
import {createNFLAgent} from '../supabase/functions/bracket-api/nfl-agent.js';

const exact={...selected,sport:'nfl',expectedOdds:110,expectedUpdated:updated};
const request=(body=exact,token='fixture')=>new Request('https://test/api/sports/analysis',{
  method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)
});
const handler=(options={})=>createUserHandler({
  authenticate:async token=>token==='fixture'?{id:'user'}:null,repositoryFor(){throw Error('Unexpected bracket access');},commit:'fixture',
  sportsAnalysisService:createSportsAnalysisService({loadQuotes:async()=>board(),loadModels:async()=>({nfl:forecast}),clock:()=>now,...options})
});

test('sports analysis rejects unauthenticated and untrusted input before loading prices',async()=>{
  const run=handler({loadQuotes:()=>assert.fail('Unexpected quote load')});
  assert.equal((await run(request(exact,'unknown'))).status,401);
  for(const body of [{...exact,sport:'soccer'},{...exact,sport:'constructor'},{...exact,probability:.8},{...exact,bookKey:''},
    {...exact,expectedOdds:undefined},{...exact,expectedUpdated:undefined},{...exact,question:'x'.repeat(601)}]){
    assert.equal((await run(request(body))).status,400);
  }
});

test('sports analysis binds the provider sport, exact selected offer and server-only estimate',async()=>{
  const run=handler({loadQuotes:async(user,{sport})=>{assert.equal(user,'user');assert.ok(['nhl','nfl'].includes(sport));return board();}});
  const {analysis}=await (await run(request())).json();
  assert.equal(analysis.verdict,'potential-value');
  assert.equal(analysis.quote.odds,110);
  assert.equal(analysis.metrics.unconditionalProbability,.58);
  for(const patch of [{sport:'nhl'},{eventId:'different'},{selection:'Green Bay Packers'},{expectedOdds:120},
    {expectedUpdated:'2026-12-06T14:58:00Z'},{bookKey:'fanduel'},{market:'spreads',line:3.5}]){
    const result=await (await run(request({...exact,...patch}))).json();
    assert.equal(result.analysis.verdict,'unavailable');
    assert.equal(result.analysis.metrics,null);
  }
});

test('quota failure returns the verified assessment without leaking its error',async()=>{
  const run=handler({reserveBudget:async()=>false,explain:async({analysis,question,reserveCall})=>{
    assert.equal(question,'Why this pick?');assert.equal(analysis.quote.selection,exact.selection);
    assert.equal(await reserveCall(),false);throw Error('private quota service details');
  }});
  const result=await (await run(request({...exact,question:'Why this pick?'}))).json();
  assert.equal(result.analysis.verdict,'potential-value');
  assert.equal(result.agent.status,'unavailable');
  assert.match(result.agent.text,/limit/i);
  assert.doesNotMatch(JSON.stringify(result),/private quota/);
});

test('other-sport analysis offers scoped evidence and withholds an unverified book rule',async()=>{
  const input=board();
  const event=input.data[0];event.sport_key='icehockey_nhl';
  event.bookmakers[0].key='fanduel';
  const offer={...exact,sport:'nhl',bookKey:'fanduel'};
  const cutoff='2026-12-04T00:00:00Z';
  const model={sport:'nhl',meta:{version:'fixture',selectedModel:'goal-rate',generatedAt:'2026-12-06T12:00:00Z',
    dataThrough:cutoff,sourceFetchedAt:'2026-12-06T10:00:00Z',resultLagHours:24,maxTeamAgeDays:20,minimumTeamGames:5,refreshStatus:'complete'},
    teams:{home:{name:event.home_team,off:3.2,def:3,games:20,lastPlayed:cutoff},away:{name:event.away_team,off:2.8,def:3,games:20,lastPlayed:cutoff}},
    parameters:{kind:'poisson',mean:3,homeAdvantage:.2,blend:1,tieHomeShare:.5},fixtures:[{id:'fixture',homeId:'home',awayId:'away',start:event.commence_time,neutral:false}],
    quality:{comparison:'outperformed-references'}};
  let rounds=0;
  const item={type:'function_call',name:'get_selection_analysis',call_id:'fixture',arguments:JSON.stringify({eventId:offer.eventId})};
  const explain=createNFLAgent({apiKey:'fixture',model:'fixture',fetcher:async(_url,options)=>{
    rounds++;
    if(rounds===1)return Response.json({status:'completed',usage:{output_tokens:100},output:[item]});
    const call=JSON.parse(options.body).input.find(v=>v.type==='function_call_output');
    const quant=JSON.parse(call.output);
    assert.equal(quant.sport,'nhl');assert.equal(quant.quote.eventId,offer.eventId);
    assert.ok(quant.metrics);assert.ok(quant.evidence.ev);assert.equal(quant.evidence.settlement,undefined);
    const reply={type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify({evidenceIds:['settlement']})}]};
    return Response.json({status:'completed',usage:{output_tokens:100},output:[reply]});
  }});
  const run=handler({loadQuotes:async()=>input,loadModels:async()=>({schemaVersion:1,sports:{nhl:model}}),explain,reserveBudget:async()=>true});
  const result=await (await run(request(offer))).json();
  assert.equal(rounds,2);assert.equal(result.analysis.verdict,'exploratory');
  assert.equal(result.agent.status,'unavailable');assert.deepEqual(result.agent.evidenceIds,[]);
  input.data.push({...event,completed:true,bookmakers:[]});
  const finished=await (await run(request(offer))).json();
  assert.equal(finished.analysis.metrics,null);assert.equal(rounds,2);
});
