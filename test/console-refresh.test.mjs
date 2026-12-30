import test from 'node:test';
import assert from 'node:assert/strict';
import { pollConsole } from '../src/console/app.mjs';

test('a controlled clock bounds polling, stale samples never renew and reconnect restores updates', async () => {
  let now = 10000, tick, expire, abort, active, calls = 0;
  const samples = [], errors = [];
  let at = now;
  const runtime = {
    now: () => now,
    interval(fn, ms) { assert.equal(ms, 2000); tick = fn; },
    timeout(fn, ms) { if (ms === 2000) abort = fn; else { assert.equal(ms, 8000); expire = fn; } },
    clear() {},
    async fetch(url, { signal, headers }) {
      calls++;
      assert.equal(headers['x-trellis-console'], '1');
      if (at === null) return new Promise((_, reject) => {
        active = signal;
        signal.addEventListener('abort', () => reject(signal.reason));
      });
      return { ok: true, json: async () => ({ version: 1, sampledAt: new Date(at).toISOString(), tasks: [] }) };
    }
  };
  const { first, refresh } = pollConsole(data => samples.push(data), (...args) => errors.push(args), runtime);
  await first;
  assert.equal(samples.length, 1);
  now += 2000;
  await tick();
  assert.equal(samples.length, 1);
  assert.equal(errors.at(-1)[0], false);
  now += 2000;
  at = null;
  const pending = tick();
  await tick();
  assert.equal(calls, 3);
  now += 2000;
  abort();
  await pending;
  assert.ok(active.aborted);
  now += 2000;
  expire();
  assert.equal(errors.at(-1)[0], true);
  at = now;
  await refresh();
  assert.equal(samples.length, 2);
});
