import { acceptanceCoverage } from './acceptance.mjs';
import { listChanges } from './changes.mjs';
import { hasBlocking } from './checks.mjs';
import { sourceMap } from './coverage.mjs';
import { RefusedError, UnavailableError, UsageError } from './errors.mjs';
import { evidencePreview, inspectTaskEvidence } from './evidence.mjs';
import { gateActive, gateChanges, gateStatus, integrationRecordChecks, taskGateSatisfied } from './gates.mjs';
import { gateImpact } from './intake.mjs';
import { impactIndex, proposalImpactReport } from './proposal-impact.mjs';
import { proposalLedger } from './records.mjs';
import { proposalFamilies, revisionIndex } from './revision.mjs';
import { isTaskId, milestonesFromRoadmap, parseTasks } from './tasks.mjs';

function checkTarget(target, records, tasks, changes, milestones) {
  const [kind, rows] = {
    R: ['RECORD', records], T: ['TASK', tasks], C: ['CHANGE', changes], M: ['MILESTONE', milestones]
  }[target[0]];
  if (!rows.some((row) => row.id === target)) {
    throw new RefusedError(`${kind}_UNKNOWN`, `Unknown ${kind.toLowerCase()} ${target}`, { [kind.toLowerCase()]: target });
  }
}

function versionCard(record, version, restore) {
  const { id, status, resolution, resolvedBy, followUp, hasProposal } = record;
  const saved = hasProposal ? restore(record) : null;
  const title = version?.title ?? record.text.split('\n', 1)[0];
  return {
    id, status, resolution, resolvedBy, followUp, hasProposal: Boolean(saved),
    requirement: saved?.requirement ?? title.replace(/^Draft for review: /, ''),
    milestone: saved?.milestone.id ?? null,
    ...(version?.extends ? { extends: version.extends } : {}),
    supersededBy: version?.supersededBy ?? [], conflictsWith: version?.conflictsWith ?? []
  };
}

// Only explicit RECORD links identify the work. A shared change, dependency
// or mention in prose does not transfer ownership of another task.
function linkWork(families, tasks, changes, sources) {
  const groups = new Map();
  for (const family of new Set(families.values())) {
    groups.set(family, { family, work: [], changes: new Set(), records: new Set(family.map((row) => row.id)) });
  }
  const byChange = new Map(changes.map((change) => [`CHANGE#${change.id}`, change]));
  const forSource = (ref) => ref.startsWith('RECORD#') ? groups.get(families.get(ref.slice(7))) : null;
  for (const change of changes) forSource(change.spec ?? '')?.changes.add(change);
  for (const task of tasks) {
    const source = sources.get(task.id);
    if (!source) continue;
    const refs = source.split(',').map((ref) => ref.trim());
    for (const group of new Set(refs.map(forSource).filter(Boolean))) {
      group.work.push(task);
      for (const ref of refs) {
        if (ref.startsWith('RECORD#')) group.records.add(ref.slice(7));
        if (byChange.has(ref)) group.changes.add(byChange.get(ref));
      }
    }
  }
  return [...groups.values()];
}

async function taskProgress(root, state, preview, task, source) {
  const { id, title, milestone, status, parent, dependsOn, acceptance, verification } = task;
  const card = { id, title, milestone, status, parent, dependsOn, source: task.source, effectiveSource: source, acceptance, verification };
  if (status === 'canceled') return card;
  const { checks, items, stale } = await inspectTaskEvidence(root, id, { task, preview });
  const verified = !hasBlocking(checks);
  return {
    ...card, verified, coverage: acceptanceCoverage(acceptance, items),
    evidence: items.map(({ id, verdict, proves }) => ({ id, verdict, proves })),
    stale: stale.map((item) => item.id), checks: checks.filter((check) => check.severity !== 'pass'),
    g5: gateActive(state, 'G5') ? gateStatus(state.taskGates?.[id]) : 'skipped',
    awaitingReview: verified && ['done', 'pending', 'review'].includes(status) && !taskGateSatisfied(state, id)
  };
}

function nextStep(history, issues, tasks, pendingReviews) {
  const step = (status, reason, command) => ({ status, next: { reason, command } });
  const inbox = 'trellis context --inbox';
  if (history.some((row) => row.conflictsWith.length)) return step('conflict', 'Reconcile competing decisions', inbox);
  const open = history.find((row) => row.status === 'open');
  if (open) return step('awaiting_decision', 'Review the draft with the developer',
    `trellis ${open.hasProposal ? 'proposal' : 'record'} show ${open.id}`);
  const outstanding = history.find((row) => !row.supersededBy.length &&
    issues.some((issue) => issue.record === row.id && issue.code === 'DECISION_UNFULFILLED'));
  if (outstanding) return step('awaiting_registration', `Check the resolution before registering ${outstanding.id}`, inbox);
  if (!tasks.length) return step('no_follow_up', 'Inspect the resolution', `trellis record show ${history.at(-1).id}`);
  const active = tasks.filter((task) => task.status !== 'canceled');
  if (!active.length) return step('canceled', 'Check whether replacement work is needed', inbox);
  const blocker = issues.find((issue) => issue.severity === 'fail');
  if (blocker) return step('blocked', blocker.code, `trellis record show ${blocker.record}`);
  const missing = active.find((task) => ['done', 'pending', 'review'].includes(task.status) && !task.verified);
  if (missing) return step('needs_verification', missing.verification, `trellis verify ${missing.id}`);
  if (pendingReviews.length) return step('awaiting_review', 'Inspect G5 evidence', `trellis task show ${pendingReviews[0]} --context`);
  if (active.every((task) => task.status === 'done')) return step('tasks_complete', 'Check project integration', 'trellis status');
  const current = active.find((task) => ['blocked', 'in_progress'].includes(task.status));
  if (current) return step(current.status, current.title, `trellis task show ${current.id} --context`);
  const planned = active.every((task) => ['todo', 'ready'].includes(task.status));
  return step(planned ? 'planned' : 'in_progress', 'Check eligible work', 'trellis next --role executor --json');
}

