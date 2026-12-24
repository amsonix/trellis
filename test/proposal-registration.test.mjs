import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';
import { listChanges } from '../src/core/changes.mjs';
import { acquireLease, approveGate, addChange, addEvidence, addRecord, archiveChange, releaseLease, resolveRecord, retractEvidence, waiveGate } from '../src/core/mutations.mjs';
import { projectContext, registerProposal } from '../src/index.mjs';
import { appendTaskRows, parseTasks, updateTaskFields, updateTaskStatus } from '../src/core/tasks.mjs';
import { renderProposal } from '../src/core/text.mjs';
import { runCli } from './cli-inproc.mjs';
import { cleanup, makeProject, read, replace, write } from './helpers.mjs';

const by = 'coordinator:kim';
const drafts = [
  { title: 'Export', scope: 'reports/api', exit: 1, acceptance: 'CSV', verification: 'node --test', dependsOn: ['T-001'] },
  { title: 'Download', scope: 'reports/ui', exit: 2, acceptance: 'ZIP', verification: 'npm test', dependsOn: ['P1'] }
];

async function fixture(t, { hash = false, plan = true, createChange = true, requirement = 'Export reports', rows = drafts } = {}) {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  if (hash) await replace(dir, '.trellis/state.json', '"taskIdMode": "seq"', '"taskIdMode": "hash"');
  if (plan) {
    for (const [gate, actor] of [['G0', 'human:a'], ['G1', 'architect:b'], ['G2', 'architect:b'], ['G3', 'human:a'], ['G4', by]]) {
      await approveGate(dir, gate, { by: actor });
    }
  }
  const run = (...args) => runCli([...args, '--dir', dir, '--json']);
  const context = await run('context', '--requirement', requirement, '--proposal', '--milestone', 'M1', '--draft-tasks', JSON.stringify(rows));
  assert.equal(context.code, 0, context.stdout);
  const proposal = JSON.parse(context.stdout).data.intake.proposal;
  await write(dir, 'draft.json', context.stdout);
  const file = dir + '/draft.json';
  const recorded = await run('record', 'add', '--from-proposal', file, '--by', by);
  assert.equal(recorded.code, 0, recorded.stdout);
  const decision = JSON.parse(recorded.stdout).data;
  assert.equal(decision.text, proposal.text);
  assert.equal(decision.status, 'open');
  const confirm = (followUp = 'required') => resolveRecord(dir, decision.id, { by: 'human:a', resolution: 'Reviewed', followUp });
  const change = createChange ? await addChange(dir, { by, title: 'Reports', scope: 'reports', acceptance: 'ZIP of CSV files' }) : null;
  const register = ({ recordId = decision.id, changeId = change?.id ?? 'new', extra = [] } = {}) =>
    run('task', 'add', '--from-proposal', file, '--by', by, '--decision', recordId, '--change', changeId, ...extra);
  return { dir, run, decision, change, proposal, confirm, register };
}

async function progress(run, target) {
  const result = await run('proposal', 'status', target);
  assert.equal(result.code, 0, result.stdout);
  const data = JSON.parse(result.stdout).data;
  assert.equal(data.target, target);
  return data.proposals;
}

test('proposal status distinguishes review, registration, partial evidence, G5 and canceled work', async (t) => {
  const rows = [{ ...drafts[0], acceptance: 'A1: CSV; A2: BOM' }, drafts[1]];
  const { dir, run, confirm, register } = await fixture(t, { rows });
  const status = async () => (await progress(run, 'R-001'))[0];
  assert.equal((await progress(run, 'M1'))[0].status, 'awaiting_decision');
  assert.deepEqual(await progress(run, 'T-001'), []);
  await confirm();
  assert.equal((await status()).status, 'awaiting_registration');
  assert.equal((await register()).code, 0);
  assert.equal((await status()).status, 'planned');
  const evidence = { taskId: 'T-002', by: 'executor:b', kind: 'test', uri: 'test.csv', verdict: 'pass' };
  await addEvidence(dir, { ...evidence, proves: 'A1' });
  const pass = await addEvidence(dir, { ...evidence, proves: 'A2' });
  await retractEvidence(dir, pass.id, { by: 'reviewer:c', reason: 'wrong file' });
  await updateTaskStatus(dir, 'T-002', 'done');
  await updateTaskStatus(dir, 'T-003', 'canceled');
  const partial = await status();
  assert.deepEqual(partial.progress, { done: 1, total: 1, canceled: 1, verified: 0, covered: 1, criteria: 2 });
  assert.equal(partial.tasks[0].coverage.items[1].covered, false);
  assert.equal(partial.next.command, 'trellis verify T-002');
  assert.deepEqual(partial.pendingReviews, []);
  await addEvidence(dir, { ...evidence, proves: 'A2' });
  const ready = await status();
  assert.equal(ready.status, 'awaiting_review');
  assert.deepEqual(ready.pendingReviews, ['T-002']);
  assert.equal(ready.progress.verified, 1);
  await approveGate(dir, 'G5', { by: 'reviewer:c', taskId: 'T-002' });
  assert.equal((await status()).status, 'tasks_complete');
  await addEvidence(dir, { ...evidence, verdict: 'fail' });
  assert.equal((await status()).progress.verified, 0);
  await updateTaskStatus(dir, 'T-002', 'canceled');
  assert.equal((await status()).status, 'canceled');
  assert.equal((await status()).issues[0].code, 'DECISION_FOLLOW_UP_CANCELED');
});

test('reverse lookup respects inherited Source, keeps same-text decisions distinct and isolates shared changes', async (t) => {
  const { dir, run, confirm, register, proposal } = await fixture(t);
  await confirm();
  assert.equal((await register()).code, 0);
  const other = await addRecord(dir, { by, proposal });
  await resolveRecord(dir, other.id, { by: 'human:a', resolution: 'Separate work', followUp: 'required' });
  const { tasks } = await parseTasks(dir);
  await appendTaskRows(dir, [
    { ...tasks[1], id: 'T-004', source: null, parent: 'T-002' },
    { ...tasks[1], id: 'T-005', source: 'RECORD#R-002,CHANGE#C-001', parent: 'T-002' }
  ]);
  const gap = await addRecord(dir, { by, kind: 'gap', fromTask: 'T-004', text: 'Check T-005 too', severity: 'high' });
  const both = await progress(run, 'C-001');
  assert.equal(both.length, 2);
  assert.deepEqual(both[0].tasks.map((task) => task.id), ['T-002', 'T-003', 'T-004']);
  assert.deepEqual(both[0].issues.map((issue) => issue.record), [gap.id]);
  assert.equal(both[1].issues.length, 0);
  assert.deepEqual(await progress(run, 'M1'), both);
  assert.deepEqual(await progress(run, 'T-004'), [both[0]]);
  assert.deepEqual(await progress(run, 'T-005'), [both[1]]);
  for (const args of [[], ['R-001', 'M1'], ['R-001x'], ['R-001', '--edits', '{}']]) {
    assert.equal((await run('proposal', 'status', ...args)).code, 2);
  }
  for (const id of ['R-999', 'T-999', 'M999', 'C-999']) assert.equal((await run('proposal', 'status', id)).code, 3);
});

test('impact follows downstream dependencies across proposals and keeps containment separate', async (t) => {
  const { dir, run, confirm, register } = await fixture(t);
  await confirm();
  assert.equal((await register()).code, 0);
  const { tasks } = await parseTasks(dir);
  const extra = { ...tasks[2], source: 'ROADMAP#M1,CHANGE#C-001', dependsOn: [] };
  await appendTaskRows(dir, [
    { ...extra, id: 'T-004', dependsOn: ['T-003'] },
    { ...extra, id: 'T-005', parent: 'T-002' },
    { ...extra, id: 'T-006', dependsOn: ['T-002'], status: 'canceled' },
    { ...extra, id: 'T-007', dependsOn: ['T-006'] },
    { ...extra, id: 'T-008' },
    { ...extra, id: 'T-009', source: null, parent: 'T-003' }
  ]);
  const args = ['proposal', 'impact', 'R-001', '--requirement', 'Keep CSV and add Excel'];
  const impact = async (scope) => {
    const result = await run(...args, '--scope', scope);
    assert.equal(result.code, 0, result.stdout);
    return JSON.parse(result.stdout).data.proposals[0];
  };
  const api = await impact('reports/api/file');
  assert.ok(api.tasks.every((task) => !task.review));
  assert.match(api.next.command, /proposal extend R-001/);
  assert.deepEqual(api.tasks.map((task) => task.id).sort(), ['T-002', 'T-003', 'T-004', 'T-005', 'T-009']);
  const byId = new Map(api.tasks.map((task) => [task.id, task]));
  assert.ok(byId.get('T-002').textMatch);
  assert.deepEqual(byId.get('T-003').reasons, ['dependsOn:T-002']);
  assert.deepEqual(byId.get('T-004').reasons, ['dependsOn:T-003']);
  assert.deepEqual(byId.get('T-005').reasons, ['childOf:T-002']);
  assert.equal(byId.get('T-005').linked, false);
  assert.deepEqual(byId.get('T-005').exits, []);
  assert.equal(byId.get('T-009').linked, true);
  assert.equal(byId.get('T-009').exits[0].index, 2);
  const ui = await impact('reports/ui');
  assert.deepEqual(ui.otherTasks, ['T-002']);
  assert.ok(ui.tasks.find((task) => task.id === 'T-003').reasons.includes('parentOf:T-009'));
  const miss = await impact('reports/other');
  assert.deepEqual(miss.tasks, []);
  assert.deepEqual(miss.otherTasks, ['T-002', 'T-003', 'T-009']);
  assert.match(miss.next.reason, /scope/i);
  for (const invalid of [[], ['R-001'], ['R-001', '--requirement', ' '],
    ['R-001', '--requirement', 'x', '--scope', '../bad']]) {
    assert.equal((await run('proposal', 'impact', ...invalid)).code, 2);
  }
});

