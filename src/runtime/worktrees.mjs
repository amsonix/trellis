import { execFile } from 'node:child_process';
import { lstat, mkdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { overlaps } from '../core/util.mjs';

const exec = promisify(execFile);
async function git(cwd,args,signal) {
  const discard = process.platform === 'win32' ? 'NUL' : '/dev/null';
  const { stdout } = await exec('git',['-c','core.hooksPath='+discard,...args],{
    cwd, signal, timeout:60000, maxBuffer:4*1024*1024, windowsHide:true,
    env:{ PATH:process.env.PATH, SystemRoot:process.env.SystemRoot, GIT_CONFIG_NOSYSTEM:'1',
      GIT_CONFIG_GLOBAL:discard, GIT_TERMINAL_PROMPT:'0' }
  });
  return stdout.trim();
}

const inspect = file => lstat(file).catch(error => { if (error.code !== 'ENOENT') throw error; });

// Bind approval to the reviewed commit, not to a moving branch or a dirty checkout.
export async function projectPlan(root,maxConcurrency,assignments) {
  const board = path.join(root,'.trellis');
  const folder = path.join(board,'worktrees');
  const existing = await inspect(folder);
  const top = await git(root,['rev-parse','--show-toplevel']);
  if (!(await lstat(board)).isDirectory() || (existing && !existing.isDirectory()) ||
      await realpath(top) !== await realpath(root)) {
    throw Error('Canonical Git checkout required');
  }
  for (const { taskId,writeDomains } of assignments) {
    if (writeDomains.some(name => overlaps(name,'.trellis') || overlaps(name,'.git'))) throw Error('Management scope');
    if (await inspect(path.join(folder,taskId))) throw Error('Review existing task worktree before dispatch');
  }
  return { maxConcurrency, baseRef:await git(root,['rev-parse','--verify','HEAD^{commit}']) };
}

// Deliberately retain even interrupted worktrees. No automatic clean, merge or commit.
export async function prepareWorktrees(root,plan,signal) {
  const { baseRef } = plan.project;
  const folder = path.join(root,'.trellis','worktrees');
  await mkdir(folder,{ recursive:true,mode:0o700 });
  if (!(await lstat(folder)).isDirectory()) throw Error('Invalid worktree storage');
  const result = new Map();
  for (const { taskId } of plan.assignments) {
    const relative = '.trellis/worktrees/' + taskId;
    const cwd = path.join(root,relative);
    if (await inspect(cwd)) throw Error('Existing worktree');
    await git(root,['worktree','add','--detach','--no-checkout',cwd,baseRef],signal);
    // Seed the complete index first. A partial restore from an empty index
    // would stage deletion of every tracked management file. Skip only the
    // physical checkout of those paths, without changing shared Git config.
    await git(cwd,['read-tree',baseRef],signal);
    const paths = (await git(cwd,['ls-files','-z','--',':(icase).trellis'],signal)).split('\0').filter(Boolean);
    for (let i = 0; i < paths.length; i += 64) {
      await git(cwd,['update-index','--skip-worktree','--',...paths.slice(i,i+64)],signal);
    }
    await git(cwd,['checkout-index','--all'],signal);
    if (await inspect(path.join(cwd,'.trellis'))) throw Error('Unexpected board');
    result.set(taskId,{ relative,cwd });
  }
  return result;
}
