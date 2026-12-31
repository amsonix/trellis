import { createHash } from 'node:crypto';
import { access, constants, lstat, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stripVTControlCharacters } from 'node:util';
import { UsageError, RefusedError, UnavailableError } from '../core/errors.mjs';
import { isTaskId, parseTasks } from '../core/tasks.mjs';
import { leaseConflicts, leaseStatus } from '../core/lease.mjs';
import { appendAudit, loadState, saveState } from '../core/store.mjs';
import { withLock } from '../core/lock.mjs';
import { isSafeDomain } from '../core/util.mjs';
import { coordinate, runtimeNext } from './coordinator.mjs';
import { codexAdapter } from './codex.mjs';
import { dshAdapter } from './dsh.mjs';
import { projectPlan, prepareWorktrees } from './worktrees.mjs';
import { createRunPlan, runPlanDigest, verifyRunAuthorization, consumeRunAuthorization, issueRunAuthorization } from './plan.mjs';

const adapters = { codex: codexAdapter, dsh: dshAdapter };
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function limit(value, fallback, max) {
  if (value === undefined) return fallback;
  if (!/^[1-9][0-9]*$/.test(value) || Number(value) > max) throw new UsageError('Invalid runtime limit');
  return Number(value);
}
function validModelId(model) {
  if (!model || model.length > 100) return false;
  const parts = model.split('/');
  return parts.length <= 2 && parts.every(part =>
    /^[a-z0-9][a-z0-9._-]*$/i.test(part) && !/^sk-/i.test(part));
}

function assignmentsFor(value, tasks) {
  if (value === undefined) return [];
  const seen = new Set();
  const entries = value.split(',');
  if (entries.length > 64) throw new UsageError('At most 64 assignments per run');
  return entries.map(entry => {
    const [taskId, host, model, ...extra] = entry.split(':');
    if (!isTaskId(taskId) || seen.has(taskId) || !Object.hasOwn(adapters,host) || extra.length ||
        !validModelId(model) ||
        (host === 'dsh' && model !== 'configured')) {
      throw new UsageError('Use unique T-ID:codex:model or T-ID:dsh:configured assignments');
    }
    const task = tasks.find(t => t.id === taskId);
    // Only expose safe fields to the audit. createRunPlan checks current eligibility.
    if (!task || !task.scope.length || !task.scope.every(domain => isSafeDomain(domain) &&
          !/\p{Cc}|^[A-Za-z]:|^~/u.test(domain))) throw new UsageError('Invalid assignment target');
    seen.add(taskId);
    return { taskId, host, model };
  });
}

// Locate trusted PATH entries without running even a version probe at preview.
// Package metadata is advisory and never counts as a model receipt.
async function locate(host) {
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue;
    const file = path.join(dir, process.platform === 'win32' ? host + '.exe' : host);
    try {
      await access(file,constants.X_OK);
      const target = await realpath(file);
      let folder = path.dirname(target);
      for (let level = 0; level < 3; level++, folder = path.dirname(folder)) {
        try {
          const pkg = JSON.parse(await readFile(path.join(folder,'package.json'),'utf8'));
          if (typeof pkg.name === 'string' && pkg.name.split('/').at(-1) === host &&
              typeof pkg.version === 'string' && /^\d+\.\d+\.\d+(?:-[a-z0-9.]+)?$/i.test(pkg.version)) {
            return { file, target, version:pkg.version };
          }
        } catch { /* standalone binary */ }
      }
      return { file, target, version:'unknown' };
    } catch { /* continue searching */ }
  }
  return { version:'unavailable' };
}

