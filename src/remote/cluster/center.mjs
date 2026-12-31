import https from 'node:https';
import { randomUUID,randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createFencingStore } from '../fencing-store.mjs';
import { createRemoteScheduler } from '../scheduler.mjs';
import { nextAction,verifyTask } from '../../core/project.mjs';
import { parseTasks } from '../../core/tasks.mjs';
import { withLock } from '../../core/lock.mjs';
import { serve } from './channel.mjs';
import { binding,checks,hash,jobs,machines,projectId } from './sample.mjs';

const actions = ['claim','pull','submit'];
const refused = code => { throw Object.assign(new Error('refused'),{ code }); };
const prefix = '/v1/'+projectId+'/';

serve(async ({ root,directory,pins,tls,first }) => {
  const fencingStore = await createFencingStore({ root,directory,projectId });
  if (first) await fencingStore.initialize();
  const grants = new Map(), staged = new Map(), stopped = new Set();
  const admin = Symbol('operator');
  const identity = (credential,{ action,projectId:scope }) => {
    const grant = grants.get(credential.digest);
    if (!grant || Date.now() >= grant.until || grant.pin !== credential.pin || scope !== projectId ||
        credential.authority !== authority || !actions.includes(action)) return null;
    return grant.workerId;
  };
  const scheduler = createRemoteScheduler({ root,projectId,fencingStore,...checks(root),
    authenticateWorker:identity,authorizeOperator:key => key === admin ? 'operator:local' : null,
    verifyExit:lease => stopped.has(lease.leaseId)
  });
  if (first) for (const workerId of machines) {
    await scheduler.registerWorker({ credential:admin,workerId,projects:[projectId],actions });
  }
  await scheduler.snapshot(); // A restart must reconcile the existing anchor before listening.

  async function receive(req) {
    if (!req.socket.authorized || req.method !== 'POST' || req.headers['content-type'] !== 'application/json' ||
        ![prefix+'claim',prefix+'stage'].includes(req.url)) refused('DENIED');
    const credential = { digest:hash(req.headers.authorization || ''),pin:req.socket.getPeerCertificate().fingerprint256,
      authority:req.headers.host };
    const claim = req.url === prefix+'claim';
    const workerId = identity(credential,{ action:claim ? 'claim' : 'submit',projectId });
    if (!workerId) refused(grants.has(credential.digest) ? 'IDENTITY' : 'UNASSIGNED');
    let raw = '';
    req.setEncoding('utf8');
    for await (const chunk of req) {
      raw += chunk;
      if (Buffer.byteLength(raw) > 8192) refused('DENIED');
    }
    const data = JSON.parse(raw);
    if (data.workerId !== workerId) refused('IDENTITY');
    const grant = grants.get(credential.digest);
    if (claim) {
      if (grant.used || Object.keys(data).length !== 1) refused('DENIED');
      grant.used = true;
      const { taskId,attemptId,ttlMs } = grant;
      const lease = await scheduler.claim({ credential,taskId,attemptId,requestId:attemptId,domains:[jobs.get(taskId)],ttlMs });
      grant.lease = lease;
      return scheduler.taskPackage({ credential,...binding(lease) });
    }
    const lease = grant.lease;
    if (!lease || data.leaseId !== lease.leaseId || staged.has(lease.leaseId) || Date.now() >= lease.expiresAt ||
        data.projectId !== projectId || data.taskId !== lease.taskId || data.attemptId !== lease.attemptId ||
        data.fencingToken !== lease.fencingToken) refused('DENIED');
    staged.set(lease.leaseId,{ credential,...binding(lease),submission:data });
    return { staged:true };
  }

  const server = https.createServer({ ...tls,requestCert:true,rejectUnauthorized:true,requestTimeout:15000 },async (req,res) => {
    try { res.end(JSON.stringify(await receive(req))); }
    catch (error) {
      const code = ['IDENTITY','UNASSIGNED','REMOTE_LEASE_CONFLICT','REMOTE_TASK_NOT_CANDIDATE'].includes(error.code) ? error.code : 'DENIED';
      res.writeHead(403).end(JSON.stringify({ error:code }));
    }
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const port = server.address().port, authority = '127.0.0.1:'+port;

  async function snapshot() {
    return withLock(root,async () => {
      const state = await scheduler.snapshot();
      const { tasks } = await parseTasks(root);
      const next = await nextAction(root,'executor',{ batch:2 });
      const ready = new Set(next.kind === 'tasks' && next.source === 'ready' ? next.tasks.map(t => t.id) : []);
      const leases = Object.values(state.leases);
      return tasks.map(({ id:taskId,title,status }) => {
        const lease = leases.find(l => l.taskId === taskId && l.state !== 'stopped');
        const done = status === 'done' && lease?.board;
        const frozen = lease && (lease.state === 'frozen' || lease.expiresAt <= Date.now());
        return { taskId,title,workerId:lease?.workerId ?? null,reportId:done?.reportId ?? null,evidenceIds:done?.evidenceIds ?? [],
          status:done ? 'done' : frozen ? 'frozen' : lease ? 'running' : ready.has(taskId) ? 'ready' : 'waiting' };
      });
    });
  }

  return { ready:port,async handle(action,data) {
    if (action === 'snapshot') return snapshot();
    if (action === 'grant') {
      const { workerId,taskId,fault } = data;
      if (!machines.includes(workerId) || !jobs.has(taskId)) refused('DENIED');
      const token = randomBytes(32).toString('hex');
      grants.set(hash('Bearer '+token),{ workerId,taskId,pin:pins[workerId],until:Date.now()+120000,
        attemptId:randomUUID(),ttlMs:fault ? 2000 : 90000 });
      return { token,port };
    }
    // These messages arrive only over the operator pipe, never through HTTPS.
    const lease = (await scheduler.snapshot()).leases[data.leaseId];
    if (!lease || lease.workerId !== data.workerId || lease.attemptId !== data.attemptId) refused('DENIED');
    if (action === 'confirm') {
      if (data.observed) stopped.add(lease.leaseId);
      return (await scheduler.confirmStopped({ credential:admin,...binding(lease) })).state;
    }
    if (action !== 'complete' || !staged.has(lease.leaseId)) refused('DENIED');
    stopped.add(lease.leaseId);
    const request = staged.get(lease.leaseId);
    const receipt = await scheduler.submit(request);
    staged.delete(lease.leaseId);
    grants.delete(request.credential.digest);
    const verification = await verifyTask(root,lease.taskId);
    if (!receipt.verified || verification.exitCode !== 0) refused('VERIFY_FAILED');
    return receipt.commitRef;
  } };
});
