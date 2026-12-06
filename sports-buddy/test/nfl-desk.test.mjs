import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {JSDOM} from 'jsdom';

const source = await readFile(new URL('../src/nfl-desk.js', import.meta.url), 'utf8').catch(()=>null);
const realData=JSON.parse(await readFile(new URL('../apps/nfl/data/winner-data.json',import.meta.url),'utf8'));
const realHistory=JSON.parse(await readFile(new URL('../apps/nfl/data/winner-history.json',import.meta.url),'utf8'));
function desk() {
  const context = {window: {}, Date, structuredClone, console};
  vm.createContext(context);
  vm.runInContext(source ?? '', context);
  return context.window.NFLDesk;
}
const now = Date.parse('2026-10-28T12:00:00Z');
const game = (id, kickoff, state='pre') => ({id, home:'GB', away:'CAR', kickoff, state, homeWin:.594, awayWin:.396, tie:.01, projectedHomeScore:21.7, projectedAwayScore:22.4, knownAt:'2026-10-28T10:00:00Z', modelVersion:'winner-v1-test', dataThrough:'2026-10-26'});
const quote = (side, odds=-110, updated='2026-10-28T11:55:00Z', tweaks={}) => ({eventId:'evt-1', sport:'nfl', market:'h2h', marketOutcomeCount:2, selection:side, home:'Green Bay Packers', away:'Carolina Panthers', start:'2026-10-30T00:15:00Z', state:'pre', book:'Book A', bookKey:'book-a', odds, updated, timestampKind:'retrieved', ...tweaks});

test('published prospective monitor is visible and malformed nested values fail validation',()=>{
  const d=desk(), data=structuredClone(realData);
  assert.equal(data.evaluation.prospectiveMonitor.state,'insufficient');
  assert.match(d.evaluationView(data.evaluation),/Prospective monitoring/);
  for(const mutate of [m=>m.state='<img>',m=>m.minimum='100',m=>m.reference.brier='bad',m=>m.reference.brier=2,m=>m.reference.games='bad',m=>m.dataThrough='bad',m=>m.brier=-1]){
    const bad=structuredClone(data);mutate(bad.evaluation.prospectiveMonitor);assert.throws(()=>d.validateArtifacts(bad,realHistory,Date.now()));
  }
});

test('matchup includes Compare prices navigation without loading odds',async t=>{
  const dom=new JSDOM('<div id="desk"></div>',{url:'https://example.test/'}),win=dom.window;
  const clock=Date.parse('2026-12-08T12:00:00Z');
  class FixtureDate extends Date {constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}}
  win.Date=FixtureDate;win.SPORTS_BUDDY_DATA={teamCatalog:[]};
  vm.runInContext(source,vm.createContext({window:win,Date:FixtureDate,structuredClone,console}));
  const data=structuredClone(realData);data.games=[{...game('future','2026-12-09T18:00:00Z'),homeScore:null,awayScore:null}];
  let requests=0;const instance=win.NFLDesk.mount(win.document.querySelector('#desk'),{timeZone:'UTC',fetch:async()=>({ok:true,json:async()=>requests++===0?data:realHistory})});
  t.after(()=>{instance.dispose();win.close();});instance.open();await new Promise(resolve=>setTimeout(resolve,0));
  const link=win.document.querySelector('[data-original-view="betting"]');assert.equal(link?.textContent,'Compare prices');link.click();assert.equal(requests,2);
});

test('groups only local-date games into Today and the nearest future date into Next', () => {
  const groups = desk().groupGames([game('today','2026-10-28T20:00:00Z'), game('next-a','2026-10-30T18:15:00Z'), game('next-b','2026-10-30T23:00:00Z'), game('later','2026-11-02T18:00:00Z'), {...game('score-final','2026-10-28T01:00:00Z'),homeScore:20,awayScore:17}, game('final','2026-10-28T01:00:00Z','post')], now, 'America/Detroit');
  assert.deepEqual(Array.from(groups.today, g=>g.id), ['today']);
  assert.deepEqual(Array.from(groups.next, g=>g.id), ['next-a','next-b']);
});

test('offseason has explicit empty groups and finals never leak into upcoming', () => {
  const groups = desk().groupGames([game('old','2026-10-27T00:00:00Z','post')], now, 'America/Detroit');
  assert.deepEqual(Array.from(groups.today), []); assert.deepEqual(Array.from(groups.next), []);
  assert.equal(groups.empty, true);
});

