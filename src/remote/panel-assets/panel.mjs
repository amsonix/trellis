const byId = id => document.getElementById(id);
const dialog = document.querySelector('dialog');
const labels = { ready: '待分配', running: '执行中', done: '已完成', waiting: '等待中', frozen: '已冻结',
  offered:'待领取', staged:'待核实', failed:'需检查', idle:'空闲', preview:'待授权', starting:'启动中',
  pausing:'暂停派发中', canceling:'取消中', completed:'运行结束', stopped:'已停止', unknown:'退出未确认' };
const modes = { local:'单机', hybrid:'混合调度', remote:'仅管理远程', disabled:'已停用', project:'本机 · 离线' };
let currentMode, activeRun;
const plans = new Map();
const selections = new Map();
let previous, preview, refreshing, sending = false;
let agentNonce = null;
let agentRunId = null;
let agentPlanExpiresAt = null;
let activeWorkspaceView = 'chat';
let selectedReview = null;
let agentSending = false;
let agentPolling = null;
let agentPollCount = 0;
let agentPollTimer = null;
const agentPollLimit = 24;
const agentPollDelay = 2500;
const agentTerminalPhases = new Set(['completed','stopped','failed','frozen','unknown']);
const agentMessageStore = 'trellis.agent.messages';
const sessionStore = 'trellis.agent.sessions';
const activeSessionStore = 'trellis.agent.active';
let sessions = [];
let activeSessionId = null;
let sessionSaveQueue = Promise.resolve();

function makeSession(title = '新会话') {
  return { id: 's-' + Math.random().toString(36).slice(2, 10), title, updatedAt: Date.now(), messages: [] };
}
function saveSessions() {
  const snapshot = { sessions:sessions.slice(0,20), activeSessionId:activeSessionId || null };
  if (window.trellisDesktop?.saveSessions) {
    sessionSaveQueue = sessionSaveQueue.catch(() => {}).then(() => window.trellisDesktop.saveSessions(snapshot))
      .catch(() => setAgentStatus('本机会话保存失败，请检查本机存储空间','error'));
    return sessionSaveQueue;
  }
  try { sessionStorage.setItem(sessionStore, JSON.stringify(snapshot.sessions)); sessionStorage.setItem(activeSessionStore, activeSessionId || ''); } catch {}
  return Promise.resolve();
}
function currentSession() { return sessions.find(item => item.id === activeSessionId) || null; }
function renderSessionList() {
  const list = byId('session-list');
  if (!list) return;
  list.replaceChildren(...sessions.map(session => {
    const button = node('button', '', 'session-item' + (session.id === activeSessionId ? ' active' : ''));
    button.type = 'button';
    button.dataset.sessionId = session.id;
    button.disabled = byId('new-session').disabled;
    button.append(node('strong', session.title || '新会话'), node('small', session.messages?.length ? `${session.messages.length} 条消息` : '暂无消息'));
    button.onclick = () => selectSession(session.id);
    return button;
  }));
}
const drawerQuery = matchMedia('(max-width: 1100px)');
const rails = [
  { panel:byId('session-sidebar'), toggle:byId('toggle-sessions'), close:byId('close-sessions') },
  { panel:byId('inspector'), toggle:byId('toggle-inspector'), close:byId('close-inspector') }
];
function showRail(rail, visible) {
  rail.panel.hidden = !visible;
  rail.toggle.setAttribute('aria-expanded', String(visible));
  if (!drawerQuery.matches) return;
  byId('drawer-backdrop').hidden = !visible;
  document.querySelector('.session-main').inert = visible;
  if (visible) rail.close.focus();
  else rail.toggle.focus();
}
function closeDrawer() {
  const active = rails.find(rail => !rail.panel.hidden);
  if (drawerQuery.matches && active) showRail(active, false);
}
function resetRails() {
  byId('drawer-backdrop').hidden = true;
  document.querySelector('.session-main').inert = false;
  for (const rail of rails) {
    rail.panel.hidden = drawerQuery.matches;
    rail.toggle.setAttribute('aria-expanded', String(!rail.panel.hidden));
  }
}
for (const rail of rails) {
  rail.toggle.onclick = () => showRail(rail, rail.panel.hidden);
  rail.close.onclick = closeDrawer;
}
byId('drawer-backdrop').onclick = closeDrawer;
document.addEventListener('keydown', event => { if (event.key === 'Escape') closeDrawer(); });
drawerQuery.addEventListener('change', resetRails);
resetRails();

