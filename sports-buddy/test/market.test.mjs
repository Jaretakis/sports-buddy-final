import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../src/market-core.js', import.meta.url), 'utf8');
const module = { exports: {} };
vm.runInNewContext(source, { module, exports: module.exports, globalThis: {} });
const OddsCore = module.exports;

const future = '2026-10-16T16:00:00.000Z';
const now = Date.parse('2026-10-15T12:00:00.000Z');
const recent = '2026-10-15T11:55:00.000Z';
const old = '2026-10-14T12:00:00.000Z';

const quote = (overrides = {}) => ({
  eventId: 'event-1',
  bookKey: 'book-1',
  book: 'Book 1',
  market: 'h2h',
  selection: 'Home',
  participant: '',
  line: null,
  odds: -110,
  start: future,
  updated: recent,
  ...overrides,
});

test('American odds and EV math handle strings, pushes, and uncertainty', () => {
  assert.equal(OddsCore.american(' evs '), 100);
  assert.equal(OddsCore.decimal('-110'), 1 + 100 / 110);
  assert.equal(OddsCore.implied(100), 0.5);
  const fair = OddsCore.noVig([-110, -110]);
  assert.deepEqual(fair.probabilities, [0.5, 0.5]);
  assert.equal(Number(fair.overround.toFixed(6)), Number((2 / (1 + 100 / 110) - 1).toFixed(6)));

  const ev = OddsCore.expectation(-110, 0.5, 0.1);
  assert.equal(Number(ev.breakEven.toFixed(6)), Number((0.9 / (1 + 100 / 110)).toFixed(6)));
  assert.equal(Number(ev.ev.toFixed(6)), Number((0.5 * (100 / 110) - 0.4).toFixed(6)));
  assert.equal(OddsCore.assess(-110, 0.5, 0, 0.05).classification, 'Uncertain across your range');
  assert.equal(OddsCore.parseLine('Under 2.5'), 2.5);
  assert.equal(OddsCore.parseLine('O 2.5'), 2.5);
});

test('groupPrices chooses valid, latest per-book quotes and prefers fresh quotes', () => {
  const liveNow = Date.now();
  const liveStart = new Date(liveNow + 24 * 60 * 60 * 1000).toISOString();
  const liveRecent = new Date(liveNow - 5 * 60 * 1000).toISOString();
  const liveOld = new Date(liveNow - 24 * 60 * 60 * 1000).toISOString();
  const rows = [
    quote({ odds: 200, updated: 'not-a-date', start: liveStart }),
    quote({ odds: 150, updated: liveRecent, start: liveStart }),
    quote({ bookKey: 'book-2', book: 'Book 2', odds: 130, updated: liveOld, start: liveStart }),
    quote({ bookKey: 'book-3', book: 'Book 3', odds: 120, updated: liveRecent, start: liveStart }),
    quote({ bookKey: 'book-4', book: 'Book 4', odds: 180, updated: liveRecent, start: 'not-a-date' }),
  ];
  const groups = OddsCore.groupPrices(rows);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].books, 4);
  assert.equal(groups[0].best.bookKey, 'book-1');
  assert.equal(groups[0].recentBooks, 2);
  assert.equal(groups[0].quotes.find(row => row.bookKey === 'book-1').odds, 150);
});

test('marketPairs only normalizes complete mutually exclusive two-way markets', () => {
  const h2h = [quote({ selection: 'Home' }), quote({ selection: 'Away' })];
  assert.equal(OddsCore.marketPairs(h2h).size, 2);
  assert.equal(OddsCore.marketPairs([
    quote({ bookKey: undefined, book: 'Book A', selection: 'Home' }),
    quote({ bookKey: undefined, book: 'Book B', selection: 'Away' }),
  ]).size, 0);

  const incomplete = [quote({ selection: 'Home' })];
  assert.equal(OddsCore.marketPairs(incomplete).size, 0);
  const sameSide = [quote({ selection: 'Home' }), quote({ selection: 'Home', odds: 120 })];
  assert.equal(OddsCore.marketPairs(sameSide).size, 0);
  const threeWay = [
    quote({ selection: 'Home', marketOutcomeCount: 3 }),
    quote({ selection: 'Away', marketOutcomeCount: 3 }),
    quote({ selection: 'Draw', marketOutcomeCount: 3 }),
  ];
  assert.equal(OddsCore.marketPairs(threeWay).size, 0);

  const spreadRows = [
    quote({ market: 'spreads', selection: 'Home', line: -3 }),
    quote({ market: 'spreads', selection: 'Away', line: 3 }),
  ];
  assert.equal(OddsCore.marketPairs(spreadRows).size, 2);
  assert.equal(OddsCore.marketPairs([
    spreadRows[0],
    { ...spreadRows[1], line: null },
  ]).size, 0);

  const totals = [
    quote({ market: 'totals', selection: 'Over', line: 2.5 }),
    quote({ market: 'totals', selection: 'Under', line: 2.5 }),
  ];
  assert.equal(OddsCore.marketPairs(totals).size, 2);
  assert.equal(OddsCore.marketPairs([
    totals[0],
    { ...totals[1], selection: 'Push' },
  ]).size, 0);
});

