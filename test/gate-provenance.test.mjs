import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { approveGate, claimTask, addTaskEvidence, projectStatus } from '../src/core/project.mjs';
import { openIntegration } from '../src/core/integrations.mjs';
import { loadState } from '../src/core/store.mjs';
import { cleanup, makeProject, completeTask } from './helpers.mjs';

const execFileAsync = promisify(execFile);

async function gitCommit(dir, message) {
  await execFileAsync('git', ['init', '-q'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.name', 'Test'], { cwd: dir });
  await execFileAsync('git', ['add', '-A'], { cwd: dir });
  await execFileAsync('git', ['commit', '-q', '-m', message], { cwd: dir });
  const { stdout } = await execFileAsync('git', ['rev-parse', 'HEAD'], { cwd: dir });
  return stdout.trim();
}

async function reachG6(dir) {
  for (const [gate, by] of [
    ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
    ['G3', 'human:alice'], ['G4', 'coordinator:kim']
  ]) await approveGate(dir, gate, { by });

  await claimTask(dir, 'T-001', { by: 'executor:w1' });
  await writeFile(path.join(dir, 'test.log'), 'ok\n');
  await addTaskEvidence(dir, {
    taskId: 'T-001', kind: 'test', uri: 'test.log', verdict: 'pass', by: 'verifier:ci'
  });
  await completeTask(dir, 'T-001', { by: 'executor:w1' });
  await approveGate(dir, 'G5', { taskId: 'T-001', by: 'reviewer:rita' });
}

test('G6 stores a provenance pointer to the tree, tasks and evidence it covered', async () => {
  const dir = await makeProject('generic');
  try {
    await reachG6(dir);
    const head = await gitCommit(dir, 'before G6');
    const integration = await openIntegration(dir, { target: 'main', by: 'human:alice' });

    const approved = await approveGate(dir, 'G6', { by: 'verifier:vic' });
    assert.equal(approved.status, 'passed');
    const provenance = approved.provenance;
    assert.equal(provenance.commit, head, 'provenance names the approved tree');
    assert.deepEqual(provenance.tasks, { total: 1, done: 1, canceled: 0 });
    assert.equal(provenance.evidence.failing, 0);
    assert.equal(provenance.evidence.passing, 1);
    assert.deepEqual(provenance.integrations.map((item) => item.id), [integration.id]);
    assert.equal(provenance.integrations[0].target, 'main');
    assert.equal(provenance.integrationsTotal, 1);
    assert.equal('ids' in provenance.evidence, false, 'evidence ids stay in their shards, not in the gate record');

    const state = await loadState(dir);
    assert.equal(state.gates.G6.provenance.commit, provenance.commit);

    const status = await projectStatus(dir);
    assert.equal(status.gates.G6.provenance.commit, provenance.commit);
    assert.equal(status.gates.G6.provenance.tasks.done, 1);
  } finally {
    await cleanup(dir);
  }
});

test('G7 provenance points back at the G6 approval it releases', async () => {
  const dir = await makeProject('generic');
  try {
    await reachG6(dir);
    await approveGate(dir, 'G6', { by: 'verifier:vic' });
    const released = await approveGate(dir, 'G7', { by: 'human:alice' });
    assert.equal(released.provenance.integrationGate.id, 'G6');
    assert.equal(released.provenance.integrationGate.status, 'passed');
    assert.equal(released.provenance.integrationGate.approvedBy, 'verifier:vic');
  } finally {
    await cleanup(dir);
  }
});

test('the stored provenance is a snapshot, not a live view of the board', async () => {
  const dir = await makeProject('generic');
  try {
    await reachG6(dir);
    await approveGate(dir, 'G6', { by: 'verifier:vic' });
    const before = (await loadState(dir)).gates.G6.provenance.tasks;
    await writeFile(path.join(dir, '.trellis/docs/TASKS.md'), '', { flag: 'a' });
    const after = (await loadState(dir)).gates.G6.provenance.tasks;
    assert.deepEqual(after, before);
  } finally {
    await cleanup(dir);
  }
});

test('a gate approved before provenance existed still renders', async () => {
  const dir = await makeProject('generic');
  try {
    await approveGate(dir, 'G0', { by: 'human:alice' });
    const status = await projectStatus(dir);
    assert.equal(status.gates.G0.status, 'passed');
    assert.equal(status.gates.G0.provenance, null);
  } finally {
    await cleanup(dir);
  }
});

test('a blocked G6 approval writes no provenance', async () => {
  const dir = await makeProject('generic');
  try {
    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
      ['G3', 'human:alice'], ['G4', 'coordinator:kim']
    ]) await approveGate(dir, gate, { by });
    await assert.rejects(
      () => approveGate(dir, 'G6', { by: 'verifier:vic' }),
      (error) => error.code === 'GATE_BLOCKED'
    );
    const state = await loadState(dir);
    assert.equal(state.gates.G6.status, 'pending');
    assert.equal(state.gates.G6.provenance, undefined);
  } finally {
    await cleanup(dir);
  }
});
