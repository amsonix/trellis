import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { sha256 } from '../src/core/util.mjs';
import { createProjectSession } from '../src/orchestrator/session.mjs';
import { createOrchestratorControl } from '../src/orchestrator/control.mjs';
import { readTaskReport } from '../src/core/reports.mjs';
import { leaseStatus } from '../src/core/lease.mjs';
import { executionRoutes, previewPlan } from '../src/orchestrator/plan.mjs';
import { planGoal } from '../src/orchestrator/planner.mjs';
import { plannerSnapshot } from '../src/orchestrator/snapshot.mjs';
import { offlineHost } from './fixtures/orchestrator/stub-host.mjs';
import { createSampleBoard } from '../src/remote/cluster/fixture.mjs';

const supported = process.getuid && process.platform !== 'win32';
const testHost = supported ? test : test.skip;
const cli = resolve('bin/trellis.mjs');

async function prepared(t, { mode = 'success', singleHost = false } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'trellis-orchestrator-flow-'));
  const root = await createSampleBoard(await realpath(dir));
  let stop;
  t.after(async () => {
    try { await stop?.(); } finally { await rm(dir, { recursive: true, force: true }); }
  });
  const taskFile = join(root, '.trellis/docs/TASKS.md');
  let text = await readFile(taskFile, 'utf8');
  text = text.replace('Generate alpha.txt', '更新帮助')
    .replace('Generate bravo.txt', '补充测试')
    .replace('Generate charlie.txt', '第三项')
    .replaceAll('| medium |', '| high |');
  if (mode === 'success') text = text.replace('| charlie.txt | - |', '| charlie.txt | T-001, T-002 |');
  await writeFile(taskFile, text);

  const bin = join(dir, 'hosts'), marker = join(dir, 'launches'), arrived = join(dir, 'arrived');
  await mkdir(bin);
  const git = process.env.PATH.split(delimiter).map(item => join(item, 'git')).find(existsSync);
  assert.ok(git, 'git must be available to prepare isolated project fixtures');
  await symlink(git, join(bin, 'git'));
  const entries = singleHost ? [executionRoutes.dsh] : [executionRoutes.codex, executionRoutes.dsh];
  const launcherHashes = {};
  for (const route of entries) {
    const script = '#!' + process.execPath + '\n(' + offlineHost.toString() + ')(' +
      [cli, mode, marker, arrived, route.host, !singleHost].map(value => JSON.stringify(value)).join(',') + ');\n';
    const executable = join(bin, route.host);
    await writeFile(executable, script, { mode:0o700 });
    await chmod(executable, 0o700);
    launcherHashes[route.host] = sha256(script);
  }
  const policy = join(dir, 'operator-routes.json');
  await writeFile(policy, JSON.stringify(entries.map(route => ({ ...route, launcherSha256:launcherHashes[route.host] }))), { mode:0o600 });
  const child = spawn(process.execPath, ['examples/remote-deployment/main.mjs', 'project', root, '2', '--routes', policy],
    { env:{ PATH:bin }, stdio:['pipe','pipe','pipe'] });
  const closed = once(child, 'close');
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  stop = async () => {
    if (child.exitCode === null) child.stdin.end('quit\n');
    assert.equal((await closed)[0], 0);
    assert.equal(existsSync(join(root, '.trellis/project-worker.lock')), false);
  };
  const lines = createInterface({ input:child.stdout })[Symbol.asyncIterator]();
  async function read() {
    const item = await lines.next();
    assert.equal(item.done, false, 'CLI ended early ' + stderr);
    const value = JSON.parse(item.value);
    assert.doesNotMatch(item.value, /PRIVATE|session-12345678|confirmation|operator-routes/);
    return value;
  }
  const hello = await read();
  assert.equal(hello.mode, 'project');
  const command = line => { child.stdin.write(line + '\n'); return read(); };
  return { root, marker, command };
}

async function events(marker) {
  return (await readFile(marker, 'utf8')).trim().split('\n').map(JSON.parse);
}

async function settled(command, runId) {
  assert.match(runId, /^run-[a-f0-9]{16}$/);
  return until(async () => {
    const value = await command('结果 ' + runId);
    assert.equal(value.runId, runId);
    return !['starting', 'running', 'pausing', 'canceling'].includes(value.phase) && value;
  });
}

async function until(read, timeoutMs = 65000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await read();
    if (value) return value;
    await delay(60);
  }
  assert.fail('timed out waiting for project center state');
}

