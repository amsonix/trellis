import { acceptanceRows, inboxRows, runtimeRows, taskView } from './view.mjs';

const $ = id => document.getElementById(id);
const state = { selected: null, ids: new Set(), control: { nonce:null, confirmation:null, runId:null, phase:'loading' } };
function el(tag, cls, ...children) {
  const node = document.createElement(tag);
  node.className = cls;
  node.append(...children);
  return node;
}
function jump(id) {
  if (!state.ids.has(id)) return el('code', '', id);
  const button = el('button', 'jump', id);
  button.dataset.task = id;
  return button;
}
function links(ids) { return ids.length ? ids.map(jump) : ['None']; }
function badge(status) { return el('span', 'badge ' + status, status.replaceAll('_', ' ')); }
function section(title, ...children) { return el('section', 'group', el('h3', '', title), ...children); }
function field(label, ...values) {
  return el('div', 'field', el('span', '', label), el('div', 'values', ...values));
}
function renderRuntime() {
  clearTimeout(state.observationTimer);
  const panel = state.runtime;
  if (!panel?.isConnected) return;
  const rows = runtimeRows(state.data.attempts, state.selected);
  panel.replaceChildren(...rows.map(row => el('div', 'attempt',
    field('Host', row.host), field('Process', row.phase, row.code ?? ''),
    field('Model', row.modelStatus + ' · Unverified'),
    field('Observed', new Date(row.observedAt).toLocaleTimeString()),
    el('code', '', row.runId + ' · ' + row.attemptId)
  )));
  if (rows.length) {
    const expires = Math.min(...rows.map(row => row.expiresAt));
    state.observationTimer = setTimeout(renderRuntime, Math.max(0, expires - Date.now()));
  } else panel.append(field('Process', 'Unknown'), field('Model', 'Unverified'));
}
function renderDetail(task, downstream) {
  if (!task) return $('detail').replaceChildren('No task selected');
  const criteria = acceptanceRows(task).map(row => {
    const heading = row.id ? el('b', row.covered ? 'pass' : 'warn', row.id + (row.covered ? ' · Covered' : ' · Uncovered')) : '';
    const proofs = row.proofs.map(e => el('div', 'proof', badge(e.verdict), el('code', '', e.id), e.stale ? 'Stale' : ''));
    return el('div', 'criterion', heading, el('p', '', row.text), ...(proofs.length ? proofs : [el('span', 'muted', 'Missing evidence')]));
  });
  const scope = task.scope.map(path => el('code', 'path', path));
  state.runtime = el('div', 'runtime');
  $('detail').replaceChildren(
    el('div', 'detail-head', el('code', '', task.id), badge(task.status)), el('h2', '', task.title),
    el('p', 'muted', [task.milestone, task.role, task.priority + ' priority'].filter(Boolean).join(' · ')),
    section('Runtime', state.runtime),
    section('Acceptance & evidence', ...criteria),
    section('Relations', field('Depends on', ...links(task.dependsOn)), field('Downstream', ...links(downstream)),
      field('Parent', task.parent ? jump(task.parent) : 'None'), field('Children', ...links(task.children))),
    section('Lease', field('Holder', task.lease?.actor ?? 'Unassigned'),
      field('Leased paths', el('code', '', task.lease?.domains.join(', ') || 'None'))),
    section('Write scope', ...(scope.length ? scope : ['None'])),
    section('Reports', el('code', '', task.reports.join(', ') || 'None'))
  );
  renderRuntime();
}
function renderTasks() {
  if (!state.data) return;
  const { rows, selected, downstream } = taskView(state.data.tasks, {
    status: $('filter').value, query: $('search').value, selected: state.selected
  });
  state.selected = selected?.id;
  $('count').textContent = rows.length;
  const buttons = rows.map(t => {
    const meta = [t.milestone, t.role, t.priority, t.dependsOn.length && 'Needs ' + t.dependsOn.join(', ')].filter(Boolean);
    const button = el('button', 'row', el('code', '', t.id),
      el('span', 'title', t.title, el('span', 'meta', meta.join('  ·  '))), badge(t.status));
    button.dataset.task = t.id;
    button.setAttribute('aria-pressed', String(t === selected));
    return button;
  });
  const empty = state.ids.size ? 'No matching tasks' : 'No tasks on this board';
  $('list').replaceChildren(...(buttons.length ? buttons : [el('p', 'empty', empty)]));
  renderDetail(selected, downstream);
}
function render(data) {
  $('connection').className = 'status online';
  $('connection').textContent = 'Online · ' + new Date(data.sampledAt).toLocaleTimeString();
  const { sampledAt, ...board } = data;
  const digest = JSON.stringify(board);
  if (digest === state.digest) return;
  const focused = document.activeElement;
  state.ids = new Set(data.tasks.map(t => t.id));
  state.data = data;
  $('project').textContent = data.project.name;
  const { next, gate, counts } = data;
  const action = next.kind === 'gate' ? [gate?.id, gate?.blocked ? 'blocked' : 'approval'].join(' ')
    : next.tasks.length ? (next.source === 'ready' ? 'Ready' : 'In progress') : next.kind;
  $('stage').replaceChildren(el('b', '', data.stage), ' / Next · ' + action, ...next.tasks.map(jump),
    next.truncated ? 'of ' + next.tasksTotal : '', next.reason ?? '');
  $('tasks').textContent = counts.done + ' / ' + counts.total + ' tasks done';
  $('progress').max = counts.total || 1;
  $('progress').value = counts.done;
  $('gates').replaceChildren(...data.gates.map(g => {
    const status = g.stale ? 'stale' : g.status;
    const item = el('span', 'gate ' + status, el('b', '', g.id), status);
    item.title = g.title;
    return item;
  }));
  const items = inboxRows(data).map(({label, ids, conflict}) => el('div', 'entry',
    el('span', '', label), ...ids.flatMap((id,i) => conflict && i === 1 ? ['held by', jump(id)] : [jump(id)])));
  $('inbox').replaceChildren(...(items.length ? items : ['No open items']));
  renderTasks();
  state.digest = digest;
  if (focused.dataset.task) {
    const target = [...document.querySelectorAll('[data-task]')].find(n =>
      n.className === focused.className && n.dataset.task === focused.dataset.task);
    target?.focus({ preventScroll: true });
  }
}
function navigate(event) {
  const button = event.target.closest('button[data-task]');
  if (!button) return;
  state.selected = button.dataset.task;
  if (button.classList.contains('jump')) {
    $('filter').value = '';
    $('search').value = '';
  }
  renderTasks();
  const row = document.querySelector('[aria-pressed="true"]');
  const target = matchMedia('(max-width: 820px)').matches ? $('detail') : row;
  target?.focus({preventScroll:true});
  target?.scrollIntoView({block:'nearest'});
}

