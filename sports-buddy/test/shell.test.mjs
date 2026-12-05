import test from 'node:test';
import assert from 'node:assert/strict';
import {createShell, matchup, savedRecord} from './helpers.mjs';

test('saved records reject impossible dates, malformed ids, and dangling picks', async(t) => {
  const {dom, window, api} = await createShell();
  t.after(() => dom.window.close());
  const valid = savedRecord('nhl');

  for (const date of ['2026-02-29', '2026-00-14', '2026-13-01']) {
    assert.throws(() => api.validateSave({...valid, date}), /Invalid saved pick set/);
  }
  assert.throws(() => api.validateSave({...valid, createdAt: '2026-02-30T12:00:00.000Z'}), /Invalid saved pick set/);
  assert.throws(() => api.validateSave({...valid, id: ''}), /Invalid saved pick set/);
  assert.throws(() => api.validateSave({...valid, title: '   '}), /Invalid saved pick set/);
  assert.throws(() => api.validateSave({...valid, picks: []}), /Invalid saved pick set/);
  assert.throws(() => api.validateSave({...valid, picks: {}}), /Invalid saved winner/);
  assert.throws(() => api.validateSave({...valid, picks: {...valid.picks, missing: 'home'}}), /Invalid saved winner/);
  const completed = {...valid, games: [{...valid.games[0], completed: true, homeScore: 3, awayScore: 2}]};
  assert.throws(() => api.validateSave(completed), /Invalid saved winner/);
  window.localStorage.setItem('sports-buddy-nhl-saves', JSON.stringify([valid, {...valid}]));
  assert.throws(() => api.rows('nhl'), /duplicate/);
});

test('save captures the originating sport while its name dialog is open', async(t) => {
  const {dom, window, api} = await createShell();
  t.after(() => dom.window.close());
  api.navigate('nhl');
  const state = api.getState('nhl');
  state.games = [matchup()];
  state.picks = {g1: 'home'};
  const expected = api.forecast('nhl',state.games[0]);
  api.setAsk(() => {
    api.navigate('mlb');
    return Promise.resolve('NHL saved');
  });
  await api.savePicks();
  const saved = JSON.parse(window.localStorage.getItem('sports-buddy-nhl-saves'));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].sport, 'nhl');
  assert.equal(saved[0].title, 'NHL saved');
  assert.equal(saved[0].games[0].prediction.homeScore, expected.homeScore);
  assert.equal(saved[0].games[0].prediction.awayScore, expected.awayScore);
  assert.equal(window.localStorage.getItem('sports-buddy-mlb-saves'), null);
});

test('snapshot confirmation resets the captured sport after navigation', async(t) => {
  const {dom, api} = await createShell();
  t.after(() => dom.window.close());
  api.navigate('nhl');
  const state = api.getState('nhl');
  state.games = [matchup()];
  state.picks = {g1: 'home'};
  api.render();
  api.setAsk(() => {
    api.navigate('mlb');
    return Promise.resolve(true);
  });
  const button = dom.window.document.querySelector('[data-action="snapshot"]');
  button.dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true}));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(api.getState('nhl').games.length, 2);
  assert.equal(api.getState('nhl').origin, 'Bundled ESPN snapshot');
  assert.equal(Object.keys(api.getState('nhl').picks).length, 0);
});

test('rename and delete keep their captured sport after confirmation navigation', async(t) => {
  const {dom, window, api} = await createShell();
  t.after(() => dom.window.close());
  const record = savedRecord('nhl');
  window.localStorage.setItem('sports-buddy-nhl-saves', JSON.stringify([record]));

  api.navigate('nhl');
  api.getState('nhl').view = 'saved';
  api.render();
  api.setAsk(() => {
    api.navigate('mlb');
    return Promise.resolve('Renamed NHL');
  });
  dom.window.document.querySelector('[data-action="rename"]').dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true}));
  await new Promise(resolve => setTimeout(resolve, 0));
  let saved = JSON.parse(window.localStorage.getItem('sports-buddy-nhl-saves'));
  assert.equal(saved[0].title, 'Renamed NHL');
  assert.equal(window.localStorage.getItem('sports-buddy-mlb-saves'), null);

  api.navigate('nhl');
  api.getState('nhl').view = 'saved';
  api.render();
  api.setAsk(() => {
    api.navigate('mlb');
    return Promise.resolve(true);
  });
  dom.window.document.querySelector('[data-action="delete"]').dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true}));
  await new Promise(resolve => setTimeout(resolve, 0));
  saved = JSON.parse(window.localStorage.getItem('sports-buddy-nhl-saves'));
  assert.deepEqual(saved, []);
  assert.equal(window.localStorage.getItem('sports-buddy-mlb-saves'), null);
});

