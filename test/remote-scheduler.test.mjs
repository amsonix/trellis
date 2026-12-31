import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { cleanup, makeProject } from './helpers.mjs';
import { approveGate } from '../src/core/gates.mjs';
import { claimRemoteLease, createRemoteSchedulerState, registerRemoteWorker, renewRemoteLease, revokeRemoteWorker } from '../src/core/remote-scheduler.mjs';
import { acquireLease } from '../src/core/lease.mjs';
import { createRemoteScheduler } from '../src/remote/scheduler.mjs';

const actions = ['pull','claim','renew','submit'];
const taskDomains = ['src','test','package.json','README.md'];

async function setup(t) {
  const root = await makeProject('generic');
  t.after(() => cleanup(root));
  execFileSync('git',['init','-q'],{ cwd:root });
  execFileSync('git',['config','user.email','remote-scheduler@example.invalid'],{ cwd:root });
  execFileSync('git',['config','user.name','Remote Scheduler Test'],{ cwd:root });
  execFileSync('git',['add','.'],{ cwd:root });
  execFileSync('git',['commit','-qm','fixture baseline'],{ cwd:root });
  for (const [number,role] of ['human','architect','architect','human','coordinator'].entries()) await approveGate(root,'G' + number,{ by:role + ':fixture' });
  let time = 1000;
  const identities = { 'cert-a':'worker-a','cert-b':'worker-b','cert-other':'worker-other-project' };
  const anchor = { projectId:'project-alpha',counter:0,lastObservedAt:0,revision:0 };
  const fencingStore = {
    read:async project => project === anchor.projectId ? structuredClone(anchor) : null,
    compareAndSet:async (project,expected,next) => {
      if (project !== anchor.projectId || JSON.stringify(anchor) !== JSON.stringify(expected)) return false;
      Object.assign(anchor,structuredClone(next));
      return true;
    }
  };
  const options = { root, verifyExit:async lease => lease.state === 'frozen', projectId:'project-alpha', now:() => time, authenticateWorker:credential => identities[credential] ?? null, authorizeOperator:credential => credential === 'admin-cert' ? 'operator:test-admin' : null, fencingStore };
  let scheduler = createRemoteScheduler(options);
  await scheduler.registerWorker({ credential:'admin-cert', workerId:'worker-a', projects:['project-alpha'], actions });
  await scheduler.registerWorker({ credential:'admin-cert', workerId:'worker-b', projects:['project-alpha'], actions });
  await scheduler.registerWorker({ credential:'admin-cert', workerId:'worker-other-project', projects:['project-beta'], actions });
  return { root, scheduler, fencingStore, setTime:value => { time = value; }, restart:() => { scheduler = createRemoteScheduler(options); return scheduler; } };
}

