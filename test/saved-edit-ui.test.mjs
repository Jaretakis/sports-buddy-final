import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {mountPrivateBrackets} from '../src/private-brackets.js';
import {mountBracketBuilder} from '../src/bracket-builder-ui.js';
const fixture=JSON.parse(await readFile(new URL('./fixtures/baseline.json',import.meta.url),'utf8')).original;
const id='11111111-1111-4111-8111-111111111111';
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));

function setup(){
  const dom=new JSDOM('<button id="builderTab">Build My Bracket</button><button id="simTab">Bracket Sim</button><details></details><section id="panel-builder"></section>');
  const document=dom.window.document,root=document.querySelector('details'),builderRoot=document.querySelector('section');
  document.getElementById('builderTab').onclick=()=>builderRoot.classList.add('active');
  let saved=null,fail=false,change,lastSaveId,loadGate,saveGate;
  const saves=[];
  const auth={getSession:async()=>({user:{id:'user-a'}}),onChange:fn=>{change=fn;return {unsubscribe(){}};}};
  const bracketApp={snapshot:()=>structuredClone(fixture),model:()=> 'original',modelWinProbability:()=>.6,restore(){},reset(){}};
  const api={request:async(path,options)=>{
    if(options?.method==='POST'){saved={...structuredClone(options.body),id};return saved;}
    if(path==='/api/me')return {is_owner:false};
    if(path==='/api/featured')return [];
    if(path==='/api/brackets')return saved?[{id,title:saved.title,season:2026}]:[];
    if(path==='/api/brackets/'+id){await loadGate;return structuredClone(saved);}
    throw Error('Unexpected API route');
  }};
  const editor=mountBracketBuilder({root:builderRoot,probability:()=>.75,bracketApp,save:async(record,savedId)=>{
    lastSaveId=savedId;saves.push({record:structuredClone(record),savedId});
    await saveGate;
    if(fail)throw Error('Retry later');
    saved={...structuredClone(record),id:savedId??id};return saved;
  }});
  const cleanup=mountPrivateBrackets({root,auth,api,bracketApp,editor});
  return {dom,root,builderRoot,editor,saves,saved:()=>saved,lastSaveId:()=>lastSaveId,fail:v=>{fail=v;},change:next=>change(next),
    holdLoad:()=>{let release;loadGate=new Promise(resolve=>{release=resolve;});return release;},
    holdSave:()=>{let release;saveGate=new Promise(resolve=>{release=resolve;});return release;},
    cleanup(){cleanup();editor.cleanup();dom.window.close();}};
}

test('generate, save, edit from the saved list, and save changed picks to the same record',async()=>{
  const app=setup();
  try{
    await tick();app.root.querySelector('[data-save]').click();await tick();
    assert.deepEqual(app.saved().snapshot,fixture);
    const edit=[...app.root.querySelectorAll('button')].find(b=>b.textContent==='Edit');
    assert.ok(edit,'saved private brackets need a direct Edit action');edit.click();await tick();
    assert.equal(app.builderRoot.classList.contains('active'),true);
    assert.equal(app.builderRoot.querySelector('[data-custom-title]').value,app.saved().title);
    assert.equal(app.builderRoot.querySelector('[data-progress]').textContent,'63 / 63 winners picked');
    assert.equal(app.editor.draft().snapshot.champion,fixture.champion);
    [...app.builderRoot.querySelectorAll('[data-rounds] button')].find(b=>b.textContent==='Championship').click();
    const other=fixture.championship.team1===fixture.champion?fixture.championship.team2:fixture.championship.team1;
    [...app.builderRoot.querySelectorAll('.bb-pick-team')].find(b=>b.textContent.includes(other)).click();
    app.builderRoot.querySelector('[data-save-custom]').click();await tick();
    assert.equal(app.lastSaveId(),id);
    assert.equal(app.saved().id,id);
    assert.equal(app.saved().model,'original');
    assert.deepEqual(app.saved().snapshot.east,fixture.east);
    assert.equal(app.saved().snapshot.champion,other);
    assert.match(app.builderRoot.querySelector('[data-builder-status]').textContent,/changes saved/i);
  }finally{app.cleanup();}
});

