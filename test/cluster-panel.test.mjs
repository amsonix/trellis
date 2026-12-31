import assert from 'node:assert/strict';
import { request } from 'node:http';
import { test } from 'node:test';
import { startClusterPanel } from '../src/remote/panel.mjs';

const target = { taskId: 'T-001', workerId: 'worker-a' };
const confirmed = { ...target, confirm: true };
const secret = 'PRIVATE_SENTINEL';
const client = { 'X-Trellis-Cluster': '1' };

async function fixture(t, options = {}) {
  const calls = [];
  const worker = { workerId: 'worker-a', online: true, capabilities: ['synthetic'], load: 0, capacity: 1 };
  const task = { taskId: 'T-001', status: 'ready', workerId: null, title: '检查文档', reportId: null, evidenceIds: [] };
  const state = { workers: [worker], tasks: [task] };
  const panel = await startClusterPanel({
    snapshot: async () => state,
    assign: async value => { calls.push(value); return { token: secret }; },
    ...options
  });
  const { url } = panel;
  t.after(panel.close);
  const get = (route = '/api/v1/snapshot', headers = client) => fetch(url + route, { headers });
  const post = (route, data, headers) => fetch(url + '/api/v1/' + route, {
    method: 'POST', headers: { ...client, 'Content-Type': 'application/json', Origin: url, ...headers },
    body: typeof data === 'string' ? data : JSON.stringify(data)
  });
  async function preview(value = target) {
    const res = await post('preview', value);
    assert.equal(res.status, 200);
    const { csrfNonce, ...description } = await res.json();
    assert.deepEqual(description, { ...value, title: task.title });
    assert.match(csrfNonce, /^[0-9a-f]{64}$/);
    return csrfNonce;
  }
  const assign = (nonce, value = confirmed) => post('assign', value, { 'X-Trellis-Cluster-CSRF': nonce });
  return { url, state, worker, task, calls, get, post, preview, assign };
}

test('cluster panel serves local assets and projects only worker/task metadata', async t => {
  const { url, task, worker, state, get } = await fixture(t);
  assert.equal(new URL(url).hostname, '127.0.0.1');
  for (const [route, type] of [['/', 'text/html'], ['/panel.css', 'text/css'], ['/panel.mjs', 'text/javascript']]) {
    const res = await get(route, {});
    assert.equal(res.status, 200);
    assert.ok(res.headers.get('content-type').startsWith(type));
    assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.ok((await res.text()).length > 0);
  }
  assert.equal((await get('/panel-assets/index.html')).status, 404);
  Object.assign(task, { status: 'done', workerId: worker.workerId, reportId: 'R-01', evidenceIds: ['E-01'] });
  const expected = structuredClone(state);
  state.token = worker.token = task.token = secret;
  worker.capabilities.push({ token: secret });
  task.evidenceIds.push({ content: secret });
  assert.deepEqual(await (await get()).json(), expected);
});

test('manual and automatic allocation require separate confirmation and reveal no executor return data', async t => {
  const { calls, preview, assign } = await fixture(t);
  for (const workerId of [target.workerId, null]) {
    const value = { ...target, workerId };
    const before = calls.length;
    const nonce = await preview(value);
    assert.equal(calls.length, before);
    const response = await assign(nonce, { ...value, confirm: true });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { accepted: true });
    assert.deepEqual(calls.at(-1), value);
    assert.equal(calls.length, before + 1);
  }
});

test('foreign origins, missing headers, invalid methods and wrong authority cannot control the panel', async t => {
  const { get, url, post, calls } = await fixture(t);
  assert.equal((await get('/api/v1/snapshot', {})).status, 403);
  assert.equal((await get('/api/v1/assign')).status, 403);
  for (const headers of [{ Origin: 'null' }, { Origin: 'http://localhost' }, { 'X-Trellis-Cluster': '' }]) {
    assert.equal((await post('preview', target, headers)).status, 403);
  }
  assert.equal((await fetch(url + '/api/v1/preview', {
    method: 'POST', headers: { ...client, 'Content-Type': 'application/json' }, body: JSON.stringify(target)
  })).status, 403);
  for (const headers of [{ Host: 'example.invalid' }, { 'Sec-Fetch-Site': 'cross-site' }]) {
    const status = await new Promise((resolve, reject) => {
      request(url + '/api/v1/snapshot', { headers: { ...client, ...headers } }, res => {
        res.resume(); resolve(res.statusCode);
      }).on('error', reject).end();
    });
    assert.equal(status, 403);
  }
  assert.deepEqual(calls, []);
});

test('unrecognized fields, malformed or oversized input and invalid targets are refused', async t => {
  const { post, assign, calls, preview } = await fixture(t);
  for (const value of ['{', '{' + ' '.repeat(2100), null, { taskId: target.taskId },
    { ...target, taskId: ['T-001'] }, { ...target, workerId: '../worker' }, { ...target, command: 'ignored' }]) {
    assert.equal((await post('preview', value)).status, 400);
  }
  assert.equal((await post('preview', target, { 'Content-Type': 'text/plain' })).status, 400);
  assert.equal((await assign(await preview(), { ...confirmed, command: 'ignored' })).status, 400);
  for (const value of [{ ...target, taskId: 'missing' }, { ...target, workerId: 'missing' }]) {
    assert.equal((await post('preview', value)).status, 409);
  }
  assert.deepEqual(calls, []);
});

