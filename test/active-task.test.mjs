import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { approveGate } from '../src/core/gates.mjs';
import { liveSession } from '../src/core/sessions.mjs';
import { cleanup, makeProject } from './helpers.mjs';

const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

async function run(dir, args, env = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [bin, ...args], {
      cwd: dir,
      env: { ...process.env, ...env }
    });
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
  }
}

async function approvePlan(dir) {
  for (const [gate, by] of [
    ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
    ['G3', 'human:alice'], ['G4', 'coordinator:kim']
  ]) await approveGate(dir, gate, { by });
}

async function executingProject() {
  const dir = await makeProject('generic');
  await approvePlan(dir);
  return dir;
}

const start = (dir, task, actor, session) =>
  run(dir, ['task', 'start', task, '--by', actor, '--session', session, '--json']);

test('task start binds a session and task show can omit the id', async () => {
  const dir = await executingProject();
  try {
    const started = await start(dir, 'T-001', 'executor:alice', 's1');
    assert.equal(started.code, 0, started.stderr);
    assert.equal(JSON.parse(started.stdout).data.start.session, 's1');

    const shown = await run(dir, ['task', 'show', '--session', 's1', '--json']);
    assert.equal(shown.code, 0, shown.stderr);
    assert.equal(JSON.parse(shown.stdout).data.task.id, 'T-001');
  } finally {
    await cleanup(dir);
  }
});

test('task finish and lease heartbeat can omit the id for the same actor', async () => {
  const dir = await executingProject();
  try {
    await start(dir, 'T-001', 'executor:alice', 's2');
    const beat = await run(dir, ['lease', 'heartbeat', '--by', 'executor:alice', '--session', 's2', '--json']);
    assert.equal(beat.code, 0, beat.stderr);
    assert.ok(JSON.parse(beat.stdout).data.heartbeatAt);

    const finished = await run(dir, [
      'task', 'finish', '--run', 'true', '--clear', '--by', 'executor:alice', '--session', 's2', '--json'
    ]);
    assert.equal(finished.code, 0, finished.stderr);
    assert.equal(JSON.parse(finished.stdout).data.task.status, 'done');
  } finally {
    await cleanup(dir);
  }
});

test('a different actor cannot use the session shortcut', async () => {
  const dir = await executingProject();
  try {
    await start(dir, 'T-001', 'executor:alice', 's3');
    const other = await run(dir, [
      'task', 'finish', '--run', 'true', '--clear', '--by', 'executor:bob', '--session', 's3', '--json'
    ]);
    assert.equal(other.code, 2);
    assert.match(JSON.parse(other.stdout).error.message, /no active task/);
    const shown = await run(dir, ['task', 'show', 'T-001', '--json']);
    assert.equal(JSON.parse(shown.stdout).data.task.status, 'in_progress');
  } finally {
    await cleanup(dir);
  }
});

test('a second start in one session is refused', async () => {
  const dir = await executingProject();
  try {
    await start(dir, 'T-001', 'executor:alice', 's4');
    const added = await run(dir, [
      'task', 'add', '--title', 'Second', '--scope', 'scripts/b', '--acceptance', 'a',
      '--verification', 'true', '--by', 'coordinator:kim'
    ]);
    assert.equal(added.code, 0, added.stderr);
    const second = await start(dir, 'T-002', 'executor:alice', 's4');
    assert.equal(second.code, 3);
    assert.equal(JSON.parse(second.stdout).error.code, 'SESSION_ACTIVE_TASK');
  } finally {
    await cleanup(dir);
  }
});

test('another session can hold another task', async () => {
  const dir = await executingProject();
  try {
    await start(dir, 'T-001', 'executor:alice', 's5');
    await run(dir, [
      'task', 'add', '--title', 'Second', '--scope', 'scripts/b', '--acceptance', 'a',
      '--verification', 'true', '--by', 'coordinator:kim'
    ]);
    const second = await start(dir, 'T-002', 'executor:bob', 's6');
    assert.equal(second.code, 0, second.stderr);
    assert.equal(JSON.parse((await run(dir, ['task', 'show', '--session', 's5', '--json'])).stdout).data.task.id, 'T-001');
    assert.equal(JSON.parse((await run(dir, ['task', 'show', '--session', 's6', '--json'])).stdout).data.task.id, 'T-002');
  } finally {
    await cleanup(dir);
  }
});

