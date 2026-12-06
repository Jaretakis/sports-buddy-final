import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createShell} from './helpers.mjs';

const clock=Date.parse('2026-12-06T15:00:00Z');
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const feed={fetchedAt:new Date(clock).toISOString(),data:[{
  id:'one',sport_key:'icehockey_nhl',home_team:'Home',away_team:'Away',commence_time:'2026-12-07T20:00:00Z',bookmakers:[{
    key:'draftkings',title:'DraftKings',last_update:'2026-12-06T14:59:00Z',markets:[{key:'h2h',outcomes:[{name:'Home',price:120},{name:'Away',price:-135}]}]
  }]
}]};
async function setup(t,host={}){
  const shell=await createShell({includeOriginals:true,url:'https://test/#nhl',setup(window){
    window.Date.now=()=>clock;
    window.fetch=async()=>({ok:true,json:async()=>({schemaVersion:1,sports:{}})});
    window.SPORTS_BUDDY_HOST={mode:'hosted',ready:true,signedIn:true,requestOdds:async()=>feed,...host};
  }});
  t.after(()=>shell.window.close());
  return {...shell,doc:shell.window.document};
}

test('each sport exposes a recommendations entry while simulation and saved picks remain accessible',async t=>{
  const {api,doc}=await setup(t);
  for(const sport of ['basketball','nhl','mlb','cfb']){
    api.navigate(sport);
    const nav=doc.querySelector('#sport-workspace-nav');
    assert.equal(nav.hidden,false);
    nav.querySelector('[data-advisor-route="recommendations"]').click();
    assert.equal(doc.querySelector('#sports-recommendations').hidden,false);
    const href=route=>nav.querySelector(`[data-advisor-route="${route}"]`).getAttribute('href');
    assert.equal(href('sim'),`#${sport}?view=sim`);
    assert.equal(href('saved'),`#${sport}?view=saved`);
  }
  api.navigate('nfl');
  assert.equal(doc.querySelector('#nfl-recommendations').hidden,false);
  assert.ok(doc.querySelector('[data-nfl-route="recommendations"]'));
});

test('live board filters games, sends one exact question, escapes replies and clears stale account responses',async t=>{
  const calls=[];
  const {api,doc,window}=await setup(t,{requestSportsAnalysis:payload=>new Promise(resolve=>calls.push({payload,resolve}))});
  api.navigate('nhl?view=recommendations');
  await tick();
  assert.match(doc.querySelector('#sports-recommendations').textContent,/Load live prices/);
  doc.querySelector('#advisor-load').click();await tick();
  const game=doc.querySelector('#advisor-game');
  game.value='one';game.dispatchEvent(new window.Event('change',{bubbles:true}));
  doc.querySelector('[data-advisor-quote]').click();
  assert.equal(calls.length,1);
  const rail=doc.querySelector('#sports-analysis');
  const quote=api.getBetting('nhl').rows.find(row=>row.selection===calls[0].payload.selection);
  const result={analysis:{...window.SportsAdvisorCore.analyze({sport:'nhl',row:quote,now:clock}),quote},agent:{status:'unavailable',text:'<img src=x> fixture'}};
  calls[0].resolve(result);await tick();
  assert.match(rail.textContent,/<img src=x> fixture/);
  assert.equal(rail.querySelector('img'),null);
  const suggestion=rail.querySelector('[data-advisor-question]');suggestion.click();suggestion.click();
  assert.equal(calls.length,2);
  assert.equal(calls[1].payload.sport,'nhl');assert.equal(calls[1].payload.eventId,'one');
  assert.equal(calls[1].payload.expectedOdds,quote.odds);
  assert.equal(calls[1].payload.question,suggestion.textContent);
  window.dispatchEvent(new window.Event('sportsbuddy:auth-changed'));
  calls[1].resolve(result);await tick();
  assert.equal(rail.hidden,true);assert.doesNotMatch(rail.textContent,/fixture/);
});

test('copy slip falls back to selected plain text with no generated bookmaker link',async t=>{
  const {api,doc}=await setup(t);
  api.navigate('nhl?view=recommendations');
  doc.querySelector('#advisor-load').click();await tick();
  doc.querySelector('[data-advisor-quote]').click();
  const rail=doc.querySelector('#sports-analysis');
  rail.querySelector('[data-copy-slip]').click();await tick();
  const field=rail.querySelector('[data-slip-text]');
  assert.match(field.value,/Away at Home[\s\S]*Moneyline[\s\S]*DraftKings[\s\S]*Book update[\s\S]*Retrieved/);
  assert.equal(field.selectionEnd,field.value.length);
  assert.equal(rail.querySelector('[data-advisor-book-link]'),null);
});

test('opening a matchup changes the route used to restore a sign-in journey',async t=>{
  const {api,doc,window}=await setup(t);
  api.navigate('mlb?view=sim');
  doc.querySelector('[data-action="matchup"]').click();
  assert.equal(window.location.hash,'#mlb?view=matchup');
});
