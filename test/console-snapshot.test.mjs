import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { cleanup, makeProject, replace, write, read } from './helpers.mjs';
import { projectStatus, nextAction, projectContext, addRecord } from '../src/index.mjs';
import { taskShow } from '../src/core/project.mjs';
import { snapshot } from '../src/console/snapshot.mjs';
import { taskView } from '../src/console/view.mjs';

async function fixture(t) {
  const dir = await makeProject();
  t.after(() => cleanup(dir));
  return dir;
}
const board = '.trellis/docs/TASKS.md';
async function tree(dir) {
  const files = {};
  for (const name of (await fs.readdir(dir, { recursive: true })).sort()) {
    files[name] = (await fs.stat(path.join(dir, name))).isFile() ? await read(dir, name) : null;
  }
  return files;
}

test('empty and populated boards match status and next, inbox includes the sixth decision', async t => {
  const dir = await fixture(t);
  for (let i = 0; i < 6; i++) await addRecord(dir, { kind: 'decision', text: 'private question', global: true, by: 'executor:test' });
  for (const total of [1, 0]) {
    if (!total) await replace(dir, board, /^\| T-001 .*$/m, '');
    const status = await projectStatus(dir);
    const expected = await nextAction(dir);
    const inbox = (await projectContext(dir, { inbox: true, limit: 0 })).inbox;
    const before = await tree(dir);
    const result = await snapshot(dir);
    assert.deepEqual(await tree(dir), before);
    assert.equal(result.tasks.length, total);
    assert.equal(result.stage, status.stage);
    assert.deepEqual(result.counts, status.tasks);
    assert.equal(result.next.kind, expected.kind);
    assert.equal(result.gate.id, expected.gate.id);
    assert.deepEqual(result.inbox.decisions.map(d => d.id), inbox.decisions.items.map(d => d.id));
    assert.equal(result.inbox.decisions.length, 6);
    assert.doesNotMatch(JSON.stringify(result), /private question/);
  }
});

test('task-queue remains searchable and its title, scope and criteria match task show', async t => {
  const dir = await fixture(t);
  await replace(dir, board, 'Bootstrap', 'Task-queue');
  await replace(dir, board, 'src, test, package.json, README.md', 'src/task-queue.mjs, 中文/disk-cache.mjs');
  await replace(dir, board, 'Build, test, and lint pass', 'A1: task-queue works; A2: 保留task-queue中文说明');
  const expected = await taskShow(dir, 'T-001', { context: true });
  const { tasks } = await snapshot(dir);
  const { title, scope, acceptance, criteria } = tasks[0];
  assert.deepEqual([title, scope, acceptance, criteria], [
    expected.task.title, expected.task.scope, expected.task.acceptance, expected.acceptanceCriteria
  ]);
  assert.deepEqual(taskView(tasks, { query: 'task-queue' }).rows.map(row => row.id), ['T-001']);
});

test('standalone credentials stay redacted in board prose and parsed criteria', async t => {
  const dir = await fixture(t);
  await replace(dir, board, 'Bootstrap', 'sk-PRIVATE-1 密钥：SK-PRIVATE-2');
  await replace(dir, board, 'Build, test, and lint pass', 'A1: Bearer PRIVATE-3; A2: API_KEY=PRIVATE-4 token: PRIVATE-5');
  const result = await snapshot(dir);
  assert.equal(result.tasks[0].title, '[redacted] 密钥：[redacted] the project');
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
});