test('reopening then editing creates a new forecast while preserving the original snapshot', async(t) => {
  const {dom, window, api} = await createShell();
  t.after(() => dom.window.close());
  api.navigate('nhl');
  const state = api.getState('nhl');
  state.games = [matchup()];
  state.picks = {g1: 'home'};
  const originalForecast = api.forecast('nhl',state.games[0]);
  api.setAsk(() => Promise.resolve('Original NHL'));
  await api.savePicks();

  api.setAsk(() => Promise.resolve(true));
  dom.window.document.querySelector('[data-action="reopen"]').dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true}));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(api.getState('nhl').games[0].prediction.homeScore, originalForecast.homeScore);

  state.view = 'ratings';
  api.render();
  const homeInput = [...dom.window.document.querySelectorAll('[data-strength]')].find(input => input.getAttribute('aria-label') === 'Home Team adjustment');
  homeInput.value = '80';
  dom.window.document.querySelector('[data-action="apply-strengths"]').dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true}));
  await new Promise(resolve => setTimeout(resolve, 0));
  api.setAsk(() => Promise.resolve('Edited NHL'));
  await api.savePicks();

  const records = JSON.parse(window.localStorage.getItem('sports-buddy-nhl-saves'));
  assert.equal(records.length, 2);
  assert.equal(records[0].title, 'Original NHL');
  assert.equal(records[0].games[0].prediction.homeScore, originalForecast.homeScore);
  assert.notEqual(records[1].games[0].prediction.homeScore, records[0].games[0].prediction.homeScore);
});

test('corrupt storage prevents a save from overwriting the original value', async(t) => {
  const {dom, window, api} = await createShell();
  t.after(() => dom.window.close());
  api.navigate('nhl');
  const state = api.getState('nhl');
  state.games = [matchup()];
  state.picks = {g1: 'home'};
  window.localStorage.setItem('sports-buddy-nhl-saves', 'not-json');
  api.setAsk(() => Promise.resolve('Should not save'));
  await assert.rejects(api.savePicks());
  assert.equal(window.localStorage.getItem('sports-buddy-nhl-saves'), 'not-json');
});

test('wrong-sport and malformed imports leave existing saves untouched', async(t) => {
  const {dom, window, api} = await createShell();
  t.after(() => dom.window.close());
  const existing = savedRecord('nhl');
  window.localStorage.setItem('sports-buddy-nhl-saves', JSON.stringify([existing]));
  api.navigate('nhl');
  api.getState('nhl').view = 'saved';
  api.render();
  const input = dom.window.document.querySelector('#import-backup');
  const send = async backup => {
    const file = new window.File([JSON.stringify(backup)], 'backup.json', {type: 'application/json'});
    Object.defineProperty(input, 'files', {configurable: true, value: [file]});
    input.dispatchEvent(new dom.window.Event('change', {bubbles: true}));
    await new Promise(resolve => setTimeout(resolve, 0));
  };
  await send({format: 'sports-buddy-picks-v1', sport: 'mlb', records: [savedRecord('mlb')]});
  assert.deepEqual(JSON.parse(window.localStorage.getItem('sports-buddy-nhl-saves')), [existing]);
  await send({format: 'sports-buddy-picks-v1', sport: 'nhl', records: [{bad: true}]});
  assert.deepEqual(JSON.parse(window.localStorage.getItem('sports-buddy-nhl-saves')), [existing]);
});

test('failed schedule refresh keeps the prior slate and picks', async(t) => {
  const {dom, window, api} = await createShell();
  t.after(() => dom.window.close());
  api.navigate('nhl');
  const state = api.getState('nhl');
  state.games = [matchup()];
  state.picks = {g1: 'home'};
  api.render();
  dom.window.document.querySelector('#schedule-date').value = '2026-10-15';
  api.setAsk(() => Promise.resolve(true));
  window.fetch = async () => { throw new Error('offline'); };
  await api.loadSchedule();
  assert.equal(api.getState('nhl').games[0].id, 'g1');
  assert.equal(api.getState('nhl').picks.g1, 'home');
  assert.match(api.getState('nhl').error, /unavailable/);
});

test('custom matchups normalize spaces and keep distinct team identities',async t=>{
  const {dom,window,api}=await createShell();t.after(()=>window.close());
  api.navigate('nhl');api.getState('nhl').view='builder';api.render();
  const submit=(away,home)=>{
    const form=window.document.getElementById('custom-form');
    form.elements.away.value=away;form.elements.home.value=home;
    form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  };
  const before=api.getState('nhl').games.length;
  submit('A B','a  b');assert.equal(api.getState('nhl').games.length,before);
  submit('A-B','A B');
  const added=api.getState('nhl').games.at(-1);
  assert.notEqual(added.home.id,added.away.id);
});