function material({ id, title, role, scope, acceptance, dependsOn, verification, source }) {
  return { id, title, role, scope, acceptance, dependsOn, verification, source };
}
function promptFor(ctx) {
  return JSON.stringify({
    actor:ctx.actor, taskId:ctx.taskId, upstream:ctx.upstream,
    ...(ctx.workspace && { board:'../../..', workspace:ctx.workspace }),
    instructions:[
      ...(ctx.workspace ? [
        'Work only in this isolated Git checkout. Append --dir ../../.. to every Trellis command to use the canonical main board. Never initialize a board here.',
        'task finish executes from the main board. Begin its --run command exactly with "cd ' + ctx.workspace + ' && " before verification. Include the relative workspace in your report. Leave your changes here for review.'
      ] : []),
      'Use the current Trellis main board and CLI. Read status, next and your task context.',
      'Run trellis task start ' + ctx.taskId + ' --by ' + ctx.actor + ' before writing. Stop on refusal.',
      'Read the listed upstream reports and consume their artifacts. Work only in the claimed scope.',
      'Verify criteria and use task finish with --run, --report, --clear, the same --by, and --proves for numbered criteria.',
      'Do not approve, commit, publish, start other agents or change permissions. Avoid secrets and absolute paths in logs.',
      'For decisions, permissions or approvals stop, use task ask when applicable, return a question with needsUser true.',
      'Final output only JSON: {"kind":"result"} after verified finish or {"kind":"question","text":"...","needsUser":false} for ordinary questions.'
    ]
  });
}

function operatorReply() {
  // Serialize simultaneous questions on the controlling terminal. Never read
  // answers from a redirected file or expose prompts in JSON output.
  let queue = Promise.resolve();
  return (event, signal) => {
    const reply = queue.then(async () => {
      signal.throwIfAborted();
      const terminal = createInterface({input:process.stdin, output:process.stderr, historySize:0});
      const text = stripVTControlCharacters(event.payload.text).replace(/[\x00-\x1f\x7f]/g,' ').slice(0,1000);
      try { return await terminal.question(event.taskId + ' · ' + text + '\nReply (blank pauses): ', { signal }); }
      finally { terminal.close(); }
    });
    queue = reply.catch(() => {});
    return reply;
  };
}

// The ordinary executor next path may archive old leases and migrate evidence.
// Leave that maintenance to an explicit operator action outside this command.
async function checkLedger(root) {
  const file = name => path.join(root,'.trellis',name);
  const optional = err => { if (err.code !== 'ENOENT') throw err; };
  for (const name of ['evidence.json','evidence.jsonl']) {
    if (await lstat(file(name)).catch(optional)) throw new Error('Legacy evidence');
  }
  const leases = await readFile(file('leases.json'),'utf8').catch(optional);
  if (leases !== undefined && JSON.parse(leases).items.some(item => item.state !== 'held')) {
    throw new Error('Legacy leases');
  }
}