test('legacy evidence and released leases stay byte-identical, even transient writes are forbidden', async t => {
  const dir = await fixture(t);
  await replace(dir, board, 'Build, test, and lint pass', 'A1: Build; A2: Test; A3: Ship');
  const items = ['pass','fail','inconclusive','pass'].map((verdict,i) => ({
    taskId: 'T-001', id: 'EV-test-' + i, verdict, proves: i ? 'A2' : 'A1',
    retracted: i === 3 ? { by: 'reviewer:test' } : null, uri: dir, note: 'PRIVATE'
  }));
  await write(dir, '.trellis/evidence.json', JSON.stringify({ items }));
  await write(dir, '.trellis/leases.json', JSON.stringify({ items: [{state:'released'}, {
    state: 'held', actor: 'executor:test', domains: ['src'], taskId:'T-001', agent: 'PRIVATE'
  }]}));
  const state = JSON.parse(await read(dir, '.trellis/state.json'));
  state.gates.G0.identity = { osUser: 'PRIVATE' };
  await write(dir, '.trellis/state.json', JSON.stringify(state));
  const before = await tree(dir);
  const writes = ['open','mkdir','writeFile','appendFile','rename','rm'].map(key => t.mock.method(fs,key));
  const data = await snapshot(dir);
  assert.ok(writes.every(spy => !spy.mock.callCount()));
  assert.deepEqual(await tree(dir), before);
  assert.equal(data.tasks[0].lease.actor, 'executor:test');
  assert.equal(data.tasks[0].criteria.covered, 1);
  assert.deepEqual(data.tasks[0].evidence.map(e => e.verdict), ['pass','fail','inconclusive','retracted']);
  assert.ok(!JSON.stringify(data).includes(dir));
  assert.doesNotMatch(JSON.stringify(data), /PRIVATE|npm test|identity/);
});

test('discard equal-length changes, retry once, refuse a lock or an unreadable board', async t => {
  const dir = await fixture(t);
  let calls = 0;
  const data = await snapshot(dir, { afterRead: async () => {
    if (++calls === 1) await replace(dir, board, 'Bootstrap', 'BOOTSTRAP');
  }});
  assert.equal(calls, 2);
  assert.match(data.tasks[0].title, /BOOTSTRAP/);
  calls = 0;
  await assert.rejects(snapshot(dir, { afterRead: () => write(dir, '.trellis/docs/adr/new.md', String(++calls)) }), {code:'SNAPSHOT_BUSY'});
  assert.equal(calls, 2);
  await write(dir, board, 'broken');
  await assert.rejects(snapshot(dir), {code:'SNAPSHOT_UNAVAILABLE'});
  await write(dir, '.trellis/.lock', 'held');
  await assert.rejects(snapshot(dir), {code:'SNAPSHOT_BUSY'});
});

test('execution routing, report references, lease conflicts and blocked G5 match Core', async t => {
  const dir = await fixture(t);
  const { approveGate, claimTask, saveTaskReport, updateTaskStatus } = await import('../src/index.mjs');
  const { appendTask } = await import('./helpers.mjs');
  await appendTask(dir, '| T-002 | M0 | Conflict | executor | src/a | - | check | check | todo | low | 2026-01-01 | - | ROADMAP#M0/exit-1 |');
  for (const [i, role] of ['human','architect','architect','human','coordinator'].entries()) {
    await approveGate(dir, 'G' + i, { by: role + ':fixture' });
  }
  const by = 'executor:fixture';
  await claimTask(dir, 'T-001', { by });
  await saveTaskReport(dir, {taskId:'T-001', actor:by, text:'RAW_REPORT'});
  const active = await snapshot(dir);
  assert.deepEqual(active.next.tasks, (await nextAction(dir)).tasks.map(t => t.id));
  assert.deepEqual(active.inbox.leaseConflicts, [{id:'T-002',heldBy:['T-001']}]);
  assert.deepEqual(active.tasks[0].reports, ['RP-001']);
  assert.doesNotMatch(JSON.stringify(active), /RAW_REPORT/);
  await updateTaskStatus(dir, 'T-001', 'done');
  const blocked = await snapshot(dir);
  assert.equal(blocked.gate.id, 'G5');
  assert.equal(blocked.gate.blocked, true);
  assert.ok(blocked.inbox.checks.some(c => c.code === 'EVIDENCE_MISSING'));
});
