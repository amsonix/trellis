import https from 'node:https';
import { once } from 'node:events';
import { randomBytes,randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { mkdir,mkdtemp,rm,rmdir,open,readFile,readdir,unlink,writeFile } from 'node:fs/promises';
import { withLock } from '../../core/lock.mjs';
import { tmpdir } from 'node:os';
import { startLocalNode } from '../local/node.mjs';
import { startClusterPanel } from '../panel.mjs';
import { inventory,live,reserved } from './inventory.mjs';
import { createRemoteScheduler } from '../scheduler.mjs';
import { createFencingStore } from '../fencing-store.mjs';
import { createSampleBoard } from '../cluster/fixture.mjs';
import { binding,checks,hash,jobs } from '../cluster/sample.mjs';
import { centerPolicy,machineId,remoteId,privateFolder,requireValid } from './config.mjs';

export async function initializeCenter({ data,anchor,projectId }) {
  // Only create a new fixture. mkdir refuses an existing project or symlink.
  requireValid(!(await readdir(data)).length && !(await readdir(anchor)).length);
  const root = await createSampleBoard(data);
  const store = await createFencingStore({ root,directory:anchor,projectId });
  await store.initialize();
  await writeFile(join(data,'deployment.json'),JSON.stringify({ projectId,version:1 }),{ flag:'wx',mode:0o600 });
}

const wireBinding = ({ taskId,workerId,leaseId,attemptId }) => ({ taskId,workerId,leaseId,attemptId });

export async function startDemo() {
  const base = await mkdtemp(join(tmpdir(),'trellis-demo-'));
  const config = { data:join(base,'data'),anchor:join(base,'anchor'),projectId:'local-demo' };
  try {
    for (const dir of [config.data,config.anchor]) await mkdir(dir,{ mode:0o700 });
    await initializeCenter(config);
    const center = await startCenter(config);
    return { ...center,async close() {
      const drained = await center.close();
      requireValid(drained);
      await rm(base,{ recursive:true,force:true });
    } };
  } catch (error) { await rm(base,{ recursive:true,force:true }); throw error; }
}

export async function startCenter(config) {
  const { data,projectId } = config;
  const metadata = JSON.parse(await readFile(join(data,'deployment.json'),'utf8'));
  requireValid(metadata.projectId === projectId && metadata.version === 1);
  // A second port must not create a second independent operator session.
  // Leave the marker after a crash for explicit reconciliation.
  const marker = join(data,'active.lock');
  const lock = await open(marker,'wx',0o600);
  await lock.close();
  let node,directory;
  async function cleanup() {
    await node?.close();
    if (directory && !node?.load()) await rmdir(directory);
    await unlink(marker);
  }
  try {
    const policy = centerPolicy(config);
    requireValid(!policy.remoteEnabled || config.tls);
    if (policy.localEnabled) {
      directory = await mkdtemp(join(tmpdir(),'trellis-local-'));
      node = await startLocalNode({ directory,maxConcurrency:policy.maxConcurrency });
    }
    const center = await listen(config,policy,node);
    return { ...center,async close() { await center.close(); await cleanup(); return !node?.load(); } };
  } catch (error) { await cleanup(); throw error; }
}

async function listen({ data,anchor,projectId,host,port,tls },policy,node) {
  const root = await privateFolder(join(data,'board'));
  const fencingStore = await createFencingStore({ root,directory:anchor,projectId });
  const operator = Symbol('local console');
  const offers = new Map(), sessions = new Map(), queries = new Map(), staged = new Map();
  const localKey = Symbol('local worker');
  const presence = new Map(), failed = new Set(), pending = new Set();
  let observed = null,closing = false;
  const scheduler = createRemoteScheduler({ root,projectId,fencingStore,batch:3,...checks(root),
    authorizeOperator:key => key === operator ? 'operator:deployment' : null,
    verifyExit:lease => observed === lease.leaseId,
    authenticateWorker:async (credential,{ action }) => {
      if (credential === localKey) return node && ['claim','pull','submit'].includes(action) ? 'local' : null;
      const { workerId,pin,until,actions } = credential;
      const store = action === 'receipt' ? queries : sessions;
      if (store.get(workerId) !== credential || until <= Date.now() || !actions.includes(action)) return null;
      return await scheduler.certificateMatches(workerId,pin,action) ? workerId : null;
    }
  });
  // A restart drops all grants. A missing staged result is never an exit signal.
  const outstanding = Object.values((await scheduler.snapshot()).leases).filter(reserved).map(l => l.leaseId);
  const admin = { credential:operator };
  const initial = await scheduler.snapshot();
  requireValid(!initial.receipts['certificate:local']);
  if (node && !initial.workers.local) await scheduler.registerWorker({ ...admin,workerId:'local',projects:[projectId],actions:['claim','pull','submit'] });
  const fleet = inventory({ root,policy,node,offers,presence,staged,outstanding,failed });
  const invalidate = id => { presence.delete(id); offers.delete(id); sessions.delete(id); queries.delete(id); };

  function expire() {
    for (const [key,offer] of offers) if (offer.until <= Date.now()) invalidate(key);
  }
  async function snapshotView() {
    expire();
    return fleet.view(await scheduler.snapshot());
  }
  async function localExecution(lease,pack) {
    try {
      const submission = await node.execute(pack);
      await withLock(root,async () => {
        observed = lease.leaseId;
        try { await scheduler.submit({ credential:localKey,...binding(lease),submission }); }
        finally { observed = null; }
      });
    } catch { failed.add(lease.leaseId); }
  }
  async function control(line,expected) {
    expire();
    const [op,id,arg,confirmation,...extra] = line.trim().split(/\s+/);
    const snapshot = await scheduler.snapshot();
    const leases = Object.values(snapshot.leases);
    if (op === 'status' && !id) return {
      ...await fleet.view(snapshot),
      attempts:leases.map(l => ({ ...wireBinding(l),state:failed.has(l.leaseId) ? 'unconfirmed' : l.state === 'active' && !live(l) ? 'expired' : l.state,
        staged:staged.has(l.leaseId),board:l.board ?? null }))
    };
    requireValid(!extra.length && id);
    if (['register','rotate','revoke','assign'].includes(op)) {
      requireValid(machineId(id) && !confirmation);
      if (op !== 'assign') requireValid(policy.remoteEnabled && remoteId(id));
      if (op === 'register' || op === 'rotate') {
        const result = await scheduler.bindCertificate({ ...admin,workerId:id,pin:arg,rotate:op === 'rotate' });
        invalidate(id);
        return result;
      }
      if (op === 'revoke') {
        requireValid(!arg);
        await scheduler.revoke({ ...admin,workerId:id });
        invalidate(id);
        for (const lease of leases) if (lease.workerId === id) staged.delete(lease.leaseId);
        return { revoked:id };
      }
      const workerId = await fleet.choose(snapshot,arg,id,expected);
      const attemptId = randomUUID();
      const reply = { assigned:arg,workerId };
      if (workerId === 'local') {
        const lease = await scheduler.claim({ credential:localKey,taskId:arg,attemptId,requestId:attemptId,domains:[jobs.get(arg)],ttlMs:180000 });
        try {
          const pack = await scheduler.taskPackage({ credential:localKey,...binding(lease) });
          return { reply,lease,pack };
        } catch (error) { failed.add(lease.leaseId); throw error; }
      }
      offers.set(workerId,{ taskId:arg,attemptId,until:Date.now()+120000 });
      return reply;
    }
    const lease = snapshot.leases[id];
    requireValid(lease && arg && lease.attemptId === arg);
    const input = { ...admin,...binding(lease) };
    if (op === 'recover' && !confirmation) return { board:await scheduler.recoverResult(input) };
    // Only the trusted local operator can attest to an independent process and
    // workspace observation. A Worker message cannot set this value.
    requireValid(confirmation === 'verified-exit');
    observed = id;
    try {
      if (op === 'release') {
        await scheduler.confirmStopped(input);
        failed.delete(id);
      } else {
        requireValid(op === 'accept' && live(lease) && staged.has(id));
        await scheduler.submit(staged.get(id));
      }
      staged.delete(id);
      invalidate(lease.workerId);
      const result = (await scheduler.snapshot()).leases[id];
      return { state:result.state,board:result.board ?? null };
    } finally { observed = null; }
  }

  async function request(action,pin,authorization,body) {
    const { workerId } = body;
    requireValid(!closing && remoteId(workerId));
    if (action === 'presence') {
      requireValid(!authorization && Object.keys(body).length === 1 && await scheduler.certificateMatches(workerId,pin,'claim'));
      expire();
      presence.set(workerId,Date.now()+7000);
      return { offered:offers.has(workerId) };
    }
    const current = (action === 'receipt' ? queries : sessions).get(workerId);
    if (action === 'session') {
      const query = Object.hasOwn(body,'leaseId');
      requireValid(!authorization && Object.keys(body).length === (query ? 2 : 1));
      const mode = query ? 'receipt' : 'claim';
      requireValid(await scheduler.certificateMatches(workerId,pin,mode));
      const offer = offers.get(workerId);
      const lease = query && (await scheduler.snapshot()).leases[body.leaseId];
      requireValid(query ? lease && lease.workerId === workerId : offer && offer.until > Date.now());
      requireValid(query || !current?.lease || current.until <= Date.now());
      const token = randomBytes(32).toString('hex');
      const store = query ? queries : sessions;
      store.set(workerId,{ workerId,pin,digest:hash('Bearer '+token),until:Date.now()+240000,
        actions:query ? ['receipt'] : ['claim','pull','submit'],offer:query ? null : offer,query:query ? binding(lease) : null });
      return { token };
    }
    requireValid(current && current.pin === pin && current.until > Date.now() && current.digest === hash(authorization || ''));
    const credential = current;
    if (action === 'receipt') {
      requireValid(current.query && Object.keys(body).length === 1);
      const { state,board } = await scheduler.receipt({ credential,...current.query });
      return { state,board:board ?? null };
    }
    if (action === 'claim') {
      const { offer } = current;
      requireValid(Object.keys(body).length === 1 && offer && offers.get(workerId) === offer && offer.until > Date.now());
      offers.delete(workerId);
      const { taskId,attemptId } = offer;
      const lease = await scheduler.claim({ credential,taskId,attemptId,requestId:attemptId,domains:[jobs.get(taskId)],ttlMs:180000 });
      current.lease = lease;
      return scheduler.taskPackage({ credential,...binding(lease) });
    }
    const { lease } = current;
    requireValid(action === 'stage' && lease && !staged.has(lease.leaseId) && body.projectId === projectId &&
      body.taskId === lease.taskId && body.leaseId === lease.leaseId && body.attemptId === lease.attemptId &&
      body.fencingToken === lease.fencingToken && await scheduler.certificateMatches(workerId,pin,'submit'));
    requireValid(live((await scheduler.snapshot()).leases[lease.leaseId]));
    staged.set(lease.leaseId,{ credential,...binding(lease),submission:body });
    return { state:'staged',...wireBinding(lease) };
  }

  const prefix = '/v1/'+projectId+'/';
  const server = policy.remoteEnabled && https.createServer({ ...tls,requestCert:true,requestTimeout:15000,headersTimeout:10000 },async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','application/json');
    res.setHeader('Connection','close');
    try {
      const action = req.url.slice(prefix.length);
      requireValid(req.socket.authorized && req.method === 'POST' && req.url.startsWith(prefix) &&
        ['presence','session','claim','stage','receipt'].includes(action) && req.headersDistinct.host?.length === 1 &&
        req.headers.host === host+':'+server.address().port && req.headers['content-type'] === 'application/json' &&
        (req.headersDistinct.authorization?.length ?? 0) <= 1);
      const pin = req.socket.getPeerCertificate().fingerprint256;
      let raw = '';
      req.setEncoding('utf8');
      for await (const part of req) {
        raw += part;
        requireValid(Buffer.byteLength(raw) <= 8192);
      }
      const body = JSON.parse(raw);
      const value = await withLock(root,() => request(action,pin,req.headers.authorization,body));
      res.end(JSON.stringify(value));
    } catch { res.writeHead(403).end('{"error":"REFUSED"}'); }
  });
  // Run hosts outside the ledger lock. Track admission through submission so
  // shutdown cannot interrupt a just-accepted task or remove its workspace.
  const track = promise => {
    pending.add(promise);
    const forget = () => pending.delete(promise);
    promise.then(forget,forget);
  };
  async function dispatch(line,expected) {
    const result = await withLock(root,() => control(line,expected));
    if (!result.pack) return result;
    track(localExecution(result.lease,result.pack));
    return result.reply;
  }
  async function command(line,expected) {
    requireValid(!closing);
    const admission = dispatch(line,expected);
    track(admission);
    return admission;
  }
  let panel;
  try {
    if (server) {
      server.listen({ host,port,exclusive:true });
      await once(server,'listening');
    }
    panel = await startClusterPanel({ snapshot:() => withLock(root,snapshotView),resolveTarget:fleet.resolveTarget,
      assign:({ taskId,target,workerId }) => command('assign '+target+' '+taskId,workerId) });
  } catch (error) { if (server) server.close(); throw error; }
  return { port:server ? server.address().port : null,url:panel.url,mode:fleet.mode,outstanding,command:line => command(line),
    async close() {
      closing = true;
      await panel.close();
      if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
      while (pending.size) await Promise.allSettled([...pending]);
      await withLock(root,async () => {});
    } };
}
