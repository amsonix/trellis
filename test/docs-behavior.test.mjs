import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initProject } from '../src/core/project.mjs';
import { approveGate } from '../src/core/gates.mjs';
import { claimTask, addTask } from '../src/core/mutations.mjs';
import { runCli } from './cli-inproc.mjs';

// Round 6 said the docs tests only asserted that a phrase was absent. These
// tests run the documented behaviour and assert the document states it, so a
// change on either side fails.
const execFileAsync = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const bin = path.join(root, 'bin/trellis.mjs');

async function cli(dir, args) {
  const { stdout } = await execFileAsync(process.execPath, [bin, ...args, '--dir', dir], {
    maxBuffer: 64 * 1024 * 1024
  });
  return stdout;
}

async function admitted(dir) {
  for (const [gate, by] of [
    ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
    ['G3', 'human:alice'], ['G4', 'coordinator:kim']
  ]) await approveGate(dir, gate, { by });
}

test('ask leaves the task status unchanged, and the docs say so', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-doc-'));
  try {
    await initProject({ dir, name: 'doc', profile: 'generic' });
    await admitted(dir);
    await claimTask(dir, 'T-001', { by: 'executor:w1' });
    const before = JSON.parse(await cli(dir, ['task', 'show', 'T-001', '--json'])).data.task.status;
    await cli(dir, ['task', 'ask', 'T-001', '--question', 'which way?', '--by', 'executor:w1']);
    const after = JSON.parse(await cli(dir, ['task', 'show', 'T-001', '--json'])).data.task.status;
    assert.equal(after, before);
    assert.equal(after, 'in_progress');

    const spec = await readFile(path.join(root, 'SPEC.md'), 'utf8');
    const readme = await readFile(path.join(root, 'README.md'), 'utf8');
    const agents = await readFile(path.join(root, 'AGENTS.md'), 'utf8');
    assert.match(spec, /leaves the task status unchanged/);
    assert.match(readme, /without changing\s+the task's status/);
    assert.match(agents, /without changing the task's status/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('next is bounded as documented, and the spec says so', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-doc-'));
  try {
    await initProject({ dir, name: 'doc', profile: 'generic' });
    await admitted(dir);
    for (let i = 0; i < 12; i += 1) {
      await addTask(dir, {
        title: `Batch ${i}`, scope: `bench/b${i}`, acceptance: 'a', verification: 'true', by: 'coordinator:kim'
      });
    }
    const next = JSON.parse(await cli(dir, ['next', '--json'])).data;
    assert.equal(next.tasks.length, 10);
    assert.equal(next.truncated, true);
    assert.ok(next.tasksTotal > 10);

    const spec = await readFile(path.join(root, 'SPEC.md'), 'utf8');
    assert.match(spec, /at most 10 tasks by default/);
    assert.match(spec, /tasksTotal/);
    assert.match(spec, /truncated/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


test('task finish needs passing evidence for every acceptance, and the docs say so', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-doc-'));
  try {
    await initProject({ dir, name: 'doc', profile: 'generic' });
    await admitted(dir);
    await claimTask(dir, 'T-001', { by: 'executor:w1' });
    await runCli(['task', 'edit', 'T-001', '--acceptance', 'A1: build passes; A2: tests pass',
      '--by', 'coordinator:kim', '--dir', dir]);
    const refused = await runCli(['task', 'finish', 'T-001', '--run', 'true', '--disposition', 'clear',
      '--by', 'executor:w1', '--dir', dir]);
    assert.equal(refused.code, 3);
    assert.match(refused.stderr, /EVIDENCE_REQUIRED/);
    await runCli(['evidence', 'add', '--task', 'T-001', '--kind', 'test', '--uri', 'manual',
      '--verdict', 'pass', '--proves', 'A1,A2', '--by', 'executor:w1', '--dir', dir]);
    const done = await runCli(['task', 'finish', 'T-001', '--run', 'true', '--disposition', 'clear',
      '--by', 'executor:w1', '--dir', dir]);
    assert.equal(done.code, 0, done.stderr);

    const agents = await readFile(path.join(root, 'AGENTS.md'), 'utf8');
    const readme = await readFile(path.join(root, 'README.md'), 'utf8');
    assert.match(agents, /A `done` report needs passing evidence/);
    assert.match(readme, /record passing evidence before a `done` report/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a gate approver must not be the producer, and the docs say so', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-doc-'));
  try {
    await initProject({ dir, name: 'doc', profile: 'generic' });
    const first = await runCli(['gate', 'G0', '--approve', '--by', 'human:alice', '--dir', dir]);
    assert.equal(first.code, 0, first.stderr);
    const refused = await runCli(['gate', 'G1', '--approve', '--by', 'executor:w1', '--dir', dir]);
    assert.equal(refused.code, 3);
    assert.match(refused.stderr, /GATE_APPROVER/);
    const allowed = await runCli(['gate', 'G1', '--approve', '--by', 'architect:ann', '--dir', dir]);
    assert.equal(allowed.code, 0, allowed.stderr);

    const agents = await readFile(path.join(root, 'AGENTS.md'), 'utf8');
    assert.match(agents, /Do not approve a gate for work you produced/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
