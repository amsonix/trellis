import { mkdtemp,lstat,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { fixture } from './fixture.mjs';
import { launch } from './channel.mjs';
import { machines } from './sample.mjs';
import { startClusterPanel } from '../panel.mjs';

export async function startLocalCluster({ exercise = false } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(),'trellis-local-'));
  const workers = new Map(), busy = new Set(), pending = new Map(), commits = new Map();
  const workspace = id => path.join(dir,'checkout-'+id);
  let center,port,panel,config,closed = false,failure,previousToken;

  async function startCenter(first) {
    const { root,directory,pins,peers } = config;
    center = launch('center',dir);
    port = await center.call('start',{ root,directory,pins,tls:peers.center,first });
  }
  async function startWorker(workerId) {
    if (closed) return;
    const worker = launch('worker',config.mirrors[workerId]);
    workers.set(workerId,worker);
    await worker.call('start',{ workerId,tls:config.peers[workerId],repository:config.mirrors[workerId],
      centerRoot:config.root,workspaceRoot:workspace(workerId) });
  }
  async function observe(workerId,kill = false) {
    const { code,signal } = await workers.get(workerId).stop(kill ? 'SIGKILL' : undefined);
    if (kill) assert.equal(signal,'SIGKILL');
    else assert.equal(code,0);
    await assert.rejects(lstat(workspace(workerId)),{ code:'ENOENT' });
  }
  async function faultCheck() {
    const taskId = 'T-001',workerId = 'charlie';
    const charlie = workers.get(workerId),alpha = workers.get('alpha');
    const grant = await center.call('grant',{ workerId,taskId,fault:true });
    await assert.rejects(alpha.call('claim',grant),/^Error: IDENTITY$/);
    await assert.rejects(alpha.call('claim',{ port,token:'absent' }),/^Error: UNASSIGNED$/);
    const lease = await charlie.call('claim',grant);
    // Kill after receipt of the lease, before the fixed host creates any files.
    await observe(workerId,true);
    const old = center.pid;
    await center.stop('SIGKILL');
    await startCenter(false);
    assert.notEqual(center.pid,old);
    await startWorker(workerId);
    await delay(Math.max(0,lease.expiresAt-Date.now()+1));
    const conflict = await center.call('grant',{ taskId,workerId:'alpha' });
    await assert.rejects(alpha.call('claim',conflict),/^Error: REMOTE_LEASE_CONFLICT$/);
    assert.equal((await center.call('snapshot')).find(t => t.taskId === taskId).status,'frozen');
    await assert.rejects(center.call('confirm',lease),/^Error: REMOTE_EXIT_UNCONFIRMED$/);
    assert.equal(await center.call('confirm',{ ...lease,observed:true }),'stopped');
    previousToken = lease.fencingToken;
  }
  async function snapshot() {
    const tasks = await center.call('snapshot');
    const rows = machines.map(workerId => ({ workerId,online:workers.get(workerId).live() && !failure,
      capabilities:['synthetic'],load:Number(busy.has(workerId)),capacity:1 }));
    return { workers:rows,tasks };
  }
  async function complete(lease) {
    const { workerId,taskId } = lease;
    const result = await workers.get(workerId).call('execute');
    assert.equal(result.staged,true);
    await observe(workerId);
    commits.set(taskId,await center.call('complete',lease));
    await startWorker(workerId);
    busy.delete(workerId);
  }
  function execute(lease) {
    // Keep a failed assignment reserved. Never silently retry a lost attempt.
    const result = complete(lease).catch(error => { failure = error; });
    pending.set(lease.taskId,result);
    return result;
  }
  async function assign({ taskId,workerId }) {
    const id = workerId ?? machines.find(name => !busy.has(name) && workers.get(name).live());
    if (!id || closed || failure || busy.has(id) || !workers.get(id)?.live() || pending.has(taskId)) return false;
    busy.add(id);
    try {
      const grant = await center.call('grant',{ workerId:id,taskId });
      const lease = await workers.get(id).call('claim',grant);
      assert.equal(lease.taskId,taskId);
      if (exercise) pending.set(taskId,lease);
      else execute(lease);
      return true;
    } catch (error) { failure = error; throw error; }
  }
  async function close() {
    closed = true;
    await panel?.close();
    await Promise.allSettled([...pending.values()]);
    await Promise.allSettled([...workers.values(),center].filter(Boolean).map(child => child.stop()));
    await rm(dir,{ recursive:true,force:true,maxRetries:3 });
  }
  try {
    config = await fixture(dir);
    await startCenter(true);
    await Promise.all(machines.map(startWorker));
    assert.equal(new Set([center.pid,...[...workers.values()].map(w => w.pid)]).size,4);
    if (exercise) await faultCheck();
    panel = await startClusterPanel({ snapshot,assign });
    return { url:panel.url,close,async check() {
      assert.ok(exercise);
      const origin = panel.url;
      const post = (action,body,nonce = '') => fetch(origin+'/api/v1/'+action,{ method:'POST',signal:AbortSignal.timeout(15000),
        headers:{ origin,'Content-Type':'application/json','X-Trellis-Cluster':'1','X-Trellis-Cluster-CSRF':nonce },body:JSON.stringify(body) });
      async function dispatch(taskId,workerId) {
        const data = { taskId,workerId };
        const preview = await post('preview',data);
        assert.equal(preview.status,200);
        const { csrfNonce } = await preview.json();
        const send = () => post('assign',{ ...data,confirm:true },csrfNonce);
        const response = await send();
        if (failure) throw failure;
        assert.equal(response.status,200);
        assert.equal((await send()).status,403);
        return pending.get(taskId);
      }
      assert.equal((await post('assign',{ taskId:'T-001',workerId:'bravo',confirm:true })).status,403);
      assert.ok((await snapshot()).tasks.every(t => t.workerId === null));
      const one = await dispatch('T-001','bravo');
      const two = await dispatch('T-002',null);
      assert.equal(one.workerId,'bravo');
      assert.equal(two.workerId,'alpha');
      assert.ok(one.fencingToken > previousToken);
      const parallel = (await snapshot()).tasks.filter(t => t.status === 'running').length;
      assert.equal(parallel,2);
      await Promise.all([execute(one),execute(two)]);
      if (failure) throw failure;
      await execute(await dispatch('T-003','charlie'));
      if (failure) throw failure;
      const { tasks,workers } = await snapshot();
      assert.equal(tasks.length,3);
      assert.equal(new Set(commits.values()).size,3);
      const results = tasks.map(({ taskId,workerId,status,reportId,evidenceIds }) => {
        assert.ok(status === 'done' && reportId && evidenceIds.length === 1);
        return { taskId,workerId,reportId,evidenceIds,commit:commits.get(taskId) };
      });
      return { ok:true,workers:workers.length,done:results.length,modelCalls:0,parallel,recovered:true,
        refused:['unconfirmed','identity','unassigned','duplicate','frozen','unobserved'],results };
    } };
  } catch (error) { await close(); throw error; }
}