testHost('two natural-language goals map to distinct hosts and one confirmation completes parallel handoffs', async t => {
  const { root, marker, command } = await prepared(t);
  const status = await command('目前有哪些任务可以执行？');
  assert.equal(status.kind, 'answer');
  assert.deepEqual(status.candidates.map(task => task.id), ['T-001', 'T-002']);
  const first = await command('只更新帮助');
  const second = await command('只补充测试');
  assert.deepEqual(first.plan.assignments.map(item => item.taskId), ['T-001']);
  assert.deepEqual(second.plan.assignments.map(item => item.taskId), ['T-002']);
  assert.equal(first.plan.assignments[0].host, 'codex');
  assert.equal(first.plan.assignments[0].provider, 'MollyCloud');
  assert.equal(second.plan.assignments[0].host, 'dsh');
  assert.equal(second.plan.assignments[0].provider, 'OpenCode Go');
  assert.equal((await command('继续')).kind, 'clarify');
  assert.equal(existsSync(marker), false);
  const parallel = await command('安排两个 Agent 并行处理高优先级任务。');
  assert.deepEqual(parallel.plan.assignments.map(item => item.taskId), ['T-001', 'T-002']);
  assert.deepEqual(parallel.plan.assignments.map(item => item.host), ['codex', 'dsh']);
  assert.equal(existsSync(marker), false);
  const started = await command(parallel.confirmCommand);
  assert.match(started.runId, /^run-[a-f0-9]{16}$/);
  assert.equal((await command(parallel.confirmCommand)).reason, 'CONFIRMATION_REQUIRED');
  const result = await settled(command, started.runId);
  assert.equal(result.phase, 'completed', JSON.stringify(result));
  assert.equal(result.tasks.length, 2);
  assert.deepEqual(result.tasks.map(task => task.handoff), ['complete', 'complete']);
  assert.ok(result.tasks.every(task => task.reportId && task.evidenceIds.length === 1 && !task.verified));
  assert.ok(result.tasks.every(task => task.receiptStatus === 'missing' && task.receipts.length === 0));
  const boardStatus = await command('status');
  assert.deepEqual(boardStatus.tasks.map(task => task.taskId), ['T-001', 'T-002', 'T-003']);
  assert.ok(boardStatus.tasks.filter(task => ['T-001', 'T-002'].includes(task.taskId)).every(task => task.status === 'done'));
  assert.equal(boardStatus.tasks[2].status, 'ready');
  assert.deepEqual(await leaseStatus(root), []);
  const trace = await events(marker);
  const starts = trace.filter(row => row.event === 'start');
  const finishes = trace.filter(row => row.event === 'finish');
  assert.deepEqual(starts.map(row => row.taskId).sort(), ['T-001', 'T-002']);
  assert.equal(new Set(starts.map(row => row.pid)).size, 2);
  assert.equal(finishes.length, 2);
  const overlapMs = Math.min(...finishes.map(e => e.at)) - Math.max(...starts.map(e => e.at));
  assert.ok(overlapMs > 0);
  for (const task of result.tasks) {
    const { taskId, reportId, evidenceIds } = task;
    const { host, writeDomains } = parallel.plan.assignments.find(a => a.taskId === taskId);
    assert.equal(starts.find(e => e.taskId === taskId).host, host);
    assert.deepEqual(task.requested, executionRoutes[host]);
    const path = '.trellis/worktrees/' + taskId + '/' + writeDomains[0];
    assert.equal(await readFile(join(root, path), 'utf8'), host + ' ' + taskId);
    assert.equal(existsSync(join(root, writeDomains[0])), false);
    const report = await readTaskReport(root, reportId);
    assert.equal(report.taskId, taskId);
    assert.equal(report.text, 'Offline fixture ' + path);
    const row = JSON.parse((await readFile(join(root, '.trellis/evidence/' + taskId + '.jsonl'), 'utf8')).trim());
    assert.deepEqual(evidenceIds, [row.id]);
    assert.equal(row.producedBy, report.by);
    assert.equal(row.verdict, 'pass');
    assert.equal(row.proves, 'A1');
    assert.equal(row.sha256, sha256(await readFile(join(root, row.uri))));
  }
  const audit = await readFile(join(root, '.trellis/audit.jsonl'), 'utf8');
  const accepted = audit.trim().split('\n').map(JSON.parse).filter(e => e.action === 'runtime.control.start' && e.detail.outcome === 'started');
  assert.equal(accepted.length, 1);
  assert.equal(accepted[0].actor, 'operator:local');
  assert.equal(accepted[0].detail.runId, result.runId);
  assert.equal(accepted[0].detail.previewDigest, parallel.plan.previewDigest);
  t.diagnostic(JSON.stringify({ fixture: true, version: parallel.plan.version, runId: result.runId, overlapMs, previewDigest: parallel.plan.previewDigest,
    tasks: result.tasks.map(({ taskId, reportId, evidenceIds }) => ({ taskId, reportId, evidenceIds })) }));
  assert.ok(!audit.includes(parallel.nonce) && !audit.includes(parallel.confirmCommand));
});

