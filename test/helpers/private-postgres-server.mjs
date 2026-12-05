// Disposable HTTP/RLS harness. Production verifies tokens through Supabase Auth.
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createUserHandler} from '../../supabase/functions/bracket-api/user-handler.js';
const db=new PGlite(process.env.TEST_DATABASE_DIR),userId=process.env.TEST_USER_ID;
if(!(await db.query("select to_regclass('public.saved_brackets') as name")).rows[0].name){
  await db.exec(`create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;`);
  await db.query('insert into auth.users values ($1)',[userId]);
  await db.exec(await readFile('supabase/migrations/202610120002_private_brackets.sql','utf8'));
}
let pending=Promise.resolve();
function asUser(sql,args=[]){
  const result=pending.then(async()=>{
    await db.exec('begin; set local role authenticated;');
    try{await db.query("select set_config('request.jwt.claim.sub',$1,true)",[userId]);const rows=(await db.query(sql,args)).rows;await db.exec('commit');return rows;}
    catch(error){await db.exec('rollback');throw error;}
  });pending=result.catch(()=>{});return result;
}
const repository={
  isOwner:async()=>(await asUser('select is_app_owner() as owner'))[0].owner,
  listOwn:()=>asUser('select id,title,season,model,schema_version,created_at,updated_at from saved_brackets order by created_at desc'),
  getOwn:async id=>(await asUser('select * from saved_brackets where id=$1',[id]))[0]??null,
  createOwn:async(record,id)=>(await asUser('insert into saved_brackets(user_id,title,season,model,schema_version,snapshot) values($1,$2,$3,$4,$5,$6) returning *',[id,record.title,record.season,record.model,record.schema_version,JSON.stringify(record.snapshot)]))[0],
  renameOwn:async(id,title)=>(await asUser('update saved_brackets set title=$2,updated_at=now() where id=$1 returning *',[id,title]))[0]??null,
  updateOwn:async(id,record)=>(await asUser('update saved_brackets set title=$2,season=$3,model=$4,schema_version=$5,snapshot=$6,updated_at=now() where id=$1 returning *',[id,record.title,record.season,record.model,record.schema_version,JSON.stringify(record.snapshot)]))[0]??null,
  deleteOwn:async id=>(await asUser('delete from saved_brackets where id=$1 returning id',[id])).length===1
};
const handler=createUserHandler({authenticate:async token=>token===process.env.TEST_ACCESS_TOKEN?{id:userId}:null,repositoryFor:()=>repository,commit:'a'.repeat(40)});
const server=createServer(async(req,res)=>{
  try{
    const result=await handler(new Request(`http://127.0.0.1${req.url}`,{method:req.method,headers:req.headers,...(['GET','HEAD'].includes(req.method)?{}:{body:req,duplex:'half'})}));
    res.writeHead(result.status,Object.fromEntries(result.headers));res.end(await result.text());
  }catch{res.writeHead(500);res.end('Test server failed');}
});
server.listen(0,'127.0.0.1',()=>process.send({port:server.address().port}));
process.on('message',message=>{if(message==='stop')server.close(async()=>{await pending;await db.close();process.exit(0);});});
