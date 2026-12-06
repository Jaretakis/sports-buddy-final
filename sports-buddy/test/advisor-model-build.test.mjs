import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {timeOrderedRows} from '../scripts/build-advisor-models.mjs';

test('result lag and future final corrections cannot alter earlier inputs', () => {
  const games = [[1,20,14],[2,21,17],[4,24,18],[8,26,19]].map(([day,homeScore,awayScore])=>({
    id:String(day), date:`2026-01-0${day}T18:00:00Z`, homeId:'1',awayId:'2',homeScore,awayScore,neutral:false,
  }));
  const a=timeOrderedRows(games,{alpha:.2,lagHours:48}).rows;
  const changed=structuredClone(games);
  changed[3].homeScore=99;
  const b=timeOrderedRows(changed,{alpha:.2,lagHours:48}).rows;
  assert.deepEqual(a.slice(0,3),b.slice(0,3));
  assert.equal(a[1].home.games,0);
  assert.equal(a[2].home.games,1);
  assert.equal(a[3].home.games,3);
  assert.deepEqual(a[3].home,b[3].home);
});
test('published artifacts contain sourced four-sport fits and separate NFL evaluation', async () => {
  const {schemaVersion,sports}=JSON.parse(await readFile(new URL('../data/advisor-models.json',import.meta.url),'utf8'));
  assert.equal(schemaVersion,1);
  for (const sport of ['basketball','nhl','mlb','cfb']) {
    const entry=sports[sport];
    assert.equal(entry.sport,sport);
    assert.ok(entry.meta.sourceUrls.every(url=>url.startsWith('https://')));
    assert.ok(Object.keys(entry.teams).length>=30);
    assert.ok(entry.quality.training.games>100);
    assert.ok(entry.quality.validation.candidate.games>100);
    assert.ok(entry.quality.test.candidate.games>100);
    for (const report of [entry.quality.test.candidate,entry.quality.test.baseline,entry.quality.test.incumbent]) {
      assert.ok(Number.isFinite(report.brier));
      assert.ok(Number.isFinite(report.logLoss));
      assert.equal(report.calibration.reduce((count,bin)=>count+bin.games,0),report.games);
    }
    assert.equal(entry.quality.stakingValidated,false);
  }
  assert.equal(sports.nfl.quality.status,'pinned');
  assert.ok(sports.basketball.quality.tournamentProjection.source);
});

test('published sport models each produce probabilities from their own matchup and terminal assumptions', async () => {
  await import('../src/nfl-recommender.js');
  await import('../src/nfl-settlement.js');
  const core=globalThis.SportsAdvisorCore;
  const read=async path=>JSON.parse(await readFile(new URL(path,import.meta.url),'utf8'));
  const models=await read('../data/advisor-models.json');
  const nfl=await read('../apps/nfl/data/winner-data.json');
  for (const sport of ['basketball','nhl','mlb','cfb','nfl']) {
    const m=models.sports[sport], now=Date.parse(m.meta.generatedAt);
    const updated=new Date(now-2000).toISOString();
    const kickoff=new Date(now+86400000).toISOString();
    let home,away,start;
    if (sport==='nfl') {
      const game=nfl.games.find(g=>Date.parse(g.kickoff)>now && g.homeScore==null && g.awayScore==null);
      home=globalThis.NFLSettlement.teamName(game.home);
      away=globalThis.NFLSettlement.teamName(game.away);
      start=game.kickoff;
    } else {
      const fixed=m.fixtures[0];
      const ids=fixed?[fixed.homeId,fixed.awayId]:Object.keys(m.teams).slice(0,2);
      [home,away]=ids.map(id=>m.teams[id].name);
      start=fixed?.start??kickoff;
    }
    const common={sport,eventId:'verified-fixture',home,away,start,market:'h2h',marketOutcomeCount:2,
      source:'The Odds API',state:'pre',timestampKind:'provider',bundled:false,standardTwoTeamMoneyline:true,
      bookKey:'draftkings',book:'DraftKings',participant:'',line:null,updated,retrievedAt:updated};
    const row={...common,selection:home,odds:150}, quotes=[row,{...common,selection:away,odds:-175}];
    const a=core.analyze({sport,row,quotes,models:{...models,nfl},now});
    assert.ok(a.metrics,`${sport}: ${a.reasons.join(' ')}`);
    assert.equal(a.metrics.recommendedStake,null);
    assert.ok(a.metrics.probability>0 && a.metrics.probability<1);
    if (['nhl','mlb'].includes(sport)) {
      assert.equal(a.game.tie,0);
      assert.ok(a.game.scoreTie>0);
    }
  }
});
