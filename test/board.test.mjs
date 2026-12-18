import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { boardStats } from '../src/core/board.mjs';
import { clearTaskCache, parseTasks } from '../src/core/tasks.mjs';
import { cleanup, makeProject } from './helpers.mjs';

const board = (dir) => path.join(dir, '.trellis/docs/TASKS.md');

async function addProseColumn(dir) {
  const file = board(dir);
  const text = await readFile(file, 'utf8');
  const lines = text.split('\n');
  const out = lines.map((line) => {
    if (!line.startsWith('|')) return line;
    if (/^\|\s*[-: ]+\s*\|/.test(line)) return `${line} --- |`;
    return `${line} some prose |`;
  });
  await writeFile(file, out.join('\n'));
  clearTaskCache();
}

test('board stats ranks columns by bytes and flags a large board', async () => {
  const dir = await makeProject('generic');
  try {
    await addProseColumn(dir);
    const stats = await boardStats(dir);
    assert.equal(stats.rows, 1);
    const prose = stats.columns.find((column) => column.name === 'some prose');
    assert.ok(prose, JSON.stringify(stats.columns.map((c) => c.name)));
    assert.ok(prose.bytes > 0);
    for (let i = 1; i < stats.columns.length; i += 1) {
      assert.ok(stats.columns[i - 1].bytes >= stats.columns[i].bytes, 'columns must be ranked');
    }
    assert.ok(Array.isArray(stats.warnings));
  } finally {
    clearTaskCache();
    await cleanup(dir);
  }
});
