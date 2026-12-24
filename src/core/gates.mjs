import crypto from 'node:crypto';
import path from 'node:path';
import { GATE_DEFS, PROJECT_GATES, META_DIR } from './constants.mjs';
import { makeCheck, summarize } from './checks.mjs';
import { checkArtifact, readArtifact, ARTIFACTS } from './artifacts.mjs';
import { validateTasks, milestonesFromRoadmap, taskById, parseTasks } from './tasks.mjs';
import { listEvidence, verifyTaskEvidence } from './evidence.mjs';
import { adrReferenceIdsFromProject, coverageFor, projectAcceptanceFromMarkdown, researchReferencesFromMarkdown } from './coverage.mjs';
import { listRecords } from './records.mjs';
import { isChangeTask } from './changes.mjs';
import { listIntegrations } from './integrations.mjs';
import { loadState, saveState, appendAudit } from './store.mjs';
import { getProfile } from './profiles.mjs';
import { RefusedError, UsageError } from './errors.mjs';
import { nowIso, parseActor, readText } from './util.mjs';
import { headCommit } from './git.mjs';
import { identityForSigning, loadSigningKey, withProof } from './signing.mjs';
import { listAdrFiles } from './adr.mjs';

export const GATE_DEPENDENCIES = {
  G0: ['PROJECT'],
  G1: ['RESEARCH'],
  G2: ['ARCHITECTURE', 'ADR'],
  G3: ['ROADMAP', 'TASKS', 'VERIFICATION'],
  G4: ['ROADMAP', 'TASKS'],
  G5: [],
  G6: ['TASKS', 'VERIFICATION'],
  G7: ['OPERATIONS']
};

