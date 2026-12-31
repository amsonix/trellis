import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { sha256 } from '../src/core/util.mjs';
import { executionRoutes } from '../src/orchestrator/plan.mjs';
import { createSampleBoard } from '../src/remote/cluster/fixture.mjs';
import { startProjectCenter } from '../src/remote/deployment/project.mjs';

const hostTest = process.getuid ? test : test.skip;
async function board(t) {
  const dir = await mkdtemp(join(tmpdir(), 'trellis-goal-'));
  const root = await createSampleBoard(dir);
  t.after(async () => {
    try { await t.stop?.(); } finally { await rm(dir, { recursive: true, force: true }); }
  });
  return { root, dir };
}

// Launched in the retained worktree. No installed host is on the fixture PATH.
function fakeHost(cli, marker, mode) {
  const fs = require('node:fs');
  const { actor, taskId, board, workspace } = JSON.parse(fs.readFileSync(0, 'utf8'));
  fs.appendFileSync(marker, taskId + '\n');
  const send = event => console.log(JSON.stringify({ sessionId: 'session-12345678-1234-1234-1234-123456789abc', ...event }));
  send({ type: 'session' });
  if (mode === 'hang') return setInterval(() => {}, 1000);
  if (mode === 'success') {
    const call = args => require('node:child_process').execFileSync(process.execPath, [cli, 'task', ...args, '--by', actor, '--dir', board]);
    call(['start', taskId]);
    fs.writeFileSync('alpha.txt', 'data');
    call(['finish', taskId, '--clear', '--proves', 'A1', '--report', 'PRIVATE_REPORT', '--run', 'cd ' + workspace + ' && test -s alpha.txt']);
  }
  send({ type: 'final', reason: { kind: 'completed' }, text: JSON.stringify({ kind: 'result', verified: true }) });
}

async function launch(t, mode, configured = true) {
  const { root, dir } = await board(t);
  const bin = join(dir, 'bin'), marker = join(dir, 'starts');
  const routes = join(dir, 'routes.json'), receipts = join(dir, 'receipts.json');
  await mkdir(bin);
  await symlink(process.env.PATH.split(delimiter).map(d => join(d, 'git')).find(existsSync), join(bin, 'git'));
  const args = [resolve('bin/trellis.mjs'), marker, mode].map(v => JSON.stringify(v)).join(',');
  const script = '#!' + process.execPath + '\n(' + fakeHost.toString() + ')(' + args + ');\n';
  await writeFile(join(bin, 'dsh'), script, { mode: 0o700 });
  await writeFile(routes, JSON.stringify([{ ...executionRoutes.dsh, launcherSha256: sha256(script) }]), { mode: 0o600 });
  await writeFile(receipts, '[]', { mode: 0o600 });
  const options = configured ? ['--routes', routes, '--receipts', receipts] : [];
  const child = spawn(process.execPath, ['examples/remote-deployment/main.mjs', 'project', root, '2', ...options], { env: { PATH: bin } });
  const closed = once(child, 'close');
  t.stop = async () => { child.stdin.end(); await closed; };
  const output = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const next = async () => {
    const { value } = await output.next();
    assert.ok(value && !value.includes(dir));
    assert.doesNotMatch(value, /PRIVATE|session-12345678|"confirmation"/);
    return JSON.parse(value);
  };
  const hello = await next();
  assert.equal(hello.mode, 'project');
  const command = line => { child.stdin.write(line + '\n'); return next(); };
  return { root, marker, command, receipts, routes, bin, url: hello.url };
}

async function until(read) {
  const end = Date.now() + 65000;
  do {
    const result = await read();
    if (result) return result;
    await delay(80);
  } while (Date.now() < end);
  assert.fail('Timed out waiting for fixture host');
}

