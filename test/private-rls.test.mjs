import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',owner='33333333-3333-4333-8333-333333333333';
test('Postgres protects private brackets and enforces owner permissions even without the app',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;
      insert into auth.users values ('${a}'),('${b}'),('${owner}');`);
    await db.exec(await readFile(new URL('../supabase/migrations/202610120002_private_brackets.sql',import.meta.url),'utf8'));
    await db.query('insert into app_owners values ($1)',[owner]);
    async function as(user,sql,args=[]){
      await db.exec('begin; set local role authenticated;');
      try{await db.query("select set_config('request.jwt.claim.sub',$1,true)",[user]);const result=await db.query(sql,args);await db.exec('commit');return result.rows;}
      catch(error){await db.exec('rollback');throw error;}
    }
    const row=(await as(a,"insert into saved_brackets(user_id,title,season,model,schema_version,snapshot) values($1,'Private',2026,'original',1,'{}') returning id",[a]))[0];
    assert.equal((await as(a,'select * from saved_brackets')).length,1);
    for(const user of [b,owner]){
      assert.equal((await as(user,'select * from saved_brackets where id=$1',[row.id])).length,0);
      assert.equal((await as(user,"update saved_brackets set title='Other' where id=$1 returning id",[row.id])).length,0);
      assert.equal((await as(user,'delete from saved_brackets where id=$1 returning id',[row.id])).length,0);
    }
    await assert.rejects(()=>as(a,"insert into saved_brackets(user_id,title,season,model,schema_version,snapshot) values($1,'Spoof',2026,'original',1,'{}')",[b]));
    await assert.rejects(()=>as(a,'update saved_brackets set user_id=$1 where id=$2',[b,row.id]));
    await assert.rejects(()=>as(a,'insert into app_owners values ($1)',[a]));
    assert.equal((await as(a,'select is_app_owner() as owner'))[0].owner,false);
    assert.equal((await as(owner,'select is_app_owner() as owner'))[0].owner,true);
    await assert.rejects(()=>as(a,"insert into featured_brackets(published_by,title,season,model,schema_version,snapshot) values($1,'Featured',2026,'original',1,'{}')",[a]));
    const featured=(await as(owner,"insert into featured_brackets(published_by,title,season,model,schema_version,snapshot) values($1,'Featured',2026,'original',1,'{}') returning id",[owner]))[0];
    assert.equal((await as(b,'select * from featured_brackets')).length,1);
    assert.equal((await as(b,"update featured_brackets set title='Other' returning id")).length,0);
    assert.equal((await as(b,'delete from featured_brackets returning id')).length,0);
    assert.equal((await as(owner,'delete from featured_brackets where id=$1 returning id',[featured.id])).length,1);
  }finally{await db.close();}
});
