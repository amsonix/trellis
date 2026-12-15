/**
 * Cross-process, re-entrant lock for one project's ledger.
 *
 * A lock file at `.trellis/.lock` serializes processes; an AsyncLocalStorage
 * marker lets the same async call stack re-enter (e.g. `claimTask` calling
 * `acquireLease`) without deadlocking, while parallel calls in the same process
 * queue behind each other.
 */
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { openExclusive, readText, removeFile, statIfExists, touch } from './util.mjs';
import { assertCanonicalBoard } from './canonical.mjs';

const LOCK_FILE = '.trellis/.lock';
const STALE_MS = 20_000;
const TIMEOUT_MS = 60_000;
const RETRY_MS = 10;

const held = new AsyncLocalStorage();
const tails = new Map();

async function acquire(root) {
  await assertCanonicalBoard(root);
  const file = path.join(root, LOCK_FILE);
  const started = Date.now();
  for (;;) {
    try {
      const handle = await openExclusive(file);
      await handle.writeFile(JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
      const heartbeat = setInterval(() => {
        touch(file);
      }, 5000);
      heartbeat.unref?.();
      return async () => {
        clearInterval(heartbeat);
        await handle.close();
        await removeFile(file);
      };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      try {
        const stat = await statIfExists(file);
        if (stat && Date.now() - stat.mtimeMs > STALE_MS) {
          let alive = false;
          try {
            const owner = JSON.parse(await readText(file));
            if (Number.isInteger(owner.pid)) {
              process.kill(owner.pid, 0);
              alive = true;
            }
          } catch (probe) {
            // EPERM means the process exists but is owned by another user.
            alive = probe.code === 'EPERM';
          }
          if (!alive) {
            await removeFile(file);
            continue;
          }
        }
      } catch {
        // The holder removed it between open and stat; retry immediately.
      }
      if (Date.now() - started > TIMEOUT_MS) {
        throw new Error(`timed out waiting for the ledger lock at ${file}`);
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }
}

export function withLock(root, fn) {
  const key = path.resolve(root);
  if (held.getStore()?.has(key)) return fn();

  const previous = tails.get(key) ?? Promise.resolve();
  const run = previous.then(async () => {
    const release = await acquire(key);
    try {
      return await held.run(new Set([key]), fn);
    } finally {
      await release();
    }
  });
  tails.set(
    key,
    run.then(
      () => {},
      () => {}
    )
  );
  return run;
}
