import assert from 'node:assert/strict';
import test from 'node:test';
import '../src/score-core.js';

const teams = {
  A: {id: 'A', name: 'Alpha', code: 'ALP'},
  B: {id: 'B', name: 'Bravo', code: 'BRV'},
  C: {id: 'C', name: 'Charlie', code: 'CHR'},
};

const games = [
  {id: 'g1', date: '2025-01-01T12:00:00Z', season: 2025, homeId: 'A', awayId: 'B', homeScore: 30, awayScore: 10, neutral: false},
  {id: 'g2', date: '2025-01-02T12:00:00Z', season: 2025, homeId: 'C', awayId: 'A', homeScore: 10, awayScore: 24, neutral: false},
  {id: 'g3', date: '2025-01-03T12:00:00Z', season: 2025, homeId: 'B', awayId: 'C', homeScore: 50, awayScore: 7, neutral: false},
  {id: 'future', date: '2025-01-10T12:00:00Z', season: 2025, homeId: 'A', awayId: 'B', homeScore: 100, awayScore: 0, neutral: false},
];

function dataset(extraGames = games) {
  return {schemaVersion: 1, sport: 'cfb', cutoff: '2025-02-01T00:00:00Z', retrievedAt: '2025-02-02T00:00:00Z', sourceUrls: [], teams, games: extraGames};
}

function engine(extraGames) {
  return globalThis.ScoreCore.createEngine({cfb: dataset(extraGames)});
}

const target = {home: {id: 'A'}, away: {id: 'B'}, date: '2025-01-05T12:00:00Z', neutral: false};

test('predict returns varied, bounded forecasts and exposes stable team-stat aliases', () => {
  const scoring = engine();
  const forecast = scoring.predict('cfb', target);
  assert.notEqual(forecast.homeScore, forecast.awayScore);
  assert.ok(forecast.homeScore > 0 && forecast.awayScore > 0);
  assert.ok(forecast.homeWin >= 0 && forecast.homeWin <= 1);
  assert.ok(forecast.awayWin >= 0 && forecast.awayWin <= 1);
  assert.equal(forecast.homeWin + forecast.awayWin, 1);
  assert.equal(forecast.version, 'empirical-bayes-v1');
  assert.equal(forecast.coverage, 'partial');
  assert.equal(forecast.homeStats.pointsForPerGame, forecast.homeStats.scoringFor);
  assert.equal(forecast.awayStats.pointsAgainstPerGame, forecast.awayStats.scoringAgainst);
  assert.ok(forecast.homeStats.games > 0 && forecast.awayStats.games > 0);
});

test('opponent defense changes a team score and matchup totals vary', () => {
  const scoring = engine();
  const againstB = scoring.predict('cfb', target);
  const againstC = scoring.predict('cfb', {...target, away: {id: 'C'}});
  assert.notEqual(againstB.homeScore, againstC.homeScore);
  assert.ok(againstC.homeScore > againstB.homeScore, 'allowing more points should increase the opponent forecast');
  assert.notEqual(againstB.homeScore + againstB.awayScore, againstC.homeScore + againstC.awayScore);
});

test('only completed games strictly before matchup time and dataset cutoff are used', () => {
  const scoring = engine();
  const beforeFuture = scoring.teamStats('cfb', '2025-01-05T12:00:00Z', 'A');
  const afterFuture = scoring.teamStats('cfb', '2025-01-11T12:00:00Z', 'A');
  assert.equal(beforeFuture.games, 2);
  assert.equal(afterFuture.games, 3);
  const cutoffDataset = dataset([...games, {id: 'at-cutoff', date: '2025-02-01T00:00:00Z', season: 2025, homeId: 'A', awayId: 'B', homeScore: 1, awayScore: 99, neutral: false}]);
  const cutoffEngine = globalThis.ScoreCore.createEngine({cfb: cutoffDataset});
  assert.equal(cutoffEngine.teamStats('cfb', '2025-03-01T00:00:00Z', 'A').games, 3);
});

test('future score changes cannot leak into an earlier forecast', () => {
  const altered = games.map(game => game.id === 'future' ? {...game, homeScore: 1, awayScore: 99} : game);
  const first = engine().predict('cfb', target);
  const second = engine(altered).predict('cfb', target);
  assert.deepEqual(second, first);
});

test('unknown custom teams use explicit prior coverage and finite probabilities', () => {
  const forecast = engine().predict('cfb', {home: {id: 'custom-home'}, away: {id: 'custom-away'}, date: null, neutral: false});
  assert.equal(forecast.coverage, 'partial');
  assert.equal(forecast.homeStats.priorOnly, true);
  assert.equal(forecast.awayStats.priorOnly, true);
  assert.equal(forecast.homeStats.knownTeam, false);
  assert.ok(Number.isFinite(forecast.homeScore));
  assert.ok(Number.isFinite(forecast.awayScore));
  assert.ok(forecast.homeWin >= 0 && forecast.homeWin <= 1);
});

test('manual strength overlays preserve zero values and are centered at 50', () => {
  const scoring = engine();
  const neutral = scoring.predict('cfb', target);
  const manual = scoring.predict('cfb', target, {strengths: {A: 0, B: 100}});
  assert.equal(manual.homeStrength, 0);
  assert.equal(manual.awayStrength, 100);
  assert.equal(neutral.homeStrength, 50);
  assert.equal(neutral.awayStrength, 50);
  assert.ok(manual.homeScore < neutral.homeScore);
  assert.ok(manual.awayScore > neutral.awayScore);
  assert.equal(manual.coverage, 'manual');
  assert.equal(manual.adjustmentsApplied, true);
  assert.equal(scoring.predict('cfb', target, {strengths: {A: 50, B: 50}}).adjustmentsApplied, false);
});

test('NHL and MLB use bounded Poisson probabilities with terminal tie splitting', () => {
  const hockey = {
    schemaVersion: 1, sport: 'nhl', cutoff: '2025-02-01T00:00:00Z', teams,
    games: games.map(game => ({...game, homeScore: game.homeScore % 6, awayScore: game.awayScore % 6})),
  };
  const baseball = {
    schemaVersion: 1, sport: 'mlb', cutoff: '2025-02-01T00:00:00Z', teams,
    games: games.map(game => ({...game, homeScore: game.homeScore % 12, awayScore: game.awayScore % 12})),
  };
  for (const [sport, data] of [['nhl', hockey], ['mlb', baseball]]) {
    const forecast = globalThis.ScoreCore.createEngine({[sport]: data}).predict(sport, target);
    assert.ok(forecast.tieProbability > 0);
    assert.ok(Math.abs(forecast.homeWin + forecast.awayWin - 1) < 1e-12);
    assert.ok(forecast.homeWin >= 0 && forecast.homeWin <= 1);
    assert.ok(forecast.awayWin >= 0 && forecast.awayWin <= 1);
  }
});

test('league metadata is date-aware and cached results are independent copies', () => {
  const scoring = engine();
  const first = scoring.leagueMeta('cfb', '2025-01-05T12:00:00Z');
  first.leagueMean = -1;
  const second = scoring.leagueMeta('cfb', '2025-01-05T12:00:00Z');
  assert.ok(second.leagueMean > 0);
  assert.ok(second.dataThrough < '2025-01-05T12:00:00.000Z');
});
