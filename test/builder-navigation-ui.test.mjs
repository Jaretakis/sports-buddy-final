import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {mountBracketBuilder} from '../src/bracket-builder-ui.js';

const baseline=JSON.parse(await readFile(new URL('./fixtures/baseline.json',import.meta.url),'utf8')).historical_logistic;

function setup(){
  const dom=new JSDOM('<section></section>');
  const root=dom.window.document.querySelector('section');
  const ui=mountBracketBuilder({
    root,
    probability:()=>.75,
    bracketApp:{snapshot:()=>structuredClone(baseline),modelWinProbability:()=>.75},
    save:async record=>({id:'11111111-1111-4111-8111-111111111111',...record})
  });
  return {dom,root,ui};
}

test('early rounds show one selected region while preserving picks across region changes',()=>{
  const app=setup();
  try{
    const regionNav=app.root.querySelector('[data-regions]');
    assert.deepEqual([...regionNav.querySelectorAll('button')].map(button=>button.textContent),['East','West','Midwest','South']);
    assert.deepEqual([...app.root.querySelectorAll('.bb-builder-games h3')].map(heading=>heading.textContent),['East']);

    const eastTeam=app.root.querySelector('.bb-pick-team');
    const eastName=eastTeam.querySelector('.bb-pick-team-name').textContent;
    eastTeam.click();
    regionNav.querySelector('button:nth-child(2)').click();
    assert.deepEqual([...app.root.querySelectorAll('.bb-builder-games h3')].map(heading=>heading.textContent),['West']);
    assert.equal(app.root.querySelector('.bb-pick-team-name').textContent===eastName,false);

    regionNav.querySelector('button').click();
    assert.equal(app.root.querySelector('.bb-pick-team[aria-pressed="true"] .bb-pick-team-name').textContent,eastName);
  }finally{app.ui.cleanup();app.dom.window.close();}
});

test('national rounds hide regional navigation and show only national matchups',()=>{
  const app=setup();
  try{
    app.root.querySelector('[data-rounds] button:nth-child(5)').click();
    assert.equal(app.root.querySelector('[data-regions]').hidden,true);
    assert.deepEqual([...app.root.querySelectorAll('.bb-builder-games h3')].map(heading=>heading.textContent),['National']);
    assert.equal(app.root.querySelectorAll('.bb-pick').length,2);
    app.root.querySelector('[data-rounds] button:nth-child(6)').click();
    assert.equal(app.root.querySelector('[data-regions]').hidden,true);
    assert.deepEqual([...app.root.querySelectorAll('.bb-builder-games h3')].map(heading=>heading.textContent),['National']);
    assert.equal(app.root.querySelectorAll('.bb-pick').length,1);
  }finally{app.ui.cleanup();app.dom.window.close();}
});

test('selected winners expose a checkmark, Your pick badge, seed, and model probability',()=>{
  const app=setup();
  try{
    const team=app.root.querySelector('.bb-pick-team');const name=team.querySelector('.bb-pick-team-name').textContent;team.click();
    const selected=app.root.querySelector(`.bb-pick-team[aria-pressed="true"]`);
    assert.equal(selected.querySelector('.bb-pick-team-name').textContent,name);
    assert.match(selected.textContent,/✓/);
    assert.match(selected.textContent,/Your pick/);
    assert.match(selected.textContent,/#\d+/);
    assert.match(selected.textContent,/Model probability: 75\.0%/);
  }finally{app.ui.cleanup();app.dom.window.close();}
});

test('clearing an early winner updates progress and explains why saving stays disabled',()=>{
  const app=setup();
  try{
    app.root.querySelector('[data-import]').click();
    assert.equal(app.root.querySelector('[data-save-custom]').disabled,false);
    const first=app.root.querySelector('.bb-pick-team');
    const firstName=first.querySelector('.bb-pick-team-name').textContent;
    const other=[...app.root.querySelectorAll('.bb-pick-team')].find(button=>button.querySelector('.bb-pick-team-name').textContent!==firstName);
    assert.ok(other);
    other.click();
    assert.match(app.root.querySelector('[data-progress]').textContent,/\d+ \/ 63 winners picked/);
    assert.match(app.root.querySelector('[data-picks-remaining]').textContent,/\d+ picks remaining/);
    assert.equal(app.root.querySelector('[data-save-custom]').disabled,true);
    assert.match(app.root.querySelector('[data-save-reason]').textContent,/all 63 winners/i);
  }finally{app.ui.cleanup();app.dom.window.close();}
});

test('builder exposes one sticky bottom action bar with stable controls',()=>{
  const app=setup();
  try{
    const bar=app.root.querySelector('[data-builder-bottom-bar]');
    assert.ok(bar);
    assert.equal(bar.querySelectorAll('[data-progress]').length,1);
    assert.equal(bar.querySelectorAll('[data-back]').length,1);
    assert.equal(bar.querySelectorAll('[data-next]').length,1);
    assert.equal(bar.querySelectorAll('[data-save-custom]').length,1);
    assert.equal(app.root.querySelectorAll('[data-save-custom]').length,1);
  }finally{app.ui.cleanup();app.dom.window.close();}
});

test('round and region navigation reveals the newly rendered matchups when supported',()=>{
  const app=setup();
  try{
    const games=app.root.querySelector('[data-games]');let calls=0,optionsSeen;
    games.scrollIntoView=options=>{calls++;optionsSeen=options;};
    app.root.querySelector('[data-rounds] button:nth-child(2)').click();
    app.root.querySelector('[data-regions] button:nth-child(2)').click();
    assert.equal(calls,2);
    assert.deepEqual(optionsSeen,{block:'start',behavior:'smooth'});
  }finally{app.ui.cleanup();app.dom.window.close();}
});

test('keyboard navigation restores focus to the replacement round or region control',()=>{
  const app=setup();
  try{
    const roundButton=app.root.querySelector('[data-rounds] button:nth-child(2)');
    roundButton.focus();roundButton.click();
    assert.equal(app.dom.window.document.activeElement.textContent,'Round of 32');
    const regionButton=app.root.querySelector('[data-regions] button:nth-child(2)');
    regionButton.focus();regionButton.click();
    assert.equal(app.dom.window.document.activeElement.textContent,'West');
  }finally{app.ui.cleanup();app.dom.window.close();}
});

test('matchup reveal uses instant scrolling when reduced motion is preferred',()=>{
  const app=setup();
  try{
    app.dom.window.matchMedia=()=>({matches:true});
    const games=app.root.querySelector('[data-games]');let optionsSeen;
    games.scrollIntoView=options=>{optionsSeen=options;};
    app.root.querySelector('[data-rounds] button:nth-child(2)').click();
    assert.deepEqual(optionsSeen,{block:'start',behavior:'auto'});
  }finally{app.ui.cleanup();app.dom.window.close();}
});
