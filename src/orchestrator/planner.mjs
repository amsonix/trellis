import { isTaskId } from '../core/tasks.mjs';
import { offlineProposal } from './adapters/offline.mjs';
import { mollyCloudProposal } from './adapters/mollycloud.mjs';

const blocked = reason => Object.freeze({ kind: 'blocked', reason });
const exact = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const plain = (text, max) => typeof text === 'string' && text.length <= max && text.trim().length > 0 &&
  !/[\p{Cc}\p{Cf}]/u.test(text);

// Trust the center's snapshot, never mix it with raw board context. Project
// only the versioned, primitive fields before invoking any asynchronous code.
function project(goal, input) {
  if (!plain(goal, 2000) || input?.version !== 1 || !Array.isArray(input.candidates)) return null;
  const { maxConcurrency, maxRounds, timeoutMs } = input.limits ?? {};
  if (![1, 2, 3].includes(maxConcurrency) || !Number.isSafeInteger(maxRounds) || maxRounds < 1 || maxRounds > 100 ||
      !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2147483647 ||
      !input.candidates.length || input.candidates.length > maxConcurrency) return null;
  const candidates = [];
  for (const candidate of input.candidates) {
    if (!candidate || typeof candidate !== 'object') return null;
    const { id, title, priority } = candidate;
    if (typeof id !== 'string' || !isTaskId(id) || candidates.some(c => c.id === id) ||
        (title !== null && !plain(title, 160)) || !['high', 'medium', 'low'].includes(priority)) return null;
    candidates.push({ id, title, priority });
  }
  return { goal: goal.trim(), version: 1, limits: { maxConcurrency, maxRounds, timeoutMs }, candidates };
}

function validate(reply, input, snapshotDigest) {
  const invalid = blocked('INVALID_RESPONSE');
  if (!plain(reply?.reason, 500)) return invalid;
  if (reply.kind !== 'plan') {
    if (!['answer', 'clarify', 'blocked'].includes(reply.kind) || !exact(reply, ['kind', 'reason'])) return invalid;
    return Object.freeze({ kind: reply.kind, reason: reply.reason });
  }
  const { taskIds } = reply;
  if (!exact(reply, ['kind', 'reason', 'taskIds']) || !Array.isArray(taskIds) || !taskIds.length ||
      taskIds.length > input.limits.maxConcurrency || new Set(taskIds).size !== taskIds.length ||
      !taskIds.every(id => input.candidates.some(candidate => candidate.id === id))) return invalid;
  // The local binding is never supplied by the model. T-052 must resample and
  // check this digest before constructing any runtime preview.
  return Object.freeze({ kind: 'plan', reason: reply.reason, taskIds: Object.freeze([...taskIds]), snapshotDigest });
}

// A plan is only a suggestion. This module has no runtime or Worker interface.
export async function planGoal(goal, snapshot, options = {}) {
  if (snapshot?.kind === 'blocked') {
    const reasons = ['NEEDS_USER', 'NO_CANDIDATES', 'INVALID_LIMITS', 'BOARD_UNAVAILABLE',
      'SNAPSHOT_CHANGED', 'CANDIDATE_UNAVAILABLE'];
    return blocked(reasons.includes(snapshot.reason) ? snapshot.reason : 'INVALID_SNAPSHOT');
  }
  if (snapshot?.kind !== 'ready' || typeof snapshot.digest !== 'string' || !/^[a-f0-9]{64}$/.test(snapshot.digest)) {
    return blocked('INVALID_SNAPSHOT');
  }
  const digest = snapshot.digest;
  const input = project(goal, snapshot.input);
  if (!input) return blocked('INVALID_INPUT');
  const { mode = 'offline', timeoutMs = 30000 } = options;
  if (mode === 'offline') return validate(offlineProposal(input), input, digest);
  if (mode !== 'model' || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2147483647) {
    return blocked('INVALID_OPTIONS');
  }
  try {
    const reply = await mollyCloudProposal(JSON.stringify(input), {
      transport: options.transport, authorize: options.authorize, timeoutMs: Math.min(timeoutMs, input.limits.timeoutMs)
    });
    return validate(reply, input, digest);
  } catch {
    // Do not surface raw transport errors, headers or provider text.
    return blocked('PLANNER_UNAVAILABLE');
  }
}
