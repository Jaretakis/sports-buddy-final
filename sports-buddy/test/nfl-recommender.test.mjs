import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import '../src/nfl-recommender.js';

const core = globalThis.NFLRecommender;
const near = (actual, expected, tolerance=1e-10) => assert.ok(Math.abs(actual-expected) < tolerance, `${actual} differs from ${expected}`);
const names = {GB:'Green Bay Packers', CAR:'Carolina Panthers'};
function fixture() {
  const kickoff = '2026-11-19T01:15:00Z';
  const game = {id:'g1', home:'GB', away:'CAR', kickoff, homeWin:.60, awayWin:.38, tie:.02,
    homeScore:null, awayScore:null, inputs:{neutralSite:false, homeGames:8, awayGames:8}};
  const meta = {version:'winner-test', selectedModel:'ridge', calibrated:false, calibrationThrough:null,
    dataThrough:'2026-11-16', trainingThrough:'2026-01-04', generatedAt:'2026-11-17T10:00:00Z', sourceFetchedAt:'2026-11-17T09:59:00Z'};
  const base = {sport:'nfl', market:'h2h', marketOutcomeCount:2, start:kickoff, state:'pre', book:'DraftKings',
    bookKey:'draftkings', eventId:'provider-1', home:names.GB, away:names.CAR, updated:'2026-11-17T11:55:00Z',
    retrievedAt:'2026-11-17T11:56:00Z', timestampKind:'provider', participant:'', line:null, tieSettlement:'push',
    settlementSource:'https://example.org/fixture-rules', source:'The Odds API'};
  const quotes = [{...base,selection:names.GB,odds:100},{...base,selection:names.CAR,odds:-120}];
  return {now:Date.parse('2026-11-17T12:00:00Z'), teamName:code=>names[code]??code,
    games:[game], meta, quotes, row:quotes[0]};
}

