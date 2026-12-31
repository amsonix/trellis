import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { join } from 'node:path';
import { approveGate, startTask } from '../src/core/mutations.mjs';
import { acquireLease } from '../src/core/lease.mjs';
import { runtimeNext } from '../src/runtime/coordinator.mjs';
import { plannerSnapshot } from '../src/orchestrator/snapshot.mjs';
import { cleanup, makeProject, read, replace, write } from './helpers.mjs';

const board = '.trellis/docs/TASKS.md';
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=fixture', '-c',
  'user.email=fixture@example.invalid', '-c', 'commit.gpgSign=false', ...args], { cwd });

async function fixture(t, ready = true) {
  const root = await fs.realpath(await makeProject('generic'));
  t.after(() => cleanup(root));
  const rows = [
    ['更新帮助', 'help', '-', 'executor'],
    ['补充测试', 'tests', '-', 'executor'],
    ['HIDDEN_DEPENDENCY', 'report', 'T-001', 'executor'],
    ['OTHER_ROLE', 'review', '-', 'verifier'],
    ['OVERLAP', 'help/extra', '-', 'executor']
  ];
  await replace(root, board, /^\| T-001 .*$/m, rows.map(([title, scope, needs, role], i) =>
    ['','T-00' + (i + 1), 'M0', title, role, scope, needs, 'PRIVATE_BODY', 'PRIVATE_COMMAND',
      'todo', 'high', '2026-01-01', '-', 'ROADMAP#M0/exit-1,PROJECT#AC-1,PROJECT#AC-2',''].join(' | ').trim()
  ).join('\n'));
  git(root, 'init', '-q');
  git(root, 'commit', '--allow-empty', '-qm', 'base');
  if (ready) for (const [i, role] of ['human','architect','architect','human','coordinator'].entries()) {
    await approveGate(root, 'G' + i, { by: role + ':fixture' });
  }
  return root;
}

async function ledger(root) {
  const dir = join(root, '.trellis');
  const files = {};
  for (const name of await fs.readdir(dir, { recursive: true })) {
    const file = join(dir, name);
    files[name] = (await fs.stat(file)).isFile() ? await fs.readFile(file) : null;
  }
  return files;
}

test('planner input is an immutable projection of the actual disjoint executor batch', async t => {
  const root = await fixture(t);
  const expected = await runtimeNext(root, 3);
  assert.deepEqual(expected.tasks.map(task => task.id), ['T-001', 'T-002']);
  await fs.mkdir(join(root, '.trellis/logs'), { recursive: true });
  await write(root, '.trellis/logs/private.log', 'RAW_LOG');
  assert.match(await read(root, board), /HIDDEN_DEPENDENCY/);
  assert.match(await read(root, '.trellis/logs/private.log'), /RAW_LOG/);
  const before = await ledger(root);
  const options = { maxRounds: 8, timeoutMs: 30000, assign: 'T-001:dsh:configured', authorize: 'PRIVATE' };
  const snap = await plannerSnapshot(root, options);
  assert.equal(snap.kind, 'ready');
  assert.deepEqual(snap.input, { version: 1, limits: { maxConcurrency: 3, maxRounds: 8, timeoutMs: 30000 },
    candidates: [{ id: 'T-001', title: '更新帮助', priority: 'high' }, { id: 'T-002', title: '补充测试', priority: 'high' }] });
  assert.doesNotMatch(JSON.stringify(snap), /PRIVATE|RAW_LOG|HIDDEN_DEPENDENCY|OTHER_ROLE|OVERLAP|confirmation/);
  assert.ok(!JSON.stringify(snap).includes(root));
  assert.throws(() => { snap.input.candidates[0].id = 'T-003'; }, TypeError);
  assert.throws(() => { snap.input.limits.maxConcurrency = 99; }, TypeError);
  assert.deepEqual(await plannerSnapshot(root, { ...options, expectedDigest: snap.digest }), snap);
  const single = await plannerSnapshot(root, { maxConcurrency: 1 });
  assert.deepEqual(single.input.candidates, snap.input.candidates.slice(0, 1));
  assert.deepEqual(await ledger(root), before);
});

test('suspicious labels are withheld in full, including paths and credentials', async t => {
  const root = await fixture(t);
  await replace(root, board, '更新帮助', 'Bearer PRIVATE_CREDENTIAL');
  await replace(root, board, '补充测试', root + '/PRIVATE_PATH');
  assert.match(await read(root, board), /PRIVATE_CREDENTIAL/);
  assert.match(await read(root, board), /PRIVATE_PATH/);
  const snap = await plannerSnapshot(root);
  assert.deepEqual(snap.input.candidates.map(c => c.title), [null, null]);
  assert.doesNotMatch(JSON.stringify(snap), /PRIVATE/);
});

