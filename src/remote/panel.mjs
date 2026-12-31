import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const host = '127.0.0.1';
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/panel.css', ['panel.css', 'text/css']],
  ['/panel.mjs', ['panel.mjs', 'text/javascript']]
]);
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
const statuses = new Set(['ready', 'running', 'done', 'frozen', 'waiting', 'offered', 'staged', 'failed']);
const available = worker => worker.online && worker.load < worker.capacity;

function publicAgentReply(reply) {
  if (!reply || typeof reply !== 'object') return { kind:'blocked', reason:'INVALID_REPLY' };
  const base = { kind: id(reply.kind) ? reply.kind : 'blocked', reason: typeof reply.reason === 'string' ? reply.reason : null };
  if (base.kind === 'answer') return { ...base, candidates:Array.isArray(reply.candidates) ? reply.candidates.map(({ id:taskId,title,priority }) => ({ taskId,title,priority })) : [] };
  if (base.kind === 'preview') {
    const plan = reply.plan;
    if (!plan || !Array.isArray(plan.assignments)) return { kind:'blocked', reason:'INVALID_PLAN' };
    return { ...base, kind:'plan', nonce:reply.nonce, expiresAt:reply.expiresAt, notice:reply.notice ?? null,
      maxRounds:plan.maxRounds, timeoutMs:plan.timeoutMs, previewDigest:plan.previewDigest,
      assignments:plan.assignments.map(({ taskId,host,provider,model,effort,requested,version,writeDomains }) =>
        ({ taskId,host,provider,model,effort,requested,version,writeDomains:Array.isArray(writeDomains) ? writeDomains : [] })) };
  }
  if (base.kind === 'result') return { ...base, runId:reply.runId ?? null, phase:reply.phase ?? null, needsUser:reply.needsUser === true,
    tasks:Array.isArray(reply.tasks) ? reply.tasks.map(({ taskId,phase,reason,handoff,reportId,evidenceIds,receiptStatus,verified }) =>
      ({ taskId,phase,reason,handoff,reportId,evidenceIds,receiptStatus,verified })) : [] };
  if (base.kind === 'review') return { ...base, runId:reply.runId, taskId:reply.taskId,
    baseline:typeof reply.baseline === 'string' ? reply.baseline : '',
    diff:typeof reply.diff === 'string' ? reply.diff.slice(0,12000) : '', diffTruncated:reply.diffTruncated === true,
    evidence:Array.isArray(reply.evidence) ? reply.evidence.slice(0,40).map(({ id,verdict,verificationLevel,exitCode,proves }) =>
      ({ id,verdict,verificationLevel,exitCode,proves })) : [], verified:reply.verified === true,
    crossHostStatus:'unverified',
    notice:typeof reply.notice === 'string' ? reply.notice : '' };
  return base;
}

// The panel never serializes scheduler objects or return values from assign.
// The center supplies non-sensitive labels, not report bodies or host output.
function project({ workers, tasks, mode, runtime }) {
  const workerIds = new Set();
  const taskIds = new Set();
  return {
    ...(['local','hybrid','remote','project','disabled'].includes(mode) ? { mode } : {}),
    ...(runtime ? { runtime:{ phase:id(runtime.phase) ? runtime.phase : 'unknown',
      runId:id(runtime.runId) ? runtime.runId : null } } : {}),
    workers: workers.map(({ workerId, online, capabilities, load, capacity }) => {
      if (!id(workerId) || workerIds.has(workerId) || !Array.isArray(capabilities) ||
          !Number.isSafeInteger(load) || load < 0 || !Number.isSafeInteger(capacity) || capacity < 0) {
        throw new Error('Invalid worker');
      }
      workerIds.add(workerId);
      return { workerId, online: online === true, capabilities: capabilities.filter(id), load, capacity };
    }),
    tasks: tasks.map(({ taskId, title, status, workerId, reportId, evidenceIds }) => {
      if (!id(taskId) || taskIds.has(taskId) || typeof title !== 'string' ||
          !statuses.has(status) || (workerId !== null && !id(workerId))) throw new Error('Invalid task');
      taskIds.add(taskId);
      return { taskId, title, status, workerId, reportId: id(reportId) ? reportId : null,
        evidenceIds: Array.isArray(evidenceIds) ? evidenceIds.filter(id) : [] };
    })
  };
}

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, {
    'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
  });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function trusted(req, authority) {
  const { host, origin, 'sec-fetch-site': site } = req.headersDistinct;
  return host?.length === 1 && host[0] === authority &&
    (!origin || (origin.length === 1 && origin[0] === 'http://' + authority)) &&
    (!site || (site.length === 1 && ['none', 'same-origin'].includes(site[0])));
}

async function payload(req) {
  if (req.headers['content-type'] !== 'application/json') return null;
  let body = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    body += chunk;
    if (Buffer.byteLength(body) > 2048) return null;
  }
  try { return JSON.parse(body); } catch { return null; }
}

