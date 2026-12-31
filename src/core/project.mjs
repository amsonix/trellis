import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROTOCOL_VERSION, TASK_TRANSITIONS, LEGACY_TASK_STATUSES, GATE_DEFS, ROLES, PROJECT_GATES, META_DIR, TASK_PRIORITIES, AUDIT_FILE } from './constants.mjs';
import { clampText, recordCard } from './page.mjs';
import { proposalChange, proposalRows, reviewedProposal } from './proposal.mjs';
import { readProposalStatus } from './proposal-status.mjs';
import { approvalCommand, buildApproval, buildInbox, decisionCommand } from './inbox.mjs';
import { assessRequirement, intakeOptions } from './intake.mjs';
import { makeCheck, summarize, hasBlocking, exitCodeFor } from './checks.mjs';
import { getProfile, listProfiles } from './profiles.mjs';
import { checkAllArtifacts, readArtifact, ARTIFACTS } from './artifacts.mjs';
import { parseTasks, validateTasks, milestonesFromRoadmap, taskById, readyTasks, updateTaskStatus, updateTaskScope, updateTaskFields, appendTaskRows, prepareTaskRows, nextTaskId, isTaskId } from './tasks.mjs';
import {
  approveGate,
  waiveGate,
  gateActive,
  activeProjectGates,
  computeStage,
  gateChecks,
  gateSummary,
  gateSatisfied,
  taskGateSatisfied,
  firstUnsatisfiedProjectGate,
  gateStatus,
  expiredTaskWaivers,
  staleGates,
  driftedGates,
  gateDigest,
  gateChanges
} from './gates.mjs';
import { addEvidence, evidencePreview, verifyTaskEvidence, requirePassingEvidence, listEvidence } from './evidence.mjs';
import { acquireLease, releaseLease, leaseStatus, leaseConflicts, leaseLastSeen } from './lease.mjs';
import { headCommit } from './git.mjs';
import { milestoneProgress as computeMilestoneProgress } from './milestones.mjs';
import { adrReferenceIdsFromProject, coverageFor, projectAcceptanceFromMarkdown, researchReferencesFromMarkdown, sourceMap } from './coverage.mjs';
import { addRecord, getRecord, listRecords, proposalRecords, recordSummary, resolveRecord, recordRefsForTask, recordsForTask } from './records.mjs';
import { taskReportSummary, saveTaskReport } from './reports.mjs';
import { boardWarnings } from './board.mjs';
import { changesPath, commitChange, getChange, listChanges, isChangeTask, prepareChange } from './changes.mjs';
import { acceptanceCoverage, parseAcceptanceCriteria } from './acceptance.mjs';
import { listTrustedKeys, signatureSummary } from './signing.mjs';
import { defaultState, loadState, saveState, appendAudit } from './store.mjs';
import { RefusedError, UnavailableError, UsageError } from './errors.mjs';
import { nowIso, parseActor, parseScope, isSafeDomain, assertMaxLength, appendCheckpoint, writeText, writeTextExclusive, ensureDir, listDirStrict, readText, covers, overlaps, normalizeSource, exists, statIfExists, removeFile, sha256 } from './util.mjs';
import { currentAgent, sessionId } from './identity.mjs';
import { guideForStage, listGuides, readGuide } from './guides.mjs';
import { assertCanonicalBoard } from './canonical.mjs';
import { listAdrFiles } from './adr.mjs';
import { readSessions, liveSession, setActiveTask, clearActiveTask } from './sessions.mjs';

const PACKAGE_ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const TEMPLATE_DIR = path.join(PACKAGE_ROOT, 'templates');
const SKILL_SOURCE = path.join(PACKAGE_ROOT, 'skills', 'trellis', 'SKILL.md');

async function sourceReferenceIdsFor(root) {
  const [project, research, adrIds] = await Promise.all([
    readArtifact(root, 'PROJECT'),
    readArtifact(root, 'RESEARCH'),
    adrReferenceIdsFromProject(root)
  ]);
  const acceptance = projectAcceptanceFromMarkdown(project.missing ? '' : project.text);
  const researchRefs = researchReferencesFromMarkdown(research.missing ? '' : research.text);
  return {
    projectAcceptanceIds: new Set(acceptance.criteria.map((criterion) => criterion.id)),
    researchQuestionIds: new Set(researchRefs.questions),
    researchFindingIds: new Set(researchRefs.findings),
    adrIds
  };
}

export const TEMPLATE_MAP = {
  'README.md': 'README.md',
  'PROJECT.md': 'PROJECT.md',
  'RESEARCH.md': 'docs/RESEARCH.md',
  'ARCHITECTURE.md': 'docs/ARCHITECTURE.md',
  'ROADMAP.md': 'docs/ROADMAP.md',
  'TASKS.md': 'docs/TASKS.md',
  'VERIFICATION.md': 'docs/VERIFICATION.md',
  'OPERATIONS.md': 'docs/OPERATIONS.md',
  'GLOSSARY.md': 'docs/GLOSSARY.md',
  'INVARIANTS.md': 'docs/INVARIANTS.md',
  'ADR-0001.md': 'docs/adr/0001-record-architecture-decisions.md'
};

export { listProfiles };

const SKILL_REL = '.agents/skills/trellis/SKILL.md';
const COMPANION_SKILLS = ['trellis-research', 'trellis-inquiry', 'trellis-domain', 'trellis-review', 'trellis-debug'];
const AGENTS_BEGIN = '<!-- trellis:begin -->';
const AGENTS_END = '<!-- trellis:end -->';
const AGENTS_BLOCK = [
  AGENTS_BEGIN,
  '## Trellis',
  '',
  'This project uses Trellis. Run `trellis brief --role <role> --json` and follow',
  '`trellis next --role <role> --json` before writing. The full agent skill is',
  '`.agents/skills/trellis/SKILL.md`.',
  AGENTS_END
].join('\n');

function skillMetadata(skill, files = []) {
  return {
    version: PROTOCOL_VERSION,
    sha256: sha256(skill),
    path: SKILL_REL,
    syncedAt: nowIso(),
    files: files.map((file) => ({
      path: file.path,
      sha256: sha256(file.text)
    }))
  };
}

function sameSkillMetadata(previous, next) {
  if (!previous) return false;
  if (previous.version !== next.version || previous.sha256 !== next.sha256) return false;
  return JSON.stringify(previous.files ?? null) === JSON.stringify(next.files ?? null);
}

async function readSkillReferences() {
  const references = [];
  for (const guide of listGuides()) {
    const loaded = await readGuide(guide.gate);
    references.push({ file: loaded.file, path: loaded.path, text: loaded.text });
  }
  return references;
}

