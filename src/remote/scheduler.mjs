import { createHash } from 'node:crypto';
import { applyReceipt } from './board.mjs';
import path from 'node:path';
import { readJson, writeJson } from '../core/util.mjs';
import { withLock } from '../core/lock.mjs';
import { RefusedError } from '../core/errors.mjs';
import { leaseConflicts, leaseStatus } from '../core/lease.mjs';
import { nextAction } from '../core/project.mjs';
import { parseTasks } from '../core/tasks.mjs';
import { headCommit } from '../core/git.mjs';
import { createWorkerTaskPackage, verifyWorkerSubmission } from '../core/remote-worker.mjs';
import { observeLeases, workerFor, boundLease, claimRemoteLease, createRemoteSchedulerState, registerRemoteWorker, remoteAuditEntry, renewRemoteLease, revokeRemoteWorker } from '../core/remote-scheduler.mjs';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const taskHash = ({ id,title,role,status,scope,acceptance,verification,dependsOn,source,parent }) =>
  digest({ id,title,role,status,scope,acceptance,verification,dependsOn,source,parent });
const resultKey = lease => 'result:' + lease.leaseId;
const certificateKey = id => 'certificate:' + id;
const validPin = value => typeof value === 'string' && /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(value);

// Keep certificate changes under the same project lock, revision and rollback
// check as lease admission. Historical pins cannot be enrolled again.
function pinHistory(state,id) {
  const receipt = state.receipts[certificateKey(id)];
  if (!receipt) return [];
  if (!Array.isArray(receipt.value) || !receipt.value.length || !receipt.value.every(validPin) ||
      receipt.digest !== digest(receipt.value)) {
    throw new RefusedError('REMOTE_STATE_INVALID','invalid certificate history');
  }
  return receipt.value;
}
const fileFor = root => path.join(root,'.trellis','remote','scheduler.json');

