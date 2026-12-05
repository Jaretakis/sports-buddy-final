import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {mountPrivateBrackets} from '../src/private-brackets.js';
import {loadLegacy} from './helpers/legacy.mjs';
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
test('a generated bracket saves with an empty name and reopens exact picks',async()=>{
  const legacy=loadLegacy(await readFile('index.html','utf8'));
  const dom=new JSDOM('<details open></details>');let saved;
  const snapshot=await legacy.run('historical_logistic');
  const api={request:async(path,options)=>{
    if(options?.method==='POST'){saved=structuredClone({...options.body,id:'one'});return saved;}
    if(path==='/api/me')return {is_owner:false};
    if(path==='/api/featured')return [];
    return path==='/api/brackets'?(saved?[saved]:[]):saved;
  }};
  const auth={getSession:async()=>({user:{id:'a'}}),onChange:()=>({unsubscribe(){}})};
  const root=dom.window.document.querySelector('details');
  const cleanup=mountPrivateBrackets({root,auth,api,bracketApp:legacy.window.bracketApp});
  try{
    await tick();root.querySelector('[data-save]').click();await tick();
    assert.ok(saved,'blank names must not block saving');assert.ok(saved.title.trim());
    assert.deepEqual(saved.snapshot,snapshot);
    legacy.window.resetSim();
    [...root.querySelectorAll('button')].find(b=>b.textContent==='Reopen').click();await tick();
    assert.deepEqual(JSON.parse(JSON.stringify(legacy.window.bracketApp.snapshot())),snapshot);
  }finally{cleanup();dom.window.close();legacy.close();}
});
test('rename works inline without browser prompt support',async()=>{
  const dom=new JSDOM('<details open></details>');let title='Before';
  dom.window.prompt=()=>{throw Error('prompt not supported');};
  const api={request:async(path,options)=>{
    if(options?.method==='PATCH'){title=options.body.title;return {};}
    return path==='/api/me'?{is_owner:false}:path==='/api/featured'?[]:[{id:'one',title,season:2026}];
  }};
  const auth={getSession:async()=>({user:{id:'a'}}),onChange:()=>({unsubscribe(){}})};
  const root=dom.window.document.querySelector('details');
  const cleanup=mountPrivateBrackets({root,auth,api,bracketApp:{}});
  try{
    await tick();[...root.querySelectorAll('button')].find(b=>b.textContent==='Rename').click();await tick();
    const input=root.querySelector('[data-rename-title]');assert.ok(input,'rename must show an editable field');
    input.value='After';[...root.querySelectorAll('button')].find(b=>b.textContent==='Save name').click();await tick();
    assert.equal(title,'After');assert.match(root.textContent,/After/);
  }finally{cleanup();dom.window.close();}
});
