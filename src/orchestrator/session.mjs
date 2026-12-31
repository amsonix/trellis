import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { hasBlocking } from '../core/checks.mjs';
import { evidencePreview, inspectTaskEvidence } from '../core/evidence.mjs';
import { readTaskReport } from '../core/reports.mjs';
import { isTaskId, parseTasks } from '../core/tasks.mjs';
import { fileSha256, sha256 } from '../core/util.mjs';
import { createOrchestratorControl } from './control.mjs';
import { executionRoutes } from './plan.mjs';
import { planGoal } from './planner.mjs';
import { plannerSnapshot } from './snapshot.mjs';

const blocked = reason => ({ kind: 'blocked', reason });
const runIdPattern = /^run-[a-f0-9]{16}$/;
const execFileAsync = promisify(execFile);
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const notice = '确认后将启动本机宿主，可能向提供方发送项目数据并产生费用。每项任务使用所示提交的独立工作树，不含未提交变更。模型配置仍需提供方回执核实。';

// Keep only correlated, printable fields from an operator's redacted export.
// The CLI cannot authenticate a provider or establish complete turn coverage.
function receiptsFor(rows, attempt) {
  if (!attempt || !Array.isArray(rows)) return [];
  const { host, taskId, runId, attemptId } = attempt;
  const printable = host === 'codex' ? /^gpt-6\.3-astra(?:-\d{4}-\d{2}-\d{2})?$/
    : /^(?:hunyuan[/-])?hy4(?:\.1)?-flash(?:-\d{8}|-\d{4}-\d{2}-\d{2})?$/;
  const refs = new Set(), receipts = [];
  for (const row of rows) {
    if (row?.runId !== runId || row.taskId !== taskId || row.host !== host || row.attemptRef !== sha256(attemptId)) continue;
    const { responseRef, modelSha256, reportedModel, source, effort } = row;
    if (!digest(responseRef) || refs.has(responseRef) || !digest(modelSha256) ||
        !['responses', 'chat.completions'].includes(source) ||
        (reportedModel != null && (typeof reportedModel !== 'string' || sha256(reportedModel) !== modelSha256))) return [];
    refs.add(responseRef);
    receipts.push({ source, responseRef, modelSha256,
      reportedModel: printable.test(reportedModel) ? reportedModel : null,
      effort: ['low', 'medium', 'high', 'xhigh'].includes(effort) ? effort : null, verified: false });
  }
  return receipts;
}

// Query-time checks are read-only. A historical process exit cannot keep a
// missing report, retracted record or changed verification log valid.
async function handoff(root, attempt) {
  if (!attempt) return { handoff: 'pending', reportId: null, evidenceIds: [] };
  const { taskId, actor, reportId, evidenceIds = [] } = attempt;
  const result = { handoff: 'incomplete', reportId: null, evidenceIds: [] };
  if (attempt.phase !== 'completed' || !/^RP-\d+$/.test(reportId)) return result;
  try {
    const report = await readTaskReport(root, reportId);
    if (report.taskId !== taskId || report.by !== actor || report.supersededBy || !report.text.trim()) return result;
    result.reportId = reportId;
    const { tasks, error } = await parseTasks(root);
    const task = tasks.find(row => row.id === taskId);
    if (error || task?.status !== 'done') return result;
    const { checks, items } = await inspectTaskEvidence(root, taskId, { task, preview: evidencePreview(root) });
    const valid = items.filter(item => item.producedBy === actor && item.verdict === 'pass' &&
      /^EV-[a-z0-9]+-[a-z0-9]+$/.test(item.id) && evidenceIds.includes(item.id));
    result.evidenceIds = valid.map(item => item.id);
    if (hasBlocking(checks) || valid.length !== evidenceIds.length) return result;
    const proof = valid.find(item => item.verificationLevel === 'machine' && item.exitCode === 0 &&
      item.command?.startsWith('cd .trellis/worktrees/' + taskId + ' && ') &&
      /^\.trellis\/logs\/T-[a-f0-9]+-[\dTZ-]+\.log$/.test(item.uri));
    if (proof && digest(proof.sha256) && await fileSha256(join(root, proof.uri)) === proof.sha256) result.handoff = 'complete';
  } catch { /* Do not return raw ledger errors, paths or report contents. */ }
  return result;
}