test('a preview is bound to one assignment and requires explicit confirmation', async t => {
  const { preview, assign, calls, post } = await fixture(t);
  assert.equal((await post('assign', confirmed)).status, 403);
  assert.equal((await assign('not-a-ticket')).status, 403);
  for (const value of [target, { ...target, confirm: 'true' }, { ...target, confirm: false },
    { ...confirmed, workerId: null }, { ...confirmed, taskId: 'T-002' }]) {
    const nonce = await preview();
    assert.equal((await assign(nonce, value)).status, 403);
    assert.equal((await assign(nonce)).status, 403);
  }
  const nonce = await preview();
  const future = Date.now() + 60_001;
  const mock = t.mock.method(Date, 'now', () => future);
  try { assert.equal((await assign(nonce)).status, 403); }
  finally { mock.mock.restore(); }
  assert.deepEqual(calls, []);
});

test('worker and task changes between preview and confirmation prevent assignment', async t => {
  const { worker, task, preview, assign, calls, post } = await fixture(t);
  for (const [obj, key, value] of [[worker, 'online', false], [worker, 'load', 1], [task, 'workerId', 'worker-a'],
    ...['done', 'running', 'frozen', 'waiting'].map(status => [task, 'status', status]), [task, 'title', '已变更']]) {
    const nonce = await preview();
    const original = obj[key];
    obj[key] = value;
    assert.equal((await assign(nonce)).status, 409);
    if (key !== 'title') assert.equal((await post('preview', { ...target, workerId: null })).status, 409);
    obj[key] = original;
    assert.equal((await assign(nonce)).status, 403);
  }
  assert.deepEqual(calls, []);
});

test('concurrent replays and other outstanding previews for the same task launch at most once', async t => {
  const { preview, assign, calls } = await fixture(t);
  const first = await preview();
  const second = await preview();
  const responses = await Promise.all([assign(first), assign(first), assign(second)]);
  assert.equal(responses.filter(res => res.ok).length, 1);
  assert.deepEqual(calls, [target]);
  assert.equal((await assign(first)).status, 403);
  assert.equal((await assign(second)).status, 403);
});

test('center refusal, invalid projections and callback exceptions fail closed without exposing internals', async t => {
  const refused = await fixture(t, { assign: () => false });
  assert.equal((await refused.assign(await refused.preview())).status, 409);
  const failure = () => { throw new Error(secret); };
  const broken = await fixture(t, { assign: failure });
  const bad = await fixture(t, { snapshot: failure });
  refused.state.workers.push(refused.worker);
  for (const res of [await broken.assign(await broken.preview()), await bad.get(), await refused.get()]) {
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { error: 'UNAVAILABLE' });
  }
});

test('a policy preview pins the resolved machine and refuses drift without falling back', async t => {
  let picked = 'local';
  const { post, assign, calls, state } = await fixture(t, { resolveTarget: () => picked });
  state.workers.push({ ...state.workers[0], workerId:'local', capacity:3 });
  const auto = { ...target, workerId:null };
  const plan = await (await post('preview', auto)).json();
  assert.equal(plan.resolvedWorkerId, 'local');
  picked = target.workerId;
  assert.equal((await assign(plan.csrfNonce,{ ...auto,confirm:true })).status,409);
  picked = 'local';
  assert.equal((await post('preview',{ ...target,workerId:'remote' })).status,409);
  const { csrfNonce } = await (await post('preview',auto)).json();
  assert.ok((await assign(csrfNonce,{ ...auto,confirm:true })).ok);
  assert.deepEqual(calls,[{ taskId:target.taskId,workerId:'local',target:'auto' }]);
});

test('project preview hides credentials and result, binds a single batch and controls the current run only', async t => {
  const actions = [];
  const runtime = { async request(action, data) {
    actions.push([action,data]);
    if (action === 'preview') return { confirmation:secret, assignments:[{ taskId:'T-001',host:'dsh',requested:'configured',version:'unknown',writeDomains:['src'],token:secret }],maxRounds:4,timeoutMs:120000 };
    return { runId:'run-1',result:secret };
  }};
  const { post, get, state } = await fixture(t,{ runtime });
  state.runtime = { phase:'idle',runId:null,result:secret };
  assert.ok(!(await (await get()).text()).includes(secret));
  assert.equal((await post('preview',target)).status,404);
  const plan = { assign:'T-001:dsh:configured' };
  for (const bad of [{ ...plan,exec:'test' },{ ...plan,maxRounds:0 },{ assign:['a'] },{ assign:'T-001:dsh:other' }]) {
    assert.equal((await post('runtime/preview',bad)).status,400);
  }
  assert.equal(actions.length,0);
  const preview = async () => {
    const res = await post('runtime/preview',plan);
    assert.equal(res.status,200);
    const view = await res.json();
    assert.ok(!JSON.stringify(view).includes(secret));
    assert.equal(view.assignments[0].host,'dsh');
    return view.csrfNonce;
  };
  const start = nonce => post('runtime/start',{ confirm:true },{ 'X-Trellis-Cluster-CSRF':nonce });
  const stale = await preview(), nonce = await preview();
  assert.equal((await start(stale)).status,403);
  assert.deepEqual(await (await start(nonce)).json(),{ accepted:true });
  assert.equal((await start(nonce)).status,403);
  assert.deepEqual(actions.at(-1),['start',{ confirmation:secret }]);
  state.runtime = { phase:'running',runId:'run-1' };
  assert.equal((await post('runtime/cancel',{ runId:'run-2' })).status,409);
  for (const action of ['pause','cancel']) {
    assert.deepEqual(await (await post('runtime/'+action,{ runId:'run-1' })).json(),{ accepted:true });
  }
  assert.equal(actions.length,5);
  const expired = await preview();
  const future = Date.now()+61000;
  t.mock.method(Date,'now',()=>future);
  assert.equal((await start(expired)).status,403);
});
