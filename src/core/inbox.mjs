import { hasBlocking } from './checks.mjs';
import { ARTIFACTS } from './artifacts.mjs';
import { GATE_DEFS, META_DIR } from './constants.mjs';
import { GATE_DEPENDENCIES, gateStatus, integrationRecordChecks } from './gates.mjs';
import { clampText, paginate, recordCard } from './page.mjs';
import { revisionIndex } from './revision.mjs';

export function approvalCommand(gate, role = gate.approvers[0]) {
  const target = gate.task ? ` --task ${gate.task}` : '';
  return `trellis gate ${gate.id}${target} --approve --by ${role}:<name>`;
}

export function decisionCommand(id, followUp) {
  return `trellis record resolve ${id} --resolution "<decision>" --follow-up ${followUp} --by human:<name>`;
}

function recordItem(record, check, version) {
  const commands = { show: `trellis record show ${record.id}` };
  if (record.hasProposal) {
    commands.proposal = `trellis proposal show ${record.id}`;
    commands.status = `trellis proposal status ${record.id}`;
  }
  const card = recordCard(record);
  if (version) {
    const { bases, title, supersededBy, conflictsWith } = version;
    card.revision = { bases: bases.map((base) => base.decision).filter(Boolean), supersededBy, conflictsWith };
    if (version.extends) card.revision.extends = version.extends;
    if (title) {
      card.text = clampText(title);
      card.textTruncated = true;
    }
    if (conflictsWith.length) {
      commands.reconcile = record.hasProposal
        ? `trellis proposal revise ${record.id} --reconcile --json`
        : `trellis context --from-proposal chosen.json --decision ${record.id} --reconcile --json`;
    }
  }
  if (record.kind === 'decision' && record.status === 'open') {
    commands.required = decisionCommand(record.id, 'required');
    commands.none = decisionCommand(record.id, 'none');
  }
  return {
    ...card, owner: record.owner, code: check.code, blocksG6: hasBlocking([check]),
    ...(record.status === 'resolved' ? { source: `RECORD#${record.id}` } : {}),
    commands
  };
}

function checkItem({ code, severity, message, record = null, task = null, artifact = null, gate = null, evidence }) {
  if (code === 'RESEARCH_REQUIRED_OR_WAIVE') message = 'RESEARCH.md is missing';
  if (code === 'EVIDENCE_FAIL') message = `task ${task} has failing evidence ${evidence}`;
  return { code, severity, message: clampText(message), record, task, artifact, gate };
}

function inspectBlocker(gate, check) {
  if (gate.id === 'G5') return `trellis verify ${gate.task}`;
  if (check.task && check.code.startsWith('EVIDENCE_')) return `trellis verify ${check.task}`;
  if (check.record) return `trellis record show ${check.record}`;
  if (check.task) return `trellis task show ${check.task} --context`;
  if (check.artifact) return `trellis doc check ${check.artifact}`;
  if (gate.id === 'G3') return 'trellis plan coverage --strict';
  return 'trellis next --json';
}

function checkKey(check) {
  return JSON.stringify([check.code, check.message, check.artifact, check.task, check.record]);
}

function gateCard(next, brief, blockers, limit) {
  if (next.kind !== 'gate') return null;
  const selected = brief.gate;
  const page = paginate(blockers, { limit });
  page.items = page.items.map((check) => ({ ...checkItem(check), command: inspectBlocker(selected, check) }));
  return {
    id: selected.id, title: selected.title, task: selected.task ?? null,
    approvers: selected.approvers, stale: Boolean(selected.stale), status: selected.status,
    blocked: blockers.length > 0, blockers: page,
    command: page.items[0]?.command ?? brief.commands.approve ?? next.command
  };
}

function decisionSummary(record) {
  if (!record?.approvedBy && !record?.at) return null;
  return {
    status: gateStatus(record), approvedBy: record.approvedBy ?? null, at: record.at ?? null,
    until: record.waiver?.until ?? null
  };
}

function integrationSummary(record) {
  const decision = decisionSummary(record);
  if (!decision) return null;
  const { commit = null, tasks = null, evidence = null } = record.provenance ?? {};
  return { ...decision, commit, tasks, evidence };
}

