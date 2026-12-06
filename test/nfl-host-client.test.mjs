import test from 'node:test';
import assert from 'node:assert/strict';
import {createHostedOddsClient} from '../src/sports-host-client.js';

const payload={eventId:'game',selection:'Home',market:'spreads',line:-3,participant:'',bookKey:'draftkings',expectedOdds:-110,expectedUpdated:'2026-12-06T14:00:00Z'};
const session={user:{id:'one'},access_token:'session-only'};
const result={analysis:{verdict:'unavailable',reasons:['Unsupported spread']},agent:{status:'unavailable',text:'Unsupported spread',evidenceIds:[]}};
test('analysis sends exact quote guards and bearer only to configured backend',async()=>{
 const client=createHostedOddsClient({baseUrl:'https://backend.test/',getSession:async()=>session,fetcher:async(url,options)=>{
  assert.equal(url,'https://backend.test/api/nfl/analysis');assert.equal(options.method,'POST');
  assert.deepEqual(JSON.parse(options.body),payload);assert.equal(options.headers.Authorization,'Bearer session-only');assert.ok(options.signal);return Response.json(result);
 }});
 assert.deepEqual(await client.requestNFLAnalysis({...payload,win:1}),result);
});
test('analysis rejects missing configuration, signed out users, changed accounts and unavailable service',async()=>{
 for(const [baseUrl,identity,expected] of [['',session,/configured/i],['https://backend.test',null,/sign in/i]]){
  const client=createHostedOddsClient({baseUrl,getSession:async()=>identity,fetcher:()=>assert.fail('unexpected fetch')});await assert.rejects(()=>client.requestNFLAnalysis(payload),expected);
 }
 let current=session;
 const client=createHostedOddsClient({baseUrl:'https://backend.test',getSession:async()=>current,fetcher:async()=>{current={...session,user:{id:'two'}};return Response.json(result);}});
 await assert.rejects(()=>client.requestNFLAnalysis(payload),/account changed/i);
 const unavailable=createHostedOddsClient({baseUrl:'https://backend.test',getSession:async()=>session,fetcher:async()=>new Response('',{status:404})});await assert.rejects(()=>unavailable.requestNFLAnalysis(payload),/unavailable/i);
});

test('insecure remote origins and oversized requests are rejected before transmission',async()=>{
 for(const [baseUrl,body] of [['http://remote.test',payload],['https://backend.test',{...payload,question:'x'.repeat(601)}]]){
  const client=createHostedOddsClient({baseUrl,getSession:async()=>session,fetcher:()=>assert.fail('unexpected request')});
  await assert.rejects(()=>client.requestNFLAnalysis(body),/secure|too large/);
 }
});