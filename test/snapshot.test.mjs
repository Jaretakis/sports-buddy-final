import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseBracket} from '../supabase/functions/_shared/snapshot.js';
const fixture=JSON.parse(await readFile('test/fixtures/baseline.json','utf8'));
const record=()=>({title:'My bracket',season:2026,model:'original',schema_version:1,snapshot:structuredClone(fixture.original)});
test('all existing model outputs are valid snapshots',()=>{
  for(const model of Object.keys(fixture))assert.deepEqual(parseBracket({...record(),model,snapshot:fixture[model]}).snapshot,fixture[model]);
});
test('unknown teams and inconsistent progression are rejected',()=>{
  const r=record();r.snapshot.east.r64[0].team1='<script>alert(1)</script>';
  assert.throws(()=>parseBracket(r));
  const c=record();c.snapshot.champion='Siena';assert.throws(()=>parseBracket(c));
});
test('model and seed metadata cannot disagree',()=>{
  const r=record();r.model='made-up';assert.throws(()=>parseBracket(r));
  const x=record();x.snapshot.east.r64[0].winnerSeed=99;assert.throws(()=>parseBracket(x));
});
