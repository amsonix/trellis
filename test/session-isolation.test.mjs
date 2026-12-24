import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initProject } from '../src/core/project.mjs';
import { approveGate } from '../src/core/gates.mjs';
import { runCli } from './cli-inproc.mjs';
import { main } from '../src/cli.mjs';
import { readSessions } from '../src/core/sessions.mjs';

// `main(argv)` is exported and may run several times in one Node process. A
// --session flag must apply only to that call; leaking it into process.env
// would make the next call inherit the previous session.
async function executingProject() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-session-isolation-'));
  await initProject({ dir, name: 'isolation', profile: 'generic' });
  for (const [gate, by] of [
    ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
    ['G3', 'human:alice'], ['G4', 'coordinator:kim']
  ]) await approveGate(dir, gate, { by });
  return dir;
}

test('overlapping main calls isolate session pointers, audit and JSON defaults', async (t) => {
  const first = await executingProject();
  const second = await executingProject();
  const saved = { TRELLIS_DIR: process.env.TRELLIS_DIR, TRELLIS_SESSION: process.env.TRELLIS_SESSION };
  const envelopes = [];
  t.mock.method(console, 'log', (line) => envelopes.push(JSON.parse(line)));
  try {
    process.env.TRELLIS_DIR = first;
    process.env.TRELLIS_SESSION = 'outer';
    const start = ['task', 'start', 'T-001', '--json', '--by', 'executor:alice'];
    const codes = await Promise.all([
      main([...start, '--session', 'one']),
      main([...start, '--session', 'two', '--dir', second])
    ]);
    assert.deepEqual(codes, [0, 0]);
    assert.equal(process.env.TRELLIS_SESSION, 'outer');
    for (const [dir, session] of [[first, 'one'], [second, 'two']]) {
      const { sessions } = await readSessions(dir);
      assert.deepEqual(Object.keys(sessions), [session]);
      assert.equal(sessions[session].taskId, 'T-001');
      const audit = await readFile(path.join(dir, '.trellis/audit.jsonl'), 'utf8');
      assert.equal(JSON.parse(audit.trim().split('\n').at(-1)).session, session);
      const result = envelopes.find((item) => item.data.start.session === session);
      assert.equal(result.meta?.defaults?.dir, dir === first ? 'TRELLIS_DIR' : undefined);
    }
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(first, { recursive: true, force: true });
    await rm(second, { recursive: true, force: true });
  }
});

test('main restores an unset TRELLIS_SESSION after --session', async () => {
  const dir = await executingProject();
  const saved = process.env.TRELLIS_SESSION;
  try {
    delete process.env.TRELLIS_SESSION;
    const started = await runCli(['task', 'start', 'T-001', '--by', 'executor:alice', '--session', 's1', '--dir', dir, '--json']);
    assert.equal(started.code, 0, started.stderr);
    assert.equal(process.env.TRELLIS_SESSION, undefined, 'main leaked --session into process.env');

    // The next call in the same process must not inherit s1 just because the
    // session pointer exists: no --session means no shortcut.
    const next = await runCli(['task', 'show', '--dir', dir, '--json']);
    assert.equal(next.code, 2);
    assert.match(JSON.parse(next.stdout).error.message, /needs a task id/);

    const viaSession = await runCli(['task', 'show', '--session', 's1', '--dir', dir, '--json']);
    assert.equal(viaSession.code, 0, viaSession.stderr);
    assert.equal(JSON.parse(viaSession.stdout).data.task.id, 'T-001');
    assert.equal(process.env.TRELLIS_SESSION, undefined);

    const finished = await runCli([
      'task', 'finish', '--session', 's1', '--run', 'node -p "process.env.TRELLIS_SESSION"',
      '--clear', '--by', 'executor:alice', '--dir', dir, '--json'
    ]);
    assert.equal(finished.code, 0, finished.stdout);
    const { evidence, log } = JSON.parse(finished.stdout).data;
    assert.equal(evidence.session, 's1');
    assert.equal((await readFile(path.join(dir, log), 'utf8')).trim(), 's1');
    assert.equal(process.env.TRELLIS_SESSION, undefined);
  } finally {
    if (saved === undefined) delete process.env.TRELLIS_SESSION;
    else process.env.TRELLIS_SESSION = saved;
    await rm(dir, { recursive: true, force: true });
  }
});

test('main restores a pre-existing TRELLIS_SESSION on success and on refusal', async () => {
  const dir = await executingProject();
  const saved = process.env.TRELLIS_SESSION;
  try {
    process.env.TRELLIS_SESSION = 'outer';
    const started = await runCli(['task', 'start', 'T-001', '--by', 'executor:alice', '--session', 's2', '--dir', dir, '--json']);
    assert.equal(started.code, 0, started.stderr);
    assert.equal(process.env.TRELLIS_SESSION, 'outer');

    const refused = await runCli(['gate', 'G5', '--approve', '--by', 'executor:alice', '--session', 's3', '--dir', dir, '--json']);
    assert.equal(refused.code, 3);
    assert.equal(process.env.TRELLIS_SESSION, 'outer', 'the refusal path leaked --session');

    const usage = await runCli(['task', 'start', '--session', 's4', '--by', 'executor:alice', '--dir', dir]);
    assert.equal(usage.code, 2);
    assert.equal(process.env.TRELLIS_SESSION, 'outer', 'the usage-error path leaked --session');

    // The ambient session is still visible on the next call, unchanged.
    const shown = await runCli(['task', 'show', '--dir', dir, '--json']);
    assert.equal(shown.code, 2);
    assert.match(JSON.parse(shown.stdout).error.message, /no active task for session 'outer'/);

    const entries = (await readFile(path.join(dir, '.trellis/audit.jsonl'), 'utf8'))
      .trim().split('\n').map((line) => JSON.parse(line));
    assert.ok(entries.some((entry) => entry.session === 's2'), 'the call-level session must be stamped on audit');
    assert.ok(!entries.some((entry) => entry.session === 's3'), 'the refused session must not be stamped on audit');
  } finally {
    if (saved === undefined) delete process.env.TRELLIS_SESSION;
    else process.env.TRELLIS_SESSION = saved;
    await rm(dir, { recursive: true, force: true });
  }
});
