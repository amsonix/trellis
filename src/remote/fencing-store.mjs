import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import fs, { lstat, mkdir, open, realpath, rmdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { RefusedError } from '../core/errors.mjs';

const unavailable = () => new RefusedError('REMOTE_FENCING_STORE_UNAVAILABLE',
  'check the external fencing directory, project anchor and outstanding writer before dispatch');

function contains(parent,child) {
  const rel = path.relative(parent,child);
  return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

// Resolve the existing prefix before creating anything. This also handles
// system aliases such as /tmp on macOS and a newly provisioned store path.
async function destination(location) {
  try { return await realpath(location); }
  catch (error) {
    const parent = path.dirname(location);
    if (error.code !== 'ENOENT' || parent === location) throw error;
    return path.join(await destination(parent),path.basename(location));
  }
}

async function syncDirectory(directory) {
  // Node cannot open a directory for fsync on Windows. The file itself is
  // always synced, but power-loss durability requires a POSIX deployment.
  if (process.platform === 'win32') return;
  const handle = await open(directory,'r');
  try { await handle.sync(); } finally { await handle.close(); }
}

function valid(value,projectId) {
  return value?.projectId === projectId && Object.keys(value).length === 4 &&
    [value.counter,value.lastObservedAt,value.revision].every(n => Number.isSafeInteger(n) && n >= 0) &&
    value.counter <= value.revision;
}

// One private, operator-managed local storage directory outside the project
// and its backup domain. Workers must never have access to this directory.
// Atomic mkdir excludes concurrent writers. No clock-based lock takeover:
// a crash requires operator reconciliation against the scheduler checkpoint.
export async function createFencingStore({ root, directory, projectId }) {
  if (!root || !directory || typeof projectId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(projectId)) {
    throw unavailable();
  }
  let project,base;
  try {
    project = await realpath(root);
    if (!(await lstat(project)).isDirectory()) throw unavailable();
    base = await destination(path.resolve(directory));
  } catch { throw unavailable(); }
  if (contains(project,base) || contains(base,project)) throw unavailable();
  const space = path.join(base,createHash('sha256').update(projectId).digest('hex'));
  const file = path.join(space,'anchor.json');
  const lock = path.join(space,'writer.lock');

  async function check(id,location) {
    if (id !== projectId || await destination(location) !== location || await realpath(root) !== project) throw unavailable();
  }

  async function load() {
    const info = await lstat(file);
    if (!info.isFile() || info.nlink !== 1 || info.size > 1024) throw unavailable();
    const handle = await open(file,constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const value = JSON.parse(await handle.readFile('utf8'));
      if (!valid(value,projectId)) throw unavailable();
      return value;
    } finally { await handle.close(); }
  }

  async function publish(value) {
    const tmp = path.join(space,randomUUID() + '.tmp');
    const handle = await open(tmp,'wx',0o600);
    try {
      try {
        await handle.writeFile(JSON.stringify(value));
        await handle.sync();
      } finally { await handle.close(); }
      await fs.rename(tmp,file);
      await syncDirectory(space);
    } catch (error) {
      await unlink(tmp).catch(() => {});
      throw error;
    }
  }

  async function initialize() {
    await check(projectId,base);
    const created = await mkdir(base,{ recursive:true,mode:0o700 });
    if (created) {
      for (let dir = base; dir !== path.dirname(dir) && dir !== path.dirname(created); dir = path.dirname(dir)) {
        await syncDirectory(path.dirname(dir));
      }
    }
    // The project directory doubles as a permanent provisioning marker.
    // Missing file + existing marker is damage, never a new project.
    await mkdir(space,{ mode:0o700 });
    await syncDirectory(base);
    const initial = { projectId,counter:0,lastObservedAt:0,revision:0 };
    await publish(initial);
    return initial;
  }

  async function read(id) {
    await check(id,space);
    const value = await load();
    try { await lstat(lock); }
    catch (error) { if (error.code === 'ENOENT') return value; }
    throw unavailable();
  }

  async function compareAndSet(id,expected,next) {
    if (!valid(expected,projectId) || !valid(next,projectId)) return false;
    const prior = { ...expected };
    const update = { ...next };
    if (update.revision !== prior.revision + 1 || update.counter < prior.counter ||
        update.counter > prior.counter + 1 || update.lastObservedAt < prior.lastObservedAt) return false;
    await check(id,space);
    try { await mkdir(lock,{ mode:0o700 }); }
    catch (error) { if (error.code === 'EEXIST') return false; throw error; }
    try {
      const current = await load();
      if (current.counter !== prior.counter || current.revision !== prior.revision ||
          current.lastObservedAt !== prior.lastObservedAt) return false;
      await publish(update);
      return true;
    } finally {
      await rmdir(lock);
      await syncDirectory(space);
    }
  }

  // Keep OS errors (including paths) out of Worker-facing failures.
  const protect = fn => async (...args) => {
    try { return await fn(...args); } catch { throw unavailable(); }
  };
  return { initialize:protect(initialize),read:protect(read),compareAndSet:protect(compareAndSet) };
}
