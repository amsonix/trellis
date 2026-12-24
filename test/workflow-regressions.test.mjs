import test from 'node:test';
import assert from 'node:assert/strict';
import { addRecord, listRecords, resolveRecord } from '../src/index.mjs';
import { exportA2A } from '../src/core/export-a2a.mjs';
import { withSession } from '../src/core/identity.mjs';
import { runCli } from './cli-inproc.mjs';
import { writeTools } from '../src/mcp/server.mjs';
import {
  addChange, addTask, addEvidence, approveGate, cancelTask, finishTask, startTask, waiveGate
} from '../src/core/mutations.mjs';
import { nextAction, projectContext, projectStatus, runChecks, taskShow } from '../src/core/project.mjs';
import { loadState, saveState } from '../src/core/store.mjs';
import { cleanup, makeProject, replace } from './helpers.mjs';

async function plannedProject(t) {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  for (const [gate, by] of [
    ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
    ['G3', 'human:alice'], ['G4', 'coordinator:kim']
  ]) await approveGate(dir, gate, { by });
  return dir;
}

const work = { title: 'Export', scope: 'lib/export', acceptance: 'CSV', by: 'coordinator:kim' };
const verifier = { by: 'verifier:vic' };
const executor = { by: 'executor:alice' };

async function changeTask(dir, source = 'ROADMAP#M1/exit-1') {
  const change = await addChange(dir, work);
  const { task } = await addTask(dir, { ...work, verification: 'true', milestone: 'M1', source, change: change.id });
  return task.id;
}

async function finish(dir, id) {
  await startTask(dir, id, executor);
  await finishTask(dir, id, { ...executor, run: 'true', disposition: 'clear' });
}

function review(dir, taskId) {
  return approveGate(dir, 'G5', { taskId, by: 'reviewer:rita' });
}

test('public and MCP record writes share one lock for ids and resolutions', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  const add = writeTools.find((tool) => tool.name === 'trellis_record_add');
  const resolve = writeTools.find((tool) => tool.name === 'trellis_record_resolve');
  const records = await Promise.all(Array.from({ length: 6 }, (_, index) => {
    const args = { kind: 'decision', global: true, text: 'proposal ' + index, by: 'coordinator:kim' };
    return index % 2 ? add.run({ dir, ...args }) : addRecord(dir, args);
  }));
  assert.equal(new Set(records.map((record) => record.id)).size, 6);
  assert.equal((await listRecords(dir)).length, 6);
  const answer = { by: 'human:alice', resolution: 'accept', followUp: 'required' };
  const results = await Promise.allSettled([
    resolveRecord(dir, 'R-001', answer),
    resolve.run({ dir, record: 'R-001', ...answer, resolution: 'defer', followUp: 'none' })
  ]);
  assert.deepEqual(results.filter((item) => item.status === 'rejected').map((item) => item.reason.code), ['RECORD_RESOLVED']);
});

test('a change, follow-up or coordinator addition preserves stale roadmap approvals', async (t) => {
  const dir = await plannedProject(t);
  await startTask(dir, 'T-001', executor);
  await replace(dir, '.trellis/docs/ROADMAP.md', 'Build, test and lint pass on a clean checkout.', 'New exit criteria.');
  const stale = async () => (await projectStatus(dir)).staleGates.map((item) => item.gate);
  assert.deepEqual(await stale(), ['G3', 'G4']);
  await changeTask(dir);
  assert.deepEqual(await stale(), ['G3', 'G4']);
  await addTask(dir, { ...work, ...executor, scope: 'src/detail', verification: 'true', followUpOf: 'T-001' });
  assert.deepEqual(await stale(), ['G3', 'G4']);
  await addTask(dir, { ...work, scope: 'lib/other', verification: 'true' });
  assert.deepEqual(await stale(), ['G3', 'G4']);
});

test('a coordinator addition cannot refresh an unapproved executor edit to the G4 graph', async (t) => {
  const dir = await plannedProject(t);
  await addTask(dir, { ...work, ...executor, verification: 'true' });
  await addTask(dir, { ...work, scope: 'lib/other', verification: 'true' });
  assert.deepEqual((await projectStatus(dir)).staleGates.map((item) => item.gate), ['G4']);
});

