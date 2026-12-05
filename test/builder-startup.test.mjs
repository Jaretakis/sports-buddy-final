import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {loadLegacy} from './helpers/legacy.mjs';
import {mountBracketBuilder} from '../src/bracket-builder-ui.js';
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');

test('raw HTML previews show a usable recovery link instead of an empty builder',()=>{
  const dom=new JSDOM(html,{url:'file:///Users/example/ps3/index.html',runScripts:'dangerously',beforeParse(window){window.scrollTo=()=>{};}});
  try{
    const fallback=dom.window.document.querySelector('[data-builder-fallback]');assert.ok(fallback,'the source preview must never contain an empty builder');
    assert.match(fallback.textContent,/HTML.*preview/i);
    const link=fallback.querySelector('a');assert.equal(link.href,'https://bracket-buddy-theta.vercel.app/?view=builder');
    assert.match(link.textContent,/Open live builder/i);
  }finally{dom.window.close();}
});

test('a module load failure explains how to reopen the builder',()=>{
  const app=loadLegacy(html);
  try{
    app.window.showBuilderLoadFailure();
    assert.match(app.window.document.querySelector('[data-builder-load-status]').textContent,/did(?: not|n.t).*load/i);
    assert.ok(app.window.document.querySelector('[data-builder-fallback] a'));
  }finally{app.close();}
});

test('the direct builder link opens the working editor and removes the recovery screen',async()=>{
  const app=loadLegacy(html),document=app.window.document;
  try{
    app.window.history.replaceState(null,'','/?view=builder');app.window.mountBracketBuilder=mountBracketBuilder;
    const main=(await readFile(new URL('../src/main.js',import.meta.url),'utf8'))
      .replace(/^import .*;\n/gm,'').replace('startGoogleLogin(import.meta.env)','Promise.resolve({auth:null})').replace('import.meta.env.VITE_API_BASE_URL','undefined');
    app.window.eval(main);
    assert.equal(document.querySelector('.panel.active').id,'panel-builder');
    assert.equal(document.querySelector('[data-builder-fallback]'),null);
    assert.equal(document.querySelectorAll('.bb-pick-team').length,16);
    app.window.showBuilderLoadFailure();assert.equal(document.querySelector('[data-builder-fallback]'),null);
  }finally{app.close();}
});