// The center serializes changes to the single pending review across its CLI
// and panel. Neither the review nor any result is passed into the planner.
export function createProjectSession({ root, worker, routes = Object.values(executionRoutes), readRoute, readReceipts, planner }) {
  const settings = { limits: { maxConcurrency: worker.maxConcurrency, maxRounds: 4, timeoutMs: 120000 }, routes };
  const control = createOrchestratorControl({ root, worker, settings, readRoute });
  const history = new Map();
  let current;

  async function propose(goal) {
    const snapshot = await plannerSnapshot(root, settings.limits);
    if (snapshot.kind !== 'ready') return snapshot;
    // Do not silently expand an explicit headcount to the whole batch.
    const count = /^(?:请)?安排\s*([一二两三123])\s*个\s*Agent\s*并行处理高优先级(?:的)?任务[。！!]?$/iu.exec(goal);
    if (count) {
      const requested = ({ 一: 1, 二: 2, 两: 2, 三: 3 })[count[1]] ?? Number(count[1]);
      if (snapshot.input.candidates.filter(row => row.priority === 'high').length !== requested) {
        return { kind: 'clarify', reason: '高优先级候选数与指定人数不一致，请指定任务编号。' };
      }
    }
    const proposal = await planGoal(count ? '处理高优先级任务' : goal, snapshot, count ? undefined : planner);
    if (proposal.kind === 'answer') return { ...proposal, candidates: snapshot.input.candidates };
    if (proposal.kind !== 'plan') return proposal;
    const review = await control.preview(proposal);
    if (review.kind !== 'preview') return review;
    const warning = typeof readRoute === 'function' ? notice : '当前只能预览。自然语言启动需在中心启动时提供 --routes 文件。';
    return { ...review, reason: proposal.reason, notice: warning, confirmCommand: '确认执行 ' + review.nonce };
  }

  // Runtime retains the latest result. Save a bounded session view before
  // another preview can replace it. The board still owns all actual evidence.
  async function remember() {
    const state = await control.status();
    if (state.runId && state.result?.runId === state.runId) {
      history.set(state.runId, { state, plan: current?.runId === state.runId ? current.plan : undefined });
      if (history.size > 32) history.delete(history.keys().next().value);
    }
    return state;
  }

  async function confirm(review, nonce) {
    if (!review || review.kind !== 'preview' || nonce !== review.nonce) return blocked('CONFIRMATION_REQUIRED');
    await remember();
    const started = await control.start({ nonce, previewDigest: review.plan.previewDigest, confirm: true });
    if (started.runId) current = { runId: started.runId, plan: review.plan };
    return started;
  }

  async function interrupt(action, id) {
    const runId = id ?? current?.runId;
    if (!runId) return blocked('INVALID_RUN');
    return action === '暂停派发' ? control.pause(runId) : control.cancel(runId);
  }

  async function result(id, taskId) {
    if (id && isTaskId(id) && !taskId) { taskId = id; id = undefined; }
    if ((id && !runIdPattern.test(id)) || (taskId && !isTaskId(taskId))) return blocked('INVALID_QUERY');
    const live = await remember();
    if (live.phase === 'unknown' && !live.runId) return blocked('STOP_UNCONFIRMED');
    const runId = id ?? live.runId ?? current?.runId;
    const record = history.get(runId);
    const state = runId === live.runId ? live : record?.state;
    if (!runId || !state) return blocked('RUN_NOT_FOUND');
    const plan = current?.runId === runId ? current.plan : record?.plan;
    const ids = state.tasks.filter(value => !taskId || taskId === value);
    if (!ids.length) return blocked('TASK_NOT_IN_RUN');
    let rows;
    try { rows = await readReceipts?.(runId); } catch { rows = []; }
    const tasks = await Promise.all(ids.map(async taskId => {
      const attempt = state.result?.attempts?.find(a => a.taskId === taskId && a.runId === runId);
      const assignment = plan?.assignments.find(a => a.taskId === taskId);
      const requested = assignment && { host: assignment.host, provider: assignment.provider,
        model: assignment.model, effort: assignment.effort };
      const receipts = receiptsFor(rows, attempt);
      const refs = await handoff(root, attempt);
      const reason = attempt?.code ?? (refs.handoff === 'incomplete' ? 'HANDOFF_INCOMPLETE' :
        state.result && !attempt ? 'NOT_DISPATCHED' : null);
      return { taskId, attemptRef: attempt ? sha256(attempt.attemptId) : null, phase: attempt?.phase ?? state.phase,
        reason, ...refs, requested: requested ?? null, receipts,
        receiptStatus: receipts.length ? 'unverified' : 'missing', verified: false };
    }));
    return { kind: 'result', runId, phase: state.phase, needsUser: state.phase === 'unknown' || !!state.result?.needsUser,
      reason: state.reason ?? tasks.find(t => t.reason)?.reason ?? (state.result?.needsUser ? 'NEEDS_USER' : null),
      tasks, notice: '进程状态、交接证据与模型回执分别核对。实际模型未经独立核实。' };
  }

  async function review(id, taskId) {
    if (typeof id !== 'string' || !runIdPattern.test(id) || !isTaskId(taskId)) return blocked('INVALID_QUERY');
    const resultView = await result(id, taskId);
    if (resultView.kind !== 'result') return resultView;
    const { tasks, error } = await parseTasks(root);
    const task = tasks.find(row => row.id === taskId);
    if (error || !task) return blocked('TASK_NOT_FOUND');
    let diff = '';
    try {
      const safeScope = task.scope.filter(value => typeof value === 'string' && value &&
        !value.startsWith('/') && !value.split(/[\\/]/u).includes('..') && !/[\p{Cc}]/u.test(value));
      if (safeScope.length) {
        const output = await execFileAsync('git',['diff','--no-ext-diff','--unified=2','--',...safeScope],
          { cwd:root, timeout:3000, maxBuffer:64 * 1024, windowsHide:true });
        diff = String(output.stdout || '').slice(0,12000);
        const status = await execFileAsync('git',['status','--porcelain','-z','--untracked-files=all','--',...safeScope],
          { cwd:root, timeout:3000, maxBuffer:64 * 1024, windowsHide:true });
        const untracked = String(status.stdout || '').split('\0').filter(row => row.startsWith('?? '))
          .map(row => row.slice(3)).filter(value => value && !value.startsWith('/') &&
            !value.split(/[\\/]/u).includes('..') && !/[\p{Cc}]/u.test(value)).slice(0,20);
        for (const file of untracked) {
          const change = await execFileAsync('git',['diff','--no-index','--no-ext-diff','--unified=2','--','/dev/null',file],
            { cwd:root, timeout:3000, maxBuffer:64 * 1024, windowsHide:true }).catch(error => error);
          const text = String(change.stdout || '');
          if (text) diff = (diff + '\n' + text).slice(0,12000);
          if (diff.length >= 12000) break;
        }
      }
    } catch { diff = ''; }
    let evidence = [];
    try {
      const inspected = await inspectTaskEvidence(root,taskId,{ task, preview:evidencePreview(root) });
      evidence = inspected.items.slice(0,40).map(item => ({
        id:item.id, verdict:item.verdict, verificationLevel:item.verificationLevel,
        exitCode:Number.isInteger(item.exitCode) ? item.exitCode : null, proves:Array.isArray(item.proves) ? item.proves.slice(0,12) : []
      }));
    } catch { evidence = []; }
    return { kind:'review',runId:id,taskId,baseline:'当前项目工作树相对 HEAD 的任务作用域差异',diff,
      diffTruncated:diff.length >= 12000,evidence,verified:evidence.some(item => item.verdict === 'pass' && item.verificationLevel === 'independent'),
      crossHostStatus:'unverified',
      notice:'差异是本机只读视图，不证明该内容由此 run 产生。证据状态按记录显示，未核实回执和退出状态不会自动视为通过。' };
  }

  return { propose, confirm, interrupt, result, review, remember };
}