function normalizeArtifact(text) {
  return String(text)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function adrDigest(root) {
  const parts = [];
  for (const { name, path: file } of await listAdrFiles(root)) {
    const text = await readText(file);
    parts.push(`${name}\n${normalizeArtifact(text)}`);
  }
  return parts.join('\n');
}

export async function gateDigest(root, gateId, { legacy = false } = {}) {
  const dependencies = GATE_DEPENDENCIES[gateId] ?? GATE_DEFS[gateId]?.artifacts ?? [];
  const files = {};
  const structures = {};
  const hash = crypto.createHash('sha256');
  for (const artifactId of dependencies) {
    let text = 'MISSING';
    if (artifactId === 'TASKS') {
      // G3 is the plan shape: the board's rows are execution detail validated
      // at add/edit (and G4 covers the ready graph). Adding a task inside an
      // approved milestone must not make the human re-approve the plan.
      const planPresence = gateId === 'G3';
      const parsed = await parseTasks(root);
      if (planPresence) {
        text = parsed.error ? 'MISSING' : 'TASKS-PRESENT';
        structures.TASKS = crypto.createHash('sha256').update(text).digest('hex');
      } else if (!parsed.error) {
        // Canonical order makes moving a row between board sections a no-op.
        // `legacy` preserves arrival order so approvals made before this rule
        // do not go stale on the upgrade.
        const planTasks = gateId === 'G3' || gateId === 'G4'
          ? parsed.tasks.filter((task) => !isChangeTask(task))
          : parsed.tasks;
        const tasks = legacy
          ? planTasks
          : [...planTasks].sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
        text = JSON.stringify(
          tasks.map((task) => ({
            id: task.id,
            milestone: task.milestone,
            title: task.title,
            role: task.role,
            scope: task.scope,
            dependsOn: task.dependsOn,
            parent: task.parent ?? null,
            source: task.source ?? null,
            acceptance: task.acceptance,
            verification: task.verification
          }))
        );
        structures.TASKS = crypto
          .createHash('sha256')
          .update(
            JSON.stringify(
              tasks.map((task) => ({
                id: task.id,
                milestone: task.milestone,
                role: task.role,
                scope: task.scope,
                dependsOn: task.dependsOn,
                parent: task.parent ?? null,
                source: task.source ?? null
              }))
            )
          )
          .digest('hex');
      }
    } else if (artifactId === 'ROADMAP') {
      const file = path.join(root, META_DIR, 'docs/ROADMAP.md');
      try {
        text = normalizeArtifact(await readText(file));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      const milestones = await milestonesFromRoadmap(root);
      structures.ROADMAP = crypto
        .createHash('sha256')
        .update(
          JSON.stringify(
            milestones.map((milestone) => ({
              id: milestone.id,
              bullets: milestone.content
                .split('\n')
                .map((line) => line.trim())
                .filter((line) => /^[-*]\s+/.test(line))
            }))
          )
        )
        .digest('hex');
    } else if (artifactId === 'ADR') {
      text = await adrDigest(root);
    } else {
      const definition = ARTIFACTS[artifactId];
      if (!definition) continue;
      const file = path.join(root, META_DIR, definition.path);
      try {
        text = normalizeArtifact(await readText(file));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    const fileHash = crypto.createHash('sha256').update(text).digest('hex');
    files[artifactId] = fileHash;
    hash.update(`${artifactId}:${fileHash}\n`);
  }
  return { hash: hash.digest('hex'), files, structures };
}

export async function gateChanges(root, state, gateIds = PROJECT_GATES) {
  const stale = [];
  const drift = [];
  for (const gateId of gateIds) {
    const gate = state.gates?.[gateId];
    if (!gate || gate.status !== 'passed' || !gate.digest?.files) continue;
    const current = await gateDigest(root, gateId);
    const previous = await gateDigest(root, gateId, { legacy: true });
    const changed = Object.keys({ ...gate.digest.files, ...current.files }).filter(
      (artifactId) =>
        gate.digest.files[artifactId] !== current.files[artifactId] &&
        gate.digest.files[artifactId] !== previous.files[artifactId]
    );
    if (changed.length === 0) continue;
    const structureChanged = changed.some((artifactId) => {
      const before = gate.digest.structures?.[artifactId];
      const after = current.structures?.[artifactId];
      const oldOrder = previous.structures?.[artifactId];
      if (before === undefined || after === undefined) return true;
      return before !== after && before !== oldOrder;
    });
    (structureChanged ? stale : drift).push({ gate: gateId, changed });
  }
  return { stale, drift };
}

export async function staleGates(root, state) {
  return (await gateChanges(root, state)).stale;
}

export async function driftedGates(root, state) {
  return (await gateChanges(root, state)).drift;
}

function isWaiverExpired(record, now = Date.now()) {
  const until = record?.waiver?.until;
  if (!until) return false;
  const at = Date.parse(until);
  if (!Number.isFinite(at)) return true;
  return at <= now;
}

function gateSet(state) {
  const profile = getProfile(state?.project?.profile ?? 'generic');
  const configured = Array.isArray(profile.gates) ? profile.gates : [];
  return new Set(configured.length > 0 ? configured : Object.keys(GATE_DEFS));
}

export function gateActive(state, gateId) {
  return gateSet(state).has(gateId);
}

export function activeProjectGates(state) {
  const set = gateSet(state);
  return PROJECT_GATES.filter((id) => set.has(id));
}

export function gateStatus(gate) {
  if (gate?.status === 'waived' && isWaiverExpired(gate)) return 'expired';
  return gate?.status ?? 'pending';
}

function satisfied(gate) {
  const status = gateStatus(gate);
  return status === 'passed' || status === 'waived';
}

export function gateSatisfied(state, gateId) {
  return !gateActive(state, gateId) || satisfied(state.gates?.[gateId]);
}

export function taskGateSatisfied(state, taskId) {
  return !gateActive(state, 'G5') || satisfied(state.taskGates?.[taskId]);
}

export function expiredTaskWaivers(state, tasks) {
  if (!gateActive(state, 'G5')) return [];
  const checks = [];
  for (const task of tasks) {
    const gate = state.taskGates?.[task.id];
    if (task.status === 'canceled' || gateStatus(gate) !== 'expired') continue;
    const until = gate.waiver.until;
    checks.push(makeCheck('GATE_WAIVER_EXPIRED', 'fail',
      `G5 waiver for ${task.id} expired at ${until}; review the task or renew the waiver`,
      { stage: 'executing', gate: 'G5', task: task.id, until }));
  }
  return checks;
}

export function firstUnsatisfiedProjectGate(state, stale = []) {
  return activeProjectGates(state).find((id) => !gateSatisfied(state, id) || stale.some((item) => item.gate === id)) ?? null;
}

function previousGatePending(state, gateId) {
  const active = activeProjectGates(state);
  const index = active.indexOf(gateId);
  if (index < 0) return null;
  for (const id of active.slice(0, index)) {
    if (!gateSatisfied(state, id)) return id;
  }
  return null;
}

export function computeStage(state, tasks, stale = []) {
  const complete = tasks.every((task) => task.status === 'done' || task.status === 'canceled');
  const integrated = gateSatisfied(state, 'G6') && !stale.some((item) => item.gate === 'G6');
  // An explicit integration waiver can cover unfinished tasks. An earlier
  // approval cannot cover new work or an expired task waiver.
  if (integrated && (complete || state.gates?.G6?.status === 'waived') && expiredTaskWaivers(state, tasks).length === 0) {
    return gateSatisfied(state, 'G7') && !stale.some((item) => item.gate === 'G7') ? 'maintained' : 'releasing';
  }
  const active = activeProjectGates(state);
  for (const id of ['G0', 'G1', 'G2', 'G3']) {
    if (active.includes(id) && !gateSatisfied(state, id)) return GATE_DEFS[id].stage;
  }
  if (active.includes('G4') && !gateSatisfied(state, 'G4')) return GATE_DEFS.G4.stage;
  if (tasks.length > 0 && complete) return 'integrating';
  return 'executing';
}

export function gateSummary(state) {
  const summary = {};
  for (const id of Object.keys(GATE_DEFS)) {
    const gate = state.gates?.[id];
    const active = gateActive(state, id);
    summary[id] = {
      id,
      title: GATE_DEFS[id].title,
      active,
      status: active ? gateStatus(gate) : 'skipped',
      approvedBy: gate?.approvedBy ?? null,
      at: gate?.at ?? null,
      note: gate?.note ?? null,
      waiver: gate?.waiver ?? null,
      identity: gate?.identity ?? null,
      provenance: gate?.provenance ?? null
    };
  }
  return summary;
}

// A passed G6/G7 record must say what it covered: the tree (commit), the task
// snapshot and the evidence counts at approval time. Without it, a later reader
// only sees "passed" and cannot tell which delivery it approved. The board and
// evidence shards at that commit remain the durable detail; this is the pointer.
async function gateProvenance(root, gateId, { tasks, state }) {
  const commit = await headCommit(root);
  const evidence = (await listEvidence(root)).filter((item) => !item.retracted);
  const integrations = await listIntegrations(root);
  // The intent log is append-only and can outlive many releases; keep the
  // pointer bounded instead of copying its whole history into state.json.
  const recentIntegrations = integrations.slice(-50);
  const base = {
    at: nowIso(),
    commit,
    tasks: {
      total: tasks.length,
      done: tasks.filter((task) => task.status === 'done').length,
      canceled: tasks.filter((task) => task.status === 'canceled').length
    },
    evidence: {
      total: evidence.length,
      passing: evidence.filter((item) => item.verdict === 'pass').length,
      failing: evidence.filter((item) => item.verdict === 'fail').length,
      inconclusive: evidence.filter((item) => item.verdict === 'inconclusive').length
    },
    // Ids only: integrations.jsonl is append-only, so the detail resolves
    // later without copying it into every gate record.
    integrations: recentIntegrations.map((item) => item.id),
    integrationsTotal: integrations.length
  };
  if (gateId === 'G7') {
    const g6 = state.gates?.G6;
    base.integrationGate = g6
      ? { id: 'G6', status: g6.status, approvedBy: g6.approvedBy ?? null, at: g6.at ?? null }
      : null;
  }
  return base;
}

// Project the same record obligations in the inbox before integration is due.
export function integrationRecordChecks(records, tasks) {
  const checks = [];
  const sourceRefs = new Set();
  const activeRefs = new Set();
  for (const task of tasks) {
    for (const ref of (task.source ?? '').split(',').map((part) => part.trim())) {
      sourceRefs.add(ref);
      if (task.status !== 'canceled') activeRefs.add(ref);
    }
  }
  for (const record of records.filter((item) => item.kind === 'decision' && item.status === 'resolved' && item.followUp === 'required')) {
    if (!sourceRefs.has(`RECORD#${record.id}`)) {
      checks.push(
        makeCheck(
          'DECISION_UNFULFILLED',
          'fail',
          `decision ${record.id} requires a follow-up task but no task has RECORD#${record.id} in Source`,
          { gate: 'G6', record: record.id }
        )
      );
    } else if (!activeRefs.has(`RECORD#${record.id}`)) {
      checks.push(makeCheck('DECISION_FOLLOW_UP_CANCELED', 'warn',
        `Only canceled tasks reference decision ${record.id}. Confirm whether replacement work is needed.`,
        { gate: 'G6', record: record.id }));
    }
  }
  for (const record of records.filter((item) => item.status === 'open')) {
    checks.push(
      makeCheck(
        record.kind === 'decision' ? 'DECISION_OPEN' : 'GAP_OPEN',
        record.kind === 'decision' || record.severity === 'high' ? 'fail' : 'warn',
        `${record.id} (${record.kind}) from ${record.fromTask ?? 'project'} is still open: ${record.text}`,
        { gate: 'G6', record: record.id, task: record.fromTask }
      )
    );
  }
  return checks;
}

export async function gateChecks(root, gateId, { profile, state, tasks, taskId = null, records = null, preview = null }) {
  const definition = GATE_DEFS[gateId];
  if (!definition) throw new UsageError(`unknown gate '${gateId}'`);
  const checks = [];

  for (const artifactId of definition.artifacts ?? []) {
    checks.push(...(await checkArtifact(root, artifactId, profile)));
  }

  if (gateId === 'G1') {
    const research = await readArtifact(root, 'RESEARCH');
    if (research.missing) {
      checks.push(
        makeCheck(
          'RESEARCH_REQUIRED_OR_WAIVE',
          'fail',
          'RESEARCH.md is missing; write it with `trellis doc scaffold RESEARCH --by <role>:<name>` or waive G1 with `trellis gate G1 --waive --by human:<name> --reason <why>`',
          { gate: 'G1', artifact: 'RESEARCH' }
        )
      );
    }
  }

  if (gateId === 'G3') {
    const [project, research, adrIds] = await Promise.all([
      readArtifact(root, 'PROJECT'),
      readArtifact(root, 'RESEARCH'),
      adrReferenceIdsFromProject(root)
    ]);
    const acceptance = project.missing ? null : projectAcceptanceFromMarkdown(project.text);
    const researchRefs = research.missing
      ? { questions: [], findings: [], duplicates: [] }
      : researchReferencesFromMarkdown(research.text);
    const coverage = coverageFor(tasks, await milestonesFromRoadmap(root), acceptance, researchRefs, adrIds);
    for (const report of coverage.milestones) {
      if (report.uncovered.length === 0) continue;
      const started = report.declared === 'active';
      checks.push(
        makeCheck(
          'PLAN_UNCOVERED',
          started ? 'fail' : 'warn',
          `${report.id} has ${report.uncovered.length} uncovered exit criterion/criteria (${report.uncovered.map((index) => `exit-${index}`).join(', ')})`,
          { gate: 'G3', milestone: report.id, criteria: report.uncovered }
        )
      );
    }
    if (coverage.projectAcceptance.untracked.length > 0) {
      checks.push(makeCheck(
        'PROJECT_ACCEPTANCE_UNTRACKED',
        'warn',
        `${coverage.projectAcceptance.untracked.length} PROJECT acceptance item(s) have no AC-N id and cannot be traced to tasks`,
        { gate: 'G3', count: coverage.projectAcceptance.untracked.length }
      ));
    }
    if (coverage.totals.projectAcceptanceUncovered > 0) {
      checks.push(makeCheck(
        'PROJECT_ACCEPTANCE_UNCOVERED',
        'fail',
        `${coverage.totals.projectAcceptanceUncovered} PROJECT acceptance item(s) have no task Source reference`,
        { gate: 'G3', criteria: coverage.projectAcceptance.uncovered }
      ));
    }
    if (coverage.totals.invalidProjectRefs > 0) {
      checks.push(makeCheck(
        'PROJECT_ACCEPTANCE_SOURCE_INVALID',
        'fail',
        `${coverage.totals.invalidProjectRefs} task Source reference(s) name no PROJECT acceptance id`,
        { gate: 'G3', references: coverage.projectAcceptance.invalidRefs }
      ));
    }
    if (coverage.totals.duplicateProjectAcceptanceIds > 0) {
      checks.push(makeCheck(
        'PROJECT_ACCEPTANCE_ID_DUPLICATE',
        'fail',
        `PROJECT repeats acceptance id(s): ${coverage.projectAcceptance.duplicates.join(', ')}`,
        { gate: 'G3', ids: coverage.projectAcceptance.duplicates }
      ));
    }
    if (coverage.totals.invalidResearchRefs > 0) {
      checks.push(makeCheck(
        'RESEARCH_SOURCE_INVALID',
        'fail',
        `${coverage.totals.invalidResearchRefs} task Source reference(s) name no RESEARCH question or finding`,
        { gate: 'G3', references: coverage.research.invalidRefs }
      ));
    }
    if (coverage.totals.duplicateResearchIds > 0) {
      checks.push(makeCheck(
        'RESEARCH_SOURCE_ID_DUPLICATE',
        'fail',
        `RESEARCH repeats question or finding id(s): ${coverage.research.duplicates.join(', ')}`,
        { gate: 'G3', ids: coverage.research.duplicates }
      ));
    }
    if (coverage.totals.invalidAdrRefs > 0) {
      checks.push(makeCheck(
        'ADR_SOURCE_INVALID',
        'fail',
        `${coverage.totals.invalidAdrRefs} task Source reference(s) name no ADR`,
        { gate: 'G3', references: coverage.adrs.invalidRefs }
      ));
    }
  }

  if (gateId === 'G4') {
    const milestones = await milestonesFromRoadmap(root);
    const [project, research, adrIds] = await Promise.all([
      readArtifact(root, 'PROJECT'),
      readArtifact(root, 'RESEARCH'),
      adrReferenceIdsFromProject(root)
    ]);
    const acceptance = project.missing ? null : projectAcceptanceFromMarkdown(project.text);
    const researchRefs = research.missing ? null : researchReferencesFromMarkdown(research.text);
    checks.push(...validateTasks(tasks, {
      milestones,
      projectAcceptanceIds: new Set((acceptance?.criteria ?? []).map((criterion) => criterion.id)),
      researchQuestionIds: new Set(researchRefs?.questions ?? []),
      researchFindingIds: new Set(researchRefs?.findings ?? []),
      adrIds
    }));
  }

  if (gateId === 'G5') {
    if (!taskId) throw new UsageError('G5 is a per-task gate; pass --task <T-NNN>');
    const task = taskById(tasks, taskId);
    if (!task) {
      checks.push(makeCheck('TASK_UNKNOWN', 'fail', `task ${taskId} is not on the task board`, { stage: 'executing', task: taskId }));
    } else {
      if (!['pending', 'review', 'done'].includes(task.status)) {
        checks.push(
          makeCheck('TASK_NOT_READY_FOR_REVIEW', 'fail', `task ${taskId} is '${task.status}', not 'pending'`, {
            stage: 'executing',
            task: taskId
          })
        );
      }
      checks.push(...(await verifyTaskEvidence(root, taskId, { preview, task })));
    }
  }

  if (gateId === 'G6') {
    checks.push(...integrationRecordChecks(records ?? await listRecords(root), tasks));
    if (tasks.length === 0) {
      // Distinct from the board-level TASKS_EMPTY: the board may parse fine but
      // have nothing to integrate.
      checks.push(makeCheck('NO_TASKS_TO_INTEGRATE', 'fail', 'no tasks to integrate', { stage: 'integrating' }));
    }
    for (const task of tasks) {
      if (task.status === 'canceled') {
        checks.push(
          makeCheck('TASK_CANCELED', 'warn', `task ${task.id} was canceled and is excluded from integration`, {
            stage: 'integrating',
            task: task.id
          })
        );
        continue;
      }
      if (task.status !== 'done') {
        checks.push(
          makeCheck('TASK_NOT_DONE', 'fail', `task ${task.id} is '${task.status}', not 'done'`, {
            stage: 'integrating',
            task: task.id
          })
        );
      }
      checks.push(...(await verifyTaskEvidence(root, task.id, { preview, task })));
      if (!taskGateSatisfied(state, task.id)) {
        checks.push(
          makeCheck('TASK_REVIEW_MISSING', 'fail', `task ${task.id} has not passed G5`, {
            stage: 'integrating',
            task: task.id
          })
        );
      }
    }
  }

  if (gateId === 'G7') {
    checks.push(...expiredTaskWaivers(state, tasks));
    const operationsRequired = profile.requiredArtifacts.includes('OPERATIONS');
    if (!operationsRequired) {
      checks.push(
        makeCheck('OPERATIONS_OPTIONAL', 'warn', `${profile.id} does not require OPERATIONS; release checks are limited`, {
          stage: 'releasing'
        })
      );
    }
  }

  return checks;
}

export async function approveGate(root, gateId, { by, note = null, taskId = null }) {
  const definition = GATE_DEFS[gateId];
  if (!definition) throw new UsageError(`unknown gate '${gateId}'`);
  const actor = parseActor(by);
  if (!definition.approvers.includes(actor.role)) {
    throw new RefusedError(
      'GATE_APPROVER',
      `${actor.raw} cannot approve ${gateId}; allowed: ${definition.approvers.join(', ')}`,
      { gate: gateId, actor: actor.raw, allowed: definition.approvers }
    );
  }

  const state = await loadState(root);
  const profile = getProfile(state.project.profile);
  if (!gateActive(state, gateId)) {
    throw new RefusedError('GATE_NOT_IN_PROFILE', `${gateId} is not part of profile ${state.project.profile}`, {
      gate: gateId,
      profile: state.project.profile
    });
  }
  const stale = await staleGates(root, state);

  if (gateId === 'G5') {
    if (!taskId) throw new UsageError('G5 is a per-task gate; pass --task <T-NNN>');
    if (!gateSatisfied(state, 'G4')) {
      throw new RefusedError('GATE_OUT_OF_ORDER', 'G5 cannot be approved before G4', {
        gate: 'G5',
        previous: 'G4'
      });
    }
    const existing = state.taskGates?.[taskId];
    if (satisfied(existing)) {
      throw new RefusedError('GATE_ALREADY_SATISFIED', `${gateId} for ${taskId} is already ${existing.status}`, { gate: gateId, task: taskId });
    }
  } else {
    const gate = state.gates[gateId];
    const isStale = stale.some((item) => item.gate === gateId);
    if (satisfied(gate) && !isStale) {
      throw new RefusedError('GATE_ALREADY_SATISFIED', `${gateId} is already ${gate.status}`, { gate: gateId });
    }
    if (!isStale) {
      const previous = previousGatePending(state, gateId);
      if (previous) {
        throw new RefusedError('GATE_OUT_OF_ORDER', `${gateId} cannot be approved before ${previous}`, {
          gate: gateId,
          previous
        });
      }
    }
  }

  // Only earlier gates may block: re-approval happens in order, and two stale
  // gates that share artifacts must not deadlock each other.
  const targetGate = gateId === 'G5' ? 'G4' : gateId;
  const targetIndex = PROJECT_GATES.indexOf(targetGate);
  const blockingStale = stale.filter((item) => {
    const index = PROJECT_GATES.indexOf(item.gate);
    return index !== -1 && targetIndex !== -1 && index < targetIndex;
  });
  if (blockingStale.length > 0) {
    throw new RefusedError(
      'GATE_STALE',
      `${gateId} cannot be approved while ${blockingStale.map((item) => item.gate).join(', ')} is stale; re-approve it first`,
      { gate: gateId, stale: blockingStale }
    );
  }

  const { tasks } = await parseTasks(root);
  const checks = await gateChecks(root, gateId, { profile, state, tasks, taskId });
  const blocking = checks.filter((check) => check.severity === 'fail' || check.severity === 'unavailable');
  if (blocking.length > 0) {
    throw new RefusedError(
      'GATE_BLOCKED',
      `${gateId} is blocked: ${blocking.map((check) => check.message).join('; ')}`,
      { gate: gateId, checks, summary: summarize(checks) }
    );
  }

  const signingKey = await loadSigningKey();
  const identity = identityForSigning(actor, signingKey);
  if (gateId === 'G5') {
    const producers = new Set(
      (await listEvidence(root, taskId))
        .filter((item) => !item.retracted)
        .map((item) => item.producedBy)
        .filter(Boolean)
    );
    state.taskGates[taskId] = withProof({
      id: 'G5',
      taskId,
      status: 'passed',
      approvedBy: actor.raw,
      at: nowIso(),
      note,
      identity,
      independent: !producers.has(actor.raw)
    }, signingKey);
  } else {
    const provenance = gateId === 'G6' || gateId === 'G7'
      ? await gateProvenance(root, gateId, { tasks, state })
      : null;
    state.gates[gateId] = withProof({
      ...state.gates[gateId],
      status: 'passed',
      approvedBy: actor.raw,
      at: nowIso(),
      note,
      reason: null,
      waiver: null,
      identity,
      ...(provenance ? { provenance } : {}),
      digest: await gateDigest(root, gateId)
    }, signingKey);
  }
  appendAudit(state, `gate.${gateId}.passed`, actor, { note, taskId });
  await saveState(root, state);
  return {
    gate: gateId,
    taskId,
    status: 'passed',
    approvedBy: actor.raw,
    checks,
    ...(state.gates[gateId]?.provenance ? { provenance: state.gates[gateId].provenance } : {})
  };
}

export async function waiveGate(root, gateId, { by, reason, taskId = null, until = null, check = null, permanent = false }) {
  const definition = GATE_DEFS[gateId];
  if (!definition) throw new UsageError(`unknown gate '${gateId}'`);
  const actor = parseActor(by);
  if (actor.role !== 'human') {
    throw new RefusedError('GATE_WAIVER_APPROVER', 'only a human can waive a gate', { gate: gateId, actor: actor.raw });
  }
  if (!reason) throw new UsageError('a waiver needs --reason "<why>"');
  let cleanUntil = null;
  let defaulted = false;
  const hasUntil = until !== null && until !== undefined && String(until).trim() !== '';
  if (permanent && hasUntil) throw new UsageError('--until and --permanent cannot both be given');
  if (hasUntil) {
    const parsed = Date.parse(String(until));
    if (!Number.isFinite(parsed)) throw new UsageError('--until must be an ISO date such as 2026-12-31');
    if (parsed <= Date.now()) throw new UsageError('--until must be in the future');
    cleanUntil = new Date(parsed).toISOString();
  } else if (!permanent) {
    const rawDefault = process.env.TRELLIS_WAIVER_DEFAULT_DAYS;
    const defaultDays = rawDefault === undefined || rawDefault === '' ? 30 : Number.parseInt(rawDefault, 10);
    if (!Number.isInteger(defaultDays) || defaultDays < 0) {
      throw new UsageError('TRELLIS_WAIVER_DEFAULT_DAYS must be a non-negative integer');
    }
    if (defaultDays > 0) {
      cleanUntil = new Date(Date.now() + defaultDays * 24 * 60 * 60 * 1000).toISOString();
      defaulted = true;
    }
  }
  let cleanCheck = null;
  if (check !== null && check !== undefined && String(check).trim() !== '') {
    cleanCheck = String(check).trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9_]*$/.test(cleanCheck)) throw new UsageError('--check must be an uppercase check code such as GATE_STALE');
  }

  const state = await loadState(root);
  if (!gateActive(state, gateId)) {
    throw new RefusedError('GATE_NOT_IN_PROFILE', `${gateId} is not part of profile ${state.project.profile}`, {
      gate: gateId,
      profile: state.project.profile
    });
  }
  const signingKey = await loadSigningKey();
  const identity = identityForSigning(actor, signingKey);
  const waiver = {
    check: cleanCheck,
    until: cleanUntil,
    defaulted,
    permanent: Boolean(permanent),
    grantedAt: nowIso(),
    grantedBy: actor.raw,
    reason,
    digest: await gateDigest(root, gateId),
    taskId: gateId === 'G5' ? taskId : null,
    identity
  };
  if (gateId === 'G5') {
    if (!taskId) throw new UsageError('G5 is a per-task gate; pass --task <T-NNN>');
    state.taskGates[taskId] = withProof({
      id: 'G5',
      taskId,
      status: 'waived',
      approvedBy: actor.raw,
      at: nowIso(),
      reason,
      identity,
      waiver
    }, signingKey);
  } else {
    state.gates[gateId] = withProof({
      ...state.gates[gateId],
      status: 'waived',
      approvedBy: actor.raw,
      at: nowIso(),
      reason,
      identity,
      waiver
    }, signingKey);
  }
  appendAudit(state, `gate.${gateId}.waived`, actor, {
    reason,
    taskId,
    until: cleanUntil,
    check: cleanCheck
  });
  await saveState(root, state);
  return {
    gate: gateId, taskId, status: 'waived', approvedBy: actor.raw, reason,
    until: cleanUntil, check: cleanCheck, permanent: Boolean(permanent)
  };
}