function candidate(view, taskId, workerId) {
  const task = view.tasks.find(row => row.taskId === taskId);
  if (task?.status !== 'ready' || task.workerId !== null) return null;
  if (!view.workers.some(w => available(w) && (workerId === null || w.workerId === workerId))) return null;
  return task;
}

// Keep the actual Runtime authorization in the center, including on failed starts.
function projectControl(runtime, snapshot) {
  let ticket, busy = false;
  return async (action, data, nonce, res) => {
    if (busy) return send(res,409,{ error:'BUSY' });
    busy = true;
    try {
      const previous = ticket;
      if (action !== 'start' || previous?.csrfNonce === nonce) ticket = null;
      if (action === 'preview') {
        const limit = (n,max) => n === undefined || (Number.isInteger(n) && n > 0 && n <= max);
        const entry = /^T-(?:\d+|[0-9a-f]{8}):(?:codex:[a-zA-Z0-9._/-]{1,100}|dsh:configured)$/;
        if (typeof data?.assign !== 'string' || data.assign.split(',').length > 3 || !data.assign.split(',').every(item => entry.test(item)) ||
            !limit(data.maxRounds,100) || !limit(data.timeoutMs,2147483647) ||
            Object.keys(data).some(k => !['assign','maxRounds','timeoutMs'].includes(k))) return send(res,400,{ error:'INPUT' });
        const plan = await runtime.request(action,data);
        const assignments = plan.assignments.map(({ taskId,host,requested,version,writeDomains }) =>
          ({ taskId,host,requested,version,writeDomains }));
        if (!plan.confirmation || assignments.map(a => [a.taskId,a.host,a.requested].join(':')).join(',') !== data.assign) {
          return send(res,409,{ error:'CHANGED' });
        }
        const csrfNonce = randomBytes(32).toString('hex');
        ticket = { csrfNonce,confirmation:plan.confirmation,expires:Date.now()+60000 };
        return send(res,200,{ assignments,csrfNonce,maxRounds:plan.maxRounds,timeoutMs:plan.timeoutMs,
          baseRef:plan.project?.baseRef, maxConcurrency:plan.project?.maxConcurrency,planDigest:plan.planDigest });
      }
      if (action === 'start') {
        if (!previous || previous.csrfNonce !== nonce || previous.expires <= Date.now() ||
            data?.confirm !== true || Object.keys(data).length !== 1) return send(res,403,{ error:'CONFIRMATION' });
        await runtime.request(action,{ confirmation:previous.confirmation });
      } else {
        if (!id(data?.runId) || Object.keys(data).length !== 1) return send(res,400,{ error:'INPUT' });
        if ((await snapshot()).runtime?.runId !== data.runId) return send(res,409,{ error:'CHANGED' });
        await runtime.request(action,data);
      }
      return send(res,200,{ accepted:true });
    } catch { return send(res,409,{ error:'REFUSED' }); }
    finally { busy = false; }
  };
}