test('unapproved gate, active fallback and conflicting leases yield no planner input', async t => {
  assert.deepEqual(await plannerSnapshot(await fixture(t, false)), { kind: 'blocked', reason: 'NEEDS_USER' });
  const root = await fixture(t);
  await startTask(root, 'T-001', { by: 'executor:fixture' });
  await acquireLease(root, { taskId: 'T-004', actor: 'verifier:fixture', domains: ['tests'] });
  assert.equal((await runtimeNext(root, 3)).note, 'in progress');
  assert.deepEqual(await plannerSnapshot(root), { kind: 'blocked', reason: 'NO_CANDIDATES' });
});

test('legacy ledgers remain byte identical with no transient archive or ticket writes', async t => {
  const root = await fixture(t);
  for (const [file, items] of [['leases.json', [{ state: 'released' }]], ['evidence.json', []]]) {
    await write(root, '.trellis/' + file, JSON.stringify({ items }));
    const before = await ledger(root);
    const writes = ['open','mkdir','writeFile','appendFile','rename','rm'].map(key => t.mock.method(fs, key));
    assert.deepEqual(await plannerSnapshot(root), { kind: 'blocked', reason: 'BOARD_UNAVAILABLE' });
    assert.ok(writes.every(spy => spy.mock.callCount() === 0));
    t.mock.restoreAll();
    assert.deepEqual(await ledger(root), before);
    await fs.rm(join(root, '.trellis', file));
  }
});

test('a held lease for a still-ready task blocks the whole preview', async t => {
  const root = await fixture(t);
  await acquireLease(root, { taskId: 'T-001', actor: 'executor:other', domains: ['help'] });
  assert.deepEqual(await plannerSnapshot(root), { kind: 'blocked', reason: 'CANDIDATE_UNAVAILABLE' });
});

test('a preview cannot cross projects, change limits, change HEAD or survive a hidden task edit', async t => {
  const root = await fixture(t);
  const other = await fixture(t);
  const { digest: expectedDigest } = await plannerSnapshot(root);
  assert.match(expectedDigest, /^[a-f0-9]{64}$/);
  const changed = { kind: 'blocked', reason: 'SNAPSHOT_CHANGED' };
  assert.deepEqual(await plannerSnapshot(other, { expectedDigest }), changed);
  assert.deepEqual(await plannerSnapshot(root, { expectedDigest, maxRounds: 5 }), changed);
  await replace(root, board, 'PRIVATE_COMMAND', 'CHANGED_COMMAND');
  assert.deepEqual(await plannerSnapshot(root, { expectedDigest }), changed);
  const current = await plannerSnapshot(root);
  git(root, 'commit', '--allow-empty', '-qm', 'changed');
  assert.deepEqual(await plannerSnapshot(root, { expectedDigest: current.digest }), changed);
});

test('lock and equal-length concurrent changes invalidate the sample without retry', async t => {
  const root = await fixture(t);
  const expected = { kind: 'blocked', reason: 'SNAPSHOT_CHANGED' };
  await write(root, '.trellis/.lock', 'fixture');
  assert.deepEqual(await plannerSnapshot(root), expected);
  await fs.unlink(join(root, '.trellis/.lock'));
  const original = fs.readFile;
  let changed = false;
  t.mock.method(fs, 'readFile', async (file, ...args) => {
    const data = await original(file, ...args);
    if (!changed && file === join(root, board) && args[0] === 'utf8') {
      changed = true;
      await fs.writeFile(file, data.replace('更新帮助', '修改帮助'));
    }
    return data;
  });
  assert.deepEqual(await plannerSnapshot(root), expected);
  assert.ok(changed);
});

test('reject invalid limits and sanitize inaccessible project errors', async t => {
  const root = await fixture(t);
  for (const options of [{ maxConcurrency: 0 }, { maxConcurrency: 4 }, { maxRounds: 101 },
    { maxRounds: '4' }, { timeoutMs: 1.5 }, { timeoutMs: 2147483648 }]) {
    assert.deepEqual(await plannerSnapshot(root, options), { kind: 'blocked', reason: 'INVALID_LIMITS' });
  }
  assert.deepEqual(await plannerSnapshot(join(root, 'PRIVATE')), { kind: 'blocked', reason: 'BOARD_UNAVAILABLE' });
});

test('a frozen remote writer also blocks a matching local scope', async t => {
  const root = await fixture(t);
  await fs.mkdir(join(root, '.trellis/remote'), { recursive: true });
  const lease = { taskId: 'T-099', state: 'frozen', domains: ['tests/subdir'] };
  await write(root, '.trellis/remote/scheduler.json', JSON.stringify({ leases: { old: lease } }));
  assert.deepEqual(await plannerSnapshot(root), { kind: 'blocked', reason: 'CANDIDATE_UNAVAILABLE' });
});
