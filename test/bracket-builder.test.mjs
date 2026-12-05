import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {createBracketBuilder} from '../src/bracket-builder.js';
import {mountBracketBuilder} from '../src/bracket-builder-ui.js';
import {parseBracket} from '../supabase/functions/_shared/snapshot.js';
import {loadLegacy} from './helpers/legacy.mjs';
const baseline=JSON.parse(await readFile('test/fixtures/baseline.json','utf8'));
function fill(builder,second=false){
  for(let i=0;i<63;i++){
    const game=builder.games().find(g=>g.team1&&g.team2&&!g.winner);
    assert.ok(game);builder.pick(game.id,second?game.team2:game.team1);
  }
}
test('manual picks progress through all 63 games and serialize as a valid private save',()=>{
  const builder=createBracketBuilder(()=>.75);assert.equal(builder.games().filter(g=>g.team1&&g.team2).length,32);
  assert.throws(()=>builder.record('Incomplete'),/63/);
  fill(builder);const record=parseBracket(builder.record('My picks'));
  assert.equal(record.snapshot.champion,'Duke');assert.equal(record.model,'historical_logistic');
  assert.equal(builder.grade().score,100);assert.equal(builder.grade().letter,'A');
  assert.equal(builder.grade().completed,63);
});
test('changing an early pick clears its downstream games while preserving other regions',()=>{
  const builder=createBracketBuilder(()=>.75);fill(builder);
  builder.pick('east-r64-0','Siena');
  const games=builder.games();assert.equal(games.find(g=>g.id==='east-r32-0').winner,null);
  assert.equal(games.find(g=>g.id==='west-e8-0').winner,'Arizona');
  assert.equal(games.find(g=>g.id==='championship').winner,null);
  assert.throws(()=>builder.pick('east-r64-0','Arizona'),/matchup/);
});
test('grading penalizes risky picks and cannot grade an incomplete bracket',()=>{
  const builder=createBracketBuilder(()=>.75);assert.equal(builder.grade().letter,null);
  fill(builder,true);assert.equal(builder.grade().score,33);assert.equal(builder.grade().letter,'F');
  assert.ok(builder.grade().risks.every(g=>g.probability===.25));
});
test('a championship underdog carries late-round weight and cannot show perfect support',()=>{
  const builder=createBracketBuilder(()=>.75);fill(builder);
  const final=builder.games().find(g=>g.id==='championship');builder.pick(final.id,final.team2);
  // Six rounds each contribute 32 weighted games: 192 × .75 = 144.
  // A championship underdog loses 32 × (.75 − .25) = 16 support points.
  assert.equal(builder.grade().score,88);assert.equal(builder.grade().letter,'B');
});
test('importing a saved bracket preserves exact winners and allows editing',()=>{
  const builder=createBracketBuilder(()=>.75);builder.import(baseline.historical_logistic);
  const record=parseBracket(builder.record('Imported'));
  assert.equal(record.snapshot.champion,baseline.historical_logistic.champion);
  for(const region of ['east','west','midwest','south']){
    assert.deepEqual(record.snapshot[region].r64.map(g=>g.winner),baseline.historical_logistic[region].r64.map(g=>g.winner));
  }
});
test('saved edits preserve each source model and unchanged game probabilities',()=>{
  for(const model of ['original','historical_logistic','seed_only']){
    const builder=createBracketBuilder(()=>.75);builder.import(baseline[model]);
    const options={model,preserveImported:true,matchupProbability:()=>.6};
    assert.deepEqual(builder.record('Same picks',options).snapshot,baseline[model]);
    const first=builder.games()[0];builder.pick(first.id,first.winner);
    assert.deepEqual(builder.record('Same selected winner',options).snapshot,baseline[model]);
    const final=builder.games().find(game=>game.id==='championship');
    builder.pick(final.id,final.winner===final.team1?final.team2:final.team1);
    const edited=builder.record('Edited',options);
    assert.equal(edited.model,model);assert.deepEqual(edited.snapshot.east,baseline[model].east);
    assert.equal(edited.snapshot.championship.winPct,edited.snapshot.championship.winner===final.team1?.6:.4);
  }
});
test('new original-model matchups use the probability implied by its existing simulation',async()=>{
  const app=loadLegacy(await readFile('index.html','utf8'));
  try{
    const p=app.window.bracketApp.modelWinProbability('Duke','Arizona','original');
    const reverse=app.window.bracketApp.modelWinProbability('Arizona','Duke','original');
    assert.ok(Math.abs(p+reverse-1)<1e-12);
    const sampled=app.window.eval("simGame(TM['Duke'],TM['Arizona'],100000,true)");
    const sampledP=sampled.winner.name==='Duke'?sampled.winPct:1-sampled.winPct;
    assert.ok(Math.abs(p-sampledP)<.006);
    assert.equal(app.window.bracketApp.model(),'original');assert.equal(app.window.bracketApp.snapshot(),null);
  }finally{app.close();}
});
test('builder UI saves all custom picks and retains them after a failed save',async()=>{
  const dom=new JSDOM('<section></section>');const root=dom.window.document.querySelector('section');let saved,fail=true;
  const ui=mountBracketBuilder({root,probability:()=>.75,bracketApp:{snapshot:()=>baseline.historical_logistic},save:async record=>{
    if(fail)throw Error('Sign in with Google');saved=record;
  }});
  const tick=()=>new Promise(r=>setTimeout(r,0));
  try{
    root.querySelector('[data-import]').click();assert.equal(root.querySelector('[data-save-custom]').disabled,false);
    root.querySelector('[data-save-custom]').click();await tick();assert.match(root.textContent,/Sign in with Google/);
    assert.match(root.querySelector('[data-progress]').textContent,/63/);
    fail=false;root.querySelector('[data-save-custom]').click();await tick();
    assert.equal(parseBracket(saved).snapshot.champion,baseline.historical_logistic.champion);
    assert.match(root.querySelector('[data-builder-status]').textContent,/saved/i);
  }finally{ui.cleanup();dom.window.close();}
});
