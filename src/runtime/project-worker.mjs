import { fork } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { sha256 } from '../core/util.mjs';

const failure = code => Object.assign(Error(code),{ code });
const fields = { preview:['assign','maxRounds','timeoutMs','previewDigest','expiresAt'], start:['confirmation'], pause:['runId'], cancel:['runId'], status:[] };

export function projectWorkerEnvironment(source = process.env, isElectron = Boolean(process.versions.electron)) {
  const env = {};
  for (const key of ['PATH','SystemRoot','ComSpec','CODEX_HOME','DSH_HOME','DEEPSEEK_API_KEY']) {
    if (source[key]) env[key] = source[key];
  }
  if (isElectron) env.ELECTRON_RUN_AS_NODE = '1';
  return env;
}

// One long-lived Worker owns one Runtime and its in-memory approval/stop state.
export async function startProjectWorker({ root, maxConcurrency = 3 }) {
  if (![1,2,3].includes(maxConcurrency)) throw failure('INVALID_CAPACITY');
  const env = projectWorkerEnvironment();
  const cwd = await realpath(root);
  const child = fork(new URL('./project-worker-child.mjs',import.meta.url),[String(maxConcurrency)],{
    cwd,env,execArgv:[],stdio:['ignore','ignore','ignore','ipc'],windowsHide:true
  });
  const pending = new Map();
  let sequence = 0, closing, disconnected = false;
  function lost() {
    disconnected = true;
    for (const { reject } of pending.values()) reject(failure('WORKER_LOST'));
    pending.clear();
  }
  child.on('error',lost);
  child.on('disconnect',lost);
  const closed = new Promise(resolve => {
    child.once('exit',code => { lost(); resolve(code); });
    child.once('error',() => { if (!child.pid) resolve(null); });
  });
  child.on('message',({ id, value, error }) => {
    const waiter = pending.get(id);
    if (!waiter) return;
    pending.delete(id);
    if (error) waiter.reject(failure(error));
    else waiter.resolve(value);
  });
  async function send(action,payload) {
    if (disconnected || !child.connected) throw failure('WORKER_LOST');
    const id = ++sequence;
    return new Promise((resolve,reject) => {
      pending.set(id,{ resolve,reject });
      child.send({ id,action,payload },error => { if (error) lost(); });
    });
  }
  async function request(action,payload = {}) {
    if (closing) throw failure('WORKER_CLOSED');
    if (typeof action !== 'string' || !Object.hasOwn(fields,action) || !payload ||
        Object.getPrototypeOf(payload) !== Object.prototype || Object.entries(payload).some(([k,v]) =>
          !fields[action].includes(k) || (v !== undefined && typeof v !== 'string' && !Number.isSafeInteger(v)) ||
          (typeof v === 'string' && v.length > 4096))) throw failure('INVALID_REQUEST');
    return send(action,payload);
  }
  const status = () => request('status');
  async function shutdown() {
    try { await send('close'); }
    finally {
      if (child.connected) child.disconnect();
      if (await closed !== 0) throw failure('STOP_UNCONFIRMED');
    }
  }
  const close = () => closing ??= shutdown();
  try { await status(); }
  catch (error) { await close().catch(() => {}); throw error; }
  return Object.freeze({ projectId:sha256(cwd),maxConcurrency,request,status,close });
}
