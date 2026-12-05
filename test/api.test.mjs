import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHandler} from '../supabase/functions/bracket-api/handler.js';
const make=()=>createHandler({username:'test-user',password:'unit-test-only',commit:'a'.repeat(40),repository:{list:async()=>[]},origins:['http://localhost:5173']});
test('data is refused without Basic auth',async()=>{
  const response=await make()(new Request('http://localhost/api/brackets'));
  assert.equal(response.status,401);
  assert.match(response.headers.get('www-authenticate'),/^Basic/);
});
test('version is the explicit public exception',async()=>{
  assert.deepEqual(await (await make()(new Request('http://localhost/api/version'))).json(),{commit:'a'.repeat(40)});
});
test('correct shared credentials unlock the collection',async()=>{
  const r=await make()(new Request('http://localhost/api/brackets',{headers:{Authorization:'Basic '+btoa('test-user:unit-test-only')}}));
  assert.equal(r.status,200);assert.deepEqual(await r.json(),[]);
});