test('remote scheduler persists identity, lease and audit, and atomically admits one overlapping owner', async t => {
  const { scheduler, restart } = await setup(t);
  const results = await Promise.allSettled([
    scheduler.claim({ credential:'cert-a', taskId:'T-001', attemptId:'attempt-a', requestId:'req-a', domains:taskDomains, ttlMs:500 }),
    scheduler.claim({ credential:'cert-b', taskId:'T-001', attemptId:'attempt-b', requestId:'req-b', domains:taskDomains, ttlMs:500 })
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length,1);
  assert.equal(results.filter(result => result.status === 'rejected' && result.reason.code === 'REMOTE_LEASE_CONFLICT').length,1);
  const state = await restart().snapshot();
  assert.equal(Object.values(state.leases).filter(lease => lease.state === 'active').length,1);
  assert.ok(state.audit.some(entry => entry.outcome === 'refused' && entry.code === 'REMOTE_LEASE_CONFLICT'));
});

test('renewal is idempotent and rejects expiry, revoke, duplicate attempts and stale fencing tokens', async t => {
  const { scheduler, setTime, restart } = await setup(t);
  await assert.rejects(scheduler.claim({ credential:'cert-other', taskId:'T-001', attemptId:'attempt-cross-project', requestId:'cross-project', domains:taskDomains, ttlMs:100 }),{ code:'REMOTE_FORBIDDEN' });
  const first = await scheduler.claim({ credential:'cert-a', taskId:'T-001', attemptId:'attempt-first', requestId:'claim-1', domains:taskDomains, ttlMs:100 });
  const retried = await scheduler.claim({ credential:'cert-a', taskId:'T-001', attemptId:'attempt-first', requestId:'claim-1', domains:taskDomains, ttlMs:100 });
  assert.deepEqual(retried,first);
  await assert.rejects(scheduler.claim({ credential:'cert-a', taskId:'T-001', attemptId:'attempt-other', requestId:'claim-1', domains:taskDomains, ttlMs:100 }),{ code:'REMOTE_IDEMPOTENCY_CONFLICT' });
  await assert.rejects(scheduler.claim({ credential:'cert-a', taskId:'T-001', attemptId:'attempt-first', requestId:'claim-2', domains:taskDomains, ttlMs:100 }),{ code:'REMOTE_ATTEMPT_EXISTS' });
  const renewed = await scheduler.renew({ credential:'cert-a', leaseId:first.leaseId, attemptId:first.attemptId, fencingToken:first.fencingToken, requestId:'renew-1', ttlMs:100 });
  assert.equal(renewed.expiresAt,1100);
  assert.deepEqual(await scheduler.renew({ credential:'cert-a', leaseId:first.leaseId, attemptId:first.attemptId, fencingToken:first.fencingToken, requestId:'renew-1', ttlMs:100 }),renewed);
  await assert.rejects(scheduler.authorizeCommit({ credential:'cert-a', leaseId:first.leaseId, attemptId:first.attemptId, fencingToken:first.fencingToken, requestId:'submit-1' }),{ code:'REMOTE_RESULT_REQUIRED' });
  await assert.rejects(scheduler.authorizeCommit({ credential:'cert-a', leaseId:first.leaseId, attemptId:first.attemptId, fencingToken:first.fencingToken, requestId:'submit-duplicate' }),{ code:'REMOTE_RESULT_REQUIRED' });
  setTime(1100);
  await assert.rejects(scheduler.authorizeCommit({ credential:'cert-a', leaseId:first.leaseId, attemptId:first.attemptId, fencingToken:first.fencingToken, requestId:'submit-expired' }),{ code:'REMOTE_LEASE_STALE' });
  await assert.rejects(scheduler.claim({ credential:'cert-b', taskId:'T-001', attemptId:'attempt-second', requestId:'claim-3', domains:taskDomains, ttlMs:100 }),{ code:'REMOTE_LEASE_CONFLICT' });
  await scheduler.confirmStopped({ credential:'admin-cert',workerId:first.workerId,leaseId:first.leaseId,attemptId:first.attemptId,fencingToken:first.fencingToken });
  const second = await scheduler.claim({ credential:'cert-b', taskId:'T-001', attemptId:'attempt-second', requestId:'claim-3', domains:taskDomains, ttlMs:100 });
  assert.ok(second.fencingToken > first.fencingToken);
  setTime(1001);
  await assert.rejects(scheduler.authorizeCommit({ credential:'cert-a', leaseId:first.leaseId, attemptId:first.attemptId, fencingToken:first.fencingToken, requestId:'submit-clock-back' }),{ code:'REMOTE_CLOCK_ROLLBACK' });
  setTime(1100);
  await scheduler.revoke({ credential:'admin-cert', workerId:'worker-b' });
  await assert.rejects(scheduler.registerWorker({ credential:'admin-cert', workerId:'worker-b', projects:['project-alpha'], actions }),{ code:'REMOTE_WORKER_EXISTS' });
  await assert.rejects(scheduler.authorizeCommit({ credential:'cert-b', leaseId:second.leaseId, attemptId:second.attemptId, fencingToken:second.fencingToken, requestId:'submit-revoked' }),{ code:'REMOTE_FORBIDDEN' });
  const state = await restart().snapshot();
  assert.ok(state.audit.some(entry => entry.code === 'REMOTE_IDEMPOTENCY_CONFLICT'));
  assert.ok(state.audit.some(entry => entry.code === 'REMOTE_ATTEMPT_EXISTS'));
  assert.ok(state.audit.filter(entry => entry.outcome === 'refused').length >= 4);
  assert.ok(state.audit.every(entry => !Object.hasOwn(entry,'token') && !Object.hasOwn(entry,'secret') && !Object.hasOwn(entry,'body')));
  assert.equal(state.audit.find(entry => entry.action === 'lease.claim' && entry.outcome === 'accepted' && entry.attemptId === second.attemptId).leaseId,second.leaseId);
  assert.equal(state.audit.find(entry => entry.action === 'lease.claim' && entry.outcome === 'accepted' && entry.attemptId === second.attemptId).fencingToken,second.fencingToken);
});

test('remote claims require an authenticated current next task and its canonical scope', async t => {
  const { root, scheduler, setTime } = await setup(t);
  await assert.rejects(scheduler.claim({ credential:'cert-a', taskId:'T-999', attemptId:'missing-task', requestId:'missing-task', domains:taskDomains, ttlMs:100 }),{ code:'REMOTE_TASK_NOT_CANDIDATE' });
  await assert.rejects(scheduler.claim({ credential:'cert-a', taskId:'T-001', attemptId:'bad-scope', requestId:'bad-scope', domains:['.'], ttlMs:100 }),{ code:'REMOTE_SCOPE_MISMATCH' });
  await assert.rejects(scheduler.claim({ credential:'forged-cert', workerId:'worker-a', taskId:'T-001', attemptId:'forged', requestId:'forged', domains:taskDomains, ttlMs:100 }),{ code:'REMOTE_FORBIDDEN' });
  await assert.rejects(scheduler.claim({ credential:'cert-a', workerId:'worker-b', taskId:'T-001', attemptId:'identity-mismatch', requestId:'identity-mismatch', domains:taskDomains, ttlMs:100 }),{ code:'REMOTE_FORBIDDEN' });
  await acquireLease(root,{ taskId:'T-001',actor:'executor:local',domains:taskDomains });
  await assert.rejects(scheduler.claim({ credential:'cert-a', taskId:'T-001', attemptId:'local-conflict', requestId:'local-conflict', domains:taskDomains, ttlMs:100 }),{ code:'REMOTE_LEASE_CONFLICT' });
  assert.ok((await scheduler.snapshot()).audit.some(entry => entry.code === 'REMOTE_TASK_NOT_CANDIDATE'));
});

test('center provides a bound minimal package and rejects malformed or wrong-attempt submissions', async t => {
  const { scheduler } = await setup(t);
  const lease = await scheduler.claim({ credential:'cert-a',taskId:'T-001',attemptId:'package-attempt',requestId:'package-claim',domains:taskDomains,ttlMs:100 });
  const taskPackage = await scheduler.taskPackage({ credential:'cert-a',leaseId:lease.leaseId,attemptId:lease.attemptId,fencingToken:lease.fencingToken });
  assert.equal(taskPackage.taskId,'T-001'); assert.equal(taskPackage.baseRef,lease.baseRef);
  assert.equal(Object.hasOwn(taskPackage,'records'),false); assert.equal(Object.hasOwn(taskPackage,'projectRoot'),false);
  const submission = { projectId:'project-alpha',taskId:'T-001',workerId:'worker-a',attemptId:'forged-attempt',leaseId:lease.leaseId,fencingToken:lease.fencingToken,baseRef:lease.baseRef,commitRef:'f'.repeat(40),report:'finished',artifacts:[{ path:'src/a.mjs',size:1,sha256:'a'.repeat(64) }],evidence:[] };
  await assert.rejects(scheduler.submit({ credential:'cert-a',leaseId:lease.leaseId,attemptId:lease.attemptId,fencingToken:lease.fencingToken,requestId:'forged-attempt',submission }),{ code:'REMOTE_RESULT_BINDING_MISMATCH' });
  await assert.rejects(scheduler.submit({ credential:'cert-a',leaseId:lease.leaseId,attemptId:lease.attemptId,fencingToken:lease.fencingToken,requestId:'missing-report',submission:{ ...submission,attemptId:lease.attemptId,report:'' } }),{ code:'REMOTE_REPORT_REQUIRED' });
});

test('a live remote lease blocks a later local lease under the shared project lock', async t => {
  const { root, scheduler, setTime } = await setup(t);
  setTime(Date.now());
  const remote = await scheduler.claim({ credential:'cert-a', taskId:'T-001', attemptId:'remote-first', requestId:'remote-first', domains:taskDomains, ttlMs:60_000 });
  await assert.rejects(acquireLease(root,{ taskId:'T-001',actor:'executor:local',domains:taskDomains,now:Date.now() }),{ code:'LEASE_CONFLICT' });
  assert.equal((await scheduler.snapshot()).leases[remote.leaseId].state,'active');
});

test('an expired remote lease blocks a local lease until confirmed stopped', async t => {
  const { root, scheduler, setTime } = await setup(t);
  setTime(Date.now());
  const remote = await scheduler.claim({ credential:'cert-a', taskId:'T-001', attemptId:'remote-expired', requestId:'remote-expired', domains:taskDomains, ttlMs:10 });
  await assert.rejects(acquireLease(root,{ taskId:'T-001',actor:'executor:local',domains:taskDomains }),{ code:'LEASE_CONFLICT' });
  setTime(remote.expiresAt);
  await assert.rejects(acquireLease(root,{ taskId:'T-001',actor:'executor:local',domains:taskDomains,now:remote.expiresAt }),{ code:'LEASE_CONFLICT' });
  await scheduler.confirmStopped({ credential:'admin-cert',workerId:remote.workerId,leaseId:remote.leaseId,attemptId:remote.attemptId,fencingToken:remote.fencingToken });
  const local = await acquireLease(root,{ taskId:'T-001',actor:'executor:local',domains:taskDomains,now:remote.expiresAt });
  assert.equal(local.taskId,'T-001');
});

test('an external fencing anchor rejects a full local scheduler backup restore', async t => {
  const { root, scheduler, restart } = await setup(t);
  const old = await scheduler.snapshot();
  const lease = await scheduler.claim({ credential:'cert-a', taskId:'T-001', attemptId:'attempt-high-water', requestId:'high-water', domains:taskDomains, ttlMs:100 });
  const audit = (await scheduler.snapshot()).audit.find(entry => entry.attemptId === lease.attemptId);
  assert.equal(audit.leaseId,lease.leaseId);
  assert.equal(audit.fencingToken,lease.fencingToken);
  await assert.rejects(scheduler.authorizeCommit({ credential:'cert-a',leaseId:lease.leaseId,attemptId:lease.attemptId,fencingToken:lease.fencingToken,requestId:'submit-before-backup-restore' }),{ code:'REMOTE_RESULT_REQUIRED' });
  await writeFile(path.join(root,'.trellis','remote','scheduler.json'),JSON.stringify(old));
  const restored = restart();
  await assert.rejects(restored.snapshot(),{ code:'REMOTE_COUNTER_ROLLBACK' });
  await assert.rejects(restored.claim({ credential:'cert-a',taskId:'T-001',attemptId:lease.attemptId,requestId:'high-water',domains:taskDomains,ttlMs:100 }),{ code:'REMOTE_COUNTER_ROLLBACK' });
  await assert.rejects(restored.authorizeCommit({ credential:'cert-a',leaseId:lease.leaseId,attemptId:lease.attemptId,fencingToken:lease.fencingToken,requestId:'submit-before-backup-restore' }),{ code:'REMOTE_COUNTER_ROLLBACK' });
});

test('an external anchor revision rejects same-clock revocation rollback', async t => {
  const { root, scheduler, restart } = await setup(t);
  const lease = await scheduler.claim({ credential:'cert-a',taskId:'T-001',attemptId:'same-clock-revoke',requestId:'same-clock-revoke',domains:taskDomains,ttlMs:100 });
  const beforeRevoke = await scheduler.snapshot();
  await scheduler.revoke({ credential:'admin-cert',workerId:'worker-a' });
  const afterRevoke = await scheduler.snapshot();
  assert.equal(beforeRevoke.fencingCounter,afterRevoke.fencingCounter);
  assert.equal(beforeRevoke.lastObservedAt,afterRevoke.lastObservedAt);
  assert.ok(afterRevoke.anchorRevision > beforeRevoke.anchorRevision);
  await writeFile(path.join(root,'.trellis','remote','scheduler.json'),JSON.stringify(beforeRevoke));
  await assert.rejects(restart().authorizeCommit({ credential:'cert-a',leaseId:lease.leaseId,attemptId:lease.attemptId,fencingToken:lease.fencingToken,requestId:'submit-after-revoke' }),{ code:'REMOTE_COUNTER_ROLLBACK' });
});

test('remote scheduler refuses to operate without a trusted external fencing store', async t => {
  const root = await makeProject('generic');
  t.after(() => cleanup(root));
  assert.throws(() => createRemoteScheduler({ root,projectId:'project-alpha' }),{ code:'REMOTE_FENCING_STORE_UNAVAILABLE' });
});

test('scheduler refuses the state write when the external fencing compare-and-set loses a race', async t => {
  const { scheduler, fencingStore, restart } = await setup(t);
  fencingStore.compareAndSet = async () => false;
  await assert.rejects(scheduler.claim({ credential:'cert-a',taskId:'T-001',attemptId:'cas-race',requestId:'cas-race',domains:taskDomains,ttlMs:100 }),{ code:'REMOTE_COUNTER_CONFLICT' });
  const state = await restart().snapshot();
  assert.equal(Object.values(state.leases).some(lease => lease.attemptId === 'cas-race'),false);
});

test('remote scheduler state matches its published schema envelope', async t => {
  const { scheduler } = await setup(t);
  await scheduler.claim({ credential:'cert-a', taskId:'T-001', attemptId:'attempt-a', requestId:'request-a', domains:taskDomains, ttlMs:250 });
  const schema = JSON.parse(await readFile(new URL('../schema/remote-scheduler.schema.json',import.meta.url),'utf8'));
  const state = await scheduler.snapshot();
  assert.deepEqual(Object.keys(state).sort(),schema.required.slice().sort());
  assert.equal(state.projectId,'project-alpha');
  assert.equal(Object.values(state.leases)[0].fencingToken,1);
});

test('remote scheduler rejects invalid identity, scope, lease limits, owner and registration inputs', () => {
  const state = createRemoteSchedulerState('project-alpha');
  assert.throws(() => createRemoteSchedulerState(''),{ name:'UsageError' });
  assert.throws(() => registerRemoteWorker(state,{ workerId:'worker-a', projects:[], actions }),{ name:'UsageError' });
  assert.throws(() => registerRemoteWorker(state,{ workerId:'worker-a', projects:['project-alpha'], actions:['admin'] }),{ name:'UsageError' });
  registerRemoteWorker(state,{ workerId:'worker-a', projects:['project-alpha'], actions });
  registerRemoteWorker(state,{ workerId:'worker-b', projects:['project-alpha'], actions });
  const base = { workerId:'worker-a', taskId:'T-001', attemptId:'attempt-a', requestId:'request-a', domains:['src'], ttlMs:100 };
  assert.throws(() => claimRemoteLease(state,{ ...base,taskId:'../escape' },1000),{ name:'UsageError' });
  assert.throws(() => claimRemoteLease(state,{ ...base,domains:['.'] },1000),{ name:'UsageError' });
  assert.throws(() => claimRemoteLease(state,{ ...base,ttlMs:300001 },1000),{ name:'UsageError' });
  const lease = claimRemoteLease(state,base,1000);
  assert.throws(() => renewRemoteLease(state,{ workerId:'worker-b', leaseId:lease.leaseId, attemptId:lease.attemptId, fencingToken:lease.fencingToken, requestId:'wrong-owner', ttlMs:100 },1050),{ code:'REMOTE_LEASE_STALE' });
  assert.throws(() => revokeRemoteWorker(state,{ workerId:'worker-missing' },1050),{ code:'REMOTE_WORKER_UNKNOWN' });
});
