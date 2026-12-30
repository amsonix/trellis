import { isTaskId } from "../core/tasks.mjs";
import { constants } from "node:fs";
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { open, mkdir, lstat, readdir, rename, unlink, writeFile } from 'node:fs/promises';

export const runToken = prefix => prefix + '-' + randomBytes(8).toString('hex');

// Observations are lossy. Unavailable storage must not orphan a child or
// influence the outcome of its work. Only an explicit run creates this tree.
export async function observeRun(root, runId, attempts) {
  let dir = path.join(root, '.trellis');
  const noop = { publish() {}, close() {} };
  try {
    if (!(await lstat(dir)).isDirectory()) return noop;
    for (const name of ['tmp', 'runtime']) {
      dir = path.join(dir, name);
      try { await mkdir(dir, { mode: 0o700 }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
      if (!(await lstat(dir)).isDirectory()) return noop;
    }
    for (const name of await readdir(dir)) {
      if (!/^run-[a-f0-9]{16}\.json$/.test(name)) continue;
      const file = path.join(dir, name);
      const stat = await lstat(file).catch(() => null);
      if (stat?.isFile() && Date.now() - stat.mtimeMs > 8000) await unlink(file).catch(() => {});
    }
  } catch { return noop; }
  let sequence = 0, pending = Promise.resolve();
  const file = path.join(dir, runId + '.json');
  async function write() {
    const observedAt = Date.now();
    const body = JSON.stringify({
      version: 1, runId, sequence: ++sequence, observedAt, expiresAt: observedAt + 8000,
      attempts: attempts.map(({ attemptId, taskId, host, actor, phase, code, startedAt, deadline, endedAt, resolved }) => ({
        attemptId, taskId, host, actor, phase, code, startedAt, deadline, endedAt,
        modelStatus: resolved ? 'resolved' : 'requested', verified: false
      }))
    });
    if (Buffer.byteLength(body) > 65536) return;
    const temp = file + runToken('.tmp');
    await writeFile(temp, body, { mode: 0o600, flag: 'wx' });
    try { await rename(temp, file); } finally { await unlink(temp).catch(() => {}); }
  }
  function publish() {
    pending = pending.then(write).catch(() => {});
    return pending;
  }
  const timer = setInterval(publish, 2000);
  return {
    publish,
    async close() {
      clearInterval(timer);
      await pending;
      await unlink(file).catch(() => {});
    }
  };
}

const phases = new Set(['starting','running','waiting','stopped','failed','completed']);
const codes = new Set(['HOST_START','HOST_EXIT','HOST_IO','HOST_PROTOCOL','OUTPUT_LIMIT',
  'TIMEOUT','CANCELED','STOP_UNCONFIRMED','NEEDS_USER','HANDOFF_INCOMPLETE','ROUND_LIMIT']);
const latest = new Map();

function projectAttempt(item, run) {
  const { taskId, attemptId, phase, host, modelStatus, code, startedAt, deadline, endedAt } = item;
  if (!isTaskId(taskId) || typeof taskId !== 'string' || typeof attemptId !== 'string' ||
      !/^attempt-[a-f0-9]{16}$/.test(attemptId) || !phases.has(phase) || !['codex','dsh','mock'].includes(host) ||
      !['requested','resolved'].includes(modelStatus) || (code !== null && !codes.has(code)) ||
      ![startedAt,deadline,endedAt ?? 0].every(Number.isSafeInteger)) return null;
  return { runId:run.runId, attemptId, taskId, phase, host, modelStatus, verified:false, code,
    startedAt, deadline, endedAt, observedAt:run.observedAt, expiresAt:run.expiresAt };
}

async function readRun(dir, name, now) {
  const file = path.join(dir,name);
  const info = await lstat(file);
  if (!info.isFile() || info.size > 65536) return [];
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | constants.O_NONBLOCK);
  let body;
  try {
    const current = await handle.stat();
    if (!current.isFile() || current.ino !== info.ino || current.dev !== info.dev) return [];
    const buffer = Buffer.alloc(65537);
    const { bytesRead } = await handle.read(buffer,0,buffer.length,0);
    if (bytesRead !== info.size) return [];
    body = buffer.toString('utf8',0,bytesRead);
  } finally { await handle.close(); }
  const run = JSON.parse(body);
  const { version, runId, sequence, observedAt, expiresAt, attempts } = run;
  if (version !== 1 || typeof runId !== 'string' || runId + '.json' !== name ||
      !Number.isSafeInteger(sequence) || sequence < 1 || !Number.isSafeInteger(observedAt) ||
      observedAt > now || expiresAt !== observedAt + 8000 || now >= expiresAt ||
      !Array.isArray(attempts) || attempts.length > 64) return [];
  const rows = attempts.map(item => projectAttempt(item,run));
  if (rows.includes(null)) return [];
  const prior = latest.get(file);
  const digest = createHash('sha256').update(body).digest('hex');
  if (prior && (sequence < prior.sequence || observedAt < prior.observedAt ||
      (sequence === prior.sequence && digest !== prior.digest))) return [];
  latest.set(file, { sequence, observedAt, digest, expiresAt });
  return rows;
}

// Observations can disappear between enumeration and open. Never let that
// interfere with protocol data, and never clean up a file on the read path.
export async function readObservations(root, now = Date.now()) {
  for (const [key, item] of latest) if (item.expiresAt <= Date.now()) latest.delete(key);
  try {
    let dir = root;
    for (const name of ['.trellis','tmp','runtime']) {
      dir = path.join(dir,name);
      if (!(await lstat(dir)).isDirectory()) return [];
    }
    const names = (await readdir(dir)).filter(name => /^run-[a-f0-9]{16}\.json$/.test(name)).slice(0,64);
    return (await Promise.all(names.map(name => readRun(dir,name,now).catch(() => [])))).flat();
  } catch { return []; }
}