test('classic and CommonJS environments publish the same API',()=>{
  const context = {module:{exports:{}}, URL};
  vm.runInNewContext(readFileSync(new URL('../src/nfl-recommender.js',import.meta.url),'utf8'),context);
  assert.equal(context.NFLRecommender,context.module.exports);
});
test('net return, decisive probability, Kelly and simulation are hand-checkable',()=>{
  const input={win:.60, loss:.38, tie:.02, odds:100};
  const m=core.metrics(input);
  near(m.expectedReturn,.22); near(m.probability,.612244897959); near(m.conditionalExpectedReturn,.224489795918);
  near(m.unconditionalProbability,.60); near(m.breakEven,.5); near(m.edge,.112244897959);
  near(m.theoreticalStake,.05); assert.equal(m.recommendedStake,null);
  for(const [win,stake] of [[.55,.025],[.45,0]]) near(core.metrics({win,loss:1-win,tie:0,odds:100,validated:true}).recommendedStake,stake);
  near(core.metrics({...input,odds:-200}).expectedReturn,-.08);
  for(const change of [{win:NaN},{tie:-1},{odds:null},{loss:.1},{win:0,loss:0,tie:1}]) assert.throws(()=>core.metrics({...input,...change}));
  const sim=core.simulate({...input,seed:17});
  assert.equal(sim.trials,20000); assert.deepEqual(sim,core.simulate({...input,seed:17}));
  near(sim.standardError, Math.sqrt((.98-.22**2)/20000),.0002);
  near(sim.meanReturn,.22,4*sim.standardError);
});
test('analyze binds the exact side, price and no-vig market baseline',()=>{
  const f=fixture(), a=core.analyzeSelection(f);
  assert.equal(a.verdict,'potential-value'); assert.equal(a.eligible,true);
  near(a.noVig,11/23); near(a.marketEdge,.60/.98-11/23);
  near(a.metrics.expectedReturn,.22); assert.equal(a.quote.selection,names.GB);
  const away=core.analyzeSelection({...f,row:f.quotes[1]});
  assert.equal(away.verdict,'no-edge'); near(away.metrics.unconditionalProbability,.38);
  f.meta.calibrated=true; f.meta.calibrationThrough='2026-11-15';
  assert.equal(core.analyzeSelection(f).metrics.recommendedStake,null);
});
for(const [win,expected] of [[.51,'no-edge'],[.509,'no-edge'],[.510001,'potential-value']]){
  test('strict cutoff for win '+win,()=>{const f=fixture();Object.assign(f.games[0],{homeWin:win,awayWin:1-win,tie:0});assert.equal(core.analyzeSelection(f).verdict,expected);});
}
for(const [label,modify] of [
  ['started',f=>f.now=Date.parse(f.row.start)],['NaN clock',f=>f.now=NaN],
  ['stale metadata',f=>f.meta.dataThrough='2026-11-01'],['future forecast',f=>f.meta.generatedAt='2026-11-18T01:00:00Z'],
  ['invalid date',f=>f.meta.dataThrough='2026-02-30'],['future quote',f=>f.row.updated='2026-11-17T12:01:00Z'],
  ['stale quote',f=>f.row.updated='2026-11-17T11:30:00Z'],['invalid probabilities',f=>f.games[0].tie=NaN],
  ['no verified settlement',f=>delete f.row.settlementSource],['unknown settlement',f=>delete f.row.tieSettlement],
  ['three-way',f=>f.row.marketOutcomeCount=3],['third selection',f=>f.quotes.push({...f.row,selection:'Draw'})],
  ['unknown team',f=>f.games[0].away='XX'],['duplicate forecast',f=>f.games.push({...f.games[0]})],
  ['ambiguous provider event',f=>f.quotes.push({...f.row,eventId:'other'})],
  ['conflicting latest price',f=>f.quotes.push({...f.row,odds:110})],['different paired time',f=>f.quotes[1].updated='2026-11-17T11:53:00Z'],
  ['score on game',f=>f.games[0].awayScore=0],['score on quote',f=>f.row.homeScore=0],
  ['in-play',f=>f.row.state='in'],['unsupported market',f=>f.row.market='totals'],['exact kickoff',f=>f.row.start='2026-11-19T01:16:00Z'],
  ['reversed home and away',f=>[f.row.home,f.row.away]=[f.row.away,f.row.home]],
  ['missing opposing price',f=>f.quotes.pop()],['superseded selected price',f=>f.row={...f.row,odds:300}],
]){
  test('unavailable for '+label,()=>{const f=fixture();modify(f);const a=core.analyzeSelection(f);
    assert.equal(a.verdict,'unavailable'); assert.equal(a.eligible,false);assert.equal(a.metrics,null);assert.ok(a.reasons.length);});
}
test('ranking deduplicates books, sorts stably and caps at five; filters retain all identity checks',()=>{
  const f=fixture(), base=f.games[0], quotes=f.quotes;
  f.games=[];f.quotes=[];
  for(let i=0;i<7;i++){
    const kickoff='2026-11-'+(19+i)+'T01:15:00Z';
    f.games.push({...base,id:'g'+i,kickoff});
    for(const q of quotes)for(const [bookKey,book] of [['draftkings','DraftKings'],['fanduel','FanDuel']])
      f.quotes.push({...q,eventId:'e'+i,start:kickoff,bookKey,book,odds:q.selection===names.GB&&bookKey==='fanduel'?110:q.odds});
  }
  const result=core.rankSelections(f);
  assert.deepEqual(result.picks.map(a=>a.game.id),['g0','g1','g2','g3','g4']);
  assert.ok(result.picks.every(a=>a.quote.bookKey==='fanduel')); assert.ok(result.excluded.length);
  assert.deepEqual(core.rankSelections({...f,gameId:'g5'}).picks.map(a=>a.game.id),['g5']);
  assert.deepEqual(core.rankSelections({...f,quotes:f.quotes.reverse()}).picks,result.picks);
});
test('expired vetted news never enters evidence or changes the numbers',()=>{
  const f=fixture(),news=JSON.parse(readFileSync(new URL('../apps/nfl/data/news-insights.json',import.meta.url))).insights;
  const a=core.analyzeSelection({...f,news:news.map(n=>({...n,teamCodes:['GB']}))});
  assert.deepEqual(a.evidence.news,[]);near(a.metrics.expectedReturn,.22);
});
test('team sample sizes and current news retain their own provenance',()=>{
  const f=fixture(),source={title:'Practice report',fact:'A player practiced.',url:'https://example.org/practice',
    publishedAt:'2026-11-16',eventDate:'2026-11-16'};
  const item={id:'practice',teamCodes:['GB'],title:'Practice',summary:'A player practiced.',
    whyItMatters:'Availability is still uncertain.',confidence:'low',expiresAt:'2026-11-19T01:15:00Z',sources:[source]};
  const a=core.analyzeSelection({...f,news:[item,{...item,id:'other',teamCodes:['CHI']},
    {...item,id:'future',sources:[{...source,publishedAt:'2026-11-18'}]}]});
  assert.deepEqual(a.evidence.news.map(n=>n.id),['practice']);
  assert.deepEqual(a.evidence.teamSamples,{home:8,away:8});
  assert.equal(a.evidence.sampleSize,null);
  near(a.metrics.expectedReturn,.22);
});
for(const [label, change] of [
  ['in-play at another book',{state:'in'}], ['zero score at another book',{awayScore:0}],
  ['cancelled totals market',{market:'totals',state:'cancelled'}],
]) {
  test(label+' invalidates the exact event across every book',()=>{
    const f=fixture();
    f.quotes.push({...f.row,book:'FanDuel',bookKey:'fanduel',updated:'2026-11-17T11:56:00Z',...change});
    const result=core.analyzeSelection(f);
    assert.equal(result.verdict,'unavailable'); assert.equal(result.metrics,null); assert.equal(result.simulation,null);
    assert.deepEqual(core.rankSelections(f).picks,[]);
  });
}
test('a decisive-only edge over 2% does not qualify if unconditional EV is below it',()=>{
  const f=fixture(); Object.assign(f.games[0],{homeWin:.48475,awayWin:.46525,tie:.05});
  const result=core.analyzeSelection(f);
  assert.ok(result.metrics.conditionalExpectedReturn>.02); near(result.metrics.expectedReturn,.0195);
  assert.equal(result.verdict,'no-edge');
});
test('another event status cannot invalidate an exact pregame matchup',()=>{
  const f=fixture();
  f.quotes.push({...f.row,eventId:'other-game',market:'totals',state:'in',start:'2026-11-20T01:15:00Z'});
  assert.equal(core.analyzeSelection(f).eligible,true);
});
test('unknown explicit state cannot qualify',()=>{
  const f=fixture();
  f.games[0].state=null;
  assert.equal(core.analyzeSelection(f).verdict,'unavailable');
});
