import path from 'node:path';
import { RefusedError } from './errors.mjs';
import { worktreeInfo } from './git.mjs';
import { realPath, statIfExists } from './util.mjs';

/**
 * The ledger is a single-writer object for ONE board. Git worktrees share refs
 * but not files, so a tracked `.trellis` arrives as a copy with its own lock and
 * lease state. Only the main checkout may own a board; a worktree must point
 * its `.trellis` at the main one (symlink) or run commands with `--dir <main>`.
 */
async function canonicalBoard(root) {
  const info = await worktreeInfo(root);
  if (!info) return { canonical: true, worktree: null };
  const boardDir = path.join(root, '.trellis');
  const localStat = await statIfExists(boardDir);
  const mainRoot = info.mainRoot;
  const mainBoard = mainRoot ? path.join(mainRoot, '.trellis') : null;
  if (!localStat) {
    return {
      canonical: false,
      reason: 'worktree has no shared board',
      root,
      mainRoot,
      board: boardDir,
      mainBoard
    };
  }
  const localReal = await realPath(boardDir);
  const mainReal = mainBoard ? await realPath(mainBoard) : null;
  if (localReal && mainReal && localReal === mainReal) {
    return { canonical: true, worktree: info, shared: true };
  }
  return {
    canonical: false,
    reason: 'worktree has its own board copy',
    root,
    mainRoot,
    board: boardDir,
    mainBoard
  };
}

export async function assertCanonicalBoard(root) {
  const result = await canonicalBoard(root);
  if (result.canonical) return result;
  const where = result.mainRoot ? ` (run from ${result.mainRoot} or pass --dir ${result.mainRoot})` : '';
  throw new RefusedError(
    'BOARD_NOT_CANONICAL',
    `this git worktree has its own .trellis board; the ledger belongs to the main checkout${where}`,
    { root, mainRoot: result.mainRoot, board: result.board, mainBoard: result.mainBoard, reason: result.reason }
  );
}
