import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

const root = new URL('..', import.meta.url);

export async function createShell({includeOriginals=false,url="https://sports-buddy.test/",setup}={}) {
  const html = await readFile(new URL('index.html', root), 'utf8');
  const dom = new JSDOM(html, {url, runScripts: 'outside-only'});
  const {window} = dom;
  window.scrollTo = () => {};
  window.HTMLDialogElement.prototype.showModal ??= function showModal() { this.open = true; };

  setup?.(window);
  const scripts = [];
  for (const file of ['data/sports-data.js', 'data/team-logos.js', 'data/scoring-data.js', 'src/score-core.js', 'src/market-core.js', 'src/team-logos.js', 'src/market-ui.js', 'data/team-colors.js', 'src/sport-themes.js', 'src/app.js']) {
    scripts.push(await readFile(new URL(file, root), 'utf8'));
  }
  if(includeOriginals)for(const file of ['src/nfl-picks.js','src/nfl-desk.js','src/nfl-settlement.js','src/nfl-recommender.js','src/sports-advisor-core.js','src/recommender-ui.js','src/sports-advisor-ui.js','src/originals.js'])scripts.push(await readFile(new URL(file,root),'utf8'));
  scripts.push(`${includeOriginals?'':'const originalConfig={};const originalViews={};'}window.__shell = {
    getBetting, showBetting, refreshBetting,
    getState, parseFeed, forecast: (id,game) => forecast(game,getState(id),leagues[id]), scoring,
    navigate,
    render,
    rows,
    validateSave,
    loadSchedule,
    savePicks,
    setAsk(fn) { ask = fn; },
    get active() { return active; }
  };`);
  window.eval(scripts.join('\n'));
  return {dom, window, api: window.__shell};
}

export function matchup(id = 'g1') {
  return {
    id,
    home: {id: `${id}-home`, name: 'Home Team', code: 'HOM', record: '0-0'},
    away: {id: `${id}-away`, name: 'Away Team', code: 'AWA', record: '0-0'},
    date: '2026-10-14T19:00:00Z',
    venue: 'Test Arena',
    neutral: false,
    completed: false,
    status: 'Scheduled'
  };
}

export function savedRecord(sport, id = `${sport}-save`, title = `${sport} picks`) {
  const game = matchup(`${id}-game`);
  return {
    id,
    sport,
    title,
    date: '2026-10-14',
    createdAt: '2026-10-14T12:00:00.000Z',
    fetched: '2026-10-14T12:00:00.000Z',
    origin: 'Test fixture',
    games: [{...game, prediction: {homeScore: 3, awayScore: 2, homeWin: .6, awayWin: .4, version: 'test'}}],
    picks: {[game.id]: 'home'}
  };
}