test('finishing the task invalidates the shortcut', async () => {
  const dir = await executingProject();
  try {
    await start(dir, 'T-001', 'executor:alice', 's7');
    await run(dir, ['task', 'finish', '--run', 'true', '--clear', '--by', 'executor:alice', '--session', 's7']);
    const shown = await run(dir, ['task', 'show', '--session', 's7', '--json']);
    assert.equal(shown.code, 2);
  } finally {
    await cleanup(dir);
  }
});

test('releasing the lease invalidates the shortcut', async () => {
  const dir = await executingProject();
  try {
    await start(dir, 'T-001', 'executor:alice', 's8');
    const released = await run(dir, ['lease', 'release', 'T-001', '--by', 'executor:alice']);
    assert.equal(released.code, 0, released.stderr);
    const shown = await run(dir, ['task', 'show', '--session', 's8', '--json']);
    assert.equal(shown.code, 2);
  } finally {
    await cleanup(dir);
  }
});

test('a takeover by another actor invalidates the shortcut', async () => {
  const dir = await executingProject();
  try {
    await start(dir, 'T-001', 'executor:alice', 's9');
    await run(dir, ['lease', 'release', 'T-001', '--by', 'executor:alice']);
    const taken = await run(dir, ['task', 'claim', 'T-001', '--by', 'executor:bob']);
    assert.equal(taken.code, 0, taken.stderr);
    const shown = await run(dir, ['task', 'show', '--session', 's9', '--json']);
    assert.equal(shown.code, 2);
  } finally {
    await cleanup(dir);
  }
});

test('an expired session pointer is ignored', async () => {
  const dir = await executingProject();
  try {
    await start(dir, 'T-001', 'executor:alice', 's10');
    const file = path.join(dir, '.trellis/sessions.json');
    const ledger = JSON.parse(await readFile(file, 'utf8'));
    ledger.sessions.s10.updatedAt = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    await writeFile(file, `${JSON.stringify(ledger)}\n`);
    const shown = await run(dir, ['task', 'show', '--session', 's10', '--json'], {
      TRELLIS_SESSION_TTL_MINUTES: '1'
    });
    assert.equal(shown.code, 2);
  } finally {
    await cleanup(dir);
  }
});

test('a corrupt session file costs the shortcut, not the command', async () => {
  const dir = await executingProject();
  try {
    await writeFile(path.join(dir, '.trellis/sessions.json'), '{ not json');
    const explicit = await run(dir, ['task', 'show', 'T-001', '--json']);
    assert.equal(explicit.code, 0, explicit.stderr);
    const shortcut = await run(dir, ['task', 'show', '--session', 's11', '--json']);
    assert.equal(shortcut.code, 2);
  } finally {
    await cleanup(dir);
  }
});

test('a session pointer is scoped to its project root', () => {
  const ledger = {
    sessions: {
      s: { taskId: 'T-001', actor: 'executor:a', root: '/one', updatedAt: new Date().toISOString() }
    }
  };
  assert.equal(liveSession(ledger, { session: 's', root: '/two', ttlMinutes: 60 }), null);
  assert.ok(liveSession(ledger, { session: 's', root: '/one', ttlMinutes: 60 }));
});

test('the audit keeps the explicit task id, actor and session', async () => {
  const dir = await executingProject();
  try {
    await start(dir, 'T-001', 'executor:alice', 's12');
    await run(dir, ['task', 'finish', '--run', 'true', '--clear', '--by', 'executor:alice', '--session', 's12']);
    const entries = (await readFile(path.join(dir, '.trellis/audit.jsonl'), 'utf8'))
      .trim().split('\n').map((line) => JSON.parse(line));
    const claimed = entries.find((entry) => entry.action === 'task.claimed' && entry.detail?.task === 'T-001');
    assert.ok(claimed, 'the claim audit entry must name the task');
    assert.equal(claimed.actor, 'executor:alice');
    assert.equal(claimed.session, 's12');
  } finally {
    await cleanup(dir);
  }
});