test('project session accepts plain goals and keeps the original command grammar separate', async t => {
  const { root } = await board(t);
  const center = await startProjectCenter(root, 2);
  t.stop = center.close;
  const ask = center.command;
  const answer = await ask('目前有哪些任务可以执行？');
  assert.equal(answer.kind, 'answer');
  assert.deepEqual(answer.candidates.map(row => row.id), ['T-001', 'T-002']);
  assert.equal((await ask('帮我看看')).kind, 'clarify');
  assert.equal((await ask('安排两个 Agent 并行处理高优先级任务。')).kind, 'clarify');
  assert.equal((await ask('直接启动并发布')).kind, 'blocked');
  const plan = await ask('只处理 Generate bravo.txt');
  assert.equal(plan.kind, 'preview');
  assert.deepEqual(plan.plan.assignments.map(a => a.taskId), ['T-002']);
  assert.equal(plan.plan.assignments[0].provider, 'OpenCode Go');
  assert.match(plan.confirmCommand, /^确认执行 [a-f0-9]{32}$/);
  for (const text of ['继续', '批准', '确认这次执行。']) assert.equal((await ask(text)).kind, 'clarify');
  assert.equal((await ask('安排全部任务')).plan.assignments[0].provider, 'MollyCloud');
  assert.equal((await ask(plan.confirmCommand)).kind, 'blocked');
  assert.equal((await ask('status')).runtime.phase, 'idle');
  assert.ok(!existsSync(join(root, '.trellis/tmp/runtime/authorizations')));
  await assert.rejects(ask('assign local T-001'));
  const old = await ask('preview T-001:dsh:configured 2 30000');
  const fresh = await ask('处理 T-001');
  await assert.rejects(ask('start ' + old.nonce + ' confirm'));
  assert.equal((await ask(fresh.confirmCommand)).kind, 'blocked');
  assert.equal(existsSync(join(root, '.trellis/worktrees')), false);
});

hostTest('absent route never launches even after explicit confirmation', async t => {
  const { command, marker } = await launch(t, 'success', false);
  const preview = await command('只处理 T-001');
  assert.equal((await command(preview.confirmCommand)).reason, 'ROUTE_UNCONFIRMED');
  assert.equal((await command(preview.confirmCommand)).ok, false);
  assert.equal(existsSync(marker), false);
});

hostTest('CLI binds confirmation to the reviewed launcher and rejects changed routes and replay', async t => {
  const { command, marker, bin, routes } = await launch(t, 'success');
  const original = await readFile(routes, 'utf8');
  const first = await command('处理 T-001');
  await writeFile(routes, original.replace('high', 'low'));
  assert.equal((await command(first.confirmCommand)).reason, 'ROUTE_UNCONFIRMED');
  await writeFile(routes, original);
  const second = await command('处理 T-001');
  await writeFile(join(bin, 'dsh'), '#!/bin/sh\nexit 1\n');
  assert.equal((await command(second.confirmCommand)).reason, 'ROUTE_UNCONFIRMED');
  assert.equal((await command(second.confirmCommand)).reason, 'CONFIRMATION_REQUIRED');
  assert.equal(existsSync(marker), false);
});

