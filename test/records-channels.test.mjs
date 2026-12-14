import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initProject } from '../src/core/project.mjs';
import { approveGate } from '../src/core/gates.mjs';
import { claimTask } from '../src/core/mutations.mjs';
import { addRecord } from '../src/core/records.mjs';

// Round-2 assessment: after claiming a task its open records vanished from
// `next`; `task show` used the narrow fromTask channel and missed records that
// name the task in their text; the human `status` always printed 0 open.
const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

async function cli(dir, args) {
  const { stdout } = await execFileAsync(process.execPath, [bin, ...args, '--dir', dir], {
    maxBuffer: 64 * 1024 * 1024
  });
  return stdout;
}

async function ready(dir) {
  await initProject({ dir, name: 'channels', profile: 'generic' });
  for (const [gate, by] of [
    ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
    ['G3', 'human:alice'], ['G4', 'coordinator:kim']
  ]) await approveGate(dir, gate, { by });
}

test('claiming a task keeps its records in next', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-chan-'));
  try {
    await ready(dir);
    await claimTask(dir, 'T-001', { by: 'executor:w1' });
    await addRecord(dir, { kind: 'gap', text: 'about T-001', by: 'executor:w1' });
    const data = JSON.parse(await cli(dir, ['next', '--json'])).data;
    assert.equal(data.tasks.length, 1);
    assert.deepEqual(data.tasks[0].records.open.map((record) => record.id), ['R-001']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('task show uses the wide channel and status prints the real open count', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-chan-'));
  try {
    await ready(dir);
    await addRecord(dir, { kind: 'gap', text: 'names T-001 in the body', by: 'executor:w1' });
    await addRecord(dir, { kind: 'gap', text: 'from the task', fromTask: 'T-001', by: 'executor:w1' });
    const shown = JSON.parse(await cli(dir, ['task', 'show', 'T-001', '--json'])).data;
    assert.deepEqual(shown.records.map((record) => record.id).sort(), ['R-001', 'R-002']);
    const human = await cli(dir, ['status']);
    assert.match(human, /records 2 open/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('task answer prints the task status, not undefined', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-chan-'));
  try {
    await ready(dir);
    await claimTask(dir, 'T-001', { by: 'executor:w1' });
    await cli(dir, ['task', 'ask', 'T-001', '--question', 'which way?', '--by', 'executor:w1']);
    const out = await cli(dir, ['task', 'answer', 'R-001', '--decision', 'this way', '--follow-up', 'none', '--by', 'human:alice']);
    assert.match(out, /answered R-001; T-001 is in_progress/);
    assert.ok(!out.includes('undefined'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