async function expireReview(dir) {
  const state = await loadState(dir);
  state.taskGates['T-001'].waiver.until = '2000-01-01T00:00:00.000Z';
  await saveState(dir, state);
}

test('an expired task waiver requires a fresh G5 before integration and release', async (t) => {
  const dir = await plannedProject(t);
  await finish(dir, 'T-001');
  const waiver = { taskId: 'T-001', by: 'human:alice', reason: 'temporary', until: '2099-01-01' };
  await waiveGate(dir, 'G5', waiver);
  assert.equal((await nextAction(dir)).gate.id, 'G6');
  await expireReview(dir);
  const status = await projectStatus(dir);
  assert.equal(status.gates.G5.status, 'expired');
  assert.equal(status.taskGates.expired, 1);
  assert.equal(status.taskGates.waived, 0);
  assert.equal(status.next.gate.task, 'T-001');
  const checks = await runChecks(dir, 'executing');
  assert.ok(checks.checks.some((item) => item.code === 'GATE_WAIVER_EXPIRED' && item.task === 'T-001' && item.severity === 'fail'));
  await assert.rejects(approveGate(dir, 'G6', verifier), { code: 'GATE_BLOCKED' });
  await waiveGate(dir, 'G5', waiver);
  await approveGate(dir, 'G6', verifier);
  await expireReview(dir);
  await assert.rejects(approveGate(dir, 'G7', { by: 'human:alice' }), { code: 'GATE_BLOCKED' });
  assert.equal((await nextAction(dir)).gate.id, 'G5');
  await review(dir, 'T-001');
  assert.equal((await nextAction(dir)).gate.id, 'G7');
});

test('work added after integration routes through execution and task review before G6 reapproval', async (t) => {
  const dir = await plannedProject(t);
  await finish(dir, 'T-001');
  await review(dir, 'T-001');
  await approveGate(dir, 'G6', verifier);
  const preview = await projectContext(dir, { requirement: 'Bootstrap' });
  assert.deepEqual(preview.intake.assessment.gates.ifChangeTaskAdded, ['G6']);
  const id = await changeTask(dir);
  const status = await projectStatus(dir);
  assert.equal(status.stage, 'executing');
  assert.equal(status.gates.G6.stale, true);
  const context = await projectContext(dir, { role: executor.by });
  assert.equal(context.gate.id, 'G6');
  assert.equal(context.gate.preview, true);
  assert.equal(context.gate.stale, true);
  assert.equal(context.commands.approve, null);
  const exported = await exportA2A(dir, { state: await loadState(dir) });
  assert.equal(exported.context.stage, 'executing');
  assert.equal(exported.context.gate.id, 'G6');
  assert.equal(exported.context.gate.stale, true);
  assert.equal((await nextAction(dir)).tasks[0].id, id);
  await finish(dir, id);
  assert.equal((await projectContext(dir)).next.command, 'trellis gate G5 --task ' + id + ' --approve --by reviewer:<name>');
  await review(dir, id);
  const next = await nextAction(dir);
  assert.equal(next.gate.id, 'G6');
  assert.equal(next.gate.stale, true);
  await approveGate(dir, 'G6', verifier);
  assert.equal((await nextAction(dir)).gate.id, 'G7');
});

test('canceled tasks need no review before integrating the remaining tasks', async (t) => {
  const dir = await plannedProject(t);
  const id = await changeTask(dir);
  await addEvidence(dir, { taskId: id, kind: 'test', verdict: 'fail', uri: 'deferred', by: executor.by });
  await cancelTask(dir, id, { by: 'coordinator:kim', reason: 'deferred' });
  await finish(dir, 'T-001');
  await review(dir, 'T-001');
  const status = await projectStatus(dir);
  assert.equal(status.stage, 'integrating');
  assert.equal(status.gates.G5.status, 'passed');
  assert.equal(status.next.gate.id, 'G6');
  const { approval } = await projectContext(dir, { approval: true });
  assert.equal(approval.tasks.canceled, 1);
  assert.equal(approval.evidence.total, 1);
  assert.equal(approval.evidence.failing, 0);
  assert.equal(approval.blocked, false);
  assert.equal(approval.warnings.items[0].code, 'TASK_CANCELED');
  await approveGate(dir, 'G6', verifier);
});

