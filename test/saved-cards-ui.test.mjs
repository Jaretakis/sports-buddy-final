import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {mountPrivateBrackets} from '../src/private-brackets.js';

const snapshots=JSON.parse(await readFile(new URL('./fixtures/baseline.json',import.meta.url),'utf8'));
const savedId='11111111-1111-4111-8111-111111111111';
const saved={id:savedId,title:'Private picks',season:2026,model:'historical_logistic',updated_at:'2026-10-12T12:00:00.000Z',schema_version:1,snapshot:snapshots.original};
const featured={id:'22222222-2222-4222-8222-222222222222',title:'Featured picks',season:2026,model:'seed_only',schema_version:1,snapshot:snapshots.original};
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));

function setup({owner=false,snapshot=snapshots.original}={}){
  const dom=new JSDOM('<button id="simTab">Bracket Sim</button><button id="builderTab">Build My Bracket</button><section id="panel-saved"></section>',{url:'https://example.test'});
  const document=dom.window.document,root=document.querySelector('#panel-saved');
  let changed,restored,simClicks=0;
  let currentSnapshot=snapshot;
  document.querySelector('#simTab').onclick=()=>{simClicks++;};
  const auth={getSession:async()=>({user:{id:'user-a'}}),onChange:fn=>{changed=fn;return {unsubscribe(){}};}};
  const bracketApp={snapshot:()=>currentSnapshot,model:()=>'original',restore:record=>{restored=record;}};
  const api={request:async(path)=>{
    if(path==='/api/me')return {is_owner:owner};
    if(path==='/api/brackets')return [saved];
    if(path==='/api/featured')return [featured];
    if(path==='/api/brackets/'+savedId)return saved;
    if(path==='/api/featured/'+featured.id)return featured;
    throw Error('Unexpected API route '+path);
  }};
  const editor={version:()=>0,editSaved(){}};
  const cleanup=mountPrivateBrackets({root,auth,api,bracketApp,editor});
  return {dom,root,restored:()=>restored,simClicks:()=>simClicks,change:next=>changed(next),setSnapshot:value=>{currentSnapshot=value;dom.window.dispatchEvent(new dom.window.Event('bracket:ready'));},cleanup:()=>{cleanup();dom.window.close();}};
}

test('save controls keep the name and Save together while utility actions stay in Account tools',async()=>{
  const app=setup({snapshot:null});
  try{
    await tick();
    assert.equal(app.root.querySelector('h2'),null);
    assert.equal(app.root.querySelector('[data-save-form] [data-refresh]'),null);
    assert.equal(app.root.querySelector('[data-account-tools] summary').textContent,'Account tools');
    assert.equal(app.root.querySelector('[data-save-form]').hidden,true);
    assert.equal(app.root.querySelector('[data-save-hint]').closest('form'),null);
    assert.equal(app.root.querySelector('[data-save]').disabled,true);
    assert.match(app.root.querySelector('[data-save-hint]').textContent,/Generate a bracket/);
    app.root.querySelector('[data-generate]').click();
    assert.equal(app.simClicks(),1);
    app.setSnapshot(snapshots.original);
    assert.equal(app.root.querySelector('[data-save-form]').hidden,false);
    assert.equal(app.root.querySelector('[data-save]').disabled,false);
    assert.match(app.root.querySelector('[data-save-hint]').textContent,/Ready to save: Duke/);
  }finally{app.cleanup();}
});

test('saved brackets render compact metadata cards with native More menus',async()=>{
  const app=setup({owner:true});
  try{
    await tick();
    const own=app.root.querySelector('[data-private-list] [data-bracket-card]');
    const shared=app.root.querySelector('[data-featured-list] [data-bracket-card]');
    assert.ok(own);assert.ok(shared);
    assert.match(own.textContent,/Private picks/);
    assert.match(own.textContent,/2026/);
    assert.match(own.textContent,/Historical game data/);
    assert.match(own.textContent,/Updated/);
    assert.equal(own.querySelector('[data-edit]').textContent,'Edit');
    assert.equal(shared.querySelector('[data-edit]'),null);
    assert.ok(own.querySelector('details[data-more]'),'card actions should use a native details menu');
    assert.equal(own.querySelector('[data-more] > summary').getAttribute('aria-label'),'More actions for Private picks');
    assert.equal(own.querySelector('.bb-saved-menu').getAttribute('role'),null);
    assert.deepEqual([...own.querySelectorAll('[data-menu-action]')].map(button=>button.textContent),['Rename','Delete','Feature']);
    assert.deepEqual([...shared.querySelectorAll('[data-menu-action]')].map(button=>button.textContent),['Rename','Delete']);
  }finally{app.cleanup();}
});

test('Reopen restores the selected record before switching to Bracket Sim',async()=>{
  const app=setup();
  try{
    await tick();
    app.root.querySelector('[data-featured-list] [data-reopen]').click();
    await tick();
    const {id:_featuredId,...featuredRecord}=featured;
    assert.deepEqual(app.restored(),featuredRecord);
    assert.equal(app.simClicks(),1);
  }finally{app.cleanup();}
});
