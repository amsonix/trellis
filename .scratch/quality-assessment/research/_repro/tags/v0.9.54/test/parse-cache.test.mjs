import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { clearTaskCache, parseTasks } from '../src/core/tasks.mjs';
import { cleanup, makeProject } from './helpers.mjs';

const board = (dir) => path.join(dir, '.trellis/docs/TASKS.md');

test('the cache keys on content, so a same-size edit with a restored mtime is seen', async () => {
  const dir = await makeProject('generic');
  try {
    clearTaskCache();
    const before = await parseTasks(dir);
    const original = before.tasks[0].title;
    assert.ok(original.length > 3);

    const file = board(dir);
    const { atime, mtime } = await stat(file);
    const text = await readFile(file, 'utf8');
    const swapped = `${original.slice(0, -1)}${original.endsWith('X') ? 'Y' : 'X'}`;
    assert.equal(swapped.length, original.length, 'the edit must not change the size');
    await writeFile(file, text.replace(original, swapped));
    await utimes(file, atime, mtime);

    const after = await parseTasks(dir);
    assert.equal(after.tasks[0].title, swapped);
  } finally {
    clearTaskCache();
    await cleanup(dir);
  }
});

test('a cached parse is cloned, so a caller mutation does not leak', async () => {
  const dir = await makeProject('generic');
  try {
    clearTaskCache();
    const first = await parseTasks(dir);
    first.tasks[0].title = 'MUTATED';
    const second = await parseTasks(dir);
    assert.notEqual(second.tasks[0].title, 'MUTATED');
  } finally {
    clearTaskCache();
    await cleanup(dir);
  }
});
