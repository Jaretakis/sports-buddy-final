import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSharedApi} from '../src/shared-api.js';
test('browser credentials remain in memory and disconnect removes access',async()=>{
  let header;
  const api=createSharedApi('https://example.test',async(url,options)=>{header=options.headers.Authorization;return Response.json([]);});
  await assert.rejects(()=>api.request('/api/brackets'));
  api.connect('tester','test-only');await api.request('/api/brackets');
  assert.equal(header,'Basic '+btoa('tester:test-only'));
  api.disconnect();await assert.rejects(()=>api.request('/api/brackets'));
});
test('expired or incorrect credentials are cleared',async()=>{
  const api=createSharedApi('https://example.test',async()=>Response.json({error:{message:'Reconnect'}},{status:401}));
  api.connect('tester','test-only');await assert.rejects(()=>api.request('/api/brackets'),/Reconnect/);
  await assert.rejects(()=>api.request('/api/brackets'),/Connect before/);
});