test('paired fresh same-book moneyline uses conditional win chance and correct break-even', () => {
  const result = desk().marketComparison(game('g','2026-10-30T00:15:00Z'), [quote('Green Bay Packers'), quote('Carolina Panthers')], now);
  assert.equal(result.available, true);
  assert.equal(result.home.conditionalProbability, .6);
  assert.equal(result.home.breakEven, 11/21);
  assert.ok(Math.abs(result.home.difference - .0761904761904762) < 1e-12);
  assert.equal(result.tie, .01);
});

test('odds require exact NFL teams, kickoff, a paired two-way market, and fresh pregame timestamps', () => {
  const d=desk(), g=game('g','2026-10-30T00:15:00Z');
  for (const rows of [
    [quote('Green Bay Packers'),quote('Carolina Panthers',-110,'2026-10-28T11:55:00Z',{home:'Other Team'})],
    [quote('Green Bay Packers'),quote('Carolina Panthers',-110,'2026-10-28T11:55:00Z',{start:'2026-10-30T01:15:00Z'})],
    [quote('Green Bay Packers'),quote('Carolina Panthers',-110,'2026-10-28T10:00:00Z',{updated:'2026-10-28T10:00:00Z'})],
    [quote('Green Bay Packers'),quote('Carolina Panthers',-110,'2026-10-28T11:55:00Z',{state:'in'})],
    [quote('Green Bay Packers')]
  ]) assert.equal(d.marketComparison(g, rows, now).available, false);
});

test('tracking stores a frozen pregame snapshot, survives reload, and rejects started games and corrupt storage', () => {
  const d=desk(), storage={value:null,getItem(){return this.value},setItem(_k,v){this.value=v}};
  const g=game('2026_08_CAR_GB','2026-10-30T00:15:00Z'), meta={generatedAt:'2026-10-28T10:00:00Z',sourceFetchedAt:'2026-10-28T09:55:00Z',version:'winner-v1-test',selectedModel:'ridge',calibrated:false,trainingThrough:'2026-01-04',calibrationThrough:null,dataThrough:'2026-10-26'};
  const saved=d.track(g,meta,quote('Green Bay Packers'),storage,now);
  assert.equal(saved.probability.home,.594); assert.equal(saved.price.odds,-110);
  g.homeWin=.2; assert.equal(JSON.parse(storage.value)[0].probability.home,.594);
  const reload={getItem(){return storage.value}},updated={...g,homeWin:.7,awayWin:.29}; assert.equal(d.track(updated,meta,null,reload,now).id,saved.id);
  assert.throws(()=>d.track(game('started','2026-10-28T11:00:00Z','in'),meta,null,storage,now),/started/i);
  storage.value='not-json'; assert.throws(()=>d.track(updated,meta,null,storage,now),/corrupt/i); assert.equal(storage.value,'not-json');
});

test('grading matches complete game identity and uses only latest eligible pregame snapshot', () => {
  const records=[
    {id:'old',gameId:'g',home:'GB',away:'CAR',kickoff:'2026-10-27T00:15:00Z',knownAt:'2026-10-26T10:00:00Z',probability:{home:.891,away:.099},tie:.01},
    {id:'new',gameId:'g',home:'GB',away:'CAR',kickoff:'2026-10-27T00:15:00Z',knownAt:'2026-10-26T11:00:00Z',probability:{home:.594,away:.396},tie:.01},
    {id:'wrong',gameId:'g',home:'GB',away:'CAR',kickoff:'2026-10-27T00:15:00Z',knownAt:'2026-10-27T00:16:00Z',probability:{home:.99,away:.01},tie:0}
  ];
  const out=desk().grade(records,[{id:'g',home:'GB',away:'CAR',kickoff:'2026-10-27T00:15:00Z',homeScore:24,awayScore:20}]);
  assert.equal(out.completed,1); assert.equal(out.games[0].recordId,'new'); assert.ok(Math.abs(out.brier-.16)<1e-12); assert.ok(Math.abs(out.logLoss+Math.log(.6))<1e-12); assert.equal(out.calibrationBins.find(b=>b.count===1).count,1);
});

