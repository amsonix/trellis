import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { approveGate } from '../src/core/gates.mjs';
import { addTask, startTask } from '../src/core/mutations.mjs';
import { leaseStatus } from '../src/core/lease.mjs';
import { parseTasks } from '../src/core/tasks.mjs';
import { cleanup, makeProject } from './helpers.mjs';

const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

async function run(dir, args) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [bin, ...args], { cwd: dir });
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
  }
}

async function approvePlan(dir) {
  for (const [gate, by] of [
    ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
    ['G3', 'human:alice'], ['G4', 'coordinator:kim']
  ]) await approveGate(dir, gate, { by });
}

test('task start claims the task next names and returns the work package', async () => {
  const dir = await makeProject('generic');
  try {
    await approvePlan(dir);
    const data = await startTask(dir, 'T-001', { by: 'executor:alice' });
    assert.equal(data.task.status, 'in_progress');
    assert.equal(data.lease.actor, 'executor:alice');
    assert.equal(data.start.role, 'executor');
    assert.equal(data.start.candidate.id, 'T-001');
    assert.match(data.work.finish, /task finish T-001/);
    assert.equal((await leaseStatus(dir)).length, 1);
  } finally {
    await cleanup(dir);
  }
});

test('before G4 task start refuses and leaves no lease or status change', async () => {
  const dir = await makeProject('generic');
  try {
    const before = (await parseTasks(dir)).tasks[0];
    await assert.rejects(
      () => startTask(dir, 'T-001', { by: 'executor:alice' }),
      (error) => {
        assert.equal(error.code, 'TASK_NOT_IN_NEXT');
        assert.equal(error.details.gate, 'G0');
        assert.match(error.message, /candidate set/);
        return true;
      }
    );
    assert.deepEqual(await leaseStatus(dir), []);
    const after = (await parseTasks(dir)).tasks[0];
    assert.equal(after.status, before.status);
  } finally {
    await cleanup(dir);
  }
});

test('a role that next does not offer the task cannot start it', async () => {
  const dir = await makeProject('generic');
  try {
    await approvePlan(dir);
    await assert.rejects(
      () => startTask(dir, 'T-001', { by: 'reviewer:rita' }),
      (error) => error.code === 'TASK_NOT_IN_NEXT'
    );
    assert.deepEqual(await leaseStatus(dir), []);
    assert.equal((await parseTasks(dir)).tasks[0].status, 'todo');
  } finally {
    await cleanup(dir);
  }
});

test('task start refuses an unknown task before selection', async () => {
  const dir = await makeProject('generic');
  try {
    await assert.rejects(
      () => startTask(dir, 'T-999', { by: 'executor:alice' }),
      (error) => error.code === 'TASK_UNKNOWN'
    );
  } finally {
    await cleanup(dir);
  }
});

test('task start narrows the lease with --paths inside the scope', async () => {
  const dir = await makeProject('generic');
  try {
    await approvePlan(dir);
    const data = await startTask(dir, 'T-001', { by: 'executor:alice', paths: 'src' });
    assert.deepEqual(data.lease.domains, ['src']);
  } finally {
    await cleanup(dir);
  }
});

test('task start cannot bypass a held lease', async () => {
  const dir = await makeProject('generic');
  try {
    await approvePlan(dir);
    await startTask(dir, 'T-001', { by: 'executor:alice' });
    await addTask(dir, {
      title: 'Overlapping work', scope: 'src/other', acceptance: 'a', verification: 'manual',
      by: 'coordinator:kim'
    });
    await assert.rejects(
      () => startTask(dir, 'T-002', { by: 'executor:bob' }),
      (error) => error.code === 'TASK_NOT_IN_NEXT'
    );
    assert.equal((await leaseStatus(dir)).length, 1);
    assert.equal((await parseTasks(dir)).tasks.find((task) => task.id === 'T-002').status, 'todo');
  } finally {
    await cleanup(dir);
  }
});

test('the CLI exposes task start', async () => {
  const dir = await makeProject('generic');
  try {
    await approvePlan(dir);
    const started = await run(dir, ['task', 'start', 'T-001', '--by', 'executor:alice', '--json']);
    assert.equal(started.code, 0, started.stderr);
    const envelope = JSON.parse(started.stdout);
    assert.equal(envelope.ok, true);
    assert.equal(envelope.data.start.candidate.id, 'T-001');
    assert.equal(envelope.data.task.status, 'in_progress');

    const help = await run(dir, ['help', 'task', 'start']);
    assert.match(help.stdout, /trellis task start/);
  } finally {
    await cleanup(dir);
  }
});
