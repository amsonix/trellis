import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startLocalCluster } from '../src/remote/cluster/supervisor.mjs';
import { setTimeout as delay } from 'node:timers/promises';

const entry = fileURLToPath(new URL('../examples/local-cluster.mjs',import.meta.url));
const run = (...args) => spawnSync(process.execPath,[entry,...args],{ encoding:'utf8',timeout:90000 });

test('no implicit launch or configurable commands, project paths or hosts',() => {
  assert.match(run().stdout,/--check/);
  for (const args of [['--panel','--host','0.0.0.0'],['--check','--dir','.'],['--exec','anything']]) {
    const result = run(...args);
    assert.equal(result.status,2);
    assert.doesNotMatch(result.stdout,/127[.]0[.]0[.]1|"ok":true/);
  }
});

test('local cluster exercises operator approval, mTLS refusal, two live leases, restart and verified board receipts',() => {
  const result = run('--check');
  assert.equal(result.status,0,result.stderr);
  const check = JSON.parse(result.stdout);
  assert.equal(check.ok,true);
  assert.equal(check.workers,3);
  assert.equal(check.done,3);
  assert.equal(check.modelCalls,0);
  assert.deepEqual(check.refused,['unconfirmed','identity','unassigned','duplicate','frozen','unobserved']);
  assert.equal(check.parallel,2);
  assert.equal(check.recovered,true);
  assert.equal(new Set(check.results.map(row => row.reportId)).size,3);
  assert.equal(new Set(check.results.flatMap(row => row.evidenceIds)).size,3);
  for (const row of check.results) assert.match(row.commit,/^[0-9a-f]{40}$/);
  assert.doesNotMatch(result.stdout,/PRIVATE KEY|Bearer |"csrfNonce"|[/](Users|tmp)[/]/i);
});

test('interactive panel waits for confirmation and dispatches without the exercise barrier',async t => {
  const cluster = await startLocalCluster();
  t.after(() => cluster.close());
  const origin = cluster.url;
  const request = (route,body,nonce = '') => fetch(origin+'/api/v1/'+route,{
    method:body ? 'POST' : 'GET',body:JSON.stringify(body),
    headers:{ origin,'Content-Type':'application/json','X-Trellis-Cluster':'1','X-Trellis-Cluster-CSRF':nonce }
  });
  const snapshot = async () => (await request('snapshot')).json();
  const start = await snapshot();
  assert.equal(start.workers.filter(w => w.online).length,3);
  assert.equal(start.tasks.filter(t => t.status === 'ready').length,2);
  const choice = { taskId:'T-001',workerId:'charlie' };
  const { csrfNonce } = await (await request('preview',choice)).json();
  assert.ok((await snapshot()).tasks.every(t => t.workerId === null));
  const send = () => request('assign',{ ...choice,confirm:true },csrfNonce);
  assert.equal((await send()).status,200);
  assert.equal((await send()).status,403);
  for (let i = 0; i < 100; i++) {
    const view = await snapshot();
    const task = view.tasks.find(t => t.taskId === choice.taskId);
    if (task.status === 'done') {
      assert.equal(task.workerId,choice.workerId);
      assert.ok(task.reportId && task.evidenceIds.length === 1);
      assert.equal(view.tasks.filter(t => t.status === 'ready').length,2);
      return;
    }
    await delay(100);
  }
  assert.fail('no verified receipt');
});