function resetSessionInspector() {
  agentNonce = null;
  agentPlanExpiresAt = null;
  agentRunId = currentSession()?.runId || null;
  agentPollCount = 0;
  agentPolling = null;
  clearTimeout(agentPollTimer);
  byId('agent-confirm').disabled = true;
  setAgentPlanState('未生成');
  byId('agent-plan-card').replaceChildren(node('p', '计划仅在当前对话生成。旧计划可以回看，不能从历史会话授权。', 'empty'));
  byId('agent-refresh').disabled = !agentRunId;
  byId('agent-timeline').querySelector('.timeline-body').replaceChildren(node('p', agentRunId ? '点击刷新回查此会话运行。' : '此会话尚未启动运行。', 'empty'));
  setAgentStatus('就绪');
}
function selectSession(id) {
  if (!sessions.some(item => item.id === id)) return;
  activeSessionId = id;
  const session = currentSession();
  resetSessionInspector();
  byId('workspace-title').textContent = session.title || '新会话';
  byId('agent-messages').replaceChildren();
  if (!session.messages.length) byId('agent-messages').append(welcome());
  else for (const message of session.messages) {
    appendAgentMessage(message.role, message.text, false);
    if (message.plan) appendInlinePlan(message.plan, false);
  }
  renderSessionList();
  saveSessions();
  closeDrawer();
}
function welcome() {
  const box = byId('welcome').content.firstElementChild.cloneNode(true);
  for (const button of box.querySelectorAll('button')) button.onclick = () => void sendAgentMessage(button.textContent);
  return box;
}
function appendAgentMessage(role, text, persist = true) {
  byId('agent-messages').querySelector('.empty,.welcome')?.remove();
  const box = node('div', '', 'agent-message ' + role);
  box.append(node('span', role === 'user' ? '你' : 'Agent', 'agent-role'), node('p', text));
  byId('agent-messages').append(box);
  box.scrollIntoView({ block:'nearest' });
  if (persist) {
    const session = currentSession();
    if (session) { session.messages.push({ role, text }); session.updatedAt = Date.now(); if (role === 'user' && session.title === '新会话') { session.title = text.slice(0, 32); byId('workspace-title').textContent = session.title; } saveSessions(); renderSessionList(); }
  }
  return box;
}

