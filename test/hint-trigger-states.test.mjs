import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeProject, cleanup } from './helpers.mjs';
import { approveGate } from '../src/core/gates.mjs';
import { claimTask } from '../src/core/mutations.mjs';
import { addTask } from '../src/core/mutations.mjs';

// Round 6 found five hints that passed the exit-code check but did not clear
// the error they were attached to. These tests rebuild each trigger state and
// follow the hint's action, so "the hint fixes it" is now executable.
const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

async function cli(dir, args) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [bin, ...args, '--dir', dir], {
      maxBuffer: 64 * 1024 * 1024
    });
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
  }
}

async function admitted(dir) {
  for (const [gate, by] of [
    ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
    ['G3', 'human:alice'], ['G4', 'coordinator:kim']
  ]) await approveGate(dir, gate, { by });
}

test('EVIDENCE_REQUIRED hint path: add a pass, or retract the failed record first', async () => {
  const dir = await makeProject('generic');
  try {
    await admitted(dir);
    await claimTask(dir, 'T-001', { by: 'executor:w1' });
    const refused = await cli(dir, ['task', 'report', 'T-001', '--state', 'done', '--by', 'executor:w1']);
    assert.match(refused.stderr, /EVIDENCE_REQUIRED/);
    assert.match(refused.stderr, /evidence add --task <T-NNN>/);

    const added = await cli(dir, ['evidence', 'add', '--task', 'T-001', '--kind', 'test',
      '--uri', 'manual', '--verdict', 'pass', '--by', 'executor:w1']);
    assert.equal(added.code, 0, added.stderr);
    const done = await cli(dir, ['task', 'report', 'T-001', '--state', 'done', '--by', 'executor:w1']);
    assert.equal(done.code, 0, done.stderr);
  } finally {
    await cleanup(dir);
  }
});

test('TASK_FINISH_FAILED hint path: retract the failed evidence, then finish', async () => {
  const dir = await makeProject('generic');
  try {
    await admitted(dir);
    await claimTask(dir, 'T-001', { by: 'executor:w1' });
    const failed = await cli(dir, ['task', 'finish', 'T-001', '--run', 'false', '--disposition', 'clear', '--by', 'executor:w1']);
    assert.match(failed.stderr, /TASK_FINISH_FAILED/);
    assert.match(failed.stderr, /evidence retract/);

    const list = JSON.parse((await cli(dir, ['evidence', 'list', '--task', 'T-001', '--json'])).stdout);
    const bad = list.data.items.find((item) => item.verdict === 'fail');
    assert.ok(bad, 'the failed run must record fail evidence');
    const retract = await cli(dir, ['evidence', 'retract', bad.id, '--by', 'reviewer:rita', '--reason', 'replaced']);
    assert.equal(retract.code, 0, retract.stderr);
    const ok = await cli(dir, ['task', 'finish', 'T-001', '--run', 'true', '--disposition', 'clear', '--by', 'executor:w1']);
    assert.equal(ok.code, 0, ok.stderr);
  } finally {
    await cleanup(dir);
  }
});

test('TASK_BLOCKED_BY_DEPENDENCY hint path: --depends-on - clears the link', async () => {
  const dir = await makeProject('generic');
  try {
    await admitted(dir);
    await addTask(dir, {
      title: 'Later', scope: 'bench/later', acceptance: 'a', verification: 'true', by: 'coordinator:kim'
    });
    await cli(dir, ['task', 'edit', 'T-001', '--depends-on', 'T-002', '--by', 'coordinator:kim']);
    const refused = await cli(dir, ['task', 'claim', 'T-001', '--by', 'executor:w1']);
    assert.match(refused.stderr, /TASK_BLOCKED_BY_DEPENDENCY/);
    assert.match(refused.stderr, /--depends-on -/);

    const cleared = await cli(dir, ['task', 'edit', 'T-001', '--depends-on', '-', '--by', 'human:alice']);
    assert.equal(cleared.code, 0, cleared.stderr);
    const claimed = await cli(dir, ['task', 'claim', 'T-001', '--by', 'executor:w1']);
    assert.equal(claimed.code, 0, claimed.stderr);
  } finally {
    await cleanup(dir);
  }
});

test('TASK_STATE_LEGACY and TASK_STATUS_INVALID hints say to fix the row, and that works', async () => {
  for (const [bad, hintPattern, action] of [
    ['pending', /TASK_STATE_LEGACY[\s\S]*edit the Status cell/,
      ['task', 'report', 'T-001', '--state', 'todo', '--by', 'human:alice']],
    ['bogus', /TASK_STATUS_INVALID[\s\S]*fix the Status cell/,
      ['task', 'claim', 'T-001', '--by', 'executor:w1']]
  ]) {
    const dir = await makeProject('generic');
    try {
      await admitted(dir);
      const file = path.join(dir, '.trellis/docs/TASKS.md');
      const text = await readFile(file, 'utf8');
      const row = text.split('\n').find((line) => line.startsWith('| T-001'));
      const cells = row.split('|').map((cell) => cell.trim());
      cells[9] = bad; // status column
      const rowText = `| ${cells.slice(1, -1).join(' | ')} |`;
      await writeFile(file, text.replace(row, rowText));
      const { clearTaskCache } = await import('../src/core/tasks.mjs');
      clearTaskCache();

      const refused = await cli(dir, action);
      assert.match(refused.stderr, hintPattern);

      const fixed = await readFile(file, 'utf8');
      const fixedRow = fixed.split('\n').find((line) => line.startsWith('| T-001'));
      const fixedCells = fixedRow.split('|').map((cell) => cell.trim());
      fixedCells[9] = 'todo';
      const fixedText = `| ${fixedCells.slice(1, -1).join(' | ')} |`;
      await writeFile(file, fixed.replace(fixedRow, fixedText));
      clearTaskCache();
      const check = await cli(dir, ['check']);
      assert.equal(check.code, 0, check.stderr);
      const claimed = await cli(dir, ['task', 'claim', 'T-001', '--by', 'executor:w1']);
      assert.equal(claimed.code, 0, claimed.stderr);
    } finally {
      await cleanup(dir);
    }
  }
});
