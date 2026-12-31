import { createHash, randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open, readdir, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { isTaskId } from '../core/tasks.mjs';
import { isSafeDomain } from '../core/util.mjs';

const HOSTS = new Set(['codex', 'dsh']);
const AUTH_TTL_MS = 5 * 60 * 1000;
const hash = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const invalid = message => Object.assign(new Error(message), { code: 'RUN_PLAN_INVALID' });
const taskFingerprint = task => hash({ id:task.id, title:task.title, role:task.role, status:task.status, scope:task.scope, acceptance:task.acceptance, verification:task.verification, dependsOn:task.dependsOn, source:task.source });

export function createRunPlan({ candidates, assignments, tasks, maxRounds, timeoutMs, interactive, hosts, project }) {
  const plan = {
    version: 1,
    candidates: [...candidates],
    maxRounds,
    timeoutMs,
    interactive,
    assignments: assignments.map(({ taskId, host, model }) => {
      const task = tasks.find(item => item.id === taskId);
      return {
        taskId, host, requested: model, version: hosts[host]?.version ?? 'unavailable',
        writeDomains: task ? [...task.scope] : [],
        taskHash: task ? taskFingerprint(task) : ''
      };
    })
  };
  if (project) plan.project = project;
  validateRunPlan(plan, { candidates, tasks });
  return plan;
}

export function validateRunPlan(plan, { candidates, tasks }) {
  const project = plan?.project;
  const keys = project ? 'assignments,candidates,interactive,maxRounds,project,timeoutMs,version' :
    'assignments,candidates,interactive,maxRounds,timeoutMs,version';
  if (!plan || typeof plan !== 'object' || Array.isArray(plan) || plan.version !== 1 ||
      Object.keys(plan).sort().join(',') !== keys ||
      !Array.isArray(plan.candidates) || JSON.stringify(plan.candidates) !== JSON.stringify(candidates) ||
      new Set(plan.candidates).size !== plan.candidates.length || !plan.candidates.every(isTaskId) ||
      !Number.isInteger(plan.maxRounds) || plan.maxRounds < 1 || plan.maxRounds > 100 ||
      !Number.isInteger(plan.timeoutMs) || plan.timeoutMs < 1 || plan.timeoutMs > 2147483647 ||
      typeof plan.interactive !== 'boolean' || !Array.isArray(plan.assignments) || plan.assignments.length > 64) {
    throw invalid('Invalid or stale runtime plan');
  }
  if (project && (Object.keys(project).sort().join(',') !== 'baseRef,maxConcurrency' ||
      typeof project.baseRef !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(project.baseRef) ||
      ![1,2,3].includes(project.maxConcurrency) || plan.assignments.length > project.maxConcurrency)) {
    throw invalid('Invalid project Worker plan');
  }
  const candidateSet = new Set(candidates);
  const seen = new Set();
  for (const assignment of plan.assignments) {
    if (!assignment || typeof assignment !== 'object' || Array.isArray(assignment) ||
        Object.keys(assignment).sort().join(',') !== 'host,requested,taskHash,taskId,version,writeDomains' ||
        !candidateSet.has(assignment.taskId) || seen.has(assignment.taskId) || !HOSTS.has(assignment.host) ||
        typeof assignment.requested !== 'string' || !assignment.requested.trim() || assignment.requested.length > 100 ||
        (assignment.host === 'dsh' && assignment.requested !== 'configured') ||
        typeof assignment.version !== 'string' || assignment.version.length > 100 ||
        !Array.isArray(assignment.writeDomains)) throw invalid('Invalid or out-of-snapshot assignment');
    const task = tasks.find(item => item.id === assignment.taskId);
    if (!task || task.role !== 'executor' || !['todo', 'ready'].includes(task.status) || !task.scope.length ||
        !task.scope.every(domain => isSafeDomain(domain) && !/\p{Cc}|^[A-Za-z]:|^~/u.test(domain)) ||
        JSON.stringify(assignment.writeDomains) !== JSON.stringify(task.scope) ||
        assignment.taskHash !== taskFingerprint(task)) {
      throw invalid('Assignment task or write domain changed');
    }
    seen.add(assignment.taskId);
  }
  return true;
}

function runPlanDigest(plan) {
  return hash(plan);
}

export { runPlanDigest };

function authorizationDirectory(root) {
  return path.join(root, '.trellis', 'tmp', 'runtime', 'authorizations');
}

export async function issueRunAuthorization(root, plan, now = Date.now()) {
  const confirmation = randomBytes(32).toString('hex');
  const tokenHash = hash(confirmation);
  const dir = authorizationDirectory(root);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  for (const name of await readdir(dir).catch(() => [])) {
    if (!/^[a-f0-9]{64}\.pending$/.test(name)) continue;
    const stale = path.join(dir, name);
    try {
      const handle = await open(stale, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      let record;
      try {
        const stat = await handle.stat();
        if (!stat.isFile() || stat.size > 4096) continue;
        record = JSON.parse(await handle.readFile('utf8'));
      } finally { await handle.close(); }
      if (Number.isSafeInteger(record.expiresAt) && now >= record.expiresAt) await unlink(stale).catch(() => {});
    } catch { /* Ignore malformed or concurrently consumed authorizations. */ }
  }
  const file = path.join(dir, tokenHash + '.pending');
  const body = JSON.stringify({ version: 1, tokenHash, planHash: runPlanDigest(plan), expiresAt: now + AUTH_TTL_MS });
  const handle = await open(file, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
  try { await handle.writeFile(body); } finally { await handle.close(); }
  return { confirmation, confirmationExpiresAt: now + AUTH_TTL_MS };
}

async function pendingAuthorization(root, confirmation, plan, now) {
  if (typeof confirmation !== 'string' || !/^[a-f0-9]{64}$/.test(confirmation)) {
    throw invalid('Invalid or already used run authorization');
  }
  const tokenHash = hash(confirmation);
  const pending = path.join(authorizationDirectory(root), tokenHash + '.pending');
  let body;
  try {
    const handle = await open(pending, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > 4096) throw invalid('Invalid or already used run authorization');
      body = await handle.readFile('utf8');
    } finally { await handle.close(); }
  } catch (error) {
    if (error.code === 'RUN_PLAN_INVALID') throw error;
    throw invalid('Invalid or already used run authorization');
  }
  let record;
  try { record = JSON.parse(body); } catch { throw invalid('Invalid or already used run authorization'); }
  if (record.version !== 1 || record.tokenHash !== tokenHash || record.planHash !== runPlanDigest(plan) ||
      !Number.isSafeInteger(record.expiresAt) || now >= record.expiresAt) {
    throw invalid('Run authorization expired or no longer matches the plan');
  }
  return { pending, tokenHash };
}

export async function verifyRunAuthorization(root, confirmation, plan, now = Date.now()) {
  await pendingAuthorization(root, confirmation, plan, now);
  return true;
}

export async function consumeRunAuthorization(root, confirmation, plan, now = Date.now()) {
  const { pending, tokenHash } = await pendingAuthorization(root, confirmation, plan, now);
  const consumed = path.join(authorizationDirectory(root), tokenHash + '.consumed');
  // Atomic same-directory rename is the single-use claim. Concurrent replays
  // cannot both move the same pending file.
  try { await rename(pending, consumed); } catch { throw invalid('Invalid or already used run authorization'); }
  await unlink(consumed).catch(() => {});
  return true;
}
