import test from 'node:test';
import assert from 'node:assert/strict';
import {createShell} from './helpers.mjs';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

function event(id, status, homeScore = 0, awayScore = 0) {
  return {
    id,
    date: `2026-10-17T${String(16 + Number(id.slice(-1))).padStart(2, '0')}:00:00Z`,
    name: `Away ${id} at Home ${id}`,
    status: {type: status},
    competitions: [{
      id,
      neutralSite: false,
      venue: {fullName: 'Test Stadium'},
      competitors: [
        {id: `${id}-home`, homeAway: 'home', team: {id: `${id}-home`, displayName: `Home ${id}`, abbreviation: 'HOM'}, score: String(homeScore)},
        {id: `${id}-away`, homeAway: 'away', team: {id: `${id}-away`, displayName: `Away ${id}`, abbreviation: 'AWA'}, score: String(awayScore)},
      ],
    }],
  };
}

test('only scheduled pregame events receive pick controls', async t => {
  const {window, api} = await createShell();
  t.after(() => window.close());

  const feed = {
    events: [
      event('in1', {name: 'STATUS_IN_PROGRESS', shortDetail:'In Progress', state: 'in', completed: false},10,7),
      event('post1', {name: 'STATUS_POSTPONED', state: 'pre', completed: false}),
      event('cancel1', {name: 'STATUS_CANCELED', state: 'post', completed: false}),
      event('scheduled1', {name: 'STATUS_SCHEDULED', state: 'pre', completed: false}),
      event('final1', {name: 'STATUS_FINAL', state: 'post', completed: true}, 24, 17),
    ],
  };

  api.navigate('cfb');
  const state = api.getState('cfb');
  state.games = api.parseFeed(feed);
  state.picks = {};
  state.trials = {};
  state.view = 'builder';
  api.render();

  assert.equal(state.games.find(game => game.id === 'in1').completed, false);
  assert.equal(state.games.find(game => game.id === 'post1').completed, false);
  assert.equal(state.games.find(game => game.id === 'cancel1').completed, false);
  assert.equal(state.games.find(game => game.id === 'scheduled1').completed, false);
  assert.equal(state.games.find(game => game.id === 'final1').completed, true);
  assert.equal(window.document.querySelectorAll('[data-action="pick"]').length, 2);

  state.focus='in1';state.view='matchup';api.render();
  const scoreboard=window.document.querySelector('.scoreboard');
  assert.match(scoreboard.textContent,/LIVE SCORE/);
  assert(!scoreboard.textContent.includes('estimated win chance'));
  assert.deepEqual([...scoreboard.querySelectorAll('.big-score')].map(el=>el.textContent),['7','10']);
  state.view='builder';api.render();

  const favorites = window.document.querySelector('[data-action="favorites"]');
  assert(favorites, 'Missing Fill favorites control');
  favorites.dispatchEvent(new window.MouseEvent('click', {bubbles: true}));
  await tick();
  assert.deepEqual(Object.keys(state.picks), ['scheduled1']);
  assert.equal(state.picks.scheduled1, 'home');
  api.setAsk(()=>Promise.resolve('Scheduled picks only'));
  await api.savePicks();
  const saved=JSON.parse(window.localStorage.getItem('sports-buddy-cfb-saves'));
  assert.equal(saved.length,1);
  assert.deepEqual(Object.keys(saved[0].picks),['scheduled1']);
});
