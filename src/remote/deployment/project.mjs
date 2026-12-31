import { randomBytes } from 'node:crypto';
import { lstat,open,realpath,unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { assertCanonicalBoard } from '../../core/canonical.mjs';
import { consoleView } from '../../core/console-view.mjs';
import { createProjectSession } from '../../orchestrator/session.mjs';
import { startProjectWorker } from '../../runtime/project-worker.mjs';
import { startClusterPanel } from '../panel.mjs';
import { requireValid } from './config.mjs';

// This listener has no remote API, sample jobs or credentials for another
// project. The Runtime owns admission, model invocation and audit records.
export async function startProjectCenter(directory,maxConcurrency = 3,options = {}) {
  const root = await realpath(directory);
  const board = join(root,'.trellis');
  requireValid((await lstat(board)).isDirectory() && (await lstat(join(board,'state.json'))).isFile());
  await assertCanonicalBoard(root);
  const marker = join(board,'project-worker.lock');
  await (await open(marker,'wx',0o600)).close();
  let runtime,panel,session,approval,busy = false;
  async function agentMessage(text) {
    return exclusive(async () => {
      approval = null;
      const reply = await session.propose(text);
      if (reply.kind === 'preview') approval = { source:'agent', review:reply };
      return reply;
    });
  }
  async function agentConfirm(nonce) {
    return exclusive(async () => {
      const ticket = approval;
      approval = null;
      requireValid(ticket?.source === 'agent');
      return session.confirm(ticket.review, nonce);
    });
  }
  async function agentResult(runId, taskId) {
    return session.result(runId, taskId);
  }
  async function agentReview(runId, taskId) {
    return session.review(runId, taskId);
  }
  async function agentFeedback({ runId, taskId, path, line, comment }) {
    return exclusive(async () => {
      approval = null;
      const target = path ? '\n文件 ' + path + (Number.isInteger(line) ? ':' + line : '') : '';
      const reply = await session.propose('请复核运行 ' + runId + ' 中任务 ' + taskId + ' 的变更反馈。' + target + '\n反馈：' + comment);
      if (reply.kind === 'preview') approval = { source:'agent', review:reply };
      return reply;
    });
  }
  async function snapshot() {
    const { phase,runId,tasks,candidates,result } = await runtime.status();
    const active = ['starting','running','pausing','canceling','unknown'].includes(phase);
    const rows = (await consoleView(root)).tasks;
    const selected = rows.filter(t => tasks.includes(t.id) || (!active && candidates.includes(t.id)));
    return { mode:'project',runtime:{ phase,runId },workers:[{ workerId:'local',online:phase !== 'unknown',
      load:active ? tasks.length : 0,capacity:maxConcurrency,capabilities:['codex','dsh'] }],
      tasks:selected.map(({id:taskId,title}) => {
        const attempt = result?.attempts?.find(item => item.taskId === taskId);
        const assigned = tasks.includes(taskId) && (active || !!runId);
        let status = candidates.includes(taskId) ? 'ready' : 'waiting';
        if (assigned) {
          if (phase === 'unknown') status = 'frozen';
          else if (active) status = 'running';
          else status = attempt?.phase === 'completed' ? 'done' : 'failed';
        }
        return { taskId,title,status,workerId:assigned ? 'local' : null,
          reportId:attempt?.reportId ?? null,evidenceIds:attempt?.evidenceIds ?? [] };
      }) };
  }
  // One pending approval across the panel, legacy CLI and goal dialogue.
  // Reject overlapping commands instead of queuing consent for a later plan.
  async function exclusive(operation) {
    requireValid(!busy);
    busy = true;
    try { return await operation(); }
    finally { busy = false; }
  }
  async function manualPreview(payload,source) {
    approval = null;
    await session.remember();
    const plan = await runtime.request('preview',payload);
    approval = { source,confirmation:plan.confirmation,expires:Date.now()+60000 };
    return plan;
  }
  function panelRequest(action,payload) {
    return exclusive(async () => {
      if (action === 'preview') return manualPreview(payload,'panel');
      if (action === 'start') {
        requireValid(approval?.source === 'panel' && approval.confirmation === payload.confirmation);
        approval = null;
      }
      return runtime.request(action,payload);
    });
  }
  async function handle(input) {
    const line = input.trim();
    requireValid(line && line.length <= 2000 && !/[\p{Cc}\p{Cf}]/u.test(line));
    const [action,value,rounds,timeout,...extra] = line.split(/\s+/);
    const phrase = line.replace(/[。！!]$/u,'');
    if (action === 'status') {
      requireValid(!value);
      return snapshot();
    }
    if (['查看结果','查看执行结果','查看执行结果和模型回执'].includes(phrase)) return session.result();
    if (['result','结果','查看结果','查看执行结果'].includes(action)) {
      requireValid(!timeout);
      return session.result(value,rounds);
    }
    if (phrase === '暂停派发，等待当前任务完成') return session.interrupt('暂停派发');
    if (['暂停派发','取消运行'].includes(phrase)) return session.interrupt(phrase);
    if (['暂停派发','取消运行'].includes(action)) {
      requireValid(!rounds);
      return session.interrupt(action,value);
    }
    if (['pause','cancel'].includes(action)) {
      requireValid(value && !rounds);
      return runtime.request(action,{ runId:value });
    }
    const ticket = approval;
    approval = null;
    if (action === 'preview') {
      requireValid(value && !extra.length);
      const plan = await manualPreview({ assign:value,maxRounds:rounds,timeoutMs:timeout },'cli');
      const { assignments,project,maxRounds,timeoutMs,notice,planDigest } = plan;
      const nonce = approval.nonce = randomBytes(16).toString('hex');
      return { assignments,project,maxRounds,timeoutMs,notice,planDigest,nonce };
    }
    if (action === 'start') {
      requireValid(ticket?.source === 'cli' && ticket.nonce === value && ticket.expires > Date.now() && rounds === 'confirm' && !timeout);
      return runtime.request(action,{ confirmation:ticket.confirmation });
    }
    if (action === '确认执行' || action === 'confirm') {
      return session.confirm(ticket?.review,rounds ? null : value);
    }
    if (ticket?.source === 'goal' && /^(?:确认(?:这次执行)?|授权|同意|批准|继续|开始)$/u.test(phrase)) {
      approval = ticket;
      return { kind:'clarify',reason:'普通对话不会启动任务。核对计划后，请输入预览中的完整 confirmCommand。' };
    }
    requireValid(!['assign','register','accept','revoke','quit'].includes(action));
    const reply = await session.propose(line);
    if (reply.kind === 'preview') approval = { source:'goal',review:{ kind:reply.kind,nonce:reply.nonce,plan:reply.plan } };
    return reply;
  }
  const command = line => exclusive(() => handle(line));
  async function close() {
    await panel?.close();
    await runtime?.close();
    await unlink(marker);
  }
  try {
    runtime = await startProjectWorker({ root,maxConcurrency });
    session = createProjectSession({ ...options,root,worker:runtime });
    panel = await startClusterPanel({ snapshot,agent:{ message:agentMessage, confirm:agentConfirm, result:agentResult, review:agentReview, feedback:agentFeedback },runtime:{ request:panelRequest } });
    return { url:panel.url,mode:'project',port:null,outstanding:[],command,close };
  } catch (error) { await close(); throw error; }
}