// A local operator previews a single assignment. The nonce binds the requested
// target and task to that preview. The center still owns atomic lease admission.
export async function startClusterPanel({ port = 0, snapshot, assign, resolveTarget, runtime, agent }) {
  if (!Number.isInteger(port) || port < 0 || port > 65535 || typeof snapshot !== 'function' ||
      typeof (runtime ? runtime.request : assign) !== 'function') {
    throw new TypeError('A local port and snapshot/assign callbacks are required');
  }
  const previews = new Map();
  const control = runtime && projectControl(runtime,snapshot);
  const busy = new Set();
  const server = http.createServer({ requestTimeout: 10_000 }, async (req, res) => {
    try {
      const authority = host + ':' + server.address().port;
      if (!trusted(req, authority)) return send(res, 403, { error: 'ORIGIN' });
      const asset = assets.get(req.url);
      if (asset && req.method === 'GET') {
        return send(res, 200, await readFile(new URL('panel-assets/' + asset[0], import.meta.url), 'utf8'), asset[1]);
      }
      if (req.headers['x-trellis-cluster'] !== '1') return send(res, 403, { error: 'HEADER' });
      if (req.url === '/api/v1/snapshot' && req.method === 'GET') return send(res, 200, project(await snapshot()));
      if (agent && req.url === '/api/v1/agent/message' && req.method === 'POST') {
        const data = await payload(req);
        if (!data || typeof data.message !== 'string' || !data.message.trim() || data.message.length > 2000 || Object.keys(data).length !== 1) return send(res,400,{ error:'INPUT' });
        return send(res,200,publicAgentReply(await agent.message(data.message)));
      }
      if (agent && req.url === '/api/v1/agent/confirm' && req.method === 'POST') {
        const data = await payload(req);
        if (!data || typeof data.nonce !== 'string' || !/^[a-f0-9]{32}$/.test(data.nonce) || Object.keys(data).length !== 1) return send(res,400,{ error:'INPUT' });
        return send(res,200,publicAgentReply(await agent.confirm(data.nonce)));
      }
      if (agent && req.url === '/api/v1/agent/result' && req.method === 'POST') {
        const data = await payload(req);
        if (!data || typeof data.runId !== 'string' || !/^run-[a-f0-9]{16}$/.test(data.runId) || Object.keys(data).some(key => !['runId','taskId'].includes(key))) return send(res,400,{ error:'INPUT' });
        return send(res,200,publicAgentReply(await agent.result(data.runId, data.taskId)));
      }
      if (agent && req.url === '/api/v1/agent/review' && req.method === 'POST') {
        const data = await payload(req);
        if (!data || typeof data.runId !== 'string' || !/^run-[a-f0-9]{16}$/.test(data.runId) ||
            typeof data.taskId !== 'string' || !/^T-\d{3}$/.test(data.taskId) || Object.keys(data).length !== 2) return send(res,400,{ error:'INPUT' });
        return send(res,200,publicAgentReply(await agent.review(data.runId,data.taskId)));
      }
      if (agent && req.url === '/api/v1/agent/feedback' && req.method === 'POST') {
        const data = await payload(req);
        if (!data || typeof data.runId !== 'string' || !/^run-[a-f0-9]{16}$/.test(data.runId) ||
            typeof data.taskId !== 'string' || !/^T-\d{3}$/.test(data.taskId) ||
            typeof data.comment !== 'string' || !data.comment.trim() || data.comment.length > 1000 ||
            (data.path !== undefined && (typeof data.path !== 'string' || data.path.length > 240 || /[\p{Cc}]/u.test(data.path))) ||
            (data.line !== undefined && (!Number.isInteger(data.line) || data.line < 1 || data.line > 1000000)) ||
            Object.keys(data).some(key => !['runId','taskId','path','line','comment'].includes(key))) return send(res,400,{ error:'INPUT' });
        return send(res,200,publicAgentReply(await agent.feedback(data)));
      }
      const action = /^\/api\/v1\/runtime\/(preview|start|pause|cancel)$/.exec(req.url)?.[1];
      if (control ? !action : !['/api/v1/preview', '/api/v1/assign'].includes(req.url)) return send(res, 404, { error: 'ROUTE' });
      if (req.method !== 'POST' || req.headers.origin !== 'http://' + authority) return send(res, 403, { error: 'ORIGIN' });
      const data = await payload(req);
      const preview = req.url === '/api/v1/preview';
      const nonce = req.headers['x-trellis-cluster-csrf'];
      if (control) return control(action,data,nonce,res);
      const ticket = previews.get(nonce);
      if (!preview) {
        previews.delete(nonce);
        if (!ticket || ticket.expires <= Date.now() || data?.confirm !== true || ticket.workerId !== data.workerId ||
            ticket.task.taskId !== data.taskId) return send(res, 403, { error: 'CONFIRMATION' });
      }
      if (!id(data?.taskId) || !(data.workerId === null || id(data.workerId)) ||
          Object.keys(data).length !== (preview ? 2 : 3)) return send(res, 400, { error: 'INPUT' });
      const { taskId, workerId } = data;
      if (busy.has(taskId)) return send(res, 409, { error: 'BUSY' });
      busy.add(taskId);
      try {
        const view = project(await snapshot());
        const target = workerId ?? 'auto';
        let resolved = workerId;
        if (resolveTarget) {
          try { resolved = await resolveTarget({ taskId,target },view); }
          catch { return send(res,409,{ error:'UNAVAILABLE' }); }
          if (!id(resolved) || (target === 'remote' ? resolved === 'local' : target !== 'auto' && target !== resolved)) {
            return send(res,409,{ error:'UNAVAILABLE' });
          }
        }
        const task = candidate(view, taskId, resolved);
        if (!task) return send(res, 409, { error: 'UNAVAILABLE' });
        if (preview) {
          if (previews.size >= 128) previews.delete(previews.keys().next().value);
          const csrfNonce = randomBytes(32).toString('hex');
          previews.set(csrfNonce, { task, workerId, resolved, expires: Date.now() + 60_000 });
          return send(res, 200, { taskId, title: task.title, workerId, csrfNonce, ...(resolveTarget ? { resolvedWorkerId:resolved } : {}) });
        }
        if (ticket.resolved !== resolved || ticket.task.title !== task.title || ticket.expires <= Date.now()) return send(res, 409, { error: 'CHANGED' });
        for (const [key, other] of previews) if (other.task.taskId === taskId) previews.delete(key);
        if (await assign({ taskId, workerId:resolved, ...(resolveTarget ? { target } : {}) }) === false) return send(res, 409, { error: 'REFUSED' });
        return send(res, 200, { accepted: true });
      } finally { busy.delete(taskId); }
    } catch { send(res, 503, { error: 'UNAVAILABLE' }); }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => { server.off('error', reject); resolve(); });
  });
  return {
    url: 'http://' + host + ':' + server.address().port,
    close: () => new Promise(resolve => server.close(resolve))
  };
}
