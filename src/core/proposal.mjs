import { parseAcceptanceCriteria } from './acceptance.mjs';
import { RefusedError, UsageError } from './errors.mjs';
import { extensionUpdates, reviewedExtension } from './extension.mjs';
import { carriedDecisions, checkRevision, reviewedBases, revisionDiff } from './revision.mjs';
import { concurrentScopeOverlaps, dependencyCycles, nextTaskId } from './tasks.mjs';
import { renderProposal } from './text.mjs';
import { assertMaxLength, covers, isSafeDomain, isScopeProse, overlaps, parseActor, parseScope } from './util.mjs';

const fields = new Set(['title', 'scope', 'acceptance', 'verification', 'exit', 'dependsOn']);

function draftText(value, field) {
  if (typeof value !== 'string' || !value.trim() || /[|\r\n]/.test(value)) {
    throw new UsageError(`Draft ${field} needs a nonempty table cell without pipes or newlines`);
  }
  return assertMaxLength(value.trim(), field, field === 'title' ? 200 : 2000);
}

// Collect all proposed paths before scoring matches or checking held leases.
export function draftInputs({ requirement, draftTasks, acceptance, verification, milestone, exit }, scope) {
  const split = draftTasks !== undefined;
  if (split && (!Array.isArray(draftTasks) || !draftTasks.length)) {
    throw new UsageError('--draft-tasks needs a nonempty JSON array');
  }
  if (split && [acceptance, verification, exit].some((value) => value !== undefined)) {
    throw new UsageError('With --draft-tasks, put acceptance, verification and exit on each draft');
  }
  const request = requirement.trim();
  const defaultTitle = request.length <= 200 && !/[|\r\n]/.test(request) ? request : null;
  const inputs = split ? draftTasks : [{ acceptance, verification, exit }];
  return inputs.map((input, index) => {
    const key = `P${index + 1}`;
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new UsageError(`${key} needs a task object`);
    for (const field of Object.keys(input)) {
      if (!fields.has(field)) throw new UsageError(`Unknown draft field ${key}.${field}`);
    }
    const paths = input.scope === undefined ? scope : parseScope(input.scope);
    if (input.scope !== undefined && (typeof input.scope !== 'string' || !paths.length || paths.some((path) => !isSafeDomain(path)))) {
      throw new UsageError(`${key}.scope needs comma-separated relative paths`);
    }
    const { exit, dependsOn = [] } = input;
    if (exit !== undefined && (!milestone || !Number.isSafeInteger(exit) || exit < 1)) {
      throw new UsageError(`${key}.exit needs a positive index and an explicit milestone`);
    }
    if (!Array.isArray(dependsOn) || dependsOn.some((id) => typeof id !== 'string')) {
      throw new UsageError(`${key}.dependsOn needs an array of task or earlier draft IDs`);
    }
    const criteria = input.acceptance === undefined ? null : draftText(input.acceptance, 'acceptance');
    if (parseAcceptanceCriteria(criteria).error) throw new UsageError(`${key} has mixed or duplicate acceptance criteria`);
    return {
      key, title: split ? draftText(input.title, 'title') : defaultTitle, scope: paths, exit,
      acceptance: criteria,
      verification: input.verification === undefined ? null : draftText(input.verification, 'verification'),
      dependsOn: [...new Set(dependsOn)]
    };
  });
}

function milestoneSuggestion(requested, reuse, roadmap) {
  const id = requested ?? reuse?.milestone ?? roadmap.find((item) => item.reasons.includes('text'))?.id;
  if (!id) return null;
  const match = roadmap.find((item) => item.id === id);
  const basis = requested ? 'requested' : reuse ? reuse.id : 'roadmap text';
  return { id, basis, title: match?.title ?? id, status: match?.declared ?? 'missing' };
}

function projectedCoverage(target, drafts) {
  if (!target) return null;
  const before = target.criteria.filter((criterion) => criterion.covered).length;
  const exits = [];
  let after = before;
  for (const { source, checked, tasks, covered } of target.criteria) {
    const keys = drafts.filter((draft) => draft.source === source).map((draft) => draft.key);
    if (!keys.length) continue;
    if (!checked && !covered) after += 1;
    exits.push({ source, checked, existing: tasks, drafts: keys });
  }
  return { before, after, total: target.criteria.length, exits };
}

