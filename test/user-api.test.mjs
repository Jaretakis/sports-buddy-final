import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createUserHandler} from '../supabase/functions/bracket-api/user-handler.js';
import {createUserRepository} from '../supabase/functions/bracket-api/user-repository.js';
const snapshot=JSON.parse(await readFile(new URL('./fixtures/baseline.json',import.meta.url),'utf8')).original;
const record={title:'My picks',season:2026,model:'original',schema_version:1,snapshot};
const id='11111111-1111-4111-8111-111111111111';
function handler(repository={}){return createUserHandler({commit:'a'.repeat(40),authenticate:async token=>token==='test-user'?{id}:null,repositoryFor:()=>({isOwner:async()=>false,...repository}),origins:['http://localhost:5173']});}
const request=(path,method='GET',body,token='test-user')=>new Request('http://localhost'+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
test('version is public, invalid or missing Google sessions are rejected',async()=>{
  assert.equal((await handler()(request('/api/version','GET',null,null))).status,200);
  for(const token of [null,'invalid'])assert.equal((await handler()(request('/api/brackets','GET',null,token))).status,401);
  assert.equal((await handler()(request('/api/brackets/'+id,'PATCH',record,null))).status,401);
});
test('Supabase function-name paths preserve the exact public version route',async()=>{
  for(const prefix of ['/bracket-api','/functions/v1/bracket-api','']){
    assert.equal((await handler()(request(prefix+'/api/version','GET',null,null))).status,200);
    assert.equal((await handler()(request(prefix+'/api/brackets','GET',null,null))).status,401);
  }
  assert.equal((await handler()(request('/other/bracket-api/api/version','GET',null,null))).status,401);
});
test('regular users cannot publish, edit or delete featured brackets',async()=>{
  for(const [method,path] of [['POST','/api/featured'],['PATCH','/api/featured/'+id],['DELETE','/api/featured/'+id]])assert.equal((await handler()(request(path,method,{title:'Test'}))).status,403);
});
test('saved ownership comes only from the verified session',async()=>{
  let saved,owner;
  const response=await handler({createOwn:async(r,user)=>{saved=r;owner=user;return {id,...r};}})(request('/api/brackets','POST',{...record,user_id:'attacker-id'}));
  assert.equal(response.status,201);assert.equal(owner,id);assert.equal(saved.user_id,undefined);
});
test('another account private ID does not reveal data',async()=>{
  assert.equal((await handler({getOwn:async()=>null})(request('/api/brackets/'+id))).status,404);
});
test('saved bracket PATCH updates the complete parsed snapshot in place',async()=>{
  let update;
  const response=await handler({updateOwn:async(bracketId,parsed)=>{update={bracketId,parsed};return {id,...parsed,user_id:id};}})(request('/api/brackets/'+id,'PATCH',{...record,id:'spoof',user_id:'attacker',created_at:'spoof'}));
  assert.equal(response.status,200);
  assert.deepEqual(update,{bracketId:id,parsed:record});
  assert.deepEqual((await response.json()).snapshot,record.snapshot);
});
test('malformed or partial snapshot PATCH is rejected without changing the row',async()=>{
  let updates=0;
  const invalid=[null,{...record,snapshot:null},{...record,snapshot:{...record.snapshot,east:null}},{...record,snapshot:{...record.snapshot,champion:'not a team'}}];
  for(const body of invalid){
    const response=await handler({updateOwn:async()=>{updates++;return record;}})(request('/api/brackets/'+id,'PATCH',body));
    assert.equal(response.status,400);
  }
  assert.equal(updates,0);
});
test('a row hidden by ownership RLS returns 404 for full updates',async()=>{
  const response=await handler({updateOwn:async()=>null})(request('/api/brackets/'+id,'PATCH',record));
  assert.equal(response.status,404);
});
test('title-only PATCH remains rename-compatible',async()=>{
  let renamed;
  const response=await handler({renameOwn:async(...args)=>{renamed=args;return {id,title:'Renamed'};}})(request('/api/brackets/'+id,'PATCH',{title:'Renamed'}));
  assert.equal(response.status,200);
  assert.deepEqual(renamed,[id,'Renamed']);
});
test('owner cannot update a featured snapshot through PATCH',async()=>{
  let renamed=false;
  const response=await handler({isOwner:async()=>true,renameFeatured:async()=>{renamed=true;return record;}})(request('/api/featured/'+id,'PATCH',record));
  assert.equal(response.status,400);
  assert.equal(renamed,false);
});
test('repository update whitelist excludes client identity fields',async()=>{
  let payload;
  const client={from:()=>({update(values){payload=values;return {eq:()=>({select:()=>({maybeSingle:async()=>({data:record,error:null})})})};}})};
  const repository=createUserRepository(client);
  await repository.updateOwn(id,{...record,id:'spoof',user_id:'attacker',created_at:'spoof'});
  assert.deepEqual(Object.keys(payload).sort(),['model','schema_version','season','snapshot','title','updated_at']);
});
