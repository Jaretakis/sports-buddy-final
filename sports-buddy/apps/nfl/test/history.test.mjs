import test from 'node:test';
import assert from 'node:assert/strict';
import {validateArchive, validateQuote, validateQuoteImport, mergeQuotes, historyRows, quoteForRow, compareRow, summarize} from '../src/history.js';

const kickoff = '2026-10-25T17:00:00Z';
const known = '2026-10-23T12:00:00Z';
const prediction = {homeScore: 24, awayScore: 20, homeWin: 0.594, awayWin: 0.396, tie: 0.01};
const game = (overrides = {}) => ({id: '2026_07_BUF_KC', season: 2026, week: 7, home: 'KC', away: 'BUF', kickoff, venue: 'Test stadium', predictions: {ridge: {...prediction}}, ...overrides});
const archive = (overrides = {}) => ({
  schemaVersion: 1, snapshotId: 'frozen-1', archivedAt: '2026-10-23T13:00:00Z', forecastKnownAt: known,
  forecastKnownAtEvidence: {type: 'local-git-commit', qualification: 'Local evidence only.'},
  sourceMeta: {modelVersion: 'old-model-v1', fetchedAt: '2026-10-23T11:00:00Z'},
  models: [{id: 'ridge', label: 'Frozen model', version: 'old-model-v1'}], games: [game()], ...overrides
});
const current = (overrides = {}) => ({games: [game({homeScore: 27, awayScore: 20, predictions: {ridge: {...prediction, homeScore: 50}}, ...overrides})]});
const quote = (overrides = {}) => ({
  id: 'dk-1', gameId: '2026_07_BUF_KC', home: 'KC', away: 'BUF', kickoff,
  book: 'draftkings', capturedAt: '2026-10-23T11:50:00Z', providerUpdatedAt: '2026-10-23T11:49:00Z',
  source: 'The Odds API / DraftKings', sourceUrl: 'https://the-odds-api.com/', phase: 'pregame',
  homeMoneyline: -150, awayMoneyline: 130, homeSpread: -3, awaySpread: 3,
  total: 47, homeSpreadPrice: -110, awaySpreadPrice: -110, overPrice: -110, underPrice: -110,
  ...overrides
});
const row = (overrides = {}) => historyRows([archive()], current(overrides))[0];
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, `${actual} != ${expected}`);

test('history uses immutable forecast scores and version, joining current results only', () => {
  const original = archive();
  const result = historyRows([original], current());
  assert.equal(result[0].prediction.homeScore, 24);
  assert.equal(result[0].modelVersion, 'old-model-v1');
  assert.deepEqual(result[0].actual, {homeScore: 27, awayScore: 20});
  result[0].prediction.homeScore = 80;
  assert.equal(original.games[0].predictions.ridge.homeScore, 24);
  assert.equal(result[0].resultStatus, 'final');
});

test('latest selects a newer pregame artifact and never a postgame rebuild', () => {
  const newer = archive({snapshotId: 'newer', forecastKnownAt: '2026-10-24T12:00:00Z', archivedAt: '2026-10-24T12:01:00Z', sourceMeta: {modelVersion: 'v2'}, models: [{id: 'ridge', version: 'v2'}]});
  const postgame = archive({snapshotId: 'after', forecastKnownAt: '2026-10-26T12:00:00Z', archivedAt: '2026-10-26T12:01:00Z'});
  assert.equal(historyRows([postgame, newer, archive()], current(), {snapshotId: 'latest'})[0].snapshotId, 'newer');
  assert.equal(historyRows([postgame, newer, archive()], current(), {snapshotId: 'earliest'})[0].snapshotId, 'frozen-1');
  assert.equal(historyRows([postgame], current(), {snapshotId: 'latest'}).length, 0);
  const explicit = historyRows([postgame], current(), {snapshotId: 'after'});
  assert.equal(explicit[0].pregame, false);
  assert.equal(summarize(explicit).completed, 0);
});

test('known-at time, rather than fetched-at or archived-at, determines eligibility', () => {
  const late = archive({forecastKnownAt: '2026-10-25T17:00:00Z', archivedAt: '2026-10-25T17:01:00Z', sourceMeta: {modelVersion: 'old', fetchedAt: '2026-10-01T00:00:00Z'}});
  assert.equal(historyRows([late], current()).length, 0);
});

test('actuals must match ID, both teams, and kickoff; ambiguous IDs cannot leak results', () => {
  for (const change of [{home: 'BAL'}, {away: 'SEA'}, {kickoff: '2026-10-25T18:00:00Z'}]) {
    const result = historyRows([archive()], current(change));
    assert.equal(result[0].resultStatus, 'identity-mismatch');
    assert.equal(result[0].actual, null);
    assert.equal(summarize(result).scoreMAE, null);
  }
  const ambiguous = current();
  ambiguous.games.push(ambiguous.games[0]);
  assert.equal(historyRows([archive()], ambiguous)[0].actual, null);
  assert.equal(historyRows([archive()], {games: []})[0].resultStatus, 'missing');
});

