import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runInNewContext} from 'node:vm';
import {forecast,handler,now,request} from './helpers/nfl-analysis.mjs';
import {packageNFLAnalysis} from '../scripts/package-nfl-analysis.mjs';
import {createNFLAnalysisRepository} from '../supabase/functions/bracket-api/nfl-analysis-repository.js';
test('backend package contains byte-identical selected public inputs and runtime modules',async()=>{
  const destination=await mkdtemp(join(tmpdir(),'nfl-analysis-package-'));
  try{
    await packageNFLAnalysis(destination);
    for(const [asset,source] of [
      ['nfl-recommender.js','src'],['market-core.js','src'],['nfl-settlement.js','src'],
      ['winner-data.json','apps/nfl/data'],['news-insights.json','apps/nfl/data'],
      ['sports-advisor-core.js','src'],['advisor-models.json','data']]){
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

test('packaged reviewed news reaches authoritative analysis with the same retrieval evidence and numbers',async t=>{
  const destination=await mkdtemp(join(tmpdir(),'nfl-reviewed-news-'));
  t.after(()=>rm(destination,{recursive:true,force:true}));
  await packageNFLAnalysis(destination);
  const runtime={URL,structuredClone};
  runInNewContext(await readFile(join(destination,'nfl-recommender.js'),'utf8'),runtime);
  const digest={schemaVersion:1,scope:'context-only',season:2026,week:13,reviewedAt:'2026-12-06T14:58:00Z',
    insights:[{id:'practice-data',teamCodes:['DET'],title:'Team practice data',category:'practice',
      summary:'Reviewed participation data.',whyItMatters:'Participation adds context.',confidence:'medium',status:'watch',
      expiresAt:'2026-12-07T18:00:00Z',scoreAdjustment:null,stats:[],
      sources:[{title:'Undated data',url:'https://example.test/team-data',fact:'A player was limited.',
        eventDate:'2026-12-06',publishedAt:null,retrievedAt:'2026-12-06T14:57:00Z'}]}]};
  const loadForecasts=async()=>({...forecast,games:[{...forecast.games[0],season:2026,week:13}]});
  const response=await handler({loadForecasts,loadNews:async()=>runtime.NFLRecommender.reviewedNews(digest,now)})(request());
  const {analysis}=await response.json();
  const {analysis:baseline}=await (await handler({loadForecasts})(request())).json();
  assert.deepEqual(analysis.metrics,baseline.metrics);
  assert.deepEqual(analysis.evidence.news[0]?.sources,digest.insights[0].sources);
});