test('a source decision travels with the task through selection, start and context', async (t) => {
  const dir = await plannedProject(t);
  await addRecord(dir, { kind: 'decision', global: true, text: 'CSV encoding?', by: work.by });
  await resolveRecord(dir, 'R-001', { by: 'human:alice', resolution: 'UTF-8', followUp: 'required' });
  const id = await changeTask(dir, 'RECORD#R-001,ROADMAP#M1/exit-1');
  assert.deepEqual((await listRecords(dir, { related: id })).map((item) => item.id), ['R-001']);
  assert.deepEqual(await listRecords(dir, { related: 'T-001' }), []);
  const candidate = (await nextAction(dir)).tasks.find((task) => task.id === id);
  assert.equal(candidate.records.conclusions[0].resolution, 'UTF-8');
  const started = await startTask(dir, id, executor);
  assert.equal(started.work.records.conclusions[0].resolution, 'UTF-8');
  assert.equal((await taskShow(dir, id)).records[0].resolution, 'UTF-8');
  const context = await projectContext(dir, { role: executor.by });
  assert.equal(context.tasks.candidates[0].records.conclusions[0].resolution, 'UTF-8');
  const { stdout } = await runCli(['context', '--role', executor.by, '--dir', dir]);
  assert.match(stdout, /R-001.*UTF-8/);
});

test('named context prioritizes owned work and the live session even with a ready task', async (t) => {
  const dir = await plannedProject(t);
  const bob = { by: 'executor:bob' };
  const id = await changeTask(dir);
  await startTask(dir, 'T-001', executor);
  await withSession('bob-work', () => startTask(dir, id, bob));
  const mine = await projectContext(dir, { role: bob.by });
  assert.deepEqual(mine.tasks.candidates.map((item) => item.id), [id]);
  assert.match(mine.next.command, /finish T-002/);
  assert.match(mine.commands.blocked, /ask T-002/);
  const idle = await projectContext(dir, { role: 'executor:charlie' });
  assert.equal(idle.tasks.candidates.length, 0);
  assert.equal(idle.commands.blocked, null);
  assert.doesNotMatch(idle.next.command, /finish/);
  const more = await addTask(dir, { ...work, scope: 'other', verification: 'true' });
  await withSession('bob-other', () => startTask(dir, more.task.id, bob));
  await addTask(dir, { ...work, scope: 'more', verification: 'true' });
  const other = await withSession('bob-other', () => projectContext(dir, { role: bob.by }));
  assert.equal(other.tasks.candidates[0].id, more.task.id);
  assert.match(other.next.command, /finish T-003/);
  assert.equal(other.commands.approve, null);
  assert.equal(other.commands.request, null);
});

test('blocked G5 surfaces the evidence failure and a verification command', async (t) => {
  const dir = await plannedProject(t);
  await finish(dir, 'T-001');
  await addEvidence(dir, { taskId: 'T-001', kind: 'test', verdict: 'fail', uri: 'test2', by: 'reviewer:rita' });
  await assert.rejects(review(dir, 'T-001'), { code: 'GATE_BLOCKED' });
  const next = await nextAction(dir);
  assert.ok(next.summary.fail > 0);
  assert.match(next.reason, /EVIDENCE_FAIL/);
  const { inbox } = await projectContext(dir, { inbox: true });
  assert.equal(inbox.gate.command, 'trellis verify T-001');
  assert.deepEqual(inbox.gate.approvers, ['reviewer']);
  assert.equal(inbox.gate.blockers.items[0].code, 'EVIDENCE_FAIL');
  const { approval } = await projectContext(dir, { approval: true, limit: 1 });
  assert.equal(approval.command, 'trellis verify T-001');
  assert.deepEqual(approval.actions, []);
  assert.equal(approval.evidence.failing, 1);
  assert.equal(approval.evidence.items[0].producedBy, 'reviewer:rita');
  assert.equal(approval.evidence.items[0].verdict, 'fail');
  assert.doesNotMatch(JSON.stringify(approval), /test2/);
  assert.equal(approval.evidence.truncated, true);
  assert.equal((await projectContext(dir, { approval: true, limit: 0 })).approval.evidence.items.length, 2);
  assert.equal(inbox.checks.items.some((item) => item.code === 'EVIDENCE_FAIL'), false);
  for (const data of [await projectStatus(dir), await projectContext(dir, { role: 'reviewer' })]) {
    assert.equal(data.next.command, 'trellis verify T-001');
    assert.ok(data.checks.blocking.some((item) => item.code === 'EVIDENCE_FAIL' && item.task === 'T-001'));
  }
  const context = await projectContext(dir, { role: 'reviewer' });
  assert.equal(context.commands.approve, null);
  assert.equal(context.commands.request, null);
  for (const command of ['next', 'status', 'context', 'brief']) {
    const { stdout } = await runCli([command, '--dir', dir]);
    assert.match(stdout, /trellis verify T-001/);
    assert.doesNotMatch(stdout, /--approve/);
  }
});

