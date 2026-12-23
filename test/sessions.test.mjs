import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { clearActiveTask, liveSession, readSessions, setActiveTask } from '../src/core/sessions.mjs';

async function blank() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-sessions-'));
  await mkdir(path.join(dir, '.trellis'), { recursive: true });
  return dir;
}

test('a missing or corrupt session file reads as empty', async () => {
  const dir = await blank();
  try {
    assert.deepEqual(await readSessions(dir), { schemaVersion: 1, sessions: {} });
    const file = path.join(dir, '.trellis/sessions.json');
    await writeFile(file, '{ nope');
    assert.deepEqual(await readSessions(dir), { schemaVersion: 1, sessions: {} });
    await writeFile(file, JSON.stringify({ schemaVersion: 1 }));
    assert.deepEqual(await readSessions(dir), { schemaVersion: 1, sessions: {} });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('liveSession rejects expired, other-root and missing entries', async () => {
  const dir = await blank();
  try {
    const now = Date.now();
    const ledger = {
      sessions: {
        ok: { taskId: 'T-001', actor: 'executor:a', root: dir, updatedAt: new Date(now).toISOString() },
        old: { taskId: 'T-001', actor: 'executor:a', root: dir, updatedAt: new Date(now - 120000).toISOString() },
        other: { taskId: 'T-001', actor: 'executor:a', root: '/elsewhere', updatedAt: new Date(now).toISOString() }
      }
    };
    assert.equal(liveSession(ledger, { session: 'missing', root: dir }), null);
    assert.equal(liveSession(ledger, { session: 'old', root: dir, ttlMinutes: 1 }), null);
    assert.equal(liveSession(ledger, { session: 'other', root: dir }), null);
    assert.equal(liveSession(ledger, { session: 'ok', root: dir }).taskId, 'T-001');

    const saved = process.env.TRELLIS_SESSION_TTL_MINUTES;
    process.env.TRELLIS_SESSION_TTL_MINUTES = '1';
    try {
      assert.equal(liveSession(ledger, { session: 'old', root: dir }), null);
    } finally {
      if (saved === undefined) delete process.env.TRELLIS_SESSION_TTL_MINUTES;
      else process.env.TRELLIS_SESSION_TTL_MINUTES = saved;
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('setActiveTask writes a pointer, prunes expired entries, and clear removes it', async () => {
  const dir = await blank();
  try {
    const file = path.join(dir, '.trellis/sessions.json');
    await writeFile(file, JSON.stringify({
      schemaVersion: 1,
      sessions: {
        stale: { taskId: 'T-009', actor: 'x:y', root: dir, updatedAt: '2000-01-01T00:00:00.000Z' }
      }
    }));
    const entry = await setActiveTask(dir, { session: 's1', taskId: 'T-001', actor: 'executor:a' });
    assert.equal(entry.taskId, 'T-001');
    const ledger = JSON.parse(await readFile(file, 'utf8'));
    assert.equal(ledger.sessions.stale, undefined);
    assert.equal(ledger.sessions.s1.actor, 'executor:a');

    assert.equal(await clearActiveTask(dir, { session: 's1' }), true);
    assert.equal(await clearActiveTask(dir, { session: 's1' }), false);
    assert.equal(await clearActiveTask(dir, {}), false);
    assert.equal(await setActiveTask(dir, { session: null, taskId: 'T-001' }), null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
