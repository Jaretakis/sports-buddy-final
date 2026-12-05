import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createGoogleAuth,readGoogleConfig} from '../src/google-auth.js';

test('Google configuration rejects absent settings and private server keys',()=>{
  assert.equal(readGoogleConfig({}).enabled,false);
  assert.equal(readGoogleConfig({VITE_SUPABASE_URL:'https://example.supabase.co',VITE_SUPABASE_PUBLISHABLE_KEY:'sb_secret_test'}).enabled,false);
  assert.equal(readGoogleConfig({VITE_SUPABASE_URL:'https://example.supabase.co',VITE_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test'}).enabled,true);
});

test('Google uses a callback on the current app origin and minimal scopes',async()=>{
  let options;
  const client={auth:{signInWithOAuth:async args=>{options=args;return {data:{url:'https://example.supabase.co/auth/v1/authorize?provider=google'},error:null};}}};
  const auth=createGoogleAuth(client,{origin:'https://bracket.example',supabaseUrl:'https://example.supabase.co'});
  assert.match(await auth.signIn(),/^https:\/\/example.supabase.co\/auth\/v1\/authorize/);
  assert.equal(options.provider,'google');
  assert.equal(options.options.redirectTo,'https://bracket.example/auth/callback');
  assert.equal(options.options.scopes,'openid email profile');
  assert.equal(options.options.skipBrowserRedirect,true);
});

test('callback denial never creates a session and a code is exchanged once',async()=>{
  let calls=0;
  const client={auth:{exchangeCodeForSession:async()=>{calls++;return {data:{session:{user:{id:'test-user'}}},error:null};}}};
  const auth=createGoogleAuth(client,{origin:'https://bracket.example',supabaseUrl:'https://example.supabase.co'});
  await assert.rejects(()=>auth.finishCallback('?error=access_denied'),/cancelled/);
  assert.equal(calls,0);
  const result=await Promise.all([auth.finishCallback('?code=test-only'),auth.finishCallback('?code=test-only')]);
  assert.equal(calls,1);
  assert.equal(result[0].user.id,'test-user');
});

test('provider errors and unexpected redirect destinations fail safely',async()=>{
  const make=result=>createGoogleAuth({auth:{signInWithOAuth:async()=>result}},{origin:'https://bracket.example',supabaseUrl:'https://example.supabase.co'});
  await assert.rejects(()=>make({error:{message:'provider unavailable'}}).signIn(),/could not start/);
  await assert.rejects(()=>make({data:{url:'https://other.example/phishing'}}).signIn(),/unexpected/);
});