test('impact distinguishes current coverage and conditional G5 and G6 changes', async (t) => {
  const rows = [{ ...drafts[0], acceptance: 'A1: CSV; A2: BOM' }];
  const { dir, run, confirm, register } = await fixture(t, { rows });
  await confirm();
  assert.equal((await register()).code, 0);
  for (const taskId of ['T-001', 'T-002']) {
    const evidence = { taskId, by: 'executor:b', kind: 'test', uri: 'test.csv', verdict: 'pass' };
    await addEvidence(dir, taskId === 'T-002' ? { ...evidence, proves: 'A1,A2' } : evidence);
    await updateTaskStatus(dir, taskId, 'done');
    await approveGate(dir, 'G5', { by: 'reviewer:c', taskId });
  }
  await approveGate(dir, 'G6', { by: 'verifier:d' });
  const args = ['proposal', 'impact', 'T-002', '--requirement', 'Keep CSV and add Excel'];
  const result = await run(...args);
  assert.equal(result.code, 0, result.stdout);
  const { proposals: [report], gateImpact, projectGates } = JSON.parse(result.stdout).data;
  assert.deepEqual(gateImpact.ifRoadmapStructureChanges, ['G3', 'G4']);
  assert.deepEqual(gateImpact.ifChangeTaskAdded, ['G6']);
  assert.equal(projectGates[0].stale, false);
  assert.deepEqual(report.ifReopenedClearsG5, ['T-002']);
  assert.equal(report.passesToReview, 1);
  const [task] = report.tasks;
  assert.deepEqual(task.ifStructureChanges, ['G6']);
  assert.deepEqual(task.ifTextChanges, { drift: ['G6'], stale: [] });
  assert.deepEqual(task.coverage.items[0].evidence, [task.evidence[0].id]);
  assert.equal(task.review.action, 'keep');
  assert.deepEqual(task.review.uncovered, []);
  assert.equal(task.review.verifyCommand, 'trellis verify T-002');
  assert.equal(task.review.reopenPreview, 'trellis task report T-002 --state todo --by "coordinator:<name>" --note "<unmet original criterion>" --dry-run');
  assert.deepEqual(report.reviewPlan, {
    keep: ['T-002'], reverify: [], regression: [], checkContext: [],
    reopenCandidates: ['T-002'], draftCommand: report.next.command,
    confirmation: report.next.confirmation
  });
  assert.match(gateImpact.ifTaskReopened, /unfinished work/);
  assert.equal(task.exits.length, 1);
  assert.equal(task.exits[0].index, 1);
  const human = await runCli([...args, '--dir', dir]);
  assert.match(human.stdout, /A1: CSV/);
  assert.match(human.stdout, /M1\/exit-1/);
  assert.match(human.stdout, /G5.*T-002/);
  assert.match(human.stdout, /G6/);
  assert.match(human.stdout, /confirm/i);
  assert.match(human.stdout, /Keep.*acceptance/);
  assert.match(human.stdout, /trellis verify T-002/);
  assert.ok(human.stdout.includes(task.review.reopenPreview));
  const reopen = ['task', 'report', 'T-002', '--state', 'todo', '--by', by, '--note', 'BOM missing'];
  const preview = await run(...reopen, '--dry-run');
  assert.equal(preview.code, 0, preview.stdout);
  assert.deepEqual(JSON.parse((await run(...args)).stdout).data, JSON.parse(result.stdout).data);
  await updateTaskFields(dir, 'T-002', { acceptance: 'A1: CSV; A2: BOM; A3: Excel' });
  const edited = JSON.parse((await run(...args)).stdout).data;
  assert.equal(edited.projectGates[0].drift, true);
  assert.equal(edited.projectGates[0].stale, false);
  assert.equal(edited.proposals[0].tasks[0].coverage.items[2].covered, false);
  assert.equal(edited.proposals[0].tasks[0].review.action, 'reverify');
  assert.deepEqual(edited.proposals[0].tasks[0].review.uncovered, ['A3']);
  assert.equal((await run(...reopen)).code, 0);
  const reopened = JSON.parse((await run(...args)).stdout).data;
  assert.equal(reopened.projectGates[0].stale, false);
  assert.equal(reopened.gateImpact.ifTaskReopened, undefined);
  assert.equal(reopened.proposals[0].tasks[0].review, undefined);
  assert.equal(reopened.proposals[0].tasks[0].g5, 'pending');
  assert.deepEqual(reopened.proposals[0].tasks[0].evidence, task.evidence);
  await updateTaskFields(dir, 'T-002', { scope: 'reports' });
  const expanded = JSON.parse((await run(...args)).stdout).data;
  assert.deepEqual(expanded.gateImpact.alreadyStale, ['G6']);
  assert.deepEqual(expanded.gateImpact.ifChangeTaskAdded, []);
  assert.deepEqual(expanded.proposals[0].tasks[0].ifStructureChanges, []);
});

test('impact separates regression and context checks from reopening a completed request', async (t) => {
  const { dir, run } = await registeredReports(t);
  const { tasks } = await parseTasks(dir);
  const extra = { ...tasks[2], source: 'ROADMAP#M1,CHANGE#C-001', dependsOn: [] };
  await appendTaskRows(dir, [
    { ...extra, id: 'T-004', dependsOn: ['T-003'] },
    { ...extra, id: 'T-005', parent: 'T-002' }
  ]);
  for (const taskId of ['T-002', 'T-003', 'T-004', 'T-005']) {
    await addEvidence(dir, { taskId, by: 'executor:b', kind: 'test', uri: 'test.csv', verdict: 'pass' });
    await updateTaskStatus(dir, taskId, 'done');
  }
  const args = ['proposal', 'impact', 'R-001', '--requirement', 'Change ZIP', '--scope', 'reports/api'];
  const report = JSON.parse((await run(...args)).stdout).data.proposals[0];
  const reviews = new Map(report.tasks.map((task) => [task.id, task.review]));
  assert.equal(reviews.get('T-002').action, 'keep');
  assert.equal(reviews.get('T-003').action, 'regression');
  assert.equal(reviews.get('T-004').action, 'regression');
  assert.equal(reviews.get('T-005').action, 'check_context');
  for (const id of ['T-003', 'T-004', 'T-005']) assert.equal(reviews.get(id).reopenPreview, undefined);
  assert.deepEqual(report.reviewPlan.keep, ['T-002']);
  assert.deepEqual(report.reviewPlan.reverify, []);
  assert.deepEqual(report.reviewPlan.regression, ['T-003', 'T-004']);
  assert.deepEqual(report.reviewPlan.checkContext, ['T-005']);
  assert.deepEqual(report.reviewPlan.reopenCandidates, ['T-002']);
});

test('impact handles stale, failed and retracted evidence without assuming a product defect', async (t) => {
  const { dir, run } = await registeredReports(t);
  const git = promisify(execFile);
  const commit = (message) => git('git', ['-C', dir, '-c', 'user.email=a@b', '-c', 'user.name=a', 'commit', '--allow-empty', '-qm', message]);
  await git('git', ['-C', dir, 'init', '-q']);
  await commit('init');
  const args = ['proposal', 'impact', 'R-001', '--requirement', 'Change CSV'];
  const task = async () => JSON.parse((await run(...args)).stdout).data.proposals[0].tasks[0];
  const evidence = { taskId: 'T-002', by: 'executor:b', kind: 'test', uri: 'test.csv', verdict: 'pass' };
  await updateTaskStatus(dir, 'T-002', 'done');
  assert.equal((await task()).review.action, 'reverify');
  const old = await addEvidence(dir, evidence);
  await commit('new tree');
  const stale = await task();
  assert.deepEqual(stale.stale, [old.id]);
  assert.equal(stale.review.action, 'reverify');
  assert.match(stale.review.reason, /current tree/);
  await addEvidence(dir, evidence);
  const failure = await addEvidence(dir, { ...evidence, verdict: 'fail' });
  const failed = await task();
  assert.equal(failed.review.action, 'reverify');
  assert.match(failed.review.reason, /failing evidence/i);
  await retractEvidence(dir, failure.id, { by: 'reviewer:c', reason: 'Wrong file' });
  assert.equal((await task()).review.action, 'keep');
});

