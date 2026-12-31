import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startClusterPanel } from '../src/remote/panel.mjs';

test('Agent runtime endpoint exposes evidence state without marking imported receipts verified', async t => {
  const panel = await startClusterPanel({
    snapshot: async () => ({ mode:'project',workers:[],tasks:[] }),
    assign: async () => true,
    agent: { message:async () => ({ kind:'clarify',reason:'x' }), confirm:async () => ({ kind:'blocked',reason:'x' }),
      result:async runId => ({ kind:'result',runId,phase:'completed',secret:'PRIVATE',tasks:[{ taskId:'T-001',phase:'completed',handoff:'incomplete',reportId:null,evidenceIds:[],receiptStatus:'unverified',verified:false }] }) }
  });
  t.after(panel.close);
  const post = (body, extra={}) => fetch(panel.url+'/api/v1/agent/result',{ method:'POST',headers:{ Origin:panel.url,'X-Trellis-Cluster':'1','Content-Type':'application/json',...extra },body:JSON.stringify(body) });
  const response = await post({ runId:'run-0123456789abcdef' });
  assert.equal(response.status,200);
  const body = await response.json();
  assert.equal(body.tasks[0].receiptStatus,'unverified');
  assert.equal(body.tasks[0].verified,false);
  assert.doesNotMatch(JSON.stringify(body),/PRIVATE/);
  assert.equal((await post({ runId:'bad' })).status,400);
  assert.equal((await post({ runId:'run-0123456789abcdef' },{ Origin:'http://evil.invalid' })).status,403);
});
