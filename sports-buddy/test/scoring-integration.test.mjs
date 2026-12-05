import test from 'node:test';
import assert from 'node:assert/strict';
import {createShell,savedRecord} from './helpers.mjs';

const click=async(window,selector)=>{
  const button=window.document.querySelector(selector);
  assert(button,`Missing control: ${selector}`);
  button.dispatchEvent(new window.MouseEvent('click',{bubbles:true}));
  await new Promise(resolve=>setTimeout(resolve,0));
};

test('NHL and college slates use distinct score pairs and totals from team history',async t=>{
  const {window,api}=await createShell();t.after(()=>window.close());
  for(const sport of ['nhl','cfb']){
    api.navigate(sport);
    const predictions=api.getState(sport).games.map(g=>api.forecast(sport,g));
    const pairs=new Set(predictions.map(p=>`${p.awayScore.toFixed(sport==='nhl'?2:1)}:${p.homeScore.toFixed(sport==='nhl'?2:1)}`));
    const totals=new Set(predictions.map(p=>(p.homeScore+p.awayScore).toFixed(1)));
    assert(pairs.size>1,`${sport}: every matchup has the same scores`);
    assert(totals.size>1,`${sport}: scoring total is fixed`);
    assert(predictions.every(p=>p.homeStats.games>0&&p.awayStats.games>0));
    assert(!/Earlier saved model/.test(window.document.querySelector('.forecast-source').textContent));
  }
});

test('MLB opponent scoring profile changes expected runs and repeated calls are stable',async t=>{
  const {window,api}=await createShell();t.after(()=>window.close());
  api.navigate('mlb');
  const game=api.getState('mlb').games[0],original=api.forecast('mlb',game);
  const teams=Object.keys(window.SPORTS_BUDDY_SCORING.mlb.teams);
  const alternatives=teams.filter(id=>id!==game.home.id&&id!==game.away.id).map(id=>api.forecast('mlb',{...game,away:{id}}));
  assert(alternatives.some(p=>Math.abs(p.homeScore-original.homeScore)>.05));
  assert(alternatives.some(p=>Math.abs(p.homeScore+p.awayScore-original.homeScore-original.awayScore)>.05));
  assert.equal(api.forecast('mlb',game).homeScore,original.homeScore);
  assert.equal(api.forecast('mlb',game).homeWin,original.homeWin);
});

test('all three sports save and reopen exact current-model inputs and manual adjustments',async t=>{
  const {window,api}=await createShell();t.after(()=>window.close());
  for(const sport of ['nhl','mlb','cfb']){
    api.navigate(sport);
    const state=api.getState(sport),game=state.games[0];
    state.strengths[game.home.id]=0;
    const expected=JSON.stringify(api.forecast(sport,game));
    await click(window,'[data-view="builder"]');
    await click(window,'[data-action="favorites"]');
    api.setAsk(()=>Promise.resolve(sport+' scoring test'));
    await api.savePicks();
    const stored=window.localStorage.getItem('sports-buddy-'+sport+'-saves');
    const saved=JSON.parse(stored)[0];
    assert.equal(JSON.stringify(saved.games[0].prediction),expected);
    assert(saved.games[0].prediction.homeStats.games>0);
    assert.equal(saved.games[0].prediction.homeStrength,0);
    assert.equal(saved.games[0].prediction.adjustmentsApplied,true);
    assert(saved.games[0].prediction.dataThrough);
    state.strengths[game.home.id]=100;
    api.setAsk(()=>Promise.resolve(true));
    await click(window,'[data-action="reopen"]');
    assert.equal(JSON.stringify(api.forecast(sport,state.games[0])),expected);
    assert.equal(window.localStorage.getItem('sports-buddy-'+sport+'-saves'),stored);
  }
});

test('legacy saved scores stay exact until explicit recalculation; original stored record survives',async t=>{
  const {window,api}=await createShell();t.after(()=>window.close());
  const record=savedRecord('nhl');
  Object.assign(record.games[0].prediction,{homeScore:3.09,awayScore:2.91,version:'editable-strength-v1'});
  const original=JSON.stringify([record]);
  window.localStorage.setItem('sports-buddy-nhl-saves',original);
  api.navigate('nhl');api.getState('nhl').view='saved';api.render();
  await click(window,'[data-action="reopen"]');
  let state=api.getState('nhl');
  assert.equal(api.forecast('nhl',state.games[0]).homeScore,3.09);
  assert.match(window.document.querySelector('.forecast-source').textContent,/Earlier saved model/);
  await click(window,'[data-action="matchup"]');
  await click(window,'[data-action="recalculate"]');
  state=api.getState('nhl');
  const updated=api.forecast('nhl',state.games[0]);
  assert.notEqual(updated.version,'editable-strength-v1');
  assert.notEqual(updated.homeScore,3.09);
  assert.equal(window.localStorage.getItem('sports-buddy-nhl-saves'),original);
  assert.equal(state.reopened,null);
  assert.equal(state.picks[state.games[0].id],'home');
});

test('ratings distinguish historical profiles from neutral adjustments and show unknown-team fallback',async t=>{
  const {window,api}=await createShell();t.after(()=>window.close());
  api.navigate('cfb');api.getState('cfb').view='ratings';api.render();
  const table=window.document.querySelector('table');
  assert.match(table.textContent,/Scored \/ game/);
  assert.match(table.textContent,/Allowed \/ game/);
  assert.match(table.textContent,/50 = none/);
  const state=api.getState('cfb'),game=state.games[0];
  const unknown={...game,home:{id:'custom-unknown',name:'Unknown',code:'UNK'}};
  state.games=[unknown];state.view='sim';api.render();
  assert.match(window.document.querySelector('.forecast-source').textContent,/one team uses league average/);
});
