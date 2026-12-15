import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, mkdir, rm, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initProject } from '../src/core/project.mjs';
import { addTask } from '../src/core/mutations.mjs';

// A linked git worktree gets its own copy of a tracked .trellis, so it would
// silently have a second lock, lease and gate state. The protocol now refuses
// to mutate such a copy unless it is the main board (or points at it).
const execFileAsync = promisify(execFile);

async function git(cwd, args) {
  await execFileAsync('git', ['-c', 'user.email=test@example.com', '-c', 'user.name=test', ...args], { cwd });
}

async function mainWithWorktree() {
  const base = await mkdtemp(path.join(os.tmpdir(), 'pp-canon-'));
  const main = path.join(base, 'main');
  await mkdir(main);
  await initProject({ dir: main, name: 'canon', profile: 'generic' });
  await git(main, ['init', '-q']);
  await git(main, ['add', '-A']);
  await git(main, ['commit', '-qm', 'init']);
  const worktree = path.join(base, 'wt');
  await git(main, ['worktree', 'add', '-q', worktree]);
  return { base, main, worktree };
}

test('a git worktree with its own .trellis refuses mutations', async () => {
  const { base, main, worktree } = await mainWithWorktree();
  try {
    await assert.rejects(
      () => addTask(worktree, {
        title: 'copied board', scope: 'bench/copied', acceptance: 'a', verification: 'true',
        by: 'coordinator:kim'
      }),
      (error) => error.code === 'BOARD_NOT_CANONICAL' && /main checkout/.test(error.message)
    );
    const added = await addTask(main, {
      title: 'main board', scope: 'bench/main', acceptance: 'a', verification: 'true',
      by: 'coordinator:kim'
    });
    assert.match(added.task.id, /^T-\d+$/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('init refuses to create a second board in a linked worktree', async () => {
  const base = await mkdtemp(path.join(os.tmpdir(), 'pp-canon-'));
  try {
    const main = path.join(base, 'main');
    await mkdir(main);
    await git(main, ['init', '-q']);
    await git(main, ['commit', '-q', '--allow-empty', '-m', 'init']);
    const worktree = path.join(base, 'wt');
    await git(main, ['worktree', 'add', '-q', worktree]);
    await assert.rejects(
      () => initProject({ dir: worktree, name: 'canon', profile: 'generic' }),
      (error) => error.code === 'BOARD_NOT_CANONICAL'
    );
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test('a worktree whose .trellis links the main board may mutate', async (t) => {
  if (process.platform === 'win32') {
    t.skip('symlinks need elevated rights on Windows');
    return;
  }
  const { base, main, worktree } = await mainWithWorktree();
  try {
    await rm(path.join(worktree, '.trellis'), { recursive: true, force: true });
    await symlink(path.join(main, '.trellis'), path.join(worktree, '.trellis'), 'dir');
    const added = await addTask(worktree, {
      title: 'shared board', scope: 'bench/shared', acceptance: 'a', verification: 'true',
      by: 'coordinator:kim'
    });
    assert.match(added.task.id, /^T-\d+$/);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});