export function pollConsole(renderSample, disconnect, runtime = {
  now: Date.now,
  interval: setInterval.bind(globalThis), timeout: setTimeout.bind(globalThis),
  clear: clearTimeout.bind(globalThis), fetch: fetch.bind(globalThis)
}) {
  let refreshing = false, last = null, expiry;
  async function refresh() {
    if (refreshing) return;
    refreshing = true;
    const controller = new AbortController();
    const timeout = runtime.timeout(() => controller.abort(), 2000);
    let reason = 'Disconnected';
    try {
      const response = await runtime.fetch('/api/v1/snapshot', {
        cache: 'no-store', signal: controller.signal, headers: { 'x-trellis-console': '1' }
      });
      reason = response.status === 503 ? 'Snapshot busy' : 'Snapshot unavailable';
      if (!response.ok) throw Error();
      const data = await response.json();
      const at = Date.parse(data.sampledAt);
      const now = runtime.now();
      if (controller.signal.aborted || data.version !== 1 || !Array.isArray(data.tasks) || !Number.isFinite(at) ||
          at > now || now - at >= 8000 || at <= last) throw Error();
      renderSample(data);
      last = at;
      runtime.clear(expiry);
      expiry = runtime.timeout(() => disconnect(true, 'No fresh sample', last), 8000 - (now - at));
    } catch {
      disconnect(last === null || runtime.now() - last >= 8000, reason, last);
    } finally {
      runtime.clear(timeout);
      refreshing = false;
    }
  }
  const first = refresh();
  runtime.interval(refresh, 2000);
  return { refresh, first };
}