test('artifact validation rejects missing or future-dated forecast and signed-out odds remain disabled', () => {
  const d=desk();
  assert.throws(()=>d.validateArtifacts(null,{schemaVersion:1,forecasts:[]},now),/winner-data/i);
  const calls=[]; const host={mode:'hosted',ready:true,signedIn:false,requestOdds(){calls.push('request');return Promise.resolve([])}};
  assert.equal(d.oddsEnabled({host,signedIn:false}),false); assert.deepEqual(calls,[]);
});

test('the current checked-in winner artifacts satisfy probability and timestamp validation', () => {
  const result=desk().validateArtifacts(realData,realHistory,Date.now());
  assert.equal(result.data.meta.selectedModel,'ridge');assert.equal(result.data.meta.calibrated,false);
  assert.equal(result.data.meta.calibrationThrough,null);assert.ok(result.history.forecasts.length>0);
  assert.ok(result.history.forecasts.some(r=>r.id==='2026_08_CAR_GB'));
});

test('published Task 1 history grades against later results in winner-data using the real forecast shape', () => {
  const d=desk(),forecast=realHistory.forecasts.find(r=>r.id==='2026_08_CAR_GB');
  assert.ok(forecast && 'homeWin' in forecast && 'awayWin' in forecast && 'tie' in forecast);
  const kickoff='2024-09-06T00:20:00Z',actual={...realData.games.find(g=>g.id==='2024_01_BAL_KC'),id:forecast.id,home:forecast.home,away:forecast.away,kickoff,homeScore:24,awayScore:20};
  const frozen={...forecast,kickoff,knownAt:'2024-09-05T23:00:00Z'};
  const out=d.grade([frozen],[actual]);
  assert.equal(out.completed,1);assert.equal(out.games[0].gameId,forecast.id);
  assert.equal(out.games[0].probability,forecast.homeWin/(forecast.homeWin+forecast.awayWin));
});

test('rendered published performance joins Task 1 snapshots to later winner-data actuals', async()=>{
  const ddom=new JSDOM('<div id="desk"></div>',{url:'https://example.test/'}),win=ddom.window;
  win.Date=Date;win.SPORTS_BUDDY_DATA={teamCatalog:[]};
  const context={window:win,Date,structuredClone,console};vm.createContext(context);vm.runInContext(source,context);
  const data=structuredClone(realData),history=structuredClone(realHistory),target=history.forecasts.find(r=>r.id==='2026_08_CAR_GB'),row=data.games.find(g=>g.id===target.id);
  history.forecasts=[target];
  const kickoff='2024-09-06T00:20:00Z';target.kickoff=kickoff;target.knownAt='2024-09-05T23:00:00Z';row.kickoff=kickoff;row.homeScore=24;row.awayScore=20;
  let fetchCount=0;const instance=win.NFLDesk.mount(win.document.querySelector('#desk'),{timeZone:'UTC',fetch:async()=>({ok:true,json:async()=>fetchCount++===0?data:history})});
  instance.open();await new Promise(resolve=>setTimeout(resolve,0));instance.setView('performance');
  assert.match(win.document.querySelector('#desk').textContent,/Generated historical forecast snapshots: 1 completed · 1 decisive/);
  ddom.window.close();
});

test('artifact validation checks calendar cutoffs, model metadata and decisive probability mass', () => {
  const d=desk(),base=structuredClone(realData),history=structuredClone(realHistory),validationNow=Date.parse(base.meta.generatedAt)+1000;
  assert.doesNotThrow(()=>d.validateArtifacts(base,history,validationNow));
  for(const mutate of [
    x=>{x.meta.dataThrough='2026-02-30'},
    x=>{x.meta.trainingThrough=new Date(Date.parse(x.meta.dataThrough)+86400000).toISOString().slice(0,10)},
    x=>{x.meta.calibrated=true;x.meta.calibrationThrough=null},
    x=>{x.meta.selectedModel='unselected'},
    x=>{const g=x.games.find(game=>game.kickoff>'2026-10-28');g.homeWin=0;g.awayWin=0;g.tie=1},
    x=>{x.meta.dataThrough=new Date(Date.parse(x.meta.generatedAt)+86400000).toISOString().slice(0,10)}
  ]){const invalid=structuredClone(base);mutate(invalid);assert.throws(()=>d.validateArtifacts(invalid,history,validationNow));}
  assert.throws(()=>d.track(game('bad-mass','2026-10-30T00:15:00Z'),{...base.meta,generatedAt:base.meta.generatedAt,sourceFetchedAt:base.meta.sourceFetchedAt,version:base.meta.version},null,{getItem:()=>null,setItem(){}},now),/decisive|probability|forecast/i);
  const meta={generatedAt:'2026-10-28T10:00:00Z',sourceFetchedAt:'2026-10-28T09:55:00Z',version:'winner-v1-test',selectedModel:'ridge',calibrated:false,trainingThrough:'2026-01-04',calibrationThrough:null,dataThrough:'2026-10-30'};
  assert.throws(()=>d.track(game('same-day-cutoff','2026-10-30T00:15:00Z'),meta,null,{getItem:()=>null,setItem(){}},now),/metadata/i);
});