test('impact distinguishes an active integration waiver from the G5 waiver cleared on reopen', async (t) => {
  const { dir, run } = await registeredReports(t);
  await updateTaskStatus(dir, 'T-002', 'done');
  const waiver = { by: 'human:a', reason: 'Review separately' };
  await waiveGate(dir, 'G5', { ...waiver, taskId: 'T-002' });
  await waiveGate(dir, 'G6', waiver);
  const result = await run('proposal', 'impact', 'R-001', '--requirement', 'Change CSV');
  const { proposals, gateImpact } = JSON.parse(result.stdout).data;
  assert.deepEqual(proposals[0].ifReopenedClearsG5, ['T-002']);
  assert.match(gateImpact.ifTaskReopened, /active G6 waiver/);
  assert.deepEqual(gateImpact.ifChangeTaskAdded, []);
});

async function registeredReports(t) {
  const project = await fixture(t);
  await project.confirm();
  assert.equal((await project.register()).code, 0);
  const extend = (edits, ...args) => project.run('proposal', 'extend', 'R-001', '--requirement', 'Keep CSV and add Excel',
    '--edits', JSON.stringify(edits), ...args);
  const apply = () => project.run('task', 'add', '--from-decision', 'R-002', '--change', 'new', '--by', by);
  return { ...project, extend, apply };
}

