import { spawn } from 'node:child_process';
import { lstat, mkdir, realpath, rm } from 'node:fs/promises';
import path from 'node:path';
import { verifyWorkerTaskPackage } from '../core/remote-worker.mjs';
import { RefusedError, UsageError } from '../core/errors.mjs';

function runGit(args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('git', args, { cwd:options.cwd, env:{ PATH:process.env.PATH, GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:process.platform === 'win32' ? 'NUL' : '/dev/null', GIT_TERMINAL_PROMPT:'0' }, shell:false, stdio:['ignore','pipe','pipe'] });
    let stdout = ''; let stderr = '';
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
    child.once('error', reject);
    child.once('close', code => code === 0 ? resolve(stdout.trim()) : reject(Object.assign(new Error(stderr.trim() || `git exited ${code}`), { code:'REMOTE_GIT_FAILED', exitCode:code })));
  });
}

// Resolve existing ancestors before creating anything, including through
// directory aliases. A Worker receives a separate, local, code-only mirror.
async function destination(dir) {
  try { return await realpath(dir); }
  catch (error) {
    if (error.code !== 'ENOENT' || path.dirname(dir) === dir) throw error;
    return path.join(await destination(path.dirname(dir)),path.basename(dir));
  }
}

function contains(parent, child) {
  const relative = path.relative(parent,child);
  return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
}

export async function createIsolatedWorkerWorkspace({ repository, centerRoot, workspaceRoot, taskPackage }) {
  const pack = verifyWorkerTaskPackage(taskPackage);
  const repo = await realpath(repository);
  const center = await destination(path.resolve(centerRoot));
  const workspace = await destination(path.resolve(workspaceRoot));
  if (contains(center,repo) || contains(repo,center) || contains(center,workspace) || contains(workspace,center) ||
      contains(repo,workspace) || contains(workspace,repo)) {
    throw new RefusedError('REMOTE_WORKSPACE_NOT_ISOLATED', 'Worker paths must be disjoint from the center and each other');
  }
  try {
    await lstat(path.resolve(workspaceRoot));
    throw new RefusedError('REMOTE_WORKSPACE_EXISTS', 'Worker workspace path already exists');
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const tree = await runGit(['ls-tree','-rz',pack.baseRef],{ cwd:repo });
  for (const entry of tree.split('\0').filter(Boolean)) {
    const file = entry.slice(entry.indexOf('\t') + 1);
    if (!/^100(644|755) blob /.test(entry) || file.split(/[\\/]/).some(part => /^\.(trellis|git)[. ]*$/i.test(part))) {
      throw new RefusedError('REMOTE_LEDGER_EXPOSED','Worker input must exclude links, submodules and management files');
    }
  }
  await mkdir(path.dirname(workspace),{ recursive:true, mode:0o700 });
  await mkdir(workspace,{ mode:0o700 });
  try {
    // Fetch just the named snapshot. A clone could carry deleted ledger files
    // in history, other branches, or a pointer back to the mirror.
    await runGit(['init','-q','--object-format='+(pack.baseRef.length === 64 ? 'sha256' : 'sha1')],{ cwd:workspace });
    await runGit(['fetch','--no-tags','--no-write-fetch-head','--depth=1',repo,pack.baseRef],{ cwd:workspace });
    await runGit(['checkout','--detach',pack.baseRef],{ cwd:workspace });
    return { path:workspace, taskPackage:pack, cleanup:async () => { await rm(workspace,{ recursive:true,force:true }); } };
  } catch (error) {
    await rm(workspace,{ recursive:true,force:true }).catch(() => {});
    throw error;
  }
}

export async function executeWorkerTask({ taskPackage, repository, centerRoot, workspaceRoot, execute, collect }) {
  if (typeof execute !== 'function' || typeof collect !== 'function') throw new UsageError('worker execution requires execute and collect handlers');
  const workspace = await createIsolatedWorkerWorkspace({ repository,centerRoot,workspaceRoot,taskPackage });
  try {
    const result = await execute({ cwd:workspace.path, taskPackage:structuredClone(workspace.taskPackage) });
    const submission = await collect({ cwd:workspace.path, taskPackage:structuredClone(workspace.taskPackage), result });
    if (!submission || submission.projectId !== workspace.taskPackage.projectId || submission.taskId !== workspace.taskPackage.taskId ||
        submission.workerId !== workspace.taskPackage.lease.workerId || submission.attemptId !== workspace.taskPackage.attemptId ||
        submission.leaseId !== workspace.taskPackage.lease.leaseId || submission.fencingToken !== workspace.taskPackage.lease.fencingToken ||
        submission.baseRef !== workspace.taskPackage.baseRef) {
      throw new RefusedError('REMOTE_RESULT_BINDING_MISMATCH', 'collected result does not match the isolated task package');
    }
    return submission;
  } finally { await workspace.cleanup(); }
}
