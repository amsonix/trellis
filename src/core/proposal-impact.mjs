import { isChangeTask } from './changes.mjs';
import { trackedApprovals } from './intake.mjs';
import { rankDocuments } from './search.mjs';
import { overlaps } from './util.mjs';

function relatedTasks(work, { scope, byId, downstream, children }) {
  const reasons = new Map();
  function include(id, reason) {
    if (!byId.has(id)) return;
    if (!reasons.has(id)) reasons.set(id, new Set());
    reasons.get(id).add(reason);
  }
  for (const task of work) {
    if (!scope.length) include(task.id, 'proposal');
    else if (task.scope.some((path) => scope.some((domain) => overlaps(path, domain)))) include(task.id, 'scope');
  }
  // Map iterators visit each newly inserted key once, including in a cycle.
  for (const id of reasons.keys()) {
    for (const dependent of downstream.get(id) ?? []) include(dependent, `dependsOn:${id}`);
  }
  // Containment adds one hop of context. It does not imply execution order.
  for (const id of [...reasons.keys()]) {
    include(byId.get(id).parent, `parentOf:${id}`);
    for (const child of children.get(id) ?? []) include(child, `childOf:${id}`);
  }
  return reasons;
}

function completedReview(card, reasons) {
  const direct = reasons.has('scope') || reasons.has('proposal');
  const review = {
    verifyCommand: `trellis verify ${card.id}`,
    uncovered: card.coverage.items.filter((item) => !item.covered).map((item) => item.id)
  };
  if (direct) {
    review.reopenPreview = `trellis task report ${card.id} --state todo --by "coordinator:<name>" --note "<unmet original criterion>" --dry-run`;
  }
  if (!card.verified) {
    let reason = 'Repeat verification and record current evidence for the missing coverage.';
    if (card.evidence.some((item) => item.verdict === 'fail')) {
      reason = 'Investigate failing evidence against the original acceptance before deciding on a fix.';
    } else if (!card.evidence.length && card.stale.length) {
      reason = 'All evidence targets earlier commits. Repeat verification on the current tree.';
    }
    return { ...review, action: 'reverify', reason };
  }
  if (direct) {
    return { ...review, action: 'keep', reason: 'Keep the original acceptance as a baseline. Retest affected criteria after the change.' };
  }
  if ([...reasons].some((reason) => reason.startsWith('dependsOn:'))) {
    return { ...review, action: 'regression', reason: 'Repeat downstream verification if the prerequisite changes.' };
  }
  return { ...review, action: 'check_context', reason: 'Check for shared acceptance with the parent or child before scheduling a retest.' };
}

function taskImpact(card, index, reasons) {
  const { id, milestone, effectiveSource } = card;
  const refs = new Set((effectiveSource ?? '').split(',').map((ref) => ref.trim()));
  const exits = (index.criteria.get(milestone) ?? []).filter(({ index }) => refs.has(`ROADMAP#${milestone}/exit-${index}`));
  // G4 uses the task's own CHANGE reference, even if it inherits other links.
  const tracked = index.tracked.filter((gate) => gate !== 'G4' || !isChangeTask(card));
  const ifTextChanges = { drift: [], stale: [] };
  for (const gate of tracked) {
    // Old approvals without a structural digest cannot distinguish text edits.
    const effect = index.gates[gate].digest.structures?.TASKS === undefined ? 'stale' : 'drift';
    ifTextChanges[effect].push(gate);
  }
  return {
    ...card, scope: index.byId.get(id).scope, exits, textMatch: index.matches.has(id),
    ...(card.status === 'done' ? { review: completedReview(card, reasons) } : {}),
    ifStructureChanges: tracked, ifTextChanges
  };
}