export async function runCommand(root, options, runtime = {}) {
  const maxRounds = limit(options['max-rounds'],4,100);
  const timeoutMs = limit(options['timeout-ms'],120000,2147483647);
  const interactive = options.interactive === true;
  if (interactive && (options.json || !process.stdin.isTTY || !process.stderr.isTTY)) {
    throw new UsageError('--interactive requires a terminal without --json');
  }
  let next, tasks;
  try {
    await checkLedger(root);
    next = await runtimeNext(root,runtime.project?.maxConcurrency);
    tasks = (await parseTasks(root)).tasks;
  } catch (error) {
    if (error.code === 'BOARD_NOT_CANONICAL') throw new RefusedError(error.code,'Use the main checkout');
    throw new UnavailableError('Cannot read the Trellis board, check --dir and resolve legacy ledgers before running');
  }
  const candidates = next.kind === 'tasks' && !next.needsUser && next.source === 'ready'
    ? next.tasks.map(t => t.id).filter(isTaskId) : [];
  const hosts = {};
  let assignments = [];
  const auditCli = runtime.onControl === undefined;
  const auditAttempt = async (outcome, plan, result = {}) => {
    if (!auditCli || options.authorize === undefined) return;
    const safeAssignments = assignments.map(({taskId,host,model}) => {
      const task = tasks.find(item => item.id === taskId);
      return { taskId, host, requested:model, version:hosts[host]?.version ?? 'unavailable', writeDomains:[...(task?.scope ?? [])] };
    });
    const attempted = plan ?? { version:1, candidates, assignments:safeAssignments, maxRounds, timeoutMs, interactive };
    await withLock(root, async () => {
      const ledger = await loadState(root);
      appendAudit(ledger,'runtime.cli.start','operator:local',{
        outcome, planDigest:runPlanDigest(attempted), candidates:[...candidates], maxRounds, timeoutMs, interactive,
        assignments:safeAssignments, runId:result.runId ?? null, phase:result.phase ?? null
      });
      await saveState(root,ledger);
    });
  };
  let plan;
  try {
    assignments = assignmentsFor(options.assign,tasks);
    for (const { host } of assignments) hosts[host] ??= await locate(host);
    const project = runtime.project && await projectPlan(root,runtime.project.maxConcurrency,assignments.map(({taskId}) =>
      ({ taskId,writeDomains:tasks.find(task => task.id === taskId).scope })));
    plan = createRunPlan({ candidates, assignments, tasks, maxRounds, timeoutMs, interactive, hosts, project });
  } catch (error) {
    await auditAttempt('refused',null);
    if (error instanceof UsageError) throw error;
    throw new UsageError(error.message);
  }
  const display = {
    board:'.', candidates, needsUser:next.needsUser, maxRounds, timeoutMs, interactive,
    assignments:plan.assignments,
    notice:'Hosts can read this workspace, use upstream reports and send project data to providers. Charges may apply. Model identity unverified.'
  };
  if (plan.project) {
    display.project = plan.project;
    display.notice += ' Each task gets a retained .trellis/worktrees/<taskId> checkout of the displayed Git commit. Uncommitted files are excluded. Review and land changes manually.';
  }
  if (options.authorize === undefined) {
    const authorization = plan.assignments.length ? await issueRunAuthorization(root, plan) :
      { confirmation:null, confirmationExpiresAt:null };
    return { phase:'preview', ...display, ...authorization, planDigest:runPlanDigest(plan) };
  }
  if (!plan.assignments.length) {
    await auditAttempt('refused',plan);
    throw new UsageError('No current next candidate is assigned');
  }
  try { await verifyRunAuthorization(root, options.authorize, plan); }
  catch (error) {
    await auditAttempt('refused',plan);
    throw new UsageError(error.message);
  }
  if (Object.values(hosts).some(h => !h.file)) {
    await auditAttempt('refused',plan);
    throw new UnavailableError('Assigned host unavailable on PATH');
  }
  const held = plan.project ? await leaseStatus(root,{ migrate:false }) : [];
  for (const assignment of plan.assignments) {
    const conflicts = await leaseConflicts(root,{ taskId:assignment.taskId, domains:assignment.writeDomains });
    if (conflicts.length || held.some(item => item.taskId === assignment.taskId)) {
      await auditAttempt('refused',plan);
      throw new RefusedError('LEASE_CONFLICT','Task write domains are currently leased',{ taskId:assignment.taskId });
    }
  }
  try { await consumeRunAuthorization(root, options.authorize, plan); }
  catch (error) {
    await auditAttempt('refused',plan);
    throw new UsageError(error.message);
  }
  const inputs = new Map(assignments.map(a => [a.taskId, material(tasks.find(t => t.id === a.taskId))]));
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const cancelExternal = () => controller.abort(runtime.signal?.reason);
  if (runtime.signal?.aborted) cancelExternal();
  else runtime.signal?.addEventListener('abort',cancelExternal,{ once:true });
  process.on('SIGINT',cancel);
  process.on('SIGTERM',cancel);
  async function launch(ctx) {
    if (digest(material(ctx.task)) !== digest(inputs.get(ctx.taskId))) throw Error('Changed task');
    const file = hosts[ctx.host].target;
    return adapters[ctx.host]({ ...ctx, prompt:promptFor(ctx), process:spec => ctx.process({ ...spec, command:file }) });
  }
  try {
    const workspaces = plan.project && await prepareWorktrees(root,plan,controller.signal);
    const result = await coordinate(root, { assignments, adapters:{codex:launch,dsh:launch}, authorized:true,
      project:plan.project, workspaces,
      maxRounds, timeoutMs, signal:controller.signal, onControl:runtime.onControl,
      answer:interactive ? operatorReply() : undefined });
    await auditAttempt(result.phase,plan,result);
    return result;
  } catch { throw new UnavailableError('Run interrupted, inspect task evidence and leases before continuing'); }
  finally {
    process.off('SIGINT',cancel);
    process.off('SIGTERM',cancel);
    runtime.signal?.removeEventListener('abort',cancelExternal);
  }
}
