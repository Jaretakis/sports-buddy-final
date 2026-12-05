import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
test('HTTP writes survive a backend process restart with Postgres',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'bracket-pg-'));
  const user=crypto.randomUUID(),password=crypto.randomUUID();
  let child;
  async function start(){
    child=fork('test/helpers/postgres-server.mjs',[],{env:{...process.env,TEST_DATABASE_DIR:directory,TEST_USERNAME:user,TEST_PASSWORD:password},stdio:['ignore','inherit','inherit','ipc']});
    const timeout=setTimeout(()=>child.kill(),15000);
    try{const [message]=await once(child,'message');return `http://127.0.0.1:${message.port}`;}finally{clearTimeout(timeout);}
  }
  async function stop(){const exited=once(child,'exit');child.send('stop');await exited;child=null;}
  const headers={Authorization:'Basic '+btoa(user+':'+password),'Content-Type':'application/json'};
  try{
    let url=await start();
    assert.equal((await fetch(url+'/api/brackets')).status,401);
    const snapshot=JSON.parse(await readFile('test/fixtures/baseline.json','utf8')).historical_logistic;
    const body={title:'Restart proof',season:2026,model:'historical_logistic',schema_version:1,snapshot};
    const saved=await fetch(url+'/api/brackets',{method:'POST',headers,body:JSON.stringify(body)});
    assert.equal(saved.status,201);const original=await saved.json();
    await stop();url=await start();
    const reopened=await(await fetch(url+'/api/brackets/'+original.id,{headers})).json();
    assert.deepEqual(reopened.snapshot,snapshot);assert.equal(reopened.model,'historical_logistic');
    const renamed=await fetch(url+'/api/brackets/'+original.id,{method:'PATCH',headers,body:JSON.stringify({title:'Renamed'})});
    assert.equal(renamed.status,200);assert.equal((await renamed.json()).title,'Renamed');
    assert.equal((await fetch(url+'/api/brackets/'+original.id,{method:'DELETE',headers})).status,200);
    assert.equal((await fetch(url+'/api/brackets/'+original.id,{headers})).status,404);
  }finally{if(child)await stop();await rm(directory,{recursive:true,force:true});}
});
