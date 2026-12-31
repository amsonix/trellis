import { createHash } from 'node:crypto';
import { RefusedError, UsageError } from './errors.mjs';
import { isSafeDomain, overlaps } from './util.mjs';

const MAX_LEASE_TTL_MS = 300_000;
const MAX_RUN_LIFETIME_MS = 3_600_000;

const id = (value, name) => {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(value)) {
    throw new UsageError(`invalid ${name}`);
  }
  return value;
};
const positive = (value, name) => {
  if (!Number.isSafeInteger(value) || value < 1) throw new UsageError(`invalid ${name}`);
  return value;
};
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const copy = value => structuredClone(value);

export function createRemoteSchedulerState(projectId) {
  return { schemaVersion:1, projectId:id(projectId,'project id'), fencingCounter:0, lastObservedAt:0, anchorRevision:0, workers:{}, leases:{}, receipts:{}, audit:[] };
}

function advanceTime(state, now) {
  positive(now,'current time');
  if (now < state.lastObservedAt) throw new RefusedError('REMOTE_CLOCK_ROLLBACK','center clock moved backwards');
  state.lastObservedAt = now;
}

// Advance the high-water mark even on a refused operation. Losing write
// permission never establishes that an attempt has exited.
export function observeLeases(state, now) {
  advanceTime(state,now);
  for (const lease of Object.values(state.leases)) {
    if (lease.state !== 'active') continue;
    const worker = state.workers[lease.workerId];
    if (!worker || worker.revokedAt || lease.expiresAt <= now) {
      lease.state = 'frozen';
      remoteAuditEntry(state,{ ...lease,action:'lease.freeze',outcome:'accepted',at:now });
    }
  }
}

export function boundLease(state, input, required = 'active') {
  const lease = state.leases[id(input.leaseId,'lease id')];
  if (!lease || lease.projectId !== state.projectId || lease.workerId !== input.workerId ||
      lease.attemptId !== input.attemptId || lease.fencingToken !== input.fencingToken ||
      (input.taskId !== undefined && lease.taskId !== input.taskId) ||
      (input.projectId !== undefined && input.projectId !== state.projectId) ||
      (required && lease.state !== required)) {
    throw new RefusedError('REMOTE_LEASE_STALE','lease is missing, expired or fenced');
  }
  return lease;
}

function ttl(value) {
  positive(value,'lease ttl');
  if (value > MAX_LEASE_TTL_MS) throw new UsageError('lease ttl exceeds the 5 minute limit');
  return value;
}

export function workerFor(state, workerId, action) {
  const worker = state.workers[workerId];
  if (!Object.hasOwn(state.workers,workerId) || !worker || worker.revokedAt || !worker.actions.includes(action) || !worker.projects.includes(state.projectId)) {
    throw new RefusedError('REMOTE_FORBIDDEN','worker is not authorized for this project and action',{ action });
  }
  return worker;
}

export function registerRemoteWorker(state, { workerId, projects, actions }) {
  workerId = id(workerId,'worker id');
  if (state.workers[workerId]) throw new RefusedError('REMOTE_WORKER_EXISTS','worker id is already registered');
  if (!Array.isArray(projects) || !projects.length || !projects.every(value => typeof value === 'string' && value.length <= 128)) {
    throw new UsageError('worker projects must be a non-empty string list');
  }
  const allowed = new Set(['pull','claim','renew','upload','submit','receipt']);
  if (!Array.isArray(actions) || !actions.length || actions.some(action => !allowed.has(action))) throw new UsageError('invalid worker actions');
  state.workers[workerId] = { workerId, projects:[...new Set(projects)], actions:[...new Set(actions)], revokedAt:null };
  return copy(state.workers[workerId]);
}

function replay(state, workerId, action, requestId, input) {
  requestId = id(requestId,'request id');
  const key = JSON.stringify([workerId,action,requestId]);
  const hash = digest(input);
  const prior = state.receipts[key];
  if (prior) {
    if (prior.digest !== hash) throw new RefusedError('REMOTE_IDEMPOTENCY_CONFLICT','request id was reused with different input');
    return { key, value:copy(prior.value), replayed:true };
  }
  return { key, hash, replayed:false };
}

