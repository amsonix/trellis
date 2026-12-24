import { coverageFor } from './coverage.mjs';
import { UsageError } from './errors.mjs';
import { buildExtension } from './extension.mjs';
import { activeProjectGates, gateActive, gateSatisfied, GATE_DEPENDENCIES } from './gates.mjs';
import { childrenOf, clampText, paginate, recordCard, taskCard } from './page.mjs';
import { buildProposal, draftInputs, reviewedProposal } from './proposal.mjs';
import { recordsForTask } from './records.mjs';
import { editRows } from './revision.mjs';
import { rankDocuments } from './search.mjs';
import { assertMaxLength, isSafeDomain, overlaps, parseScope } from './util.mjs';

// Only an explicit request expands context. A normal execution read stays small.
export function intakeOptions(options) {
  const { requirement, scope, milestone, limit, proposal = false, draftTasks, acceptance, verification, exit } = options;
  const { inbox = false, approval = false } = options;
  if (typeof inbox !== 'boolean') throw new UsageError('--inbox is a flag');
  if (typeof approval !== 'boolean') throw new UsageError('--approval is a flag');
  if (inbox && approval) throw new UsageError('choose either --inbox or --approval');
  if (limit != null && (!Number.isSafeInteger(limit) || limit < 0)) {
    throw new UsageError('--limit must be zero or a positive integer');
  }
  if (typeof proposal !== 'boolean') throw new UsageError('--proposal is a flag');
  const { fromProposal, edits, decision, extend, reconcile = false } = options;
  if (typeof reconcile !== 'boolean') throw new UsageError('--reconcile is a flag');
  if (reconcile && fromProposal === undefined) throw new UsageError('--reconcile needs --from-proposal');
  if (fromProposal !== undefined) {
    if (inbox || approval || proposal || [requirement, scope, draftTasks, acceptance, verification, exit].some((v) => v !== undefined)) {
      throw new UsageError('Use --from-proposal separately from inbox, approval and new draft fields');
    }
    const base = reviewedProposal(fromProposal);
    if (base.extension) throw new UsageError(`Regenerate this increment with proposal extend ${base.extension.decision} for fresh review`);
    const edited = editRows(base, reconcile && edits === undefined ? {} : edits, decision);
    const request = intakeOptions({
      requirement: base.requirement, milestone: milestone ?? base.tasks[0].milestone, limit,
      proposal: true, draftTasks: edited.draftTasks
    });
    return { ...request, revision: { ...edited.revision, reconcile } };
  }
  if ((edits !== undefined && !extend) || decision !== undefined) throw new UsageError('context --edits and --decision need --from-proposal');
  if (!proposal && [draftTasks, acceptance, verification, exit].some((value) => value !== undefined)) {
    throw new UsageError('context draft fields need --proposal');
  }
  if (!proposal && requirement == null && scope == null && milestone == null && (inbox || approval || limit == null)) return null;
  if (inbox || approval) throw new UsageError('use --inbox or --approval separately from --requirement and draft options');
  if (typeof requirement !== 'string' || !requirement.trim()) {
    throw new UsageError('context assessment needs --requirement "<request>"');
  }
  assertMaxLength(requirement, 'requirement', 2000);
  const paths = parseScope(scope);
  if (scope != null && (typeof scope !== 'string' || !paths.length || paths.some((path) => !isSafeDomain(path)))) {
    throw new UsageError('--scope needs comma-separated relative paths');
  }
  if (milestone != null && (typeof milestone !== 'string' || !/^M\d+$/.test(milestone))) {
    throw new UsageError('--milestone needs a milestone id such as M1');
  }
  const editOnly = extend && edits !== undefined && [draftTasks, acceptance, verification, exit].every((item) => item === undefined);
  const drafts = editOnly ? [] : proposal ? draftInputs(options, paths) : null;
  const domains = drafts ? [...new Set([...paths, ...drafts.flatMap((draft) => draft.scope)])] : paths;
  return { requirement: requirement.trim(), scope: domains, milestone: milestone ?? null, limit: limit ?? 10, drafts, extend, edits };
}

// Score within each family so a long backlog cannot crowd out a decision.
function textScores(items, query, describe) {
  const docs = items.map((item) => ({ id: item.id, text: describe(item) }));
  return new Map(rankDocuments(docs, query).map((doc) => [doc.id, doc.score]));
}

