import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { addEvidence, compact, initProject } from '../src/index.mjs';
import { listEvidence, verifyTaskEvidence } from '../src/core/evidence.mjs';
import { cleanup, makeProject, read, write } from './helpers.mjs';

test('new evidence locates the worktree relative to the project, without the machine path', async (t) => {
  const root = await makeProject('generic');
  t.after(() => cleanup(root));
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
    'commit', '-q', '--no-gpg-sign', '--allow-empty', '-m', 'fixture');
  const commit = git('rev-parse', 'HEAD');
  const sub = path.join(root, 'sub');
  await initProject({ dir: sub, name: 'nested', profile: 'generic' });
  for (const [dir, expected] of [[root, '.'], [sub, '..']]) {
    await write(dir, 'check.txt', 'passed');
    const item = await addEvidence(dir, {
      taskId: 'T-001', kind: 'test', uri: 'check.txt', verdict: 'pass', by: 'executor:fixture'
    });
    assert.equal(item.commit, commit);
    assert.equal(item.dirty, true);
    assert.equal(item.worktree, expected);
    assert.ok(!(await read(dir, '.trellis/evidence/T-001.jsonl')).includes(path.basename(root)));
    assert.ok((await verifyTaskEvidence(dir, 'T-001')).every(check => check.severity !== 'fail'));
  }
});

test('explicit compaction redacts only selected unsigned absolute worktrees, never signed data', async (t) => {
  const root = await makeProject('generic');
  t.after(() => cleanup(root));
  const shard = '.trellis/evidence/T-001.jsonl';
  await mkdir(path.join(root, '.trellis/evidence'), { recursive: true });
  const base = { type: 'add', taskId: 'T-001', kind: 'test', verdict: 'pass', retracted: null };
  const legacy = [
    { ...base, id: 'a', worktree: '/private/fixture' },
    { ...base, id: 'b', worktree: 'C:\\Users\\fixture' },
    { ...base, id: 'c', worktree: '/private/signed', proof: { value: 'preserve' } },
    { ...base, id: 'd', worktree: '/private/not-selected' },
    { ...base, id: 'e', worktree: '..' }
  ];
  await write(root, shard, legacy.map(item => JSON.stringify(item)).join('\n') + '\n');
  const original = await listEvidence(root);
  await compact(root);
  assert.deepEqual(await listEvidence(root), original);
  const options = { redactWorktrees: ['a', 'b', 'c', 'e'] };
  const before = await read(root, shard);
  const preview = await compact(root, { ...options, dryRun: true });
  assert.equal(await read(root, shard), before);
  assert.deepEqual(preview.evidence.redactedWorktrees, ['a', 'b']);
  const result = await compact(root, options);
  assert.deepEqual(result.evidence.redactedWorktrees, ['a', 'b']);
  assert.deepEqual(await listEvidence(root), original.map(item =>
    ['a', 'b'].includes(item.id) ? { ...item, worktree: null } : item));
  assert.deepEqual((await compact(root, options)).evidence.redactedWorktrees, []);
});

test('preview reads old evidence alongside existing shards without migrating either file', async (t) => {
  const root = await makeProject('generic');
  t.after(() => cleanup(root));
  await addEvidence(root, { taskId: 'T-001', kind: 'test', uri: 'check', verdict: 'pass', by: 'executor:fixture' });
  const shard = '.trellis/evidence/T-001.jsonl';
  const before = await read(root, shard);
  const log = '.trellis/evidence.jsonl';
  const legacy = JSON.stringify({ type: 'add', taskId: 'T-001', id: 'old', worktree: '/old/root' }) + '\n';
  await write(root, log, legacy);
  const preview = await compact(root, { dryRun: true, redactWorktrees: ['old'] });
  assert.deepEqual(preview.evidence.redactedWorktrees, ['old']);
  assert.equal(await read(root, log), legacy);
  assert.equal(await read(root, shard), before);
});