test('artifact validation rejects hostile or malformed retrospective metrics and calibration bins',()=>{
  const d=desk(),history=structuredClone(realHistory);
  for(const mutate of [
    data=>{data.evaluation.retrospectiveComparisons['2024-2025'].candidates[0].games='<img src=x onerror=alert(1)>'},
    data=>{data.evaluation.retrospectiveComparisons['2024-2025'].candidates[0].brier='<svg onload=alert(1)>'},
    data=>{data.evaluation.retrospectiveComparisons['2024-2025'].candidates[0].calibrationBins='not-an-array'},
    data=>{data.evaluation.retrospectiveComparisons['2024-2025'].candidates[0].calibrationBins[0].low='<svg onload=alert(1)>'},
    data=>{data.evaluation.retrospectiveComparisons['2024-2025'].candidates[0].calibrationBins[0].observedRate=2}
  ]){const data=structuredClone(realData);mutate(data);assert.throws(()=>d.validateArtifacts(data,history,Date.now()));}
  const safeText=structuredClone(realData);safeText.evaluation.period='<img src=x onerror=alert(1)>';safeText.evaluation.qualification='<svg onload=alert(1)>';safeText.evaluation.retrospectiveComparisons['<script>']={games:0,qualification:'<script>bad</script>',candidates:[]};safeText.evaluation.candidates[0].label='<b>Ridge</b>';
  assert.doesNotThrow(()=>d.validateArtifacts(safeText,history,Date.now()));const html=d.evaluationView(safeText.evaluation);assert.ok(!html.includes('<img src=x'));assert.ok(!html.includes('<script>'));assert.match(html,/&lt;img src=x/);
});

test('empty published evaluation windows accept null metrics and render them unavailable',()=>{
  const d=desk(),data=structuredClone(realData),period=data.evaluation.retrospectiveComparisons['2024-2025'];
  period.games=0;period.candidates=period.candidates.map(c=>({...c,games:0,brier:null,logLoss:null,accuracy:null,calibrationBins:[]}));
  assert.doesNotThrow(()=>d.validateArtifacts(data,realHistory,Date.now()));
  const html=d.evaluationView(data.evaluation);assert.match(html,/unavailable/);assert.doesNotMatch(html,/0\.0000/);
  const invalid=structuredClone(data);invalid.evaluation.retrospectiveComparisons['2024-2025'].candidates[0].brier=0;
  assert.throws(()=>d.validateArtifacts(invalid,realHistory,Date.now()));
});

test('zero decisive probability in existing local tracking blocks append without changing bytes',()=>{
  const d=desk(),good=game('stored','2026-10-30T00:15:00Z'),meta={generatedAt:'2026-10-28T10:00:00Z',sourceFetchedAt:'2026-10-28T09:55:00Z',version:'winner-v1-test',selectedModel:'ridge',calibrated:false,trainingThrough:'2026-01-04',calibrationThrough:null,dataThrough:'2026-10-26'},storage={value:null,getItem(){return this.value},setItem(_k,v){this.value=v}};
  d.track(good,meta,null,storage,now);const row=JSON.parse(storage.value)[0];row.probability={home:0,away:0};row.tie=1;storage.value=JSON.stringify([row]);const before=storage.value;
  assert.throws(()=>d.track(game('next','2026-11-01T00:00:00Z'),meta,null,storage,now),/corrupt/i);assert.equal(storage.value,before);
});

test('live or cancelled scores are not graded as completed results', () => {
  const record={id:'r',gameId:'g',home:'GB',away:'CAR',kickoff:'2026-10-27T00:15:00Z',knownAt:'2026-10-26T11:00:00Z',probability:{home:.594,away:.396},tie:.01};
  const actual={id:'g',home:'GB',away:'CAR',kickoff:record.kickoff,homeScore:24,awayScore:20};
  assert.equal(desk().grade([record],[{...actual,state:'in'}]).completed,0);
  assert.equal(desk().grade([record],[{...actual,state:'cancelled'}]).completed,0);
});

