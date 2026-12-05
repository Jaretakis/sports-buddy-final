import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadLegacy} from './helpers/legacy.mjs';
import {mountBracketBuilder} from '../src/bracket-builder-ui.js';

test('unconfigured saving cannot submit credentials into the page URL',async()=>{
  const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
  const dom=loadLegacy(html);
  dom.window.mountBracketBuilder=mountBracketBuilder;
  const source=(await readFile(new URL('../src/main.js',import.meta.url),'utf8'))
    .replace(/^import .*;\n/gm,'').replace('startGoogleLogin(import.meta.env)','Promise.resolve({auth:null})').replace('import.meta.env.VITE_API_BASE_URL','undefined');
  dom.window.eval(source);
  const form=dom.window.document.querySelector('[data-login]');
  assert.equal(form.hidden,true);
  assert.equal(dom.window.getComputedStyle(form).display,'none');
  const submit=new dom.window.Event('submit',{cancelable:true});
  assert.equal(form.dispatchEvent(submit),false);
  assert.equal(dom.window.location.href,'http://localhost:5173/');
  dom.close();
});
