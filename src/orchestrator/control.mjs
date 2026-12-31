import { randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { previewPlan, revalidatePlan } from './plan.mjs';

const blocked = reason => Object.freeze({ kind: 'blocked', reason });
const busy = new Set(['starting', 'running', 'pausing', 'canceling']);
const refused = new Set(['CONFIRMATION_EXPIRED', 'LEASE_CONFLICT', 'UNAVAILABLE', 'USAGE', 'RUNTIME_REFUSED']);

// Runtime binds its own ticket to the installed host versions. The operator
// review additionally binds the project identity and trusted route settings.
function matches(plan, runtime) {
  const { baseRef, maxConcurrency } = plan.project;
  return runtime?.phase === 'preview' && runtime.needsUser === false && runtime.interactive === false &&
    runtime.maxRounds === plan.maxRounds && runtime.timeoutMs === plan.timeoutMs &&
    isDeepStrictEqual(runtime.project, { baseRef, maxConcurrency }) &&
    isDeepStrictEqual(runtime.candidates, plan.candidates) &&
    Array.isArray(runtime.assignments) && isDeepStrictEqual(runtime.assignments.map(({ version, ...item }) => item),
      plan.assignments.map(({ provider, model, effort, ...item }) => item)) &&
    typeof runtime.confirmation === 'string' && /^[a-f0-9]{64}$/.test(runtime.confirmation) &&
    Number.isSafeInteger(runtime.confirmationExpiresAt);
}

// readRoute is supplied by the trusted project center, never by the planner
// or confirmation payload. Configuration checks cannot verify a served model.
async function routesMatch(plan, readRoute) {
  if (typeof readRoute !== 'function') return false;
  try {
    for (const { host, provider, model, effort } of plan.assignments) {
      if (!isDeepStrictEqual(await readRoute(host), { host, provider, model, effort })) return false;
    }
    return true;
  } catch { return false; }
}

// The caller owns the existing Worker and its lifetime. No scheduling loop,
// reconnect or retry here. Only a new operator review can open another run.
export function createOrchestratorControl({ root, worker, settings, readRoute, now = Date.now }) {
  let pending, transitioning = false, unknown;

  function uncertain(state) {
    pending = undefined;
    unknown ??= Object.freeze({ ...state, phase: 'unknown', needsUser: true, reason: 'STOP_UNCONFIRMED' });
    return unknown;
  }

  async function status() {
    if (unknown) return unknown;
    try {
      const state = await worker.status();
      if (state.phase === 'unknown' || state.result?.attempts?.some(a => a.code === 'STOP_UNCONFIRMED')) {
        return uncertain(state);
      }
      return state;
    } catch { return uncertain(); }
  }

  async function preview(proposal) {
    if (transitioning) return blocked('BUSY');
    pending = undefined;
    transitioning = true;
    try {
      const suggestion = structuredClone(proposal);
      const state = await status();
      if (unknown) return blocked('STOP_UNCONFIRMED');
      if (busy.has(state.phase)) return blocked('BUSY');
      const plan = await previewPlan(root, suggestion, settings);
      if (plan.kind !== 'preview') return plan;
      if (plan.project.id !== worker.projectId || plan.project.maxConcurrency !== worker.maxConcurrency) {
        return blocked('WORKER_MISMATCH');
      }
      const nonce = randomBytes(16).toString('hex');
      const expiresAt = now() + 60000;
      pending = { suggestion, plan, nonce, expiresAt, config: structuredClone(settings) };
      return Object.freeze({ kind: 'preview', plan, nonce, expiresAt });
    } catch { return blocked('INVALID_PROPOSAL'); }
    finally { transitioning = false; }
  }

  async function start(confirmation) {
    // Take before the first await. A refused, expired or racing confirmation
    // must not leave another chance to spend the same review.
    const review = pending;
    pending = undefined;
    if (unknown) return blocked('STOP_UNCONFIRMED');
    if (!review || !isDeepStrictEqual(confirmation, {
      nonce: review.nonce, previewDigest: review.plan.previewDigest, confirm: true
    })) return blocked('CONFIRMATION_REQUIRED');
    const { suggestion, plan, expiresAt } = review;
    if (now() >= expiresAt) return blocked('CONFIRMATION_EXPIRED');
    transitioning = true;
    let sent = false;
    try {
      // Worker preview writes an audit event. Revalidate the original board
      // before that write, then compare the actual Runtime plan field by field.
      const fresh = await revalidatePlan(root, suggestion, settings, plan);
      if (fresh.kind !== 'preview') return fresh;
      if (!await routesMatch(plan, readRoute)) return blocked('ROUTE_UNCONFIRMED');
      if (now() >= expiresAt) return blocked('CONFIRMATION_EXPIRED');
      const assign = plan.assignments.map(a => [a.taskId, a.host, a.requested].join(':')).join(',');
      const runtime = await worker.request('preview', {
        assign, maxRounds: plan.maxRounds, timeoutMs: plan.timeoutMs, previewDigest: plan.previewDigest, expiresAt
      });
      if (!matches(plan, runtime)) return blocked('PREVIEW_CHANGED');
      if (!await routesMatch(plan, readRoute)) return blocked('ROUTE_UNCONFIRMED');
      if (!isDeepStrictEqual(settings, review.config)) return blocked('PREVIEW_CHANGED');
      if (now() >= Math.min(expiresAt, runtime.confirmationExpiresAt)) return blocked('CONFIRMATION_EXPIRED');
      if (unknown) return blocked('STOP_UNCONFIRMED');
      sent = true;
      return await worker.request('start', { confirmation: runtime.confirmation });
    } catch (error) {
      // The assignment string is generated here from validated fields. A
      // USAGE refusal on resampling means it no longer fits the live plan.
      if (error.code === 'USAGE') return blocked('PREVIEW_CHANGED');
      if (refused.has(error.code)) return blocked(error.code);
      return sent || error.code === 'WORKER_LOST' ? uncertain() : blocked('WORKER_UNAVAILABLE');
    } finally { transitioning = false; }
  }

  async function interrupt(action, runId) {
    if (unknown) return blocked('STOP_UNCONFIRMED');
    if (typeof runId !== 'string' || !/^run-[a-f0-9]{16}$/.test(runId)) return blocked('INVALID_RUN');
    try {
      // canceling is only an acknowledgement. Only status can confirm exit.
      return await worker.request(action, { runId });
    } catch (error) {
      return refused.has(error.code) ? blocked(error.code) : uncertain();
    }
  }

  return Object.freeze({ preview, start, status, pause: id => interrupt('pause', id), cancel: id => interrupt('cancel', id) });
}
