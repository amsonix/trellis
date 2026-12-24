import { extensionHeader, revisionHeader } from './revision.mjs';

const WIDE = [
  [0x1100, 0x115f],
  [0x2329, 0x232a],
  [0x2e80, 0xa4cf],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe10, 0xfe19],
  [0xfe30, 0xfe6f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
  [0x1f300, 0x1f64f],
  [0x1f900, 0x1f9ff],
  [0x20000, 0x3fffd]
];

function isWide(code) {
  return WIDE.some(([start, end]) => code >= start && code <= end);
}

function isZero(code) {
  return code === 0x200d || code === 0xfe0f || (code >= 0x0300 && code <= 0x036f);
}

export function displayWidth(value) {
  let width = 0;
  for (const character of String(value ?? '')) {
    const code = character.codePointAt(0);
    if (character === '\n' || character === '\r' || character === '\t') continue;
    if (isZero(code)) continue;
    if (code < 0x20) continue;
    width += isWide(code) ? 2 : 1;
  }
  return width;
}

export function stripMarkdown(value) {
  return String(value ?? '')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function clipDisplay(value, width) {
  if (width <= 0) return '';
  if (displayWidth(value) <= width) return value;
  let out = '';
  let used = 0;
  for (const character of String(value)) {
    const size = displayWidth(character);
    if (used + size > width - 1) break;
    out += character;
    used += size;
  }
  return `${out}…`;
}

export function padDisplay(value, width) {
  const clipped = clipDisplay(String(value ?? ''), width);
  return `${clipped}${' '.repeat(Math.max(0, width - displayWidth(clipped)))}`;
}

export function gateLabel(gate) {
  const task = gate.task ? ` for ${gate.task}` : '';
  const stale = gate.stale ? (gate.blocked ? ' [STALE]' : ' [STALE — re-approve]') : '';
  const state = gate.preview ? ' [preview]' : gate.blocked ? ' [blocked]' : '';
  return `${gate.id} ${stripMarkdown(gate.title)}${task}${stale}${state}`;
}

export function renderStatusPanel(data) {
  const lines = [];
  lines.push(`${stripMarkdown(data.project.name)} (${data.project.profile})`);
  const gates = Object.values(data.gates ?? {});
  const passed = gates.filter((gate) => gate.status === 'passed' || gate.status === 'waived').length;
  lines.push(`stage: ${data.stage}   gates: ${passed}/${gates.length} passed`);
  const tasks = data.tasks ?? {};
  lines.push(
    `tasks: done ${tasks.done}  canceled ${tasks.canceled}  in_progress ${tasks.in_progress}  ` +
      `todo ${tasks.todo}  ready ${tasks.ready}  | records: ${data.health?.records?.open ?? data.records?.open ?? 0} open`
  );
  const summary = data.checks?.summary ?? {};
  lines.push(`checks: ${summary.pass} pass  ${summary.warn} warn  ${summary.fail} fail  ${summary.unavailable} unavailable`);
  const leases = data.leases ?? [];
  const oldest = leases
    .map((lease) => Math.max(0, Math.floor((Date.now() - Date.parse(lease.createdAt)) / 60000)))
    .reduce((max, value) => Math.max(max, value), 0);
  lines.push(`leases: ${leases.length} held${leases.length > 0 ? `  (oldest ${oldest}m)` : ''}`);
  if (data.health?.board) {
    const kb = Math.round(data.health.board.bytes / 1024);
    lines.push(`board: ${data.health.board.rows} rows, ${kb} KB, largest row ${data.health.board.maxRowBytes} B`);
  }

  const attention = data.attention ?? [];
  for (const item of attention.slice(0, 3)) {
    lines.push(`attention: [${item.code}] ${stripMarkdown(item.message)}`);
  }
  if (attention.length > 3) lines.push(`attention: +${attention.length - 3} more`);

  const next = data.next ?? {};
  if (next.kind === 'gate') {
    lines.push(`next: gate ${gateLabel(next.gate)}`);
    if (next.command) lines.push(`  ${next.command}`);
  } else if (next.kind === 'tasks') {
    lines.push(`next: ${next.tasksTotal ?? next.candidateCount ?? 0} task(s) ready; run trellis next for candidates`);
  } else lines.push(`next: waiting${next.reason ? ` (${stripMarkdown(next.reason)})` : ''}`);

  const width = Math.min(100, Math.max(48, ...lines.map((line) => displayWidth(line))));
  const top = `┌${'─'.repeat(width + 2)}┐`;
  const bottom = `└${'─'.repeat(width + 2)}┘`;
  const body = lines.map((line) => `│ ${padDisplay(line, width)} │`);
  return [top, ...body, bottom].join('\n');
}

// --json is a machine contract, so it always wins; --panel is explicit, and a
// terminal gets the compact view by default for the commands that opt in.
export function preferPanel({ panel = false, json = false, isTTY = false } = {}) {
  if (json) return false;
  return Boolean(panel || isTTY);
}

export function renderAssessment(review) {
  const lines = [`Request: ${review.requirement}`];
  if (review.scope.length) lines.push(`Scope: ${review.scope.join(', ')}`);
  const groups = ['tasks', 'records', 'changes', 'milestones'];
  const summary = groups.map((key) => {
    const page = review[key];
    return `${key} ${page.truncated ? page.items.length + '/' : ''}${page.total}`;
  });
  lines.push(`Related: ${summary.join(', ')}`);
  for (const task of review.tasks.items) {
    lines.push(`  ${task.id} [${task.status}] ${task.milestone} ${task.title} (${task.reasons.join(', ')})`);
    lines.push(`    Scope: ${task.scope.join(', ')}`);
    lines.push(`    Acceptance: ${task.acceptance}`);
    if (task.effectiveSource) lines.push(`    Source: ${task.effectiveSource}`);
    if (task.parent) lines.push(`    Parent: ${task.parent}`);
    if (task.children.length) lines.push(`    Children: ${task.children.join(', ')}`);
    if (task.dependsOn.length) lines.push(`    Depends on: ${task.dependsOn.join(', ')}`);
    if (task.dependents.length) lines.push(`    Required by: ${task.dependents.join(', ')}`);
  }
  for (const record of review.records.items) {
    lines.push(`  ${record.id} [${record.kind}, ${record.status}] ${record.text} (${record.reasons.join(', ')})`);
    if (record.resolution) {
      const followUp = record.followUp ? ` (follow-up: ${record.followUp})` : '';
      lines.push(`    ${record.resolution}${followUp}`);
    }
  }
  for (const change of review.changes.items) {
    lines.push(`  ${change.id} [${change.status}] ${change.title} (${change.reasons.join(', ')})`);
  }
  for (const item of review.milestones.items) {
    lines.push(`  ${item.title} [${item.declared}] (${item.reasons.join(', ')})`);
    for (const exit of item.criteria) {
      const linked = exit.tasks.length > 5 ? `${exit.tasks.length} linked tasks` : exit.tasks.join(', ');
      const label = clipDisplay(stripMarkdown(exit.text), 120);
      lines.push(`    ${exit.source} [${linked || 'no linked task'}] ${label}`);
    }
  }
  lines.push(...impactLines(review));
  if (groups.some((key) => review[key].truncated)) {
    lines.push('Results truncated. Use --limit 0 for all matches.');
  }
  lines.push(review.guidance);
  return lines.join('\n');
}

function impactLines(review) {
  const lines = [];
  for (const lease of review.leaseConflicts) lines.push(`Lease overlap: ${lease.taskId} held by ${lease.actor}`);
  const gates = review.gates;
  if (gates.alreadyStale.length) lines.push(`Already stale: ${gates.alreadyStale.join(', ')}`);
  if (gates.ifProjectChanges.length) lines.push(`PROJECT edits would stale ${gates.ifProjectChanges.join(', ')}`);
  if (gates.ifRoadmapStructureChanges.length) lines.push(`ROADMAP structure edits would stale ${gates.ifRoadmapStructureChanges.join(', ')}`);
  if (gates.ifChangeTaskAdded.length) lines.push(`A new change task would stale ${gates.ifChangeTaskAdded.join(', ')}`);
  return lines;
}

function proposalDiffLines({ diff, tasks, reuse, milestone, extension }) {
  const { scope, outsideReuse, dependencies, overlaps, coverage } = diff;
  const lines = [`If registered: +${tasks.length} task${tasks.length === 1 ? '' : 's'}  |  Scope: ${scope.join(', ') || 'TBD'}`];
  if (extension) lines.push(`  Existing tasks to update: ${extension.updates.length}`);
  if (outsideReuse.length) lines.push(`  Outside ${reuse.id}: ${outsideReuse.join(', ')}`);
  if (coverage) {
    const { before, after, total, exits } = coverage;
    lines.push(`  ${milestone.id} exits linked by Source: ${before}/${total} → ${after}/${total}`);
    for (const { source, existing, drafts, checked } of exits) {
      const current = existing.length ? `linked by ${existing.join(', ')}` : 'unlinked';
      const action = checked ? 'checked, choose an open exit for' : 'add';
      lines.push(`    ${source} (${current}): ${action} ${drafts.join(', ')}`);
    }
  }
  const missing = tasks.filter((task) => !task.source).map((task) => task.key);
  if (missing.length) lines.push(`  Exit needed: ${missing.join(', ')}`);
  for (const { task, needs, status } of dependencies) lines.push(`  ${task} needs ${needs} [${status}]`);
  if (overlaps.total) {
    const count = overlaps.items.length === overlaps.total ? overlaps.total : `${overlaps.items.length} of ${overlaps.total}`;
    lines.push(`  Potential parallel writes (${count}):`);
    for (const item of overlaps.items) {
      lines.push(`    ${item.tasks.join(' / ')}: ${item.domains.join(' / ')}`);
    }
  }
  return lines;
}

function revisionLines({ bases, keys, changes, reconciles }) {
  const lines = ['Revision for fresh human confirmation'];
  if (reconciles) {
    lines.push(`  Choose ${bases[0].decision} over ${reconciles.join(', ')} without importing their tasks.`,
      '  Confirm only if the proposed tasks cover all required follow-ups.');
  }
  if (bases.some((base) => base.decision)) {
    const ids = bases.map((base) => base.decision).filter(Boolean);
    lines.push(`  Resolve ${ids.join(', ')} first. This batch will also fulfill their required follow-ups.`);
  }
  const display = (value) => Array.isArray(value) ? value.join(', ') || 'none' : value;
  for (const { key, fields } of changes) {
    const next = keys[key];
    if (!next) {
      lines.push(`  ${key} removed: ${fields.title.before} (${display(fields.scope.before)}, ${fields.source.before})`);
      continue;
    }
    lines.push(next === key ? `  ${key}` : `  ${key} -> ${next}`);
    for (const [field, { before, after }] of Object.entries(fields)) {
      const label = field === 'dependsOn' ? 'dependsOn (original keys)' : field;
      lines.push(`    ${label}: ${display(before)} -> ${display(after)}`);
    }
  }
  return [...lines, ''];
}

export function renderProposal(proposal) {
  const { reuse, record, milestone } = proposal;
  const lines = [`Draft for review: ${proposal.requirement}`];
  if (proposal.extension) {
    const { keep, updates } = proposal.extension;
    lines.unshift(extensionHeader(proposal.extension));
    lines.push(`Keep: ${keep.join(', ') || 'none'}`);
    for (const { id, before, fields, exits } of updates) {
      lines.push(`Update ${id} [${before.status}] ${before.milestone} ${before.title}`,
        `  Scope: ${before.scope.join(', ')}  |  Source: ${before.source}`,
        `  Role: ${before.role}  |  Parent: ${before.parent ?? '-'}`);
      for (const exit of exits) lines.push(`  Exit ${exit.index}: ${exit.text}`);
      for (const key of ['acceptance', 'verification', 'dependsOn']) {
        const change = Object.hasOwn(fields, key) ? ` -> ${JSON.stringify(fields[key])}` : '';
        lines.push(`  ${key}: ${JSON.stringify(before[key])}${change}`);
      }
    }
    lines.push('');
  }
  if (proposal.revision) {
    lines.unshift(revisionHeader(proposal.revision.bases));
    lines.push(...revisionLines(proposal.revision));
  }
  const impact = impactLines(proposal);
  if (proposal.diff) lines.push(...proposalDiffLines(proposal), ...impact, '');
  if (reuse) {
    lines.push(`Check reuse: ${reuse.id} [${reuse.status}] ${reuse.milestone} ${reuse.title} (${reuse.reasons.join(', ')})`);
    lines.push(`  Existing acceptance: ${reuse.acceptance}`);
    lines.push(`  Existing scope: ${reuse.scope.join(', ')}`);
    if (reuse.effectiveSource) lines.push(`  Existing source: ${reuse.effectiveSource}`);
    if (reuse.parent) lines.push(`  Parent: ${reuse.parent}`);
    if (reuse.dependsOn.length) lines.push(`  Depends on: ${reuse.dependsOn.join(', ')}`);
  } else if (!proposal.extension) {
    lines.push('No open task matched the request text. Check related records and prior work.');
  }
  if (record) {
    lines.push(`Record to review: ${record.id} [${record.kind}, ${record.status}] ${record.text}`);
    if (record.resolution) lines.push(`  Resolution: ${record.resolution} (${record.followUp ?? 'unspecified'})`);
  }
  if (milestone) {
    const status = milestone.status === 'done' ? 'closed' : milestone.status;
    lines.push(`Milestone: ${milestone.title} [${status}] (${milestone.basis})`);
  }
  if (proposal.tasks.length) lines.push('', 'If new work is needed:');
  for (const task of proposal.tasks) {
    lines.push(`  ${task.key}  ${task.title ?? 'TBD'}`);
    lines.push(`    Scope: ${task.scope.join(', ') || 'TBD'}  |  Source: ${task.source ?? 'TBD'}`);
    if (task.exitText) lines.push(`    Exit: ${task.exitText}`);
    lines.push(`    Acceptance: ${task.acceptance ?? 'TBD'}`);
    lines.push(`    Verification: ${task.verification ?? 'TBD'}`);
    lines.push(`    Depends on: ${task.dependsOn.join(', ') || 'none proposed'}`);
  }
  // Existing decisions bind the original review text, including impact order.
  if (!proposal.diff && impact.length) lines.push('', ...impact);
  lines.push('', 'Questions for review', ...proposal.questions.map((question) => `- ${question}`));
  if (proposal.phase === 'post-plan') {
    lines.push('Use Parent or follow-up for in-scope detail. For new scope, get human confirmation on a global decision before registering a change and tasks.');
  } else {
    lines.push('Clarify acceptance in PROJECT and review the plan against ROADMAP exits.');
  }
  return lines.join('\n');
}

function proposalHistory({ history, changes }) {
  const lines = [];
  for (const item of history) {
    const revised = item.supersededBy.length ? ` -> ${item.supersededBy.join(', ')}` : '';
    const resolution = item.resolution ? `  ${item.resolvedBy}: ${item.resolution}` : '';
    lines.push(`  ${item.id} [${item.followUp ?? item.status}]${revised}${resolution}`);
    if (item.extends) lines.push(`    Extends ${item.extends}: ${item.requirement}`);
  }
  for (const change of changes) lines.push(`  ${change.id} [${change.status}] ${change.title}`);
  return lines;
}

function projectGateLine(projectGates) {
  const gates = projectGates.map(({ id, status, stale, drift }) =>
    `${id} ${status}${stale ? ' (stale)' : ''}${drift ? ' (drift)' : ''}`);
  return gates.length ? `Project gates: ${gates.join(', ')}` : '';
}

function impactTaskLines(task) {
  const hints = [...task.reasons];
  if (!task.linked) hints.push('outside proposal');
  if (task.textMatch) hints.push('text match');
  const lines = [
    `  ${task.id} [${task.status}] ${task.title}  ${task.milestone}  ${task.scope.join(', ')}  (${hints.join(', ')})`,
    `    Source: ${task.effectiveSource || '-'}`
  ];
  for (const exit of task.exits) lines.push(`    ${task.milestone}/exit-${exit.index} [${exit.checked ? 'x' : ' '}] ${exit.text}`);
  if (task.coverage.explicit) {
    for (const item of task.coverage.items) lines.push(`    ${item.id}: ${item.text}  ${item.evidence.join(', ') || 'uncovered'}`);
  } else lines.push(`    Acceptance: ${task.acceptance}`);
  lines.push(`    Verify: ${task.verification}  [${task.verified ? 'verified' : 'unverified'}]  G5 ${task.g5}`);
  if (task.evidence.length) lines.push(`    Evidence: ${task.evidence.map((item) => `${item.id} ${item.verdict}`).join(', ')}`);
  if (task.stale.length) lines.push(`    Stale evidence: ${task.stale.join(', ')}`);
  if (task.review) {
    const { reason, verifyCommand, reopenPreview } = task.review;
    lines.push(`    Review: ${reason}`, `    Check recorded evidence: ${verifyCommand}`);
    if (reopenPreview) lines.push(`    If an original criterion is confirmed unmet: ${reopenPreview}`);
  }
  if (task.ifStructureChanges.length) lines.push(`    Task structure edit would invalidate: ${task.ifStructureChanges.join(', ')}`);
  const { drift, stale } = task.ifTextChanges;
  if (drift.length) lines.push(`    Text edit would cause drift: ${drift.join(', ')}`);
  if (stale.length) lines.push(`    Text edit would invalidate: ${stale.join(', ')}`);
  return lines;
}

export function renderProposalImpact({ target, requirement, scope, proposals, projectGates, gateImpact }) {
  if (!proposals.length) return `No proposals linked to ${target}.`;
  const lines = [`Proposed change: ${requirement}`];
  if (scope.length) lines.push(`Starting scope: ${scope.join(', ')}`);
  for (const proposal of proposals) {
    const { tasks, otherTasks, passesToReview, ifReopenedClearsG5, next, reviewPlan } = proposal;
    lines.push('', `Original: ${proposal.requirement}`, ...proposalHistory(proposal));
    for (const issue of proposal.issues) lines.push(`  ${issue.record} ${issue.code} [${issue.severity}]`);
    lines.push(`Review candidates: ${tasks.length}  Current passes to review: ${passesToReview}`);
    for (const task of tasks) lines.push(...impactTaskLines(task));
    if (otherTasks.length) lines.push(`Other linked tasks to check for reuse: ${otherTasks.join(', ')}`);
    if (ifReopenedClearsG5.length) lines.push(`Reopening would clear G5: ${ifReopenedClearsG5.join(', ')}. Seek fresh independent review after repair.`);
    if (reviewPlan) {
      if (reviewPlan.keep.length) lines.push(`Plan keep: ${reviewPlan.keep.join(', ')}`);
      if (reviewPlan.reverify.length) lines.push(`Plan reverify: ${reviewPlan.reverify.join(', ')}`);
      if (reviewPlan.regression.length) lines.push(`Plan regression: ${reviewPlan.regression.join(', ')}`);
      if (reviewPlan.checkContext.length) lines.push(`Plan check context: ${reviewPlan.checkContext.join(', ')}`);
      if (reviewPlan.reopenCandidates.length) lines.push(`Plan reopen candidates: ${reviewPlan.reopenCandidates.join(', ')}`);
      lines.push(`Developer confirmation: ${reviewPlan.confirmation}`);
    }
    lines.push(`Next: ${next.reason}`, `  ${next.command}`);
    if (next.confirmation) lines.push(`Confirm with the developer: ${next.confirmation}`);
  }
  lines.push('', projectGateLine(projectGates));
  const { alreadyStale, ifProjectChanges, ifRoadmapStructureChanges, ifChangeTaskAdded, ifTaskReopened } = gateImpact;
  if (ifTaskReopened) lines.push(ifTaskReopened);
  if (alreadyStale.length) lines.push(`Already stale: ${alreadyStale.join(', ')}`);
  if (ifProjectChanges.length) lines.push(`PROJECT changes would invalidate: ${ifProjectChanges.join(', ')}`);
  if (ifRoadmapStructureChanges.length) lines.push(`ROADMAP structure changes would invalidate: ${ifRoadmapStructureChanges.join(', ')}`);
  if (ifChangeTaskAdded.length) lines.push(`Adding a change task would invalidate: ${ifChangeTaskAdded.join(', ')}`);
  return lines.join('\n').trimEnd();
}

export function renderProposalStatus({ target, proposals, projectGates }) {
  if (!proposals.length) return `No proposals linked to ${target}.`;
  const lines = [];
  for (const proposal of proposals) {
    const { requirement, status, milestones, tasks, progress, pendingReviews, issues, next } = proposal;
    lines.push(`${requirement} [${status}]  ${milestones.join(', ')}`.trimEnd());
    lines.push(...proposalHistory(proposal));
    for (const task of tasks) {
      const detail = [task.id, `[${task.status}]`, task.title];
      if (task.coverage?.explicit) detail.push(`${task.coverage.covered}/${task.coverage.total} criteria`);
      if (task.verified) detail.push('verified');
      const checks = task.checks?.filter((check) =>
        check.code !== 'EVIDENCE_MISSING' || !['todo', 'ready'].includes(task.status));
      if (checks?.length) detail.push(checks.map((check) => check.code).join(', '));
      if (task.g5 && task.g5 !== 'pending') detail.push(`G5 ${task.g5}`);
      lines.push(`  ${detail.join('  ')}`);
    }
    const { done, total, verified, canceled, covered, criteria } = progress;
    if (tasks.length) {
      lines.push(`Tasks: ${done}/${total} done, ${verified}/${total} verified, ${canceled} canceled`);
      if (criteria) lines.push(`Numbered criteria: ${covered}/${criteria} covered`);
    }
    if (pendingReviews.length) lines.push(`Awaiting G5: ${pendingReviews.join(', ')}`);
    if (issues.length) {
      const summary = issues.map((item) => `${item.record} ${item.code} [${item.severity}]`);
      lines.push(`Integration issues (${issues.length}): ${summary.join(', ')}`);
    }
    lines.push(`Next: ${next.reason} — ${next.command}`, '');
  }
  lines.push(projectGateLine(projectGates));
  return lines.join('\n').trimEnd();
}

export function renderStoredProposal(data) {
  const status = (record) => record.followUp ?? record.status;
  if (data.proposal) {
    const history = data.history.map((item) => `${item.id} [${status(item)}${item.hasProposal ? '' : ', text only'}]`);
    const lines = [`${data.decision} [${status(data)}]`, `History: ${history.join(', ')}`];
    if (data.resolution) lines.push(`${data.resolvedBy}: ${data.resolution}`);
    return [...lines, '', data.proposal.text].join('\n');
  }
  const basis = data.comparedBy === 'extension' ? 'by registered task and new draft' :
    data.comparedBy === 'revision' ? 'by revision mapping' : 'by displayed draft key';
  const lines = [`${data.before.id} -> ${data.after.id} · ${basis}`];
  for (const item of [data.before, data.after]) {
    lines.push(`${item.id} [${status(item)}] ${item.requirement}`);
    if (item.resolution) lines.push(`  ${item.resolution}`);
  }
  if (!data.changes.length) lines.push('No task field changes.');
  const display = (value) => Array.isArray(value) ? value.join(', ') || 'none' : value ?? '—';
  for (const { key, newKey, fields } of data.changes) {
    let label = key;
    if (!newKey) label += ' removed';
    else if (fields.title?.before === null) label += ' added';
    else if (newKey !== key) label += ` -> ${newKey}`;
    lines.push(label);
    for (const [field, { before, after }] of Object.entries(fields)) {
      lines.push(`  ${field}: ${display(before)} -> ${display(after)}`);
    }
  }
  return lines.join('\n');
}

export function renderApproval({ project, stage, role, approval: gate }) {
  const lines = [`Approval: ${project.name} · ${stage}${role ? ` · ${role}` : ''}`];
  if (!gate) return [...lines, 'No gate selected. See trellis context --inbox.'].join('\n');
  const { previous, changed, taskDetail, tasks, evidence, integration, blockers, warnings } = gate;
  lines.push(`${gateLabel(gate)} · ${gate.approvers.join(' / ')}`, gate.summary,
    `Read: ${gate.read.join(', ')}`, `Guide: ${gate.guide}`);
  if (previous) {
    const expiry = previous.until ? ` · until ${previous.until}` : '';
    lines.push(`Previous: ${previous.status} · ${previous.approvedBy} · ${previous.at}${expiry}`);
  }
  if (changed.length) lines.push(`Changed: ${changed.join(', ')}`);
  if (taskDetail) {
    lines.push(`${taskDetail.id} ${taskDetail.title} · ${taskDetail.status}`,
      `Scope: ${taskDetail.scope.join(', ')}`, `Acceptance: ${taskDetail.acceptance}`,
      `Verification: ${taskDetail.verification}`);
  }
  if (tasks) lines.push(`Tasks: ${tasks.done}/${tasks.total} done · ${tasks.canceled} canceled`);
  if (integration) {
    lines.push(`G6 at integration: ${integration.status} · ${integration.approvedBy} · ${integration.at}`);
    if (integration.commit) lines.push(`  Commit: ${integration.commit}`);
    const prior = integration.evidence;
    if (prior) lines.push(`  Evidence then: ${prior.passing}/${prior.total} passing · ${prior.failing} failing`);
  }
  if (evidence) {
    if (evidence.head) lines.push(`HEAD: ${evidence.head}`);
    lines.push(`Evidence: ${evidence.passing} passing · ${evidence.failing} failing · ` +
      `${evidence.inconclusive} inconclusive · ${evidence.stale} stale`);
    for (const item of evidence.items) {
      const verdict = item.stale ? `stale ${item.verdict}` : item.verdict;
      const proves = item.proves ? ` · proves ${item.proves}` : '';
      lines.push(`  ${item.taskId} ${item.id} ${item.kind} ${verdict} · ${item.producedBy} · ${item.verificationLevel}${proves}`);
    }
  }
  lines.push(`Preflight: ${gate.checks.pass} passed · ${blockers.total} blocking · ${warnings.total} warnings`);
  for (const check of [...blockers.items, ...warnings.items]) {
    lines.push(`  ${check.code}  ${check.message}`);
    if (check.command) lines.push(`    ${check.command}`);
  }
  if (blockers.truncated || warnings.truncated || evidence?.truncated) lines.push('Use --limit 0 to show all items.');
  if (!gate.blocked) lines.push(`For an independent approver: ${gate.command}`);
  return lines.join('\n');
}

export function renderInbox({ project, stage, role, inbox }) {
  const lines = [`Inbox: ${project.name} · ${stage}${role ? ` · ${role}` : ''}`];
  const { gate, decisions, followUps, gaps, checks, leaseConflicts } = inbox;
  let truncated = false;
  function group(title, page, format) {
    if (!page.total) return;
    truncated ||= page.truncated;
    const count = page.truncated ? `${page.items.length}/${page.total}` : page.total;
    lines.push(`${title} (${count})`);
    for (const item of page.items) lines.push(`  ${format(item)}`);
  }
  const compact = (text) => clipDisplay(stripMarkdown(text), 80);
  const checkLine = (check) => `${check.code}  ${check.record ?? compact(check.message)}`;
  if (gate) {
    lines.push(`Gate: ${gateLabel(gate)} · ${gate.approvers.join(' / ')}`, `  ${gate.command}`);
    group('Gate blockers', gate.blockers, checkLine);
  }
  function versionLabel({ revision, commands }) {
    if (!revision) return '';
    const { bases, conflictsWith, supersededBy } = revision;
    if (supersededBy.length) return ` · superseded by ${supersededBy.join(', ')}`;
    if (revision.extends) return ` · extends ${revision.extends}`;
    const base = bases.length ? ` · revises ${bases.join(', ')}` : '';
    if (!conflictsWith.length) return base;
    return `${base} · conflict with ${conflictsWith.join(', ')}\n    ${commands.reconcile}`;
  }
  group('Human decisions', decisions, (item) =>
    `${item.commands.proposal ?? item.commands.show} [${item.fromTask ?? 'project'}] ${compact(item.text)}${versionLabel(item)}`);
  group('Required follow-ups', followUps, (item) => {
    const reason = item.blocksG6 ? 'missing Source' : 'only canceled tasks';
    const summary = item.revision?.bases.length || item.revision?.extends ? `${compact(item.text)} · ${compact(item.resolution)}` : compact(item.resolution);
    return `${item.commands.proposal ?? item.commands.show} [${reason}: ${item.source}] ${summary}${versionLabel(item)}`;
  });
  group('Open gaps', gaps, (item) =>
    `${item.commands.show} [${item.severity}${item.blocksG6 ? ', blocks G6' : ''}] ${compact(item.text)}`);
  group('Other failing checks', checks, checkLine);
  group('Lease conflicts', leaseConflicts, (item) => `${item.id} held up by ${item.heldBy.join(', ')}`);
  if (lines.length === 1) lines.push('No pending items.');
  if (truncated) lines.push('Use --limit 0 to show all items.');
  return lines.join('\n');
}

export function renderContextPanel(data) {
  const lines = [];
  lines.push(`${stripMarkdown(data.project.name)} (${data.project.profile})`);
  lines.push(`stage: ${data.stage}${data.role ? `   role: ${data.role}` : ''}`);
  if (data.gate) {
    const needs = data.gate.needsUser ? '   NEEDS USER' : '';
    lines.push(`gate: ${gateLabel(data.gate)} [${data.gate.status}]${needs}`);
  }

  const tasks = data.tasks ?? {};
  lines.push(
    `tasks: ${tasks.totalReady ?? 0} ready   ${(tasks.active ?? []).length} active   ` +
      `${(tasks.excluded ?? []).length} lease conflict(s)`
  );
  for (const task of (tasks.candidates ?? []).slice(0, 3)) {
    lines.push(`  next ${task.id} ${stripMarkdown(task.title)} (${task.role})`);
  }
  for (const task of (tasks.active ?? []).slice(0, 3)) {
    lines.push(`  active ${task.id}${task.lease ? ` ${task.lease.actor}` : ' (no lease)'}`);
  }
  for (const item of (tasks.excluded ?? []).slice(0, 3)) {
    lines.push(`  blocked ${item.id} by ${item.heldBy.join(', ')}`);
  }

  const records = data.records ?? {};
  lines.push(
    `records: ${records.openTotal ?? 0} open   ${records.decisionsTotal ?? records.decisionsNeedingHuman?.length ?? 0} decision(s) need a human`
  );
  if (records.openTotal) lines.push('  trellis context --inbox');
  for (const record of (records.decisionsNeedingHuman ?? []).slice(0, 2)) {
    lines.push(`  ${record.id} ${stripMarkdown(record.text)}`);
  }

  const leases = data.leases ?? {};
  lines.push(`leases: ${leases.heldTotal ?? 0} held   ${(leases.mine ?? []).length} mine`);
  const summary = data.checks?.summary ?? {};
  lines.push(`checks: ${summary.pass} pass  ${summary.warn} warn  ${summary.fail} fail  ${summary.unavailable} unavailable`);
  for (const check of (data.checks?.blocking ?? []).slice(0, 2)) {
    lines.push(`  ${check.severity} ${check.code}: ${stripMarkdown(check.message)}`);
  }
  lines.push('next:');
  lines.push(`  ${data.next?.command ?? ''}`);
  if (data.next?.reason) lines.push(`  (${stripMarkdown(data.next.reason)})`);

  const width = Math.min(100, Math.max(48, ...lines.map((line) => displayWidth(line))));
  const top = `┌${'─'.repeat(width + 2)}┐`;
  const bottom = `└${'─'.repeat(width + 2)}┘`;
  const body = lines.map((line) => `│ ${padDisplay(line, width)} │`);
  const panel = [top, ...body, bottom].join('\n');
  const review = data.intake?.assessment;
  return review ? `${panel}\n${renderAssessment(review)}` : panel;
}
