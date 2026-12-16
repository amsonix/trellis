import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initProject } from '../src/core/project.mjs';
import { addTask, claimTask, addTaskEvidence, reportTask } from '../src/core/mutations.mjs';
import { parseTasks, isTaskId } from '../src/core/tasks.mjs';
import { addRecord, listRecords } from '../src/core/records.mjs';
import { runCli } from './cli-inproc.mjs';

test('hash task ID mode allocates unique T-xxxxxxxx ids and works end to end', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-hash-'));
  try {
    await initProject({ dir, name: 'hashids', profile: 'generic', taskIdMode: 'hash' });
    const first = await addTask(dir, {
      title: 'Hashed one', scope: 'bench/hash1', acceptance: 'a', verification: 'true', by: 'coordinator:kim'
    });
    const second = await addTask(dir, {
      title: 'Hashed two', scope: 'bench/hash2', acceptance: 'a', verification: 'true', by: 'coordinator:kim'
    });
    assert.match(first.task.id, /^T-[0-9a-f]{8}$/);
    assert.match(second.task.id, /^T-[0-9a-f]{8}$/);
    assert.notEqual(first.task.id, second.task.id);

    await claimTask(dir, first.task.id, { by: 'executor:w1' });
    await addTaskEvidence(dir, {
      taskId: first.task.id, kind: 'test', uri: 'manual', verdict: 'pass', by: 'executor:w1',
      verificationLevel: 'machine', command: 'true', exitCode: 0
    });
    const done = await reportTask(dir, first.task.id, { state: 'done', by: 'executor:w1' });
    assert.equal(done.task.status, 'done');
    await addRecord(dir, { kind: 'gap', text: 'hashed record', fromTask: second.task.id, by: 'executor:w1' });
    assert.equal((await listRecords(dir, { related: second.task.id })).length, 1);
    assert.equal((await parseTasks(dir)).tasks.length, 3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the CLI selects hash mode; the default stays sequential', async () => {
  const hashed = await mkdtemp(path.join(os.tmpdir(), 'pp-hash-cli-'));
  const sequential = await mkdtemp(path.join(os.tmpdir(), 'pp-seq-cli-'));
  try {
    let result = await runCli(['init', hashed, '--name', 'hashcli', '--task-id-mode', 'hash']);
    assert.equal(result.code, 0, result.stderr);
    result = await runCli(['task', 'add', '--title', 'CLI hash', '--scope', 'bench/h', '--acceptance', 'a',
      '--verification', 'true', '--by', 'coordinator:kim', '--json', '--dir', hashed]);
    assert.equal(result.code, 0, result.stderr);
    const id = JSON.parse(result.stdout).data.task.id;
    assert.match(id, /^T-[0-9a-f]{8}$/);
    result = await runCli(['task', 'show', id, '--dir', hashed]);
    assert.equal(result.code, 0, result.stderr);

    await runCli(['init', sequential, '--name', 'seqcli']);
    result = await runCli(['task', 'add', '--title', 'CLI seq', '--scope', 'bench/s', '--acceptance', 'a',
      '--verification', 'true', '--by', 'coordinator:kim', '--json', '--dir', sequential]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).data.task.id, 'T-002');
    result = await runCli(['init', hashed, '--name', 'bad', '--task-id-mode', 'nope']);
    assert.equal(result.code, 2);
  } finally {
    await rm(hashed, { recursive: true, force: true });
    await rm(sequential, { recursive: true, force: true });
  }
});

test('isTaskId accepts sequential and hash forms and rejects other shapes', () => {
  assert.equal(isTaskId('T-001'), true);
  assert.equal(isTaskId('T-00a2b3c4'), true);
  assert.equal(isTaskId('T-1234567'), true);
  assert.equal(isTaskId('T-12a'), false);
  assert.equal(isTaskId('T-1234567g'), false);
  assert.equal(isTaskId('T-'), false);
});
