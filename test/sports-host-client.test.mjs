import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHostedOddsClient} from '../src/sports-host-client.js';

test('shared analysis posts only selection fields with the bearer token and accepts exploratory verdicts',async()=>{
  const payload={sport:'nhl',eventId:'game',market:'h2h',selection:'Home',line:null,question:'Why?',probability:.9};
  const result={analysis:{verdict:'exploratory',reasons:['fixture']},agent:{status:'unavailable',text:'fixture'}};
  const client=createHostedOddsClient({baseUrl:'https://backend.test/',getSession:async()=>({user:{id:'u'},access_token:'test'}),
    fetcher:async(url,options)=>{
      assert.equal(url,'https://backend.test/api/sports/analysis');
      assert.equal(options.headers.Authorization,'Bearer test');
      const {probability,...allowed}=payload;
      assert.deepEqual(JSON.parse(options.body),allowed);
      return Response.json(result);
    }});
  assert.deepEqual(await client.requestSportsAnalysis(payload),result);
});
