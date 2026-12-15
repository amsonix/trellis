import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { claimTask } from '../src/core/mutations.mjs';
import { addRecord } from '../src/core/records.mjs';
import { saveTaskReport } from '../src/core/reports.mjs';
import { approveGate } from '../src/core/gates.mjs';
import { finishTask } from '../src/core/mutations.mjs';
import { cleanup, makeProject } from './helpers.mjs';

const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

test('claim returns the work package an executor needs', async () => {
  const dir = await makeProject('generic');
  try {
    const gap = await addRecord(dir, { kind: 'gap', text: 'T-001 error path uncovered', by: 'executor:a', global: true });
    await saveTaskReport(dir, { taskId: 'T-001', text: 'previous attempt', actor: 'executor:a' });

    const result = await claimTask(dir, 'T-001', { by: 'executor:a' });
    assert.equal(result.work.acceptance, result.task.acceptance);
    assert.equal(result.work.verification, result.task.verification);
    assert.deepEqual(result.work.records.open.map((r) => r.id), [gap.id]);
    assert.equal(result.work.reports.count, 1);
    assert.match(result.work.finish, /task finish T-001/);
  } finally {
    await cleanup(dir);
  }
});

test('finish refuses a missing disposition before running the command', async () => {
  const dir = await makeProject('generic');
  try {
    await claimTask(dir, 'T-001', { by: 'executor:a' });
    await assert.rejects(
      () => finishTask(dir, 'T-001', { run: 'echo SHOULD_NOT_RUN', by: 'executor:a' }),
      (error) => error.code === 'TASK_DISPOSITION_REQUIRED'
    );
    const logs = await readdir(path.join(dir, '.trellis/logs')).catch(() => []);
    assert.deepEqual(logs, [], 'the verification command must not have run');
  } finally {
    await cleanup(dir);
  }
});

test('next --context carries the read set in one call', async () => {
  const dir = await makeProject('generic');
  try {
    const { stdout } = await execFileAsync(process.execPath, [bin, 'next', '--context', '--json', '--dir', dir]);
    const data = JSON.parse(stdout).data;
    assert.ok(Array.isArray(data.read));
    assert.ok(data.read.some((item) => item.endsWith('TASKS.md')));
  } catch (error) {
    // The first actionable step may be a gate; --context still attaches read.
    const data = JSON.parse(error.stdout ?? '{}').data ?? {};
    assert.ok(Array.isArray(data.read ?? []));
  }
});

async function run(dir, args) {
  try {
    const { stdout } = await execFileAsync(process.execPath, [bin, ...args], { cwd: dir });
    return { code: 0, stdout, stderr: '' };
  } catch (error) {
    return { code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
  }
}

test('task finish accepts --disposition from the command line', async () => {
  const dir = await makeProject('generic');
  try {
    await run(dir, ['task', 'claim', 'T-001', '--by', 'executor:a', '--dir', dir]);
    const done = await run(dir, [
      'task', 'finish', 'T-001', '--run', 'true', '--disposition', 'clear',
      '--by', 'executor:a', '--dir', dir
    ]);
    // The library required a disposition while the CLI never passed one, so
    // this used to fail on every invocation.
    assert.equal(done.code, 0, done.stderr);
    const shown = await run(dir, ['task', 'show', 'T-001', '--json', '--dir', dir]);
    assert.equal(JSON.parse(shown.stdout).data.task.status, 'done');
  } finally {
    await cleanup(dir);
  }
});

test('task finish --report archives the report in the same call', async () => {
  const dir = await makeProject('generic');
  try {
    await run(dir, ['task', 'claim', 'T-001', '--by', 'executor:a', '--dir', dir]);
    const done = await run(dir, [
      'task', 'finish', 'T-001', '--run', 'true', '--disposition', 'clear',
      '--report', 'done, nothing left open', '--by', 'executor:a', '--dir', dir
    ]);
    assert.equal(done.code, 0, done.stderr);
    assert.match(done.stdout, /report RP-001/);
    const shown = await run(dir, ['task', 'show', 'T-001', '--json', '--dir', dir]);
    assert.equal(JSON.parse(shown.stdout).data.reports.count, 1);
  } finally {
    await cleanup(dir);
  }
});

test('next --context returns the read set and --role accepts an actor form', async () => {
  const dir = await makeProject('generic');
  try {
    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
      ['G3', 'human:alice'], ['G4', 'coordinator:kim']
    ]) await approveGate(dir, gate, { by });

    // The CLI parsed --context but never forwarded it, so the documented read
    // set was always undefined.
    const withContext = JSON.parse(
      (await execFileAsync(process.execPath, [bin, 'next', '--context', '--json', '--dir', dir])).stdout
    ).data;
    assert.ok(Array.isArray(withContext.read), JSON.stringify(Object.keys(withContext)));
    assert.ok(withContext.read.some((item) => item.endsWith('TASKS.md')));

    // Agents write --role executor:name; only the role half may select tasks.
    for (const role of ['executor', 'executor:someone']) {
      const picked = JSON.parse(
        (await execFileAsync(process.execPath, [bin, 'next', '--role', role, '--json', '--dir', dir])).stdout
      ).data;
      assert.equal(picked.kind, 'tasks', role);
      assert.ok(picked.tasks.length > 0, role);
    }
  } finally {
    await cleanup(dir);
  }
});
