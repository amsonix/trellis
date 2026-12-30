import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { realPath } from './util.mjs';

const execFileAsync = promisify(execFile);

async function git(root, args) {
  const { stdout } = await execFileAsync('git', ['-C', root, ...args], { maxBuffer: 4 * 1024 * 1024 });
  return stdout.trim();
}

export async function headCommit(root) {
  try {
    return await git(root, ['rev-parse', 'HEAD']);
  } catch {
    return null;
  }
}

export async function gitInfo(root) {
  try {
    const [commit, status, up] = await Promise.all([
      git(root, ['rev-parse', 'HEAD']),
      git(root, ['status', '--porcelain']),
      git(root, ['rev-parse', '--show-cdup'])
    ]);
    // Only store the ascent to the checkout root, never its machine-local name.
    return { commit, dirty: status.length > 0, worktree: up.replace(/\/$/, '') || '.' };
  } catch {
    return { commit: null, dirty: null, worktree: null };
  }
}

/**
 * A linked git worktree shares refs with the main checkout but gets its own
 * working files. `.trellis` tracked in the repo therefore arrives as a copy,
 * and each copy has its own lock, leases and gate state. The protocol allows a
 * worktree to point at the main board (symlink) but not to own a second one.
 */
export async function worktreeInfo(root) {
  try {
    const gitDir = path.resolve(root, await git(root, ['rev-parse', '--git-dir']));
    const commonDir = path.resolve(root, await git(root, ['rev-parse', '--git-common-dir']));
    const [realGit, realCommon] = await Promise.all([realPath(gitDir), realPath(commonDir)]);
    if (!realGit || !realCommon || realGit === realCommon) return null;
    const list = await git(root, ['worktree', 'list', '--porcelain']);
    const line = list.split('\n').find((item) => item.startsWith('worktree '));
    return {
      isLinkedWorktree: true,
      mainRoot: line ? line.slice('worktree '.length).trim() : null,
      gitDir,
      commonDir
    };
  } catch {
    return null;
  }
}
