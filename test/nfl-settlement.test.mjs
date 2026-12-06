import {test} from 'node:test';
import assert from 'node:assert/strict';
import '../sports-buddy/src/market-core.js';
import '../sports-buddy/src/nfl-settlement.js';
import {board,outcomes,now} from './helpers/nfl-analysis.mjs';
function parse(b=board()){return globalThis.OddsCore.fromOddsApi(b.data,{sport:'nfl',fetchedAt:b.fetchedAt,now}).rows;}
const apply=(rows,at=now)=>globalThis.NFLSettlement.applyPolicies(rows,at);
test('verified DraftKings rule is scoped to complete standard raw NFL markets and its review interval',()=>{
  const rows=parse();assert.ok(apply(rows).every(r=>r.tieSettlement==='push'&&r.settlementSource&&r.settlementRuleId));
  assert.ok(rows.every(r=>!r.tieSettlement));
  const b=board();b.data[0].sport_key='basketball_nba';
  for(const bad of [parse(b),parse(board([...outcomes,{name:'Draw',price:0}])),parse(board([...outcomes,{name:'Draw',description:'third',price:120}])),
    parse(board([{...outcomes[0],point:0},outcomes[1]])),parse(board([outcomes[0]])),parse(board([outcomes[0],outcomes[0]])),
    rows.map(r=>({...r,market:'spreads'})),rows.map(r=>({...r,source:'other'})),rows.map(r=>({...r,sport:'mlb'})),rows.map(r=>({...r,bookKey:'fanduel'})),
    rows.map(r=>({...r,standardTwoTeamMoneyline:undefined})),rows.map(r=>({...r,participant:'player'})),rows.map(r=>({...r,home:'Unknown'}))])
    assert.ok(apply(bad).every(r=>!r.tieSettlement));
  const conflicting=[rows[0],{...rows[1],tieSettlement:'loss'}];assert.deepEqual(apply(conflicting),conflicting);
  for(const at of ['2026-12-05T23:59:59Z','2027-01-05T00:00:00Z'])assert.deepEqual(apply(rows,Date.parse(at)),rows);
});

test('the protected odds-service boundary preserves the raw NFL market scope and conflicts',async()=>{
  const {createOddsService}=await import('../supabase/functions/bracket-api/odds-service.js');
  for(const kind of ['valid','wrong-sport','conflict','other-rule','nonstandard']){
    const b=board();const event=b.data[0],market=event.bookmakers[0].markets[0];
    if(kind==='wrong-sport')event.sport_key='other';
    if(kind==='conflict')market.outcomes[1].tieSettlement='loss';
    if(kind==='other-rule')market.settlementSource='https://example.org/other-rule';
    if(kind==='nonstandard')market.outcomes[1].point=0;
    const odds=createOddsService({apiKey:'fixture',now:()=>now,fetcher:async()=>Response.json(b.data),
      repository:{reserve:async()=>({status:'leased',leaseId:'lease'}),complete:async()=>{},release:async()=>{}}});
    const payload=await odds.query('u',new URLSearchParams({sport:'nfl'}));
    assert.equal(apply(parse(payload)).every(r=>r.tieSettlement==='push'),kind==='valid',kind);
  }
});