function proposalDiff(tasks, drafts, target, reuse) {
  const scope = [...new Set(drafts.flatMap((draft) => draft.scope))];
  const outsideReuse = reuse ? scope.filter((path) => !reuse.scope.some((prefix) => covers(prefix, path))) : [];
  const statuses = new Map(tasks.map((task) => [task.id, task.status]));
  const dependencies = drafts.flatMap(({ key, dependsOn }) => dependsOn.map((needs) => ({
    task: key, needs, status: statuses.get(needs) ?? 'draft'
  })));
  const rows = drafts.map(({ key, scope, dependsOn }) => ({ id: key, scope, dependsOn }));
  // A split can yield quadratically many pairs. Bound the saved review text
  // and JSON while counting every overlap, independent of search pagination.
  const overlaps = { total: 0, items: [] };
  for (const item of concurrentScopeOverlaps(tasks, rows)) {
    overlaps.total += 1;
    if (overlaps.items.length < 10) overlaps.items.push(item);
  }
  return { scope, outsideReuse, dependencies, overlaps, coverage: projectedCoverage(target, drafts) };
}

export function buildProposal(review, { drafts, postPlan, tasks, roadmap, reuse, record, revision, extension, records }) {
  const questions = [];
  if (reuse) {
    questions.push(`Can ${reuse.id} cover this request, or does it need a separate task?`);
  }
  const milestone = milestoneSuggestion(review.milestone, reuse, roadmap);
  const target = roadmap.find((item) => item.id === milestone?.id && item.declared !== 'done');
  if (!target) {
    questions.push('Which open milestone should cover this request, or should ROADMAP change?');
  } else if (reuse && reuse.milestone !== target.id) {
    questions.push(`Keep ${reuse.id} in ${reuse.milestone} or plan separate work in ${target.id}?`);
  }
  // Only prior draft keys can be referenced, so draft ordering cannot cycle.
  const known = new Set(tasks.filter((task) => task.status !== 'canceled').map((task) => task.id));
  const proposed = drafts.map(({ exit, ...draft }) => {
    for (const id of draft.dependsOn) {
      if (!known.has(id)) throw new UsageError(`${draft.key} needs a non-canceled task or earlier draft, got '${id}'`);
    }
    known.add(draft.key);
    const criterion = target?.criteria.find((item) => item.index === exit);
    if (exit !== undefined && !criterion) throw new UsageError(`${draft.key} needs an existing exit on an open milestone`);
    const missing = [];
    if (!draft.title) missing.push('title');
    if (!draft.scope.length) missing.push('scope');
    if (!draft.acceptance) missing.push('acceptance');
    if (!draft.verification) missing.push('verification');
    if (target && !criterion) missing.push(`${target.id} exit`);
    if (missing.length) questions.push(`What should ${draft.key} use for ${missing.join(', ')}?`);
    return { ...draft, milestone: target?.id ?? null, source: criterion?.source ?? null, exitText: criterion?.text ?? null };
  });
  const updated = new Map(extension?.updates.map(({ id, fields }) => [id, fields]));
  const board = updated.size ? tasks.map((task) => ({ ...task, ...updated.get(task.id) })) : tasks;
  if (updated.size) {
    const rows = proposed.map(({ key, dependsOn }) => ({ id: key, dependsOn }));
    const [cycle] = dependencyCycles([...board, ...rows]);
    if (cycle) throw new UsageError(`Proposed dependencies form a cycle: ${cycle}`);
  }
  const diff = proposalDiff(board, proposed, target, reuse);
  if (extension) diff.scope = review.scope;
  if (diff.outsideReuse.length) {
    questions.push(`How should we handle paths outside ${reuse.id}: ${diff.outsideReuse.join(', ')}?`);
  }
  if (diff.overlaps.total) questions.push('Should overlapping tasks use narrower scopes or explicit dependencies?');
  questions.push('Does this change PROJECT acceptance or ROADMAP exit criteria?');
  const leaseConflicts = review.leaseConflicts.filter((lease) =>
    lease.domains.some((domain) => diff.scope.some((path) => overlaps(domain, path)))
  );
  const proposal = {
    requirement: review.requirement, phase: postPlan ? 'post-plan' : 'planning', reuse, record,
    milestone, tasks: proposed, diff, questions, gates: review.gates, leaseConflicts
  };
  if (revision) proposal.revision = revisionDiff(revision, proposed, records, tasks);
  if (extension) proposal.extension = extension;
  return { ...proposal, text: renderProposal(proposal) };
}