function rankedMatches(items, scores, preferred = new Set()) {
  const matches = items.filter((item) => item.reasons.length);
  // Prefer the first task's links among hits of the same kind. An explicit
  // milestone wins, and an indirect link never hides a direct text match.
  matches.sort((a, b) => {
    const requested = Number(b.reasons.includes('requested')) - Number(a.reasons.includes('requested'));
    const direct = Number(scores.has(b.id)) - Number(scores.has(a.id));
    const linked = Number(preferred.has(b.id)) - Number(preferred.has(a.id));
    const score = (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0);
    return requested || direct || linked || score || b.reasons.length - a.reasons.length;
  });
  return matches;
}

// Predict only structural changes to current approvals with a tracked digest.
// A change task is excluded from the plan digests, but participates in G6.
export function trackedApprovals(state, alreadyStale, artifact) {
  return activeProjectGates(state).filter((id) => {
    const gate = state.gates?.[id];
    return gate?.status === 'passed' && gate.digest?.files && !alreadyStale.includes(id) &&
      GATE_DEPENDENCIES[id].includes(artifact);
  });
}

export function gateImpact(state, stale) {
  const alreadyStale = activeProjectGates(state).filter((id) => stale.some((item) => item.gate === id));
  const tracking = (artifact) => trackedApprovals(state, alreadyStale, artifact);
  return {
    alreadyStale,
    ifProjectChanges: tracking('PROJECT'),
    ifRoadmapStructureChanges: tracking('ROADMAP'),
    ifChangeTaskAdded: tracking('TASKS').filter((id) => id !== 'G3' && id !== 'G4')
  };
}

function reviewGuidance(postPlan, milestones, requested, matches, gates) {
  const notes = [];
  const target = milestones.find((item) => item.id === requested);
  if (requested && !target) {
    notes.push(`${requested} is missing from ROADMAP. Check the ID or propose a roadmap update.`);
  } else if (target?.declared === 'done') {
    notes.push(`${requested} is closed. Review its exit criteria before adding work.`);
  } else if (!matches.total) {
    notes.push('No milestone matched. Review ROADMAP exits before proposing a change.');
  }
  if (gates.alreadyStale.length) {
    notes.push('Check trellis next for stale approvals before executing work.');
  }
  if (postPlan) {
    notes.push('Check reuse and in-scope follow-ups. For new scope, ask a human to confirm the proposal before registering work.');
  } else {
    notes.push('Clarify acceptance in PROJECT and plan the work against ROADMAP exits.');
  }
  return notes.join(' ');
}

