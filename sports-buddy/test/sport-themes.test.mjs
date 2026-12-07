import test from 'node:test';
import assert from 'node:assert/strict';
import {createShell} from './helpers.mjs';

test('sport navigation selects distinct dark palettes without changing saved picks',async t=>{
 const {window,api}=await createShell();t.after(()=>window.close());
 window.localStorage.setItem('sports-buddy-mlb-saves','[]');
 const colors=new Set();
 for(const id of ['mlb','nhl','cfb']){
   api.navigate(id);
   assert.equal(window.document.documentElement.dataset.sportTheme,id);
   assert.equal(window.document.documentElement.style.colorScheme,'dark');
   assert.equal(window.document.documentElement.style.getPropertyValue('--bg'),'#151516');
   assert.equal(window.document.documentElement.style.getPropertyValue('--panel'),'#212123');
   const color=window.document.documentElement.style.getPropertyValue('--accent');
   assert(color);colors.add(color);
 }
 assert.equal(colors.size,3);
 assert.equal(window.localStorage.getItem('sports-buddy-mlb-saves'),'[]');
});
