import assert from 'node:assert/strict';
import { test as nodeTest } from 'node:test';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { mkdtemp,readdir,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWorkerTaskPackage,verifyWorkerSubmission } from '../src/core/remote-worker.mjs';
import { createSampleBoard } from '../src/remote/cluster/fixture.mjs';
import { git,checks,jobs } from '../src/remote/cluster/sample.mjs';
import { startLocalNode } from '../src/remote/local/node.mjs';

const supported = typeof process.getuid === 'function';
const test = supported ? nodeTest : nodeTest.skip;
if (!supported) nodeTest('no launch without private directory ownership checks',async () => {
  await assert.rejects(startLocalNode({ directory:tmpdir() }),/REFUSED/);
});

async function setup(t,maxConcurrency) {
  const base = await mkdtemp(join(tmpdir(),'local-node-'));
  t.after(() => rm(base,{ recursive:true,force:true,maxRetries:3 }));
  const root = await createSampleBoard(base);
  const baseRef = git(root,['rev-parse','HEAD']);
  const directory = await mkdtemp(join(base,'worker-'));
  const node = await startLocalNode({ directory,maxConcurrency });
  t.after(node.close);
  function pack(index,patch = {},ref = baseRef) {
    const taskId = 'T-00'+index;
    const task = { id:taskId,title:taskId,scope:[jobs.get(taskId)],acceptance:'A1: Check bytes',verification:'compare' };
    const lease = { projectId:'fixture',workerId:'local',taskId,attemptId:'attempt-'+index,leaseId:'lease-'+index,
      fencingToken:index,expiresAt:Date.now()+60000,...patch };
    return createWorkerTaskPackage({ projectId:lease.projectId,lease,task,baseRef:ref });
  }
  return { node,pack,root,directory };
}

test('standby multiplexes three independent hosts and cleans up before returning each bound result', async t => {
  const { node,pack,root,directory } = await setup(t);
  assert.ok(node.online());
  assert.equal(node.load(),0);
  const packs = [1,2,3].map(i => pack(i));
  const runs = packs.map(input => node.execute(input));
  assert.equal(node.load(),3);
  await assert.rejects(node.execute(pack(1,{ attemptId:'four',leaseId:'four' })),/REFUSED/);
  const results = await Promise.all(runs);
  assert.equal(node.load(),0);
  assert.deepEqual(await readdir(directory),[]);
  const verify = checks(root);
  for (const [i,result] of results.entries()) {
    const { projectId,taskId,attemptId,lease,task,baseRef } = packs[i];
    const expected = { projectId,taskId,attemptId,...lease,baseRef };
    assert.ok((await verifyWorkerSubmission(result,{ ...verify,expected,task })).verified);
    assert.ok(verify.verifyEvidence(result));
    await assert.rejects(node.execute(packs[i]),/REFUSED/);
  }
  assert.equal(new Set(results.map(row => row.commitRef)).size,3);
});

test('reject invalid capacity, nonempty directory and unsupported or expired packages before launching a host',async t => {
  const { node,pack,directory } = await setup(t);
  for (const maxConcurrency of [0,4,1.1,'3',null]) {
    await assert.rejects(startLocalNode({ directory,maxConcurrency }),/REFUSED/);
  }
  const bad = pack(1);
  bad.task.title = 'altered';
  await assert.rejects(node.execute(bad),{ code:'REMOTE_PACKAGE_INVALID' });
  await assert.rejects(node.execute(pack(1,{ workerId:'other' })),/REFUSED/);
  await assert.rejects(node.execute(pack(1,{ expiresAt:1 })),/REFUSED/);
  assert.equal(node.load(),0);
  assert.deepEqual(await readdir(directory),[]);
  await writeFile(join(directory,'leftover'),'uncertain');
  await assert.rejects(startLocalNode({ directory }),/REFUSED/);
});

test('a reduced capacity, duplicate task, lease, attempt or foreign project cannot enter the queue',async t => {
  const { node,pack } = await setup(t,2);
  const first = node.execute(pack(1));
  await assert.rejects(node.execute(pack(1,{ leaseId:'other',attemptId:'other' })),/REFUSED/);
  await assert.rejects(node.execute(pack(2,{ leaseId:'lease-1' })),/REFUSED/);
  await assert.rejects(node.execute(pack(2,{ attemptId:'attempt-1' })),/REFUSED/);
  await assert.rejects(node.execute(pack(2,{ projectId:'foreign' })),/REFUSED/);
  const second = node.execute(pack(2));
  await assert.rejects(node.execute(pack(3)),/REFUSED/);
  const closed = node.close();
  assert.equal(node.online(),false);
  await assert.rejects(node.execute(pack(3)),/REFUSED/);
  await Promise.all([first,second,closed]);
  assert.equal(node.load(),0);
  await node.close();
  await assert.rejects(node.execute(pack(3)),/REFUSED/);
});

test('failed synthetic host keeps the slot reserved, stops admission, and never retries', async t => {
  const { node,pack } = await setup(t);
  await assert.rejects(node.execute(pack(1,{},'a'.repeat(40))),/LOCAL_EXIT_UNCONFIRMED/);
  assert.equal(node.load(),1);
  assert.equal(node.online(),false);
  await assert.rejects(node.execute(pack(2)),/REFUSED/);
  await node.close();
  assert.equal(node.load(),1);
});

async function observedStandby(t) {
  const original = childProcess.fork;
  let standby;
  const hook = t.mock.method(childProcess,'fork',(...args) => {
    standby = original(...args);
    return standby;
  });
  syncBuiltinESMExports();
  let fixture;
  try { fixture = await setup(t); }
  finally { hook.mock.restore(); syncBuiltinESMExports(); }
  assert.ok(standby.connected && standby.pid !== process.pid);
  return { ...fixture,standby };
}

test('a disconnected standby cannot admit new work even before its exit', async t => {
  const { node,pack,standby } = await observedStandby(t);
  standby.disconnect();
  assert.equal(node.online(),false);
  await assert.rejects(node.execute(pack(1)),/REFUSED/);
  assert.equal(node.load(),0);
  await node.close();
});

test('loss of the actual standby while a request is in flight cannot release its slot',async t => {
  const { node,pack,standby } = await observedStandby(t);
  const pending = node.execute(pack(1));
  standby.kill('SIGKILL');
  await assert.rejects(pending,/LOCAL_EXIT_UNCONFIRMED/);
  assert.equal(node.online(),false);
  assert.equal(node.load(),1);
  await assert.rejects(node.execute(pack(2)),/REFUSED/);
  await node.close();
});
