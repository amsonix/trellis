import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initProject, projectStatus, taskShow } from '../src/core/project.mjs';
import { approveGate } from '../src/core/gates.mjs';
import { addTask, addChange, archiveChange, cancelTask } from '../src/core/mutations.mjs';
import { listChanges } from '../src/core/changes.mjs';

async function admitted(dir) {
  await initProject({ dir, name: 'change', profile: 'generic' });
  for (const [gate, by] of [
    ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
    ['G3', 'human:alice'], ['G4', 'coordinator:kim']
  ]) await approveGate(dir, gate, { by });
}

test('a change task does not stale the plan gates, a normal task does', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-change-'));
  try {
    await admitted(dir);
    const change = await addChange(dir, {
      title: 'Add cache', scope: 'bench/cache', acceptance: 'cache works', by: 'coordinator:kim'
    });
    assert.equal(change.id, 'C-001');

    const added = await addTask(dir, {
      title: 'Cache task', scope: 'bench/cache', acceptance: 'a', verification: 'true',
      change: change.id, by: 'coordinator:kim'
    });
    assert.match(added.task.source, /^CHANGE#C-001$/);
    const afterChange = await projectStatus(dir);
    assert.deepEqual(afterChange.staleGates, [], 'a change task must not stale G3/G4');
    assert.equal(afterChange.changes.open, 1);

    const shown = await taskShow(dir, added.task.id);
    assert.deepEqual(shown.change, { id: 'C-001', title: 'Add cache', status: 'open' });

    await addTask(dir, {
      title: 'Normal task by a coordinator', scope: 'bench/normal', acceptance: 'a', verification: 'true',
      by: 'coordinator:kim'
    });
    const afterCoordinator = await projectStatus(dir);
    assert.deepEqual(afterCoordinator.staleGates, [], 'a coordinator addition within the plan refreshes the digests');

    await addTask(dir, {
      title: 'Normal task by an executor', scope: 'bench/other', acceptance: 'a', verification: 'true',
      by: 'executor:w2'
    });
    const afterNormal = await projectStatus(dir);
    assert.deepEqual(afterNormal.staleGates.map((item) => item.gate), ['G4'], 'an executor addition still stales G4');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a change archives only when its linked tasks are closed', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-change-'));
  try {
    await initProject({ dir, name: 'change', profile: 'generic' });
    const change = await addChange(dir, {
      title: 'Close the loop', scope: 'bench/loop', acceptance: 'loop works', by: 'coordinator:kim'
    });
    const added = await addTask(dir, {
      title: 'Loop task', scope: 'bench/loop', acceptance: 'a', verification: 'true',
      change: change.id, by: 'coordinator:kim'
    });
    await assert.rejects(
      () => archiveChange(dir, change.id, { by: 'human:alice' }),
      (error) => error.code === 'CHANGE_OPEN_TASKS'
    );
    await cancelTask(dir, added.task.id, { by: 'human:alice', reason: 'not needed' });
    const archived = await archiveChange(dir, change.id, { by: 'human:alice', note: 'done' });
    assert.equal(archived.status, 'archived');
    const archivedList = await listChanges(dir, { status: 'archived' });
    assert.equal(archivedList.length, 1);
    await assert.rejects(
      () => addTask(dir, {
        title: 'Late task', scope: 'bench/late', acceptance: 'a', verification: 'true',
        change: change.id, by: 'coordinator:kim'
      }),
      (error) => error.code === 'CHANGE_ARCHIVED'
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('linking a task to an unknown change is refused', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-change-'));
  try {
    await initProject({ dir, name: 'change', profile: 'generic' });
    await assert.rejects(
      () => addTask(dir, {
        title: 'No change', scope: 'bench/none', acceptance: 'a', verification: 'true',
        change: 'C-404', by: 'coordinator:kim'
      }),
      (error) => error.code === 'CHANGE_UNKNOWN'
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

import { runCli } from './cli-inproc.mjs';
import { loadState, saveState } from '../src/core/store.mjs';

test('change CLI: add, list, show, link a task, archive', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-change-cli-'));
  try {
    await initProject({ dir, name: 'chgcli', profile: 'generic' });
    let result = await runCli(['change', 'add', '--title', 'Add cache', '--scope', 'bench/cache',
      '--acceptance', 'A1: cache works', '--by', 'coordinator:kim', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /opened C-001/);

    result = await runCli(['change', 'list', '--dir', dir]);
    assert.match(result.stdout, /C-001 \[open\] Add cache/);
    result = await runCli(['change', 'show', 'C-001', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /scope: bench\/cache/);
    assert.match(result.stdout, /acceptance: A1: cache works/);

    result = await runCli(['task', 'add', '--title', 'Cache task', '--scope', 'bench/cache',
      '--acceptance', 'A1: cache works', '--verification', 'true', '--change', 'C-001',
      '--by', 'coordinator:kim', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /added T-002/);

    result = await runCli(['change', 'show', 'C-001', '--dir', dir]);
    assert.match(result.stdout, /tasks: T-002/);
    result = await runCli(['change', 'archive', 'C-001', '--by', 'human:alice', '--dir', dir]);
    assert.equal(result.code, 3);
    assert.match(result.stderr, /CHANGE_OPEN_TASKS/);

    await runCli(['task', 'cancel', 'T-002', '--by', 'human:alice', '--reason', 'not needed', '--dir', dir]);
    result = await runCli(['change', 'archive', 'C-001', '--by', 'human:alice', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /archived C-001/);
    result = await runCli(['change', 'list', '--status', 'archived', '--dir', dir]);
    assert.match(result.stdout, /C-001 \[archived\] Add cache/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('change CLI reports its usage errors and unknown ids', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-change-cli-'));
  try {
    await initProject({ dir, name: 'chgcli', profile: 'generic' });
    for (const args of [
      ['change', 'add', '--scope', 'bench/x', '--acceptance', 'a', '--by', 'coordinator:kim'],
      ['change', 'add', '--title', 'x', '--acceptance', 'a', '--by', 'coordinator:kim'],
      ['change', 'add', '--title', 'x', '--scope', 'bench/x', '--by', 'coordinator:kim'],
      ['change', 'show'],
      ['change', 'archive', '--by', 'human:alice'],
      ['change', 'nope']
    ]) {
      const result = await runCli([...args, '--dir', dir]);
      assert.equal(result.code, 2, `${args.join(' ')}: ${result.stderr}`);
    }
    const unknown = await runCli(['change', 'show', 'C-404', '--dir', dir]);
    assert.equal(unknown.code, 3);
    assert.match(unknown.stderr, /CHANGE_UNKNOWN/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('gate CLI accepts --until and --check, and status shows an expired waiver', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-change-cli-'));
  try {
    await initProject({ dir, name: 'waivercli', profile: 'generic' });
    let result = await runCli(['gate', 'G0', '--approve', '--by', 'human:alice', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    const until = new Date(Date.now() + 3_600_000).toISOString();
    result = await runCli(['gate', 'G1', '--waive', '--by', 'human:alice', '--reason', 'now',
      '--until', until, '--check', 'RESEARCH_REQUIRED_OR_WAIVE', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    result = await runCli(['status', '--dir', dir]);
    assert.match(result.stdout, /G1 .*WAIVED/);

    const state = await loadState(dir);
    state.gates.G1.waiver.until = new Date(Date.now() - 60_000).toISOString();
    await saveState(dir, state);
    result = await runCli(['status', '--dir', dir]);
    assert.match(result.stdout, /G1 .*EXPIRED/);
    const bad = await runCli(['gate', 'G1', '--waive', '--by', 'human:alice', '--reason', 'x',
      '--until', '2001-01-01', '--dir', dir]);
    assert.equal(bad.code, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('task show prints acceptance coverage, and finish with --proves satisfies it', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-change-cli-'));
  try {
    await initProject({ dir, name: 'criteria-cli', profile: 'generic' });
    let result = await runCli(['task', 'add', '--title', 'One criterion', '--scope', 'bench/one',
      '--acceptance', 'A1: works', '--verification', 'true', '--by', 'coordinator:kim', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    const taskId = /added (T-\d+)/.exec(result.stdout)[1];
    await runCli(['task', 'claim', taskId, '--by', 'executor:w1', '--dir', dir]);
    await runCli(['evidence', 'add', '--task', taskId, '--kind', 'test', '--uri', 'manual',
      '--verdict', 'pass', '--proves', 'A1', '--verification-level', 'machine', '--command', 'true',
      '--exit-code', '0', '--by', 'executor:w1', '--dir', dir]);
    result = await runCli(['task', 'show', taskId, '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /A1 works/);

    result = await runCli(['task', 'add', '--title', 'Finish with proves', '--scope', 'bench/two',
      '--acceptance', 'A1: works', '--verification', 'true', '--by', 'coordinator:kim', '--dir', dir]);
    const second = /added (T-\d+)/.exec(result.stdout)[1];
    await runCli(['task', 'claim', second, '--by', 'executor:w1', '--dir', dir]);
    result = await runCli(['task', 'finish', second, '--run', 'true', '--disposition', 'clear',
      '--proves', 'A1', '--by', 'executor:w1', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /finished/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
