import { assertCanonicalBoard } from '../core/canonical.mjs';
import { hasBlocking } from '../core/checks.mjs';
import { inspectTaskEvidence, evidencePreview } from '../core/evidence.mjs';
import { nextAction } from '../core/project.mjs';
import { listTaskReports, readTaskReport } from '../core/reports.mjs';
import { isTaskId, parseTasks } from '../core/tasks.mjs';
import { messageChannel } from './messages.mjs';
import { observeRun, runToken } from './observations.mjs';
import { runProcess } from './process.mjs';

const hosts = new Set(['codex', 'dsh', 'mock']);
const errors = new Set(['HOST_START', 'HOST_EXIT', 'HOST_IO', 'HOST_PROTOCOL', 'OUTPUT_LIMIT',
  'TIMEOUT', 'CANCELED', 'STOP_UNCONFIRMED', 'NEEDS_USER', 'HANDOFF_INCOMPLETE', 'ROUND_LIMIT']);
const failure = code => Object.assign(Error(code), { code });

export async function runtimeNext(root, batch = 2) {
  await assertCanonicalBoard(root);
  return nextAction(root, 'executor', { batch, context: true });
}

// A host terminal message and zero exit are insufficient. Recheck the board,
// current evidence, and readability of the report before passing references on.
async function handoff(root, taskId, actor, workspace) {
  const task = (await parseTasks(root)).tasks.find(t => t.id === taskId);
  if (task?.status !== 'done') throw failure('HANDOFF_INCOMPLETE');
  const { checks, items } = await inspectTaskEvidence(root, taskId, { task, preview: evidencePreview(root) });
  const evidenceIds = items.filter(e => e.verdict === 'pass' && (!actor || e.producedBy === actor)).map(e => e.id);
  const report = (await listTaskReports(root, { taskId })).at(-1);
  if (workspace && !items.some(e => e.producedBy === actor && e.verdict === 'pass' && !e.retracted &&
      e.verificationLevel === 'machine' && e.command?.startsWith('cd ' + workspace + ' && '))) {
    throw failure('HANDOFF_INCOMPLETE');
  }
  if (hasBlocking(checks) || !evidenceIds.length || !report || (actor && report.by !== actor) ||
      !(await readTaskReport(root, report.id)).text.trim()) throw failure('HANDOFF_INCOMPLETE');
  return { taskId, reportId: report.id, evidenceIds };
}

async function execute(root, attempt, task, adapter, options, observation) {
  const { runId, attemptId, taskId, actor, host, requested: model } = attempt;
  const { signal: external, dispatch, answer, maxRounds, timeoutMs } = options;
  const channel = messageChannel(attempt);
  const controller = new AbortController();
  const signal = controller.signal;
  const cancel = () => controller.abort(failure('CANCELED'));
  const timer = setTimeout(() => controller.abort(failure('TIMEOUT')), timeoutMs);
  external?.addEventListener('abort', cancel, { once: true });
  let rounds = 0, questions = 0, active;

  function pause() {
    dispatch.abort(failure('NEEDS_USER'));
    controller.abort(dispatch.signal.reason);
    throw signal.reason;
  }

  async function receive(event) {
    signal.throwIfAborted();
    const { kind, payload, messageId } = channel.accept(event);
    if (kind === 'question') {
      if (payload.needsUser || ['decision','permission','gate','approval'].includes(payload.type) || !answer) pause();
      if (++questions > maxRounds) throw failure('ROUND_LIMIT');
      attempt.phase = 'waiting';
      await observation.publish();
      const text = await answer(event, signal);
      signal.throwIfAborted();
      if (typeof text !== 'string' || !text.trim()) pause();
      attempt.phase = 'running';
      return channel.accept(channel.make('reply', { text }, undefined, messageId), 'coordinator');
    }
    if (kind === 'started') attempt.phase = 'running';
    // A qualified route may only echo the authorized ID. Never relay a host path.
    const { resolved } = payload;
    if (typeof resolved === 'string' && resolved.length <= 100 &&
        !/(^|[/])sk-/i.test(resolved) && (/^[a-z0-9._:-]+$/i.test(resolved) ||
          (resolved === model && /^[a-z0-9][a-z0-9._-]*[/][a-z0-9][a-z0-9._-]*$/i.test(resolved)))) {
      attempt.resolved = resolved;
    }
    await observation.publish();
    return null;
  }
  async function launch(spec) {
    signal.throwIfAborted();
    dispatch.signal.throwIfAborted();
    if (active || ++rounds > maxRounds || channel.terminal) throw failure('ROUND_LIMIT');
    active = runProcess(spec, { root:options.cwd ?? root, attemptId, signal });
    try { await active; } finally { active = null; }
  }
  try {
    const upstream = await Promise.all(task.dependsOn.map(id => handoff(root, id)));
    if (external?.aborted) cancel();
    signal.throwIfAborted();
    dispatch.signal.throwIfAborted();
    const aborted = new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    const emit = (kind, payload = {}, id) => receive(channel.make(kind, payload, id));
    const operation = adapter({ root:options.cwd ?? root, workspace:attempt.workspace, runId, attemptId, taskId, actor, host, model, task,
      upstream, signal, maxRounds, receive, emit, process: launch });
    await Promise.race([operation, aborted]);
    if (active) await active;
    if (channel.terminal !== 'result') throw failure('HOST_PROTOCOL');
    Object.assign(attempt, await handoff(root, taskId, actor, attempt.workspace));
    signal.throwIfAborted();
    attempt.phase = 'completed';
  } catch (error) {
    let code = signal.reason?.code ?? error.code;
    if (!errors.has(code)) code = 'HOST_PROTOCOL';
    if (code === 'NEEDS_USER') dispatch.abort(failure(code));
    controller.abort(failure(code));
    try { await active; } catch (stop) { if (stop.code === 'STOP_UNCONFIRMED') code = stop.code; }
    attempt.code = code;
    attempt.phase = code === 'NEEDS_USER' ? 'waiting' : ['CANCELED', 'TIMEOUT'].includes(code) ? 'stopped' : 'failed';
  } finally {
    clearTimeout(timer);
    external?.removeEventListener('abort', cancel);
    attempt.endedAt = Date.now();
    await observation.publish();
  }
}