// The fencing anchor must live outside the project tree and its backup/restore
// domain. compareAndSet must be atomic and durable before returning true. The
// scheduler writes the anchor first so a crash can only fail closed.
export function createRemoteScheduler({ root, projectId, batch = 2, now = () => Date.now(), authenticateWorker, authorizeOperator, fencingStore, verifyCommit, inspectArtifact, verifyExit, verifyEvidence }) {
  if (![1,2,3].includes(batch)) throw new TypeError('Invalid scheduler batch');
  const file = fileFor(root);
  if (!fencingStore || typeof fencingStore.read !== 'function' || typeof fencingStore.compareAndSet !== 'function') {
    throw new RefusedError('REMOTE_FENCING_STORE_UNAVAILABLE','a trusted external monotonic fencing store is required');
  }
  async function readAnchor() {
    const anchor = await fencingStore.read(projectId);
    if (!anchor || anchor.projectId !== projectId || !Number.isSafeInteger(anchor.counter) || anchor.counter < 0 ||
        !Number.isSafeInteger(anchor.revision) || anchor.revision < 0 ||
        !Number.isSafeInteger(anchor.lastObservedAt) || anchor.lastObservedAt < 0) {
      throw new RefusedError('REMOTE_FENCING_STORE_UNAVAILABLE','trusted fencing store has no valid project anchor');
    }
    return structuredClone(anchor);
  }
  async function load() {
    let state;
    try { state = await readJson(file); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      state = createRemoteSchedulerState(projectId);
    }
    if (state.projectId !== projectId) throw new RefusedError('REMOTE_PROJECT_MISMATCH','remote scheduler belongs to another project');
    const anchor = await readAnchor();
    if (anchor.counter !== state.fencingCounter || anchor.lastObservedAt !== state.lastObservedAt || anchor.revision !== state.anchorRevision) {
      throw new RefusedError('REMOTE_COUNTER_ROLLBACK','scheduler state does not match the fencing high-water mark');
    }
    const leaseTokens = Object.values(state.leases ?? {}).map(lease => lease?.fencingToken);
    if (state.schemaVersion !== 1 || !Number.isSafeInteger(state.fencingCounter) || state.fencingCounter < 0 ||
        !Number.isSafeInteger(state.lastObservedAt) || state.lastObservedAt < 0 || !Number.isSafeInteger(state.anchorRevision) || state.anchorRevision < 0 ||
        !state.workers || typeof state.workers !== 'object' || Array.isArray(state.workers) ||
        !state.leases || typeof state.leases !== 'object' || Array.isArray(state.leases) ||
        !state.receipts || typeof state.receipts !== 'object' || Array.isArray(state.receipts) || !Array.isArray(state.audit) ||
        leaseTokens.some(token => !Number.isSafeInteger(token) || token < 1) || leaseTokens.reduce((maximum,token) => Math.max(maximum,token),0) > state.fencingCounter) {
      throw new RefusedError('REMOTE_STATE_INVALID','scheduler state failed validation');
    }
    return state;
  }
  async function invoke(action, actor, details, operation) {
    return withLock(root,async () => {
      const anchor = await readAnchor();
      const state = await load();
      let result, failure;
      try {
        observeLeases(state,now());
        const draft = structuredClone(state);
        result = await operation(draft);
        Object.assign(state,draft);
      } catch (error) { failure = error; }
      const owner = state.leases[details.leaseId];
      const observed = now();
      const auditAt = Number.isSafeInteger(observed) && observed >= state.lastObservedAt ? observed : Math.max(1,state.lastObservedAt);
      remoteAuditEntry(state,{
        action, workerId:actor, outcome:failure ? 'refused' : 'accepted', code:failure?.code ?? null,
        taskId:result?.taskId ?? owner?.taskId ?? details.taskId ?? null, attemptId:result?.attemptId ?? details.attemptId ?? null,
        leaseId:result?.leaseId ?? details.leaseId ?? null,
        fencingToken:Number.isSafeInteger(result?.fencingToken) ? result.fencingToken : Number.isSafeInteger(details.fencingToken) ? details.fencingToken : null, at:auditAt
      });
      if (failure && Number.isSafeInteger(observed) && observed >= state.lastObservedAt) observeLeases(state,observed);
      const nextRevision = anchor.revision + 1;
      if (!Number.isSafeInteger(nextRevision)) throw new RefusedError('REMOTE_COUNTER_CONFLICT','trusted fencing anchor revision is exhausted');
      state.anchorRevision = nextRevision;
      const advanced = await fencingStore.compareAndSet(projectId,anchor,{ projectId,counter:state.fencingCounter,lastObservedAt:state.lastObservedAt,revision:nextRevision });
      if (!advanced) throw new RefusedError('REMOTE_COUNTER_CONFLICT','trusted fencing anchor changed during scheduler operation');
      await writeJson(file,state);
      if (failure) throw failure;
      return result;
    });
  }
  async function workerInput(input, action) {
    if (typeof authenticateWorker !== 'function') throw new RefusedError('REMOTE_AUTH_UNAVAILABLE','trusted Worker authentication is not configured');
    const workerId = await authenticateWorker(input.credential,{ action, projectId });
    if (typeof workerId !== 'string' || !workerId) throw new RefusedError('REMOTE_FORBIDDEN','Worker authentication failed');
    const { credential, ...safe } = input;
    if (safe.workerId !== undefined && safe.workerId !== workerId) throw new RefusedError('REMOTE_FORBIDDEN','request Worker id does not match authenticated identity');
    if (safe.projectId !== undefined && safe.projectId !== projectId) throw new RefusedError('REMOTE_FORBIDDEN','wrong project');
    return structuredClone({ ...safe, workerId });
  }
  async function operatorInput(input) {
    if (typeof authorizeOperator !== 'function') throw new RefusedError('REMOTE_AUTH_UNAVAILABLE','trusted operator authorization is not configured');
    const operatorId = await authorizeOperator(input.credential,{ projectId });
    if (typeof operatorId !== 'string' || !operatorId) throw new RefusedError('REMOTE_FORBIDDEN','operator authorization failed');
    const { credential, ...safe } = input;
    return { safe, operatorId };
  }
  async function currentTask(lease) {
    const { tasks } = await parseTasks(root);
    const task = tasks.find(item => item.id === lease.taskId);
    if (!task || taskHash(task) !== lease.taskHash || await headCommit(root) !== lease.baseRef) {
      throw new RefusedError('REMOTE_TASK_NOT_CANDIDATE','task or baseline changed since allocation');
    }
    return task;
  }
  async function writeBoard(actor, binding) {
    return invoke('result.board',actor,binding,async state => {
      const lease = boundLease(state,binding,'submitted');
      if (lease.board) return structuredClone(lease.board);
      const receipt = state.receipts[resultKey(lease)];
      const result = receipt?.value;
      const { tasks } = await parseTasks(root);
      const task = tasks.find(item => item.id === lease.taskId);
      const matches = task && ['todo','ready','in_progress','done'].includes(task.status) &&
        (['todo','ready'].includes(task.status) ? taskHash(task) === lease.taskHash :
          ['todo','ready'].some(status => taskHash({ ...task,status }) === lease.taskHash));
      if (!result?.verified || receipt.digest !== digest(result) || result.baseRef !== lease.baseRef ||
          !matches || await headCommit(root) !== lease.baseRef ||
          task.dependsOn.some(id => !tasks.some(other => other.id === id && other.status === 'done')) ||
          tasks.some(other => other.parent === task.id && !['done','canceled'].includes(other.status))) {
        throw new RefusedError('REMOTE_BOARD_CONFLICT','receipt, dependencies or pinned baseline changed');
      }
      boundLease(state,result,'submitted');
      if (result.leaseId !== lease.leaseId || result.taskId !== lease.taskId) throw new RefusedError('REMOTE_BOARD_CONFLICT','receipt binding changed');
      lease.board = await applyReceipt(root,task,receipt);
      return structuredClone(lease.board);
    });
  }
  async function confirmedExit(lease) {
    if (typeof verifyExit !== 'function' || await verifyExit(structuredClone(lease)) !== true) {
      throw new RefusedError('REMOTE_EXIT_UNCONFIRMED','independent exit and workspace isolation confirmation required');
    }
  }
  return {
    bindCertificate:async input => {
      const { safe,operatorId } = await operatorInput(input);
      const { workerId,pin,rotate } = safe;
      return invoke(rotate ? 'certificate.rotate' : 'certificate.enroll',operatorId,{},state => {
        const deny = () => { throw new RefusedError('REMOTE_FORBIDDEN','certificate binding refused'); };
        if (typeof workerId !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(workerId) || !validPin(pin) ||
            typeof rotate !== 'boolean' || Object.keys(state.workers).some(id => pinHistory(state,id).includes(pin))) deny();
        const history = pinHistory(state,workerId);
        if (rotate) {
          workerFor(state,workerId,'claim');
          if (!history.length || Object.values(state.leases).some(l => l.workerId === workerId &&
              (['active','frozen'].includes(l.state) || (l.state === 'submitted' && !l.board)))) deny();
        } else {
          if (history.length) deny();
          registerRemoteWorker(state,{ workerId,projects:[projectId],actions:['claim','pull','submit','receipt'] });
        }
        const value = [...history,pin];
        state.receipts[certificateKey(workerId)] = { digest:digest(value),value };
        return { workerId,generation:value.length };
      });
    },
    certificateMatches:async (workerId,pin,action) => withLock(root,async () => {
      const state = await load();
      workerFor(state,workerId,action);
      return validPin(pin) && pinHistory(state,workerId).at(-1) === pin;
    }),
    registerWorker:async input => { const { safe,operatorId } = await operatorInput(input); return invoke('worker.register',operatorId,{},state => registerRemoteWorker(state,safe)); },
    claim:async input => {
      const safe = await workerInput(input,'claim');
      return invoke('lease.claim',safe.workerId,safe,async state => {
        workerFor(state,safe.workerId,'claim');
        const next = await nextAction(root,'executor',{ batch,context:true });
        const { tasks } = await parseTasks(root);
        const task = tasks.find(item => item.id === safe.taskId);
        const offered = next.kind === 'tasks' && !next.needsUser && next.source === 'ready' && next.tasks.some(item => item.id === safe.taskId);
        if (!offered || !task || task.role !== 'executor' || !['todo','ready'].includes(task.status)) {
          throw new RefusedError('REMOTE_TASK_NOT_CANDIDATE','task is not a current executor candidate');
        }
        const requested = Array.isArray(safe.domains) ? [...new Set(safe.domains.map(item => String(item).trim()))].sort() : [];
        const canonical = [...new Set(task.scope)].sort();
        if (JSON.stringify(requested) !== JSON.stringify(canonical)) throw new RefusedError('REMOTE_SCOPE_MISMATCH','requested write domains do not match task scope');
        const conflicts = await leaseConflicts(root,{ taskId:task.id,domains:canonical,includeRemote:false });
        const held = await leaseStatus(root,{ migrate:false });
        if (held.some(lease => lease.taskId === task.id) || conflicts.length) throw new RefusedError('REMOTE_LEASE_CONFLICT','task scope conflicts with a canonical Trellis lease');
        const baseRef = await headCommit(root);
        if (typeof baseRef !== 'string' || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(baseRef)) throw new RefusedError('REMOTE_BASE_REF_UNAVAILABLE','center repository has no immutable base commit');
        return claimRemoteLease(state,{ ...safe,domains:canonical,baseRef,taskHash:taskHash(task) },now());
      });
    },
    renew:async input => { const safe = await workerInput(input,'renew'); return invoke('lease.renew',safe.workerId,safe,state => renewRemoteLease(state,safe,now())); },
    taskPackage:async input => {
      const safe = await workerInput(input,'pull');
      return invoke('lease.pull',safe.workerId,safe,async state => {
        workerFor(state,safe.workerId,'pull');
        const lease = boundLease(state,safe);
        const task = await currentTask(lease);
        observeLeases(state,now());
        boundLease(state,safe);
        return createWorkerTaskPackage({ projectId,task,lease,baseRef:lease.baseRef });
      });
    },
    revoke:async input => { const { safe,operatorId } = await operatorInput(input); return invoke('worker.revoke',operatorId,{},state => revokeRemoteWorker(state,safe,now())); },
    confirmStopped:async input => {
      const { safe,operatorId } = await operatorInput(input);
      return invoke('lease.stop.confirm',operatorId,safe,async state => {
        const lease = boundLease(state,safe,'frozen');
        await confirmedExit(lease);
        observeLeases(state,now());
        lease.state = 'stopped';
        lease.stoppedAt = state.lastObservedAt;
        return structuredClone(lease);
      });
    },
    authorizeCommit:async input => {
      const safe = await workerInput(input,'submit');
      return invoke('lease.submit.authorize',safe.workerId,safe,state => {
        workerFor(state,safe.workerId,'submit');
        boundLease(state,safe);
        throw new RefusedError('REMOTE_RESULT_REQUIRED','commit authorization requires a complete verified Worker result');
      });
    },
    receipt:async input => {
      const safe = await workerInput(input,'receipt');
      return invoke('lease.receipt',safe.workerId,safe,state => {
        workerFor(state,safe.workerId,'receipt');
        const lease = boundLease(state,safe,null);
        return { taskId:lease.taskId, state:lease.state,
          ...(lease.state === 'submitted' ? { board:structuredClone(lease.board ?? null) } : {}),
          result:structuredClone(state.receipts[resultKey(lease)]?.value ?? null) };
      });
    },
    recoverResult:async input => {
      const { safe,operatorId } = await operatorInput(input);
      return writeBoard(operatorId,safe);
    },
    submit:async input => {
      const safe = await workerInput(input,'submit');
      return withLock(root,async () => {
        const accepted = await invoke('lease.submit.verify',safe.workerId,safe,async state => {
          workerFor(state,safe.workerId,'submit');
          const lease = boundLease(state,safe,null);
          const key = resultKey(lease);
          if (state.receipts[key]) throw new RefusedError('REMOTE_SUBMISSION_REPLAY','lease already has a verified submission');
          boundLease(state,safe);
          const task = await currentTask(lease);
          const next = await nextAction(root,'executor',{ batch,context:true });
          if (next.kind !== 'tasks' || next.needsUser || next.source !== 'ready' || !next.tasks.some(item => item.id === task.id)) {
            throw new RefusedError('REMOTE_TASK_NOT_CANDIDATE','the leased task is no longer an eligible candidate');
          }
          const verified = await verifyWorkerSubmission(safe.submission,{ expected:lease,task,verifyCommit,inspectArtifact });
          if (typeof verifyEvidence !== 'function' || await verifyEvidence(structuredClone(verified)) !== true) {
            throw new RefusedError('REMOTE_EVIDENCE_INVALID','center could not verify the evidence');
          }
          await confirmedExit(lease);
          // Validation can span lease expiry, authorization expiry or a checkout change.
          if ((await workerInput(input,'submit')).workerId !== safe.workerId) throw new RefusedError('REMOTE_FORBIDDEN','Worker identity changed');
          await currentTask(lease);
          observeLeases(state,now());
          boundLease(state,safe);
          lease.state = 'submitted';
          lease.submittedAt = state.lastObservedAt;
          const receipt = { ...verified, receivedAt:lease.submittedAt };
          state.receipts[key] = { digest:digest(receipt),value:receipt };
          return structuredClone(receipt);
        });
        await writeBoard('executor:remote-center',accepted);
        return accepted;
      });
    },
    snapshot:() => withLock(root,async () => structuredClone(await load()))
  };
}
