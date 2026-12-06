import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
// Load the renderer without browser-only CSS imports or starting a real provider client.
const source=`import {saveOAuthDraft,takeOAuthDraft} from '${new URL('../src/oauth-draft.js',import.meta.url).href}';\n`+(await readFile(new URL('../src/google-login.js',import.meta.url),'utf8')).replace(/^import .*;\n/gm,'');
const {mountGoogleLogin}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
function browser(path='/login'){return new JSDOM('<header></header><main>Simulator</main>',{url:'https://bracket.example'+path});}
test('unconfigured login offers the simulator without pretending to sign in',async()=>{
  const dom=browser();const {window}=dom;
  const cleanup=await mountGoogleLogin({document:window.document,location:window.location,history:window.history,storage:window.sessionStorage,auth:null});
  assert.equal(window.document.querySelector('[data-google]').disabled,true);
  assert.match(window.document.querySelector('[data-auth-status]').textContent,/being connected/);
  assert.equal(window.document.querySelector('main').inert,true);
  window.document.querySelector('[data-guest]').click();
  assert.equal(window.location.pathname,'/');
  assert.equal(window.document.querySelector('.bb-login').hidden,true);
  assert.notEqual(window.document.querySelector('main').inert,true);
  cleanup();dom.window.close();
});
test('callback errors are shown and callback parameters are removed',async()=>{
  const dom=browser('/auth/callback?error=access_denied');const {window}=dom;
  const auth={finishCallback:async()=>{throw Error('Sign-in cancelled.');}};
  const cleanup=await mountGoogleLogin({document:window.document,location:window.location,history:window.history,storage:window.sessionStorage,auth});
  assert.equal(window.location.href,'https://bracket.example/login');
  assert.match(window.document.querySelector('[data-auth-status]').textContent,/cancelled/);
  cleanup();dom.window.close();
});
test('Google account display names are rendered only as text',async()=>{
  const dom=browser();const {window}=dom;
  const auth={getSession:async()=>({user:{id:'a',user_metadata:{full_name:'<img src=x onerror=alert(1)>'}}}),onChange:()=>({unsubscribe(){}})};
  const cleanup=await mountGoogleLogin({document:window.document,location:window.location,history:window.history,storage:window.sessionStorage,auth});
  assert.match(window.document.querySelector('[data-intro]').textContent,/<img/);
  assert.equal(window.document.querySelector('[data-intro] img'),null);
  cleanup();dom.window.close();
});
test('completed custom picks survive starting Google sign-in as a guest',async()=>{
  const dom=browser();const {window}=dom;
  const snapshot=JSON.parse(await readFile('test/fixtures/baseline.json','utf8')).historical_logistic;
  const record={title:'Guest custom picks',season:2026,schema_version:1,model:'historical_logistic',snapshot};let target;
  const auth={getSession:async()=>null,onChange:()=>({unsubscribe(){}}),signIn:async()=> 'https://provider.example/authorize'};
  const location={pathname:'/login',assign:url=>{target=url;}};
  const cleanup=await mountGoogleLogin({document:window.document,location,history:window.history,storage:window.sessionStorage,auth,
    bracketApp:{snapshot:()=>null,workingDraft:()=>record}});
  try{
    window.document.querySelector('[data-google]').click();await new Promise(r=>setTimeout(r,0));
    const saved=JSON.parse(window.sessionStorage.getItem('bracket-buddy-oauth-draft-v1'));
    assert.ok(saved,'the completed custom bracket must be kept before leaving for Google');assert.deepEqual(saved.record,record);
    assert.equal(target,'https://provider.example/authorize');
  }finally{cleanup();dom.window.close();}
});


test('the Sports Buddy account returns to the current sport view on exit',async()=>{
  const {window}=browser('/sports/#basketball?view=builder');
  const cleanup=await mountGoogleLogin({document:window.document,location:window.location,history:window.history,storage:window.sessionStorage,auth:null});
  try{
    window.document.querySelector('.bb-account-link').click();
    assert.equal(window.location.pathname,'/login');
    assert.equal(window.document.querySelector('[data-heading]').textContent,'Welcome to Sports Buddy');
    window.document.querySelector('[data-guest]').click();
    assert.equal(window.location.pathname+window.location.hash,'/sports/#basketball?view=builder');
    assert.equal(window.document.activeElement,window.document.querySelector('.bb-account-link'));
  }finally{cleanup();window.close();}
});

test('Google callback restores the stored sport route and strips the code',async()=>{
  const {window}=browser('/auth/callback?code=example');
  window.sessionStorage.setItem('sports-buddy-return-to','/#mlb?view=saved');
  const auth={finishCallback:async search=>{assert.equal(search,'?code=example');return {user:{id:'a'}};},onChange:()=>({unsubscribe(){}})};
  let routeOnChange;
  window.addEventListener('hashchange',()=>{routeOnChange=window.location.hash;});
  const cleanup=await mountGoogleLogin({document:window.document,location:window.location,history:window.history,storage:window.sessionStorage,auth});
  try{
    assert.equal(window.location.href,'https://bracket.example/#mlb?view=saved');
    assert.equal(routeOnChange,'#mlb?view=saved');
    assert.equal(window.sessionStorage.getItem('sports-buddy-return-to'),null);
  }finally{cleanup();window.close();}
});

test('callback and login destinations cannot escape the Sports Buddy shell',async()=>{
  for(const destination of ['https://evil.example/#nfl','//evil.example/#nfl','/\\evil.example/#nfl','/%2fevil.example','#unknown','/auth/callback?code=old','/basketball/']){
    const {window}=browser('/auth/callback?code=example');
    window.sessionStorage.setItem('sports-buddy-return-to',destination);
    const auth={finishCallback:async()=>({user:{id:'a'}}),onChange:()=>({unsubscribe(){}})};
    const cleanup=await mountGoogleLogin({document:window.document,location:window.location,history:window.history,storage:window.sessionStorage,auth});
    try{assert.equal(window.location.href,'https://bracket.example/');}
    finally{cleanup();window.close();}
  }
});
