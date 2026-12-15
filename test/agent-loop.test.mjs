import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initProject } from '../src/core/project.mjs';
import { approveGate } from '../src/core/gates.mjs';

// The skill's main loop: read status, take the next task, claim it, record
// evidence, finish, and read next again. Round 7 found this loop was covered by
// two narrow doc tests only, so this walks the documented path end to end.
const execFileAsync = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const bin = path.join(root, 'bin/trellis.mjs');

async function cli(dir, args) {
  const { stdout } = await execFileAsync(process.execPath, [bin, ...args, '--dir', dir], {
    maxBuffer: 64 * 1024 * 1024
  });
  return stdout;
}

test('the skill loop: status, next, claim, evidence, finish, next', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-loop-'));
  try {
    await initProject({ dir, name: 'loop', profile: 'generic' });
    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
      ['G3', 'human:alice'], ['G4', 'coordinator:kim']
    ]) await approveGate(dir, gate, { by });

    const status = JSON.parse(await cli(dir, ['status', '--json'])).data;
    assert.equal(status.stage, 'executing');

    const next = JSON.parse(await cli(dir, ['next', '--json'])).data;
    assert.equal(next.kind, 'tasks');
    const taskId = next.tasks[0].id;
    assert.ok(taskId);

    await cli(dir, ['task', 'claim', taskId, '--by', 'executor:w1']);
    await cli(dir, ['evidence', 'add', '--task', taskId, '--kind', 'test', '--uri', 'manual',
      '--verdict', 'pass', '--by', 'executor:w1']);
    await cli(dir, ['task', 'finish', taskId, '--run', 'true', '--disposition', 'clear', '--by', 'executor:w1']);

    const shown = JSON.parse(await cli(dir, ['task', 'show', taskId, '--json'])).data;
    assert.equal(shown.task.status, 'done');

    const again = JSON.parse(await cli(dir, ['next', '--json'])).data;
    assert.notEqual(again.kind, 'tasks', 'a finished task must not be offered again');

    // The documented prompt in the skill points at the same commands this test ran.
    const skill = await readFile(path.join(root, 'skills/trellis/SKILL.md'), 'utf8');
    for (const command of ['task claim', 'evidence add', 'task finish']) {
      assert.ok(skill.includes(command), `SKILL.md no longer mentions ${command}`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