test('freshness treats missing or invalid dates as snapshots', () => {
  assert.equal(OddsCore.freshness({ state: 'post', updated: recent, start: future }, now), 'Final / historical');
  assert.equal(OddsCore.freshness({ state: 'in', updated: recent, start: future }, now), 'In play');
  assert.equal(OddsCore.freshness({ updated: null, start: future }, now), 'Snapshot');
  assert.equal(OddsCore.freshness({ updated: recent, start: 'invalid' }, now), 'Snapshot');
  assert.equal(OddsCore.freshness({ updated: recent, start: future }, now), 'Recently fetched');
  assert.equal(OddsCore.freshness({ updated: old, start: future }, now), 'Stale');
  assert.equal(OddsCore.freshness({ updated: '2026-10-15T12:02:00.000Z', start: future }, now), 'Clock mismatch');
});

test('ESPN adapter skips malformed events but preserves invalid-date quotes as snapshots', () => {
  const parsed = OddsCore.fromEspn({
    events: [
      { id: 'bad', competitions: [] },
      {
        id: 42,
        date: 'invalid-date',
        name: 'Away at Home',
        competitions: [{
          competitors: [
            { homeAway: 'home', team: { displayName: 'Home' } },
            { homeAway: 'away', team: { displayName: 'Away' } },
          ],
          odds: [{
            provider: { id: 7, displayName: 'Public Book' },
            moneyline: { home: { close: { odds: '-110' } }, away: { close: { odds: '+100' } } },
          }],
        }],
      },
    ],
  }, { sport: 'nfl', fetchedAt: recent });
  assert.equal(parsed.events.length, 1);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0].eventId, '42');
  assert.equal(OddsCore.freshness(parsed.rows[0], now), 'Snapshot');
  assert.throws(() => OddsCore.fromEspn(null, { sport: 'nfl' }), /Unsupported ESPN response/);
});

test('Odds API adapter validates shape, marks invalid dates unknown, and records outcome count', () => {
  const parsed = OddsCore.fromOddsApi({
    id: 'api-event',
    home_team: 'Home',
    away_team: 'Away',
    commence_time: 'bad-date',
    bookmakers: [{
      key: 'book-a',
      title: 'Book A',
      markets: [
        { key: 'h2h', outcomes: [
          { name: 'Home', price: -110 },
          { name: 'Away', price: 100 },
          { name: 'Draw', price: 400 },
        ] },
        { key: 'totals', outcomes: [
          { name: 'Over', price: -110, point: 2.5 },
        ] },
        { key: 'player_points', outcomes: [
          { name: 'Over', description: 'Player A', price: -110, point: 20.5 },
          { name: 'Under', description: 'Player A', price: -110, point: 20.5 },
          { name: 'Over', description: 'Player B', price: 100, point: 15.5 },
          { name: 'Under', description: 'Player B', price: -120, point: 15.5 },
        ] },
        { key: 'spreads', outcomes: 'not-an-array' },
      ],
    }],
  }, { sport: 'soccer', fetchedAt: 'also-bad' });
  assert.equal(parsed.events[0].state, 'unknown');
  assert.equal(parsed.rows.length, 8);
  assert.equal(parsed.rows[0].marketOutcomeCount, 3);
  assert.equal(parsed.rows.find(row => row.participant === 'Player A').marketOutcomeCount, 2);
  assert.equal(OddsCore.freshness(parsed.rows[0], now), 'Snapshot');
  assert.equal(OddsCore.marketPairs(parsed.rows).size, 4);
  assert.throws(() => OddsCore.fromOddsApi({ id: '', home_team: 'H', away_team: 'A', bookmakers: [] }, { sport: 'x' }), /Unsupported odds response/);
});

const ledgerRow = (overrides = {}) => ({
  id: 'bet-1', odds: -110, stake: 1, result: 'win',
  placedAt: '2026-10-15T10:00:00.000Z', start: future,
  settledAt: '2026-10-16T20:00:00.000Z',
  ...overrides,
});

test('ledger validation enforces timestamps and exact closing market identity', () => {
  assert.throws(() => OddsCore.validateLedger([ledgerRow({ placedAt: future })]), /recorded price must precede game start/);
  assert.throws(() => OddsCore.validateLedger([ledgerRow({ probability: 0.6 })]), /forecast timestamp/);
  assert.throws(() => OddsCore.validateLedger([ledgerRow({ closingOdds: -120, marketKey: 'a', closingMarketKey: 'b' })]), /exact same market/);
  const valid = OddsCore.validateLedger([ledgerRow({ probability: 0.6, forecastAt: '2026-10-15T09:00:00.000Z', closingOdds: -120, marketKey: 'same', closingMarketKey: 'same' })]);
  assert.equal(valid.length, 1);
});

test('ledgerStats excludes void turnover and counts pushes separately', () => {
  const stats = OddsCore.ledgerStats([
    ledgerRow({ id: 'win', result: 'win', odds: 100, stake: 2, probability: 0.5, forecastAt: '2026-10-15T09:00:00.000Z' }),
    ledgerRow({ id: 'loss', result: 'loss', odds: -110, settledAt: '2026-10-16T21:00:00.000Z' }),
    ledgerRow({ id: 'push', result: 'push', settledAt: '2026-10-16T22:00:00.000Z' }),
    ledgerRow({ id: 'void', result: 'void', stake: 5, settledAt: '2026-10-16T23:00:00.000Z' }),
  ]);
  assert.equal(stats.records, 4);
  assert.equal(stats.staked, 4);
  assert.equal(stats.wins, 1);
  assert.equal(stats.losses, 1);
  assert.equal(stats.pushes, 1);
  assert.equal(stats.voids, 1);
  assert.equal(stats.profit, 1);
  assert.equal(stats.drawdownOrder, 'settledAt');
});