function summarize(summary, tasks) {
  const { history, issues } = summary;
  const active = tasks.filter((task) => task.status !== 'canceled');
  const pendingReviews = active.filter((task) => task.awaitingReview).map((task) => task.id);
  const progress = {
    done: active.filter((task) => task.status === 'done').length,
    total: active.length, canceled: tasks.length - active.length,
    verified: active.filter((task) => task.verified).length,
    covered: active.reduce((count, task) => count + task.coverage.covered, 0),
    criteria: active.reduce((count, task) => count + task.coverage.total, 0)
  };
  const milestones = new Set([...history, ...tasks].map((row) => row.milestone).filter(Boolean));
  return {
    ...summary, milestones: [...milestones], tasks, progress, pendingReviews,
    ...nextStep(history, issues, tasks, pendingReviews)
  };
}

export async function readProposalStatus(root, state, target, request = null) {
  if (typeof target !== 'string' || !(isTaskId(target) || /^(?:[RC]-|M)\d+$/.test(target))) {
    throw new UsageError(`proposal ${request ? 'impact' : 'status'} needs a decision, task, change or milestone ID`);
  }
  const [{ records, restore, milestoneFor }, board, changes, milestones] = await Promise.all([
    proposalLedger(root), parseTasks(root), listChanges(root), milestonesFromRoadmap(root)
  ]);
  if (board.error) throw new UnavailableError(board.error.message, board.error);
  checkTarget(target, records, board.tasks, changes, milestones);
  const versions = revisionIndex(records, board.tasks);
  const families = proposalFamilies(records, versions);
  const sources = sourceMap(board.tasks);
  const groups = linkWork(families, board.tasks, changes, sources);
  const { stale, drift } = await gateChanges(root, state, request ? undefined : ['G6', 'G7']);
  const gates = request && gateImpact(state, stale);
  const index = request && impactIndex(board.tasks, milestones, request, state, gates);
  const byId = new Map(records.map((record) => [record.id, record]));
  const checks = integrationRecordChecks(records, board.tasks).map(({ code, severity, record }) => ({
    code, severity, record, task: byId.get(record).fromTask
  }));
  const preview = evidencePreview(root);
  const cards = new Map();
  function progress(task) {
    if (!cards.has(task.id)) cards.set(task.id, taskProgress(root, state, preview, task, sources.get(task.id)));
    return cards.get(task.id);
  }
  const proposals = [];
  for (const group of groups) {
    const { family, work } = group;
    if (target.startsWith('R-') && families.get(target) !== family) continue;
    if (target.startsWith('T-') && !work.some((task) => task.id === target)) continue;
    if (target.startsWith('C-') && ![...group.changes].some((change) => change.id === target)) continue;
    if (target.startsWith('M') && !family.some((record) => milestoneFor(record.id) === target) &&
        !work.some((task) => task.milestone === target)) continue;
    const history = family.map((record) => versionCard(record, versions.get(record.id), restore));
    const ids = new Set(work.map((task) => task.id));
    const summary = {
      requirement: history[0].requirement, history,
      changes: [...group.changes].map(({ id, title, status }) => ({ id, title, status })),
      issues: checks.filter((check) => group.records.has(check.record) || ids.has(check.task))
    };
    if (index) {
      proposals.push(await proposalImpactReport(index, summary, work, ids, progress, target));
      continue;
    }
    const tasks = [];
    for (const task of work) tasks.push(await progress(task));
    proposals.push(summarize(summary, tasks));
  }
  const projectGates = ['G6', 'G7'].filter((id) => gateActive(state, id)).map((id) => ({
    id, status: gateStatus(state.gates?.[id]), stale: stale.some((item) => item.gate === id),
    drift: drift.some((item) => item.gate === id)
  }));
  const result = { target, proposals, projectGates };
  if (!request) return result;
  const integration = projectGates.find((gate) => gate.id === 'G6');
  if (integration && proposals.some(({ tasks }) => tasks.some((task) => task.review))) {
    const effect = integration.status === 'waived'
      ? 'The active G6 waiver can cover unfinished work. Check its scope and expiry.'
      : 'G6 checks flag unfinished work until completion. A status change alone preserves the G6 digest.';
    gates.ifTaskReopened = `Reopening retains evidence. ${effect}`;
  }
  return { ...result, requirement: request.requirement, scope: request.scope, gateImpact: gates };
}
