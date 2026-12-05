import test from 'node:test';
import assert from 'node:assert/strict';
import {createHistoryView} from '../src/history-view.js';
import {JSDOM} from 'jsdom';

const ODDS_KEY = 'nfl-buddy-local:odds-history:v1';
const SAVES_KEY = 'nfl-buddy-local:saves:v1';
const game = {id: '2026_07_BUF_KC', season: 2026, week: 7, home: 'KC', away: 'BUF', kickoff: '2026-10-25T17:00:00Z', homeScore: 27, awayScore: 20, predictions: {ridge: {homeScore: 24, awayScore: 20, homeWin: 0.594, awayWin: 0.396, tie: 0.01}}};
const archive = {schemaVersion: 1, snapshotId: 'frozen-1', archivedAt: '2026-10-23T13:00:00Z', forecastKnownAt: '2026-10-23T12:00:00Z', forecastKnownAtEvidence: {type: 'local-git-commit'}, sourceMeta: {modelVersion: 'old-version'}, models: [{id: 'ridge', version: 'old-version'}], games: [game]};
const quote = {id: 'dk-1', gameId: game.id, home: game.home, away: game.away, kickoff: game.kickoff, book: 'draftkings', capturedAt: '2026-10-23T11:50:00Z', providerUpdatedAt: null, source: 'The Odds API / DraftKings', sourceUrl: 'https://the-odds-api.com/', phase: 'pregame', homeMoneyline: -150, awayMoneyline: 130, homeSpread: -3, awaySpread: 3, total: 47};
const stored = () => {
  const map = new Map([[SAVES_KEY, '[{"id":"existing-private-pick"}]']]);
  return {map, getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value)};
};
function setup(t, storage = stored(), bundledQuotes = [], extras={}) {
  const notices = [], redraws = [];
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async url => ({ok: true, json: async () => String(url).includes('forecast-history') ? {schemaVersion: 1, archives: [archive]} : {schemaVersion: 1, quotes: bundledQuotes}});
  t.after(() => { globalThis.fetch = oldFetch; });
  const view = createHistoryView({getData: () => ({games: [game]}), redraw: () => redraws.push(true), notify: (...args) => notices.push(args), storage,...extras});
  return {view, notices, redraws, storage};
}
const changeEvent = value => {
  const input = {files: [{size: JSON.stringify(value).length, text: async () => JSON.stringify(value)}]};
  return {type: 'change', target: {closest: selector => selector === '[data-history-import]' ? input : null}};
};

test('hosted NFL history captures through the backend without a provider-key field',async t=>{
  let calls=0;
  const host={mode:'hosted',requestOdds:async params=>{
    calls++;assert.deepEqual(params,{sport:'nfl'});
    return {cached:true,fetchedAt:'2026-10-23T11:50:00Z',data:[{id:'a'.repeat(32),sport_key:'americanfootball_nfl',home_team:'Kansas City Chiefs',away_team:'Buffalo Bills',commence_time:game.kickoff,bookmakers:[{key:'draftkings',markets:[{key:'h2h',outcomes:[{name:'Kansas City Chiefs',price:-150},{name:'Buffalo Bills',price:130}]}]}]}]};
  }};
  const {view,storage,notices}=setup(t,stored(),[],{getHostedConnection:()=>host});
  await view.load();
  const dom=new JSDOM(view.render({season:2026,week:7,model:'ridge'}));t.after(()=>dom.window.close());
  assert.equal(dom.window.document.querySelector('[data-history-key]'),null);
  globalThis.fetch=async()=>{throw Error('No direct provider request allowed.');};
  const button={dataset:{historyAction:'connect'},disabled:false};
  await view.handle({type:'click',target:{closest:s=>s==='[data-history-action]'?button:null}});
  assert.equal(calls,1);assert.equal(notices.at(-1)[1],undefined);
  assert.equal(JSON.parse(storage.getItem(ODDS_KEY)).quotes[0].capturedAt,'2026-10-23T11:50:00Z');
});

test('the history view renders frozen scores, matching finals, book coverage and provenance', async t => {
  const {view} = setup(t, stored(), [quote]);
  await view.load();
  const html = view.render({season: 2026, week: 7, model: 'ridge'});
  assert.match(html, /Final: BUF 20 · KC 27/);
  assert.match(html, /BUF 20\.0 · KC 24\.0/);
  assert.match(html, /old-version/);
  assert.match(html, /1 matched finals/);
  assert.match(html, /0 matched finals/);
  assert.match(html, /No recorded odds by forecast time/);
  assert.match(html, /local Git timestamp evidence/);
});

test('imports persist only odds and preserve saved picks; conflicting immutable IDs leave storage intact', async t => {
  const {view, storage, notices, redraws} = setup(t);
  await view.load();
  const savedBefore = storage.getItem(SAVES_KEY);
  await view.handle(changeEvent({schemaVersion: 1, quotes: [quote]}));
  const oddsBefore = storage.getItem(ODDS_KEY);
  assert.equal(JSON.parse(oddsBefore).quotes.length, 1);
  assert.equal(storage.getItem(SAVES_KEY), savedBefore);
  assert.equal(redraws.length, 1);
  await view.handle(changeEvent({schemaVersion: 1, quotes: [{...quote, homeMoneyline: -160}]}));
  assert.equal(storage.getItem(ODDS_KEY), oddsBefore);
  assert.equal(storage.getItem(SAVES_KEY), savedBefore);
  assert.match(notices.at(-1)[0], /different data/);
  assert.equal(notices.at(-1)[1], true);
});

test('history exports can be reimported and unknown/secret fields do not enter browser storage', async t => {
  const {view, storage, notices} = setup(t);
  await view.load();
  await view.handle(changeEvent({schemaVersion: 1, archives: [archive], odds: {schemaVersion: 1, quotes: [quote]}}));
  assert.equal(JSON.parse(storage.getItem(ODDS_KEY)).quotes.length, 1);
  const before = storage.getItem(ODDS_KEY);
  await view.handle(changeEvent({schemaVersion: 1, quotes: [{...quote, id: 'dangerous', apiKey: 'do-not-store'}]}));
  assert.equal(storage.getItem(ODDS_KEY), before);
  assert.doesNotMatch(before, /do-not-store/);
  assert.equal(notices.at(-1)[1], true);
});

test('unreadable odds storage is left intact and prevents imports without touching saved picks', async t => {
  const storage = stored();
  storage.setItem(ODDS_KEY, 'broken JSON');
  const before = new Map(storage.map);
  const {view, notices} = setup(t, storage);
  await view.load();
  assert.match(view.render({season: 2026, week: 7, model: 'ridge'}), /Saved odds could not be read/);
  await view.handle(changeEvent({schemaVersion: 1, quotes: [quote]}));
  assert.deepEqual(storage.map, before);
  assert.match(notices.at(-1)[0], /left intact/);
});