export function assessRequirement(options, { state, tasks, sources, records, changes, milestones, leases, stale }) {
  const { requirement, milestone, limit } = options;
  let scope = options.scope;
  let extension;
  if (options.extend) {
    extension = buildExtension(options.extend, options.edits === undefined ? {} : options.edits, options.drafts, { records, tasks, leases, milestones });
    const count = options.drafts.length + extension.updates.length;
    if (!count || count > 200) throw new UsageError('An extension needs 1–200 new or updated tasks');
    scope = [...new Set([...scope, ...extension.updates.flatMap((update) => update.before.scope)])];
  }
  const overlapsScope = (paths) => paths.some((path) => scope.some((domain) => overlaps(path, domain)));
  const taskScores = textScores(tasks, requirement, (task) => [task.id, task.title, task.acceptance].join(' '));
  const recordScores = textScores(records, requirement, (record) => [record.id, record.text, record.resolution].join(' '));
  const changeScores = textScores(changes, requirement, (change) => [change.id, change.title, change.acceptance, change.spec].join(' '));
  const roadmapScores = textScores(milestones, requirement, (item) => [item.title, ...item.criteria.map((exit) => exit.text)].join(' '));

  const recordMatches = records.map((record) => ({
    ...recordCard(record), followUp: record.followUp, reasons: recordScores.has(record.id) ? ['text'] : []
  }));
  const changeMatches = changes.map((change) => {
    const reasons = changeScores.has(change.id) ? ['text'] : [];
    if (overlapsScope(parseScope(change.scope))) reasons.push('scope');
    return { id: change.id, title: change.title, status: change.status, scope: change.scope, reasons };
  });
  // Expand direct hits once. A shared record can explain a match, but should
  // not recursively pull every other task in the same change into the review.
  const directRecords = records.filter((record) => recordScores.has(record.id));
  const directChanges = new Set(changeMatches.filter((change) => change.reasons.length).map((change) => 'CHANGE#' + change.id));
  const linkedRecords = new Set();
  const linkedSources = new Set();
  const relatedMilestones = new Set();
  const taskMatches = [];
  for (const task of tasks) {
    const effectiveSource = sources.get(task.id);
    const refs = (effectiveSource ?? '').split(',').map((ref) => ref.trim());
    const reasons = [];
    if (taskScores.has(task.id)) reasons.push('text');
    if (overlapsScope(task.scope)) reasons.push('scope');
    if (directRecords.length && recordsForTask(directRecords, task.id, effectiveSource).length) reasons.push('record');
    if (refs.some((ref) => directChanges.has(ref))) reasons.push('change');
    if (!reasons.length) continue;
    relatedMilestones.add(task.milestone);
    for (const ref of refs) linkedSources.add(ref);
    for (const record of recordsForTask(records, task.id, effectiveSource)) linkedRecords.add(record.id);
    taskMatches.push({ task, id: task.id, reasons });
  }
  for (const item of recordMatches) if (linkedRecords.has(item.id)) item.reasons.push('task');
  for (const item of changeMatches) if (linkedSources.has('CHANGE#' + item.id)) item.reasons.push('task');

  const rankedTasks = rankedMatches(taskMatches, taskScores);
  const taskPage = paginate(rankedTasks, { limit });
  const describeTask = ({ task, reasons }) => ({
    ...taskCard(task, { effectiveSource: sources.get(task.id), children: childrenOf(tasks, task.id) }),
    scope: task.scope,
    acceptance: clampText(task.acceptance),
    dependsOn: task.dependsOn,
    dependents: tasks.filter((other) => other.dependsOn.includes(task.id)).map((other) => other.id),
    reasons
  });
  taskPage.items = taskPage.items.map(describeTask);
  const first = taskPage.items[0];
  const preferred = new Set([first?.milestone]);
  for (const ref of (first?.effectiveSource ?? '').split(',')) {
    const match = /^(?:RECORD|CHANGE)#([RC]-\d+)$/.exec(ref.trim());
    if (match) preferred.add(match[1]);
  }
  const roadmap = coverageFor(tasks, milestones).milestones.map((item) => {
    const reasons = [];
    if (item.id === milestone) reasons.push('requested');
    if (roadmapScores.has(item.id)) reasons.push('text');
    if (relatedMilestones.has(item.id)) reasons.push('task');
    return {
      id: item.id, title: item.title, declared: item.declared, reasons,
      criteria: item.criteria.map((criterion) => ({
        ...criterion,
        source: `ROADMAP#${item.id}/exit-${criterion.index}`,
        tasks: [...new Set([...item.milestoneLevel, ...criterion.tasks])]
      }))
    };
  });
  const rankedRoadmap = rankedMatches(roadmap, roadmapScores, preferred);
  const rankedRecords = rankedMatches(recordMatches, recordScores, preferred);
  const milestonePage = paginate(rankedRoadmap, { limit });
  const gates = gateImpact(state, stale);
  const postPlan = gateSatisfied(state, gateActive(state, 'G4') ? 'G4' : 'G3');
  const assessment = {
    requirement, scope, milestone,
    tasks: taskPage,
    records: paginate(rankedRecords, { limit }),
    changes: paginate(rankedMatches(changeMatches, changeScores, preferred), { limit }),
    milestones: milestonePage,
    leaseConflicts: leases.filter((lease) => overlapsScope(lease.domains))
      .map(({ taskId, actor, domains }) => ({ taskId, actor, domains })),
    gates,
    guidance: reviewGuidance(postPlan, milestones, milestone, milestonePage, gates)
  };
  if (!options.drafts) return { assessment };
  // A closed hit can occupy the entire visible page. Choose from the full
  // ranking, and never infer reuse from a shared directory alone.
  const candidate = rankedTasks.find(({ task, reasons }) => {
    if (!['todo', 'ready', 'in_progress'].includes(task.status)) return false;
    if (reasons.includes('text')) return true;
    return (sources.get(task.id) ?? '').split(',').some((ref) => {
      const match = /^RECORD#(R-\d+)$/.exec(ref.trim());
      return match && recordScores.has(match[1]);
    });
  });
  const reuse = candidate ? describeTask(candidate) : null;
  const refs = new Set((reuse?.effectiveSource ?? '').split(',').map((ref) => ref.trim()));
  const record = reuse
    ? rankedRecords.find((item) => refs.has('RECORD#' + item.id)) ?? rankedRecords.find((item) => item.fromTask === reuse.id)
    : rankedRecords.find((item) => item.reasons.includes('text'));
  const proposal = buildProposal(assessment, {
    drafts: options.drafts, postPlan, tasks, roadmap: rankedRoadmap,
    reuse: extension ? null : reuse, record: extension ? null : record ?? null,
    revision: options.revision, extension, records
  });
  return { assessment, proposal };
}