test('desk renders separate provider update and retrieval times and keeps Today/Next date controls', async t=>{
  const ddom=new JSDOM('<div id="desk"></div>',{url:'https://example.test/'}),win=ddom.window;
  // Tuesday and Wednesday fall within the same forecast week.
  const clock=Date.parse('2026-12-08T12:00:00Z');
  const kickoff=new Date(clock+86400000).toISOString();
  class TestDate extends Date { constructor(...args){super(...(args.length?args:[clock]));} static now(){return clock;} }
  win.Date=TestDate;win.SPORTS_BUDDY_DATA={teamCatalog:[]};
  const context={window:win,Date:TestDate,structuredClone,console};vm.createContext(context);vm.runInContext(source,context);
  const data=structuredClone(realData),history=structuredClone(realHistory);data.games=[{...game('fixture',kickoff),homeScore:null,awayScore:null}];
  const instance=win.NFLDesk.mount(win.document.querySelector('#desk'),{timeZone:'UTC',fetch:async()=>({ok:true,json:async()=>fetchCount++===0?data:history})});
  t.after(()=>{instance.dispose();ddom.window.close();});
  let fetchCount=0;instance.open();await new Promise(resolve=>setTimeout(resolve,0));
  const container=win.document.querySelector('#desk');
  assert.equal(container.querySelectorAll('[data-nfl-filter="today"]').length,1);
  assert.equal(container.querySelectorAll('[data-nfl-filter="next"]').length,1);
  const updated=new Date(clock-60_000).toISOString(),retrievedAt=new Date(clock).toISOString();
  instance.state.quotes=[quote('Green Bay Packers',-110,updated,{retrievedAt,start:kickoff}),quote('Carolina Panthers',-110,updated,{retrievedAt,start:kickoff})];instance.render();
  assert.match(container.textContent,/Provider updated/);assert.match(container.textContent,/Retrieved/);
  container.querySelector('[data-nfl-filter="today"]').click();assert.equal(instance.state.filter,'today');
  container.querySelector('[data-nfl-filter="next"]').click();assert.equal(instance.state.filter,'next');
});

test('published evaluation view includes candidate calibration bins and score-model MAE with denominators',()=>{
  const evaluation=structuredClone(realData.evaluation);delete evaluation.scoreModelGames;
  const html=desk().evaluationView(evaluation);
  assert.match(html,/calibration/i);assert.match(html,/7\.5736/);assert.match(html,/sample count unavailable/);assert.match(html,/Average forecast/);assert.match(html,/Observed rate/);
  assert.match(desk().evaluationView(realData.evaluation),/815 games · selection period/);
});

test('tracked history uses conditional probability and only grades a unique completed exact identity', () => {
  const d=desk(),record={id:'r',gameId:'g',home:'GB',away:'CAR',kickoff:'2026-10-27T00:15:00Z',knownAt:'2026-10-26T11:00:00Z',recordedAt:'2026-10-26T11:30:00Z',probability:{home:.594,away:.396},tie:.01};
  const actual={id:'g',home:'GB',away:'CAR',kickoff:'2026-10-27T00:15:00Z',homeScore:24,awayScore:20};
  const out=d.grade([record],[actual]); assert.equal(out.completed,1); assert.ok(Math.abs(out.brier-.16)<1e-12);
  assert.equal(d.grade([record],[{...actual,kickoff:'2026-10-30T00:15:00Z'}]).completed,0);
  assert.equal(d.grade([record],[actual,{...actual,homeScore:10}]).completed,0);
});

test('corrupt but parseable tracking entries block append without changing stored bytes', () => {
  const d=desk(),storage={value:'[{"id":"bad","gameId":"g"}]',getItem(){return this.value},setItem(_key,value){this.value=value}},before=storage.value;
  const g=game('new','2026-10-30T00:15:00Z'),meta={generatedAt:'2026-10-28T10:00:00Z',sourceFetchedAt:'2026-10-28T09:55:00Z',version:'winner-v1-test',selectedModel:'ridge',calibrated:false,trainingThrough:'2026-01-04',calibrationThrough:null,dataThrough:'2026-10-26'};
  assert.throws(()=>d.track(g,meta,null,storage,now),/corrupt/i); assert.equal(storage.value,before);
});
