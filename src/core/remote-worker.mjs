import { createHash } from 'node:crypto';
import { parseAcceptanceCriteria, parseProvesIds } from './acceptance.mjs';
import { RefusedError, UsageError } from './errors.mjs';
import { EVIDENCE_KINDS } from './constants.mjs';
import { isSafeDomain } from './util.mjs';

const sha256 = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const clone = value => structuredClone(value);
const refuse = (code, message) => { throw new RefusedError(code, message); };

function safeRelativePath(value) {
  if (typeof value !== 'string' || !value || value.length > 512 || value.includes('\\') || value.startsWith('/') || /^[A-Za-z]:/.test(value)) return false;
  const parts = value.split('/');
  return parts.every(part => part && part !== '.' && part !== '..' && !/[\p{Cc}:]|[. ]$/u.test(part) && !/^\.(git|trellis)$/i.test(part));
}

export function createWorkerTaskPackage({ projectId, task, lease, baseRef }) {
  if (typeof projectId !== 'string' || !projectId || !task || !/^T-[0-9]+$/.test(task.id) ||
      !lease || lease.projectId !== projectId || lease.taskId !== task.id || !lease.workerId || !lease.attemptId ||
      !lease.leaseId || !Number.isSafeInteger(lease.fencingToken) || lease.fencingToken < 1 ||
      typeof baseRef !== 'string' || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(baseRef)) {
    throw new UsageError('invalid Worker task package input');
  }
  const scope = [...new Set(task.scope ?? [])];
  if (!scope.length || scope.some(domain => !isSafeDomain(domain) || !safeRelativePath(domain))) {
    throw new RefusedError('REMOTE_SCOPE_INVALID', 'task scope cannot expose the center ledger');
  }
  const body = {
    protocolVersion: 1, projectId, taskId: task.id, attemptId: lease.attemptId,
    lease: { leaseId: lease.leaseId, workerId: lease.workerId, fencingToken: lease.fencingToken, expiresAt: lease.expiresAt },
    baseRef, task: { title: task.title, acceptance: task.acceptance, verification: task.verification, scope }
  };
  return { ...body, packageHash: sha256(body) };
}

export function verifyWorkerTaskPackage(taskPackage) {
  if (!taskPackage || typeof taskPackage !== 'object' || Array.isArray(taskPackage)) refuse('REMOTE_PACKAGE_INVALID', 'task package is malformed');
  const { packageHash, ...body } = taskPackage;
  const { lease, task } = body;
  const validId = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(value);
  if (Object.keys(body).length !== 7 || sha256(body) !== packageHash || body.protocolVersion !== 1 ||
      !validId(body.projectId) || !validId(body.attemptId) || !/^T-[0-9]+$/.test(body.taskId ?? '') ||
      !lease || Object.keys(lease).length !== 4 || !validId(lease.workerId) || !validId(lease.leaseId) ||
      !Number.isSafeInteger(lease.fencingToken) || lease.fencingToken < 1 || !Number.isSafeInteger(lease.expiresAt) || lease.expiresAt < 1 ||
      !task || Object.keys(task).length !== 4 || ![task.title,task.acceptance,task.verification].every(value => typeof value === 'string') ||
      !Array.isArray(task.scope) || !task.scope.length || task.scope.some(domain => !isSafeDomain(domain) || !safeRelativePath(domain)) ||
      typeof body.baseRef !== 'string' || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(body.baseRef)) {
    refuse('REMOTE_PACKAGE_INVALID', 'task package failed integrity or isolation checks');
  }
  return clone(body);
}

