import test from 'node:test';
import assert from 'node:assert/strict';

const options={key:'test-provider-value',projectRef:'ltujdakuxolzmprkltjq',accessToken:'test-management-token'};
test('secret deployment sends values only in a fixed HTTPS request body and token header',async()=>{
  const {configureOddsSecret}=await import('../scripts/lib/odds-secret.mjs');
  await configureOddsSecret({...options,fetcher:async(url,init)=>{
    assert.equal(url,'https://api.supabase.com/v1/projects/ltujdakuxolzmprkltjq/secrets');
    assert.equal(init.redirect,'error');assert.equal(init.headers.Authorization,'Bearer test-management-token');
    assert.deepEqual(JSON.parse(init.body),[{name:'ODDS_API_KEY',value:'test-provider-value'}]);
    return new Response('ignored',{status:201});
  }});
});
test('permission failures report HTTP status and omit all response content',async()=>{
  const {configureOddsSecret}=await import('../scripts/lib/odds-secret.mjs');
  await assert.rejects(()=>configureOddsSecret({...options,fetcher:async()=>new Response('test-provider-value test-management-token',{status:403})}),error=>{
    assert.match(error.message,/HTTP 403/);assert.match(error.message,/secrets.*write/i);
    assert.doesNotMatch(error.message,/test-provider-value|test-management-token/);return true;
  });
});
test('invalid provider values are rejected before any management call',async()=>{
  const {configureOddsSecret}=await import('../scripts/lib/odds-secret.mjs');let calls=0;
  await assert.rejects(()=>configureOddsSecret({...options,key:'invalid\nvalue',fetcher:async()=>{calls++;}}),/invalid/);
  assert.equal(calls,0);
});
