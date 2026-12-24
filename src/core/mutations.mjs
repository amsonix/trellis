/**
 * Locked entry points for every command that mutates the ledger.
 *
 * The core modules stay pure and lock-free; this module is what the CLI, the
 * MCP server and the public package surface call. Each wrapper takes the
 * project root first, exactly like the function it wraps.
 */
import { withLock } from './lock.mjs';
import { addRecord as addRecordUnlocked, resolveRecord as resolveRecordUnlocked } from './records.mjs';
import {
  claimTask as claimTaskUnlocked,
  startTask as startTaskUnlocked,
  reportTask as reportTaskUnlocked,
  addTask as addTaskUnlocked,
  addTasks as addTasksUnlocked,
  registerProposal as registerProposalUnlocked,
  askTask as askTaskUnlocked,
  answerTask as answerTaskUnlocked,
  applyTaskScope as applyTaskScopeUnlocked,
  recoverTask as recoverTaskUnlocked,
  cancelTask as cancelTaskUnlocked,
  finishTask as finishTaskUnlocked,
  editTask as editTaskUnlocked,
  reapLeases as reapLeasesUnlocked,
  addTaskEvidence as addTaskEvidenceUnlocked,
  reindex as reindexUnlocked,
  approveGate as approveGateUnlocked,
  waiveGate as waiveGateUnlocked
} from './project.mjs';
import { addEvidence as addEvidenceUnlocked, retractEvidence as retractEvidenceUnlocked } from './evidence.mjs';
import { acquireLease as acquireLeaseUnlocked, heartbeatLease as heartbeatLeaseUnlocked, releaseLease as releaseLeaseUnlocked } from './lease.mjs';
import { compact as compactUnlocked } from './compact.mjs';
import { addChange as addChangeUnlocked, archiveChange as archiveChangeUnlocked } from './changes.mjs';
import { openIntegration as openIntegrationUnlocked, closeIntegration as closeIntegrationUnlocked } from './integrations.mjs';
import { addTrustedKey as addTrustedKeyUnlocked } from './signing.mjs';

const locked = (fn) => (root, ...args) => withLock(root, () => fn(root, ...args));

export const claimTask = locked(claimTaskUnlocked);
export const startTask = locked(startTaskUnlocked);
export const reportTask = locked(reportTaskUnlocked);
export const addTask = locked(addTaskUnlocked);
export const addRecord = locked(addRecordUnlocked);
export const resolveRecord = locked(resolveRecordUnlocked);
export const addTasks = locked(addTasksUnlocked);
export const registerProposal = locked(registerProposalUnlocked);
export const askTask = locked(askTaskUnlocked);
export const answerTask = locked(answerTaskUnlocked);
export const applyTaskScope = locked(applyTaskScopeUnlocked);
export const recoverTask = locked(recoverTaskUnlocked);
export const cancelTask = locked(cancelTaskUnlocked);
export const finishTask = locked(finishTaskUnlocked);
export const editTask = locked(editTaskUnlocked);
export const reapLeases = locked(reapLeasesUnlocked);
export const addTaskEvidence = locked(addTaskEvidenceUnlocked);
export const reindex = locked(reindexUnlocked);
export const approveGate = locked(approveGateUnlocked);
export const waiveGate = locked(waiveGateUnlocked);
export const retractEvidence = locked(retractEvidenceUnlocked);
export const releaseLease = locked(releaseLeaseUnlocked);
export const addEvidence = locked(addEvidenceUnlocked);
export const acquireLease = locked(acquireLeaseUnlocked);
export const heartbeatLease = locked(heartbeatLeaseUnlocked);
export const compact = locked(compactUnlocked);
export const addChange = locked(addChangeUnlocked);
export const archiveChange = locked(archiveChangeUnlocked);
export const openIntegration = locked(openIntegrationUnlocked);
export const closeIntegration = locked(closeIntegrationUnlocked);
export const addTrustedKey = locked(addTrustedKeyUnlocked);