test('a reviewed task card never points at another task review', async (t) => {
  const dir = await plannedProject(t);
  const id = await changeTask(dir);
  await finish(dir, 'T-001');
  await finish(dir, id);
  await review(dir, 'T-001');
  const shown = await taskShow(dir, 'T-001', { context: true });
  assert.equal(shown.gate.task, 'T-001');
  assert.equal(shown.gate.status, 'passed');
  assert.equal(shown.claimCommand, null);
  assert.equal((await nextAction(dir)).gate.task, id);
});

test('dangling record references and canceled decision work are visible warnings', async (t) => {
  const dir = await plannedProject(t);
  await addRecord(dir, { kind: 'decision', global: true, text: 'CSV?', by: work.by });
  await resolveRecord(dir, 'R-001', { by: 'human:alice', resolution: 'yes', followUp: 'required' });
  const id = await changeTask(dir, 'RECORD#R-001,RECORD#R-999,ROADMAP#M1/exit-1');
  assert.ok((await runChecks(dir)).checks.some((item) => item.code === 'TASK_RECORD_UNKNOWN' && item.severity === 'warn'));
  await cancelTask(dir, id, { by: work.by, reason: 'deferred' });
  await finish(dir, 'T-001');
  await review(dir, 'T-001');
  const result = await approveGate(dir, 'G6', verifier);
  assert.ok(result.checks.some((item) => item.code === 'DECISION_FOLLOW_UP_CANCELED' && item.severity === 'warn'));
  const { inbox } = await projectContext(dir, { inbox: true });
  assert.equal(inbox.followUps.items[0].code, 'DECISION_FOLLOW_UP_CANCELED');
  assert.equal(inbox.followUps.items[0].blocksG6, false);
});

test('inbox reports G6 record blockers until the human closes the decision', async (t) => {
  const dir = await plannedProject(t);
  await finish(dir, 'T-001');
  await review(dir, 'T-001');
  await addRecord(dir, { kind: 'decision', text: 'Proceed?', global: true, by: work.by });
  const read = async () => (await projectContext(dir, { inbox: true, role: 'human' })).inbox;
  const pending = await read();
  assert.equal(pending.gate.id, 'G6');
  assert.equal(pending.gate.blocked, true);
  assert.equal(pending.gate.command, 'trellis record show R-001');
  assert.equal(pending.gate.blockers.items[0].record, 'R-001');
  const card = async () => (await projectContext(dir, { approval: true, role: 'human' })).approval;
  const blocked = await card();
  assert.deepEqual(blocked.actions, []);
  assert.equal(blocked.blockers.items[0].command, 'trellis record show R-001');
  assert.equal(blocked.tasks.done, 1);
  assert.equal(blocked.evidence.passing, 1);
  await resolveRecord(dir, 'R-001', { by: 'human:alice', resolution: 'Proceed', followUp: 'none' });
  const done = await read();
  assert.equal(done.decisions.total + done.followUps.total, 0);
  assert.equal(done.gate.command, 'trellis gate G6 --approve --by human:<name>');
  const ready = await card();
  assert.deepEqual(ready.actions.map((item) => item.role), ['verifier', 'human']);
  assert.equal(ready.command, done.gate.command);
  await approveGate(dir, 'G6', verifier);
  const release = await card();
  assert.equal(release.id, 'G7');
  assert.equal(release.integration.approvedBy, verifier.by);
  assert.equal(release.integration.evidence.passing, 1);
  assert.equal(release.evidence, null);
});