export function impactIndex(tasks, milestones, request, state, gates) {
  const active = tasks.filter((task) => task.status !== 'canceled');
  const downstream = new Map();
  const children = new Map();
  for (const task of active) {
    for (const dependency of task.dependsOn) {
      if (!downstream.has(dependency)) downstream.set(dependency, []);
      downstream.get(dependency).push(task.id);
    }
    if (task.parent) {
      if (!children.has(task.parent)) children.set(task.parent, []);
      children.get(task.parent).push(task.id);
    }
  }
  const docs = active.map(({ id, title, acceptance, verification }) => ({ id, text: [title, acceptance, verification].join(' ') }));
  return {
    scope: request.scope, byId: new Map(active.map((task) => [task.id, task])), downstream, children,
    matches: new Set(rankDocuments(docs, request.requirement).map((match) => match.id)),
    criteria: new Map(milestones.map((row) => [row.id, row.criteria])), gates: state.gates,
    tracked: trackedApprovals(state, gates.alreadyStale, 'TASKS').filter((gate) => gate !== 'G3')
  };
}

function reviewStep({ history, issues }, work, tasks, target) {
  if (history.some((row) => row.conflictsWith.length || row.status === 'open')) {
    return { reason: 'Review unresolved decisions with the developer first.', command: 'trellis context --inbox' };
  }
  const pending = issues.find((issue) => issue.code === 'DECISION_UNFULFILLED' &&
    history.some((row) => row.id === issue.record && !row.supersededBy.length));
  if (pending) return { reason: 'Check the outstanding decision before adding work.', command: `trellis proposal status ${pending.record}` };
  if (!work.length) {
    return { reason: 'Check the review and registration status with the developer.', command: `trellis proposal status ${history[0].id}` };
  }
  const reason = tasks.length
    ? 'Check reuse and repeat affected verification. Draft only the additional work.'
    : 'No active linked task matches this scope. Check reuse before proposing new scope.';
  const linked = new Set(work.filter((task) => task.status !== 'canceled').flatMap((task) => task.source?.split(',') ?? []));
  const eligible = history.filter((row) => row.hasProposal && row.followUp === 'required' && !row.supersededBy.length &&
    row.resolvedBy?.startsWith('human:') && linked.has(`RECORD#${row.id}`));
  const base = eligible.find((row) => row.id === target) ?? eligible[0];
  const command = base ? `trellis proposal extend ${base.id} --requirement "<change>" --json`
    : 'trellis context --requirement "<change>" --proposal --json';
  if (tasks.some((task) => task.review?.reopenPreview)) {
    return {
      command,
      reason: 'For completed work, draft changed or additional requirements as new tasks. Reopen only for a confirmed unmet original criterion.',
      confirmation: 'Which criteria and exits still apply? Do any original commitments need repair? What new work do you approve?'
    };
  }
  return {
    reason, command,
    confirmation: 'Which existing criteria and exits must still pass, and which changes do you approve for registration?'
  };
}

function reviewPlan(tasks, next) {
  const byAction = (action) => tasks
    .filter((task) => task.review?.action === action)
    .map((task) => task.id);
  const reopenCandidates = tasks
    .filter((task) => task.review?.reopenPreview)
    .map((task) => task.id);
  return {
    keep: byAction('keep'),
    reverify: byAction('reverify'),
    regression: byAction('regression'),
    checkContext: byAction('check_context'),
    reopenCandidates,
    draftCommand: next.command,
    confirmation: next.confirmation ?? 'Confirm the retained criteria, retests and additional work before registration.'
  };
}

export async function proposalImpactReport(index, summary, work, linked, progress, target) {
  const related = relatedTasks(work, index);
  const tasks = [];
  for (const [id, reasons] of related) {
    const card = await progress(index.byId.get(id));
    tasks.push({ ...taskImpact(card, index, reasons), linked: linked.has(id), reasons: [...reasons] });
  }
  const next = reviewStep(summary, work, tasks, target);
  return {
    ...summary, tasks, otherTasks: [...linked].filter((id) => index.byId.has(id) && !related.has(id)),
    passesToReview: tasks.reduce((count, task) => count + task.evidence.filter((item) => item.verdict === 'pass').length, 0),
    ifReopenedClearsG5: tasks.filter((task) => task.status === 'done' && ['passed', 'waived'].includes(task.g5)).map((task) => task.id),
    next,
    reviewPlan: reviewPlan(tasks, next)
  };
}