test('archive validation rejects unknown versions, duplicate IDs, malformed probabilities and timezone-free dates', () => {
  assert.throws(() => validateArchive(archive({schemaVersion: 2})), /version/);
  assert.throws(() => validateArchive(archive({games: [game(), game()]})), /Duplicate game/);
  assert.throws(() => validateArchive(archive({games: [game({predictions: {ridge: {...prediction, homeWin: 2}}})]})), /valid range/);
  assert.throws(() => validateArchive(archive({games: [game({predictions: {ridge: {...prediction, tie: 0.1}}})]})), /sum to one/);
  assert.throws(() => validateArchive(archive({forecastKnownAt: '2026-10-23T12:00:00'})), /time zone/);
  assert.throws(() => validateArchive(archive({forecastKnownAt: '2026-10-24T12:00:00Z'})), /after it was archived/);
  assert.throws(() => validateArchive(archive({sourceMeta: {modelVersion: 'v1', fetchedAt: '2026-10-24T12:00:00Z'}})), /source data cannot be retrieved after/);
});

test('archive IDs cannot silently identify different frozen payloads', () => {
  assert.equal(historyRows([archive(), archive()], current(), {snapshotId: 'all'}).length, 1);
  const changed = archive({games: [game({predictions: {ridge: {...prediction, homeScore: 80}}})]});
  assert.throws(() => historyRows([archive(), changed], current()), /different archived payloads/);
});

test('quote import is atomic and rejects malformed or mislabeled book prices', () => {
  const good = quote();
  const mutations = [
    {gameId: null}, {homeMoneyline: -99}, {homeMoneyline: Infinity}, {homeMoneyline: Infinity, awayMoneyline: NaN}, {awayMoneyline: null},
    {homeSpread: -3, awaySpread: 4}, {total: -1}, {book: 'consensus'},
    {source: 'nflverse consensus'}, {sourceUrl: 'https://example.com/?apiKey=secret'},
    {apiKey: 'private'}, {evidence: {authorization: 'private'}}, {notes: 'Bearer abcdefghijklmnop'},
    {sourceUrl: 'http://example.com'}, {capturedAt: '2026-10-23T11:50:00'},
    {capturedAt: kickoff}, {providerUpdatedAt: '2026-10-24T12:00:00Z'}
  ];
  for (const mutation of mutations) {
    assert.throws(() => validateQuoteImport({schemaVersion: 1, quotes: [good, quote({id: 'bad', ...mutation})]}));
  }
  assert.equal(good.homeMoneyline, -150);
  assert.equal(validateQuoteImport({schemaVersion: 1, quotes: [good]}).quotes.length, 1);
});

test('quote IDs are immutable and duplicate equivalent JSON does not duplicate history', () => {
  const existing = [quote()];
  const reversedOrder = Object.fromEntries(Object.entries(quote()).reverse());
  assert.equal(mergeQuotes(existing, [reversedOrder]).length, 1);
  assert.throws(() => mergeQuotes(existing, [quote({total: 49})]), /different data/);
  assert.equal(existing[0].total, 47);
  assert.equal(mergeQuotes(existing, [quote({id: 'later', capturedAt: '2026-10-23T11:55:00Z'})]).length, 2);
});

test('the latest same-book quote observable by forecast time wins; later prices are opt-in', () => {
  const quotes = [
    quote({id: 'early', capturedAt: '2026-10-23T10:00:00Z', providerUpdatedAt: '2026-10-23T09:59:00Z'}),
    quote(), quote({id: 'later', capturedAt: '2026-10-24T12:00:00Z'}),
    quote({id: 'fd', book: 'fanduel', capturedAt: '2026-10-23T11:59:00Z'})
  ];
  assert.equal(quoteForRow(row(), quotes, {book: 'draftkings'}).id, 'dk-1');
  assert.equal(quoteForRow(row(), quotes, {book: 'draftkings', timing: 'kickoff'}).id, 'later');
  assert.equal(quoteForRow(row(), quotes, {book: 'fanduel'}).id, 'fd');
  assert.equal(quoteForRow(row(), [quote({gameId: 'another'})], {book: 'draftkings'}), null);
  assert.equal(quoteForRow(row(), [quote({home: 'BUF', away: 'KC'})], {book: 'draftkings'}), null);
});