export async function verifyWorkerSubmission(submission, { expected, task, verifyCommit, inspectArtifact }) {
  if (!submission || typeof submission !== 'object' || Array.isArray(submission)) refuse('REMOTE_RESULT_INVALID', 'Worker result is malformed');
  const fields = ['projectId','taskId','workerId','attemptId','leaseId','fencingToken','baseRef','commitRef','report','evidence','artifacts'];
  if (Object.keys(submission).length !== fields.length || fields.some(key => !Object.hasOwn(submission, key))) refuse('REMOTE_RESULT_INVALID', 'Worker result is incomplete');
  for (const key of ['projectId','taskId','workerId','attemptId','leaseId','fencingToken','baseRef']) {
    if (submission[key] !== expected[key]) refuse('REMOTE_RESULT_BINDING_MISMATCH', `Worker result ${key} does not match the active attempt`);
  }
  if (typeof submission.commitRef !== 'string' || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(submission.commitRef) || submission.commitRef === submission.baseRef.toLowerCase()) refuse('REMOTE_COMMIT_REF_INVALID', 'Worker result needs a distinct immutable commit ref');
  if (typeof submission.report !== 'string' || !submission.report.trim() || submission.report.length > 100_000) refuse('REMOTE_REPORT_REQUIRED', 'Worker result needs a non-empty bounded report');
  if (!Array.isArray(submission.artifacts) || !submission.artifacts.length || submission.artifacts.length > 256 || !Array.isArray(submission.evidence) || submission.evidence.length > 256) refuse('REMOTE_ARTIFACTS_REQUIRED', 'Worker result needs artifact and evidence manifests');
  const domains = expected.domains ?? task.scope;
  const paths = new Set();
  for (const artifact of submission.artifacts) {
    if (!artifact || Object.keys(artifact).length !== 3 || artifact.size > 8 * 1024 * 1024 || typeof artifact.sha256 !== 'string' || !safeRelativePath(artifact.path) || paths.has(artifact.path) || !Number.isSafeInteger(artifact.size) || artifact.size < 0 ||
        !/^[0-9a-f]{64}$/i.test(artifact.sha256 ?? '') || !domains.some(domain => artifact.path === domain || artifact.path.startsWith(`${domain}/`))) {
      refuse('REMOTE_ARTIFACT_INVALID', 'artifact path, size, digest or task scope is invalid');
    }
    paths.add(artifact.path);
    if (typeof inspectArtifact !== 'function' || await inspectArtifact(clone(artifact), submission.commitRef) !== true) refuse('REMOTE_ARTIFACT_UNVERIFIED', `artifact could not be verified: ${artifact.path}`);
  }
  if (typeof verifyCommit !== 'function' || await verifyCommit(submission.commitRef, submission.baseRef, clone(domains), [...paths]) !== true) refuse('REMOTE_COMMIT_UNVERIFIED', 'commit is missing, forged or outside the granted write scope');
  const criteria = parseAcceptanceCriteria(task.acceptance);
  const known = new Set(criteria.items.map(item => item.id));
  const proved = new Set();
  for (const item of submission.evidence) {
    if (!item || Object.keys(item).length !== 5 || item.taskId !== expected.taskId || item.verdict !== 'pass' ||
        (item.uri !== submission.commitRef && !paths.has(item.uri)) || !EVIDENCE_KINDS.includes(item.kind) || item.kind === 'approval' ||
        typeof item.proves !== 'string' || item.proves.length > 500) refuse('REMOTE_EVIDENCE_INVALID', 'invalid evidence or unbound reference');
    const ids = parseProvesIds(item.proves);
    if (criteria.explicit ? ids.length !== item.proves.split(',').length || ids.some(id => !known.has(id)) : item.proves !== '') {
      refuse('REMOTE_EVIDENCE_INVALID','unknown criterion');
    }
    for (const id of ids) proved.add(id);
  }
  if (!submission.evidence.length || criteria.error || criteria.items.some(item => !proved.has(item.id))) refuse('REMOTE_EVIDENCE_INCOMPLETE', 'Worker evidence does not prove every acceptance criterion');
  return { projectId:expected.projectId, taskId:expected.taskId, workerId:expected.workerId, attemptId:expected.attemptId, leaseId:expected.leaseId, fencingToken:expected.fencingToken, baseRef:submission.baseRef, commitRef:submission.commitRef, report:submission.report.trim(), artifacts:clone(submission.artifacts), evidence:clone(submission.evidence), verified:true };
}
