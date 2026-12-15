import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { withLock } from '../src/core/lock.mjs';

const lockFile = (dir) => path.join(dir, '.trellis', '.lock');

// A missing re-entrancy fast path deadlocks instead of throwing, so bound the
// wait: the mutation must fail the suite quickly rather than hang it.
async function bounded(promise, ms = 3000) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`withLock did not return in ${ms}ms`)), ms);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

test('withLock is re-entrant in one call stack and serialises two callers', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-lock-'));
  try {
    await mkdir(path.join(dir, '.trellis'), { recursive: true });
    const inner = await bounded(withLock(dir, async () => withLock(dir, async () => 'inner')));
    assert.equal(inner, 'inner');

    const order = [];
    await Promise.all([
      withLock(dir, async () => {
        order.push('a-start');
        await new Promise((resolve) => setTimeout(resolve, 40));
        order.push('a-end');
      }),
      withLock(dir, async () => {
        order.push('b-start');
        order.push('b-end');
      })
    ]);
    assert.deepEqual(order, ['a-start', 'a-end', 'b-start', 'b-end']);
    await assert.rejects(() => stat(lockFile(dir)), { code: 'ENOENT' }, 'the lock is released');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('withLock reclaims a stale lock left by a dead process', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-lock-'));
  try {
    await mkdir(path.join(dir, '.trellis'), { recursive: true });
    await writeFile(lockFile(dir), JSON.stringify({ pid: 2_147_483_647, at: new Date().toISOString() }));
    const past = new Date(Date.now() - 60_000);
    await utimes(lockFile(dir), past, past);

    const result = await withLock(dir, async () => 'acquired');
    assert.equal(result, 'acquired');
    await assert.rejects(() => stat(lockFile(dir)), { code: 'ENOENT' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