test('a delayed Edit fetch preserves newer unsaved builder picks',async()=>{
  const app=setup();
  try{
    await tick();app.root.querySelector('[data-save]').click();await tick();
    const release=app.holdLoad();[...app.root.querySelectorAll('button')].find(b=>b.textContent==='Edit').click();
    app.builderRoot.querySelector('[data-import]').click();
    [...app.builderRoot.querySelectorAll('[data-rounds] button')].find(b=>b.textContent==='Championship').click();
    const other=fixture.championship.team1===fixture.champion?fixture.championship.team2:fixture.championship.team1;
    [...app.builderRoot.querySelectorAll('.bb-pick-team')].find(b=>b.textContent.includes(other)).click();
    release();await tick();
    assert.equal(app.editor.draft().snapshot.champion,other);
    assert.match(app.root.querySelector('[data-account-status]').textContent,/picks changed while loading/i);
    assert.equal(app.builderRoot.querySelector('[data-save-custom]').textContent,'Save my bracket');
  }finally{app.cleanup();}
});

test('saving an unmodified generated bracket retains its model and exact snapshot',async()=>{
  const app=setup();
  try{
    app.editor.editSaved({id,title:'Original picks',season:2026,model:'original',schema_version:1,snapshot:fixture});
    app.builderRoot.querySelector('[data-save-custom]').click();await tick();
    assert.equal(app.saved().model,'original');assert.deepEqual(app.saved().snapshot,fixture);
  }finally{app.cleanup();}
});

test('failed edit keeps the target and picks, while save a copy creates a new record',async()=>{
  const app=setup();
  try{
    const record={id,title:'Generated picks',season:2026,model:'original',schema_version:1,snapshot:fixture};
    app.editor.editSaved(record);app.fail(true);app.builderRoot.querySelector('[data-save-custom]').click();await tick();
    assert.match(app.builderRoot.textContent,/Retry later/);assert.equal(app.lastSaveId(),id);
    assert.equal(app.editor.draft().snapshot.champion,fixture.champion);
    app.fail(false);app.builderRoot.querySelector('[data-save-custom]').click();await tick();assert.equal(app.lastSaveId(),id);
    app.builderRoot.querySelector('[data-save-copy]').click();await tick();assert.equal(app.lastSaveId(),null);
    app.editor.editSaved(record);app.builderRoot.querySelector('[data-import]').click();
    app.builderRoot.querySelector('[data-save-custom]').click();await tick();assert.equal(app.lastSaveId(),null);
  }finally{app.cleanup();}
});

test('sign-out clears the saved bracket editor and prevents its ID being reused',async()=>{
  const app=setup();
  try{
    await tick();app.editor.editSaved({id,title:'Private picks',season:2026,model:'original',schema_version:1,snapshot:fixture});
    app.change(null);await tick();
    assert.equal(app.editor.draft(),null);
    assert.equal(app.builderRoot.querySelector('[data-custom-title]').value,'');
    assert.equal(app.builderRoot.querySelector('[data-save-custom]').disabled,true);
    assert.match(app.builderRoot.querySelector('[data-save-custom]').textContent,/Save my bracket/);
  }finally{app.cleanup();}
});

test('a delayed Edit fetch cannot load the previous account picks after switching accounts',async()=>{
  const app=setup();
  try{
    await tick();app.root.querySelector('[data-save]').click();await tick();
    const release=app.holdLoad();[...app.root.querySelectorAll('button')].find(b=>b.textContent==='Edit').click();
    app.change({user:{id:'user-b'}});release();await tick();
    assert.equal(app.editor.draft(),null);assert.equal(app.builderRoot.querySelector('[data-custom-title]').value,'');
  }finally{app.cleanup();}
});

test('a delayed save response cannot restore private editor state after sign-out',async()=>{
  const app=setup();
  try{
    await tick();app.editor.editSaved({id,title:'Private picks',season:2026,model:'original',schema_version:1,snapshot:fixture});
    const release=app.holdSave();app.builderRoot.querySelector('[data-save-custom]').click();
    app.change(null);release();await tick();
    assert.equal(app.editor.draft(),null);assert.equal(app.builderRoot.querySelector('[data-custom-title]').value,'');
    assert.equal(app.builderRoot.querySelector('[data-save-custom]').disabled,true);
    assert.equal(app.builderRoot.querySelector('[data-save-copy]').hidden,true);
    assert.equal(app.builderRoot.querySelector('[data-builder-status]').textContent,'');
  }finally{app.cleanup();}
});
