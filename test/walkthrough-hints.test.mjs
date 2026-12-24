import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { approveGate } from '../src/core/gates.mjs';
import { startTask } from '../src/core/mutations.mjs';
import { finishTask } from '../src/core/project.mjs';
import { HINTS, withHint } from '../src/core/hints.mjs';
import { cleanup, makeProject } from './helpers.mjs';

// Small consistency fixes found in the four-path workflow walkthrough.
test('claim and task start advertise the --clear shortcut', async () => {
  const dir = await makeProject('generic');
  try {
    await approveGate(dir, 'G0', { by: 'human:alice' });
    await approveGate(dir, 'G1', { by: 'architect:ann' });
    await approveGate(dir, 'G2', { by: 'architect:ann' });
    await approveGate(dir, 'G3', { by: 'human:alice' });
    await approveGate(dir, 'G4', { by: 'coordinator:kim' });
    const started = await startTask(dir, 'T-001', { by: 'executor:alice' });
    assert.match(started.work.finish, /--clear/);
    assert.match(HINTS.TASK_DISPOSITION_REQUIRED, /--clear/);

    await assert.rejects(
      () => finishTask(dir, 'T-001', { run: 'true', by: 'executor:alice' }),
      (error) => error.code === 'TASK_DISPOSITION_REQUIRED' && /--clear/.test(error.message)
    );
  } finally {
    await cleanup(dir);
  }
});

test('the missing RESEARCH hint points at doc scaffold', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-walkthrough-'));
  try {
    const { initProject } = await import('../src/core/project.mjs');
    await initProject({ dir, name: 'minimal', profile: 'generic', minimal: true });
    await approveGate(dir, 'G0', { by: 'human:alice' });
    await assert.rejects(
      () => approveGate(dir, 'G1', { by: 'architect:ann' }),
      (error) => {
        assert.equal(error.code, 'GATE_BLOCKED');
        assert.match(error.message, /trellis doc scaffold RESEARCH/);
        assert.doesNotMatch(error.message, /run `trellis check`/);
        return true;
      }
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('GATE_BLOCKED uses checks already in the refusal instead of asking to rerun check', () => {
  const withChecks = withHint('GATE_BLOCKED', 'G1 is blocked: something failed', {
    gate: 'G1',
    checks: [{ code: 'SECTION_EMPTY', severity: 'fail', message: 'empty' }]
  });
  assert.match(withChecks, /fix the failing checks above/);
  assert.doesNotMatch(withChecks, /run `trellis check`/);
  assert.match(withChecks, /trellis gate <Gx> --approve/);

  const bare = withHint('GATE_BLOCKED', 'G1 is blocked: something failed', { gate: 'G1' });
  assert.match(bare, /run `trellis check`/);
});
