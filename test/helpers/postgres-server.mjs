// Disposable test adapter: the production adapter uses Supabase's PostgREST API.
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createHandler} from '../../supabase/functions/bracket-api/handler.js';
const db=new PGlite(process.env.TEST_DATABASE_DIR);
if(!(await db.query("select to_regclass('public.part_a_brackets') as table_name")).rows[0].table_name){
  await db.exec('create role anon; create role authenticated; create role service_role;');
  await db.exec(await readFile('supabase/migrations/202610080001_part_a_brackets.sql','utf8'));
}
const fields=['title','season','model','schema_version','snapshot'];
const repository={
  list:async()=>(await db.query('select id,title,season,model,schema_version,created_at,updated_at from part_a_brackets order by created_at desc')).rows,
  get:async id=>(await db.query('select * from part_a_brackets where id=$1',[id])).rows[0]??null,
  create:async record=>(await db.query('insert into part_a_brackets(title,season,model,schema_version,snapshot) values($1,$2,$3,$4,$5) returning *',fields.map(k=>k==='snapshot'?JSON.stringify(record[k]):record[k]))).rows[0],
  rename:async(id,title)=>(await db.query('update part_a_brackets set title=$2,updated_at=now() where id=$1 returning *',[id,title])).rows[0]??null,
  remove:async id=>(await db.query('delete from part_a_brackets where id=$1 returning id',[id])).rows.length===1
};
const handler=createHandler({username:process.env.TEST_USERNAME,password:process.env.TEST_PASSWORD,repository,commit:'a'.repeat(40)});
const server=createServer(async(req,res)=>{
  try{
    const request=new Request(`http://127.0.0.1${req.url}`,{method:req.method,headers:req.headers,...(['GET','HEAD'].includes(req.method)?{}:{body:req,duplex:'half'})});
    const result=await handler(request);
    res.writeHead(result.status,Object.fromEntries(result.headers));res.end(await result.text());
  }catch{res.writeHead(500);res.end('Test server failed');}
});
server.listen(0,'127.0.0.1',()=>process.send({port:server.address().port}));
process.on('message',async message=>{
  if(message==='stop')server.close(async()=>{await db.close();process.exit(0);});
});
