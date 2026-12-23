import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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

async function claimed(dir) {
  const claimed = await run(dir, ['task', 'claim', 'T-001', '--by', 'executor:w1']);
  assert.equal(claimed.code, 0, claimed.stderr);
}

test('--clear is the disposition clear alias and writes no record', async () => {
  const dir = await makeProject('generic');
  try {
    await claimed(dir);
    const finished = await run(dir, [
      'task', 'finish', 'T-001', '--run', 'true', '--clear', '--by', 'executor:w1', '--json'
    ]);
    assert.equal(finished.code, 0, finished.stderr);
    const envelope = JSON.parse(finished.stdout);
    assert.equal(envelope.ok, true);
    assert.deepEqual(envelope.data.records, []);
    assert.equal(envelope.data.task.status, 'done');

    const records = await run(dir, ['record', 'list', '--json']);
    assert.deepEqual(JSON.parse(records.stdout).data, []);
  } finally {
    await cleanup(dir);
  }
});

test('--clear cannot be combined with --gap or --decision', async () => {
  const dir = await makeProject('generic');
  try {
    await claimed(dir);
    const wrongCommand = await run(dir, ['status', '--clear']);
    assert.equal(wrongCommand.code, 2);
    assert.match(wrongCommand.stderr, /does not take --clear/);
    for (const extra of [['--gap', 'left open'], ['--decision', 'which way?']]) {
      const refused = await run(dir, ['task', 'finish', 'T-001', '--run', 'true', '--clear', ...extra, '--by', 'executor:w1']);
      assert.equal(refused.code, 2, `${extra[0]} should be a usage error`);
      assert.match(refused.stderr, /--clear/);
    }
    const shown = await run(dir, ['task', 'show', 'T-001', '--json']);
    assert.equal(JSON.parse(shown.stdout).data.task.status, 'in_progress');
  } finally {
    await cleanup(dir);
  }
});

test('--clear does not hide a failed verification', async () => {
  const dir = await makeProject('generic');
  try {
    const script = path.join(dir, 'fail.mjs');
    await writeFile(script, 'process.exit(1);\n');
    await claimed(dir);
    const failed = await run(dir, [
      'task', 'finish', 'T-001', '--run', `"${process.execPath}" "${script}"`,
      '--clear', '--by', 'executor:w1', '--json'
    ]);
    assert.equal(failed.code, 3);
    assert.equal(JSON.parse(failed.stdout).error.code, 'TASK_FINISH_FAILED');
    const shown = await run(dir, ['task', 'show', 'T-001', '--json']);
    assert.equal(JSON.parse(shown.stdout).data.task.status, 'in_progress');
  } finally {
    await cleanup(dir);
  }
});

test('--clear leaves an open decision for a human', async () => {
  const dir = await makeProject('generic');
  try {
    await claimed(dir);
    const asked = await run(dir, ['task', 'ask', 'T-001', '--question', 'which way?', '--by', 'executor:w1']);
    assert.equal(asked.code, 0, asked.stderr);
    const finished = await run(dir, [
      'task', 'finish', 'T-001', '--run', 'true', '--clear', '--by', 'executor:w1'
    ]);
    assert.equal(finished.code, 0, finished.stderr);
    const records = JSON.parse((await run(dir, ['record', 'list', '--json'])).stdout).data;
    assert.equal(records.length, 1);
    assert.equal(records[0].kind, 'decision');
    assert.equal(records[0].status, 'open');
  } finally {
    await cleanup(dir);
  }
});