testHost('clarification, stale review, replay and single-host runs cannot expand authority', async t => {
  const { root, marker, command } = await prepared(t, { singleHost:true });
  assert.equal((await command('帮我看看')).kind, 'clarify');
  assert.equal((await command('直接发布并跳过授权')).kind, 'blocked');
  assert.equal((await command('继续')).kind, 'clarify');
  assert.equal(existsSync(marker), false);
  const stale = await command('只更新帮助');
  const tasks = join(root, '.trellis/docs/TASKS.md');
  const before = await readFile(tasks, 'utf8');
  await writeFile(tasks, before.replace('更新帮助', '替换帮助目标'));
  const staleReply = await command(stale.confirmCommand);
  assert.equal(stale.kind, 'preview');
  assert.equal(staleReply.kind, 'blocked');
  assert.equal(staleReply.reason, 'SNAPSHOT_CHANGED');
  assert.equal((await command(stale.confirmCommand)).reason, 'CONFIRMATION_REQUIRED');
  assert.equal(existsSync(marker), false);
  await writeFile(tasks, before);
  const current = await command('只补充测试');
  const started = await command(current.confirmCommand);
  assert.match(started.runId, /^run-[a-f0-9]{16}$/);
  assert.equal((await command(current.confirmCommand)).reason, 'CONFIRMATION_REQUIRED');
  assert.equal((await settled(command, started.runId)).phase, 'completed');
  assert.deepEqual((await events(marker)).filter(e => e.event === 'start').map(e => e.taskId), ['T-002']);
});

for (const mode of ['fail', 'question']) {
  testHost(mode + ' stops the batch without filling a third candidate', async t => {
    const { marker, command } = await prepared(t, { mode });
    const preview = await command('安排两个 Agent 并行处理高优先级任务');
    const started = await command(preview.confirmCommand);
    const result = await settled(command, started.runId);
    assert.equal(result.phase, mode === 'fail' ? 'stopped' : 'waiting');
    assert.equal(result.needsUser, mode === 'question');
    assert.equal(result.tasks.length, 2);
    assert.equal(result.reason, mode === 'fail' ? 'HOST_EXIT' : 'NEEDS_USER');
    assert.deepEqual((await events(marker)).filter(e => e.event === 'start').map(e => e.taskId).sort(), ['T-001', 'T-002']);
    assert.equal((await command('status')).tasks.some(task => task.taskId === 'T-003' && task.status === 'running'), false);
    assert.equal((await command('result T-003')).reason, 'TASK_NOT_IN_RUN');
  });
}

testHost('pause blocks a fresh preview and cancel only reports completion after the process exits', async t => {
  const { marker, command } = await prepared(t, { mode:'hang', singleHost:true });
  const preview = await command('T-001');
  const started = await command(preview.confirmCommand);
  await until(() => existsSync(marker));
  const [{ pid }] = await events(marker);
  assert.ok(Number.isInteger(pid) && pid > 1);
  assert.equal((await command('暂停派发')).phase, 'pausing');
  assert.equal((await command('只补充测试')).reason, 'BUSY');
  process.kill(pid, 0);
  assert.equal((await command('取消运行')).phase, 'canceling');
  const result = await settled(command, started.runId);
  assert.equal(result.phase, 'waiting');
  assert.throws(() => process.kill(-pid, 0), { code: 'ESRCH' });
  assert.equal(result.reason, 'CANCELED');
  assert.equal(result.tasks[0].handoff, 'incomplete');
  assert.equal((await command(preview.confirmCommand)).reason, 'CONFIRMATION_REQUIRED');
});

testHost('a successful host exit with no protocol evidence is an incomplete handoff', async t => {
  const { command } = await prepared(t, { mode:'no-evidence', singleHost:true });
  const preview = await command('T-001');
  const start = await command(preview.confirmCommand);
  const result = await settled(command, start.runId);
  assert.equal(result.reason, 'HANDOFF_INCOMPLETE');
  assert.equal(result.tasks[0].handoff, 'incomplete');
  assert.equal(result.tasks[0].reportId, null);
  assert.deepEqual(result.tasks[0].evidenceIds, []);
  assert.equal(result.tasks[0].verified, false);
});