function proposalObject(input) {
  if (input?.tasks !== undefined && input?.text !== undefined) return input;
  return input?.data?.intake?.proposal ?? input?.intake?.proposal ?? input?.data?.proposal ?? input?.proposal ?? input;
}

// Keep the review fields on the original record event. The record already
// stores the rendered text. Never copy the surrounding context or task board.
export function proposalSnapshot(input, storedText) {
  const proposal = storedText === undefined ? proposalObject(input) : { ...input, text: storedText };
  const reviewed = reviewedFields(proposal);
  const { requirement, phase, reuse, record, milestone, diff, questions, gates, leaseConflicts, revision } = proposal;
  const tasks = reviewed.tasks.map(({ exit, ...task }) => task);
  const snapshot = { requirement, phase, reuse, record, milestone, tasks, diff, questions, gates, leaseConflicts, revision };
  if (reviewed.extension) snapshot.extension = reviewed.extension;
  return { text: reviewed.text, snapshot };
}

// Only the fields displayed to the reviewer can become task inputs.
export function reviewedProposal(input) {
  return reviewedFields(proposalObject(input));
}

function reviewedFields(proposal) {
  const milestone = proposal?.milestone?.id;
  const extension = reviewedExtension(proposal?.extension);
  if (extension && proposal.revision) throw new UsageError('An extension cannot also supersede a proposal');
  const count = (proposal?.tasks?.length ?? 0) + (extension?.updates.length ?? 0);
  if (typeof proposal?.requirement !== 'string' || !proposal.requirement.trim() ||
      typeof milestone !== 'string' || !/^M\d+$/.test(milestone) ||
      !Array.isArray(proposal.tasks) || !count || count > 200) {
    throw new UsageError('Provide a context --proposal draft with a milestone and 1–200 tasks');
  }
  const draftTasks = proposal.tasks.map((task, index) => {
    const key = `P${index + 1}`;
    const ref = typeof task?.source === 'string' && /^ROADMAP#(M\d+)\/exit-([1-9]\d*)$/.exec(task.source);
    if (task?.key !== key || task.milestone !== milestone || !ref || ref[1] !== milestone ||
        typeof task.exitText !== 'string' || !task.exitText.trim() || /[\r\n]/.test(task.exitText)) {
      throw new UsageError(`${key} needs a matching milestone and ROADMAP exit`);
    }
    if (!Array.isArray(task.scope) || !task.scope.length || task.scope.some((path) => typeof path !== 'string') ||
        !Array.isArray(task.dependsOn) || [task.title, task.acceptance, task.verification].some((value) => !value || value === 'TBD')) {
      throw new UsageError(`Complete ${key} title, scope, acceptance, verification and dependencies before review`);
    }
    const { title, acceptance, verification, dependsOn } = task;
    return { title, acceptance, verification, dependsOn, scope: task.scope.join(','), exit: Number(ref[2]) };
  });
  const drafts = draftTasks.length ? draftInputs({ requirement: proposal.requirement, milestone, draftTasks }) : [];
  const tasks = drafts.map((draft, index) => {
    const { source, exitText } = proposal.tasks[index];
    return { ...draft, milestone, source, exitText };
  });
  const bases = reviewedBases(proposal.revision);
  let text;
  try {
    text = renderProposal({ ...proposal, tasks });
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    throw new UsageError('Malformed review draft. Regenerate it with context --proposal');
  }
  if (text !== proposal.text) throw new UsageError('Draft fields differ from the review text. Regenerate with context --proposal');
  return { text, tasks, requirement: proposal.requirement, bases, extension };
}

