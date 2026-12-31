import { readdir } from 'node:fs/promises';
import { verifyWorkerTaskPackage } from '../../core/remote-worker.mjs';
import { launch } from '../cluster/channel.mjs';
import { jobs } from '../cluster/sample.mjs';
import { privateFolder,requireValid } from '../deployment/config.mjs';

// The center owns authorization and durable leases. This adapter only accepts
// the fixed sample jobs. Neither the standby nor its hosts receive credentials.
export async function startLocalNode({ directory,maxConcurrency = 3 }) {
  requireValid(typeof process.getuid === 'function');
  requireValid(Number.isInteger(maxConcurrency) && maxConcurrency >= 1 && maxConcurrency <= 3);
  const cwd = await privateFolder(directory);
  requireValid((await readdir(cwd)).length === 0);
  const worker = launch('../local/worker',cwd);
  const pending = new Set(), reserved = new Set(), attempts = new Set(), leases = new Set();
  let closing,failed = false,projectId;
  const online = () => !closing && !failed && worker.live();
  try {
    requireValid(await worker.call('start',maxConcurrency) === worker.pid);
  } catch (error) {
    await worker.stop('SIGKILL');
    throw error;
  }

  async function run(pack) {
    try {
      const result = await worker.call('execute',pack);
      requireValid(!failed && worker.live() && pack.lease.expiresAt > Date.now() &&
        result.projectId === projectId && result.workerId === 'local' && result.taskId === pack.taskId &&
        result.attemptId === pack.attemptId && result.leaseId === pack.lease.leaseId &&
        result.fencingToken === pack.lease.fencingToken && result.baseRef === pack.baseRef);
      reserved.delete(pack.taskId);
      return result;
    } catch {
      // Loss of IPC cannot prove exit. Keep unresolved slots reserved and
      // require the center to reconcile them without retrying or reassigning.
      failed = true;
      throw new Error('LOCAL_EXIT_UNCONFIRMED');
    }
  }

  async function execute(input) {
    requireValid(online() && reserved.size < maxConcurrency);
    const pack = structuredClone(input);
    const { taskId,attemptId,lease,task } = verifyWorkerTaskPackage(pack);
    requireValid(lease.workerId === 'local' && lease.expiresAt > Date.now() &&
      task.scope.length === 1 && jobs.get(taskId) === task.scope[0] &&
      !reserved.has(taskId) && !attempts.has(attemptId) && !leases.has(lease.leaseId));
    projectId ??= pack.projectId;
    requireValid(projectId === pack.projectId);
    attempts.add(attemptId);
    leases.add(lease.leaseId);
    reserved.add(taskId);
    const promise = run(pack);
    pending.add(promise);
    try { return await promise; } finally { pending.delete(promise); }
  }

  async function shutdown() {
    await Promise.allSettled([...pending]);
    const timer = setTimeout(() => worker.stop('SIGKILL'),2000);
    try { await worker.stop(); } finally { clearTimeout(timer); }
  }
  return { online,load:() => reserved.size,execute,close:() => closing ??= shutdown() };
}
