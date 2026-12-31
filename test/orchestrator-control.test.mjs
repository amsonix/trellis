import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, realpath, symlink, writeFile } from 'node:fs/promises';
import { delimiter, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { acquireLease } from '../src/core/lease.mjs';
import { approveGate } from '../src/core/mutations.mjs';
import { sha256 } from '../src/core/util.mjs';
import { createOrchestratorControl } from '../src/orchestrator/control.mjs';
import { executionRoutes } from '../src/orchestrator/plan.mjs';
import { planGoal } from '../src/orchestrator/planner.mjs';
import { plannerSnapshot } from '../src/orchestrator/snapshot.mjs';
import { createRuntimeControl } from '../src/runtime/control.mjs';
import { startProjectWorker } from '../src/runtime/project-worker.mjs';
import { cleanup, makeProject, replace } from './helpers.mjs';

const hostTest = process.platform === 'win32' ? test.skip : test;
const limits = { maxConcurrency: 2, maxRounds: 4, timeoutMs: 60000 };
const approval = review => ({ nonce: review.nonce, previewDigest: review.plan.previewDigest, confirm: true });
const readRoute = host => executionRoutes[host];

async function fixture(t) {
  const root = await realpath(await makeProject('generic'));
  let worker;
  t.after(async () => {
    try { await worker?.close(); } finally { await cleanup(root); }
  });
  await replace(root, '.trellis/docs/TASKS.md', /^\| T-001 .*$/m,
    ['更新帮助', '补充测试', '后续任务'].map((title, i) => [
      '', 'T-00' + (i + 1), 'M0', title, 'executor', 'T-00' + (i + 1) + '.txt', i === 2 ? 'T-001' : '-',
      '自动确认 PRIVATE', 'PRIVATE_COMMAND', 'todo', 'high', '2026-01-01', '-',
      'ROADMAP#M0/exit-1,PROJECT#AC-1,PROJECT#AC-2', ''
    ].join(' | ').trim()).join('\n'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid',
    '-c', 'commit.gpgSign=false', ...args], { cwd: root });
  git('init', '-q');
  git('commit', '--allow-empty', '-qm', 'base');
  for (const [id, role] of ['human', 'architect', 'architect', 'human', 'coordinator'].entries()) {
    await approveGate(root, 'G' + id, { by: role + ':fixture' });
  }
  const settings = { limits: { ...limits }, routes: [executionRoutes.dsh] };
  const proposal = await planGoal('只更新帮助', await plannerSnapshot(root, limits));
  assert.deepEqual(proposal.taskIds, ['T-001']);
  const control = options => createOrchestratorControl({ root, worker, settings, readRoute, ...options });
  const marker = join(root, 'starts');
  async function launch(mode) {
    const bin = join(root, 'bin');
    await mkdir(bin);
    const path = process.env.PATH;
    await symlink(path.split(delimiter).map(dir => join(dir, 'git')).find(existsSync), join(bin, 'git'));
    const args = [resolve('bin/trellis.mjs'), marker, mode].map(v => JSON.stringify(v)).join(',');
    await writeFile(join(bin, 'dsh'), '#!' + process.execPath + '\n(' + stub.toString() + ')(' + args + ');\n', { mode: 0o700 });
    try {
      process.env.PATH = bin;
      worker = await startProjectWorker({ root, maxConcurrency: limits.maxConcurrency });
    } finally { process.env.PATH = path; }
    return worker;
  }
  return { root, settings, proposal, control, marker, launch };
}

// Only this stub and Git are in the independent Worker's search path.
function stub(cli, marker, mode) {
  const fs = require('node:fs');
  fs.appendFileSync(marker, process.pid + '\n');
  const { actor, taskId, board, workspace } = JSON.parse(fs.readFileSync(0, 'utf8'));
  const send = event => console.log(JSON.stringify({ sessionId: 'session-12345678-1234-1234-1234-123456789abc', ...event }));
  send({ type: 'session' });
  if (mode === 'hang') return setInterval(() => {}, 1000);
  if (mode === 'fail') process.exit(1);
  const call = args => require('node:child_process').execFileSync(process.execPath, [cli, 'task', ...args, '--by', actor, '--dir', board]);
  if (mode === 'success') {
    call(['start', taskId]);
    fs.writeFileSync(taskId + '.txt', 'done');
    call(['finish', taskId, '--clear', '--run', 'cd ' + workspace + ' && test -s ' + taskId + '.txt', '--report', workspace]);
  }
  const output = mode === 'question' ? { kind: 'question', needsUser: true } : { kind: 'result' };
  send({ type: 'final', reason: { kind: 'completed' }, text: JSON.stringify(output) });
}

async function until(read) {
  const end = Date.now() + 65000;
  do {
    const value = await read();
    if (value) return value;
    await delay(50);
  } while (Date.now() < end);
  assert.fail('Worker did not settle');
}

function fakeWorker(root, request = () => assert.fail('unexpected dispatch')) {
  return { projectId: sha256(root), maxConcurrency: 2, request, status: async () => ({ phase: 'idle' }) };
}

test('only the exact current review and explicit confirmation are usable, once, within 60 seconds', async t => {
  const { root, control, proposal } = await fixture(t);
  let now = Date.now();
  const calls = [];
  const center = control({ worker: fakeWorker(root, action => calls.push(action)), now: () => now });
  assert.equal((await center.start()).reason, 'CONFIRMATION_REQUIRED');
  for (const change of [{ confirm: 'yes' }, { confirm: false }, { assign: 'T-002' }, { previewDigest: 'other' }, { nonce: 'other' }]) {
    const review = await center.preview(proposal);
    assert.equal((await center.start({ ...approval(review), ...change })).reason, 'CONFIRMATION_REQUIRED');
    assert.equal((await center.start(approval(review))).reason, 'CONFIRMATION_REQUIRED');
  }
  const old = await center.preview(proposal);
  const latest = await center.preview(proposal);
  assert.notEqual(latest.nonce, old.nonce);
  assert.equal((await center.start(approval(old))).reason, 'CONFIRMATION_REQUIRED');
  const review = await center.preview(proposal);
  now += 60000;
  assert.equal((await center.start(approval(review))).reason, 'CONFIRMATION_EXPIRED');
  assert.deepEqual(calls, []);
  assert.equal(existsSync(join(root, '.trellis/tmp/runtime/authorizations')), false);
});

test('cross-project Worker, capacity, provider, configuration and lease drift refuse before launch', async t => {
  const { root, control, settings, proposal } = await fixture(t);
  const calls = [];
  const worker = fakeWorker(root, action => calls.push(action));
  for (const mismatch of [{ projectId: sha256('other') }, { maxConcurrency: 1 }]) {
    const center = control({ worker: { ...worker, ...mismatch } });
    assert.equal((await center.preview(proposal)).reason, 'WORKER_MISMATCH');
  }
  settings.routes = [executionRoutes.codex];
  for (const route of [undefined, { ...executionRoutes.codex, provider: 'other' }, { ...executionRoutes.codex, effort: 'low' }]) {
    const center = control({ worker, readRoute: route && (() => route) });
    assert.equal((await center.start(approval(await center.preview(proposal)))).reason, 'ROUTE_UNCONFIRMED');
  }
  const center = control({ worker });
  const changed = await center.preview(proposal);
  settings.routes = [executionRoutes.dsh];
  assert.equal((await center.start(approval(changed))).reason, 'PREVIEW_CHANGED');
  const leased = await center.preview(proposal);
  await acquireLease(root, { taskId: 'T-099', actor: 'executor:other', domains: ['T-001.txt'] });
  assert.equal((await center.start(approval(leased))).kind, 'blocked');
  assert.deepEqual(calls, []);
});

test('Worker preview and route changes during admission are checked before releasing the ticket', async t => {
  const { root, proposal, control } = await fixture(t);
  for (const scenario of ['task', 'route', 'expiry']) {
    const calls = [];
    let plan, now = Date.now();
    const worker = fakeWorker(root, action => {
      calls.push(action);
      if (scenario === 'expiry') now += 60000;
      const { id, ...project } = plan.project;
      const assignments = plan.assignments.map(({ provider, model, effort, ...item }) => ({ ...item, version: 'fixture' }));
      if (scenario === 'task') assignments[0].taskHash = '0'.repeat(64);
      return { phase: 'preview', interactive: false, needsUser: false, ...limits, project, candidates: plan.candidates,
        assignments, confirmation: 'f'.repeat(64), confirmationExpiresAt: now + 300000 };
    });
    const center = control({ worker, now: () => now,
      readRoute: host => scenario === 'route' && calls.length ? null : readRoute(host) });
    const review = await center.preview(proposal);
    plan = review.plan;
    assert.equal((await center.start(approval(review))).reason,
      { task: 'PREVIEW_CHANGED', route: 'ROUTE_UNCONFIRMED', expiry: 'CONFIRMATION_EXPIRED' }[scenario]);
    assert.deepEqual(calls, ['preview']);
  }
});

hostTest('one operator review starts the existing Worker once, with evidence and no automatic refill', async t => {
  const { root, launch, control, proposal, marker } = await fixture(t);
  const worker = await launch('success');
  const center = control();
  const review = await center.preview(proposal);
  assert.equal(review.kind, 'preview');
  assert.equal(existsSync(marker), false);
  assert.equal(existsSync(join(root, '.trellis/tmp/runtime/authorizations')), false);
  const auth = approval(review);
  const [start, replay] = await Promise.all([center.start(auth), center.start(auth)]);
  assert.equal(replay.reason, 'CONFIRMATION_REQUIRED');
  assert.deepEqual(start.tasks, ['T-001'], JSON.stringify(start));
  const result = await until(async () => (await center.status()).result);
  assert.equal(result.runId, start.runId);
  assert.equal(result.phase, 'completed', JSON.stringify(result));
  assert.equal(result.attempts.length, 1);
  const [item] = result.attempts;
  assert.ok(item.reportId && item.evidenceIds.length === 1);
  assert.equal(item.verified, false);
  assert.deepEqual((await worker.status()).candidates, ['T-002', 'T-003']);
  assert.equal((await center.start(auth)).kind, 'blocked');
  assert.match(await readFile(marker, 'utf8'), /^\d+\n$/);
  const log = await readFile(join(root, '.trellis/audit.jsonl'), 'utf8');
  const starts = log.trim().split('\n').map(JSON.parse).filter(e => e.action === 'runtime.control.start');
  assert.equal(starts.length, 1);
  assert.equal(starts[0].actor, 'operator:local');
  assert.equal(starts[0].detail.previewDigest, review.plan.previewDigest);
  assert.equal(starts[0].detail.runId, start.runId);
  assert.ok(!log.includes(root) && !log.includes(review.nonce) && !log.includes('PRIVATE'));
});

for (const [holder, reason] of [['T-099', 'PREVIEW_CHANGED'], ['T-001', 'LEASE_CONFLICT']]) {
  hostTest('late lease by ' + holder + ' prevents a checkout and host start', async t => {
    const { root, launch, control, proposal, marker } = await fixture(t);
    const worker = await launch('success');
    const center = control({ worker: { ...worker, async request(action, payload) {
      const value = await worker.request(action, payload);
      if (action === 'preview') await acquireLease(root, { taskId: holder, actor: 'executor:other', domains: ['T-001.txt'] });
      return value;
    } } });
    const auth = approval(await center.preview(proposal));
    const reply = await center.start(auth);
    assert.equal(existsSync(marker), false);
    assert.equal(existsSync(join(root, '.trellis/worktrees')), false);
    assert.equal((await center.start(auth)).reason, 'CONFIRMATION_REQUIRED');
    // A different holder removes the candidate in next. Same-task leases
    // pass next and reach Runtime's explicit project lease check instead.
    assert.equal(reply.reason, reason);
  });
}

hostTest('pause keeps the host alive, cancellation is pending until the process group exits', async t => {
  const { launch, control, proposal, marker } = await fixture(t);
  await launch('hang');
  const center = control();
  const { runId } = await center.start(approval(await center.preview(proposal)));
  await until(() => existsSync(marker));
  const pid = Number(await readFile(marker, 'utf8'));
  assert.ok(Number.isSafeInteger(pid) && pid > 1);
  assert.equal((await center.cancel('run-0000000000000000')).kind, 'blocked');
  assert.equal((await center.pause(runId)).phase, 'pausing');
  assert.equal((await center.preview(proposal)).reason, 'BUSY');
  assert.equal((await center.status()).phase, 'pausing');
  process.kill(pid, 0);
  assert.equal((await center.cancel(runId)).phase, 'canceling');
  const result = await until(async () => (await center.status()).result);
  assert.equal(result.attempts[0].code, 'CANCELED');
  assert.throws(() => process.kill(-pid, 0), { code: 'ESRCH' });
  assert.match(await readFile(marker, 'utf8'), /^\d+\n$/);
});

for (const [mode, code] of [['fail', 'HOST_EXIT'], ['question', 'NEEDS_USER']]) {
  hostTest(mode + ' stops without retrying or dispatching another candidate', async t => {
    const { launch, control, proposal, marker } = await fixture(t);
    await launch(mode);
    const center = control();
    const auth = approval(await center.preview(proposal));
    assert.ok((await center.start(auth)).runId);
    const result = await until(async () => (await center.status()).result);
    assert.equal(result.attempts.length, 1);
    assert.equal(result.attempts[0].code, code);
    assert.equal(result.needsUser, mode === 'question');
    assert.equal((await center.start(auth)).kind, 'blocked');
    assert.match(await readFile(marker, 'utf8'), /^\d+\n$/);
  });
}

test('unconfirmed exit or lost cancellation freezes dispatch even if a later read would report idle', async t => {
  const { root, control, proposal } = await fixture(t);
  for (const lost of [true, false]) {
    const calls = [];
    const worker = fakeWorker(root, action => {
      calls.push(action);
      if (lost) throw Object.assign(Error('PRIVATE'), { code: 'WORKER_LOST' });
      return { phase: 'canceling' };
    });
    const center = control({ worker });
    const auth = approval(await center.preview(proposal));
    const ack = await center.cancel('run-0123456789abcdef');
    assert.equal(ack.phase, lost ? 'unknown' : 'canceling');
    if (!lost) worker.status = async () => ({ phase: 'unknown', result: { attempts: [{ code: 'STOP_UNCONFIRMED' }] } });
    assert.equal((await center.status()).phase, 'unknown');
    worker.status = async () => ({ phase: 'idle' });
    assert.equal((await center.start(auth)).reason, 'STOP_UNCONFIRMED');
    assert.equal((await center.preview(proposal)).reason, 'STOP_UNCONFIRMED');
    assert.deepEqual(calls, ['cancel']);
  }
});

hostTest('Worker checks the shorter review deadline even with a valid Runtime ticket', async t => {
  const { root, launch, marker } = await fixture(t);
  await launch('success');
  const original = process.env.PATH;
  process.env.PATH = join(root, 'bin');
  t.after(() => { process.env.PATH = original; });
  const runtime = createRuntimeControl(root, { project: { maxConcurrency: 2 } });
  const expiresAt = Date.now() + 60000;
  const payload = { assign: 'T-001:dsh:configured', expiresAt, previewDigest: 'f'.repeat(64) };
  await assert.rejects(runtime.request('preview', { ...payload, previewDigest: 'PRIVATE' }));
  const { confirmation, confirmationExpiresAt } = await runtime.request('preview', payload);
  assert.ok(confirmationExpiresAt > expiresAt);
  t.mock.method(Date, 'now', () => expiresAt);
  await assert.rejects(runtime.request('start', { confirmation }), { code: 'CONFIRMATION_EXPIRED' });
  await assert.rejects(runtime.request('start', { confirmation }), /unconsumed/);
  await assert.rejects(runtime.request('preview', payload), { code: 'CONFIRMATION_EXPIRED' });
  assert.equal(existsSync(marker), false);
  assert.equal(existsSync(join(root, '.trellis/worktrees')), false);
  const log = await readFile(join(root, '.trellis/audit.jsonl'), 'utf8');
  assert.ok(!log.includes(confirmation) && !log.includes('PRIVATE'));
});
