import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initProject, taskShow } from '../src/core/project.mjs';
import { addTask, addTaskEvidence, claimTask, reportTask, finishTask } from '../src/core/mutations.mjs';
import { verifyTaskEvidence, listEvidence } from '../src/core/evidence.mjs';

async function criteriaTask(dir, acceptance = 'A1: build passes; A2: tests pass') {
  await initProject({ dir, name: 'criteria', profile: 'generic' });
  const { task } = await addTask(dir, {
    title: 'Criteria task', scope: 'bench/criteria', acceptance, verification: 'true',
    by: 'coordinator:kim'
  });
  await claimTask(dir, task.id, { by: 'executor:w1' });
  return task;
}

test('a done report requires passing evidence for every numbered acceptance criterion', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-criteria-'));
  try {
    const task = await criteriaTask(dir);
    await addTaskEvidence(dir, {
      taskId: task.id, kind: 'test', uri: 'manual', verdict: 'pass', by: 'executor:w1',
      proves: 'A1', verificationLevel: 'machine', command: 'npm test', exitCode: 0
    });
    const partial = await verifyTaskEvidence(dir, task.id);
    assert.ok(partial.some((check) => check.code === 'EVIDENCE_ACCEPTANCE_UNCOVERED'), 'A2 is still uncovered');

    const shown = await taskShow(dir, task.id);
    assert.equal(shown.acceptanceCriteria.items.find((item) => item.id === 'A1').covered, true);
    assert.equal(shown.acceptanceCriteria.items.find((item) => item.id === 'A2').covered, false);

    await assert.rejects(
      () => reportTask(dir, task.id, { state: 'done', by: 'executor:w1' }),
      (error) => error.code === 'EVIDENCE_REQUIRED' && /acceptance A2/.test(error.message)
    );

    await addTaskEvidence(dir, {
      taskId: task.id, kind: 'log', uri: 'manual', verdict: 'pass', by: 'executor:w1',
      proves: 'A2'
    });
    const done = await reportTask(dir, task.id, { state: 'done', by: 'executor:w1' });
    assert.equal(done.task.status, 'done');
    const final = await verifyTaskEvidence(dir, task.id);
    assert.ok(final.some((check) => check.code === 'EVIDENCE_ACCEPTANCE_COVERED'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('proves must name a criterion when the task uses numbered acceptance', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-criteria-'));
  try {
    const task = await criteriaTask(dir);
    await assert.rejects(
      () => addTaskEvidence(dir, {
        taskId: task.id, kind: 'test', uri: 'manual', verdict: 'pass', by: 'executor:w1', proves: 'B1'
      }),
      (error) => error.code === 'EVIDENCE_PROVES_UNKNOWN'
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('verification levels validate their fields', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-criteria-'));
  try {
    await initProject({ dir, name: 'levels', profile: 'generic' });
    await assert.rejects(
      () => addTaskEvidence(dir, {
        taskId: 'T-001', kind: 'test', uri: 'manual', verdict: 'pass', by: 'executor:w1',
        verificationLevel: 'machine', command: 'npm test', exitCode: 1
      }),
      (error) => error.code === 'USAGE'
    );
    await assert.rejects(
      () => addTaskEvidence(dir, {
        taskId: 'T-001', kind: 'test', uri: 'manual', verdict: 'pass', by: 'executor:w1',
        verificationLevel: 'independent'
      }),
      (error) => error.code === 'EVIDENCE_INDEPENDENT_ROLE'
    );
    const record = await addTaskEvidence(dir, {
      taskId: 'T-001', kind: 'test', uri: 'manual', verdict: 'pass', by: 'verifier:ci',
      verificationLevel: 'independent'
    });
    assert.equal(record.verificationLevel, 'independent');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('task finish records a machine-checkable command and exit code', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-criteria-'));
  try {
    await initProject({ dir, name: 'finish', profile: 'generic' });
    const { task } = await addTask(dir, {
      title: 'Finish task', scope: 'bench/finish', acceptance: 'it works', verification: 'true',
      by: 'coordinator:kim'
    });
    await claimTask(dir, task.id, { by: 'executor:w1' });
    await finishTask(dir, task.id, { run: 'true', by: 'executor:w1', disposition: 'clear' });
    const evidence = await listEvidence(dir, task.id);
    const record = evidence[evidence.length - 1];
    assert.equal(record.verificationLevel, 'machine');
    assert.equal(record.command, 'true');
    assert.equal(record.exitCode, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