async function readCompanionSkills() {
  const companions = [];
  for (const name of COMPANION_SKILLS) {
    let text = null;
    try {
      text = await readText(path.join(PACKAGE_ROOT, 'skills', name, 'SKILL.md'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (text !== null) {
      companions.push({ path: `.agents/skills/${name}/SKILL.md`, text });
    }
  }
  return companions;
}

async function readSkillFiles() {
  return [...(await readSkillReferences()), ...(await readCompanionSkills())];
}

async function writeReferenceFiles(root, references, { overwrite = false } = {}) {
  const changed = [];
  for (const reference of references) {
    const target = path.join(root, reference.path);
    if (overwrite) {
      let current = null;
      try {
        current = await readText(target);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      if (current === reference.text) continue;
      await writeText(target, reference.text);
      changed.push(reference);
    } else {
      try {
        await writeTextExclusive(target, reference.text);
        changed.push(reference);
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
      }
    }
  }
  return changed;
}

async function referenceFilesMatch(root, references) {
  for (const reference of references) {
    try {
      if ((await readText(path.join(root, reference.path))) !== reference.text) return false;
    } catch (error) {
      if (error.code === 'ENOENT') return false;
      throw error;
    }
  }
  return true;
}

/** Add or refresh the managed Trellis pointer in AGENTS.md; never touches other text. */
async function syncAgentsPointer(root, { createOnly = false } = {}) {
  const file = path.join(root, 'AGENTS.md');
  let text = null;
  try {
    text = await readText(file);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (text === null) {
    await writeText(file, `${AGENTS_BLOCK}\n`);
    return { path: 'AGENTS.md', created: true, changed: true };
  }
  // Auto mode creates the pointer for a new file only; an existing AGENTS.md
  // may be hand-written by the team and is changed only with --agents-md.
  if (createOnly) return { path: 'AGENTS.md', created: false, changed: false, skipped: true };
  const start = text.indexOf(AGENTS_BEGIN);
  const end = text.indexOf(AGENTS_END);
  let next;
  if (start >= 0 && end > start) {
    next = text.slice(0, start) + AGENTS_BLOCK + text.slice(end + AGENTS_END.length);
  } else {
    next = `${text.trimEnd()}\n\n${AGENTS_BLOCK}\n`;
  }
  if (next === text) return { path: 'AGENTS.md', created: false, changed: false };
  await writeText(file, next);
  return { path: 'AGENTS.md', created: false, changed: true };
}

export async function syncSkill(root, { force = false, agentsMd = 'auto' } = {}) {
  const target = path.join(root, '.agents', 'skills', 'trellis', 'SKILL.md');
  let skill = null;
  try {
    skill = await readText(SKILL_SOURCE);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (skill === null) {
    throw new UnavailableError('skill source is missing from this Trellis package', { path: SKILL_SOURCE });
  }
  const files = await readSkillFiles();
  const state = await loadState(root);
  const existed = await exists(target);
  if (existed && !force) {
    const current = await readText(target);
    if (current !== skill) {
      throw new RefusedError('SKILL_EXISTS', 'skill differs; pass --force to overwrite it', {
        path: SKILL_REL
      });
    }
    if (!(await referenceFilesMatch(root, files))) {
      throw new RefusedError('SKILL_EXISTS', 'skill files differ; pass --force to overwrite them', {
        path: `${SKILL_REL} + skill files`
      });
    }
    let agents = null;
    if (agentsMd !== false) agents = await syncAgentsPointer(root, { createOnly: agentsMd !== true });
    const meta = skillMetadata(skill, files);
    if (!sameSkillMetadata(state.skill, meta)) {
      state.skill = meta;
      await saveState(root, state);
    }
    return { path: SKILL_REL, changed: false, created: false, agents };
  }
  await ensureDir(path.dirname(target));
  await writeText(target, skill);
  await writeReferenceFiles(root, files, { overwrite: true });
  state.skill = skillMetadata(skill, files);
  appendAudit(state, 'skill.synced', null, {
    path: SKILL_REL, force, files: files.length
  });
  await saveState(root, state);
  const agents = agentsMd !== false ? await syncAgentsPointer(root, { createOnly: agentsMd !== true }) : null;
  return { path: SKILL_REL, changed: existed, created: !existed, agents };
}

export async function initProject({ dir, name = null, profile: profileId = 'generic', emptyTasks = false, agentsMd = 'auto', taskIdMode = 'seq', minimal = false }) {
  const root = path.resolve(dir);
  await assertCanonicalBoard(root);
  const profile = getProfile(profileId);
  const projectName = name || path.basename(root) || 'project';
  if (!['seq', 'hash'].includes(taskIdMode)) throw new UsageError('--task-id-mode must be seq or hash');
  if (!root || root === '/') throw new UsageError('refusing to initialise the filesystem root');

  // The management directory is fixed: <project>/.trellis/.
  // init may run on an existing project: it only creates that directory and
  // never touches README.md, TASKS.md, docs/ or any other existing file.
  const meta = path.join(root, META_DIR);
  const entries = await listDirStrict(meta);
  if (entries.length > 0) {
    throw new RefusedError('ALREADY_INITIALIZED', `${root} already has a non-empty ${META_DIR}/ management directory`, {
      dir: root,
      managementDir: meta,
      entries: entries.slice(0, 10)
    });
  }

  await ensureDir(path.join(meta, 'docs/adr'));

  const created = [];
  const today = nowIso().slice(0, 10);
  // Minimal keeps the protocol intact: every artifact the profile requires is
  // still written. Only what the profile does not require at this point is
  // deferred (optional artifacts, the starter ADR, gate guides, companions).
  const requiredDestinations = new Set(profile.requiredArtifacts.map((id) => ARTIFACTS[id].path));
  const templates = Object.entries(TEMPLATE_MAP).filter(([, destination]) =>
    !minimal || destination === 'README.md' || requiredDestinations.has(destination)
  );
  for (const [template, destination] of templates) {
    const source = path.join(TEMPLATE_DIR, template);
    const target = path.join(meta, destination);
    const text = await readText(source);
    const rendered = text
      .replaceAll('{{PROJECT_NAME}}', projectName)
      .replaceAll('{{PROFILE}}', profile.id)
      .replaceAll('{{DATE}}', today);
    await writeText(target, rendered);
    created.push(`${META_DIR}/${destination}`);
  }

  if (emptyTasks) {
    const tasksFile = path.join(meta, 'docs/TASKS.md');
    const text = await readText(tasksFile);
    await writeText(tasksFile, text.split('\n').filter((line) => !line.startsWith('| T-')).join('\n'));
  }
  const state = defaultState({ name: projectName, profile: profile.id });
  state.taskIdMode = taskIdMode;
  if (emptyTasks) state.taskBoard = 'gated';
  appendAudit(state, 'project.init', null, {
    dir: '.',
    managementDir: META_DIR,
    profile: profile.id,
    taskBoard: emptyTasks ? 'gated' : 'open'
  });
  await saveState(root, state);

  // The agent skill is written once, next to .trellis/, and never overwritten.
  // A missing skill source is not fatal: init must still work from a package
  // that was built without it.
  const skillTarget = path.join(root, '.agents', 'skills', 'trellis', 'SKILL.md');
  let skill = null;
  try {
    skill = await readText(SKILL_SOURCE);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (skill !== null) {
    // Minimal installs the entry skill only; `skill sync --force` adds the
    // guides and companion skills later, and doctor's SKILL_FILE_UNTRACKED
    // warning is the prompt to do it.
    const files = minimal ? [] : await readSkillFiles();
    await ensureDir(path.dirname(skillTarget));
    try {
      await writeTextExclusive(skillTarget, skill);
      created.push(SKILL_REL);
      state.skill = skillMetadata(skill, files);
      for (const file of await writeReferenceFiles(root, files, { overwrite: false })) {
        created.push(file.path);
      }
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      try {
        if ((await readText(skillTarget)) === skill) {
          state.skill = skillMetadata(skill, files);
          for (const file of await writeReferenceFiles(root, files, { overwrite: false })) {
            created.push(file.path);
          }
        }
      } catch {
        // A pre-existing unreadable/hand-written skill is simply untracked.
      }
    }
  }
  let agents = null;
  if (agentsMd !== false) {
    agents = await syncAgentsPointer(root, { createOnly: agentsMd !== true });
    if (agents.created) created.push('AGENTS.md');
  }
  if (state.skill) await saveState(root, state);

  const deferred = [];
  if (minimal) {
    for (const [, destination] of Object.entries(TEMPLATE_MAP)) {
      if (!templates.some(([, included]) => included === destination)) deferred.push(`${META_DIR}/${destination}`);
    }
    if (skill !== null) for (const file of await readSkillFiles()) deferred.push(file.path);
  }

  return {
    dir: root,
    managementDir: meta,
    name: projectName,
    profile: profile.id,
    created,
    minimal,
    deferred,
    gates: profile.gates,
    agents,
    next: [
      `cd ${root}`,
      `read ${META_DIR}/PROJECT.md and fill the scope, non-goals and acceptance`,
      `run: trellis check --dir ${root}`,
      'run: trellis gate G0 --approve --by human:<you>',
      ...(minimal ? [
        'deferred artifacts: trellis doc scaffold <ID> --by <role>:<name> (and trellis adr new ... for the first ADR)',
        'deferred guides and companion skills: trellis skill sync --force'
      ] : [])
    ]
  };
}

export async function runChecks(root, stage = null, { changes = null, preview = null, sample = null } = {}) {
  const state = sample?.state ?? await loadState(root);
  const profile = getProfile(state.project.profile);
  const checks = [];

  checks.push(...(await checkAllArtifacts(root, profile)));

  const parsed = sample?.parsed ?? await parseTasks(root);
  if (parsed.error) {
    checks.push(
      makeCheck('TASKS_PARSE', 'unavailable', parsed.error.message, {
        stage: 'plan',
        codeDetail: parsed.error.code,
        headers: parsed.error.headers
      })
    );
  } else {
    const milestones = await milestonesFromRoadmap(root);
    const taskChecks = validateTasks(parsed.tasks, {
      milestones,
      ...(await sourceReferenceIdsFor(root))
    });
    checks.push(...taskChecks);
    if (!taskChecks.some((check) => check.severity === 'fail' || check.severity === 'unavailable')) {
      checks.push(makeCheck('TASKS_VALID', 'pass', `${parsed.tasks.length} task(s) form a valid graph`, { stage: 'ready' }));
    }
    const linked = parsed.tasks.filter((task) => task.source?.includes('RECORD#'));
    if (linked.length) {
      const ids = new Set((await listRecords(root)).map((item) => item.id));
      for (const task of linked) {
        for (const ref of task.source.split(',').map((part) => part.trim())) {
          if (!/^RECORD#R-\d+$/.test(ref) || ids.has(ref.slice(7))) continue;
          checks.push(makeCheck('TASK_RECORD_UNKNOWN', 'warn',
            `${task.id} references missing ${ref}`, { stage: 'ready', task: task.id, reference: ref }));
        }
      }
    }
    const doneIds = new Set(parsed.tasks.filter((task) => task.status === 'done').map((task) => task.id));
    for (const task of parsed.tasks) {
      if (task.status !== 'done') continue;
      const waitingOn = task.dependsOn.filter((dependency) => !doneIds.has(dependency));
      if (waitingOn.length > 0) {
        checks.push(
          makeCheck(
            'TASK_DONE_WITH_OPEN_DEPENDENCIES',
            'warn',
            `${task.id} is done but still waits on ${waitingOn.join(', ')}`,
            { task: task.id, waitingOn }
          )
        );
      }
    }
    const started = parsed.tasks.filter((task) => ['in_progress', 'done'].includes(task.status));
    if (started.length > 0 && !gateSatisfied(state, 'G4')) {
      checks.push(
        makeCheck(
          'TASK_BEFORE_PLAN',
          'warn',
          `${started.length} task(s) started before G4 Ready; approve the plan gates first`,
          { stage: 'executing', tasks: started.map((task) => task.id) }
        )
      );
    }
  }

  // One request computes gate changes once and passes them down: each
  // gateChanges call re-reads every artifact that a passed gate depends on.
  const drift = changes ? changes.drift : await driftedGates(root, state);
  for (const item of drift) {
    checks.push(
      makeCheck(
        'GATE_CONTENT_DRIFT',
        'warn',
        `${item.gate} content changed after approval (structure unchanged): ${item.changed.join(', ')}`,
        { stage: GATE_DEFS[item.gate]?.stage, gate: item.gate, changed: item.changed }
      )
    );
  }
  const stale = changes ? changes.stale : await staleGates(root, state);
  for (const item of stale) {
    checks.push(
      makeCheck(
        'GATE_STALE',
        'fail',
        `${item.gate} was approved before ${item.changed.join(', ')} changed; re-approve it`,
        { stage: GATE_DEFS[item.gate]?.stage, gate: item.gate, changed: item.changed }
      )
    );
  }

  const signatureStage = computeStage(state, parsed.tasks ?? [], stale);
  checks.unshift(makeCheck('STATE_OK', 'pass', `state schema ${state.schemaVersion}, profile ${profile.id}`, {
    stage: signatureStage
  }));
  try {
    const trustedKeys = await listTrustedKeys(root);
    let evidenceItems = [];
    if (trustedKeys.length > 0) {
      try {
        evidenceItems = preview ? await preview.list() : await listEvidence(root);
      } catch {
        // Evidence corruption is reported by the evidence checks; gates still verify.
      }
    }
    const sig = signatureSummary(state, trustedKeys, evidenceItems);
    if (sig.invalid.length > 0) {
      checks.push(makeCheck(
        'SIGNATURE_INVALID',
        'fail',
        `signed gate record(s) failed verification: ${sig.invalid.join(', ')}`,
        { stage: signatureStage, gates: sig.invalid }
      ));
    } else if (sig.untrusted.length > 0) {
      checks.push(makeCheck(
        'SIGNATURE_UNTRUSTED',
        'warn',
        `signed gate record(s) use a key not trusted in .trellis/trust.json: ${sig.untrusted.join(', ')}`,
        { stage: signatureStage, gates: sig.untrusted }
      ));
    } else if (sig.verified > 0) {
      checks.push(makeCheck('SIGNATURE_OK', 'pass', `${sig.verified} signed gate record(s) verified`, {
        stage: signatureStage
      }));
    }
  } catch (error) {
    if (error.code !== 'TRUST_CORRUPT') throw error;
    checks.push(makeCheck('TRUST_CORRUPT', 'fail', `trust keys cannot be read: ${error.message}`, {
      stage: signatureStage
    }));
  }

  for (const gateId of Object.keys(GATE_DEFS)) {
    const gate = state.gates?.[gateId];
    if (gateStatus(gate) === 'expired') {
      checks.push(
        makeCheck(
          'GATE_WAIVER_EXPIRED',
          'fail',
          `${gateId} waiver expired at ${gate.waiver.until}; it needs a decision again`,
          { stage: GATE_DEFS[gateId]?.stage, gate: gateId, until: gate.waiver.until }
        )
      );
    }
  }

  checks.push(...expiredTaskWaivers(state, parsed.tasks ?? []));
  const filtered = stage ? checks.filter((check) => check.stage === stage) : checks;
  const summary = summarize(filtered);
  return {
    project: { name: state.project.name, profile: state.project.profile },
    stage: signatureStage,
    checks: filtered,
    summary,
    exitCode: exitCodeFor(filtered)
  };
}

function taskCounts(tasks) {
  const counts = { total: tasks.length, todo: 0, ready: 0, in_progress: 0, done: 0, canceled: 0 };
  for (const task of tasks) counts[task.status] = (counts[task.status] ?? 0) + 1;
  return counts;
}

async function buildAttention(root, state, tasks, checks) {
  const attention = [];
  for (const record of await listRecords(root, { openOnly: true })) {
    attention.push({
      kind: 'record',
      code: record.kind === 'decision' ? 'DECISION_OPEN' : 'GAP_OPEN',
      message: `${record.id} (${record.kind}) from ${record.fromTask ?? 'project'}: ${clampText(record.text)}`,
      record: record.id,
      task: record.fromTask
    });
  }
  const pendingTaskGate = tasks.find((task) => task.status === 'done' && !taskGateSatisfied(state, task.id));
  if (pendingTaskGate) {
    attention.push({
      kind: 'gate',
      code: 'GATE_PENDING',
      message: `G5 (Task review) is pending for ${pendingTaskGate.id}`,
      gate: 'G5',
      task: pendingTaskGate.id
    });
  }
  const gate = firstUnsatisfiedProjectGate(state);
  if (gate) {
    attention.push({
      kind: 'gate',
      code: 'GATE_PENDING',
      message: `${gate} (${GATE_DEFS[gate]?.title ?? ''}) is pending`,
      gate
    });
  }
  for (const parent of tasks.filter((task) => ['in_progress', 'review'].includes(task.status))) {
    const children = tasks.filter((task) => task.parent === parent.id);
    if (children.length === 0) continue;
    const openChildren = children.filter((child) => !['done', 'canceled'].includes(child.status));
    if (openChildren.length > 0) {
      attention.push({
        kind: 'task',
        code: 'TASK_OPEN_CHILDREN',
        message: `${parent.id} has ${openChildren.length} open child task(s): ${openChildren.map((child) => child.id).join(', ')}`,
        task: parent.id,
        children: openChildren.map((child) => child.id)
      });
    } else {
      attention.push({
        kind: 'task',
        code: 'TASK_PARENT_READY',
        message: `${parent.id} has no open children; it can be closed`,
        task: parent.id,
        children: children.map((child) => child.id)
      });
    }
  }
  for (const milestone of computeMilestoneProgress(await milestonesFromRoadmap(root), tasks)) {
    if (milestone.ready) {
      attention.push({
        kind: 'milestone',
        code: 'MILESTONE_READY',
        message: `${milestone.id} has no open tasks but is declared '${milestone.declared}'; close it explicitly`,
        milestone: milestone.id
      });
    }
    if (milestone.mismatch) {
      attention.push({
        kind: 'milestone',
        code: 'MILESTONE_MISMATCH',
        message: `${milestone.id} is declared done but has ${milestone.tasks.total - milestone.tasks.done} open task(s)`,
        milestone: milestone.id
      });
    }
  }
  const milestoneCoverage = coverageFor(tasks, await milestonesFromRoadmap(root));
  for (const report of milestoneCoverage.milestones) {
    if (report.uncovered.length > 0 && (report.declared === 'active' || report.openTasks > 0)) {
      attention.push({
        kind: 'milestone',
        code: 'MILESTONE_UNCOVERED',
        message: `${report.id} has ${report.uncovered.length} uncovered exit criterion/criteria`,
        milestone: report.id,
        criteria: report.uncovered
      });
    }
  }
  const taskSources = sourceMap(tasks);
  for (const task of tasks.filter((item) => item.status === 'in_progress' && !taskSources.get(item.id))) {
    attention.push({
      kind: 'task',
      code: 'TASK_SOURCE_MISSING',
      message: `${task.id} is in progress without a Source`,
      task: task.id
    });
  }
  const open = tasks.filter((task) => OPEN_STATUSES.includes(task.status));
  const maxOpen = backlogLimit();
  if (maxOpen > 0 && open.length >= Math.ceil(maxOpen * 0.8)) {
    attention.push({
      kind: 'backlog',
      code: 'TASK_BACKLOG_LARGE',
      message: `${open.length} open task(s) against a limit of ${maxOpen}`,
      open: open.length,
      limit: maxOpen
    });
  }
  const staleDays = Number.parseInt(process.env.TRELLIS_STALE_DAYS ?? '14', 10);
  const stale = open
    .map((task) => ({ task, days: ageDays(task) }))
    .filter((item) => item.days !== null && item.days > staleDays)
    .sort((a, b) => b.days - a.days);
  if (stale.length > 0) {
    attention.push({
      kind: 'backlog',
      code: 'TASK_BACKLOG_STALE',
      message: `${stale.length} open task(s) older than ${staleDays}d; oldest ${stale[0].task.id} (${stale[0].days}d)`,
      oldest: stale[0].task.id,
      days: stale[0].days,
      count: stale.length
    });
  }
  return attention;
}

function waiverCommand(gate) {
  if (gate.stale || !gate.approvers.includes('human')) return null;
  return `trellis gate ${gate.id} --waive --by human:<name> --reason "<why>"`;
}

function gateAction(id, details, checks = []) {
  const { title, approvers } = GATE_DEFS[id];
  const blockedReview = id === 'G5' && hasBlocking(checks);
  const gate = { ...details, id, title, approvers, ...(blockedReview ? { blocked: true } : {}) };
  return {
    kind: 'gate', gate, checks, summary: summarize(checks),
    command: blockedReview ? `trellis verify ${gate.task}` : approvalCommand(gate),
    waiveCommand: waiverCommand(gate)
  };
}

function candidateTask(tasks, role, gateId) {
  const next = readyTasks(tasks, role)[0];
  if (!next) return null;
  return {
    id: next.id,
    title: next.title,
    role: next.role,
    priority: next.priority,
    blockedBy: gateId
  };
}

function stopReason(result) {
  if (result.kind === 'gate') {
    const gate = result.gate;
    if (gate.blocked) {
      const blocker = result.checks.find((check) => hasBlocking([check]));
      return `${gate.id} blocked by ${blocker.code}: ${blocker.message}`;
    }
    if (gate.stale) return `${gate.id} is approved but stale; re-approve it before proceeding`;
    if (gate.id === 'G5') return `task review G5 for ${gate.task ?? 'a task'} needs a reviewer`;
    return `gate ${gate.id}${gate.title ? ` (${gate.title})` : ''} needs approval`;
  }
  if (result.kind === 'waiting') {
    const first = result.attention?.[0];
    return first ? `${first.code}: ${first.message}` : 'no actionable task; a decision is needed';
  }
  return null;
}

function attachTaskContext(result, tasks, brief, sources) {
  if (result.kind !== 'tasks') return;
  const read = [...new Set([`${META_DIR}/docs/TASKS.md`, ...brief.read])];
  result.stage = brief.stage;
  result.gate = brief.gate;
  result.read = read;
  result.tasks = result.tasks.map((summary) => {
    const full = tasks.find((item) => item.id === summary.id);
    const children = tasks.filter((item) => item.parent === summary.id);
    return {
      ...summary,
      milestone: full?.milestone ?? null,
      effectiveSource: sources.get(summary.id) ?? summary.source ?? null,
      parent: full?.parent ?? null,
      openChildren: children.filter((item) => !['done', 'canceled'].includes(item.status)).length,
      read
    };
  });
}

async function nextFrom(root, state, tasks, checks, role, options) {
  const { limit = null, batch = null, strategy = 'priority' } = options;
  const result = await computeNext(root, state, tasks, checks, role, options);
  if (result.kind === 'tasks' && result.source === 'ready' && Number.isInteger(batch) && batch > 0) {
    const skip = new Set((result.excluded ?? []).map((item) => item.id));
    result.tasks = selectTaskBatch(tasks, role, { batch, strategy, excludeIds: skip });
    result.batch = result.tasks.length;
    result.batchRequested = batch;
    result.batchShortfall = Math.max(0, batch - result.tasks.length);
    result.strategy = strategy;
  }
  if (Number.isInteger(limit) && limit > 0 && Array.isArray(result.tasks)) {
    result.tasks = result.tasks.slice(0, limit);
  }
  const needsUser = result.kind !== 'tasks';
  if (needsUser && computeStage(state, tasks, options.changes.stale) === 'executing') {
    const { ready } = await leaseBlockedReady(root, tasks, role, options.leases);
    if (ready.length > 0) {
      result.alsoReady = ready.map(({ id, title, priority }) => ({ id, title, priority }));
    }
  }
  return { ...result, needsUser, reason: needsUser ? stopReason(result) : null };
}

async function computeNext(root, state, tasks, checks, role, {
  changes, limit = null, reviewTask = null, actor = null, leases = null, current = null,
  records = null, preflightStale = false, preview = null
}) {
  const invalid = tasks.filter((task) => task.statusValid === false || task.priorityValid === false);
  if (invalid.length > 0) {
    return {
      kind: 'waiting',
      attention: invalid.map((task) =>
        task.statusValid === false
          ? {
              kind: 'task',
              code: 'TASK_STATUS_INVALID',
              message: `task ${task.id} has unknown status '${task.status}'; fix the task board`
            }
          : {
              kind: 'task',
              code: 'TASK_PRIORITY_INVALID',
              message: `task ${task.id} has unknown priority '${task.priority}'; fix the task board`
            }
      )
    };
  }
  const { stale } = changes;
  const stage = computeStage(state, tasks, stale);
  const beforeIntegration = stage === 'executing' || stage === 'integrating';
  const needsReview = (task) => task.status === 'done' && !taskGateSatisfied(state, task.id);
  const pendingReview = reviewTask && needsReview(reviewTask);
  const executingNow = stage === 'executing' && !pendingReview;
  const staleAttention = stale.map((item) => ({
    kind: 'gate',
    code: 'GATE_STALE',
    message: `${item.gate} was approved but its plan changed; re-approve it before integration`,
    gate: item.gate
  }));

  if (executingNow) {
    const { ready, excluded } = await leaseBlockedReady(root, tasks, role, leases);
    const owned = actor ? new Set(leases.filter((lease) => lease.actor === actor).map((lease) => lease.taskId)) : null;
    const active = tasks.filter((task) => task.status === 'in_progress' &&
      (!role || task.role === role) && (!owned || owned.has(task.id)));
    if (current) active.sort((a, b) => Number(b.id === current.taskId) - Number(a.id === current.taskId));
    const useReady = ready.length > 0 && !(actor && active.length > 0);
    const candidates = useReady ? ready : active;
    if (candidates.length > 0) {
      const shown = candidates.slice(0, limit ?? NEXT_TASK_CAP);
      const ledger = records ?? (shown.length ? await listRecords(root) : []);
      const sources = sourceMap(tasks);
      const cards = [];
      for (const task of shown) {
        cards.push({
          id: task.id,
          title: task.title,
          role: task.role,
          scope: task.scope,
          acceptance: clampText(task.acceptance, 240),
          priority: task.priority,
          createdAt: task.createdAt,
          ageDays: ageDays(task),
          records: await recordRefsForTask(root, task.id, { records: ledger, source: sources.get(task.id) }),
          parent: task.parent ?? null,
          source: task.source ?? null,
          openChildren: tasks.filter(
            (item) => item.parent === task.id && !['done', 'canceled'].includes(item.status)
          ).length
        });
      }
      return {
        kind: 'tasks',
        ...(useReady ? { source: 'ready' } : { note: 'in progress' }),
        tasksTotal: candidates.length,
        truncated: shown.length < candidates.length,
        tasks: cards,
        ...(staleAttention.length > 0 ? { attention: staleAttention } : {}),
        ...(excluded.length > 0 ? { excluded } : {})
      };
    }
  }

  // Stale planning approvals precede review. A stale integration approval
  // can only be renewed after the additional work has passed review.
  const plan = stale.find((item) => !['G6', 'G7'].includes(item.gate));
  if (plan) {
    const results = preflightStale
      ? await gateChecks(root, plan.gate, { profile: getProfile(state.project.profile), state, tasks })
      : [];
    return {
      ...gateAction(plan.gate, { stale: true }, results),
      candidate: candidateTask(tasks, role, plan.gate)
    };
  }
  if (beforeIntegration) {
    const review = reviewTask ? (pendingReview ? reviewTask : null) : tasks.find(needsReview);
    if (review) {
      const profile = getProfile(state.project.profile);
      const reviewChecks = await gateChecks(root, 'G5', { profile, state, tasks, taskId: review.id, preview });
      return gateAction('G5', { task: review.id, status: gateStatus(state.taskGates?.[review.id]) }, reviewChecks);
    }
    if (executingNow) return { kind: 'waiting', attention: await buildAttention(root, state, tasks, checks) };
  }

  const gate = firstUnsatisfiedProjectGate(state, stale);
  if (gate) {
    const profile = getProfile(state.project.profile);
    const gateChecksResult = await gateChecks(root, gate, { profile, state, tasks, records, preview });
    return {
      ...gateAction(gate, stale.some((item) => item.gate === gate) ? { stale: true } : state.gates[gate], gateChecksResult),
      candidate: candidateTask(tasks, role, gate)
    };
  }
  return { kind: 'waiting', attention: await buildAttention(root, state, tasks, checks) };
}

function taskGateCounts(taskGates = {}) {
  const counts = { total: 0, passed: 0, failed: 0, pending: 0, waived: 0, expired: 0 };
  for (const gate of Object.values(taskGates)) {
    counts.total += 1;
    counts[gateStatus(gate)] += 1;
  }
  return counts;
}

async function projectHealth(root, board) {
  const records = await listRecords(root);
  const total = records.length;
  const fromTask = records.filter((record) => record.fromTask).length;
  const linkable = records.filter((record) => /T-(?:\d+|[0-9a-f]{8})/.test(record.text ?? '')).length;
  return {
    board: {
      bytes: board?.bytes ?? 0,
      rows: board?.rows ?? 0,
      maxRowBytes: board?.maxRowBytes ?? 0,
      warnings: boardWarnings(board ?? {})
    },
    records: {
      total,
      open: records.filter((record) => record.status === 'open').length,
      fromTask,
      linkable,
      fromTaskCoverage: total === 0 ? 100 : Math.round((fromTask / total) * 100)
    }
  };
}

export async function proposalStatus(root, target) {
  return readProposalStatus(root, await loadState(root), target);
}

export async function proposalImpact(root, target, { requirement, scope } = {}) {
  if (typeof requirement !== 'string' || !requirement.trim()) throw new UsageError('proposal impact needs --requirement "<change>"');
  const request = intakeOptions({ requirement, scope });
  return readProposalStatus(root, await loadState(root), target, request);
}

function statusGates(state, tasks, stale) {
  const gates = gateSummary(state);
  for (const item of stale) {
    if (gates[item.gate]) gates[item.gate].stale = true;
  }
  if (tasks.length > 0 && gateActive(state, 'G5')) {
    const reviewable = tasks.filter((task) => task.status !== 'canceled');
    const expired = reviewable.some((task) => gateStatus(state.taskGates?.[task.id]) === 'expired');
    const passed = reviewable.every((task) => taskGateSatisfied(state, task.id));
    gates.G5 = {
      ...gates.G5,
      status: expired ? 'expired' : passed ? 'passed' : 'pending',
      approvedBy: passed ? reviewable.map((task) => state.taskGates?.[task.id]?.approvedBy).filter(Boolean).join(', ') || null : null
    };
  }
  return gates;
}

// Internal input for the Console. Never serialize these protocol objects directly.
export async function consoleInputs(root, head) {
  const state = await loadState(root);
  const parsed = await parseTasks(root);
  if (parsed.error) throw new UnavailableError(parsed.error.message);
  const { tasks } = parsed;
  const records = await listRecords(root);
  const leases = await leaseStatus(root, { migrate: false });
  const preview = evidencePreview(root);
  preview.head = head;
  const { next, checksResult, changes } = await readNext(root, state, tasks, null, {
    preview, parsed, leases, records, preflightStale: true
  });
  const brief = await briefFrom(root, state, tasks, checksResult, { role: null, next, sources: sourceMap(tasks) });
  const { excluded } = await leaseBlockedReady(root, tasks, null, leases);
  const inbox = buildInbox({ next, brief, checks: checksResult.checks, tasks, records, excluded, limit: 0 });
  const reviews = tasks.filter(t => t.status === 'done' && !taskGateSatisfied(state, t.id)).map(t => t.id);
  return { brief, next, inbox, reviews, tasks, leases, counts: taskCounts(tasks),
    gates: statusGates(state, tasks, changes.stale), evidence: await preview.list() };
}

export async function projectStatus(root) {
  const state = await loadState(root);
  const parsed = await parseTasks(root);
  const tasks = parsed.tasks ?? [];
  const { next: nextResult, checksResult, changes } = await readNext(root, state, tasks, null, { limit: 0 });
  const attention = await buildAttention(root, state, tasks, checksResult.checks);
  // `status` is a snapshot, not a second candidate-selection surface. Keep a
  // compact summary here; runtimes must call `next` for the only authorized
  // task candidate set. This avoids returning the same task cards in two APIs.
  const next = {
    kind: nextResult.kind,
    needsUser: nextResult.needsUser,
    reason: nextResult.reason,
    ...(nextResult.kind === 'gate' ? {
      gate: {
        id: nextResult.gate?.id ?? null,
        title: nextResult.gate?.title ?? null,
        task: nextResult.gate?.task ?? null,
        ...(nextResult.gate.blocked ? { blocked: true } : {}),
        ...(nextResult.gate.stale ? { stale: true } : {}),
        approvers: nextResult.gate?.approvers ?? []
      },
      command: nextResult.command ?? null,
      waiveCommand: nextResult.waiveCommand ?? null
    } : {}),
    ...(nextResult.kind === 'tasks' ? {
      source: nextResult.source ?? null,
      tasksTotal: nextResult.tasksTotal ?? 0,
      command: 'trellis next'
    } : {})
  };
  const leases = await leaseStatus(root);
  const changeList = await listChanges(root);
  const { stale, drift } = changes;
  const gates = statusGates(state, tasks, stale);
  const health = await projectHealth(root, parsed.board);
  if (attention && health.board.warnings.length > 0) {
    for (const warning of health.board.warnings) {
      attention.push({
        kind: 'health',
        code: warning.code,
        message:
          warning.code === 'ROW_LARGE' || warning.code === 'ROW_TOO_LARGE'
            ? `the task board has a ${warning.bytes} B row; see trellis board stats`
            : `the task board is ${warning.bytes} B; see trellis board stats`
      });
    }
  }
  return {
    project: { name: state.project.name, profile: state.project.profile },
    stage: checksResult.stage,
    gates,
    staleGates: stale,
    driftedGates: drift,
    // The per-task gate map grows with every task that passed review: at 1,411
    // tasks it was 37% of `status`. Agents need the counts, not the history;
    // `task show` still exposes the per-task gate.
    taskGates: taskGateCounts(state.taskGates),
    tasks: taskCounts(tasks),
    checks: { summary: checksResult.summary, blocking: checksResult.checks.filter((check) => hasBlocking([check])) },
    attention: attention.slice(0, ATTENTION_CAP),
    attentionTotal: attention.length,
    attentionTruncated: attention.length > ATTENTION_CAP,
    health,
    leases,
    changes: { total: changeList.length, open: changeList.filter((change) => change.status === 'open').length },
    next
  };
}

// Use one routing decision for the cards, guide and approval commands. A brief
// alone needs the gate but can skip materializing candidate cards (limit: 0).
async function readNext(root, state, tasks, role, options = {}) {
  const changes = await gateChanges(root, state);
  const checksResult = await runChecks(root, null, { changes, preview: options.preview, sample: options.parsed && { state, parsed: options.parsed } });
  const next = await nextFrom(root, state, tasks, checksResult.checks, role, { ...options, changes });
  if (next.gate?.blocked) {
    const failures = next.checks.filter((item) => hasBlocking([item]));
    checksResult.checks.push(...failures);
    checksResult.summary = summarize(checksResult.checks);
    checksResult.exitCode = exitCodeFor(checksResult.checks);
  }
  return { next, checksResult, changes };
}

export async function nextAction(root, role = null, { limit = null, batch = null, strategy = 'priority', context = false } = {}) {
  const state = await loadState(root);
  const { tasks = [] } = await parseTasks(root);
  const { next, checksResult } = await readNext(root, state, tasks, role, { limit, batch, strategy });
  if (context && next.kind === 'tasks') {
    const sources = sourceMap(tasks);
    const brief = await briefFrom(root, state, tasks, checksResult, { role, next, sources });
    attachTaskContext(next, tasks, brief, sources);
  }
  return next;
}

// Context is a projection, not a second source of truth: every field below is
// built from the state, board, evidence and leases the other read commands use.
// It exists so an agent can answer "where am I, what may I do, what is waiting
// on a human" in one call instead of stitching status/next/brief/task show.
const CONTEXT_TASK_CAP = 10;
const CONTEXT_RECORD_CAP = 20;
const CONTEXT_CHECK_CAP = 20;

function leaseCard(lease) {
  return {
    id: lease.id,
    taskId: lease.taskId,
    actor: lease.actor,
    domains: lease.domains,
    createdAt: lease.createdAt,
    heartbeatAt: lease.heartbeatAt ?? null,
    lastSeen: leaseLastSeen(lease)
  };
}

export async function projectContext(root, options = {}) {
  const { role = null } = options;
  let saved;
  if (options.extend !== undefined) {
    if (typeof options.extend !== 'string' || !/^R-\d+$/.test(options.extend) || options.fromDecision !== undefined ||
        options.fromProposal !== undefined || (options.proposal !== undefined && options.proposal !== true)) {
      throw new UsageError('extend needs a registered decision ID, separate from a revision');
    }
    saved = await proposalRecords(root, options.extend);
    options = { ...options, proposal: true, milestone: options.milestone ?? saved.proposal.milestone.id };
  }
  if (options.fromDecision !== undefined) {
    if (options.fromProposal !== undefined || options.decision !== undefined) {
      throw new UsageError('Use fromDecision separately from fromProposal and decision');
    }
    saved = await proposalRecords(root, options.fromDecision);
    options = { ...options, fromProposal: saved.proposal, decision: saved.record.id };
  }
  const request = intakeOptions(options);
  const requestedRole = role === null || role === undefined || String(role).trim() === ''
    ? null
    : String(role).trim();
  const roleName = requestedRole ? requestedRole.split(':')[0] : null;
  // Filter ready tasks by role. For active work match the full lease owner.
  const actor = requestedRole && requestedRole.includes(':') ? requestedRole : null;

  const state = await loadState(root);
  const parsed = await parseTasks(root);
  const tasks = parsed.tasks ?? [];
  const preview = options.approval || request?.revision || request?.extend ? evidencePreview(root) : null;
  const leases = await leaseStatus(root, { migrate: !preview });
  const session = sessionId();
  const current = actor && session ? await activeTaskFrom(root, { tasks, leases, session, actor }) : null;
  const records = saved?.records ?? await listRecords(root);
  const preflightStale = options.inbox || options.approval;
  const { next, checksResult, changes } = await readNext(root, state, tasks, roleName, {
    actor, leases, current, records, preview, limit: preflightStale ? 0 : null, preflightStale
  });
  const sources = sourceMap(tasks);
  const brief = await briefFrom(root, state, tasks, checksResult, { role: roleName, next, sources });
  if (options.approval) {
    return {
      project: brief.project, stage: brief.stage, role: requestedRole,
      approval: buildApproval({ next, brief, state, changes, counts: taskCounts(tasks), preview, limit: options.limit })
    };
  }
  // The active-task branch of next can hide ready tasks excluded by leases.
  const { ready, excluded } = await leaseBlockedReady(root, tasks, roleName, leases);
  if (options.inbox) {
    return {
      project: brief.project, stage: brief.stage, role: requestedRole,
      inbox: buildInbox({ next, brief, checks: checksResult.checks, tasks, records, excluded, limit: options.limit })
    };
  }

  attachTaskContext(next, tasks, brief, sources);
  const openRecords = records.filter((record) => record.status === 'open');
  const inProgress = tasks.filter((task) => task.status === 'in_progress');
  const first = next.tasks?.[0]?.id;
  if (first) inProgress.sort((a, b) => Number(b.id === first) - Number(a.id === first));
  const active = [];
  for (const task of inProgress.slice(0, CONTEXT_TASK_CAP)) {
    const lease = leases.find((item) => item.taskId === task.id) ?? null;
    const items = preview ? await preview.list(task.id) : await listEvidence(root, task.id);
    const evidence = items.filter((item) => !item.retracted);
    active.push({
      id: task.id,
      title: task.title,
      status: task.status,
      role: task.role,
      milestone: task.milestone ?? null,
      source: task.source ?? null,
      effectiveSource: sources.get(task.id) ?? task.source ?? null,
      scope: task.scope,
      acceptance: clampText(task.acceptance, 240),
      verification: task.verification,
      lease: lease ? leaseCard(lease) : null,
      records: recordsForTask(openRecords, task.id, sources.get(task.id)).map(recordCard),
      evidence: {
        active: evidence.length,
        passing: evidence.filter((item) => item.verdict === 'pass').map((item) => item.id),
        failing: evidence.filter((item) => item.verdict === 'fail').map((item) => item.id)
      },
      claimCommand: lease ? null : `trellis task claim ${task.id} --by ${task.role}:<name>`,
      heartbeatCommand: lease ? `trellis lease heartbeat ${task.id} --by ${lease.actor}` : null,
      finishCommand: `trellis task finish ${task.id} --run "${task.verification}" --clear --by ${task.role}:<name>`
    });
  }

  const mine = actor
    ? leases.filter((lease) => lease.actor === actor)
    : roleName
      ? leases.filter((lease) => String(lease.actor).startsWith(`${roleName}:`))
      : [];

  const gate = next.kind === 'gate' && next.gate
    ? {
        ...next.gate,
        status: brief.gate.status,
        needsUser: true,
        command: next.command ?? null,
        waiveCommand: next.waiveCommand ?? null
      }
    : brief.gate
      ? { ...brief.gate, needsUser: next.needsUser, command: null }
      : null;

  // Advisory only: the workflow for a new requirement is a semantic decision.
  // Nothing here creates a new ledger or blocks task/change creation; it names
  // the existing commands an agent should use to evaluate and get confirmation.
  const intake = {
    guidance: 'Check all task states and settled decisions (increase --limit if truncated). Clarify scope, acceptance, reuse, milestone and ROADMAP impact. Use --parent or --follow-up-of for in-scope work. After G4, ask a human to confirm new work (required) or close without work (none). Link confirmed tasks to the decision and the matching milestone exit.',
    commands: {
      inbox: 'trellis context --inbox',
      assess: 'trellis context --requirement "<requirement>" --json',
      propose: 'trellis context --requirement "<requirement>" --proposal',
      backlog: 'trellis task list --json',
      records: 'trellis record list --json',
      search: 'trellis search "<requirement>"',
      coverage: 'trellis plan coverage --strict',
      decision: 'trellis record add --kind decision --global --text "<proposal>" --by <role>:<name>',
      confirm: decisionCommand('<R-NNN>', 'required'),
      close: decisionCommand('<R-NNN>', 'none'),
      change: 'trellis change add --title "<title>" --scope <paths> --acceptance "<a>" --by <role>:<name>',
      task: 'trellis task add --title "<title>" --scope <paths> --acceptance "<a>" --verification "<v>" --milestone Mx --source "RECORD#R-NNN,ROADMAP#Mx/exit-N" --change C-NNN --by <role>:<name>'
    }
  };

  if (request) {
    const [registeredChanges, milestones] = await Promise.all([listChanges(root), milestonesFromRoadmap(root)]);
    Object.assign(intake, assessRequirement(request, {
      state, tasks, sources, records, changes: registeredChanges, milestones, leases, stale: changes.stale
    }));
    if (intake.proposal) {
      intake.commands.recordProposal = 'trellis record add --from-proposal <file|-> --by <role>:<name>';
      intake.commands.showProposal = 'trellis proposal show <R-NNN>';
      intake.commands.proposalStatus = 'trellis proposal status <R-NNN|T-NNN|C-NNN|M0>';
      intake.commands.proposalImpact = 'trellis proposal impact <R-NNN> --requirement "<change>"';
      intake.commands.extendProposal = 'trellis proposal extend <R-NNN> --requirement "<change>" --json';
      intake.commands.reviseProposal = `trellis proposal revise <R-NNN> --edits '{"P1":{"scope":"src/api"}}' --json`;
      intake.commands.registerProposal = 'trellis task add --from-decision <R-NNN> --change new --by <role>:<name>';
    }
  }

  // A candidate can already be in progress: `next` returns active work when
  // nothing new is ready. Telling the agent to claim it again would be wrong.
  const activeById = new Map(active.map((task) => [task.id, task]));
  let nextCommand = 'trellis status';
  if (next.kind === 'gate') {
    nextCommand = next.command;
  } else if (next.kind === 'tasks' && next.tasks?.length) {
    const candidate = next.tasks[0];
    const activeTask = activeById.get(candidate.id);
    if (!activeTask) nextCommand = `trellis task claim ${candidate.id} --by ${candidate.role}:<name>`;
    else if (activeTask.records.length > 0) nextCommand = `trellis task show ${candidate.id} --context`;
    else nextCommand = activeTask.finishCommand;
  }

  const blocking = checksResult.checks.filter((check) => hasBlocking([check]));
  const decisions = openRecords.filter((record) => record.kind === 'decision');
  return {
    project: { name: state.project.name, profile: state.project.profile },
    stage: brief.stage,
    role: requestedRole,
    gate,
    guide: brief.guide,
    read: brief.read,
    write: brief.write,
    mustNot: brief.mustNot,
    intake,
    tasks: {
      candidates: next.tasks ?? [],
      excluded,
      active,
      activeTotal: inProgress.length,
      totalReady: ready.length + excluded.length,
      truncated: Boolean(next.truncated)
    },
    records: {
      open: openRecords.slice(0, CONTEXT_RECORD_CAP).map(recordCard),
      openTotal: openRecords.length,
      decisionsTotal: decisions.length,
      decisionsNeedingHuman: decisions.slice(0, CONTEXT_RECORD_CAP).map(recordCard)
    },
    leases: {
      mine: mine.map(leaseCard),
      held: leases.slice(0, CONTEXT_RECORD_CAP).map(leaseCard),
      heldTotal: leases.length
    },
    checks: {
      summary: checksResult.summary,
      blocking: blocking.slice(0, CONTEXT_CHECK_CAP).map((check) => ({
        code: check.code,
        severity: check.severity,
        message: check.message,
        artifact: check.artifact ?? null,
        task: check.task ?? null
      })),
      blockingTotal: blocking.length
    },
    next: {
      kind: next.kind,
      needsUser: next.needsUser,
      reason: next.reason,
      command: nextCommand
    },
    commands: brief.commands
  };
}

const STRATEGIES = ['priority', 'unblock', 'oldest'];

// Every read command answers within a budget: a caller that needs more asks.
const NEXT_TASK_CAP = 10;
const ATTENTION_CAP = 50;

function unblockCounts(tasks) {
  const counts = new Map();
  for (const task of tasks) {
    if (task.status === 'done' || task.status === 'canceled') continue;
    for (const dependency of task.dependsOn) counts.set(dependency, (counts.get(dependency) ?? 0) + 1);
  }
  return counts;
}

async function leaseBlockedReady(root, tasks, role, held = null) {
  const leases = (held ?? await leaseStatus(root)).filter((lease) => lease.state === 'held');
  const ready = readyTasks(tasks, role);
  const usable = [];
  const excluded = [];
  for (const task of ready) {
    const conflicts = leases.filter(
      (lease) => lease.taskId !== task.id && task.scope.some((domain) => lease.domains.some((other) => overlaps(domain, other)))
    );
    if (conflicts.length > 0) {
      excluded.push({
        id: task.id,
        code: 'LEASE_CONFLICT',
        heldBy: conflicts.map((lease) => lease.taskId)
      });
    } else {
      usable.push(task);
    }
  }
  return { ready: usable, excluded };
}

function selectTaskBatch(tasks, role, { batch, strategy = 'priority', excludeIds = new Set() } = {}) {
  const mode = STRATEGIES.includes(strategy) ? strategy : 'priority';
  const unblocks = unblockCounts(tasks);
  const rank = (task) => ({ high: 0, medium: 1, low: 2 }[task.priority] ?? 1);
  const ageKey = (task) => task.createdAt ?? '0000-00-00';
  const compare = (a, b) => {
    if (mode === 'unblock') {
      const byUnblock = (unblocks.get(b.id) ?? 0) - (unblocks.get(a.id) ?? 0);
      if (byUnblock !== 0) return byUnblock;
    }
    if (mode === 'oldest') {
      const byAge = ageKey(a).localeCompare(ageKey(b));
      if (byAge !== 0) return byAge;
      const byId = a.id.localeCompare(b.id, 'en', { numeric: true });
      if (byId !== 0) return byId;
    }
    const byPriority = rank(a) - rank(b);
    if (byPriority !== 0) return byPriority;
    const byAge = ageKey(a).localeCompare(ageKey(b));
    if (byAge !== 0) return byAge;
    const byMilestone = String(a.milestone).localeCompare(String(b.milestone), 'en', { numeric: true });
    if (byMilestone !== 0) return byMilestone;
    const byUnblock = (unblocks.get(b.id) ?? 0) - (unblocks.get(a.id) ?? 0);
    if (byUnblock !== 0) return byUnblock;
    return a.id.localeCompare(b.id, 'en', { numeric: true });
  };

  const selected = [];
  for (const task of [...readyTasks(tasks, role)].sort(compare)) {
    if (selected.length >= batch) break;
    if (excludeIds.has(task.id)) continue;
    if (task.scope.some((domain) => selected.some((picked) => picked.scope.some((other) => overlaps(domain, other))))) {
      continue;
    }
    const count = unblocks.get(task.id) ?? 0;
    const days = ageDays(task);
    const why = [
      `${task.priority} priority`,
      days !== null ? `age ${days}d` : null,
      task.milestone ? `milestone ${task.milestone}` : null,
      count > 0 ? `unblocks ${count}` : null
    ].filter(Boolean).join(', ');
    selected.push({
      id: task.id,
      title: task.title,
      role: task.role,
      scope: task.scope,
      acceptance: task.acceptance,
      priority: task.priority,
      milestone: task.milestone,
      createdAt: task.createdAt,
      ageDays: ageDays(task),
      source: task.source ?? null,
      unblocks: count,
      why
    });
  }
  return selected;
}

const STALE_LEASE_HOURS = 24;
const OPEN_STATUSES = ['todo', 'ready', 'in_progress'];

function ageDays(task) {
  if (!task.createdAt) return null;
  const stamp = Date.parse(task.createdAt);
  if (!Number.isFinite(stamp)) return null;
  return Math.max(0, Math.floor((Date.now() - stamp) / 86400000));
}

function backlogLimit() {
  const value = Number.parseInt(process.env.TRELLIS_MAX_OPEN ?? '0', 10);
  return Number.isInteger(value) && value > 0 ? value : 0;
}
const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 };

async function adoptionMetrics(root, state, status, tasks) {
  const counts = { taskRowsAdded: 0, gatePassed: 0, gateWaived: 0, digestRefreshes: 0 };
  try {
    const text = await readText(path.join(root, META_DIR, AUDIT_FILE));
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        continue;
      }
      if (event.action === 'task.added' || event.action === 'task.followUp') counts.taskRowsAdded += 1;
      else if (/^gate\.G\d+\.passed$/.test(event.action ?? '')) counts.gatePassed += 1;
      else if (/^gate\.G\d+\.waived$/.test(event.action ?? '')) counts.gateWaived += 1;
      else if (event.action === 'gate.digest.refreshed') counts.digestRefreshes += 1;
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const gateDecisions = counts.gatePassed + counts.gateWaived;
  const doneTasks = tasks.filter((task) => task.status === 'done');
  const reviewed = doneTasks.filter((task) => taskGateSatisfied(state, task.id)).length;
  const now = Date.now();
  const staleGateAges = status.staleGates.map((item) => {
    const at = state.gates?.[item.gate]?.at ? Date.parse(state.gates[item.gate].at) : NaN;
    return {
      gate: item.gate,
      approvalAgeHours: Number.isFinite(at) ? Math.round((now - at) / 36000) / 100 : null
    };
  });
  const ages = staleGateAges.map((item) => item.approvalAgeHours).filter((value) => value !== null);
  return {
    totals: counts,
    gateDecisions,
    gateApprovalsPer100TaskAdds: counts.taskRowsAdded > 0
      ? Math.round((gateDecisions / counts.taskRowsAdded) * 10000) / 100
      : null,
    waiverRatio: gateDecisions > 0 ? Math.round((counts.gateWaived / gateDecisions) * 10000) / 100 : null,
    staleGates: status.staleGates.length,
    staleGateAges,
    oldestStaleApprovalAgeHours: ages.length > 0 ? Math.max(...ages) : null,
    g5Coverage: doneTasks.length > 0 ? Math.round((reviewed / doneTasks.length) * 10000) / 100 : null
  };
}

export async function projectReport(root) {
  const status = await projectStatus(root);
  const state = await loadState(root);
  const { tasks = [] } = await parseTasks(root);
  const gaps = [];

  for (const check of status.checks.blocking.filter((check) => check.code !== 'GATE_STALE')) {
    gaps.push({
      kind: 'check',
      severity: check.severity === 'fail' ? 'high' : 'medium',
      code: check.code,
      message: check.message,
      action: check.artifact ? `trellis check --stage ${status.stage}` : null
    });
  }

  const pendingGate = activeProjectGates(state).find((id) => status.gates[id]?.status !== 'passed' && status.gates[id]?.status !== 'waived');
  if (pendingGate) {
    const gate = GATE_DEFS[pendingGate];
    gaps.push({
      kind: 'gate',
      severity: 'high',
      code: 'GATE_PENDING',
      message: `${pendingGate} ${gate.title} is pending (approvers: ${gate.approvers.join(', ')})`,
      action: `trellis brief --role ${gate.approvers[0]}`
    });
  }

  for (const item of status.staleGates) {
    gaps.push({
      kind: 'gate',
      severity: 'high',
      code: 'GATE_STALE',
      message: `${item.gate} was approved before ${item.changed.join(', ')} changed`,
      action: approvalCommand(GATE_DEFS[item.gate])
    });
  }

  for (const record of await listRecords(root, { openOnly: true })) {
    gaps.push({
      kind: 'record',
      severity: record.severity === 'high' ? 'high' : 'medium',
      code: record.kind === 'decision' ? 'DECISION_OPEN' : 'GAP_OPEN',
      message: `${record.id} (${record.kind}) from ${record.fromTask ?? 'project'}: ${clampText(record.text)}`,
      action: record.kind === 'decision'
        ? decisionCommand(record.id, '<required|none>')
        : `trellis record resolve ${record.id} --resolution "..." --by human:<name>`
    });
  }
  const reportHead = await headCommit(root);
  for (const task of tasks.filter((item) => item.status === 'done')) {
    const checks = await verifyTaskEvidence(root, task.id, { head: reportHead });
    const failing = checks.filter((check) => check.severity === 'fail');
    if (failing.length > 0) {
      gaps.push({
        kind: 'evidence',
        severity: 'high',
        code: 'EVIDENCE_NOT_PASSING',
        message: `${task.id} is done but has no passing evidence (${failing.map((check) => check.code).join(', ')})`,
        action: `trellis evidence add --task ${task.id} --kind test --uri <file|url|commit> --verdict pass --by <role>:<name>`
      });
    }
  }

  const now = Date.now();
  for (const lease of status.leases) {
    const ageHours = Math.floor((now - Date.parse(leaseLastSeen(lease))) / 3_600_000);
    if (Number.isFinite(ageHours) && ageHours >= STALE_LEASE_HOURS) {
      gaps.push({
        kind: 'lease',
        severity: 'medium',
        code: 'LEASE_STALE',
        message: `${lease.taskId} lease is ${ageHours}h old (${lease.actor} on ${lease.domains.join(', ')})`,
        action: `trellis lease release ${lease.taskId} --by <role>:<name>`
      });
    }
  }

  gaps.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  // Progress is a projection of `status`, not a second count of the same state.
  const gateEntries = PROJECT_GATES.map((id) => status.gates[id]).filter((gate) => gate?.active);
  const milestones = await milestonesFromRoadmap(root);
  const milestoneProgress = computeMilestoneProgress(milestones, tasks);
  const metrics = await adoptionMetrics(root, state, status, tasks);
  return {
    project: status.project,
    stage: status.stage,
    metrics,
    progress: {
      gates: {
        passed: gateEntries.filter((gate) => ['passed', 'waived'].includes(gate.status)).length,
        total: gateEntries.length
      },
      tasks: { done: status.tasks.done, total: status.tasks.total }
    },
    gaps: gaps.slice(0, 20),
    milestones: milestoneProgress,
    records: await recordSummary(root),
    next: status.next
  };
}

const ROLE_MUST_NOT = {
  human: ['approve a gate on behalf of an agent', 'let a role approve work it produced'],
  coordinator: ['write product code', 'approve G5'],
  architect: ['write product code', 'approve a gate for work you produced'],
  executor: ['approve a gate for work you produced', 'edit .trellis/docs/ARCHITECTURE.md'],
  reviewer: ['change the code under review', 'approve a gate for work you produced'],
  verifier: ['change the code under test', 'approve a gate for work you produced'],
  operator: ['write product code', 'approve a gate for work you produced']
};

// The brief is pure over already-loaded project data, so `context` can build
// one without re-reading the board and the checks a second time.
async function briefFrom(root, state, tasks, checksResult, { role, next, sources }) {
  const stage = checksResult.stage;
  const selected = next.kind === 'gate' ? next.gate : null;
  const stale = checksResult.checks.filter((check) => check.code === 'GATE_STALE');
  const gateId = selected?.id ?? firstUnsatisfiedProjectGate(state, stale);
  const isStale = stale.some((check) => check.gate === gateId);
  const gate = gateId ? GATE_DEFS[gateId] : null;
  const chosenRole = role ?? gate?.approvers?.[0] ?? 'human';
  if (!ROLES.includes(chosenRole)) {
    throw new UsageError(`unknown role '${chosenRole}' (choose: ${ROLES.join(', ')})`);
  }

  const artifactPath = (id) => `${META_DIR}/${ARTIFACTS[id].path}`;
  const guideBase = guideForStage(selected ? gate.stage : stage);
  const guide = guideBase ? { ...guideBase, available: await exists(path.join(root, guideBase.path)) } : null;
  const artifactRead = (gateId ? gate.reads ?? gate.artifacts : ['PROJECT', 'OPERATIONS']).map(artifactPath);
  const read = [...(guide?.available ? [guide.path] : []), ...artifactRead];
  const write = gate ? gate.artifacts.map(artifactPath) : [];
  if (gateId === 'G2') write.push(`${META_DIR}/docs/adr/*.md`);
  const blocking = checksResult.checks
    .filter((check) => check.severity === 'fail' || check.severity === 'unavailable')
    .map((check) => ({
      code: check.code,
      severity: check.severity,
      message: check.message,
      artifact: check.artifact ?? null
    }));
  let focus = null;
  if (selected?.task) focus = taskById(tasks, selected.task);
  else if (next.tasks?.length) focus = taskById(tasks, next.tasks[0].id);
  else if (next.kind === 'tasks' && stage === 'executing') {
    focus = tasks.find((task) => task.status === 'in_progress') ?? tasks.find((task) => ['todo', 'ready'].includes(task.status));
  }

  const actionable = selected && !selected.blocked;
  const canApprove = actionable && gate.approvers.includes(chosenRole);
  const target = selected ?? gate;
  const gateState = selected?.task ? state.taskGates?.[selected.task] : state.gates?.[gateId];
  const waiveCommand = target && !isStale ? waiverCommand(target) : null;
  return {
    project: { name: state.project.name, profile: state.project.profile },
    stage,
    role: chosenRole,
    gate: gate
      ? {
          id: gate.id,
          title: gate.title,
          status: gateStatus(gateState),
          ...(!selected ? { preview: true } : {}),
          ...(selected?.blocked ? { blocked: true } : {}),
          ...(selected?.task ? { task: selected.task } : {}),
          ...(isStale ? { stale: true } : {}),
          approvers: gate.approvers,
          waiveCommand
        }
      : null,
    read,
    write,
    guide,
    mustNot: ROLE_MUST_NOT[chosenRole] ?? [],
    task: focus
      ? {
          id: focus.id,
          title: focus.title,
          status: focus.status,
          role: focus.role,
          milestone: focus.milestone ?? null,
          source: focus.source ?? null,
          effectiveSource: sources.get(focus.id) ?? focus.source ?? null,
          scope: focus.scope,
          acceptance: focus.acceptance,
          verification: focus.verification
        }
      : null,
    checks: { summary: checksResult.summary, blocking },
    commands: {
      check: selected?.blocked ? next.command : gate ? `trellis check --stage ${gate.stage}` : 'trellis check',
      approve: canApprove ? approvalCommand(target, chosenRole) : null,
      waive: actionable ? waiveCommand : null,
      request:
        actionable && !canApprove
          ? `ask ${gate.approvers.join(' or ')} to run: ${approvalCommand(target)}`
          : null,
      blocked: focus?.status === 'in_progress' && !selected
        ? `trellis task ask ${focus.id} --question "<one question>" --by ${role ?? focus.role}:<name>`
        : null
    }
  };
}

export async function agentBrief(root, { role = null } = {}) {
  const state = await loadState(root);
  const { tasks = [] } = await parseTasks(root);
  const { next, checksResult } = await readNext(root, state, tasks, role, { limit: 0 });
  return briefFrom(root, state, tasks, checksResult, { role, next, sources: sourceMap(tasks) });
}

export async function reapLeases(root, { by, olderThanHours = 24, reason = null, observe = false } = {}) {
  if (!by) throw new UsageError('lease reap needs --by human:<name> or coordinator:<name>');
  const actor = parseActor(by);
  if (!['human', 'coordinator'].includes(actor.role)) {
    throw new RefusedError('LEASE_REAP_ROLE', 'only a human or coordinator may reap stale leases', { by: actor.raw });
  }
  if (actor.role === 'coordinator' && !reason) {
    throw new UsageError('a coordinator reap needs --reason "<why the holder is dead>"');
  }
  const hours = Number(olderThanHours);
  if (!Number.isFinite(hours) || hours <= 0) throw new UsageError('--older-than needs a positive number of hours');
  const cutoff = Date.now() - hours * 60 * 60 * 1000;
  const state = await loadState(root);
  const stale = (await leaseStatus(root)).filter((lease) => Date.parse(leaseLastSeen(lease)) < cutoff);
  const released = [];
  const wouldRelease = [];
  const skipped = [];
  for (const lease of stale) {
    if (actor.role === 'coordinator') {
      const holderRole = parseActor(lease.actor).role;
      const active = state.audit.filter(
        (event) =>
          event.detail?.task === lease.taskId &&
          event.action !== 'task.claimed' &&
          Date.parse(event.at) >= Date.parse(lease.createdAt)
      );
      if (holderRole !== 'executor' || active.length > 0) {
        skipped.push({
          taskId: lease.taskId,
          code: holderRole !== 'executor' ? 'LEASE_HOLDER_NOT_EXECUTOR' : 'LEASE_HAS_ACTIVITY',
          message:
            holderRole !== 'executor'
              ? `holder ${lease.actor} is not an executor`
              : `${active.length} audit event(s) since the claim`
        });
        continue;
      }
    }
    if (observe) {
      wouldRelease.push(lease.taskId);
      continue;
    }
    await releaseLease(root, lease.taskId, by);
    appendAudit(state, 'lease.reaped', actor, { task: lease.taskId, reason });
    released.push(lease.taskId);
  }
  if (!observe) await saveState(root, state);
  return {
    released,
    skipped,
    count: released.length,
    olderThanHours: hours,
    reason,
    ...(observe ? { observe: true, wouldRelease } : {})
  };
}

export async function claimTask(root, taskId, { by, paths, dryRun = false, now = null } = {}) {
  const actor = parseActor(by);
  const state = await loadState(root);
  if (process.env.TRELLIS_STRICT === '1' && !gateSatisfied(state, 'G4')) {
    throw new RefusedError('GATE_OUT_OF_ORDER', 'cannot claim a task before G4 Ready (TRELLIS_STRICT=1)', {
      gate: 'G4'
    });
  }
  const { tasks } = await parseTasks(root);
  const task = taskById(tasks, taskId);
  if (!task) throw new RefusedError('TASK_UNKNOWN', `task ${taskId} is not on the task board`, { task: taskId });
  if (task.statusValid === false) {
    throw new RefusedError('TASK_STATUS_INVALID', `task ${taskId} has unknown status '${task.status}'`, {
      task: taskId,
      status: task.status
    });
  }
  if (actor.role !== task.role && !['coordinator', 'human'].includes(actor.role)) {
    throw new RefusedError('TASK_ROLE', `${actor.raw} cannot claim ${taskId}; it is assigned to ${task.role}`, {
      task: taskId,
      role: task.role
    });
  }
  if (task.status === 'in_progress') {
    const held = (await leaseStatus(root)).find((item) => item.taskId === taskId);
    if (held) return { task, lease: held, idempotent: true };
    // No lease: the claim that put this row in `in_progress` is dead. The
    // transition table has no in_progress -> todo/ready, so without this branch
    // the task can be neither claimed nor released -- a dead end whose only exit
    // is a hand edit of the board. Take it over, but keep the fact.
    if (process.env.TRELLIS_NO_TAKEOVER === '1') {
      throw new RefusedError(
        'TASK_STALE_TAKEOVER_REFUSED',
        `${taskId} is in_progress with no lease; takeover is disabled by TRELLIS_NO_TAKEOVER=1`,
        { task: taskId }
      );
    }
  } else if (!['todo', 'ready'].includes(task.status)) {
    throw new RefusedError('TASK_NOT_CLAIMABLE', `task ${taskId} is '${task.status}', not todo/ready`, { task: taskId });
  }
  for (const domain of task.scope) {
    if (!isSafeDomain(domain)) {
      throw new RefusedError('TASK_SCOPE_INVALID', `task ${taskId} has an unsafe scope '${domain}' (globs and .. are not writable)`, {
        task: taskId,
        domain
      });
    }
  }
  const requested = paths ? parseScope(paths) : [];
  for (const path of requested) {
    if (!isSafeDomain(path)) {
      throw new UsageError(`--paths '${path}' is unsafe: use a relative path without '..', '*' or an absolute path`);
    }
    if (!task.scope.some((domain) => covers(domain, path))) {
      throw new RefusedError('LEASE_OUT_OF_SCOPE', `${path} is not inside ${taskId}'s scope`, {
        task: taskId,
        path,
        scope: task.scope
      });
    }
  }
  const leaseDomains = requested.length > 0 ? requested : task.scope;
  if (dryRun) {
    const conflicts = await leaseConflicts(root, { taskId, domains: leaseDomains, now });
    if (conflicts.length > 0) {
      throw new RefusedError(
        'LEASE_CONFLICT',
        `cannot lease ${leaseDomains.join(', ')} for ${taskId}: ${conflicts
          .map((conflict) => `${conflict.domain} is held by ${conflict.taskId} (${conflict.actor})`)
          .join('; ')}`,
        { conflicts }
      );
    }
    return { task, lease: { taskId, actor: actor.raw, domains: leaseDomains, dryRun: true }, dryRun: true };
  }
  const openChildren = tasks.filter(
    (item) => item.parent === taskId && !['done', 'canceled'].includes(item.status)
  );
  if (openChildren.length > 0) {
    throw new RefusedError('PARENT_HAS_OPEN_CHILDREN', `task ${taskId} has open child task(s): ${openChildren.map((item) => item.id).join(', ')}`, {
      task: taskId,
      children: openChildren.map((item) => item.id)
    });
  }
  const done = new Set(tasks.filter((item) => item.status === 'done').map((item) => item.id));
  const waitingOn = task.dependsOn.filter((dependency) => !done.has(dependency));
  if (waitingOn.length > 0) {
    throw new RefusedError('TASK_BLOCKED_BY_DEPENDENCY', `task ${taskId} waits on ${waitingOn.join(', ')}`, {
      task: taskId,
      waitingOn
    });
  }

  const lease = await acquireLease(root, { taskId, actor: actor.raw, domains: leaseDomains, now });
  const takenOver = task.status === 'in_progress';
  if (takenOver) {
    appendAudit(state, 'task.taken_over', actor, {
      task: taskId,
      lease: lease.id,
      reason: 'in_progress with no lease'
    });
  } else {
    await updateTaskStatus(root, taskId, 'in_progress');
    appendAudit(state, 'task.claimed', actor, { task: taskId, lease: lease.id });
  }
  await saveState(root, state);
  // Everything the executor needs to start belongs in the claim answer: the
  // task's own conclusions, its archived reports and the exact finish command.
  // Otherwise the agent spends the next 2-3 turns fetching them.
  const work = {
    acceptance: task.acceptance,
    verification: task.verification,
    scope: task.scope,
    records: await recordRefsForTask(root, taskId, { source: sourceMap(tasks).get(taskId) }),
    reports: await taskReportSummary(root, taskId),
    finish: `trellis task finish ${taskId} --run "<verification>" --clear --report "<what you did>" --by ${actor.raw}`
  };
  return { task: { ...task, status: 'in_progress' }, lease, takenOver, work };
}

// A session pointer counts only while it still describes the same live work:
// the task is in progress, a lease is held by the actor that started it, and
// the command's actor (when given) is that actor too. Anything else is ignored,
// so a finished, canceled, recovered, released or taken-over task cannot be
// reached through the shortcut.
async function activeTaskFrom(root, { tasks = null, leases = null, session = null, actor = null } = {}) {
  const ledger = await readSessions(root);
  const entry = liveSession(ledger, { session, root });
  if (!entry) return null;
  const board = tasks ?? (await parseTasks(root)).tasks ?? [];
  const task = taskById(board, entry.taskId);
  if (!task || task.status !== 'in_progress') return null;
  const held = leases ?? await leaseStatus(root);
  const lease = held.find((item) => item.taskId === task.id) ?? null;
  if (!lease) return null;
  if (entry.actor && lease.actor !== entry.actor) return null;
  if (actor && entry.actor && actor !== entry.actor) return null;
  return { ...entry, task, lease };
}

export async function resolveActiveTask(root, { session = null, actor = null } = {}) {
  return activeTaskFrom(root, { session, actor });
}

// The controlled entry into execution: the task must be in the candidate set
// `next` would return for this role, and then the ordinary `claimTask` runs
// unchanged. The lease remains the lock and the claim audit remains the record;
// the session pointer below is only a projection that lets this session omit a
// repeated task id.
export async function startTask(root, taskId, { by, paths = null, now = null } = {}) {
  if (!taskId) throw new UsageError('task start needs a task id');
  const actor = parseActor(by);
  const { tasks } = await parseTasks(root);
  const task = taskById(tasks, taskId);
  if (!task) throw new RefusedError('TASK_UNKNOWN', `task ${taskId} is not on the task board`, { task: taskId });

  // The default `next` payload is capped for size; that cap is a display limit,
  // not a selection rule, so ask for the whole candidate set before deciding.
  const next = await nextAction(root, actor.role, { limit: Number.MAX_SAFE_INTEGER });
  const candidate = next.kind === 'tasks'
    ? (next.tasks ?? []).find((item) => item.id === taskId) ?? null
    : null;
  if (!candidate) {
    const excluded = (next.excluded ?? []).find((item) => item.id === taskId) ?? null;
    throw new RefusedError(
      'TASK_NOT_IN_NEXT',
      `task ${taskId} is not in the ${actor.role} candidate set (next: ${next.kind})`,
      {
        task: taskId,
        role: actor.role,
        nextKind: next.kind,
        gate: next.gate?.id ?? null,
        reason: next.reason ?? null,
        command: next.command ?? null,
        ...(excluded ? { code: excluded.code, heldBy: excluded.heldBy } : {})
      }
    );
  }
  const session = sessionId();
  let previous = null;
  if (session) {
    const existing = await activeTaskFrom(root, { tasks, session, actor: actor.raw });
    if (existing && existing.taskId !== taskId) {
      throw new RefusedError(
        'SESSION_ACTIVE_TASK',
        `session '${session}' already has active task ${existing.taskId}; finish or release it first`,
        { session, task: existing.taskId }
      );
    }
    const ledger = await readSessions(root);
    previous = ledger.sessions?.[session] ?? null;
    // Bind before claiming: if the claim fails, the rollback below leaves no
    // half-bound session pointing at work this command did not acquire.
    await setActiveTask(root, { session, taskId, actor: actor.raw });
  }
  let claimed;
  try {
    claimed = await claimTask(root, taskId, { by, paths, now });
  } catch (error) {
    if (session) {
      if (previous) {
        await setActiveTask(root, { session, taskId: previous.taskId, actor: previous.actor }).catch(() => {});
      } else {
        await clearActiveTask(root, { session }).catch(() => {});
      }
    }
    throw error;
  }
  return { ...claimed, start: { role: actor.role, candidate, session } };
}

function checkBacklogCapacity(tasks, count, actor, force = false) {
  const openTasks = tasks.filter((task) => OPEN_STATUSES.includes(task.status));
  const maxOpen = backlogLimit();
  if (maxOpen > 0 && openTasks.length + count > maxOpen) {
    if (!force) {
      throw new RefusedError(
        'TASK_BACKLOG_FULL',
        `${openTasks.length} open task(s) plus ${count} requested (limit ${maxOpen}); close work before adding more`,
        { open: openTasks.length, limit: maxOpen }
      );
    }
    if (actor.role !== 'human') {
      throw new RefusedError('TASK_BACKLOG_FORCE_ROLE', 'only a human may exceed TRELLIS_MAX_OPEN', {
        actor: actor.raw,
        open: openTasks.length,
        limit: maxOpen
      });
    }
  }
}

async function openChange(root, id) {
  const change = await getChange(root, id);
  if (!change) throw new RefusedError('CHANGE_UNKNOWN', `change ${id} does not exist`, { change: id });
  if (change.status === 'archived') {
    throw new RefusedError('CHANGE_ARCHIVED', `change ${id} is archived; open a new change instead`, { change: id });
  }
  return change;
}

function validateTaskAddition(tasks, references) {
  const checks = validateTasks(tasks, references);
  const blocking = checks.filter((check) => check.severity === 'fail');
  if (blocking.length > 0) {
    throw new RefusedError('TASK_INVALID', blocking.map((check) => check.message).join('; '), { checks: blocking });
  }
}

function auditTaskAddition(state, actor, task) {
  appendAudit(state, 'task.added', actor, {
    task: task.id,
    title: task.title,
    milestone: task.milestone,
    parent: task.parent
  });
}

export async function registerProposal(root, input, { decision, fromDecision, change: target, by } = {}) {
  if (fromDecision !== undefined && (input !== undefined || decision !== undefined)) {
    throw new UsageError('Use --from-decision separately from --from-proposal and --decision');
  }
  const saved = fromDecision === undefined ? null : await proposalRecords(root, fromDecision);
  decision = saved?.record.id ?? decision;
  if (!decision || !target || !by) throw new UsageError('task add needs --from-decision or --from-proposal with --decision, --change new|C-NNN and --by');
  const actor = parseActor(by);
  const proposal = reviewedProposal(saved?.proposal ?? input);
  const state = await loadState(root);
  const { tasks, error } = await parseTasks(root);
  if (error) throw new UsageError(error.message);
  const milestones = await milestonesFromRoadmap(root);
  const records = saved?.records ?? await listRecords(root);
  const record = saved?.record ?? await getRecord(root, decision, records);
  const changeCreated = target === 'new';
  let change = changeCreated
    ? await prepareChange(root, proposalChange(proposal, record.id, by))
    : await openChange(root, target);
  const batch = proposalRows(proposal, {
    tasks, milestones, taskIdMode: state.taskIdMode, record, records, change,
    leases: proposal.extension ? await leaseStatus(root, { migrate: false }) : []
  });
  const plan = activeProjectGates(state).filter((id) => /^G[0-4]$/.test(id));
  const pending = plan.find((id) => !gateSatisfied(state, id));
  if (pending) throw new RefusedError('TASK_BEFORE_PLAN', `Proposal registration needs ${pending} first`, { gate: pending });
  const { stale } = await gateChanges(root, state, plan);
  if (stale.length) throw new RefusedError('GATE_STALE', `${stale[0].gate} changed since approval`, stale[0]);
  if (batch.count) checkBacklogCapacity(tasks, batch.count, actor);
  const updates = batch.updated ?? [];
  const patches = new Map(updates.map((patch) => [patch.id, patch]));
  const revised = tasks.map((task) => patches.has(task.id) ? { ...task, ...patches.get(task.id) } : task);
  validateTaskAddition([...revised, ...batch.tasks], { milestones, ...await sourceReferenceIdsFor(root) });
  const board = await prepareTaskRows(root, batch.tasks, { requireSource: true, updates });
  for (const { id, ...patch } of updates) {
    appendAudit(state, 'task.edited', actor, { task: id, fields: Object.keys(patch), decision: record.id });
  }
  for (const task of batch.tasks) auditTaskAddition(state, actor, task);

  // All validation, including the Markdown round trip, precedes the first
  // write. The lock covers log checkpoints, publication and any rollback.
  const undo = [];
  try {
    if (changeCreated) {
      undo.push(await appendCheckpoint(changesPath(root)));
      change = await commitChange(root, change);
    }
    await writeText(board.file, board.updated);
    undo.push(() => writeText(board.file, board.original));
    undo.push(await appendCheckpoint(path.join(root, META_DIR, AUDIT_FILE)));
    await saveState(root, state);
  } catch (error) {
    const errors = [error];
    for (const restore of undo.reverse()) {
      try {
        await restore();
      } catch (failure) {
        errors.push(failure);
      }
    }
    if (errors.length > 1) throw new AggregateError(errors, `Proposal rollback failed after ${error.message}. Check ${change.id} and the board.`);
    throw error;
  }
  return { ...batch, change, changeCreated, nextCommand: 'trellis next --role executor --json' };
}

export async function addTask(
  root,
  {
    title,
    role = 'executor',
    scope = '',
    milestone = null,
    acceptance = '',
    verification = '',
    dependsOn = [],
    priority = 'medium',
    id = null,
    followUpOf = null,
    parent: parentId = null,
    source = null,
    change: changeId = null,
    force = false,
    by
  } = {}
) {
  if (!by) throw new UsageError('task add needs --by <role>:<name>');
  const normalizedPriority = String(priority ?? 'medium').trim().toLowerCase();
  if (!TASK_PRIORITIES.includes(normalizedPriority)) {
    throw new UsageError(`--priority must be one of: ${TASK_PRIORITIES.join(', ')}`);
  }
  const actor = parseActor(by);
  for (const [field, value] of Object.entries({ title, acceptance, verification })) {
    const text = String(value ?? '').trim();
    if (text === '') throw new UsageError(`task add needs --${field}`);
    if (/[|\n\r]/.test(text)) throw new UsageError(`--${field} must not contain '|' or a newline`);
    assertMaxLength(text, field, field === 'title' ? 200 : 2000);
  }
  const acceptanceError = parseAcceptanceCriteria(acceptance).error;
  if (acceptanceError) {
    throw new UsageError(`--acceptance criteria must all look like A1: text separated by ';' (${acceptanceError})`);
  }

  const state = await loadState(root);
  const { tasks } = await parseTasks(root);
  const activeForPlan = activeProjectGates(state);
  const planIndex = activeForPlan.indexOf('G3');
  const planGate = planIndex > 0 ? activeForPlan[planIndex - 1] : 'G3';
  if (state.taskBoard === 'gated' && !gateSatisfied(state, planGate)) {
    if (!(force && actor.role === 'human')) {
      throw new RefusedError(
        'TASK_BEFORE_PLAN',
        `this project starts with an empty task board; create tasks after ROADMAP and VERIFICATION, once ${planGate} is approved`,
        { gate: planGate, taskBoard: 'gated' }
      );
    }
  }
  checkBacklogCapacity(tasks, 1, actor, force);
  const milestones = await milestonesFromRoadmap(root);
  const sourceReferenceIds = await sourceReferenceIdsFor(root);
  const taskId = id ? String(id).trim() : nextTaskId(tasks, state.taskIdMode === 'hash' ? 'hash' : 'seq');
  if (!isTaskId(taskId)) throw new UsageError(`task id '${taskId}' does not look like T-001 or T-<8 hex>`);
  if (tasks.some((task) => task.id === taskId)) {
    throw new RefusedError('TASK_ID_DUPLICATE', `task ${taskId} is already on the board`, { task: taskId });
  }

  const domains = parseScope(scope);
  if (domains.length === 0) throw new UsageError('task add needs --scope with at least one relative path');
  for (const domain of domains) {
    if (!isSafeDomain(domain)) {
      throw new UsageError(
        `--scope '${domain}' is unsafe: use a relative path without '..', '*' or an absolute path`
      );
    }
  }
  let dependencies = (Array.isArray(dependsOn) ? dependsOn : [dependsOn])
    .flatMap((value) => String(value ?? '').split(','))
    .map((value) => value.trim())
    .filter(Boolean);
  let resolvedMilestone = milestone ?? milestones[0]?.id ?? null;
  let parent = null;
  let depth = 0;
  let containment = null;
  if (parentId) {
    containment = tasks.find((task) => task.id === parentId);
    if (!containment) {
      throw new RefusedError('TASK_PARENT_UNKNOWN', `parent ${parentId} is not on the board`, { parent: parentId });
    }
    if (['done', 'canceled'].includes(containment.status)) {
      throw new RefusedError('TASK_PARENT_CLOSED', `parent ${parentId} is already ${containment.status}`, {
        parent: parentId,
        status: containment.status
      });
    }
    const held = (await leaseStatus(root)).find((lease) => lease.taskId === parentId);
    if (held) {
      throw new RefusedError('PARENT_LEASE_HELD', `${parentId} holds a lease; release it before spawning a child`, {
        parent: parentId,
        lease: held.id
      });
    }
    for (const domain of domains) {
      if (!containment.scope.some((prefix) => covers(prefix, domain))) {
        throw new RefusedError('TASK_PARENT_SCOPE', `${domain} is outside parent ${parentId}`, {
          parent: parentId,
          domain
        });
      }
    }
    let cursor = containment;
    let chainDepth = 1;
    while (cursor?.parent) {
      chainDepth += 1;
      if (chainDepth > 2) {
        throw new RefusedError('TASK_PARENT_DEPTH', `parent chain for ${parentId} is already 2 deep`, { parent: parentId });
      }
      cursor = tasks.find((task) => task.id === cursor.parent);
    }
    resolvedMilestone = containment.milestone;
  }
  const explicitSource = source && String(source).trim() !== '-' ? normalizeSource(source) : null;
  let effectiveSource = explicitSource ?? containment?.source ?? null;
  if (changeId !== null && changeId !== undefined && String(changeId).trim() !== '') {
    const id = String(changeId).trim();
    if (!/^C-\d+$/.test(id)) throw new UsageError(`--change '${id}' does not look like C-001`);
    await openChange(root, id);
    const parts = String(effectiveSource ?? '').split(',').map((part) => part.trim()).filter(Boolean);
    if (!parts.includes(`CHANGE#${id}`)) parts.push(`CHANGE#${id}`);
    effectiveSource = parts.join(',');
  }

  if (followUpOf) {
    parent = tasks.find((task) => task.id === followUpOf);
    if (!parent) {
      throw new RefusedError('TASK_UNKNOWN', `task ${followUpOf} is not on the board`, { task: followUpOf });
    }
    if (!['in_progress', 'review', 'done'].includes(parent.status)) {
      throw new RefusedError(
        'FOLLOWUP_PARENT_STATE',
        `follow-up parent ${parent.id} is '${parent.status}'; it must be in_progress, review or done`,
        { parent: parent.id, status: parent.status }
      );
    }
    depth = (state.followUps?.[parent.id]?.depth ?? 0) + 1;
    if (depth > 2) {
      throw new RefusedError('FOLLOWUP_DEPTH', `follow-up depth ${depth} exceeds 2`, { parent: parent.id, depth });
    }
    const siblings = Object.values(state.followUps ?? {}).filter((item) => item.parent === parent.id).length;
    if (siblings >= 3) {
      throw new RefusedError('FOLLOWUP_FANOUT', `${parent.id} already spawned ${siblings} follow-ups (max 3)`, {
        parent: parent.id,
        siblings
      });
    }
    resolvedMilestone = parent.milestone;
    dependencies = [...new Set([...dependencies, parent.id])];
    for (const domain of domains) {
      if (!parent.scope.some((prefix) => covers(prefix, domain))) {
        throw new RefusedError(
          'FOLLOWUP_SCOPE',
          `${domain} is not inside the scope of ${parent.id} (${parent.scope.join(', ')})`,
          { parent: parent.id, domain }
        );
      }
    }
  }

  const task = {
    id: taskId,
    milestone: resolvedMilestone,
    title: String(title).trim(),
    role,
    scope: domains,
    dependsOn: [...new Set(dependencies)],
    acceptance: String(acceptance).trim(),
    verification: String(verification).trim(),
    status: 'todo',
    priority: normalizedPriority,
    parent: containment?.id ?? null,
    source: effectiveSource
  };

  validateTaskAddition([...tasks, task], { milestones, ...sourceReferenceIds });

  // G3 tracks board presence. Only an authorized addition to a clean,
  // unsigned G4 graph can be folded into its baseline without reapproval.
  const readyGate = state.gates?.G4;
  const refreshReady = readyGate?.status === 'passed' && readyGate.digest?.files && !readyGate.proof &&
    !isChangeTask(task) && (parent || ['coordinator', 'human'].includes(actor.role)) &&
    (await gateChanges(root, state, ['G4'])).stale.length === 0;
  await appendTaskRows(root, [task]);
  if (parent) {
    state.followUps = state.followUps ?? {};
    state.followUps[task.id] = { parent: parent.id, depth, at: nowIso(), by: actor.raw };
    appendAudit(state, 'task.followUp', actor, { task: task.id, parent: parent.id, depth });
  } else {
    auditTaskAddition(state, actor, task);
  }
  if (refreshReady) {
    readyGate.digest = await gateDigest(root, 'G4');
    appendAudit(state, 'gate.digest.refreshed', actor, {
      gate: 'G4',
      reason: parent ? `follow-up ${task.id}` : `task ${task.id} added within an approved milestone`
    });
  }
  await saveState(root, state);
  return { task, followUpOf: parent?.id ?? null, depth };
}

export async function editTask(root, taskId, { title, acceptance, verification, dependsOn, priority, scope, parent, source, force = false, by } = {}) {
  if (!taskId) throw new UsageError('task edit needs a task id');
  if (!by) throw new UsageError('task edit needs --by <role>:<name>');
  const actor = parseActor(by);
  const { tasks } = await parseTasks(root);
  const task = taskById(tasks, taskId);
  if (!task) throw new RefusedError('TASK_UNKNOWN', `task ${taskId} is not on the task board`, { task: taskId });

  const fields = {};
  for (const [field, value] of Object.entries({ title, acceptance, verification })) {
    if (value === undefined) continue;
    const text = String(value).trim();
    if (text === '') throw new UsageError(`--${field} cannot be empty`);
    if (/[|\n\r]/.test(text)) throw new UsageError(`--${field} must not contain '|' or a newline`);
    assertMaxLength(text, field, field === 'title' ? 200 : 2000);
    fields[field] = text;
  }
  if (acceptance !== undefined) {
    const acceptanceError = parseAcceptanceCriteria(acceptance).error;
    if (acceptanceError) {
      throw new UsageError(`--acceptance criteria must all look like A1: text separated by ';' (${acceptanceError})`);
    }
  }
  if (scope !== undefined) {
    const domains = parseScope(scope);
    if (domains.length === 0) throw new UsageError('--scope needs at least one relative path');
    for (const domain of domains) {
      if (!isSafeDomain(domain)) {
        throw new UsageError(`--scope '${domain}' is unsafe: use a relative path without '..', '*' or an absolute path`);
      }
    }
    fields.scope = domains.join(', ');
  }
  let parentField;
  let parentSource = null;
  if (parent !== undefined) {
    const raw = String(parent).trim();
    if (!raw || raw === '-') {
      parentField = null;
    } else {
      const candidate = tasks.find((item) => item.id === raw);
      if (!candidate) throw new RefusedError('TASK_PARENT_UNKNOWN', `parent ${raw} is not on the board`, { parent: raw });
      if (candidate.id === taskId) throw new RefusedError('TASK_PARENT_SELF', 'a task cannot be its own parent', { task: taskId });
      if (['done', 'canceled'].includes(candidate.status)) {
        throw new RefusedError('TASK_PARENT_CLOSED', `parent ${raw} is already ${candidate.status}`, { parent: raw });
      }
      const held = (await leaseStatus(root)).find((lease) => lease.taskId === raw);
      if (held) throw new RefusedError('PARENT_LEASE_HELD', `${raw} holds a lease; release it first`, { parent: raw, lease: held.id });
      parentField = raw;
      parentSource = candidate.source ?? null;
    }
    fields.parent = parentField ?? '-';
  }
  let sourceField;
  if (source !== undefined) {
    const raw = String(source).trim();
    sourceField = raw && raw !== '-' ? normalizeSource(raw) : null;
    fields.source = sourceField ?? '-';
  } else if (parent !== undefined && parentField && !task.source && parentSource) {
    sourceField = parentSource;
    fields.source = sourceField;
  }
  if (priority !== undefined) {
    const normalized = String(priority).trim().toLowerCase();
    if (!TASK_PRIORITIES.includes(normalized)) throw new UsageError(`--priority must be one of: ${TASK_PRIORITIES.join(', ')}`);
    fields.priority = normalized;
  }
  let dependencies = null;
  if (dependsOn !== undefined) {
    dependencies = (Array.isArray(dependsOn) ? dependsOn : [dependsOn])
      .flatMap((value) => String(value ?? '').split(','))
      .map((value) => value.trim())
      // `--depends-on -` clears the list, as `-` means "none" on the board.
      .filter((value) => Boolean(value) && value !== '-');
    fields.dependsOn = dependencies.length > 0 ? dependencies.join(', ') : '-';
  }
  if (Object.keys(fields).length === 0) throw new UsageError('task edit needs at least one field');

  const updated = {
    ...task,
    ...(fields.scope ? { scope: parseScope(fields.scope) } : {}),
    ...(parent !== undefined ? { parent: parentField } : {}),
    ...(sourceField !== undefined ? { source: sourceField } : {}),
    ...(fields.title ? { title: fields.title } : {}),
    ...(fields.acceptance ? { acceptance: fields.acceptance } : {}),
    ...(fields.verification ? { verification: fields.verification } : {}),
    ...(fields.priority ? { priority: fields.priority } : {}),
    ...(dependencies ? { dependsOn: dependencies } : {})
  };
  const milestones = await milestonesFromRoadmap(root);
  const sourceReferenceIds = await sourceReferenceIdsFor(root);
  const before = validateTasks(tasks, { milestones, ...sourceReferenceIds }).filter((check) => check.severity === 'fail');
  const after = validateTasks(tasks.map((item) => (item.id === taskId ? updated : item)), { milestones, ...sourceReferenceIds }).filter(
    (check) => check.severity === 'fail'
  );
  const signature = (check) =>
    `${check.code}|${(check.details?.tasks ?? []).join(',')}|${(check.details?.domains ?? []).join(',')}`;
  const known = new Set(before.map(signature));
  const introduced = after.filter((check) => !known.has(signature(check)));

  // A pre-existing violation must not make the only repair command unusable.
  // Clearing dependencies and narrowing the scope are always allowed, and any
  // other edit is allowed as long as it introduces no new blocking check.
  const narrowed =
    scope !== undefined &&
    parseScope(scope).every((domain) => task.scope.some((old) => covers(old, domain)));
  const clearedDependencies = dependencies !== null && dependencies.length === 0;
  if (introduced.length > 0 && !narrowed && !clearedDependencies) {
    throw new RefusedError('TASK_INVALID', introduced.map((check) => check.message).join('; '), {
      checks: introduced,
      preExisting: before.length
    });
  }

  const state = await loadState(root);
  await updateTaskFields(root, taskId, fields, { force });
  appendAudit(state, 'task.edited', actor, { task: taskId, fields: Object.keys(fields) });
  await saveState(root, state);
  return { task: updated, changed: Object.keys(fields) };
}

export async function taskShow(root, taskId, { context = false } = {}) {
  if (!taskId) throw new UsageError('task show needs a task id');
  const state = await loadState(root);
  const { tasks } = await parseTasks(root);
  const task = taskById(tasks, taskId);
  if (!task) throw new RefusedError('TASK_UNKNOWN', `task ${taskId} is not on the task board`, { task: taskId });

  const parent = task.parent ? tasks.find((item) => item.id === task.parent) ?? null : null;
  const children = tasks.filter((item) => item.parent === task.id);
  const summary = (item) => ({
    id: item.id,
    title: item.title,
    status: item.status,
    role: item.role,
    acceptance: item.acceptance,
    scope: item.scope
  });
  const criteriaParsed = parseAcceptanceCriteria(task.acceptance);
  let acceptanceCriteria = null;
  if (criteriaParsed.explicit) {
    acceptanceCriteria = acceptanceCoverage(task.acceptance, await listEvidence(root, taskId));
  }
  const changeRefs = new Set((task.source ?? '').split(',').filter((part) => /^CHANGE#C-\d+$/.test(part)));
  const changes = changeRefs.size ? (await listChanges(root))
    .filter((change) => changeRefs.has(`CHANGE#${change.id}`))
    .map(({ id, title, status }) => ({ id, title, status })) : [];
  const firstChange = changeRefs.values().next().value;
  const sources = sourceMap(tasks);
  const effectiveSource = sources.get(taskId) ?? null;
  const base = {
    task: { ...task, ageDays: ageDays(task) },
    change: changes.find((change) => `CHANGE#${change.id}` === firstChange) ?? null,
    changes,
    acceptanceCriteria,
    records: await listRecords(root, { related: taskId, source: effectiveSource }),
    reports: await taskReportSummary(root, taskId),
    effectiveSource,
    parent: parent ? summary(parent) : null,
    children: children.map(summary),
    openChildren: children.filter((item) => !['done', 'canceled'].includes(item.status)).length
  };
  if (!context) return base;

  const { next, checksResult } = await readNext(root, state, tasks, task.role, { limit: 0, reviewTask: task });
  const brief = await briefFrom(root, state, tasks, checksResult, { role: task.role, next, sources });
  const ownReview = task.status === 'done' && gateActive(state, 'G5') && taskGateSatisfied(state, taskId);
  const gate = ownReview ? {
    id: 'G5', title: GATE_DEFS.G5.title, task: taskId, status: gateStatus(state.taskGates[taskId]),
    approvers: GATE_DEFS.G5.approvers, waiveCommand: null
  } : brief.gate;
  const evidence = await listEvidence(root, taskId);
  const activeEvidence = evidence.filter((item) => !item.retracted);
  const leases = (await leaseStatus(root)).filter((lease) => lease.taskId === taskId);
  const milestone = (await milestonesFromRoadmap(root)).find((item) => item.id === task.milestone) ?? null;
  const sourceRefs = String(effectiveSource ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  const adrIds = sourceRefs
    .filter((reference) => /^ADR#\d{4}$/.test(reference))
    .map((reference) => reference.slice('ADR#'.length));
  const adrFiles = adrIds.length > 0 ? await listAdrFiles(root) : [];
  const adrRead = adrIds.flatMap((id) => {
    const file = adrFiles.find((item) => item.id === id);
    return file ? [`${META_DIR}/docs/adr/${file.name}`] : [];
  });
  const read = [
    ...new Set([
      `${META_DIR}/docs/TASKS.md`,
      `${META_DIR}/PROJECT.md`,
      `${META_DIR}/docs/ROADMAP.md`,
      `${META_DIR}/docs/VERIFICATION.md`,
      `${META_DIR}/docs/ARCHITECTURE.md`,
      ...(String(effectiveSource ?? '').split(',').some((reference) => reference.startsWith('RESEARCH#'))
        ? [`${META_DIR}/docs/RESEARCH.md`]
        : []),
      ...adrRead,
      ...brief.read
    ])
  ];
  return {
    ...base,
    stage: brief.stage,
    gate,
    milestone: milestone ? { id: milestone.id, title: milestone.title } : null,
    read,
    evidence: {
      active: activeEvidence.length,
      failing: activeEvidence.filter((item) => item.verdict === 'fail').map((item) => item.id),
      passing: activeEvidence.filter((item) => item.verdict === 'pass').map((item) => item.id)
    },
    leases: leases.map((lease) => ({ id: lease.id, actor: lease.actor, domains: lease.domains, createdAt: lease.createdAt })),
    claimCommand: ['todo', 'ready'].includes(task.status) ? `trellis task claim ${taskId} --by ${task.role}:<name>` : null
  };
}

export async function cancelTask(root, taskId, { by, reason, cascade = false } = {}) {
  if (!taskId) throw new UsageError('task cancel needs a task id');
  if (!by) throw new UsageError('task cancel needs --by <role>:<name>');
  if (!reason || String(reason).trim() === '') throw new UsageError('task cancel needs --reason "<why>"');
  assertMaxLength(reason, 'reason', 1000);
  const actor = parseActor(by);
  if (!['human', 'coordinator'].includes(actor.role)) {
    throw new RefusedError('TASK_CANCEL_ROLE', `${actor.raw} cannot cancel a task; allowed: human, coordinator`, {
      actor: actor.raw
    });
  }

  const { tasks } = await parseTasks(root);
  const task = taskById(tasks, taskId);
  if (!task) throw new RefusedError('TASK_UNKNOWN', `task ${taskId} is not on the task board`, { task: taskId });
  if (task.status === 'canceled') {
    throw new RefusedError('TASK_CANCEL_STATE', `task ${taskId} is '${task.status}' and cannot be canceled`, {
      task: taskId,
      status: task.status
    });
  }
  const openChildren = tasks.filter(
    (item) => item.parent === taskId && !['done', 'canceled'].includes(item.status)
  );
  if (openChildren.length > 0) {
    if (!cascade) {
      throw new RefusedError('TASK_OPEN_CHILDREN', `task ${taskId} has open child task(s): ${openChildren.map((item) => item.id).join(', ')}`, {
        task: taskId,
        children: openChildren.map((item) => item.id)
      });
    }
    for (const child of openChildren) {
      await cancelTask(root, child.id, { by, reason: `cascade from ${taskId}: ${String(reason).trim()}`, cascade: true });
    }
  }

  const state = await loadState(root);
  await releaseLease(root, taskId, actor.raw);
  await updateTaskStatus(root, taskId, 'canceled');
  state.taskNotes = state.taskNotes ?? {};
  state.taskNotes[taskId] = { note: String(reason).trim(), at: nowIso(), by: actor.raw, state: 'canceled' };
  appendAudit(state, 'task.canceled', actor, { task: taskId, from: task.status, reason: String(reason).trim() });
  await saveState(root, state);
  return { task: { ...task, status: 'canceled' } };
}

export async function recoverTask(root, taskId, { to = 'ready', by, reason }) {
  if (!taskId) throw new UsageError('task recover needs a task id');
  if (!by) throw new UsageError('task recover needs --by <role>:<name>');
  if (!reason || String(reason).trim() === '') throw new UsageError('task recover needs --reason "<why>"');
  assertMaxLength(reason, 'reason', 1000);
  const actor = parseActor(by);
  if (!['human', 'coordinator'].includes(actor.role)) {
    throw new RefusedError('TASK_RECOVER_ROLE', `${actor.raw} cannot recover a task; allowed: human, coordinator`, {
      actor: actor.raw
    });
  }
  if (!['todo', 'ready'].includes(to)) throw new UsageError('--to must be todo or ready');

  const { tasks } = await parseTasks(root);
  const task = taskById(tasks, taskId);
  if (!task) throw new RefusedError('TASK_UNKNOWN', `task ${taskId} is not on the task board`, { task: taskId });
  if (task.status !== 'in_progress') {
    throw new RefusedError('TASK_RECOVER_STATE', `task ${taskId} is '${task.status}', not in_progress`, {
      task: taskId,
      status: task.status
    });
  }
  const held = (await leaseStatus(root)).find((item) => item.taskId === taskId);
  if (held) {
    throw new RefusedError('TASK_RECOVER_LEASE', `task ${taskId} still holds lease ${held.id}; release it first`, {
      task: taskId,
      lease: held.id
    });
  }

  const state = await loadState(root);
  await updateTaskStatus(root, taskId, to);
  appendAudit(state, 'task.recovered', actor, {
    task: taskId,
    from: 'in_progress',
    to,
    reason: String(reason).trim()
  });
  await saveState(root, state);
  return { task: { ...task, status: to } };
}

export async function applyTaskScope(root, taskId, scope, { by, force = false } = {}) {
  if (!taskId) throw new UsageError('applyTaskScope needs a task id');
  if (!by) throw new UsageError('scope apply needs --by <role>:<name>');
  const actor = parseActor(by);
  const next = [...new Set((scope ?? []).map((item) => String(item).trim()).filter(Boolean))];
  if (next.length === 0) throw new UsageError('scope apply needs at least one path');

  const { tasks } = await parseTasks(root);
  const task = taskById(tasks, taskId);
  if (!task) throw new RefusedError('TASK_UNKNOWN', `task ${taskId} is not on the task board`, { task: taskId });
  for (const domain of next) {
    if (!task.scope.some((prefix) => covers(prefix, domain))) {
      throw new RefusedError('SCOPE_APPLY_WIDENS', `${domain} is outside the current scope of ${taskId}; only narrowing is allowed`, {
        task: taskId,
        domain,
        scope: task.scope
      });
    }
  }

  const state = await loadState(root);
  await updateTaskScope(root, taskId, next, { force });
  appendAudit(state, 'task.scope.narrowed', actor, { task: taskId, from: task.scope, to: next });
  await saveState(root, state);
  return { task: { ...task, scope: next } };
}

export async function askTask(root, taskId, { question, by }) {
  if (!taskId) throw new UsageError('task ask needs a task id');
  if (!question || String(question).trim() === '') {
    throw new UsageError('task ask needs --question "<one question>"');
  }
  assertMaxLength(question, 'question', 1000);
  if (!by) throw new UsageError('task ask needs --by <role>:<name>');
  const actor = parseActor(by);
  const { tasks } = await parseTasks(root);
  const task = taskById(tasks, taskId);
  if (!task) throw new RefusedError('TASK_UNKNOWN', `task ${taskId} is not on the task board`, { task: taskId });
  if (!['in_progress', 'done'].includes(task.status)) {
    throw new RefusedError(
      'QUESTION_NOT_ASKABLE',
      `task ${taskId} is '${task.status}'; only an in_progress or done task can ask`,
      { task: taskId, status: task.status }
    );
  }
  const record = await addRecord(root, {
    kind: 'decision',
    text: String(question).trim(),
    fromTask: taskId,
    severity: 'medium',
    by: actor.raw
  });
  const state = await loadState(root);
  appendAudit(state, 'task.question', actor, { task: taskId, record: record.id });
  await saveState(root, state);
  return { question: { ...record, id: record.id, question: record.text }, record, task: { ...task, status: task.status } };
}

export async function answerTask(root, questionId, { decision, by, followUp = null }) {
  if (!questionId) throw new UsageError('task answer needs a record id');
  if (!decision || String(decision).trim() === '') {
    throw new UsageError('task answer needs --decision "<the answer>"');
  }
  if (!by) throw new UsageError('task answer needs --by human:<name>');
  const { resolveRecord } = await import('./records.mjs');
  const record = await resolveRecord(root, questionId, { resolution: decision, by, followUp });
  // The human output prints the task status; it read a field this return did
  // not carry, so the line said 'T-001 is undefined'.
  const { tasks } = await parseTasks(root);
  const task = tasks.find((item) => item.id === record.fromTask);
  return {
    question: { ...record, question: record.text, answer: record.resolution },
    record,
    task: { id: record.fromTask, status: task?.status ?? null }
  };
}

export async function reportTask(root, taskId, {
  state: newStatus,
  note = null,
  reason = null,
  by,
  dryRun = false,
  allowDone = true
} = {}) {
  if (!newStatus) throw new UsageError('task report needs --state <status>');
  if (newStatus === 'done' && !allowDone) {
    throw new UsageError(
      '`task report --state done` was removed; use `trellis task finish <T-NNN> --run "<verification>" --disposition clear --by <role>:<name>`'
    );
  }
  const actor = by ? parseActor(by) : null;
  const state = await loadState(root);
  const { tasks } = await parseTasks(root);
  const task = taskById(tasks, taskId);
  if (!task) throw new RefusedError('TASK_UNKNOWN', `task ${taskId} is not on the task board`, { task: taskId });
  if (task.status === newStatus) {
    // Re-reporting a terminal state must not skip the gate that produced it.
    // A second `--state done` on an already-done row is how a hand-edited board
    // (or a retried command) would otherwise acquire a `done` with no evidence.
    if (newStatus === 'done') {
      const evidence = await requirePassingEvidence(root, taskId);
      if (dryRun) return { task, evidence, idempotent: true, dryRun: true };
      const released = await releaseLease(root, taskId, actor?.raw ?? null);
      if (released) {
        appendAudit(state, 'lease.released', actor, {
          task: taskId, reason: 'task.done', implicit: true, idempotent: true
        });
      }
      appendAudit(state, 'task.done', actor, { task: taskId, note, idempotent: true });
      await saveState(root, state);
      return { task, evidence, idempotent: true };
    }
    return { task, idempotent: true };
  }
  if (LEGACY_TASK_STATUSES.includes(newStatus)) {
    throw new RefusedError(
      'TASK_STATE_LEGACY',
      `'${newStatus}' is legacy; reset the row to todo/ready and use records for gaps/decisions`,
      { task: taskId, status: newStatus }
    );
  }
  if (LEGACY_TASK_STATUSES.includes(task.status)) {
    throw new RefusedError('TASK_STATE_LEGACY', `task ${taskId} uses legacy status '${task.status}'`, { task: taskId });
  }
  const heldLease = (await leaseStatus(root)).find((lease) => lease.taskId === taskId);
  if (heldLease && actor && heldLease.actor !== actor.raw && newStatus === 'blocked') {
    throw new RefusedError('TASK_LEASE_HELD_BY_OTHER', `task ${taskId} is leased by ${heldLease.actor}`, {
      task: taskId,
      lease: heldLease.id,
      actor: heldLease.actor
    });
  }
  const reopening = task.status === 'done' && ['in_progress', 'todo'].includes(newStatus);
  if (reopening) {
    if (!actor || !['human', 'coordinator'].includes(actor.role)) {
      throw new RefusedError('TASK_REOPEN_ROLE', `only a human or coordinator may reopen ${taskId}`, { task: taskId });
    }
    if (!note) throw new UsageError('reopening a task needs --note "<reason>"');
  }
  const allowed = TASK_TRANSITIONS[task.status] ?? [];
  if (!allowed.includes(newStatus)) {
    throw new RefusedError('TASK_TRANSITION', `task ${taskId} cannot go from '${task.status}' to '${newStatus}'`, {
      task: taskId,
      from: task.status,
      to: newStatus,
      allowed
    });
  }

  if (['todo', 'ready'].includes(newStatus)) {
    const held = (await leaseStatus(root)).find((lease) => lease.taskId === taskId);
    if (held) {
      throw new RefusedError('TASK_LEASE_HELD', `task ${taskId} still holds a lease; release it before moving to todo`, {
        task: taskId,
        lease: held.id
      });
    }
  }
  let evidence = null;
  let warnings = [];
  if (newStatus === 'done') {
    const openChildren = tasks.filter(
      (item) => item.parent === taskId && !['done', 'canceled'].includes(item.status)
    );
    if (openChildren.length > 0) {
      throw new RefusedError('TASK_OPEN_CHILDREN', `task ${taskId} has open child task(s): ${openChildren.map((item) => item.id).join(', ')}`, {
        task: taskId,
        children: openChildren.map((item) => item.id)
      });
    }
    const canceledChildren = tasks.filter((item) => item.parent === taskId && item.status === 'canceled');
    if (canceledChildren.length > 0) {
      warnings.push({
        code: 'CHILD_CANCELED',
        message: `${taskId} has canceled child task(s): ${canceledChildren.map((item) => item.id).join(', ')}`,
        children: canceledChildren.map((item) => item.id)
      });
    }
    const done = new Set(tasks.filter((item) => item.status === 'done' && item.id !== taskId).map((item) => item.id));
    const waitingOn = task.dependsOn.filter((dependency) => !done.has(dependency));
    if (waitingOn.length > 0) {
      warnings.push({
        code: 'TASK_DONE_WITH_OPEN_DEPENDENCIES',
        message: `${taskId} is done but still waits on ${waitingOn.join(', ')}`,
        waitingOn
      });
    }
    evidence = await requirePassingEvidence(root, taskId);
    try {
      const worktree = await statIfExists(path.join(root, META_DIR, 'worktrees', taskId));
      if (worktree?.isDirectory()) {
        warnings.push({
          code: 'WORKTREE_REMAINS',
          message: `worktree .trellis/worktrees/${taskId} still exists; remove it after landing`,
          path: `.trellis/worktrees/${taskId}`,
          cleanup: `git worktree remove .trellis/worktrees/${taskId}`
        });
      }
    } catch {
      // no conventional worktree
    }
    if (!dryRun) {
      const released = await releaseLease(root, taskId, actor?.raw ?? null);
      if (released) {
        appendAudit(state, 'lease.released', actor, { task: taskId, reason: 'task.done', implicit: true });
      }
    }
  }
  if (reopening && !dryRun) {
    delete state.taskGates?.[taskId];
    appendAudit(state, 'task.reopened', actor, { task: taskId, from: task.status, note });
  }

  if (dryRun) {
    return { task: { ...task, status: newStatus }, evidence, warnings, dryRun: true };
  }
  await updateTaskStatus(root, taskId, newStatus);
  if (newStatus === 'done' && task.source) {
    for (const part of task.source.split(',')) {
      const match = /^RECORD#(R-\d+)$/.exec(part);
      if (!match) continue;
      const records = await listRecords(root);
      const record = records.find((item) => item.id === match[1]);
      if (!record || record.kind !== 'gap' || record.status !== 'open') continue;
      await resolveRecord(root, match[1], {
        resolution: `resolved by task ${taskId}`,
        by: actor?.raw ?? 'coordinator:system'
      });
      appendAudit(state, 'record.resolved', actor, {
        record: match[1], task: taskId, reason: 'task.done'
      });
    }
  }
  state.taskNotes = state.taskNotes ?? {};
  state.taskNotes[taskId] = { note, at: nowIso(), by: actor?.raw ?? null, state: newStatus };
  if (!reopening) appendAudit(state, `task.${newStatus}`, actor, { task: taskId, note });
  await saveState(root, state);
  return { task: { ...task, status: newStatus }, evidence, warnings };
}

export async function finishTask(root, taskId, { run, by, disposition = null, gap = null, decision = null, report = null, reportFile = null, proves = null, timeoutMs = 30 * 60 * 1000 } = {}) {
  if (!taskId) throw new UsageError('task finish needs a task id');
  if (!run) throw new UsageError('task finish needs --run "<command>"');
  if (!by) throw new UsageError('task finish needs --by <role>:<name>');
  const { tasks } = await parseTasks(root);
  const task = taskById(tasks, taskId);
  if (!task) throw new RefusedError('TASK_UNKNOWN', `task ${taskId} is not on the task board`, { task: taskId });
  if (task.status !== 'in_progress') {
    throw new RefusedError('TASK_FINISH_STATE', `task ${taskId} is '${task.status}'; claim it before finishing`, {
      task: taskId,
      status: task.status
    });
  }
  // Validate the disposition before spawning the verification command. Checking
  // it afterwards ran the whole suite, wrote a log and recorded evidence, then
  // refused — so the agent paid for a test run it had to repeat.
  const declared = disposition === 'clear' || Boolean(gap) || Boolean(decision);
  if (!declared) {
    throw new RefusedError(
      'TASK_DISPOSITION_REQUIRED',
      'declare --disposition clear, or record a --gap / --decision before finishing',
      { task: taskId }
    );
  }

  const logDir = path.join(root, META_DIR, 'logs');
  const logName = `${taskId}-${nowIso().replace(/[:.]/g, '-')}.log`;
  const logFile = path.join(logDir, logName);
  await ensureDir(logDir);

  let output = '';
  let exitCode = 0;
  let batch = null;
  let shell;
  let args;
  if (process.platform === 'win32') {
    // cmd.exe strips quotes around a quoted executable in /c; running a batch
    // file avoids that parsing entirely.
    batch = path.join(logDir, `.finish-${process.pid}-${Date.now()}.cmd`);
    await writeText(batch, `@echo off\r\n${run}\r\n`);
    shell = process.env.ComSpec || 'cmd.exe';
    args = ['/d', '/c', batch];
  } else {
    shell = '/bin/sh';
    args = ['-c', run];
  }
  await new Promise((resolve) => {
    const session = sessionId();
    const env = session ? { ...process.env, TRELLIS_SESSION: session } : process.env;
    const child = spawn(shell, args, { cwd: root, env });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.on('error', (error) => { output += error.message; exitCode = 127; clearTimeout(timer); resolve(); });
    child.on('close', (code) => { clearTimeout(timer); exitCode = code ?? 1; resolve(); });
  });

  if (batch) await removeFile(batch).catch(() => {});
  await writeText(logFile, output);
  const log = path.relative(root, logFile).split(path.sep).join('/');
  const evidence = await addEvidence(root, {
    taskId,
    kind: 'test',
    uri: log,
    verdict: exitCode === 0 ? 'pass' : 'fail',
    by,
    note: `exit ${exitCode}`,
    proves,
    verificationLevel: 'machine',
    command: run,
    exitCode
  });
  if (exitCode !== 0) {
    throw new RefusedError('TASK_FINISH_FAILED', `command exited ${exitCode}; log ${log}`, {
      taskId,
      exitCode,
      log,
      evidence: evidence.id
    });
  }
  const records = [];
  if (gap) {
    records.push(await addRecord(root, {
      kind: 'gap', text: String(gap).trim(), fromTask: taskId, by
    }));
  }
  if (decision) {
    records.push(await addRecord(root, {
      kind: 'decision', text: String(decision).trim(), fromTask: taskId, by
    }));
  }
  const reported = await reportTask(root, taskId, { state: 'done', by });
  let archived = null;
  if (report || reportFile) {
    archived = await saveTaskReport(root, {
      taskId,
      text: report ?? null,
      sourcePath: reportFile ?? null,
      actor: by
    });
  }
  return {
    taskId,
    exitCode,
    log,
    evidence,
    task: reported.task,
    records,
    report: archived,
    warnings: reported.warnings ?? []
  };
}

export async function addTasks(root, items, { by, force = false } = {}) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new UsageError('task add --from needs a non-empty JSON array');
  }
  if (items.length > 200) throw new UsageError('task add --from accepts at most 200 tasks at a time');
  const added = [];
  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new UsageError('every imported task must be an object');
    }
    const result = await addTask(root, { ...item, by: item.by ?? by, force: item.force ?? force });
    added.push(result.task);
  }
  return { tasks: added, count: added.length };
}

export async function addTaskEvidence(root, input) {
  const record = await addEvidence(root, input);
  const state = await loadState(root);
  appendAudit(state, 'evidence.added', input.by ?? null, { task: input.taskId, evidence: record.id });
  await saveState(root, state);
  return record;
}

export async function verifyTask(root, taskId) {
  const checks = await verifyTaskEvidence(root, taskId);
  return { taskId, checks, summary: summarize(checks), exitCode: exitCodeFor(checks) };
}

export async function evidenceFor(root, taskId = null) {
  return listEvidence(root, taskId);
}

export async function reindex(root) {
  let state;
  try {
    state = await loadState(root);
  } catch (error) {
    if (!(error instanceof UnavailableError)) throw error;
    const project = await readArtifact(root, 'PROJECT');
    if (project.missing) {
      throw new UnavailableError('cannot reindex: ${META_DIR}/PROJECT.md is missing and there is no state to recover from', { dir: root });
    }
    state = defaultState({
      name: project.data?.project || path.basename(root),
      profile: project.data?.profile || 'web-app'
    });
  }

  const project = await readArtifact(root, 'PROJECT');
  if (!project.missing) {
    if (project.data?.project) state.project.name = String(project.data.project);
    if (project.data?.profile) state.project.profile = String(project.data.profile);
  }
  const parsed = await parseTasks(root);
  const tasks = parsed.tasks ?? [];
  const stage = computeStage(state, tasks, await staleGates(root, state));
  appendAudit(state, 'project.reindex', null, { tasks: tasks.length, stage });
  await saveState(root, state);
  return {
    project: { name: state.project.name, profile: state.project.profile },
    stage,
    tasks: taskCounts(tasks),
    taskError: parsed.error
  };
}

export { approveGate, waiveGate };