// Derive only from the reviewed fields. The preview is a point-in-time
// comparison and older saved proposals may have no preview at all.
export function proposalChange({ requirement, tasks: added, extension }, decision, by) {
  const tasks = [...added];
  for (const { id, before, fields } of extension?.updates ?? []) {
    tasks.push({ key: id, title: before.title, scope: before.scope, acceptance: fields.acceptance ?? before.acceptance });
  }
  const spec = `RECORD#${decision}`;
  const title = requirement.length <= 200 && !/[|\r\n]/.test(requirement) ? requirement : tasks[0].title;
  const scope = [...new Set(tasks.flatMap((task) => task.scope))].join(', ');
  const acceptance = tasks.length === 1 ? tasks[0].acceptance
    : tasks.map((task) => `${task.key}: ${task.acceptance}`).join('; ');
  return {
    title, scope, spec, by,
    acceptance: acceptance.length <= 2000 ? acceptance : `Meet the acceptance criteria for all ${tasks.length} tasks in ${spec}`
  };
}

export function proposalRows(proposal, { tasks, milestones, record, records, change, taskIdMode, leases }) {
  if (record.kind !== 'decision' || record.fromTask || record.status !== 'resolved' || record.followUp !== 'required' ||
      record.text !== proposal.text || !record.resolvedBy || parseActor(record.resolvedBy).role !== 'human') {
    throw new RefusedError('PROPOSAL_UNCONFIRMED', `${record.id} needs a human decision on this exact proposal with follow-up required`);
  }
  const refs = [`RECORD#${record.id}`, ...carriedDecisions(proposal.bases, records)];
  const linked = tasks.filter((task) => task.source?.split(',').some((ref) => refs.includes(ref.trim())));
  if (linked.length) {
    const used = linked[0].source.split(',').map((ref) => ref.trim()).find((ref) => refs.includes(ref));
    throw new RefusedError('PROPOSAL_ALREADY_LINKED', `${used} already has tasks`, { tasks: linked.map((task) => task.id) });
  }
  checkRevision(record, records, tasks);
  if (proposal.extension) refs.push(`RECORD#${proposal.extension.decision}`);
  const scope = parseScope(change.scope).filter((path) => !isScopeProse(path));
  function checkScope(key, paths) {
    for (const path of paths) {
      if (isScopeProse(path) || !scope.some((prefix) => covers(prefix, path))) {
        throw new RefusedError('PROPOSAL_SCOPE', `${key} needs a writable path covered by ${change.id}: ${path}`);
      }
    }
  }
  const available = new Map(tasks.filter((task) => task.status !== 'canceled').map((task) => [task.id, task.id]));
  const ids = {};
  const added = [];
  for (const draft of proposal.tasks) {
    const milestone = milestones.find((item) => item.id === draft.milestone);
    const exit = milestone?.criteria.find((item) => item.index === draft.exit);
    if (!exit || exit.checked || milestone.declared === 'done' || exit.text !== draft.exitText) {
      throw new RefusedError('PROPOSAL_STALE', `${draft.source} changed or closed since review`);
    }
    checkScope(draft.key, draft.scope);
    const dependsOn = draft.dependsOn.map((id) => {
      if (!available.has(id)) throw new UsageError(`${draft.key} needs a non-canceled task or earlier draft, got '${id}'`);
      return available.get(id);
    });
    const id = nextTaskId([...tasks, ...added], taskIdMode);
    ids[draft.key] = id;
    available.set(draft.key, id);
    added.push({
      id, milestone: draft.milestone, title: draft.title, role: 'executor', scope: draft.scope, dependsOn,
      acceptance: draft.acceptance, verification: draft.verification, status: 'todo', priority: 'medium',
      parent: null, source: [...refs, draft.source, `CHANGE#${change.id}`].join(',')
    });
  }
  const batch = { ids, tasks: added, count: added.length };
  if (proposal.extension) {
    batch.updated = extensionUpdates(proposal.extension, proposal.tasks,
      { records, tasks, milestones, leases }, ids, [...refs, `CHANGE#${change.id}`]);
    for (const { id, before } of proposal.extension.updates) checkScope(id, before.scope);
  }
  return batch;
}
