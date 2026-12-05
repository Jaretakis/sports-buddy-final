import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {mountPrivateBrackets} from '../src/private-brackets.js';
import {createPrivateApi} from '../src/private-api.js';
const snapshots=JSON.parse(await readFile(new URL('./fixtures/baseline.json',import.meta.url),'utf8'));
const record={title:'Exact picks',season:2026,model:'original',schema_version:1,snapshot:snapshots.original};
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
function setup(api){
  const dom=new JSDOM('<details></details>',{url:'https://example.test'});let changed,restored,resets=0;
  const auth={getSession:async()=>({user:{id:'a'}}),onChange:fn=>{changed=fn;return {unsubscribe(){}};}};
  const bracketApp={snapshot:()=>snapshots.original,model:()=> 'original',restore:r=>{restored=r;},reset:()=>{resets++;}};
  const root=dom.window.document.querySelector('details');
  const cleanup=mountPrivateBrackets({root,auth,api,bracketApp});
  return {dom,root,change:next=>changed(next),restored:()=>restored,resets:()=>resets,cleanup};
}
test('saving failure preserves the working simulation and duplicate saves are blocked',async()=>{
  let calls=0,reject;
  const app=setup({request:async(path,options)=>{
    if(options?.method==='POST'){calls++;return new Promise((_,r)=>{reject=r;});}
    return path==='/api/me'?{is_owner:false}:[];
  }});
  await tick();app.root.querySelector('[data-title]').value='My picks';
  app.root.querySelector('[data-save]').click();app.root.querySelector('[data-save]').click();
  await tick();assert.equal(calls,1);reject(Error('Retry later'));await tick();
  assert.match(app.root.textContent,/Retry later/);assert.equal(app.resets(),0);
  app.cleanup();app.dom.window.close();
});
test('reopening restores exact picks and sign-out clears the private display',async()=>{
  const app=setup({request:async path=>path==='/api/me'?{is_owner:false}:path==='/api/featured'?[]:path==='/api/brackets'?[{id:'saved',title:'<img src=x>',season:2026}]:record});
  await tick();assert.equal(app.root.querySelector('img'),null);
  const reopen=[...app.root.querySelectorAll('button')].find(b=>b.textContent==='Reopen');reopen.click();await tick();
  assert.deepEqual(app.restored(),record);app.change(null);await tick();
  assert.equal(app.resets(),1);assert.equal(app.root.querySelector('[data-private-controls]').hidden,true);assert.equal(app.root.querySelector('[data-private-list]').textContent,'');
  app.cleanup();app.dom.window.close();
});
test('a stale private list cannot appear after sign-out',async()=>{
  let resolve;
  const app=setup({request:async path=>path==='/api/me'?{is_owner:false}:path==='/api/featured'?[]:new Promise(r=>{resolve=r;})});
  await tick();app.change(null);resolve([{id:'saved',title:'Secret picks',season:2026}]);await tick();
  assert.doesNotMatch(app.root.textContent,/Secret picks/);app.cleanup();app.dom.window.close();
});
test('private API uses the current Google access token and refuses guests',async()=>{
  let session=null,authorization;
  const api=createPrivateApi('https://example.test',async()=>session,async(_url,options)=>{authorization=options.headers.Authorization;return Response.json([]);});
  await assert.rejects(()=>api.request('/api/brackets'),/Sign in/);
  session={access_token:'test-only-a'};await api.request('/api/brackets');assert.equal(authorization,'Bearer test-only-a');
  session={access_token:'test-only-b'};await api.request('/api/brackets');assert.equal(authorization,'Bearer test-only-b');
});