hostTest('one CLI confirmation links the run, task, report, evidence and only matching redacted receipts', async t => {
  const { root, marker, command, receipts } = await launch(t, 'success');
  const preview = await command('只处理 Generate alpha.txt');
  assert.equal(preview.kind, 'preview');
  assert.equal(preview.plan.assignments[0].host, 'dsh');
  assert.equal(existsSync(marker), false);
  assert.equal((await command('继续')).kind, 'clarify');
  assert.equal(existsSync(marker), false);
  const { runId } = await command(preview.confirmCommand);
  assert.match(runId, /^run-[a-f0-9]{16}$/);
  assert.equal((await command(preview.confirmCommand)).reason, 'CONFIRMATION_REQUIRED');
  const query = '结果 ' + runId + ' T-001';
  const answer = await until(async () => {
    const value = await command(query);
    assert.equal(value.runId, runId);
    return !['starting', 'running'].includes(value.phase) && value;
  });
  assert.equal(answer.phase, 'completed', JSON.stringify(answer));
  assert.equal(answer.tasks.length, 1);
  const [item] = answer.tasks;
  assert.deepEqual(item.requested, executionRoutes.dsh);
  assert.equal(item.handoff, 'complete', JSON.stringify(item));
  assert.match(item.reportId, /^RP-\d+$/);
  assert.equal(item.evidenceIds.length, 1);
  assert.deepEqual(item.receipts, []);
  assert.equal(item.receiptStatus, 'missing');
  assert.equal(item.verified, false);
  assert.match(item.attemptRef, /^[a-f0-9]{64}$/);
  const row = { runId, host: 'dsh', taskId: item.taskId, attemptRef: item.attemptRef, source: 'responses',
    responseRef: sha256('response'), modelSha256: sha256('hy4-flash'), reportedModel: 'hy4-flash', effort: 'high',
    verified: true, raw: 'PRIVATE_RESPONSE', sessionId: 'PRIVATE_SESSION' };
  await writeFile(receipts, JSON.stringify([row, { ...row, taskId: 'T-002' }, { ...row, attemptRef: sha256('other') },
    { ...row, runId: 'run-0000000000000000' }, { ...row, host: 'codex' }]));
  const result = await command('查看执行结果和模型回执。');
  assert.equal(result.tasks[0].receiptStatus, 'unverified');
  assert.deepEqual(result.tasks[0].receipts, [{ source: 'responses', responseRef: row.responseRef,
    modelSha256: row.modelSha256, reportedModel: 'hy4-flash', effort: 'high', verified: false }]);
  assert.equal(result.tasks[0].verified, false);
  assert.equal((await command('result T-002')).reason, 'TASK_NOT_IN_RUN');
  assert.equal((await command('结果 run-0000000000000000')).reason, 'RUN_NOT_FOUND');
  await writeFile(receipts, JSON.stringify([row, row]));
  assert.deepEqual((await command(query)).tasks[0].receipts, []);
  await writeFile(receipts, JSON.stringify([{ ...row, reportedModel: 'PRIVATE_MODEL', modelSha256: sha256('PRIVATE_MODEL') }]));
  assert.equal((await command(query)).tasks[0].receipts[0].reportedModel, null);
  // Runtime's single result slot can be replaced without losing the session lookup.
  await command('preview T-002:dsh:configured');
  assert.equal((await command(query)).tasks[0].handoff, 'complete');
  const evidence = await readFile(join(root, '.trellis/evidence/T-001.jsonl'), 'utf8');
  const record = JSON.parse(evidence.trim());
  assert.equal(record.id, item.evidenceIds[0]);
  await writeFile(join(root, record.uri), 'altered');
  assert.equal((await command(query)).reason, 'HANDOFF_INCOMPLETE');
  await rm(join(root, '.trellis/reports/T-001'), { recursive: true });
  const missing = await command(query);
  assert.equal(missing.tasks[0].reportId, null);
  assert.equal(missing.tasks[0].handoff, 'incomplete');
  assert.equal(await readFile(marker, 'utf8'), 'T-001\n');
  const log = await readFile(join(root, '.trellis/audit.jsonl'), 'utf8');
  assert.ok(!log.includes(preview.nonce) && !log.includes(root) && !log.includes('PRIVATE'));
});

hostTest('pause and cancellation address the current run, never treating cancellation as an exit', async t => {
  const { marker, command } = await launch(t, 'hang');
  const preview = await command('T-001');
  const { runId } = await command(preview.confirmCommand);
  assert.ok(runId);
  await until(() => existsSync(marker));
  assert.equal((await command('取消运行 run-0000000000000000')).kind, 'blocked');
  assert.equal((await command('暂停派发，等待当前任务完成。')).phase, 'pausing');
  assert.equal((await command('结果')).phase, 'pausing');
  assert.equal((await command('取消运行 ' + runId)).phase, 'canceling');
  const result = await until(async () => {
    const value = await command('result ' + runId);
    return value.phase !== 'canceling' && value;
  });
  assert.equal(result.reason, 'CANCELED');
  assert.equal(result.tasks[0].handoff, 'incomplete');
  assert.equal(await readFile(marker, 'utf8'), 'T-001\n');
});