test('postgame reported closing lines remain visible import data but never audited pregame odds', () => {
  const reported = validateQuote(quote({phase: 'reported-close', capturedAt: '2026-10-26T12:00:00Z', providerUpdatedAt: null}));
  assert.equal(reported.phase, 'reported-close');
  assert.equal(quoteForRow(row(), [reported], {book: 'draftkings', timing: 'kickoff'}), null);
  assert.equal(summarize([row()], [reported]).matched.games, 0);
});

test('same-book no-vig probability and model conditional win probability use the same binary outcome', () => {
  const comparison = compareRow(row(), [quote()], 'draftkings');
  const fairHome = 0.6 / (0.6 + 100 / 230);
  close(comparison.bookHomeProbability, fairHome);
  close(comparison.modelHomeProbability, 0.6);
  close(comparison.modelBrier, 0.16);
  close(comparison.bookBrier, (1 - fairHome) ** 2);
  assert.equal(comparison.modelCorrect, true);
  assert.equal(comparison.bookCorrect, true);
});

test('book/model accuracy comparisons use the identical matched-game denominator', () => {
  const first = row();
  const second = {...row({homeScore: 10, awayScore: 24}), id: 'second', gameId: '2026_07_SEA_BAL', home: 'BAL', away: 'SEA'};
  const summary = summarize([first, second], [quote()]);
  assert.equal(summary.completed, 2);
  assert.equal(summary.winner.games, 2);
  assert.equal(summary.winner.correct, 1);
  assert.equal(summary.matched.games, 1);
  assert.equal(summary.matched.model.games, 1);
  assert.equal(summary.matched.book.games, 1);
  assert.equal(summary.matched.model.correct, 1);
  assert.equal(summary.oddsMissing, 1);
  close(summary.scoreMAE, (3 + 0 + 14 + 4) / 4);
});

test('ties are excluded from binary bookmaker comparisons and exact line results are pushes', () => {
  const tied = row({homeScore: 24, awayScore: 24});
  const comparison = compareRow(tied, [quote({total: 48, homeSpread: 0, awaySpread: 0})], 'draftkings');
  assert.equal(comparison.actualWinner, 'tie');
  assert.equal(comparison.binaryEligible, false);
  assert.equal(comparison.modelBrier, null);
  assert.equal(comparison.totalResult, 'push');
  assert.equal(comparison.spreadResult, 'push');
  const summary = summarize([tied], [quote({total: 48, homeSpread: 0, awaySpread: 0})]);
  assert.equal(summary.matched.games, 0);
  assert.equal(summary.matched.tiesExcluded, 1);
  assert.equal(summary.matched.total.pushes, 1);
  assert.equal(summary.matched.total.graded, 0);
});

test('spread/total-only quotes do not become moneyline comparisons, and missing data has no fake zero metrics', () => {
  const linesOnly = quote({homeMoneyline: null, awayMoneyline: null});
  const summary = summarize([row()], [linesOnly]);
  assert.equal(summary.oddsAvailable, 1);
  assert.equal(summary.matched.games, 0);
  assert.equal(summary.matched.book.brier, null);
  assert.equal(summary.matched.spread.games, 1);
  assert.equal(summary.matched.spread.correct, 1);
  assert.equal(summary.matched.total.pushes, 1);
  const empty = summarize([]);
  assert.equal(empty.scoreMAE, null);
  assert.equal(empty.winner.accuracy, null);
  assert.equal(empty.matched.book.brier, null);
});

test('matched winner grades use the decisive conditional model rather than its three-way tie choice', () => {
  const tieLeaning = {...row(), prediction: {...prediction, homeWin: 0.3, awayWin: 0.2, tie: 0.5}};
  const comparison = compareRow(tieLeaning, [quote()], 'draftkings');
  assert.equal(comparison.predictedWinner, 'tie');
  assert.equal(comparison.modelCorrect, false);
  assert.equal(comparison.modelDecisiveWinner, 'home');
  assert.equal(comparison.modelBinaryCorrect, true);
  assert.equal(summarize([tieLeaning], [quote()]).matched.model.correct, 1);
});

test('matched winner accuracy excludes both book and model abstentions on both sides, while Brier retains them', () => {
  const balanced = {...row(), prediction: {...prediction, homeWin: 0.495, awayWin: 0.495, tie: 0.01}};
  let summary = summarize([balanced], [quote()]);
  assert.equal(summary.matched.games, 1);
  assert.equal(summary.matched.winnerGames, 0);
  assert.equal(summary.matched.model.games, 0);
  assert.equal(summary.matched.book.games, 0);
  assert.equal(summary.matched.model.brierGames, 1);
  assert.equal(summary.matched.book.brierGames, 1);
  summary = summarize([row()], [quote({homeMoneyline: -110, awayMoneyline: -110})]);
  assert.equal(summary.matched.model.games, 0);
  assert.equal(summary.matched.book.games, 0);
  assert.equal(summary.matched.book.brierGames, 1);
});
