import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { projectStatus } from '../src/core/project.mjs';
import { approveGate } from '../src/core/gates.mjs';
import { addRecord } from '../src/core/records.mjs';
import { clearTaskCache } from '../src/core/tasks.mjs';
import { cleanup, makeProject } from './helpers.mjs';

const board = (dir) => path.join(dir, '.trellis/docs/TASKS.md');

test('status reports board and record health', async () => {
  const dir = await makeProject('generic');
  try {
    await addRecord(dir, { kind: 'gap', text: 'T-001 error path', by: 'executor:a' });
    const status = await projectStatus(dir);
    assert.ok(status.health.board.bytes > 0);
    assert.equal(status.health.board.rows, 1);
    assert.equal(status.health.records.total, 1);
    assert.equal(status.health.records.open, 1);
    // filed from nothing, but its text names a task
    assert.equal(status.health.records.fromTask, 0);
    assert.equal(status.health.records.linkable, 1);
    assert.equal(status.health.records.fromTaskCoverage, 0);
  } finally {
    clearTaskCache();
    await cleanup(dir);
  }
});

test('an oversized board raises a warning in health and in attention', async () => {
  const dir = await makeProject('generic');
  try {
    const file = board(dir);
    const text = await readFile(file, 'utf8');
    const filler = 'x'.repeat(2 * 1024 * 1024);
    await writeFile(file, text.replace('Build, test, and lint pass', filler));
    clearTaskCache();

    const status = await projectStatus(dir);
    const codes = status.health.board.warnings.map((warning) => warning.code);
    assert.ok(codes.includes('BOARD_LARGE'), JSON.stringify(codes));
    assert.ok(status.attention.some((item) => item.code === 'BOARD_LARGE'));
  } finally {
    clearTaskCache();
    await cleanup(dir);
  }
});

test('status still reports a stale gate after the gate-changes reuse', async () => {
  const dir = await makeProject('generic');
  try {
    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
      ['G3', 'human:alice']
    ]) await approveGate(dir, gate, { by });

    const file = board(dir);
    const text = await readFile(file, 'utf8');
    const rows = text.split('\n');
    const row = rows.find((line) => line.startsWith('| T-001'));
    rows.splice(rows.indexOf(row) + 1, 0, row.replace('T-001', 'T-777'));
    await writeFile(file, rows.join('\n'));
    clearTaskCache();

    const status = await projectStatus(dir);
    assert.ok(
      status.checks.blocking.some((item) => item.code === 'GATE_STALE'),
      JSON.stringify(status.checks.blocking.map((item) => item.code))
    );
  } finally {
    clearTaskCache();
    await cleanup(dir);
  }
});
