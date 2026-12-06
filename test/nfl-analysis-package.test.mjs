import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {packageNFLAnalysis} from '../scripts/package-nfl-analysis.mjs';
import {createNFLAnalysisRepository} from '../supabase/functions/bracket-api/nfl-analysis-repository.js';
test('backend package contains byte-identical selected public inputs and runtime modules',async()=>{
  const destination=await mkdtemp(join(tmpdir(),'nfl-analysis-package-'));
  try{
    await packageNFLAnalysis(destination);
    for(const [asset,source] of [
      ['nfl-recommender.js','src'],['market-core.js','src'],['nfl-settlement.js','src'],
      ['winner-data.json','apps/nfl/data'],['news-insights.json','apps/nfl/data']]){
      const original=await readFile(new URL('../sports-buddy/'+source+'/'+asset,import.meta.url));
      assert.deepEqual(await readFile(join(destination,asset)),original);
    }
  }finally{await rm(destination,{recursive:true,force:true});}
});
test('quota adapter allows only an affirmative service RPC result',async()=>{
  for(const [reply,allowed] of [[{data:true},true],[{data:'true'},false],[{error:{message:'private'},data:true},false]]){
    const r=createNFLAnalysisRepository({rpc:async(name,params)=>{assert.equal(name,'reserve_nfl_agent_call');assert.deepEqual(params,{p_user_id:'user'});return reply;}});
    assert.equal(await r.reserveBudget('user'),allowed);
  }
});
