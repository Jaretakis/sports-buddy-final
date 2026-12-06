import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';

const source=await readFile(new URL('../src/originals.js',import.meta.url),'utf8');
function harness(){
  const dom=new JSDOM('<main><div id="original-heading"></div><nav id="original-nav"></nav><div id="nfl-desk" hidden></div><div id="betting-panel"></div><iframe id="basketball-frame"></iframe><iframe id="nfl-frame"></iframe></main>',{url:'https://sports-buddy.test/#nfl',runScripts:'outside-only'});
  const {window}=dom;window.scrollTo=()=>{};
  window.NFLDesk={mount(container){return {open(){container.dataset.open='true';},setView(value){container.dataset.view=value;},setFilter(value){container.dataset.filter=value;}};}};
  const child=new JSDOM('<!doctype html><html><head><link data-sports-buddy-theme></head><body><div id="app"></div></body></html>',{url:'https://sports-buddy.test/apps/nfl/index.html'});
  const frame=window.document.getElementById('nfl-frame');
  Object.defineProperty(frame,'contentDocument',{configurable:true,value:child.window.document});
  Object.defineProperty(frame,'contentWindow',{configurable:true,value:{scrollTo(){}}});
  window.eval(`let active='nfl';const views=[['sim','Simulation'],['builder','Build My Picks'],['betting','Betting Desk']];function navigate(){}function showBetting(){document.getElementById('nfl-frame').hidden=true;}${source};renderOriginal('nfl');window.__setActive=id=>{active=id;syncOriginalVisibility()};`);
  return {dom,window,child,frame,api:window.SportsBuddyOriginals};
}

test('a sidebar request waits for a child control that has not rendered yet',()=>{
  const {window,child,api}=harness();
  assert.equal(api.requestOriginalView('nfl','builder'),false);
  assert.equal(api.getState('nfl').status,'loading');assert.equal(api.getState('nfl').view,'builder');assert.equal(api.getState('nfl').pending,'builder');
  const button=child.window.document.createElement('button');button.dataset.tab='builder';child.window.document.body.append(button);
  api.connectOriginal('nfl');
  assert.equal(button.dataset.tab,'builder');
  assert.equal(api.getState('nfl').status,'ready');assert.equal(api.getState('nfl').view,'builder');assert.equal(api.getState('nfl').pending,null);
  window.close();child.window.close();
});

test('Games opens the existing week desk without loading the iframe or showing its stale header',()=>{
  const {window,frame}=harness(),panel=window.document.getElementById('nfl-desk');
  window.SportsBuddyOriginals.requestOriginalView('nfl','week');
  assert.equal(panel.hidden,false);assert.equal(panel.dataset.open,'true');assert.equal(panel.dataset.view,'week');
  assert.equal(frame.hidden,true);assert.equal(frame.hasAttribute('src'),false);
  assert.equal(window.document.getElementById('original-nav').hidden,true);
  assert.doesNotMatch(window.document.getElementById('original-nav').textContent,/Next games/);
  assert.doesNotMatch(window.document.getElementById('original-heading').textContent,/BUNDLED SNAPSHOT|Oct 25/);
  assert.equal(window.document.querySelector('.original-frame-status'),null);
  window.close();
});

test('child tab mutations sync the parent view and failures are visible',async()=>{
  const {window,child,api}=harness();
  api.requestOriginalView('nfl','sim');
  window.document.getElementById('nfl-desk').hidden=true;
  const sim=child.window.document.createElement('button');sim.dataset.tab='sim';sim.className='active';child.window.document.body.append(sim);
  api.connectOriginal('nfl');
  sim.className='';
  const builder=child.window.document.createElement('button');builder.dataset.tab='builder';builder.className='active';child.window.document.body.append(builder);
  api.connectOriginal('nfl');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(api.getState('nfl').view,'builder');
  child.window.document.getElementById('app').className='error-state';
  api.connectOriginal('nfl');
  assert.equal(api.getState('nfl').status,'failed');
  assert.match(window.document.querySelector('.original-frame-status').textContent,/Could not load NFL Buddy/);
  window.close();child.window.close();
});

test('leaving Betting Desk reveals the child iframe and inactive statuses stay hidden',()=>{
  const {window,child,frame,api}=harness();
  const sim=child.window.document.createElement('button');sim.dataset.tab='sim';sim.className='active';child.window.document.body.append(sim);
  api.connectOriginal('nfl');
  window.document.getElementById('nfl-frame').hidden=true;
  assert.equal(api.requestOriginalView('nfl','builder'),false);
  assert.equal(frame.hidden,false);
  window.__setActive('basketball');
  assert.equal(window.document.querySelector('.original-frame-status').hidden,true);
  window.close();child.window.close();
});

test('iframe height follows the current child document and can shrink',()=>{
  const {window,child,api,frame}=harness();
  Object.defineProperty(child.window.document.documentElement,'scrollHeight',{configurable:true,value:1200});
  Object.defineProperty(child.window.document.body,'scrollHeight',{configurable:true,value:1200});
  api.frameHeight('nfl');assert.equal(frame.style.height,'1200px');
  Object.defineProperty(child.window.document.documentElement,'scrollHeight',{configurable:true,value:700});
  Object.defineProperty(child.window.document.body,'scrollHeight',{configurable:true,value:700});
  api.frameHeight('nfl');assert.equal(frame.style.height,'700px');
  window.close();child.window.close();
});

test('about:blank stays loading but a completed document without the theme fails visibly',()=>{
  const {window,child,frame,api}=harness();
  child.window.document.querySelector('[data-sports-buddy-theme]').remove();
  api.connectOriginal('nfl');
  assert.equal(api.getState('nfl').status,'loading');
  frame.setAttribute('src','apps/nfl/index.html');
  api.connectOriginal('nfl');
  assert.equal(api.getState('nfl').status,'failed');
  assert.ok(window.document.querySelector('[data-original-retry="nfl"]'));
  window.close();child.window.close();
});

test('child readiness has a bounded fifteen-second failure path',()=>{
  const {window,child,api}=harness(),timers=[];
  window.setTimeout=(callback,delay)=>{timers.push({callback,delay});return timers.length;};
  window.clearTimeout=()=>{};
  api.connectOriginal('nfl');
  assert.equal(api.getState('nfl').status,'loading');
  assert.equal(timers.at(-1).delay,15000);
  timers.at(-1).callback();
  assert.equal(api.getState('nfl').status,'failed');
  window.close();child.window.close();
});

test('remeasuring a tall picks frame preserves the outer page scroll position',()=>{
  const {window,child,frame,api}=harness();
  let top=1200;
  Object.defineProperty(window,'scrollY',{get:()=>top});
  window.scrollTo=({top:next})=>{top=next;};
  Object.defineProperty(frame.style,'height',{configurable:true,set(value){if(value==='0px')top=0;}});
  Object.defineProperty(child.window.document.body,'offsetHeight',{value:2400});
  api.frameHeight('nfl');
  assert.equal(top,1200);
  window.close();child.window.close();
});

test('the hosted shell opens the authenticated basketball route and the static shell keeps its export',()=>{
  const {window,api}=harness();
  try{
    assert.equal(api.frameSource('basketball'),'apps/basketball/index.html');
    window.SPORTS_BUDDY_HOST={mode:'hosted',assetBase:'/sports/'};
    assert.equal(api.frameSource('basketball'),'/basketball/');
    assert.equal(api.frameSource('nfl'),'/sports/apps/nfl/index.html');
  }finally{window.close();}
});
