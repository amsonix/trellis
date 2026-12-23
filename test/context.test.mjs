import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { approveGate } from '../src/core/gates.mjs';
import { addTask, askTask, claimTask } from '../src/core/mutations.mjs';
import { projectContext } from '../src/core/project.mjs';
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

// A read command must leave the ledger byte-identical. Comparing every file
// catches an accidental lock, audit entry, lease refresh or state rewrite that
// a status-only assertion would miss.
async function snapshot(dir) {
  const entries = (await readdir(dir, { recursive: true })).sort();
  const out = {};
  for (const entry of entries) {
    const full = path.join(dir, entry);
    if (!(await stat(full)).isFile()) continue;
    out[entry] = createHash('sha256').update(await readFile(full)).digest('hex');
  }
  return out;
}

test('context aggregates the project without writing the ledger', async () => {
  const dir = await makeProject('generic');
  try {
    const before = await snapshot(path.join(dir, '.trellis'));
    const data = await projectContext(dir, { role: 'executor' });
    assert.equal(data.stage, 'intake');
    assert.equal(data.gate.id, 'G0');
    assert.equal(data.gate.needsUser, true);
    assert.equal(data.next.kind, 'gate');
    assert.equal(data.next.needsUser, true);
    assert.deepEqual(data.tasks.candidates, []);
    assert.ok(data.read.some((item) => item.endsWith('PROJECT.md')));
    assert.ok(data.guide);
    const after = await snapshot(path.join(dir, '.trellis'));
    assert.deepEqual(after, before);
  } finally {
    await cleanup(dir);
  }
});

test('context returns the candidate set and a concrete next command', async () => {
  const dir = await makeProject('generic');
  try {
    await approvePlan(dir);
    const data = await projectContext(dir, { role: 'executor:alice' });
    assert.equal(data.stage, 'executing');
    assert.equal(data.role, 'executor:alice');
    assert.equal(data.tasks.candidates[0].id, 'T-001');
    assert.ok(data.tasks.candidates[0].read.includes('.trellis/docs/TASKS.md'));
    assert.equal(data.next.needsUser, false);
    assert.match(data.next.command, /^trellis task claim T-001 --by executor:<name>$/);

    // The role filter is the same one `next --role` applies: a reviewer has no
    // executor-ready task, so the context reports none instead of guessing.
    const reviewer = await projectContext(dir, { role: 'reviewer' });
    assert.equal(reviewer.tasks.totalReady, 0);
  } finally {
    await cleanup(dir);
  }
});

test('context shows an active task, its lease and an open decision', async () => {
  const dir = await makeProject('generic');
  try {
    await approvePlan(dir);
    await claimTask(dir, 'T-001', { by: 'executor:alice' });
    await askTask(dir, 'T-001', { question: 'which way?', by: 'executor:alice' });
    const data = await projectContext(dir, { role: 'executor:alice' });
    assert.equal(data.tasks.active.length, 1);
    assert.equal(data.tasks.active[0].id, 'T-001');
    assert.equal(data.tasks.active[0].lease.actor, 'executor:alice');
    assert.equal(data.leases.mine[0].taskId, 'T-001');
    assert.ok(data.records.open.some((record) => record.kind === 'decision' && record.id === 'R-001'));
    assert.ok(data.records.decisionsNeedingHuman.some((record) => record.id === 'R-001'));
    assert.match(data.tasks.active[0].finishCommand, /--clear/);
  } finally {
    await cleanup(dir);
  }
});

test('context names a lease conflict on a ready task', async () => {
  const dir = await makeProject('generic');
  try {
    await approvePlan(dir);
    await addTask(dir, {
      title: 'Overlapping work', scope: 'src/other', acceptance: 'a', verification: 'manual',
      by: 'coordinator:kim'
    });
    await claimTask(dir, 'T-001', { by: 'executor:alice' });
    const data = await projectContext(dir, { role: 'executor:bob' });
    const conflict = data.tasks.excluded.find((item) => item.id === 'T-002');
    assert.ok(conflict, 'the lease-blocked task must be named');
    assert.equal(conflict.code, 'LEASE_CONFLICT');
    assert.deepEqual(conflict.heldBy, ['T-001']);
  } finally {
    await cleanup(dir);
  }
});

test('context refuses a directory that is not a Trellis project', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-context-'));
  try {
    await assert.rejects(() => projectContext(dir), (error) => error.code === 'UNAVAILABLE');
  } finally {
    await cleanup(dir);
  }
});

test('the CLI exposes context as text and JSON', async () => {
  const dir = await makeProject('generic');
  try {
    const json = await run(dir, ['context', '--role', 'executor', '--json']);
    assert.equal(json.code, 0, json.stderr);
    const envelope = JSON.parse(json.stdout);
    assert.equal(envelope.ok, true);
    assert.equal(envelope.command, 'context');
    assert.equal(envelope.data.stage, 'intake');
    assert.equal(envelope.data.project.profile, 'generic');

    const text = await run(dir, ['context', '--role', 'executor']);
    assert.equal(text.code, 0, text.stderr);
    assert.match(text.stdout, /Stage:/);
    assert.match(text.stdout, /Gate:/);
    assert.match(text.stdout, /Next:/);

    const help = await run(dir, ['help', 'context']);
    assert.match(help.stdout, /trellis context/);
  } finally {
    await cleanup(dir);
  }
});
