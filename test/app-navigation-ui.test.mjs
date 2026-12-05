import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadLegacy} from './helpers/legacy.mjs';
import {mountBracketBuilder} from '../src/bracket-builder-ui.js';
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const snapshot=JSON.parse(await readFile(new URL('./fixtures/baseline.json',import.meta.url),'utf8')).original;
const tick=()=>new Promise(resolve=>setTimeout(resolve,220));

test('My Brackets is a separate destination and navigation preserves generated picks',async()=>{
  const app=loadLegacy(html),document=app.window.document;
  try{
    assert.ok(document.getElementById('savedTab'),'saved brackets need their own navigation destination');
    assert.equal(document.getElementById('savedBracketPanel').closest('.panel').id,'panel-saved');
    app.window.bracketApp.restore({title:'Generated',season:2026,model:'original',schema_version:1,snapshot});
    document.getElementById('savedTab').click();await tick();assert.equal(document.querySelector('.panel.active').id,'panel-saved');
    document.getElementById('builderTab').click();await tick();assert.equal(document.querySelector('.panel.active').id,'panel-builder');
    document.getElementById('simTab').click();await tick();
    assert.deepEqual(JSON.parse(JSON.stringify(app.window.bracketApp.snapshot())),snapshot);
  }finally{app.close();}
});

test('generator save shortcut opens My Brackets and only enables when picks are available',async()=>{
  const app=loadLegacy(html),document=app.window.document;
  try{
    app.window.mountBracketBuilder=mountBracketBuilder;
    const main=(await readFile(new URL('../src/main.js',import.meta.url),'utf8'))
      .replace(/^import .*;\n/gm,'').replace('startGoogleLogin(import.meta.env)','Promise.resolve({auth:null})').replace('import.meta.env.VITE_API_BASE_URL','undefined');
    app.window.eval(main);
    const shortcut=document.getElementById('saveGeneratedBtn');assert.ok(shortcut,'generator needs an obvious save shortcut');
    assert.equal(shortcut.disabled,true);
    app.window.bracketApp.restore({title:'Generated',season:2026,model:'original',schema_version:1,snapshot});
    assert.equal(shortcut.disabled,false);shortcut.click();await tick();
    assert.equal(document.querySelector('.panel.active').id,'panel-saved');
    app.window.bracketApp.reset();assert.equal(shortcut.disabled,true);
  }finally{app.close();}
});

test('rapid navigation leaves exactly the most recently selected panel open',async()=>{
  const app=loadLegacy(html),document=app.window.document;
  try{
    document.getElementById('savedTab').click();document.getElementById('builderTab').click();await tick();
    assert.equal(document.querySelectorAll('.panel.active').length,1);
    assert.equal(document.querySelector('.panel.active').id,'panel-builder');
  }finally{app.close();}
});
