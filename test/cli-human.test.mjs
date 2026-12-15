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
import { addRecord } from '../src/core/records.mjs';

// The human `next` output for a ready batch (and its records) was uncovered;
// it is the surface an agent reads most.
const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

async function cli(dir, args) {
  const { stdout } = await execFileAsync(process.execPath, [bin, ...args, '--dir', dir], {
    maxBuffer: 64 * 1024 * 1024
  });
  return stdout;
}

test('human next lists the tasks and their records', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-human-'));
  try {
    await initProject({ dir, name: 'human', profile: 'generic' });
    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
      ['G3', 'human:alice'], ['G4', 'coordinator:kim']
    ]) await approveGate(dir, gate, { by });
    await addRecord(dir, { kind: 'gap', text: 'needs a look', fromTask: 'T-001', by: 'executor:w1' });
    const output = await cli(dir, ['next']);
    assert.match(output, /next tasks:/);
    assert.match(output, /T-001 Bootstrap the project/);
    assert.match(output, /open R-001 \[gap\] needs a look/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
