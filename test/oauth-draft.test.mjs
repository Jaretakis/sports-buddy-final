import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {saveOAuthDraft,takeOAuthDraft} from '../src/oauth-draft.js';
const snapshots=JSON.parse(await readFile(new URL('./fixtures/baseline.json',import.meta.url),'utf8'));
const record={title:'Working bracket',season:2026,schema_version:1,model:'original',snapshot:snapshots.original};
function storage(){const values=new Map();return {setItem:(k,v)=>values.set(k,v),getItem:k=>values.get(k)??null,removeItem:k=>values.delete(k)};}
test('Google redirect draft restores exact picks once',()=>{
  const store=storage();saveOAuthDraft(store,record);
  assert.deepEqual(takeOAuthDraft(store,'new-user'),record);
  assert.equal(takeOAuthDraft(store,'new-user'),null);
});
test('private draft is cleared when a different account returns',()=>{
  const store=storage();saveOAuthDraft(store,record,'user-a');
  assert.equal(takeOAuthDraft(store,'user-b'),null);
  assert.equal(takeOAuthDraft(store,'user-a'),null);
});
