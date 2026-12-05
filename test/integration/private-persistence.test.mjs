import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createBracketBuilder} from '../../src/bracket-builder.js';
test('private HTTP saves survive backend restart with RLS active',async()=>{
  const directory=await mkdtemp(join(tmpdir(),'bracket-private-pg-'));
  const userId=crypto.randomUUID(),token=crypto.randomUUID();let child;
  async function start(){
    child=fork('test/helpers/private-postgres-server.mjs',[],{env:{...process.env,TEST_DATABASE_DIR:directory,TEST_USER_ID:userId,TEST_ACCESS_TOKEN:token},stdio:['ignore','inherit','inherit','ipc']});
    const timeout=setTimeout(()=>child.kill(),15000);
    try{const [message]=await once(child,'message');return `http://127.0.0.1:${message.port}`;}finally{clearTimeout(timeout);}
  }
  async function stop(){const exited=once(child,'exit');child.send('stop');await exited;child=null;}
  const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
  try{
    let url=await start();assert.equal((await fetch(url+'/api/brackets')).status,401);
    const snapshot=JSON.parse(await readFile('test/fixtures/baseline.json','utf8')).historical_logistic;
    const body={title:'Private restart proof',season:2026,model:'historical_logistic',schema_version:1,snapshot};
    const response=await fetch(url+'/api/brackets',{method:'POST',headers,body:JSON.stringify(body)});
    assert.equal(response.status,201);const saved=await response.json();assert.equal(saved.user_id,userId);
    await stop();url=await start();
    const reopened=await(await fetch(url+'/api/brackets/'+saved.id,{headers})).json();
    assert.deepEqual(reopened.snapshot,snapshot);assert.equal(reopened.model,'historical_logistic');
    assert.equal((await fetch(url+'/api/featured',{method:'POST',headers,body:JSON.stringify({saved_bracket_id:saved.id,title:'Not an owner'})})).status,403);
    const renamed=await fetch(url+'/api/brackets/'+saved.id,{method:'PATCH',headers,body:JSON.stringify({title:'Renamed private save'})});
    assert.equal(renamed.status,200);assert.equal((await renamed.json()).title,'Renamed private save');
    const edited={...body,title:'Edited private save',snapshot:JSON.parse(JSON.stringify(body.snapshot))};
    delete edited.snapshot.east.r64[0].winner;
    const editedResponse=await fetch(url+'/api/brackets/'+saved.id,{method:'PATCH',headers,body:JSON.stringify(edited)});
    assert.equal(editedResponse.status,400);
    const editor=createBracketBuilder(()=>.75);editor.import(body.snapshot);
    const final=editor.games().find(game=>game.id==='championship');
    editor.pick(final.id,final.winner===final.team1?final.team2:final.team1);
    const exactEdited=editor.record('Edited private save');
    assert.notEqual(exactEdited.snapshot.champion,body.snapshot.champion);
    const updated=await fetch(url+'/api/brackets/'+saved.id,{method:'PATCH',headers,body:JSON.stringify(exactEdited)});
    assert.equal(updated.status,200);const updatedRecord=await updated.json();
    assert.equal(updatedRecord.id,saved.id);assert.equal(updatedRecord.title,'Edited private save');
    assert.deepEqual(updatedRecord.snapshot,exactEdited.snapshot);
    await stop();url=await start();
    const reopenedEdited=await(await fetch(url+'/api/brackets/'+saved.id,{headers})).json();
    assert.equal(reopenedEdited.id,saved.id);assert.deepEqual(reopenedEdited.snapshot,exactEdited.snapshot);
    assert.equal((await fetch(url+'/api/brackets/'+saved.id,{method:'DELETE',headers})).status,200);
    assert.equal((await fetch(url+'/api/brackets/'+saved.id,{headers})).status,404);
    const builder=createBracketBuilder(()=>.75);
    for(let i=0;i<63;i++){
      const game=builder.games().find(g=>g.team1&&g.team2&&!g.winner);builder.pick(game.id,game.team2);
    }
    const custom=builder.record('My custom upset bracket');
    const customResponse=await fetch(url+'/api/brackets',{method:'POST',headers,body:JSON.stringify(custom)});
    assert.equal(customResponse.status,201);const customSaved=await customResponse.json();
    await stop();url=await start();
    const customReopened=await(await fetch(url+'/api/brackets/'+customSaved.id,{headers})).json();
    assert.deepEqual(customReopened.snapshot,custom.snapshot);
    const editable=createBracketBuilder(()=>.75);editable.import(customReopened.snapshot);
    assert.equal(editable.grade().letter,'F');
  }finally{if(child)await stop();await rm(directory,{recursive:true,force:true});}
});