function node(tag, text, className = '') {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

function agentMessage(role, text) {
  appendAgentMessage(role, text);
  try {
    const messages = [...byId('agent-messages').querySelectorAll('.agent-message')].map(row => ({
      role: row.classList.contains('user') ? 'user' : 'assistant',
      text: row.querySelector('p')?.textContent || ''
    }));
    sessionStorage.setItem(agentMessageStore, JSON.stringify(messages.slice(-80)));
  } catch {}
}

async function restoreAgentMessages() {
  try {
    const saved = window.trellisDesktop?.loadSessions
      ? await window.trellisDesktop.loadSessions()
      : { sessions:JSON.parse(sessionStorage.getItem(sessionStore) || '[]'), activeSessionId:sessionStorage.getItem(activeSessionStore) || null };
    const stored = saved?.sessions;
    sessions = Array.isArray(stored) ? stored.filter(item => item && typeof item.id === 'string' && Array.isArray(item.messages)) : [];
    activeSessionId = typeof saved?.activeSessionId === 'string' ? saved.activeSessionId : null;
  } catch {}
  if (!sessions.length) { sessions = [makeSession()]; activeSessionId = sessions[0].id; }
  if (!sessions.some(item => item.id === activeSessionId)) activeSessionId = sessions[0].id;
  selectSession(activeSessionId);
}

function setAgentStatus(text, kind = '') {
  const status = byId('agent-status');
  status.textContent = text;
  status.className = 'agent-status' + (kind ? ' ' + kind : '');
}

function setAgentPlanState(text, kind = '') {
  const state = byId('agent-plan-state');
  state.textContent = text;
  state.className = 'state' + (kind ? ' ' + kind : '');
}

function updateAgentPlanExpiry() {
  if (!agentNonce || !agentPlanExpiresAt) return;
  if (Date.now() >= agentPlanExpiresAt) {
    agentNonce = null;
    byId('agent-confirm').disabled = true;
    setAgentPlanState('已过期', 'expired');
    setAgentStatus('计划已过期，请重新生成', 'error');
  }
}

function renderAgentPlan(reply) {
  const card = byId('agent-plan-card');
  if (reply?.kind === 'result') {
    agentNonce = null;
    agentPlanExpiresAt = null;
    byId('agent-confirm').disabled = true;
    setAgentPlanState('已消费', 'consumed');
    return;
  }
  card.replaceChildren();
  if (reply.kind !== 'plan') {
    card.append(node('p', explainReason(reply.reason), 'agent-reason'));
    byId('agent-confirm').disabled = true;
    agentNonce = null;
    agentPlanExpiresAt = null;
    setAgentPlanState(reply.kind === 'blocked' ? '受阻' : '待处理', reply.kind === 'blocked' ? 'failed' : 'waiting');
    return;
  }
  agentPlanExpiresAt = Number.isFinite(Number(reply.expiresAt)) ? Number(reply.expiresAt) : null;
  const expired = agentPlanExpiresAt !== null && agentPlanExpiresAt <= Date.now();
  setAgentPlanState(expired ? '已过期' : '待审阅', expired ? 'expired' : 'preview');
  card.append(node('p', reply.reason || '请审阅以下计划。', 'agent-reason'));
  for (const item of reply.assignments || []) {
    const row = node('article', '', 'plan-item');
    row.append(node('strong', item.taskId + ' · ' + (item.host || 'unknown')),
      node('small', [item.provider, item.model || item.requested, item.effort].filter(Boolean).join(' · ')),
      node('small', '写入范围　' + (item.writeDomains || []).join('、')));
    card.append(row);
  }
  card.append(node('small', '最多 ' + reply.maxRounds + ' 轮 · 每项 ' + reply.timeoutMs + ' ms · 计划摘要 ' + reply.previewDigest));
  if (reply.notice) card.append(node('p', reply.notice, 'muted'));
  agentNonce = expired ? null : reply.nonce;
  byId('agent-confirm').disabled = !agentNonce;
}
const reasonLabels = {
  NEEDS_USER:'看板当前需要人工处理。完成待办后再试，普通消息不会启动任务。',
  NO_CANDIDATES:'当前没有可执行候选任务。',
  INVALID_LIMITS:'运行限制无效，请重新生成计划。',
  BOARD_UNAVAILABLE:'项目看板暂时不可用。',
  CONFIRMATION_REQUIRED:'本次计划缺少有效的一次性授权。',
  STOP_UNCONFIRMED:'运行退出状态尚未确认。',
  INVALID_RUN:'没有可回查的运行编号。'
};
function explainReason(reason) {
  if (typeof reason !== 'string' || !reason) return 'Agent 没有返回原因。';
  return reasonLabels[reason] || reason;
}
function appendInlinePlan(reply, persist = true) {
  if (!reply || (reply.kind !== 'plan' && (persist || !Array.isArray(reply.assignments)))) return;
  const plan = {
    kind:'plan', assignments:(reply.assignments || []).map(item => ({ taskId:String(item.taskId || ''), host:String(item.host || ''),
      provider:String(item.provider || ''), model:String(item.model || item.requested || ''), effort:String(item.effort || ''),
      writeDomains:Array.isArray(item.writeDomains) ? item.writeDomains.map(String) : [] })),
    maxRounds:reply.maxRounds, timeoutMs:reply.timeoutMs, previewDigest:String(reply.previewDigest || '')
  };
  const card = node('details', '', 'inline-plan');
  const summary = node('summary', '查看本次计划');
  const text = node('p', `${(reply.assignments || []).length} 项任务 · ${reply.maxRounds || '?'} 轮 · ${reply.timeoutMs ? Math.round(reply.timeoutMs / 1000) + ' 秒/项' : '时限待定'}`);
  card.append(summary, text);
  for (const item of plan.assignments) {
    const row = node('article', '', 'inline-plan-item');
    row.append(node('strong', `${item.taskId} · ${item.host || '宿主待定'}`),
      node('small', [item.provider,item.model,item.effort].filter(Boolean).join(' · ') || '模型配置待定'),
      node('small', '写入范围　' + (item.writeDomains.join('、') || '未声明')));
    card.append(row);
  }
  if (plan.previewDigest) card.append(node('code', '计划摘要 ' + plan.previewDigest, 'inline-digest'));
  byId('agent-messages').append(card);
  card.scrollIntoView({ block:'nearest' });
  if (persist) {
    const session = currentSession();
    if (session) { session.messages.push({ role:'assistant',text:'已生成任务计划，请审阅检查器中的授权状态。',plan }); session.updatedAt = Date.now(); saveSessions(); renderSessionList(); }
  }
}

async function agentRequest(route, data) {
  const result = await fetch('/api/v1/agent/' + route, { method:'POST', headers:{ 'X-Trellis-Cluster':'1', 'Content-Type':'application/json' }, body:JSON.stringify(data), signal:AbortSignal.timeout(8000) });
  if (!result.ok) throw Error('Agent request refused');
  return result.json();
}

function renderAgentResult(reply) {
  const target = byId('agent-timeline');
  target.querySelector('.timeline-body')?.remove();
  const body = node('div', '', 'timeline-body');
  if (!reply || reply.kind !== 'result') {
    body.append(node('p', reply?.reason || '等待运行结果。', 'empty'));
    target.append(body);
    return;
  }
  const head = node('div', '', 'line timeline-head');
  head.append(node('strong', (reply.phase || 'unknown') + (reply.runId ? ' · ' + reply.runId : '')));
  body.append(head);
  for (const task of reply.tasks || []) {
    const row = node('article', '', 'timeline-item');
    const handoff = task.handoff === 'complete' ? '交接完成' : (task.handoff === 'incomplete' ? '交接未完成' : '等待交接');
    row.append(node('strong', task.taskId + ' · ' + (task.phase || 'unknown')),
      node('small', handoff + ' · 回执 ' + (task.receiptStatus || 'missing') + (task.verified ? ' · 已核实' : ' · 未核实')),
      node('small', '报告 ' + (task.reportId || '缺少') + ' · 证据 ' + ((task.evidenceIds || []).join('、') || '缺少')),
      task.reason ? node('small', '原因　' + explainReason(task.reason), 'error') : '');
    body.append(row);
  }
  target.append(body);
  const activity = byId('activity-list');
  if (activity) {
    activity.replaceChildren(...(reply.tasks || []).map(task => {
      const card = node('article','','activity-card');
      card.append(node('strong',task.taskId + ' · ' + (task.phase || 'unknown')),
        node('small',(task.handoff === 'complete' ? '交接完成' : task.handoff === 'incomplete' ? '交接未完成' : '等待交接') +
          ' · 回执 ' + (task.receiptStatus || 'missing') + (task.verified ? ' · 独立核实' : ' · 未核实')),
        node('small','报告 ' + (task.reportId || '缺少') + ' · 证据 ' + ((task.evidenceIds || []).join('、') || '缺少')));
      const open = node('button','查看任务审阅','review-open');
      open.type = 'button';
      open.onclick = () => { selectedReview = { runId:reply.runId,taskId:task.taskId }; showWorkspaceView('review'); void loadReview(); };
      card.append(open);
      return card;
    }));
    if (!reply.tasks?.length) activity.append(node('p','此运行没有可显示的任务。','empty'));
  }
}

function showWorkspaceView(view) {
  activeWorkspaceView = view;
  byId('agent-messages').hidden = view !== 'chat';
  byId('agent-form').hidden = view !== 'chat';
  byId('activity-view').hidden = view !== 'activity';
  byId('review-view').hidden = view !== 'review';
  for (const button of document.querySelectorAll('.view-tabs [data-view]')) {
    if (button.dataset.view === view) button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  }
}

async function loadReview() {
  if (!selectedReview) return;
  const { runId,taskId } = selectedReview;
  byId('review-baseline').textContent = '正在读取 ' + taskId + ' · ' + runId + ' 的只读审阅信息…';
  try {
    const review = await agentRequest('review',{ runId,taskId });
    byId('review-baseline').textContent = review.baseline + ' · ' + (review.verified ? '存在独立通过证据' : '尚无独立通过核实') + ' · 跨机验收未核实';
    byId('review-diff').textContent = review.diff || '当前任务作用域相对 HEAD 没有可显示的工作树差异。';
    if (review.diffTruncated) byId('review-diff').textContent += '\n…差异已截断';
    byId('review-evidence').replaceChildren(...(review.evidence || []).map(item => {
      const row = node('article','','review-evidence');
      row.append(node('strong',item.id + ' · ' + (item.verdict || 'unknown')),
        node('small',(item.verificationLevel || '未声明') + (Number.isInteger(item.exitCode) ? ' · 退出码 ' + item.exitCode : '') +
          (item.proves?.length ? ' · 覆盖 ' + item.proves.join('、') : '')));
      return row;
    }));
    if (!review.evidence?.length) byId('review-evidence').append(node('p','没有可回查的验收证据。','empty'));
    byId('feedback-status').textContent = review.notice || '';
  } catch {
    byId('review-baseline').textContent = '审阅信息暂不可用，请刷新运行状态后重试。';
  }
}

for (const button of document.querySelectorAll('.view-tabs [data-view]')) {
  button.onclick = () => {
    showWorkspaceView(button.dataset.view);
    if (button.dataset.view === 'activity' && agentRunId) void pollAgentResult();
    if (button.dataset.view === 'review') void loadReview();
  };
}

byId('review-feedback').onsubmit = async event => {
  event.preventDefault();
  if (!selectedReview) { byId('feedback-status').textContent = '请先从活动中选择任务。'; return; }
  agentNonce = null;
  agentPlanExpiresAt = null;
  byId('agent-confirm').disabled = true;
  setAgentPlanState('已撤销 · 重新规划');
  const line = byId('feedback-line').value ? Number(byId('feedback-line').value) : undefined;
  const data = { ...selectedReview, comment:byId('feedback-comment').value.trim(),
    ...(byId('feedback-path').value.trim() ? { path:byId('feedback-path').value.trim() } : {}), ...(line ? { line } : {}) };
  byId('feedback-status').textContent = '正在撤销旧授权并重新规划…';
  appendAgentMessage('user','针对 ' + selectedReview.taskId + (data.path ? ' · ' + data.path + (line ? ':' + line : '') : '') + ' 的审阅反馈：' + data.comment);
  try {
    const reply = await agentRequest('feedback',data);
    appendAgentMessage('assistant',reply.reason || (reply.kind === 'plan' ? '反馈已纳入新计划，请重新审阅。' : '反馈已提交到规划流程。'));
    renderAgentPlan(reply);
    appendInlinePlan(reply);
    showWorkspaceView('chat');
  } catch {
    byId('feedback-status').textContent = '反馈请求失败，旧授权已撤销，请稍后重新提交。';
  }
};

async function pollAgentResult() {
  if (!agentRunId || agentPolling) return;
  const requestedRunId = agentRunId;
  const requestId = Symbol();
  agentPolling = requestId;
  clearTimeout(agentPollTimer);
  agentPollCount += 1;
  byId('agent-refresh').disabled = true;
  try {
    const reply = await agentRequest('result',{ runId:requestedRunId });
    if (agentPolling !== requestId) return;
    renderAgentResult(reply);
    const phase = reply?.phase || '';
    if (reply?.kind === 'result' && !agentTerminalPhases.has(phase) && agentPollCount < agentPollLimit) {
      clearTimeout(agentPollTimer);
      agentPollTimer = setTimeout(() => void pollAgentResult(), agentPollDelay);
      setAgentStatus('运行中 · 自动回查', 'online');
    } else if (reply?.kind === 'result' && agentPollCount >= agentPollLimit && !agentTerminalPhases.has(phase)) {
      setAgentStatus('已达到自动回查上限，请手动刷新', 'warning');
    } else {
      setAgentStatus(agentTerminalPhases.has(phase) ? '运行已结束' : '结果已更新', 'online');
    }
  } catch {
    if (agentPolling !== requestId) return;
    renderAgentResult({ kind:'blocked',reason:'结果暂时不可用' });
    setAgentStatus('结果暂时不可用，请重试', 'error');
  } finally {
    if (agentPolling === requestId) {
      agentPolling = null;
      byId('agent-refresh').disabled = !agentRunId;
    }
  }
}

async function sendAgentMessage(text) {
  if (agentSending) return;
  agentSending = true;
  byId('agent-send').disabled = true;
  byId('new-session').disabled = true;
  byId('agent-clear').disabled = true;
  agentNonce = null;
  byId('agent-confirm').disabled = true;
  renderSessionList();
  setAgentStatus('正在规划…', 'working');
  agentMessage('user', text);
  try {
    const reply = await agentRequest('message', { message:text });
    if (reply.kind === 'answer' && reply.candidates?.length) {
      agentMessage('assistant', explainReason(reply.reason) + ' ' + reply.candidates.map(row => row.taskId + ' ' + row.title).join('、'));
    } else {
      agentMessage('assistant', reply.kind === 'blocked' ? explainReason(reply.reason) : (reply.reason || (reply.kind === 'plan' ? '计划已生成，请审阅。' : 'Agent 没有返回可执行建议。')));
    }
    renderAgentPlan(reply);
    appendInlinePlan(reply);
    setAgentStatus(reply.kind === 'plan' ? '计划待审阅' : '已更新', reply.kind === 'blocked' ? 'error' : 'online');
  } catch {
    agentMessage('assistant', 'Agent 请求失败，请检查本机中心连接。');
    const retry = node('button', '重试', 'agent-retry');
    retry.type = 'button';
    retry.onclick = () => { retry.remove(); void sendAgentMessage(text); };
    byId('agent-messages').append(retry);
    setAgentStatus('请求失败，可重试', 'error');
  } finally {
    agentSending = false;
    byId('agent-send').disabled = false;
    byId('new-session').disabled = false;
    byId('agent-clear').disabled = false;
    renderSessionList();
  }
}

async function request(route, data, nonce) {
  const headers = { 'X-Trellis-Cluster': '1' };
  if (data) headers['Content-Type'] = 'application/json';
  if (nonce) headers['X-Trellis-Cluster-CSRF'] = nonce;
  const result = await fetch('/api/v1/' + route, {
    method: data ? 'POST' : 'GET', headers, body: JSON.stringify(data), signal: AbortSignal.timeout(8000)
  });
  if (!result.ok) throw new Error('Request failed');
  return result.json();
}

function machine({ workerId, online, capabilities, load, capacity }) {
  const box = node('article', '');
  const top = node('div', '', 'line');
  const name = workerId === 'local' ? '本机 · local' : workerId;
  top.append(node('strong', name), node('span', online ? '在线' : '离线', online ? 'push state online' : 'push state'));
  const meter = node('progress', '');
  meter.setAttribute('aria-label', workerId + ' 负载');
  meter.max = capacity || 1;
  meter.value = load;
  box.append(top, node('small', '能力　' + (capabilities.join(' · ') || '未声明')),
    node('small', '负载　' + load + ' / ' + capacity, 'load'), meter);
  return box;
}

function controls(taskId, targets) {
  const actions = node('div', '', 'line');
  const select = node('select', '');
  select.setAttribute('aria-label', taskId + ' 执行机器');
  select.append(new Option('自动分配', ''));
  const policy = currentMode && targets.some(id => id !== 'local');
  if (policy) select.append(new Option('仅远程','remote'));
  for (const id of targets) select.append(new Option(id === 'local' ? '仅本机' : id, id));
  const chosen = selections.get(taskId) || '';
  const staleChoice = chosen && !targets.includes(chosen) && !(policy && chosen === 'remote');
  if (staleChoice) {
    const stale = new Option(chosen + '（不可用）', chosen);
    stale.disabled = true;
    select.append(stale);
  }
  select.value = chosen;
  const button = node('button', targets.length ? '预览' : '暂无空闲机器', 'primary');
  button.disabled = !targets.length || !!staleChoice;
  select.disabled = !targets.length;
  select.onchange = () => {
    selections.set(taskId, select.value);
    button.disabled = false;
  };
  button.onclick = () => openPreview(taskId, select.value || null);
  actions.append(select, button);
  return actions;
}

function projectOptions(taskId) {
  const actions = node('div','','line project');
  const choice = plans.get(taskId) ?? { checked:false,host:'codex',model:'' };
  plans.set(taskId,choice);
  const check = node('input',''), host = node('select',''), model = node('input','');
  check.type = 'checkbox';
  check.checked = choice.checked;
  check.setAttribute('aria-label','选择 '+taskId);
  host.setAttribute('aria-label',taskId+' 宿主');
  host.append(new Option('Codex','codex'),new Option('DSH','dsh'));
  host.value = choice.host;
  model.setAttribute('aria-label',taskId+' 模型');
  model.placeholder = '模型 ID';
  model.maxLength = 100;
  const update = () => {
    choice.checked = check.checked;
    choice.host = host.value;
    model.disabled = host.value === 'dsh';
    model.value = model.disabled ? 'configured' : choice.model;
  };
  host.onchange = check.onchange = update;
  model.oninput = () => { choice.model = model.value; };
  update();
  actions.append(check,host,model);
  return actions;
}

function taskRow(task, targets) {
  const { taskId, status, workerId, title, reportId, evidenceIds } = task;
  const row = node('div', '', 'task');
  const detail = node('div', '');
  detail.append(node('code', taskId), node('strong', title));
  if (reportId) detail.append(node('small', '报告　' + reportId, 'receipt'));
  if (evidenceIds.length) detail.append(node('small', '证据　' + evidenceIds.join(' · '), 'receipt'));
  row.append(node('span', labels[status], 'state ' + status), detail,
    status === 'ready' && workerId === null ? (currentMode === 'project' ? projectOptions(taskId) : controls(taskId, targets)) : node('small', workerId || '尚未分配', 'execution'));
  return row;
}

function render({ workers, tasks, mode, runtime }) {
  currentMode = mode;
  byId('mode').textContent = modes[mode] || '本机集群';
  byId('hint').textContent = runtime ? '选择任务、宿主和模型，预览后一次授权。只在本机执行，可能产生费用。' :
    '演练环境 · 仅执行固定样例，不调用模型。';
  byId('runtime').hidden = !runtime;
  if (runtime) {
    activeRun = runtime.runId;
    byId('phase').textContent = labels[runtime.phase] || runtime.phase;
    byId('run').textContent = activeRun || '';
    byId('pause').hidden = runtime.phase !== 'running';
    byId('stop').hidden = !['running','pausing'].includes(runtime.phase);
    byId('limits').hidden = ['starting','running','pausing','canceling','unknown'].includes(runtime.phase);
    for (const key of plans.keys()) if (!tasks.some(t => t.taskId === key && t.status === 'ready')) plans.delete(key);
  }
  const online = workers.filter(w => w.online);
  const targets = online.filter(w => w.load < w.capacity).map(w => w.workerId);
  byId('online').textContent = online.length + ' / ' + workers.length + ' 在线';
  byId('total').textContent = tasks.filter(t => t.status === 'done').length + ' / ' + tasks.length + ' 已完成';
  byId('workers').replaceChildren(...workers.map(machine));
  byId('tasks').replaceChildren(...tasks.map(t => taskRow(t, targets)));
  if (!workers.length) byId('workers').append(node('p', '等待机器接入', 'empty'));
  if (!tasks.length) byId('tasks').append(node('p', '暂无任务', 'empty'));
}

async function refresh() {
  if (refreshing || sending || dialog.open) return;
  const connection = byId('connection');
  byId('refresh').disabled = true;
  refreshing = request('snapshot');
  try {
    const view = await refreshing;
    const revision = JSON.stringify(view);
    if (revision !== previous) render(view);
    previous = revision;
    byId('clock').textContent = new Date().toLocaleTimeString('zh-CN');
    connection.textContent = '已连接';
    connection.classList.add('online');
  } catch {
    connection.textContent = '连接中断，正在重试';
    connection.classList.remove('online');
    previous = null;
  } finally {
    refreshing = null;
    byId('refresh').disabled = false;
    byId('tasks').inert = !previous || sending;
    byId('runtime').inert = !previous || sending;
  }
}

function notice(text, failed = false) {
  byId('notice').classList.toggle('error', failed);
  byId('notice').textContent = text;
}

async function openPreview(taskId, workerId) {
  if (sending || !previous) return;
  sending = true;
  byId('tasks').inert = true;
  notice('正在核对任务和机器状态…');
  try {
    await refreshing;
    preview = await request('preview', { taskId, workerId });
    byId('subject').textContent = preview.taskId + '　' + preview.title;
    const chosen = preview.resolvedWorkerId ?? preview.workerId;
    byId('target').textContent = chosen ? '执行机器　' + chosen : '由中心自动选择可用机器';
    dialog.showModal();
    notice('');
  } catch {
    notice('无法预览，请核对最新状态后重试。', true);
  } finally {
    sending = false;
    byId('tasks').inert = !previous;
    if (!dialog.open) refresh();
  }
}

byId('batch').onclick = async () => {
  if (sending || !previous || refreshing) return;
  const rows = [...plans].filter(([,p]) => p.checked);
  if (!rows.length) return notice('请至少勾选一项任务。',true);
  if (rows.some(([,p]) => p.host === 'codex' && !/^[a-z0-9._-]+(\/[a-z0-9._-]+)?$/i.test(p.model))) return notice('请填写 Codex 模型 ID。',true);
  if (!byId('rounds').reportValidity() || !byId('timeout').reportValidity()) return;
  const assign = rows.map(([id,p]) => [id,p.host,p.host === 'dsh' ? 'configured' : p.model].join(':')).join(',');
  sending = true;
  try {
    preview = await request('runtime/preview',{ assign,maxRounds:byId('rounds').valueAsNumber,timeoutMs:byId('timeout').valueAsNumber*1000 });
    byId('action').textContent = '授权本次运行？';
    byId('subject').textContent = preview.assignments.map(a => a.taskId+' · '+a.host+' '+a.version+' · '+a.requested+'\n写入范围　'+a.writeDomains.join('、')).join('\n');
    byId('target').textContent = '本机 · 最多 '+preview.maxConcurrency+' 并发 · '+preview.maxRounds+' 轮 · 每项 '+preview.timeoutMs/1000+' 秒\n基线 '+preview.baseRef;
    byId('target').textContent += '\n计划摘要 '+preview.planDigest;
    byId('risk').textContent = '独立检出仅含已提交内容，保留供人工合并。宿主可读取项目并向提供方发送数据，可能产生费用。模型身份待核实。预览 60 秒有效，仅授权本次运行。';
    byId('confirm').disabled = preview.assignments.some(a => a.version === 'unavailable');
    byId('confirm').textContent = byId('confirm').disabled ? '宿主不可用' : '授权并启动';
    dialog.showModal();
    notice('');
  } catch { notice('预览失败，请核对候选、宿主、模型和工作区。',true); }
  finally { sending = false; }
};
byId('agent-form').onsubmit = event => {
  event.preventDefault();
  const input = byId('agent-input');
  const text = input.value.trim();
  if (!text || sending || agentSending) return;
  input.value = '';
  void sendAgentMessage(text);
};
byId('agent-input').onkeydown = event => {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault();
    byId('agent-form').requestSubmit();
  }
};
byId('agent-clear').onclick = () => {
  const session = currentSession();
  if (session) { session.messages = []; session.updatedAt = Date.now(); saveSessions(); }
  session.title = '新会话';
  selectSession(session.id);
};
byId('new-session').onclick = () => {
  const session = makeSession();
  sessions.unshift(session);
  activeSessionId = session.id;
  selectSession(session.id);
  byId('agent-input').focus();
};
byId('agent-refresh').onclick = () => void pollAgentResult();
byId('agent-confirm').onclick = async () => {
  updateAgentPlanExpiry();
  if (!agentNonce || sending || agentSending) return;
  const nonce = agentNonce;
  const owner = currentSession();
  // Allow navigation during confirmation, but keep the one live review serialized.
  agentSending = true;
  byId('agent-send').disabled = true;
  byId('agent-clear').disabled = true;
  agentNonce = null;
  byId('agent-confirm').disabled = true;
  setAgentPlanState('授权中…', 'working');
  setAgentStatus('正在授权…', 'working');
  agentMessage('user', '授权并启动');
  try {
    const reply = await agentRequest('confirm', { nonce });
    if (reply.runId) owner.runId = reply.runId;
    const text = reply.runId ? '运行已启动：' + reply.runId : explainReason(reply.reason);
    if (owner !== currentSession()) {
      owner.messages.push({role:'assistant', text});
      saveSessions();
      renderSessionList();
      return;
    }
    if (reply.runId) {
      agentPolling = null;
      agentRunId = reply.runId;
      agentPollCount = 0;
      void pollAgentResult();
    }
    agentMessage('assistant', text);
    renderAgentPlan(reply);
    if (!reply.runId) setAgentStatus(reply.reason || '运行未启动', 'error');
    refresh();
  } catch {
    if (owner !== currentSession()) {
      owner.messages.push({role:'assistant', text:'授权状态未知，请核对运行状态。'});
      saveSessions();
      renderSessionList();
      return;
    }
    setAgentPlanState('授权失败', 'failed');
    agentMessage('assistant', '授权请求被拒绝，请重新生成计划。');
    setAgentStatus('授权失败，请重新生成计划', 'error');
  } finally {
    agentSending = false;
    byId('agent-send').disabled = false;
    byId('agent-clear').disabled = false;
  }
};
async function control(action) {
  if (sending || !previous || !activeRun) return;
  sending = true;
  try {
    await request('runtime/'+action,{ runId:activeRun });
    notice(action === 'pause' ? '已请求暂停后续派发。' : '已请求取消，请等待退出回执。');
  } catch { notice('操作未确认，请核对运行状态。',true); }
  finally { sending = false; refresh(); }
}
byId('pause').onclick = () => control('pause');
byId('stop').onclick = () => control('cancel');
byId('cancel').onclick = () => dialog.close();
dialog.onclose = () => { preview = null; refresh(); };
byId('confirm').onclick = async () => {
  if (sending || !preview) return;
  const { taskId, workerId, csrfNonce } = preview;
  sending = true;
  byId('tasks').inert = true;
  dialog.close();
  notice('正在提交分配…');
  try {
    if (currentMode === 'project') {
      await request('runtime/start',{ confirm:true },csrfNonce);
      plans.clear();
      notice('运行已受理。');
    } else {
      await request('assign', { taskId, workerId, confirm: true }, csrfNonce);
      notice(taskId + ' 分配已受理。');
    }
  } catch {
    notice('未收到分配成功回执，请先核对任务状态。', true);
  } finally {
    sending = false;
    refresh();
  }
};
byId('refresh').onclick = refresh;
if (/Mac/.test(navigator.platform)) byId('shortcut').textContent = '⌘ + Enter';
void restoreAgentMessages().catch(() => setAgentStatus('无法恢复本机会话，已创建空白会话','error'));
setInterval(updateAgentPlanExpiry, 1000);
refresh();
setInterval(refresh, 2500);