// The caller supplies trusted, fixed adapters. Authorization is scoped to this
// invocation and a frozen set of task/host/model tuples. No ledger writes here.
export async function coordinate(root, {
  assignments = [], adapters = {}, authorized = false, answer, signal, onControl, timeoutMs = 120000, maxRounds = 4,
  project, workspaces
} = {}) {
  const runId = runToken('run');
  // A human pause closes both launch points immediately. It does not cancel
  // sibling processes already running under their own attempt signals.
  const dispatch = new AbortController();
  const controls = Object.freeze({
    runId,
    pause() { if (!dispatch.signal.aborted) dispatch.abort(failure('NEEDS_USER')); }
  });
  onControl?.(controls);
  const attempts = [];
  const result = (phase, needsUser = false) => ({ runId, phase, needsUser, attempts });
  const remaining = new Map();
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2147483647 ||
      !Number.isInteger(maxRounds) || maxRounds < 1 || maxRounds > 100 || assignments.length > 64) {
    throw TypeError('Invalid runtime limits');
  }
  for (const { taskId, host, model } of assignments) {
    if (typeof taskId !== 'string' || !isTaskId(taskId) || !hosts.has(host) || remaining.has(taskId) ||
        typeof model !== 'string' || !model.trim() || (authorized === true && typeof adapters[host] !== 'function')) {
      throw TypeError('Invalid runtime assignment');
    }
    remaining.set(taskId, { host, model, adapter: adapters[host] });
  }
  let observation;
  try {
    while (true) {
      if (dispatch.signal.aborted) return result('waiting', true);
      const next = await runtimeNext(root,project?.maxConcurrency);
      if (signal?.aborted) return result('stopped');
      if (next.needsUser || next.kind !== 'tasks') return result('waiting', true);
      const selected = next.source === 'ready' ? next.tasks.filter(t => remaining.has(t.id)) : [];
      if (authorized !== true) return { ...result('preview'), candidates: selected.map(t => t.id) };
      if (project && selected.length !== remaining.size) return result('waiting',true);
      if (!selected.length) return result('waiting');
      observation ??= await observeRun(root, runId, attempts);
      const tasks = (await parseTasks(root)).tasks;
      const batch = selected.map(candidate => {
        const task = tasks.find(t => t.id === candidate.id);
        if (!task || !['todo', 'ready'].includes(task.status)) throw failure('HANDOFF_INCOMPLETE');
        const { host, model, adapter } = remaining.get(task.id);
        remaining.delete(task.id);
        const attemptId = runToken('attempt');
        const startedAt = Date.now();
        const attempt = { runId, attemptId, taskId: task.id, actor: 'executor:runtime-' + attemptId.slice(8),
          host, requested: model, resolved: null, verified: false, phase: 'starting', code: null,
          startedAt, deadline: startedAt + timeoutMs };
        const checkout = workspaces?.get(task.id);
        if (project) {
          if (!checkout) throw failure('HANDOFF_INCOMPLETE');
          attempt.workspace = checkout.relative;
          attempt.baseRef = project.baseRef;
        }
        attempts.push(attempt);
        return { task, adapter, attempt, cwd:checkout?.cwd };
      });
      await observation.publish();
      const options = { answer, signal, dispatch, timeoutMs, maxRounds };
      await Promise.all(batch.map(({ task, adapter, attempt, cwd }) => execute(root, attempt, task, adapter, { ...options, cwd }, observation)));
      // Even a concurrent pause must surface a host that may still be running.
      if (attempts.some(a => a.code === 'STOP_UNCONFIRMED')) return result('unknown', true);
      if (dispatch.signal.aborted) return result('waiting', true);
      if (attempts.some(a => a.code)) return result('stopped');
      if (!remaining.size) return result('completed');
    }
  } finally {
    await observation?.close();
  }
}