export function claimRemoteLease(state, input, now) {
  const workerId = id(input.workerId,'worker id');
  const taskId = id(input.taskId,'task id');
  const attemptId = id(input.attemptId,'attempt id');
  const requestId = id(input.requestId,'request id');
  const ttlMs = ttl(input.ttlMs);
  advanceTime(state,now);
  workerFor(state,workerId,'claim');
  if (!/^T-[0-9]+$/.test(taskId) || !Array.isArray(input.domains) || !input.domains.length || input.domains.some(item => typeof item !== 'string' || !item.trim() || item.length > 512 || !isSafeDomain(item.trim()))) {
    throw new UsageError('lease needs non-empty write domains');
  }
  const domains = [...new Set(input.domains.map(item => item.trim()))];
  const retry = replay(state,workerId,'claim',requestId,{ taskId,attemptId,domains,ttlMs });
  if (retry.replayed) {
    const original = boundLease(state,retry.value);
    if (original.expiresAt <= now) throw new RefusedError('REMOTE_LEASE_STALE','attempt expired');
    return retry.value;
  }
  if (Object.values(state.leases).some(lease => lease.attemptId === attemptId)) {
    throw new RefusedError('REMOTE_ATTEMPT_EXISTS','attempt id has already been allocated');
  }
  for (const lease of Object.values(state.leases)) {
    const reserved = ['active','frozen'].includes(lease.state) || (lease.state === 'submitted' && !lease.board);
    if (reserved && (taskId === lease.taskId || domains.some(a => lease.domains.some(b => overlaps(a,b))))) {
      throw new RefusedError('REMOTE_LEASE_CONFLICT','write domains overlap an active lease',{ taskId:lease.taskId });
    }
  }
  state.fencingCounter += 1;
  const lease = {
    leaseId:`rl-${state.fencingCounter.toString(36)}-${digest({ workerId,taskId,attemptId }).slice(0,12)}`,
    projectId:state.projectId, taskId, workerId, attemptId, domains, fencingToken:state.fencingCounter,
    ...(input.baseRef ? { baseRef:input.baseRef, taskHash:input.taskHash } : {}),
    state:'active', issuedAt:now, expiresAt:now + ttlMs, deadlineAt:now + MAX_RUN_LIFETIME_MS, ttlMs, stoppedAt:null, submittedAt:null
  };
  if (!Number.isSafeInteger(lease.expiresAt) || !Number.isSafeInteger(lease.deadlineAt)) throw new UsageError('lease deadline is outside the safe time range');
  state.leases[lease.leaseId] = lease;
  const result = copy(lease);
  state.receipts[retry.key] = { digest:retry.hash, value:result };
  return result;
}

export function renewRemoteLease(state, input, now) {
  const workerId = id(input.workerId,'worker id');
  const leaseId = id(input.leaseId,'lease id');
  const attemptId = id(input.attemptId,'attempt id');
  const requestId = id(input.requestId,'request id');
  const fencingToken = positive(input.fencingToken,'fencing token');
  const ttlMs = ttl(input.ttlMs);
  advanceTime(state,now);
  workerFor(state,workerId,'renew');
  const retry = replay(state,workerId,'renew',requestId,{ leaseId,attemptId,fencingToken,ttlMs });
  if (retry.replayed) {
    const original = boundLease(state,retry.value);
    if (original.expiresAt <= now) throw new RefusedError('REMOTE_LEASE_STALE','attempt expired');
    return retry.value;
  }
  const lease = state.leases[leaseId];
  if (!lease || lease.state !== 'active' || lease.workerId !== workerId || lease.attemptId !== attemptId ||
      lease.fencingToken !== fencingToken || lease.expiresAt <= now) {
    throw new RefusedError('REMOTE_LEASE_STALE','lease is missing, expired or fenced');
  }
  lease.expiresAt = Math.min(now + ttlMs,lease.deadlineAt);
  if (!Number.isSafeInteger(lease.expiresAt) || lease.expiresAt <= now) throw new RefusedError('REMOTE_LEASE_STALE','maximum run lifetime has elapsed');
  lease.ttlMs = ttlMs;
  const result = copy(lease);
  state.receipts[retry.key] = { digest:retry.hash, value:result };
  return result;
}

export function revokeRemoteWorker(state, { workerId }, now) {
  workerId = id(workerId,'worker id');
  advanceTime(state,now);
  const worker = state.workers[workerId];
  if (!Object.hasOwn(state.workers,workerId)) throw new RefusedError('REMOTE_WORKER_UNKNOWN','worker is not registered');
  worker.revokedAt ??= now;
  observeLeases(state,now);
  return copy(worker);
}

export function remoteAuditEntry(state, { action, workerId, outcome, code = null, taskId = null, attemptId = null, leaseId = null, fencingToken = null, at }) {
  const entry = { sequence:state.audit.length + 1, action, workerId, outcome, code, taskId, attemptId, leaseId, fencingToken, at };
  state.audit.push(entry);
  return copy(entry);
}
