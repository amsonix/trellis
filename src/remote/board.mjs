import { addTaskEvidence, reportTask } from '../core/mutations.mjs';
import { listEvidence, requirePassingEvidence } from '../core/evidence.mjs';
import { leaseStatus } from '../core/lease.mjs';
import { listTaskReports, readTaskReport, saveTaskReport } from '../core/reports.mjs';
import path from 'node:path';
import { readText } from '../core/util.mjs';
import { AUDIT_FILE, STATE_DIR } from '../core/constants.mjs';
import { appendAudit, loadState, saveState } from '../core/store.mjs';
import { RefusedError } from '../core/errors.mjs';
import { parseProvesIds } from '../core/acceptance.mjs';

function conflict() {
  throw new RefusedError('REMOTE_BOARD_CONFLICT','canonical task or handoff records no longer match the accepted receipt');
}

// reportTask writes TASKS, flushes the audit, then checkpoints state.json.
// If the last rename was lost, reconcile from the durable event instead of
// calling reportTask(done) twice. Only repair this exact handoff under lock.
async function reconcileCompletion(root, taskId, by, note) {
  const state = await loadState(root);
  const prior = state.taskNotes?.[taskId];
  if (prior?.state === 'done' && prior.by === by && prior.note === note) return;
  if (prior && (prior.state !== 'in_progress' || prior.by !== by || prior.note !== note)) conflict();
  const log = await readText(path.join(root,STATE_DIR,AUDIT_FILE));
  const durable = log.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
  const matches = durable.filter(event => event.action === 'task.done' && event.actor === by &&
    event.detail?.task === taskId && event.detail.note === note);
  if (matches.length > 1 || state.auditFlushed !== state.audit.length) conflict();
  if (matches.length) {
    // Rebuild the bounded cache from already-flushed events only.
    state.audit = durable.slice(-200);
    state.auditFlushed = state.audit.length;
  } else {
    appendAudit(state,'task.done',by,{ task:taskId,note,recovered:true });
  }
  const event = matches[0] ?? state.audit.at(-1);
  state.taskNotes ??= {};
  state.taskNotes[taskId] = { state:'done',note,by,at:event.at };
  await saveState(root,state);
}

// Called under the project lock, only after the immutable result is durable.
// The lease remains reserved until the scheduler records the canonical IDs.
// Each step uses a stable key so recovery can resume after a partial write.
export async function applyReceipt(root, task, { digest, value }) {
  const { taskId,leaseId,workerId,attemptId,fencingToken,commitRef } = value;
  const by = 'executor:remote-center';
  const key = [leaseId,workerId,attemptId,fencingToken,digest].join(' ');
  const title = 'Remote result ' + leaseId;
  const body = [key,commitRef,JSON.stringify(value.artifacts),JSON.stringify(value.evidence),'',value.report].join('\n');
  if ((await leaseStatus(root,{ migrate:false })).some(item => item.taskId === taskId)) conflict();
  const reports = (await listTaskReports(root,{ taskId,includeSuperseded:true })).filter(item => item.title === title);
  let report = reports[0];
  if (reports.length > 1 || (report && (report.by !== by || report.supersededBy || (await readTaskReport(root,report.id)).text !== body))) conflict();
  const records = await listEvidence(root,taskId);
  if (records.some(item => !item.retracted && item.verdict === 'fail' && (!item.commit || item.commit === value.baseRef))) conflict();
  if (task.status === 'done' && !report) conflict();
  if (['todo','ready'].includes(task.status)) await reportTask(root,taskId,{ state:'in_progress',by,note:key });
  report ??= await saveTaskReport(root,{ taskId,actor:by,title,text:body });
  const evidenceIds = [];
  for (const [index,item] of value.evidence.entries()) {
    const note = key + ' ' + report.id + ' item ' + index;
    const proves = parseProvesIds(item.proves).join(',') || null;
    const matches = records.filter(entry => entry.note === note);
    let entry = matches[0];
    if (matches.length > 1 || (entry && (entry.retracted || entry.producedBy !== by || entry.proves !== proves ||
        entry.verdict !== 'pass' || entry.kind !== item.kind || entry.uri !== report.path || entry.commit !== value.baseRef))) conflict();
    if (!entry && task.status === 'done') conflict();
    // The center records the checked manifest as asserted evidence. A Worker
    // cannot supply a shell command, a local URI, a reviewer or a gate vote.
    entry ??= await addTaskEvidence(root,{ taskId,kind:item.kind,uri:report.path,verdict:'pass',by,proves,note });
    evidenceIds.push(entry.id);
  }
  await requirePassingEvidence(root,taskId);
  if (task.status === 'done') await reconcileCompletion(root,taskId,by,key);
  else await reportTask(root,taskId,{ state:'done',by,note:key });
  return { reportId:report.id,evidenceIds };
}
