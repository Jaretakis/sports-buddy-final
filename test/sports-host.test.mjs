import test from 'node:test';
import assert from 'node:assert/strict';

const source=new URL('../src/sports-host-client.js',import.meta.url);
const load=()=>import(source.href);
const session={user:{id:'james'},access_token:'test-session'};

test('hosted odds require Google sign-in before any request',async()=>{
  const {createHostedOddsClient}=await load();
  let calls=0;
  const client=createHostedOddsClient({baseUrl:'https://backend.test/functions/v1/bracket-api',getSession:async()=>null,fetcher:async()=>{calls++;}});
  await assert.rejects(()=>client.requestOdds({sport:'nfl'}),/Sign in with Google/);
  assert.equal(calls,0);
});

test('hosted odds use the backend bearer token and preserve retrieval time',async()=>{
  const {createHostedOddsClient}=await load();
  const client=createHostedOddsClient({baseUrl:'https://backend.test/functions/v1/bracket-api/',getSession:async()=>session,fetcher:async(url,options)=>{
    assert.equal(url,'https://backend.test/functions/v1/bracket-api/api/odds?sport=nfl');
    assert.equal(options.headers.Authorization,'Bearer test-session');
    return new Response(JSON.stringify({data:[],fetchedAt:'2026-10-27T15:00:00Z',cached:true}));
  }});
  assert.deepEqual(await client.requestOdds({sport:'nfl'}),{data:[],fetchedAt:'2026-10-27T15:00:00Z',cached:true});
});

test('an odds response cannot reappear after an account switch',async()=>{
  const {createHostedOddsClient}=await load();let current=session,finish;
  const client=createHostedOddsClient({baseUrl:'https://backend.test',getSession:async()=>current,fetcher:()=>new Promise(done=>{finish=done;})});
  const pending=client.requestOdds({sport:'mlb'});
  await new Promise(done=>setImmediate(done));current=null;
  finish(new Response(JSON.stringify({data:[],fetchedAt:'2026-10-27T15:00:00Z'})));
  await assert.rejects(()=>pending,/account changed/i);
});

test('hosted odds surface backend quota errors without exposing credentials',async()=>{
  const {createHostedOddsClient}=await load();
  const client=createHostedOddsClient({baseUrl:'https://backend.test',getSession:async()=>session,fetcher:async()=>new Response(JSON.stringify({error:{message:'Daily live-odds limit reached.'}}),{status:429})});
  await assert.rejects(()=>client.requestOdds({sport:'nfl'}),/Daily live-odds limit reached/);
});
