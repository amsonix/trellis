import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startClusterPanel } from '../src/remote/panel.mjs';

const headers = { 'X-Trellis-Cluster':'1' };

async function fixture(t) {
  const calls = [];
  const panel = await startClusterPanel({
    snapshot: async () => ({ mode:'project', workers:[{ workerId:'local',online:true,capabilities:['codex'],load:0,capacity:1 }], tasks:[] }),
    assign: async () => true,
    agent: {
      message: async text => {
        calls.push(['message',text]);
        if (text === '只更新帮助') return { kind:'preview', reason:'建议处理 T-001', nonce:'a'.repeat(32), expiresAt:Date.now()+60000, notice:'离线预览', confirmation:'PRIVATE_CONFIRMATION', plan:{ version:1, maxRounds:4, timeoutMs:120000, previewDigest:'b'.repeat(64), project:{ id:'PRIVATE_PROJECT',baseRef:'c'.repeat(40),maxConcurrency:1 }, assignments:[{ taskId:'T-001',host:'codex',provider:'MollyCloud',model:'gpt-6.3-astra',effort:'high',requested:'gpt-6.3-astra',version:'fixture',writeDomains:['src/a.mjs'],taskHash:'d'.repeat(64) }] } };
        return { kind:'clarify', reason:'请指定任务编号。' };
      },
      confirm: async nonce => { calls.push(['confirm',nonce]); return { kind:'result',runId:'run-0123456789abcdef',phase:'running',tasks:[],secret:'PRIVATE_RESULT' }; }
      ,review: async (runId,taskId) => ({ kind:'review',runId,taskId,baseline:'HEAD · task scope',diff:'diff --git a/a b/a',diffTruncated:false,
        evidence:[{ id:'EV-abc-123',verdict:'pass',verificationLevel:'machine',exitCode:0,proves:['A1'],secret:'PRIVATE_EVIDENCE' }],verified:false,notice:'LOCAL_ONLY',secret:'PRIVATE_REVIEW' })
      ,feedback: async data => { calls.push(['feedback',data]); return { kind:'preview',reason:'重新规划',nonce:'f'.repeat(32),expiresAt:Date.now()+60000,
        plan:{ maxRounds:2,timeoutMs:1000,previewDigest:'e'.repeat(64),assignments:[{taskId:'T-001',host:'codex',provider:'MollyCloud',model:'gpt-6.3-astra',effort:'high',writeDomains:['src/a.mjs']}] } }; }
    }
  });
  t.after(panel.close);
  const post = (route, body, extra = {}) => fetch(panel.url+'/api/v1/'+route, { method:'POST', headers:{ ...headers, Origin:panel.url, 'Content-Type':'application/json', ...extra }, body:JSON.stringify(body) });
  return { panel, post, calls };
}

test('Agent panel renders safe plan cards and consumes one-use confirmation', async t => {
  const { panel, post, calls } = await fixture(t);
  const plan = await post('agent/message',{ message:'只更新帮助' });
  assert.equal(plan.status,200);
  const body = await plan.json();
  assert.equal(body.kind,'plan');
  assert.equal(body.assignments[0].writeDomains[0],'src/a.mjs');
  assert.doesNotMatch(JSON.stringify(body),/PRIVATE/);
  assert.equal((await post('agent/message',{ message:'继续' })).status,200);
  assert.equal((await post('agent/confirm',{ nonce:body.nonce })).status,200);
  assert.deepEqual(calls,[['message','只更新帮助'],['message','继续'],['confirm','a'.repeat(32)]]);
});

test('review lookup is read-only and line feedback returns a fresh bounded plan', async t => {
  const { post,calls } = await fixture(t);
  const review = await post('agent/review',{ runId:'run-0123456789abcdef',taskId:'T-001' });
  assert.equal(review.status,200);
  const body = await review.json();
  assert.equal(body.kind,'review');
  assert.equal(body.verified,false);
  assert.equal(body.crossHostStatus,'unverified');
  assert.equal(body.evidence[0].id,'EV-abc-123');
  assert.doesNotMatch(JSON.stringify(body),/PRIVATE/);
  const feedback = await post('agent/feedback',{ runId:'run-0123456789abcdef',taskId:'T-001',path:'src/a.mjs',line:12,comment:'请调整边界处理' });
  assert.equal(feedback.status,200);
  assert.equal((await feedback.json()).kind,'plan');
  assert.deepEqual(calls,[['feedback',{runId:'run-0123456789abcdef',taskId:'T-001',path:'src/a.mjs',line:12,comment:'请调整边界处理'}]]);
  assert.equal((await post('agent/review',{ runId:'bad',taskId:'T-001' })).status,400);
  assert.equal((await post('agent/feedback',{ runId:'run-0123456789abcdef',taskId:'T-001',line:0,comment:'x' })).status,400);
  assert.equal((await post('agent/feedback',{ runId:'run-0123456789abcdef',taskId:'T-001',comment:'x',extra:'y' })).status,400);
});

test('Agent panel rejects foreign origin and malformed natural-language payloads', async t => {
  const { post } = await fixture(t);
  assert.equal((await post('agent/message',{ message:'x' },{ Origin:'http://evil.invalid' })).status,403);
  assert.equal((await post('agent/message',{ message:'' })).status,400);
  assert.equal((await post('agent/confirm',{ nonce:'bad' })).status,400);
});
