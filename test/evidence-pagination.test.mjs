import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initProject } from '../src/core/project.mjs';
import { addEvidence } from '../src/core/mutations.mjs';

// Evidence had no bound; on a real project 2,041 records meant a 1.34 MB
// default response, the largest of any read command.
const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

async function cli(dir, args) {
  const { stdout } = await execFileAsync(process.execPath, [bin, ...args, '--dir', dir], { maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(stdout);
}

test('evidence list pages, reports totals and can return everything', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-ev-page-'));
  try {
    await initProject({ dir, name: 'evpage', profile: 'generic' });
    for (let i = 0; i < 205; i += 1) {
      await addEvidence(dir, { taskId: 'T-001', kind: 'test', uri: `u${i}`, verdict: 'pass', by: 'executor:w1' });
    }
    const first = await cli(dir, ['evidence', 'list', '--json']);
    assert.equal(first.data.items.length, 200);
    assert.equal(first.data.total, 205);
    assert.equal(first.data.truncated, true);

    const all = await cli(dir, ['evidence', 'list', '--limit', '0', '--json']);
    assert.equal(all.data.items.length, 205);

    const two = await cli(dir, ['evidence', 'list', '--limit', '2', '--json']);
    assert.equal(two.data.items.length, 2);
    assert.equal(two.meta.truncated, true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