function evidenceSummary(preview, limit) {
  const current = preview.checked.flatMap((group) => group.items);
  const stale = preview.checked.flatMap((group) => group.stale);
  const failing = current.filter((item) => item.verdict === 'fail');
  const passing = current.filter((item) => item.verdict === 'pass');
  const inconclusive = current.filter((item) => item.verdict === 'inconclusive');
  const page = paginate([...failing, ...inconclusive, ...passing, ...stale], { limit });
  const staleStart = page.total - stale.length;
  return {
    ...page, head: preview.head ?? null, passing: passing.length, failing: failing.length,
    inconclusive: inconclusive.length, stale: stale.length,
    items: page.items.map(({ id, taskId, kind, verdict, producedBy, verificationLevel, proves }, index) => ({
      id, taskId, kind, verdict, producedBy, verificationLevel: verificationLevel ?? 'asserted',
      proves: proves ?? null, stale: index >= staleStart
    }))
  };
}

export function buildApproval({ next, brief, state, changes, counts, preview, limit = 5 }) {
  if (next.kind !== 'gate') return null;
  const gate = gateCard(next, brief, next.checks.filter((check) => hasBlocking([check])), limit);
  const { id, task } = gate;
  const artifacts = GATE_DEPENDENCIES[id];
  const paths = artifacts.map((key) => key === 'ADR' ? `${META_DIR}/docs/adr/*.md` : `${META_DIR}/${ARTIFACTS[key].path}`);
  const previous = task ? state.taskGates?.[task] : state.gates[id];
  const warnings = next.checks.filter((check) => check.severity === 'warn');
  return {
    ...gate, summary: GATE_DEFS[id].summary, guide: `trellis guide ${id}`,
    artifacts, read: [...new Set([...brief.read, ...paths])],
    previous: decisionSummary(previous), changed: changes.stale.find((item) => item.gate === id)?.changed ?? [],
    taskDetail: task ? brief.task : null, tasks: ['G3', 'G4', 'G6', 'G7'].includes(id) ? counts : null,
    evidence: ['G5', 'G6'].includes(id) ? evidenceSummary(preview, limit) : null,
    integration: id === 'G7' ? integrationSummary(state.gates.G6) : null,
    checks: next.summary, warnings: paginate(warnings.map(checkItem), { limit }),
    actions: gate.blocked ? [] : gate.approvers.map((role) => ({ role, command: approvalCommand(gate, role) }))
  };
}

export function buildInbox({ next, brief, checks, tasks, records, excluded, limit = 5 }) {
  const page = (items) => paginate(items, { limit });
  const gateResults = next.checks ?? [];
  const blockers = gateResults.filter((check) => hasBlocking([check]));
  const gate = gateCard(next, brief, blockers, limit);

  // A failing artifact or task review can occur in both check sets.
  const gateKeys = new Set(blockers.map(checkKey));
  const otherChecks = checks.filter((check) => {
    if (gate?.stale && check.code === 'GATE_STALE' && check.gate === gate.id) return false;
    return hasBlocking([check]) && !gateKeys.has(checkKey(check));
  });
  const obligations = gate?.id === 'G6' ? gateResults : integrationRecordChecks(records, tasks);
  const byId = new Map(obligations.map((check) => [check.record, check]));
  const versions = revisionIndex(records, tasks);
  const decisions = [];
  const followUps = [];
  const gaps = [];
  for (const record of records) {
    const check = byId.get(record.id);
    if (!check) continue;
    const item = recordItem(record, check, versions.get(record.id));
    if (record.kind === 'gap') gaps.push(item);
    else if (record.status === 'resolved') followUps.push(item);
    else decisions.push(item);
  }
  const blockingFirst = (a, b) => Number(b.blocksG6) - Number(a.blocksG6);
  const superseded = (item) => Boolean(item.revision?.supersededBy.length);
  followUps.sort((a, b) => blockingFirst(a, b) || Number(superseded(a)) - Number(superseded(b)));
  return {
    gate, decisions: page(decisions), followUps: page(followUps),
    gaps: page(gaps.sort(blockingFirst)), checks: page(otherChecks.map(checkItem)),
    leaseConflicts: page(excluded)
  };
}
