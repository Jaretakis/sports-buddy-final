import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/nfl-recommender.js';
import '../src/nfl-settlement.js';
import '../src/sports-advisor-core.js';

const core = globalThis.SportsAdvisorCore;
const now = Date.parse('2026-12-06T19:00:00Z');
const start = '2026-12-07T20:00:00Z';
const updated = '2026-12-06T18:58:00Z';
function sample(sport = 'cfb', bookKey = 'draftkings') {
  const teams = {
    home: {name:'North Eagles', aliases:['North Eagles'], off:31, def:22, games:18, lastPlayed:'2026-12-03T19:00:00Z'},
    away: {name:'South Bears', aliases:['South Bears'], off:25, def:28, games:18, lastPlayed:'2026-12-03T19:00:00Z'},
  };
  const model = {sport, meta:{version:'fixture', selectedModel:'ewma-margin', generatedAt:'2026-12-06T18:55:00Z',
    sourceFetchedAt:'2026-12-06T18:52:00Z', dataThrough:'2026-12-03T19:00:00Z', sampleSize:100,
    minimumTeamGames:5, resultLagHours:48, maxTeamAgeDays:365, refreshStatus:'complete'},
    teams, parameters:{kind:'margin', weights:[.05,.05,.05], mean:27, homeAdvantage:2},
    fixtures:[{id:'fixture-a', start, homeId:'home', awayId:'away', neutral:false}],
    quality:{status:'experimental', comparison:'outperformed-references', test:{candidate:{games:25}}},
  };
  const common = {sport,eventId:'event-a',start,home:'North Eagles',away:'South Bears',market:'h2h',participant:'',
    line:null,state:'pre',source:'The Odds API',timestampKind:'provider',marketOutcomeCount:2,bookKey,book:bookKey,
    bundled:false, updated,retrievedAt:updated};
  const row = {...common,selection:common.home,odds:150};
  const quotes = [row,{...common,selection:common.away,odds:-170}];
  return {sport, models:{sports:{[sport]:model}}, model, row,quotes,now};
}
const near = (a,b) => assert.ok(Math.abs(a-b) < 1e-9, `${a} versus ${b}`);
test('exact pair is de-vigged, simulated reproducibly and never staked by quality metrics', () => {
  const input=sample(), a=core.analyze(input), p=1/(1+Math.exp(-.65));
  assert.equal(a.verdict,'potential-value');
  near(a.metrics.probability,p);
  near(a.noVig,.4/(.4+1/(1+100/170)));
  near(a.metrics.expectedReturn,p*2.5-1);
  assert.equal(a.metrics.recommendedStake,null);
  assert.deepEqual(a.simulation,core.analyze(input).simulation);
  assert.ok(Math.abs(a.simulation.meanReturn-a.metrics.expectedReturn)<.04);
  assert.equal(core.rank(input).picks[0].quote.eventId,'event-a');
  assert.equal(core.rank({...input,gameId:'other'}).picks.length,0);
});
test('withholds mismatched sport, event, kickoff, prices, teams and unsupported markets', () => {
  const input=sample();
  for (const patch of [{sport:'nhl'},{eventId:'other'},{start:'2026-12-07T20:10:00Z'},
    {home:'Other Eagles'},{selection:'North'},{market:'spreads',line:-4},{market:'player_points',participant:'A'},{odds:155}]) {
    assert.equal(core.analyze({...input,row:{...input.row,...patch}}).metrics,null,JSON.stringify(patch));
  }
  assert.equal(core.analyze({...input,quotes:[input.row,{...input.quotes[1],sport:'nhl'}]}).metrics,null);
  const conflicting={...input.quotes[1],start:'2026-12-07T20:10:00Z'};
  assert.equal(core.analyze({...input,quotes:[...input.quotes,conflicting]}).metrics,null);
  const draw={...input.row,selection:'Draw',marketOutcomeCount:3};
  assert.equal(core.analyze({...input,quotes:[...input.quotes,draw]}).metrics,null);
});
test('uses exploration for unreviewed books or stale data, rejects future results and expired quotes', () => {
  const input=sample('cfb','unreviewed');
  const a=core.analyze(input);
  assert.ok(a.metrics.expectedReturn>.02);
  assert.equal(a.verdict,'exploratory');
  assert.equal(a.eligible,false);
  assert.match(a.reasons.join(' '),/settlement/i);
  assert.equal(core.rank(input).exploratory.length,2);
  const missed=sample();
  missed.model.quality.comparison='did-not-outperform-references';
  assert.match(core.analyze(missed).reasons.join(' '),/outperformed/);
  const expired=sample();
  expired.model.meta.refreshStatus='partial';
  assert.equal(core.analyze(expired).eligible,false);
  expired.model.meta.dataThrough='2026-12-07T00:00:00Z';
  assert.equal(core.analyze(expired).metrics,null);
  assert.equal(core.analyze({...sample(),now:Date.parse('2026-12-06T19:20:00Z')}).metrics,null);
  const aged=sample();
  aged.row.start=aged.quotes[1].start='2027-01-05T20:00:00Z';
  aged.row.updated=aged.quotes[1].updated=aged.row.retrievedAt=aged.quotes[1].retrievedAt='2027-01-05T17:59:00Z';
  const result=core.analyze({...aged,now:Date.parse('2027-01-05T18:00:00Z')});
  assert.equal(result.eligible,false);
  assert.match(result.reasons.join(' '),/expired/i);
});
test('distinguishes tied score-process mass from terminal pushes', () => {
  const result=core.predict({kind:'poisson',mean:3,homeAdvantage:0,blend:1,tieHomeShare:.6},
    {off:3,def:3},{off:3,def:3},false);
  assert.ok(result.scoreTie>.16 && result.scoreTie<.17);
  near(result.homeWin,.5+.1*result.scoreTie);
  assert.equal(result.tie,0);
});
test('keeps the shared NFL tie-push calculation and rejects sports crossover', () => {
  const p=globalThis.NFLRecommender.metrics({win:.5,loss:.4,tie:.1,odds:120});
  near(p.expectedReturn,.2);
  const bad=core.analyze({...sample(),sport:'nfl'});
  assert.equal(bad.eligible,false);
  assert.equal(bad.metrics,null);
});
