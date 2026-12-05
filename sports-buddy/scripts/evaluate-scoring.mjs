import {readFile, access} from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import '../src/score-core.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const sports = [
  {id: 'nhl', file: 'data/scoring-nhl.json', mean: 3, advantage: .18, spread: 1.8},
  {id: 'mlb', file: 'data/scoring-mlb.json', mean: 4.4, advantage: .25, spread: 2.6},
  {id: 'cfb', file: 'data/scoring-cfb.json', mean: 27, advantage: 2.2, spread: 10},
];

const exists = async file => access(path.join(root, '..', file)).then(() => true).catch(() => false);
const parse = value => Date.parse(value);
const seasonYear = value => Number(String(value ?? '').slice(0, 4));
const absolute = (a, b) => Math.abs(a - b);

function probability(meanHome, meanAway, sport) {
  const home = 1 / (1 + Math.exp(-(meanHome - meanAway) / sport.spread));
  return {home, away: 1 - home};
}

function baseline(game, sport) {
  const home = sport.mean + (game.neutral ? 0 : sport.advantage / 2);
  const away = sport.mean - (game.neutral ? 0 : sport.advantage / 2);
  return {homeScore: home, awayScore: away, ...probability(home, away, sport)};
}

for (const [sport, expected] of [
  ['nhl', [3.09, 2.91]], ['mlb', [4.525, 4.275]], ['cfb', [28.1, 25.9]],
]) {
  const fixed = baseline({neutral: false}, sports.find(item => item.id === sport));
  assert.equal(fixed.homeScore, expected[0], `${sport} legacy home baseline changed`);
  assert.equal(fixed.awayScore, expected[1], `${sport} legacy away baseline changed`);
}

function outcome(game) {
  if (game.homeScore === game.awayScore) return null;
  return game.homeScore > game.awayScore ? 1 : 0;
}

function emptyMetrics() {
  return {scoreError: 0, scoreSquaredError: 0, scoreCount: 0, brier: 0, brierCount: 0};
}

function addMetrics(metrics, game, forecast, fixed) {
  const modelHomeError = forecast.homeScore - game.homeScore;
  const modelAwayError = forecast.awayScore - game.awayScore;
  const fixedHomeError = fixed.homeScore - game.homeScore;
  const fixedAwayError = fixed.awayScore - game.awayScore;
  metrics.model.scoreError += absolute(modelHomeError, 0) + absolute(modelAwayError, 0);
  metrics.model.scoreSquaredError += modelHomeError ** 2 + modelAwayError ** 2;
  metrics.model.scoreCount += 2;
  metrics.constant.scoreError += absolute(fixedHomeError, 0) + absolute(fixedAwayError, 0);
  metrics.constant.scoreSquaredError += fixedHomeError ** 2 + fixedAwayError ** 2;
  metrics.constant.scoreCount += 2;
  const actual = outcome(game);
  if (actual !== null) {
    metrics.model.brier += (forecast.homeWin - actual) ** 2;
    metrics.model.brierCount += 1;
    metrics.constant.brier += (fixed.home - actual) ** 2;
    metrics.constant.brierCount += 1;
  }
}

function summarize(metrics, sport, games, label) {
  const scoreMAE = {
    constant: metrics.constant.scoreError / metrics.constant.scoreCount,
    timeOrdered: metrics.model.scoreError / metrics.model.scoreCount,
  };
  const scoreRMSE = {
    constant: Math.sqrt(metrics.constant.scoreSquaredError / metrics.constant.scoreCount),
    timeOrdered: Math.sqrt(metrics.model.scoreSquaredError / metrics.model.scoreCount),
  };
  const homeWinBrier = {
    constant: metrics.constant.brier / metrics.constant.brierCount,
    timeOrdered: metrics.model.brier / metrics.model.brierCount,
  };
  const result = {
    label, sport: sport.id, games: games.length, scoreMAE, scoreRMSE, homeWinBrier,
    tiesExcludedFromBrier: games.length - metrics.constant.brierCount,
    scoreMAEDelta: scoreMAE.timeOrdered - scoreMAE.constant,
    scoreRMSEDelta: scoreRMSE.timeOrdered - scoreRMSE.constant,
    brierDelta: homeWinBrier.timeOrdered - homeWinBrier.constant,
  };
  result.modelWorseOnScore = result.scoreMAEDelta > 0;
  result.modelWorseOnRMSE = result.scoreRMSEDelta > 0;
  result.modelWorseOnBrier = result.brierDelta > 0;
  return result;
}

function validateGame(dataset, game, forecast) {
  const cutoff = parse(dataset.cutoff);
  if (!(parse(game.date) < cutoff)) throw new Error(`${dataset.sport}: game ${game.id} is at or after dataset cutoff`);
  if (!Object.prototype.hasOwnProperty.call(dataset.teams, String(game.homeId)) ||
      !Object.prototype.hasOwnProperty.call(dataset.teams, String(game.awayId))) {
    throw new Error(`${dataset.sport}: game ${game.id} references an unknown team ID`);
  }
  if (forecast.dataThrough && !(parse(forecast.dataThrough) < parse(game.date))) {
    throw new Error(`${dataset.sport}: forecast for ${game.id} used data through ${forecast.dataThrough}`);
  }
}

function selectValidationSeason(games) {
  const older = games.filter(game => seasonYear(game.season) === 2024).sort((a, b) => parse(a.date) - parse(b.date));
  // Warm up on the first 30% of the old season, then use the remaining games
  // as validation. No 2025/2026 result influences this choice.
  return older.slice(Math.floor(older.length * .3));
}

for (const sport of sports) {
  if (!await exists(sport.file)) throw new Error(`Missing required scoring dataset: ${sport.file}`);
  const dataset = JSON.parse(await readFile(path.join(root, '..', sport.file), 'utf8'));
  const engine = globalThis.ScoreCore.createEngine({[sport.id]: dataset});
  const allGames = dataset.games.filter(game => Number.isFinite(game.homeScore) && Number.isFinite(game.awayScore) && Number.isFinite(parse(game.date)));
  const validationGames = selectValidationSeason(allGames);
  const finalGames = allGames.filter(game => [2025, 2026].includes(seasonYear(game.season)));
  const groups = [
    ['trainValidation2024', validationGames],
    ['finalHoldout2025_2026', finalGames],
    ...[2025, 2026].map(year => [`season${year}`, finalGames.filter(game => seasonYear(game.season) === year)]),
  ];
  for (const [label, games] of groups) {
    if (!games.length) continue;
    const metrics = {model: emptyMetrics(), constant: emptyMetrics()};
    for (const game of games) {
      const matchup = {home: {id: String(game.homeId)}, away: {id: String(game.awayId)}, date: game.date, neutral: Boolean(game.neutral)};
      const forecast = engine.predict(sport.id, matchup);
      validateGame(dataset, game, forecast);
      addMetrics(metrics, game, forecast, baseline(game, sport));
    }
    const result = summarize(metrics, sport, games, label);
    console.log(JSON.stringify(result));
    if (result.modelWorseOnScore || result.modelWorseOnRMSE || result.modelWorseOnBrier) console.error(`${sport.id}/${label}: model is worse on at least one reported metric; retain the comparison in review.`);
  }
}
