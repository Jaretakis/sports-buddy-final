import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
test('atomic service-only agent reservations enforce rolling hourly and UTC daily budgets',async()=>{
  const db=new PGlite();
  const user=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
  try{
    await db.exec('create role anon; create role authenticated; create role service_role bypassrls; create schema auth; create table auth.users(id uuid primary key);');
    for(let i=0;i<12;i++)await db.query('insert into auth.users values($1)',[user(i)]);
    await db.exec(await readFile(new URL('../supabase/migrations/202612060001_nfl_agent_budget.sql',import.meta.url),'utf8'));
    for(const role of ['anon','authenticated']){
      await db.exec('set role '+role);
      await assert.rejects(()=>db.query('select public.reserve_nfl_agent_call($1)',[user(0)]));
      await assert.rejects(()=>db.query('select * from public.nfl_agent_calls'));
      await assert.rejects(()=>db.query('insert into public.nfl_agent_calls(user_id) values($1)',[user(0)]));await db.exec('reset role');
    }
    assert.equal((await db.query("select relrowsecurity from pg_class where oid='public.nfl_agent_calls'::regclass")).rows[0].relrowsecurity,true);
    await db.query("insert into public.nfl_agent_calls(user_id,reserved_at) values($1,now()-interval '2 days')",[user(0)]);
    await db.exec('set role service_role');
    const reserve=async i=>(await db.query('select public.reserve_nfl_agent_call($1) as allowed',[user(i)])).rows[0].allowed;
    const burst=await Promise.all(Array.from({length:13},()=>reserve(0)));assert.equal(burst.filter(Boolean).length,10);
    for(let i=1;i<=9;i++)for(let j=0;j<10;j++)assert.equal(await reserve(i),true);
    assert.equal(await reserve(10),false);assert.equal(await reserve(11),false);
    await db.exec('reset role');await db.query('delete from auth.users where id=$1',[user(0)]);await db.exec('set role service_role');
    assert.equal(await reserve(10),false,'deleting an account cannot replenish the shared budget');
  }finally{await db.close();}
});