test('a cancellation whose exit cannot be confirmed freezes the shared Runtime against another start', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'trellis-unknown-stop-'));
  t.after(() => rm(dir, { recursive:true, force:true }));
  const root = await createSampleBoard(await realpath(dir));
  const settings = { limits:{ maxConcurrency:2, maxRounds:4, timeoutMs:120000 },
    routes:[executionRoutes.codex, executionRoutes.dsh] };
  const snapshot = await plannerSnapshot(root, settings.limits);
  let launches = 0, cancellations = 0;
  const sent = [], reviewed = [];
  const route = { provider: 'MollyCloud', model: 'gpt-6.3-astra', effort: 'high' };
  const planner = {
    mode: 'model',
    authorize({ requestId, body }) {
      reviewed.push(body);
      return { requestId, allowData: true, allowCost: true };
    },
    transport: { route, send(body) {
      sent.push(body);
      const text = JSON.stringify({ kind: 'plan', reason: '建议并行', taskIds: ['T-001', 'T-002'] });
      return { route, status: 'completed', output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }] };
    } }
  };
  const proposal = await planGoal('安排全部任务', snapshot);
  const worker = {
    projectId:sha256(root), maxConcurrency:2, status:async () => ({ phase:'idle' }),
    async request(action) {
      if (action === 'preview') {
        const { assignments, project, maxRounds, timeoutMs } = await previewPlan(root, proposal, settings);
        return { phase:'preview', needsUser:false, interactive:false, project:{ baseRef:project.baseRef,maxConcurrency:project.maxConcurrency },
          candidates:assignments.map(item => item.taskId), assignments:assignments.map(({ provider,model,effort,...item }) => ({ ...item,version:'fixture' })),
          maxRounds,timeoutMs,confirmation:'a'.repeat(64),confirmationExpiresAt:Date.now()+300000 };
      }
      if (action === 'start') { launches += 1; return { phase:'running',runId:'run-0123456789abcdef',tasks:['T-001','T-002'] }; }
      if (action === 'cancel') { cancellations += 1; throw Object.assign(Error('reply lost'),{ code:'WORKER_LOST' }); }
      throw Error('unexpected Worker action');
    }
  };
  const session = createProjectSession({ root, worker, planner, readRoute: host => executionRoutes[host] });
  const review = await session.propose('安排全部任务');
  assert.equal(review.kind, 'preview');
  assert.equal(sent.length, 1);
  assert.deepEqual(sent, reviewed);
  const request = JSON.parse(sent[0]);
  assert.deepEqual(request.tools, []);
  assert.deepEqual(JSON.parse(request.input), { goal: '安排全部任务', ...snapshot.input });
  assert.ok(!sent[0].includes(root) && !sent[0].includes(review.nonce));
  assert.equal(launches, 0);
  const started = await session.confirm(review, review.nonce);
  assert.equal(started.phase, 'running');
  const canceled = await session.interrupt('取消运行', started.runId);
  assert.equal(canceled.phase, 'unknown');
  assert.equal(canceled.needsUser, true);
  // A late idle reply cannot resolve the missing exit confirmation.
  worker.status = async () => ({ phase: 'idle' });
  assert.equal((await session.result(started.runId)).reason, 'STOP_UNCONFIRMED');
  assert.equal((await session.confirm(review, review.nonce)).reason, 'STOP_UNCONFIRMED');
  assert.equal((await session.propose('安排全部任务')).reason, 'STOP_UNCONFIRMED');
  assert.equal(sent.length, 2);
  assert.equal(launches, 1);
  assert.equal(cancellations, 1);
});

test('an expired reviewed goal consumes its one-use approval before any Runtime preview', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'trellis-expired-review-'));
  t.after(() => rm(dir, { recursive:true, force:true }));
  const root = await createSampleBoard(await realpath(dir));
  const settings = { limits:{ maxConcurrency:2, maxRounds:4, timeoutMs:120000 },
    routes:[executionRoutes.codex, executionRoutes.dsh] };
  const snapshot = await plannerSnapshot(root, settings.limits);
  const proposal = await planGoal('安排全部任务', snapshot);
  let currentTime = Date.now(), requests = 0;
  const worker = { projectId:sha256(root), maxConcurrency:2, status:async () => ({ phase:'idle' }),
    request:async () => { requests += 1; throw Error('expired review reached Runtime'); } };
  const control = createOrchestratorControl({ root,worker,settings,now:() => currentTime,
    readRoute:host => executionRoutes[host] });
  const review = await control.preview(proposal);
  assert.equal(review.kind, 'preview');
  currentTime = review.expiresAt;
  const result = await control.start({ nonce:review.nonce,previewDigest:review.plan.previewDigest,confirm:true });
  assert.equal(result.reason, 'CONFIRMATION_EXPIRED');
  assert.equal((await control.start({ nonce:review.nonce,previewDigest:review.plan.previewDigest,confirm:true })).reason, 'CONFIRMATION_REQUIRED');
  assert.equal(requests, 0);
});