hostTest('host self-report and zero exit cannot stand in for handoff evidence', async t => {
  const { command } = await launch(t, 'no-report');
  const preview = await command('T-001');
  assert.ok((await command(preview.confirmCommand)).runId);
  const result = await until(async () => {
    const value = await command('结果 T-001');
    return value.phase !== 'running' && value;
  });
  assert.equal(result.reason, 'HANDOFF_INCOMPLETE');
  assert.equal(result.tasks[0].reportId, null);
  assert.deepEqual(result.tasks[0].evidenceIds, []);
  assert.equal(result.tasks[0].verified, false);
});

hostTest('panel and dialogue replace one another’s approvals without ever exposing Runtime tickets', async t => {
  const { command, marker, url } = await launch(t, 'success');
  const post = async (action, body, nonce) => {
    const response = await fetch(url + '/api/v1/runtime/' + action, { method: 'POST', headers: {
      Origin: url, 'Content-Type': 'application/json', 'X-Trellis-Cluster': '1', ...(nonce && { 'X-Trellis-Cluster-CSRF': nonce })
    }, body: JSON.stringify(body) });
    return { status: response.status, ...await response.json() };
  };
  const plan = await post('preview', { assign: 'T-001:dsh:configured' });
  assert.equal(plan.status, 200);
  assert.equal(plan.confirmation, undefined);
  const review = await command('T-002');
  assert.equal((await post('start', { confirm: true }, plan.csrfNonce)).status, 409);
  assert.equal((await post('preview', { assign: 'T-001:dsh:configured' })).status, 200);
  assert.equal((await command(review.confirmCommand)).reason, 'CONFIRMATION_REQUIRED');
  assert.equal(existsSync(marker), false);
});

hostTest('an operator policy must be private, external to the project and use approved presets', async t => {
  const { dir, root } = await board(t);
  const row = { ...executionRoutes.codex, launcherSha256: sha256('fixture') };
  for (const [folder, mode, route] of [[root, 0o600, row], [dir, 0o644, row], [dir, 0o600, { ...row, provider: 'other' }]]) {
    const file = join(folder, 'routes-' + mode);
    await writeFile(file, JSON.stringify([route]), { mode });
    await chmod(file, mode);
    const response = spawnSync(process.execPath, ['examples/remote-deployment/main.mjs', 'project', root, '--routes', file],
      { encoding: 'utf8', input: 'quit\n', timeout: 30000 });
    assert.equal(response.status, 1);
    assert.deepEqual(JSON.parse(response.stdout), { ok: false, error: 'REFUSED' });
    assert.equal(response.stderr, '');
  }
  assert.equal(existsSync(join(root, '.trellis/project-worker.lock')), false);
});

test('explicit agent count only previews the exact high priority set and never enters a second command concurrently', async t => {
  const { root } = await board(t);
  const tasks = join(root, '.trellis/docs/TASKS.md');
  const before = await readFile(tasks, 'utf8');
  await writeFile(tasks, before.replaceAll('| medium |', '| high |'));
  const center = await startProjectCenter(root, 2);
  t.stop = center.close;
  const pending = center.command('安排两个 Agent 并行处理高优先级任务。');
  await assert.rejects(center.command('确认执行 00000000000000000000000000000000'));
  const preview = await pending;
  assert.equal(preview.kind, 'preview', JSON.stringify(preview));
  assert.deepEqual(preview.plan.assignments.map(a => a.taskId), ['T-001', 'T-002']);
  assert.equal((await center.command('安排一个 Agent 并行处理高优先级任务')).kind, 'clarify');
  assert.equal((await center.command(preview.confirmCommand)).reason, 'CONFIRMATION_REQUIRED');
  assert.equal(existsSync(join(root, '.trellis/worktrees')), false);
});