test('extend keeps CSV, edits the download task and registers Excel once after fresh review', async (t) => {
  const { dir, run, extend, apply } = await registeredReports(t);
  const extra = { ...drafts[0], title: 'Excel', scope: 'reports/excel', acceptance: 'XLSX', dependsOn: ['T-002'] };
  const result = await extend({ 'T-003': { acceptance: 'ZIP with CSV and XLSX', dependsOn: ['T-002', 'P1'] } },
    '--draft-tasks', JSON.stringify([extra]));
  assert.equal(result.code, 0, result.stdout);
  const { proposal } = JSON.parse(result.stdout).data.intake;
  assert.deepEqual(proposal.extension.keep, ['T-002']);
  assert.match(proposal.text, /Update T-003/);
  assert.match(proposal.text, /ZIP with CSV and XLSX/);
  assert.match(proposal.text, /Keep: T-002/);
  const before = (await parseTasks(dir)).tasks;
  const decision = await addRecord(dir, { by, proposal });
  assert.equal((await progress(run, 'R-001'))[0].status, 'awaiting_decision');
  const diff = JSON.parse((await run('proposal', 'diff', 'R-001', decision.id)).stdout).data;
  assert.equal(diff.comparedBy, 'extension');
  assert.deepEqual(diff.changes.map(({ key, newKey }) => [key, newKey]), [['T-003', 'T-003'], ['P1', 'P1']]);
  assert.deepEqual(diff.changes[0].fields.acceptance, { before: 'ZIP', after: 'ZIP with CSV and XLSX' });
  const reverse = JSON.parse((await run('proposal', 'diff', decision.id, 'R-001')).stdout).data;
  assert.equal(reverse.changes[1].newKey, null);
  assert.equal((await run('proposal', 'revise', decision.id, '--edits', '{}')).code, 2);
  assert.equal(JSON.parse((await apply()).stdout).error.code, 'PROPOSAL_UNCONFIRMED');
  assert.deepEqual((await parseTasks(dir)).tasks, before);
  await resolveRecord(dir, decision.id, { by: 'human:a', resolution: 'Accept incremental split', followUp: 'required' });
  assert.equal((await progress(run, decision.id))[0].status, 'awaiting_registration');
  const registered = await apply();
  assert.equal(registered.code, 0, registered.stdout);
  const data = JSON.parse(registered.stdout).data;
  assert.deepEqual(data.ids, { P1: 'T-004' });
  assert.equal(data.count, 1);
  assert.deepEqual(data.updated.map((task) => task.id), ['T-003']);
  const { tasks } = await parseTasks(dir);
  assert.deepEqual(tasks[1], before[1]);
  assert.equal(tasks[2].acceptance, 'ZIP with CSV and XLSX');
  assert.deepEqual(tasks[2].dependsOn, ['T-002', 'T-004']);
  assert.equal(tasks[3].title, 'Excel');
  for (const task of tasks.slice(2)) {
    assert.match(task.source, /RECORD#R-001/);
    assert.match(task.source, /RECORD#R-002/);
    assert.match(task.source, /CHANGE#C-002/);
  }
  assert.match(tasks[2].source, /CHANGE#C-001/);
  const show = JSON.parse((await run('task', 'show', 'T-003')).stdout).data;
  assert.equal(show.change.id, 'C-001');
  assert.deepEqual(show.changes.map((change) => change.id), ['C-001', 'C-002']);
  assert.equal(JSON.parse((await apply()).stdout).error.code, 'PROPOSAL_ALREADY_LINKED');
  assert.equal((await listChanges(dir)).length, 2);
  const status = await progress(run, decision.id);
  assert.deepEqual(status, await progress(run, 'R-001'));
  assert.deepEqual(status[0].history.map((row) => row.id), ['R-001', 'R-002']);
  assert.deepEqual(status[0].history[0].supersededBy, []);
  assert.equal(status[0].progress.total, 3);
});

test('extend requires registered work and rejects cycles through existing or new tasks before review', async (t) => {
  const { dir, confirm, register, run } = await fixture(t);
  await confirm();
  const args = ['proposal', 'extend', 'R-001', '--requirement', 'Export more'];
  assert.equal(JSON.parse((await run(...args)).stdout).error.code, 'PROPOSAL_UNCONFIRMED');
  assert.equal((await register()).code, 0);
  for (const dependency of ['T-003', 'P1']) {
    const edits = { 'T-002': { dependsOn: [dependency] } };
    const result = await run(...args, '--edits', JSON.stringify(edits), '--draft-tasks',
      JSON.stringify([{ ...drafts[0], dependsOn: ['T-003'] }]));
    assert.equal(result.code, 2);
    assert.match(result.stdout, /cycle/);
  }
  for (const patch of [{}, null, { 'T-002': { dependsOn: ['T-002'] } }, { 'T-002': { acceptance: 'A1: x; A1: y' } }]) {
    assert.equal((await run(...args, '--edits', JSON.stringify(patch))).code, 2);
  }
  assert.equal((await parseTasks(dir)).tasks.length, 3);
});

test('extension registration rechecks leases, scope, exits and the combined dependency graph', async (t) => {
  const { dir, extend, apply, run } = await registeredReports(t);
  await updateTaskFields(dir, 'T-003', { dependsOn: '-' });
  const edits = { 'T-003': { acceptance: 'XLSX', dependsOn: ['P1'] } };
  const extra = { ...drafts[0], scope: 'excel', dependsOn: ['T-002'] };
  const result = await extend(edits, '--draft-tasks', JSON.stringify([extra]));
  const { proposal } = JSON.parse(result.stdout).data.intake;
  const decision = await addRecord(dir, { by, proposal });
  await resolveRecord(dir, decision.id, { by: 'human:a', resolution: 'Confirmed', followUp: 'required' });
  const before = await read(dir, '.trellis/docs/TASKS.md');
  const wrongScope = await run('task', 'add', '--from-decision', decision.id, '--change', 'C-001', '--by', by);
  assert.equal(JSON.parse(wrongScope.stdout).error.code, 'PROPOSAL_SCOPE');
  await acquireLease(dir, { taskId: 'T-003', actor: 'executor:b', domains: ['reports/ui'] });
  assert.equal(JSON.parse((await apply()).stdout).error.code, 'TASK_LEASE_HELD');
  await releaseLease(dir, 'T-003', 'executor:b');
  const exit = proposal.extension.updates[0].exits[0];
  await replace(dir, '.trellis/docs/ROADMAP.md', exit.text, 'Updated exit');
  assert.equal(JSON.parse((await apply()).stdout).error.code, 'PROPOSAL_STALE');
  await replace(dir, '.trellis/docs/ROADMAP.md', '[ ] Updated exit', `[x] ${exit.text}`);
  assert.equal(JSON.parse((await apply()).stdout).error.code, 'PROPOSAL_STALE');
  await replace(dir, '.trellis/docs/ROADMAP.md', `[x] ${exit.text}`, `[ ] ${exit.text}`);
  assert.equal(await read(dir, '.trellis/docs/TASKS.md'), before);
  await updateTaskFields(dir, 'T-002', { dependsOn: 'T-003' });
  const concurrent = await read(dir, '.trellis/docs/TASKS.md');
  const cycle = await apply();
  assert.equal(JSON.parse(cycle.stdout).error.code, 'TASK_INVALID');
  assert.match(cycle.stdout, /TASK_CYCLE/);
  assert.equal(await read(dir, '.trellis/docs/TASKS.md'), concurrent);
  assert.equal((await listChanges(dir)).length, 1);
});

test('edit-only registration restores the original board on failure and serializes retries', async (t) => {
  const { dir, extend } = await registeredReports(t);
  await replace(dir, '.trellis/docs/TASKS.md', '| Download |', '| Download \\| page |');
  const result = await extend({ 'T-003': { dependsOn: [] } });
  const { proposal } = JSON.parse(result.stdout).data.intake;
  const decision = await addRecord(dir, { by, proposal });
  await resolveRecord(dir, decision.id, { by: 'human:a', resolution: 'Clear dependency', followUp: 'required' });
  const submit = () => registerProposal(dir, undefined, { fromDecision: decision.id, change: 'new', by });
  const snapshot = () => Promise.all(['changes.jsonl', 'audit.jsonl', 'docs/TASKS.md', 'state.json']
    .map((file) => read(dir, '.trellis/' + file)));
  const before = await snapshot();
  const rename = fs.rename;
  const mock = t.mock.method(fs, 'rename', async (from, to) => {
    if (to === path.join(dir, '.trellis', 'state.json')) throw new Error('simulated state write failure');
    return rename(from, to);
  });
  await assert.rejects(submit(), /simulated state write failure/);
  mock.mock.restore();
  assert.deepEqual(await snapshot(), before);
  const results = await Promise.allSettled([submit(), submit()]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal(results.find((result) => result.status === 'rejected').reason.code, 'PROPOSAL_ALREADY_LINKED');
  const { tasks } = await parseTasks(dir);
  assert.equal(tasks[2].title, 'Download | page');
  assert.deepEqual(tasks[2].dependsOn, []);
  assert.equal((await listChanges(dir)).length, 2);
  assert.match(await read(dir, '.trellis/audit.jsonl'), /task.edited.*T-003.*R-002/);
});

test('edit-only extensions bind the reviewed board, reject foreign work, and leave stale tasks intact', async (t) => {
  const { dir, extend, apply, run } = await registeredReports(t);
  for (const edits of [{ 'T-001': { acceptance: 'foreign' } }, { 'T-003': { status: 'done' } },
    { 'T-003': { dependsOn: ['P1'] } }, { 'T-003': { acceptance: 'ZIP' } }]) {
    assert.notEqual((await extend(edits)).code, 0);
  }
  const result = await extend({ 'T-003': { verification: 'npm test -- download' } });
  assert.equal(result.code, 0, result.stdout);
  const { proposal } = JSON.parse(result.stdout).data.intake;
  assert.deepEqual(proposal.tasks, []);
  const tampered = structuredClone(proposal);
  tampered.extension.updates[0].fields.verification = 'true';
  await assert.rejects(addRecord(dir, { by, proposal: tampered }), /differ from the review text/);
  const decision = await addRecord(dir, { by, proposal });
  await resolveRecord(dir, decision.id, { by: 'human:a', resolution: 'Confirmed', followUp: 'required' });
  await updateTaskFields(dir, 'T-003', { acceptance: 'Concurrent edit' });
  assert.equal(JSON.parse((await apply()).stdout).error.code, 'PROPOSAL_STALE');
  assert.equal((await listChanges(dir)).length, 1);
  await updateTaskFields(dir, 'T-003', { acceptance: 'ZIP' });
  const registered = await run('task', 'add', '--from-decision', decision.id, '--change', 'C-001', '--by', by);
  assert.equal(registered.code, 0, registered.stdout);
  assert.equal(JSON.parse(registered.stdout).data.count, 0);
  assert.equal((await parseTasks(dir)).tasks[2].verification, 'npm test -- download');
  await updateTaskStatus(dir, 'T-003', 'done');
  assert.notEqual((await extend({ 'T-003': { acceptance: 'Rewrite done' } })).code, 0);
});

test('a decision recovers the reviewed draft after file loss, including history, diff and registration', async (t) => {
  const { dir, proposal, run, confirm } = await fixture(t, { createChange: false });
  await fs.unlink(path.join(dir, 'draft.json'));
  const readData = async (...args) => {
    const result = await run(...args);
    assert.equal(result.code, 0, result.stdout);
    return JSON.parse(result.stdout).data;
  };
  const show = await readData('proposal', 'show', 'R-001');
  assert.deepEqual(show.proposal, proposal);
  assert.equal(show.status, 'open');
  assert.deepEqual((await readData('proposal', 'diff', 'R-001', 'R-001')).changes, []);
  assert.equal((await run('proposal', 'revise', 'R-001', '--reconcile')).code, 2);
  assert.equal((await run('proposal', 'show', 'R-001', '--edits', '{}')).code, 2);
  const card = (await readData('context', '--inbox')).inbox.decisions.items[0];
  assert.equal(card.commands.proposal, 'trellis proposal show R-001');
  assert.equal(card.commands.status, 'trellis proposal status R-001');
  assert.equal(card.proposal, undefined);
  const register = (id, ...extra) => run('task', 'add', '--from-decision', id, '--change', 'new', '--by', by, ...extra);
  assert.equal(JSON.parse((await register('R-001')).stdout).error.code, 'PROPOSAL_UNCONFIRMED');
  await confirm();
  const revised = await readData('proposal', 'revise', 'R-001', '--edits', '{"P1":{"acceptance":"CSV with header"},"P2":null}');
  assert.equal(revised.intake.proposal.revision.bases[0].decision, 'R-001');
  await write(dir, 'new.json', JSON.stringify(revised));
  const updated = await readData('record', 'add', '--from-proposal', path.join(dir, 'new.json'), '--by', by);
  await fs.unlink(path.join(dir, 'new.json'));
  assert.equal(updated.id, 'R-002');
  assert.equal(updated.proposal, undefined);
  await resolveRecord(dir, updated.id, { by: 'human:a', resolution: 'Only CSV', followUp: 'required' });
  const latest = await readData('proposal', 'show', updated.id);
  assert.equal(latest.resolution, 'Only CSV');
  assert.deepEqual(latest.history.map((item) => item.id), ['R-001', 'R-002']);
  assert.deepEqual((await readData('proposal', 'show', 'R-001')).history, latest.history);
  assert.deepEqual(latest.proposal, revised.intake.proposal);
  const diff = await readData('proposal', 'diff', 'R-001', 'R-002');
  assert.deepEqual(diff.changes[0].fields.acceptance, { before: 'CSV', after: 'CSV with header' });
  assert.equal(diff.changes[1].fields.title.after, null);
  const plain = await runCli(['proposal', 'diff', 'R-001', 'R-002', '--dir', dir]);
  assert.match(plain.stdout, /CSV -> CSV with header/);
  assert.match(plain.stdout, /P2.*removed/);
  for (const args of [['--force'], ['--decision', 'R-001'], ['--from-proposal', 'x'], ['--scope', 'other']]) {
    assert.equal((await register('R-002', ...args)).code, 2);
  }
  assert.equal(JSON.parse((await register('R-001')).stdout).error.code, 'PROPOSAL_SUPERSEDED');
  assert.deepEqual(await listChanges(dir), []);
  const result = JSON.parse((await register('R-002')).stdout).data;
  assert.equal(result.count, 1);
  assert.equal(result.tasks[0].acceptance, 'CSV with header');
  const family = await progress(run, 'R-001');
  assert.equal(family.length, 1);
  assert.deepEqual(family[0].history.map((item) => item.resolution), ['Reviewed', 'Only CSV']);
  assert.deepEqual(family[0].history[0].supersededBy, ['R-002']);
  for (const id of ['R-002', 'T-002', 'C-001', 'M1']) assert.deepEqual(await progress(run, id), family);
  const panel = await runCli(['proposal', 'status', 'T-002', '--dir', dir]);
  assert.match(panel.stdout, /Export reports[\s\S]*R-002[\s\S]*C-001[\s\S]*T-002[\s\S]*trellis next/);
  assert.equal(JSON.parse((await register('R-002')).stdout).error.code, 'PROPOSAL_ALREADY_LINKED');
});

test('text-only records keep their file path and damaged snapshots cannot become tasks', async (t) => {
  const { dir, proposal, run, confirm } = await fixture(t, { createChange: false });
  const legacy = await addRecord(dir, { by, global: true, kind: 'decision', text: proposal.text });
  const shown = await run('proposal', 'show', 'R-001');
  await write(dir, 'restored.json', shown.stdout);
  const copy = await run('record', 'add', '--from-proposal', path.join(dir, 'restored.json'), '--by', by);
  assert.equal(copy.code, 0, copy.stdout);
  const copyId = JSON.parse(copy.stdout).data.id;
  const duplicate = JSON.parse((await run('proposal', 'show', copyId)).stdout).data;
  assert.deepEqual(duplicate.history.map((item) => item.id), [copyId]);
  const diff = JSON.parse((await run('proposal', 'diff', 'R-001', copyId)).stdout).data;
  assert.equal(diff.comparedBy, 'key');
  assert.deepEqual(diff.changes, []);
  await resolveRecord(dir, legacy.id, { by: 'human:a', resolution: 'Use file', followUp: 'required' });
  const register = (id) => run('task', 'add', '--from-decision', id, '--change', 'new', '--by', by);
  assert.equal(JSON.parse((await register(legacy.id)).stdout).error.code, 'PROPOSAL_NOT_STORED');
  assert.equal((await run('record', 'show', legacy.id)).code, 0);
  await confirm();
  const file = '.trellis/records.jsonl';
  const events = (await read(dir, file)).trim().split('\n').map(JSON.parse);
  assert.equal(events[0].proposal.text, undefined);
  assert.equal(events[0].proposal.intake, undefined);
  events[0].proposal.proposal = proposal;
  events[0].proposal.tasks[0].acceptance = 'Unreviewed';
  await write(dir, file, events.map((event) => JSON.stringify(event)).join('\n') + '\n');
  assert.equal(JSON.parse((await register('R-001')).stdout).error.code, 'PROPOSAL_STALE');
  assert.equal((await run('proposal', 'show', 'R-001')).code, 3);
  assert.equal(JSON.parse((await run('proposal', 'status', 'R-001')).stdout).error.code, 'PROPOSAL_STALE');
  assert.deepEqual(await progress(run, 'M0'), []);
  assert.deepEqual(await listChanges(dir), []);
  const original = await run('task', 'add', '--from-proposal', path.join(dir, 'draft.json'), '--decision', legacy.id,
    '--change', 'new', '--by', by);
  assert.equal(original.code, 0, original.stdout);
  assert.equal((await progress(run, legacy.id))[0].requirement, proposal.requirement);
  assert.deepEqual(await progress(run, legacy.id), await progress(run, 'T-002'));
});

test('revision uses original keys for edits and dependencies, then requires a fresh human decision', async (t) => {
  const rows = [...drafts, { ...drafts[1], title: 'Preview', scope: 'reports/preview', exit: 1 }];
  const { dir, run, proposal, confirm, register } = await fixture(t, { rows, createChange: false });
  await confirm();
  const preview = (edits) => run('context', '--from-proposal', dir + '/draft.json', '--edits', JSON.stringify(edits));
  assert.match((await preview({ P1: null })).stdout, /P2.*removed P1/);
  const response = await preview({ P1: null, P2: { scope: 'reports/ui/button', dependsOn: [] }, P3: { exit: 2, dependsOn: ['P2'] } });
  assert.equal(response.code, 0, response.stdout);
  const { proposal: revised, assessment } = JSON.parse(response.stdout).data.intake;
  assert.deepEqual(assessment.scope, ['reports/ui/button', 'reports/preview']);
  assert.deepEqual(revised.revision.keys, { P1: null, P2: 'P1', P3: 'P2' });
  assert.deepEqual(revised.tasks[1].dependsOn, ['P1']);
  assert.deepEqual(revised.revision.changes[2].fields.dependsOn, { before: ['P1'], after: ['P2'] });
  assert.deepEqual(revised.diff.dependencies, [{ task: 'P2', needs: 'P1', status: 'draft' }]);
  assert.equal(revised.diff.coverage.after, proposal.diff.coverage.after - 1);
  assert.match(revised.text, /P1 removed.*Export/);
  assert.match(revised.text, /reports\/ui .*-> reports\/ui\/button/);
  assert.match(revised.text, /RECORD#R-001/);
  await write(dir, 'revision.json', response.stdout);
  const file = dir + '/revision.json';
  const submit = (id) => run('task', 'add', '--from-proposal', file, '--decision', id, '--change', 'new', '--by', by);
  assert.equal(JSON.parse((await submit('R-001')).stdout).error.code, 'PROPOSAL_UNCONFIRMED');
  const recorded = await run('record', 'add', '--from-proposal', file, '--by', by);
  assert.equal(recorded.code, 0, recorded.stdout);
  const { id } = JSON.parse(recorded.stdout).data;
  assert.equal(id, 'R-002');
  const diff = async (a, b) => JSON.parse((await run('proposal', 'diff', a, b)).stdout).data;
  const forward = await diff('R-001', id);
  assert.equal(forward.comparedBy, 'revision');
  assert.equal(forward.changes[0].fields.title.after, null);
  assert.equal(forward.changes[1].key, 'P2');
  assert.equal(forward.changes[1].newKey, 'P1');
  assert.equal(forward.changes[1].fields.title, undefined);
  const reverse = await diff(id, 'R-001');
  assert.equal(reverse.changes[0].fields.title.before, null);
  assert.equal(reverse.changes[1].newKey, 'P2');
  const plain = await runCli(['proposal', 'diff', id, 'R-001', '--dir', dir]);
  assert.match(plain.stdout, /P1 added/);
  assert.match(plain.stdout, /P1 -> P2/);
  assert.equal(JSON.parse((await submit(id)).stdout).error.code, 'PROPOSAL_UNCONFIRMED');
  assert.deepEqual(await listChanges(dir), []);
  await resolveRecord(dir, id, { by: 'human:a', resolution: 'Use the smaller scope', followUp: 'required' });
  assert.equal(JSON.parse((await register()).stdout).error.code, 'PROPOSAL_SUPERSEDED');
  assert.deepEqual(await listChanges(dir), []);
  const result = await submit(id);
  assert.equal(result.code, 0, result.stdout);
  const { tasks } = JSON.parse(result.stdout).data;
  assert.equal(tasks[0].source, 'RECORD#R-002,RECORD#R-001,ROADMAP#M1/exit-2,CHANGE#C-001');
  assert.deepEqual(tasks[1].dependsOn, [tasks[0].id]);
  assert.equal(JSON.parse((await run('context', '--inbox')).stdout).data.inbox.followUps.total, 0);
  assert.equal(JSON.parse((await register()).stdout).error.code, 'PROPOSAL_ALREADY_LINKED');
});

test('revision rejects ambiguous bases, invalid edits and mixed context modes', async (t) => {
  const { dir, run, proposal } = await fixture(t);
  const args = ['context', '--from-proposal', dir + '/draft.json'];
  const patch = '{"P2":null}';
  for (const bad of ['bad json', '[]', '{}', '{"P1":null,"P2":null}', '{"P3":null}', '{"P2":3}',
    '{"P1":{"key":"P5"}}', '{"P1":{"scope":"reports/api"}}', '{"P1":{"dependsOn":["P2"]}}']) {
    assert.equal((await run(...args, '--edits', bad)).code, 2, bad);
  }
  for (const flags of [['--decision', 'R-999'], ['--requirement', 'x'], ['--approval'], ['--inbox'], ['--proposal']]) {
    assert.equal((await run(...args, '--edits', patch, ...flags)).code, 2, flags.join(' '));
  }
  assert.equal((await run('context', '--edits', patch)).code, 2);
  await assert.rejects(projectContext(dir, { fromProposal: proposal, reconcile: 'yes' }), /--reconcile is a flag/);
  assert.equal((await run(...args)).code, 2);
  await addRecord(dir, { kind: 'decision', by, global: true, text: proposal.text });
  assert.match((await run(...args, '--edits', patch)).stdout, /--decision/);
  const explicit = await run(...args, '--edits', patch, '--decision', 'R-001');
  assert.equal(explicit.code, 0, explicit.stdout);
});

test('revision follows multiple rounds, verifies decision digests and only carries required follow-ups', async (t) => {
  const { dir, run, confirm, register } = await fixture(t, { createChange: false });
  const revise = async (file, edits) => {
    const result = await run('context', '--from-proposal', dir + '/' + file, '--edits', JSON.stringify(edits));
    assert.equal(result.code, 0, result.stdout);
    return JSON.parse(result.stdout).data.intake.proposal;
  };
  const review = async (draft) => {
    const record = await addRecord(dir, { text: draft.text, kind: 'decision', global: true, by });
    await resolveRecord(dir, record.id, { by: 'human:a', resolution: 'Follow up', followUp: 'required' });
    return { by, decision: record.id, change: 'new' };
  };
  const second = await revise('draft.json', { P1: { acceptance: 'CSV with header' } });
  await review(second);
  await write(dir, 'second.json', JSON.stringify(second));
  const third = await revise('second.json', { P2: null });
  assert.deepEqual(third.revision.bases.map((item) => item.decision), ['R-002', 'R-001']);
  const options = await review(third);
  await assert.rejects(registerProposal(dir, third, options), { code: 'PROPOSAL_UNCONFIRMED' });
  await confirm('none');
  const forged = structuredClone(third);
  forged.revision.bases[0].decision = ['R-002'];
  await assert.rejects(registerProposal(dir, forged, options), { code: 'USAGE' });
  forged.revision.bases[0].decision = 'R-001';
  await assert.rejects(registerProposal(dir, forged, options), /differ from the review text/);
  forged.text = renderProposal(forged);
  await assert.rejects(registerProposal(dir, forged, await review(forged)), { code: 'PROPOSAL_STALE' });
  assert.deepEqual(await listChanges(dir), []);
  const result = await registerProposal(dir, third, options);
  assert.equal(result.tasks[0].source, 'RECORD#R-003,RECORD#R-002,ROADMAP#M1/exit-1,CHANGE#C-001');
  assert.equal(JSON.parse((await register()).stdout).error.code, 'PROPOSAL_UNCONFIRMED');
});

test('a pending revision does not supersede the base, and a linked base prevents duplicate registration', async (t) => {
  const { dir, run, confirm, register } = await fixture(t, { createChange: false });
  await confirm();
  const response = await run('context', '--from-proposal', dir + '/draft.json', '--edits', '{"P2":null}');
  const { proposal } = JSON.parse(response.stdout).data.intake;
  const pending = await addRecord(dir, { by, kind: 'decision', global: true, text: proposal.text });
  assert.equal((await register()).code, 0);
  await resolveRecord(dir, pending.id, { by: 'human:a', resolution: 'Yes', followUp: 'required' });
  await assert.rejects(registerProposal(dir, proposal, { by, decision: pending.id, change: 'new' }), { code: 'PROPOSAL_ALREADY_LINKED' });
  const later = await addRecord(dir, { by, kind: 'decision', global: true, text: proposal.text });
  await resolveRecord(dir, later.id, { by: 'human:a', resolution: 'Yes', followUp: 'required' });
  const { inbox } = await projectContext(dir, { inbox: true });
  assert.equal(inbox.followUps.total, 2);
  assert.ok(inbox.followUps.items.every((item) => !item.commands.reconcile));
  assert.equal((await listChanges(dir)).length, 1);
});

test('parallel confirmed revisions need one reviewed choice before either can consume the shared follow-up', async (t) => {
  const { dir, run, confirm } = await fixture(t, { createChange: false });
  await confirm();
  const draft = dir + '/draft.json';
  const revise = async (file, edits) => {
    const result = await run('context', '--from-proposal', file, '--edits', JSON.stringify(edits));
    assert.equal(result.code, 0, result.stdout);
    return JSON.parse(result.stdout).data.intake.proposal;
  };
  const record = async (proposal) => {
    const { id } = await addRecord(dir, { by, kind: 'decision', global: true, text: proposal.text });
    await resolveRecord(dir, id, { by: 'human:a', resolution: 'Required', followUp: 'required' });
    return { decision: id, change: 'new', by };
  };
  const first = await revise(draft, { P2: null });
  const other = await revise(draft, { P1: { acceptance: 'XLSX' } });
  const a = await record(first);
  const b = await record(other);
  const before = await read(dir, '.trellis/docs/TASKS.md');
  for (const [version, options] of [[first, a], [other, b]]) {
    await assert.rejects(registerProposal(dir, version, options), { code: 'PROPOSAL_CONFLICT' });
  }
  assert.equal(await read(dir, '.trellis/docs/TASKS.md'), before);
  assert.deepEqual(await listChanges(dir), []);
  const inbox = JSON.parse((await run('context', '--inbox', '--limit', '1')).stdout).data.inbox;
  assert.equal(inbox.followUps.total, 3);
  const item = inbox.followUps.items[0];
  assert.equal(item.id, a.decision);
  assert.deepEqual(item.revision.conflictsWith, [b.decision]);
  assert.match(item.commands.reconcile, /--reconcile/);
  const shown = await runCli(['context', '--inbox', '--dir', dir]);
  assert.match(shown.stdout, /R-002.*conflict.*R-003/);
  assert.match(shown.stdout, /R-001.*superseded.*R-002.*R-003/);
  const file = dir + '/chosen.json';
  await write(dir, 'chosen.json', JSON.stringify(first));
  const command = item.commands.reconcile.replace('chosen.json', file).split(' ').slice(1);
  const preview = await runCli([...command, '--dir', dir]);
  assert.equal(preview.code, 0, preview.stdout);
  const chosen = JSON.parse(preview.stdout).data.intake.proposal;
  assert.deepEqual(chosen.revision.reconciles, [b.decision]);
  assert.deepEqual(chosen.tasks, first.tasks);
  assert.match(chosen.text, /R-003.*without importing/i);
  await assert.rejects(registerProposal(dir, chosen, a), { code: 'PROPOSAL_UNCONFIRMED' });
  const { bases } = chosen.revision;
  for (const [patch, message] of [
    [{ bases: [...bases, bases[0]] }, /Duplicate revision base/],
    [{ reconciles: ['R-999'] }, /Reconciled decisions/],
    [{ reconciles: undefined }, /Malformed proposal revision/]
  ]) {
    const invalid = { ...chosen, revision: { ...chosen.revision, ...patch } };
    await assert.rejects(registerProposal(dir, invalid, a), message);
  }
  await write(dir, 'reconciled.json', JSON.stringify(chosen));
  const pending = await run('record', 'add', '--from-proposal', dir + '/reconciled.json', '--by', by);
  assert.equal(pending.code, 0, pending.stdout);
  const final = { ...a, decision: JSON.parse(pending.stdout).data.id };
  await assert.rejects(registerProposal(dir, first, a), { code: 'PROPOSAL_CONFLICT' });
  await resolveRecord(dir, final.decision, { by: 'human:a', resolution: 'CSV covers both', followUp: 'required' });
  await assert.rejects(registerProposal(dir, other, b), { code: 'PROPOSAL_SUPERSEDED' });
  const result = await registerProposal(dir, chosen, final);
  assert.equal(result.tasks.length, 1);
  assert.equal(result.tasks[0].acceptance, 'CSV');
  assert.deepEqual(result.tasks[0].source.split(',').filter((ref) => ref.startsWith('RECORD#')).sort(),
    ['RECORD#R-001', 'RECORD#R-002', 'RECORD#R-003', 'RECORD#R-004']);
  assert.equal(JSON.parse((await run('context', '--inbox')).stdout).data.inbox.followUps.total, 0);
});

test('a late confirmation reopens a conflict even when two of the earlier decisions have identical text', async (t) => {
  const { dir, confirm, proposal } = await fixture(t, { createChange: false });
  await confirm();
  const preview = async (options) => (await projectContext(dir, options)).intake.proposal;
  const record = async (draft) => {
    const { id } = await addRecord(dir, { by, kind: 'decision', global: true, text: draft.text });
    await resolveRecord(dir, id, { by: 'human:a', resolution: 'Required', followUp: 'required' });
    return id;
  };
  const draft = await preview({ fromProposal: proposal, edits: { P2: null } });
  const decision = await record(draft);
  const duplicate = await record(draft);
  await assert.rejects(preview({ fromProposal: draft, reconcile: true }), /Multiple matching decisions/);
  const choice = await preview({ fromProposal: draft, decision, reconcile: true });
  assert.deepEqual(choice.revision.reconciles, [duplicate]);
  const late = await record(await preview({ fromProposal: proposal, edits: { P1: { title: 'CSV only' } } }));
  const chosen = await record(choice);
  await assert.rejects(registerProposal(dir, choice, { by, change: 'new', decision: chosen }), { code: 'PROPOSAL_CONFLICT' });
  const updated = await preview({ fromProposal: choice, reconcile: true, edits: { P1: { title: 'CSV only' } } });
  assert.deepEqual(updated.revision.reconciles, [late]);
  const result = await registerProposal(dir, updated, { by, change: 'new', decision: await record(updated) });
  assert.equal(result.tasks[0].title, 'CSV only');
  assert.equal((await projectContext(dir, { inbox: true })).inbox.followUps.total, 0);
});

test('a shared decision with no follow-up leaves both required revisions independent', async (t) => {
  const { dir, confirm, proposal } = await fixture(t, { createChange: false });
  await confirm('none');
  const drafts = [];
  for (const acceptance of ['CSV with header', 'XLSX']) {
    const context = await projectContext(dir, { fromProposal: proposal, edits: { P1: { acceptance }, P2: null } });
    const draft = context.intake.proposal;
    const { id } = await addRecord(dir, { by, kind: 'decision', global: true, text: draft.text });
    await resolveRecord(dir, id, { by: 'human:a', resolution: 'Required', followUp: 'required' });
    drafts.push({ draft, decision: id });
  }
  for (const { draft, decision } of drafts) {
    const result = await registerProposal(dir, draft, { by, decision, change: 'new' });
    assert.doesNotMatch(result.tasks[0].source, /RECORD#R-001/);
  }
});

test('pending and declined alternatives leave a single required revision actionable even on a short page', async (t) => {
  const { dir, run, confirm } = await fixture(t);
  await confirm();
  const preview = async (edits) => JSON.parse((await run('context', '--from-proposal', dir + '/draft.json',
    '--edits', JSON.stringify(edits))).stdout).data.intake.proposal;
  const first = await preview({ P2: null });
  const second = await preview({ P2: { scope: 'reports/ui/button' } });
  const add = (draft) => addRecord(dir, { kind: 'decision', global: true, by, text: draft.text });
  const a = await add(first);
  const b = await add(second);
  await resolveRecord(dir, a.id, { by: 'human:a', resolution: 'Follow up', followUp: 'required' });
  const page = JSON.parse((await run('context', '--inbox', '--limit', '1')).stdout).data.inbox;
  assert.equal(page.followUps.items[0].id, a.id);
  assert.deepEqual(page.followUps.items[0].revision.conflictsWith, []);
  assert.match(page.decisions.items[0].text, /Export reports/);
  assert.doesNotMatch(page.decisions.items[0].text, /sha256/);
  await resolveRecord(dir, b.id, { by: 'human:a', resolution: 'Decline', followUp: 'none' });
  await write(dir, 'first.json', JSON.stringify(first));
  assert.equal((await run('context', '--reconcile')).code, 2);
  const invalid = await run('context', '--from-proposal', dir + '/first.json', '--edits', '{}', '--reconcile');
  assert.equal(invalid.code, 2);
  assert.match(invalid.stdout, /conflict/);
  const result = await registerProposal(dir, first, { by, decision: a.id, change: 'new' });
  assert.equal(result.count, 1);
});

test('one CLI call opens a change from the confirmed rows, links tasks and points to next', async (t) => {
  const { dir, confirm, register } = await fixture(t, { createChange: false });
  assert.equal(JSON.parse((await register()).stdout).error.code, 'PROPOSAL_UNCONFIRMED');
  assert.deepEqual(await listChanges(dir), []);
  await confirm();
  const result = await register();
  assert.equal(result.code, 0, result.stdout);
  const { data } = JSON.parse(result.stdout);
  assert.equal(data.changeCreated, true);
  assert.equal(data.change.id, 'C-001');
  assert.equal(data.change.title, 'Export reports');
  assert.equal(data.change.scope, 'reports/api, reports/ui');
  assert.equal(data.change.acceptance, 'P1: CSV; P2: ZIP');
  assert.equal(data.change.spec, 'RECORD#R-001');
  assert.equal(data.change.createdBy, by);
  assert.equal(data.nextCommand, 'trellis next --role executor --json');
  assert.deepEqual(data.ids, { P1: 'T-002', P2: 'T-003' });
  const { tasks } = await parseTasks(dir);
  assert.deepEqual(tasks[2].dependsOn, ['T-002']);
  assert.equal(tasks[2].source, 'RECORD#R-001,ROADMAP#M1/exit-2,CHANGE#C-001');
  assert.equal(JSON.parse((await register()).stdout).error.code, 'PROPOSAL_ALREADY_LINKED');
  assert.deepEqual((await listChanges(dir)).map((item) => item.id), ['C-001']);
});

test('change derivation handles long acceptance, multiline requests and repeated scope', async (t) => {
  const rows = drafts.map((row) => ({ ...row, scope: 'reports', acceptance: 'x'.repeat(1100) }));
  const { dir, confirm } = await fixture(t, { createChange: false, requirement: 'Export | reports\nOffline', rows });
  await confirm();
  const result = await runCli(['task', 'add', '--dir', dir, '--from-proposal', dir + '/draft.json',
    '--decision', 'R-001', '--by', by, '--change', 'new']);
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /opened C-001/);
  assert.match(result.stdout, /P2 -> T-003/);
  assert.match(result.stdout, /trellis next --role executor/);
  const [change] = await listChanges(dir);
  assert.equal(change.title, rows[0].title);
  assert.equal(change.scope, 'reports');
  assert.match(change.acceptance, /RECORD#R-001/);
  assert.equal((await parseTasks(dir)).tasks[2].acceptance, rows[1].acceptance);
});

test('a failed board replacement removes the newly created change log and the temporary board', async (t) => {
  const { dir, confirm, decision, proposal } = await fixture(t, { createChange: false });
  await confirm();
  const docs = path.join(dir, '.trellis', 'docs');
  const before = await fs.readdir(docs);
  const rename = fs.rename;
  const mock = t.mock.method(fs, 'rename', async (from, to) => {
    if (to === path.join(docs, 'TASKS.md')) throw new Error('simulated board failure');
    return rename(from, to);
  });
  const submit = () => registerProposal(dir, proposal, { decision: decision.id, change: 'new', by });
  await assert.rejects(submit(), /simulated board failure/);
  mock.mock.restore();
  await assert.rejects(fs.stat(path.join(dir, '.trellis', 'changes.jsonl')), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(docs), before);
  assert.equal((await submit()).change.id, 'C-001');
});

test('a failed state write rolls back both logs and the board before a retry', async (t) => {
  const { dir, confirm, decision, proposal } = await fixture(t);
  await confirm();
  const snapshot = () => Promise.all(['changes.jsonl', 'audit.jsonl', 'docs/TASKS.md', 'state.json']
    .map((file) => read(dir, '.trellis/' + file)));
  const before = await snapshot();
  const rename = fs.rename;
  const mock = t.mock.method(fs, 'rename', async (from, to) => {
    if (to === path.join(dir, '.trellis', 'state.json')) throw new Error('simulated state write failure');
    return rename(from, to);
  });
  const submit = () => registerProposal(dir, proposal, { decision: decision.id, change: 'new', by });
  await assert.rejects(submit(), /simulated state write failure/);
  mock.mock.restore();
  assert.deepEqual(await snapshot(), before);
  assert.deepEqual((await fs.readdir(path.join(dir, '.trellis'))).filter((name) => name.endsWith('.tmp')), []);
  assert.equal((await submit()).change.id, 'C-002');
  assert.equal((await listChanges(dir)).length, 2);
});

test('register a reviewed proposal once, link the decision, change and exits, and resolve local IDs', async (t) => {
  const { dir, register, confirm, run, proposal } = await fixture(t);
  await confirm();
  const result = await register();
  assert.equal(result.code, 0, result.stdout);
  assert.deepEqual(JSON.parse(result.stdout).data.ids, { P1: 'T-002', P2: 'T-003' });
  assert.equal(JSON.parse(result.stdout).data.changeCreated, false);
  const { tasks } = await parseTasks(dir);
  assert.deepEqual(tasks[1].dependsOn, ['T-001']);
  assert.deepEqual(tasks[2].dependsOn, ['T-002']);
  assert.equal(tasks[2].source, 'RECORD#R-001,ROADMAP#M1/exit-2,CHANGE#C-001');
  assert.equal(tasks[2].milestone, 'M1');
  assert.equal(tasks[2].status, 'todo');
  const summary = await runCli(['task', 'show', 'T-003', '--dir', dir]);
  assert.match(summary.stdout, /Draft for review: Export reports/);
  assert.match(summary.stdout, /trellis record show R-001/);
  assert.match(summary.stdout, /Reviewed/);
  assert.doesNotMatch(summary.stdout, /Questions for review/);
  const full = await runCli(['record', 'show', 'R-001', '--dir', dir]);
  assert.ok(full.stdout.includes(proposal.text));
  assert.match(full.stdout, /follow-up: required/);
  assert.equal(JSON.parse((await run('task', 'show', 'T-003')).stdout).data.records[0].text, proposal.text);
  assert.equal(JSON.parse((await run('next')).stdout).data.kind, 'tasks');
  const retry = await register();
  assert.equal(JSON.parse(retry.stdout).error.code, 'PROPOSAL_ALREADY_LINKED');
  assert.equal((await parseTasks(dir)).tasks.length, 3);
});

test('review text binds the preview and still accepts saved proposals without it', async (t) => {
  const { dir, proposal, run, register, confirm } = await fixture(t);
  await confirm();
  proposal.diff.coverage.before = 1;
  await write(dir, 'draft.json', JSON.stringify(proposal));
  assert.match((await register()).stdout, /differ from the review text/);
  delete proposal.diff;
  proposal.text = renderProposal(proposal);
  assert.match(proposal.text, /^Draft for review: Export reports\nNo open task/);
  await write(dir, 'draft.json', JSON.stringify(proposal));
  const review = await run('record', 'add', '--from-proposal', dir + '/draft.json', '--by', by);
  assert.equal(review.code, 0, review.stdout);
  const recordId = JSON.parse(review.stdout).data.id;
  await resolveRecord(dir, recordId, { by: 'human:a', resolution: 'OK', followUp: 'required' });
  const result = await register({ recordId });
  assert.equal(result.code, 0, result.stdout);
});

test('proposal import rejects pending, task-specific, unrelated and declined decisions before writing', async (t) => {
  const { dir, register, confirm, proposal } = await fixture(t);
  const before = await read(dir, '.trellis/docs/TASKS.md');
  const other = await addRecord(dir, { by, global: true, kind: 'decision', text: 'Different proposal' });
  await resolveRecord(dir, other.id, { by: 'human:a', resolution: 'OK', followUp: 'required' });
  const local = await addRecord(dir, { by, fromTask: 'T-001', kind: 'decision', text: proposal.text });
  await resolveRecord(dir, local.id, { by: 'human:a', resolution: 'OK', followUp: 'required' });
  assert.equal(JSON.parse((await register({ recordId: local.id })).stdout).error.code, 'PROPOSAL_UNCONFIRMED');
  assert.equal(JSON.parse((await register()).stdout).error.code, 'PROPOSAL_UNCONFIRMED');
  assert.equal(JSON.parse((await register({ recordId: other.id })).stdout).error.code, 'PROPOSAL_UNCONFIRMED');
  await confirm('none');
  assert.equal(JSON.parse((await register()).stdout).error.code, 'PROPOSAL_UNCONFIRMED');
  assert.equal(await read(dir, '.trellis/docs/TASKS.md'), before);
});

test('a changed second row, narrow change, backlog cap or stale plan leaves the entire batch unwritten', async (t) => {
  const { dir, proposal, confirm, register } = await fixture(t);
  await confirm();
  const snapshot = await read(dir, '.trellis/docs/TASKS.md');
  const changed = structuredClone(proposal);
  changed.tasks[1].verification = 'different';
  await write(dir, 'draft.json', JSON.stringify(changed));
  assert.equal((await register()).code, 2);
  await write(dir, 'draft.json', JSON.stringify(proposal));
  const narrow = await addChange(dir, { by, title: 'API', scope: 'reports/api', acceptance: 'CSV' });
  assert.equal(JSON.parse((await register({ changeId: narrow.id })).stdout).error.code, 'PROPOSAL_SCOPE');
  const previous = process.env.TRELLIS_MAX_OPEN;
  try {
    process.env.TRELLIS_MAX_OPEN = '2';
    assert.equal(JSON.parse((await register()).stdout).error.code, 'TASK_BACKLOG_FULL');
  } finally {
    if (previous === undefined) delete process.env.TRELLIS_MAX_OPEN;
    else process.env.TRELLIS_MAX_OPEN = previous;
  }
  await replace(dir, '.trellis/docs/ROADMAP.md', proposal.tasks[1].exitText, 'Changed exit');
  assert.equal(JSON.parse((await register()).stdout).error.code, 'PROPOSAL_STALE');
  await replace(dir, '.trellis/docs/ROADMAP.md', '[ ] Changed exit', `[x] ${proposal.tasks[1].exitText}`);
  assert.equal(JSON.parse((await register()).stdout).error.code, 'PROPOSAL_STALE');
  assert.equal(await read(dir, '.trellis/docs/TASKS.md'), snapshot);
});

test('concurrent registration allocates one change, hash IDs once and one audit event per task', async (t) => {
  const { dir, run, proposal, decision, confirm } = await fixture(t, { hash: true, createChange: false });
  await confirm();
  const submit = () => registerProposal(dir, proposal, { decision: decision.id, change: 'new', by });
  const results = await Promise.allSettled([submit(), submit()]);
  const success = results.find((item) => item.status === 'fulfilled')?.value;
  assert.equal(results.find((item) => item.status === 'rejected')?.reason.code, 'PROPOSAL_ALREADY_LINKED');
  assert.match(success.ids.P1, /^T-[a-f0-9]{8}$/);
  assert.match(success.ids.P2, /^T-[a-f0-9]{8}$/);
  assert.equal((await listChanges(dir)).length, 1);
  const { tasks } = await parseTasks(dir);
  assert.equal(tasks.length, 3);
  assert.deepEqual(tasks[2].dependsOn, [success.ids.P1]);
  const progressByHash = await progress(run, success.ids.P1);
  assert.deepEqual(progressByHash[0].tasks.map((task) => task.id), [success.ids.P1, success.ids.P2]);
  const { audit } = JSON.parse(await read(dir, '.trellis/state.json'));
  assert.deepEqual(audit.filter((item) => item.action === 'task.added').map((item) => item.detail.task), Object.values(success.ids));
});

test('batch registration needs a current plan and an open change', async (t) => {
  const planning = await fixture(t, { plan: false });
  await planning.confirm();
  assert.equal(JSON.parse((await planning.register()).stdout).error.code, 'TASK_BEFORE_PLAN');
  const { dir, register, confirm, change } = await fixture(t);
  await confirm();
  await replace(dir, '.trellis/PROJECT.md', 'test-project', 'updated-project');
  assert.equal(JSON.parse((await register()).stdout).error.code, 'GATE_STALE');
  await archiveChange(dir, change.id, { by });
  assert.equal(JSON.parse((await register()).stdout).error.code, 'CHANGE_ARCHIVED');
  assert.equal(JSON.parse((await register({ changeId: 'C-999' })).stdout).error.code, 'CHANGE_UNKNOWN');
  assert.equal((await parseTasks(dir)).tasks.length, 1);
});

test('registration rechecks dependencies and refuses overrides and incomplete review data', async (t) => {
  const { dir, register, confirm, proposal, run } = await fixture(t);
  await confirm();
  for (const extra of [['--force'], ['--from', 'rows.json'], ['--title', 'override']]) {
    assert.equal((await register({ extra })).code, 2);
  }
  for (const task of [{ verification: null }, { milestone: 'M0' }, { source: null }, { scope: [] }, { key: 'P4' }]) {
    const invalid = structuredClone(proposal);
    Object.assign(invalid.tasks[1], task);
    await write(dir, 'draft.json', JSON.stringify(invalid));
    assert.equal((await register()).code, 2);
  }
  await write(dir, 'draft.json', JSON.stringify(proposal));
  const canceled = await run('task', 'cancel', 'T-001', '--by', 'human:a', '--reason', 'obsolete');
  assert.equal(canceled.code, 0, canceled.stdout);
  const result = await register();
  assert.match(result.stdout, /non-canceled task/);
  assert.equal((await parseTasks(dir)).tasks.length, 1);
});

test('a legacy board without Source cannot silently drop proposal links', async (t) => {
  const { dir, register, confirm } = await fixture(t);
  await confirm();
  const file = '.trellis/docs/TASKS.md';
  const legacy = (await read(dir, file)).replace(/^(\|.*\|)[^|]+\|$/gm, '$1');
  await write(dir, file, legacy);
  await approveGate(dir, 'G4', { by });
  const result = await register();
  assert.match(result.stdout, /Source column/);
  assert.equal(await read(dir, file), legacy);
});

test('a Markdown cell that loses reviewed text cannot partially append the batch', async (t) => {
  const { dir, proposal, change } = await fixture(t);
  const before = await read(dir, '.trellis/docs/TASKS.md');
  proposal.tasks[1].verification = 'npm test <!-- partial -->';
  proposal.text = proposal.text.replace('Verification: npm test', 'Verification: npm test <!-- partial -->');
  const record = await addRecord(dir, { by, global: true, kind: 'decision', text: proposal.text });
  await resolveRecord(dir, record.id, { by: 'human:a', resolution: 'OK', followUp: 'required' });
  await assert.rejects(registerProposal(dir, proposal, { by, change: change.id, decision: record.id }), /cannot be represented/);
  await assert.rejects(registerProposal(dir, proposal, { by, change: 'new', decision: record.id }), /cannot be represented/);
  assert.equal((await listChanges(dir)).length, 1);
  assert.equal(await read(dir, '.trellis/docs/TASKS.md'), before);
});
