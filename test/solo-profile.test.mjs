import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initProject, projectStatus } from '../src/core/project.mjs';
import { approveGate } from '../src/core/gates.mjs';
import { addTask } from '../src/core/mutations.mjs';

test('solo profile loads only G0, G3, G6 and G7 and skips early gates in stage', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-solo-'));
  try {
    await initProject({ dir, name: 'solo', profile: 'solo' });
    let status = await projectStatus(dir);
    assert.equal(status.stage, 'intake');
    assert.equal(status.gates.G1.status, 'skipped');
    assert.equal(status.gates.G2.status, 'skipped');
    assert.equal(status.gates.G4.status, 'skipped');
    assert.equal(status.gates.G5.status, 'skipped');
    await assert.rejects(
      () => approveGate(dir, 'G1', { by: 'architect:ann' }),
      (error) => error.code === 'GATE_NOT_IN_PROFILE'
    );

    await approveGate(dir, 'G0', { by: 'human:alice' });
    status = await projectStatus(dir);
    assert.equal(status.stage, 'plan');
    await approveGate(dir, 'G3', { by: 'human:alice' });
    status = await projectStatus(dir);
    assert.equal(status.stage, 'executing');
    assert.equal((await projectStatus(dir)).gates.G2.active, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('solo with --empty-tasks still refuses tasks until its pre-plan gate (G0)', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-solo-'));
  try {
    await initProject({ dir, name: 'solo', profile: 'solo', emptyTasks: true });
    await assert.rejects(
      () => addTask(dir, {
        title: 'Too early', scope: 'bench/x', acceptance: 'a', verification: 'true', by: 'coordinator:kim'
      }),
      (error) => error.code === 'TASK_BEFORE_PLAN' && error.details.gate === 'G0'
    );
    await approveGate(dir, 'G0', { by: 'human:alice' });
    const added = await addTask(dir, {
      title: 'Now allowed', scope: 'bench/x', acceptance: 'a', verification: 'true',
      source: 'ROADMAP#M0/exit-1,PROJECT#AC-1,PROJECT#AC-2', by: 'coordinator:kim'
    });
    assert.ok(added.task.id);
    await approveGate(dir, 'G3', { by: 'human:alice' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