function clearPlan() {
  state.control.confirmation = null;
  $('control-plan').replaceChildren();
}
function showPlan(plan) {
  $('control-plan').replaceChildren(
    ...plan.assignments.map(item => field(item.taskId, item.host + ' / ' + item.requested,
      'Write scope · ' + item.writeDomains.join(', '))),
    field('Limits', plan.maxRounds + ' rounds', plan.timeoutMs + ' ms per attempt'),
    el('p','muted',plan.notice)
  );
}
function renderControl() {
  const c = state.control;
  $('control-status').textContent = c.message ?? ('Runtime · ' + c.phase + (c.runId ? ' · ' + c.runId : '') +
    (c.tasks?.length ? ' · ' + c.tasks.join(', ') : ''));
  $('preview-run').disabled = c.busy || ['starting','running','pausing','canceling','unknown'].includes(c.phase) || !c.nonce;
  $('assignments').disabled = Boolean(c.busy);
  $('start-run').disabled = c.busy || !c.confirmation || c.phase !== 'preview';
  $('pause-run').disabled = c.busy || c.phase !== 'running';
  $('cancel-run').disabled = c.busy || !['running','pausing'].includes(c.phase);
}
async function setupControl() {
  try {
    const response = await fetch('/api/v1/control/session', { cache:'no-store', headers:{'x-trellis-console':'1'} });
    if (!response.ok) throw Error('Control session refused');
    const session = await response.json();
    if (session.version !== 1 || typeof session.csrfNonce !== 'string' || session.csrfNonce.length < 32) throw Error('Invalid control session');
    state.control.nonce = session.csrfNonce;
    state.control.phase = 'idle';
    renderControl();
    await syncControl();
    setInterval(syncControl,2000);
  } catch {
    state.control.phase = 'unavailable';
    state.control.message = 'Local runtime control unavailable';
    renderControl();
  }
}
async function syncControl() {
  const c = state.control;
  if (c.busy) return;
  const revision = c.revision;
  try {
    const response = await fetch('/api/v1/control/status',{cache:'no-store',headers:{'x-trellis-console':'1'}});
    if (!response.ok) throw Error();
    const data = await response.json();
    if (c.busy || revision !== c.revision) return;
    if (data.phase !== 'preview') clearPlan();
    state.control.phase = data.phase;
    state.control.runId = data.runId;
    state.control.tasks = data.tasks ?? [];
    if (data.phase === 'unknown') c.message = 'Stop unconfirmed · Check processes and leases before retrying.';
    else if (data.result?.error) state.control.message = 'Runtime · ' + data.phase + ' · ' + data.result.error;
    else if (!c.confirmation && !c.refused) c.message = null;
  } catch { state.control.message = 'Control status unavailable'; }
  renderControl();
}
async function controlRequest(action,payload = {}) {
  const c = state.control;
  if (c.busy) return;
  c.busy = true;
  c.revision = (c.revision ?? 0) + 1;
  c.refused = false;
  clearPlan();
  renderControl();
  try {
    const response = await fetch('/api/v1/control/' + action,{
      method:'POST',cache:'no-store',headers:{'content-type':'application/json','x-trellis-console':'1','x-trellis-console-csrf':c.nonce},
      body:JSON.stringify(payload)
    });
    c.nonce = response.headers.get('x-trellis-console-csrf') || c.nonce;
    const data = await response.json();
    if (!response.ok) throw Error(data.error ?? 'Control request refused');
    c.phase = data.phase ?? action;
    c.runId = data.runId ?? c.runId;
    c.tasks = data.tasks ?? c.tasks;
    c.message = action === 'preview' ? 'Preview ready · ' + (data.assignments ?? []).map(item => item.taskId).join(', ') : null;
    if (action === 'preview') {
      showPlan(data);
      c.confirmation = data.confirmation;
    }
  } catch (error) { c.refused = true; c.message = error.message; }
  finally { c.busy = false; }
  renderControl();
}
function bindControl() {
  $('assignments').addEventListener('input',() => {
    clearPlan();
    state.control.message = 'Preview the edited assignments before starting.';
    renderControl();
  });
  $('preview-run').addEventListener('click',() => controlRequest('preview',{assign:$('assignments').value}));
  $('start-run').addEventListener('click',() => controlRequest('start',{confirmation:state.control.confirmation}));
  $('pause-run').addEventListener('click',() => controlRequest('pause',{runId:state.control.runId}));
  $('cancel-run').addEventListener('click',() => controlRequest('cancel',{runId:state.control.runId}));
  renderControl();
  void setupControl();
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', navigate);
  bindControl();
  $('filter').addEventListener('change', renderTasks);
  $('search').addEventListener('input', renderTasks);
  const { refresh } = pollConsole(render, (expired, reason, last) => {
    $('connection').className = 'status offline';
    $('connection').textContent = [reason, expired ? 'Data expired' : 'Retrying',
      last && 'Last sync ' + new Date(last).toLocaleTimeString()].filter(Boolean).join(' · ');
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { renderRuntime(); refresh(); } });
}
