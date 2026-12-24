import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { addTaskEvidence, claimTask, projectReport, reportTask } from '../src/core/project.mjs';
import { addTask } from '../src/core/mutations.mjs';
import { approveGate } from '../src/core/gates.mjs';
import { updateTaskStatus } from '../src/core/tasks.mjs';
import { cleanup, makeProject , completeTask } from './helpers.mjs';

test('a fresh project reports the pending gate and the next action', async () => {
  const dir = await makeProject('generic');
  try {
    const report = await projectReport(dir);
    assert.equal(report.stage, 'intake');
    assert.equal(report.progress.gates.passed, 0);
    assert.equal(report.progress.gates.total, 7);
    assert.equal(report.progress.tasks.total, 1);
    assert.ok(report.gaps.some((gap) => gap.code === 'GATE_PENDING'));
    assert.equal(report.next.kind, 'gate');
  } finally {
    await cleanup(dir);
  }
});

test('a blocked task is reported with its note', async () => {
  const dir = await makeProject('generic');
  try {
    const { addRecord } = await import('../src/core/records.mjs');
    await addRecord(dir, {
      kind: 'decision', text: 'waiting for the API key', fromTask: 'T-001', by: 'executor:w1'
    });
    const report = await projectReport(dir);
    const gap = report.gaps.find((item) => item.code === 'DECISION_OPEN');
    assert.ok(gap);
    assert.match(gap.message, /waiting for the API key/);
    assert.match(gap.action, /--follow-up <required\|none> --by human:/);
  } finally {
    await cleanup(dir);
  }
});

test('a done task without passing evidence is a gap', async () => {
  const dir = await makeProject('generic');
  try {
    // Bypass reportTask on purpose: this is the state the report must catch.
    await updateTaskStatus(dir, 'T-001', 'done');
    const report = await projectReport(dir);
    assert.ok(report.gaps.some((gap) => gap.code === 'EVIDENCE_NOT_PASSING'));
  } finally {
    await cleanup(dir);
  }
});

test('report aggregates milestones from the task board', async () => {
  const dir = await makeProject('generic');
  try {
    await claimTask(dir, 'T-001', { by: 'executor:w1' });
    await addTaskEvidence(dir, { taskId: 'T-001', kind: 'test', uri: 'npm test', verdict: 'pass', by: 'executor:w1' });
    await completeTask(dir, 'T-001', { by: 'executor:w1' });

    const report = await projectReport(dir);
    assert.deepEqual(report.milestones[0], {
      id: 'M0',
      title: 'M0 Foundation',
      computed: 'done',
      declared: 'planned',
      ready: true,
      mismatch: false,
      tasks: { done: 1, total: 1 }
    });
    assert.equal(report.milestones[1].computed, 'empty');
  } finally {
    await cleanup(dir);
  }
});

test('a lease older than the threshold is a gap', async () => {
  const dir = await makeProject('generic');
  try {
    await claimTask(dir, 'T-001', { by: 'executor:w1' });
    const leases = path.join(dir, '.trellis', 'leases.json');
    const ledger = JSON.parse(await readFile(leases, 'utf8'));
    ledger.items[0].createdAt = new Date(Date.now() - 30 * 3_600_000).toISOString();
    ledger.items[0].heartbeatAt = new Date(Date.now() - 30 * 3_600_000).toISOString();
    await writeFile(leases, JSON.stringify(ledger, null, 2));

    const report = await projectReport(dir);
    const gap = report.gaps.find((item) => item.code === 'LEASE_STALE');
    assert.ok(gap);
    assert.match(gap.message, /30h/);
  } finally {
    await cleanup(dir);
  }
});

test('report exposes adoption metrics from the audit log', async () => {
  const dir = await makeProject('generic');
  try {
    await approveGate(dir, 'G0', { by: 'human:alice' });
    await addTask(dir, {
      title: 'Metric task', scope: 'bench/metric', acceptance: 'a', verification: 'true', by: 'coordinator:kim'
    });
    const report = await projectReport(dir);
    assert.equal(report.metrics.totals.taskRowsAdded, 1);
    assert.equal(report.metrics.totals.gatePassed, 1);
    assert.equal(report.metrics.gateApprovalsPer100TaskAdds, 100);
    assert.equal(report.metrics.waiverRatio, 0);
    assert.equal(report.metrics.staleGates, 0);
    assert.equal(report.metrics.g5Coverage, null);
  } finally {
    await cleanup(dir);
  }
});


test('report exposes approval age for stale gates', async () => {
  const dir = await makeProject('generic');
  try {
    await approveGate(dir, 'G0', { by: 'human:alice' });
    const project = path.join(dir, '.trellis/PROJECT.md');
    await writeFile(project, `${await readFile(project, 'utf8')}\n\nStale change.\n`);
    const report = await projectReport(dir);
    assert.equal(report.metrics.staleGates, 1);
    assert.equal(report.metrics.staleGateAges[0].gate, 'G0');
    assert.equal(typeof report.metrics.staleGateAges[0].approvalAgeHours, 'number');
    assert.equal(typeof report.metrics.oldestStaleApprovalAgeHours, 'number');
  } finally {
    await cleanup(dir);
  }
});
