import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {mountBracketBuilder} from '../src/bracket-builder-ui.js';
import {mountPrivateBrackets} from '../src/private-brackets.js';
import {createPrivateApi} from '../src/private-api.js';

const basketball=await readFile(new URL('../index.html',import.meta.url),'utf8');
const entry=(await readFile(new URL('../src/main.js',import.meta.url),'utf8'))
  .replace(/^import .*;\n/gm,'')
  .replace('import.meta.env.VITE_API_BASE_URL',JSON.stringify('https://api.example'))
  .replaceAll('import.meta.env','{}');
const fixture=JSON.parse(await readFile(new URL('./fixtures/baseline.json',import.meta.url),'utf8')).original;
const record={title:'Working bracket',season:2026,schema_version:1,model:'original',snapshot:fixture};
const id='11111111-1111-4111-8111-111111111111';
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('embedded basketball saves and edits with the shell account and no second login',async t=>{
  const dom=new JSDOM('<iframe></iframe>',{url:'https://sports.example/#basketball?view=saved',runScripts:'dangerously'});
  t.after(()=>dom.window.close());
  const {window:shell}=dom;
  const child=shell.document.querySelector('iframe').contentWindow;
  const session={access_token:'mock-shell-token',user:{id:'signed-in-user'}};
  let saved,opened=0;
  const subscribers=[];
  const auth={getSession:async()=>session,onChange(fn){subscribers.push(fn);return {unsubscribe(){}};}};
  shell.SPORTS_BUDDY_HOST={accountReady:Promise.resolve({auth}),openAccount(){opened++;},takeBracketDraft:()=>null};
  child.scrollTo=()=>{};
  child.document.open();
  child.document.write(basketball.replace('<html lang="en">','<html lang="en" data-sports-buddy-embed>'));
  child.document.close();
  const fetcher=async(url,options)=>{
    assert.equal(options.headers.Authorization,'Bearer mock-shell-token');
    const path=new URL(url).pathname;
    if(path==='/api/me')return Response.json({is_owner:false});
    if(path==='/api/featured')return Response.json([]);
    if(options.method==='POST'||options.method==='PATCH')saved={...JSON.parse(options.body),id};
    if(path==='/api/brackets'&&options.method==='GET')return Response.json(saved?[saved]:[]);
    return Response.json(saved);
  };
  Object.assign(child,{mountBracketBuilder,mountPrivateBrackets,
    createPrivateApi:(baseUrl,getSession)=>createPrivateApi(baseUrl,getSession,fetcher),
    startGoogleLogin:()=>Promise.resolve({auth:null})});
  child.eval(entry);
  child.bracketApp.restore(record);
  await tick();
  const panel=child.document.querySelector('#savedBracketPanel');
  assert.equal(panel.querySelector('[data-private-controls]')?.hidden,false);
  panel.querySelector('[data-save-form]').dispatchEvent(new child.Event('submit',{cancelable:true}));
  await tick();
  assert.equal(saved.id,id);
  assert.deepEqual(saved.snapshot,fixture);
  [...panel.querySelectorAll('button')].find(button=>button.textContent==='Edit').click();
  await tick();
  const editor=child.document.querySelector('#panel-builder');
  assert.match(editor.querySelector('[data-editing]').textContent,/Editing saved bracket/);
  editor.querySelector('[data-custom-title]').value='Edited picks';
  editor.querySelector('[data-save-custom]').click();
  await tick();
  assert.equal(saved.id,id);
  assert.equal(saved.title,'Edited picks');
  assert.equal(child.document.querySelector('.bb-account-link'),null);
  for(const subscriber of subscribers)subscriber(null);
  await tick();
  assert.equal(panel.querySelector('[data-private-controls]').hidden,true);
  panel.querySelector('[data-account-login]').click();
  assert.equal(opened,1);
});
