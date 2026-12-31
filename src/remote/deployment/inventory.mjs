import { nextAction } from '../../core/project.mjs';
import { parseTasks } from '../../core/tasks.mjs';
import { selectWorker } from '../placement.mjs';
import { jobs } from '../cluster/sample.mjs';
import { remoteId,requireValid } from './config.mjs';

export const reserved = lease => ['active','frozen'].includes(lease.state) || (lease.state === 'submitted' && !lease.board);
export const live = lease => lease.state === 'active' && lease.expiresAt > Date.now();

export function inventory({ root,policy,node,offers,presence,staged,outstanding,failed }) {
  const { localEnabled,remoteEnabled,maxConcurrency,preferLocal } = policy;
  const mode = localEnabled ? (remoteEnabled ? 'hybrid' : 'local') : (remoteEnabled ? 'remote' : 'disabled');
  const resolveTarget = ({target},view) => selectWorker(view.workers,{ target,preferLocal });
  async function view(snapshot) {
    const leases = Object.values(snapshot.leases);
    const busy = leases.filter(reserved);
    const blocked = busy.some(l => outstanding.includes(l.leaseId));
    const workers = [];
    for (const { workerId,revokedAt } of Object.values(snapshot.workers)) {
      const local = workerId === 'local';
      if (revokedAt || (local ? !localEnabled : !remoteEnabled || !remoteId(workerId))) continue;
      const load = busy.filter(l => l.workerId === workerId).length + Number(offers.has(workerId));
      const online = local ? node.online() && !failed.size : presence.get(workerId) > Date.now();
      workers.push({ workerId,online,load,capacity:local ? maxConcurrency : 1,capabilities:['synthetic'] });
    }
    const next = await nextAction(root,'executor',{ batch:3 });
    const ready = !blocked && next.kind === 'tasks' && next.source === 'ready' && !next.needsUser ? next.tasks.map(t => t.id) : [];
    const tasks = (await parseTasks(root)).tasks.filter(t => jobs.has(t.id)).map(({ id:taskId,title }) => {
      const lease = leases.find(l => l.taskId === taskId && l.state !== 'stopped');
      const offer = [...offers].find(([,item]) => item.taskId === taskId);
      let status = ready.includes(taskId) ? 'ready' : 'waiting';
      if (offer) status = 'offered';
      if (lease) {
        if (lease.board) status = 'done';
        else if (!live(lease) || outstanding.includes(lease.leaseId) || failed.has(lease.leaseId)) status = 'frozen';
        else status = staged.has(lease.leaseId) ? 'staged' : 'running';
      }
      return { taskId,title,status,workerId:lease?.workerId ?? offer?.[0] ?? null,
        reportId:lease?.board?.reportId ?? null,evidenceIds:lease?.board?.evidenceIds ?? [] };
    });
    return { mode,workers,tasks };
  }
  async function choose(snapshot,taskId,target,expected) {
    const current = await view(snapshot);
    requireValid(current.tasks.some(t => t.taskId === taskId && t.status === 'ready'));
    // Legacy CLI explicitly queues for a named, registered machine before
    // it connects. Neither the panel nor automatic policies use this path.
    if (!expected && remoteId(target)) {
      const worker = current.workers.find(w => w.workerId === target);
      requireValid(worker && !worker.load);
      if (!worker.online) {
        const next = await nextAction(root,'executor',{ batch:2 });
        requireValid(next.kind === 'tasks' && next.tasks.some(t => t.id === taskId));
        return target;
      }
    }
    const selected = resolveTarget({ target },current);
    requireValid(!expected || selected === expected);
    return selected;
  }
  return { mode,view,choose,resolveTarget };
}
