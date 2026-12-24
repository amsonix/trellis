import crypto from 'node:crypto';
import path from 'node:path';
import { EVIDENCE_KINDS, EVIDENCE_VERDICTS, EVIDENCE_LEVELS } from './constants.mjs';
import { makeCheck } from './checks.mjs';
import { ProtocolError, RefusedError, UsageError } from './errors.mjs';
import { appendDurable, ensureDir, exists, fileSha256, listDirStrict, nowIso, parseActor, readText, renameWithRetry, assertMaxLength, syncFile, syncDirectory, writeText } from './util.mjs';
import { STATE_DIR } from './constants.mjs';
import { currentAgent, currentSession } from './identity.mjs';
import { gitInfo, headCommit } from './git.mjs';
import { acceptanceCoverage, parseAcceptanceCriteria, parseProvesIds } from './acceptance.mjs';
import { parseTasks, taskById, isTaskId } from './tasks.mjs';
import { loadSigningKey, withProof } from './signing.mjs';

export const EVIDENCE_DIR = `${STATE_DIR}/evidence`;
export const EVIDENCE_ARCHIVE_DIR = `${STATE_DIR}/evidence/archive`;
const EVIDENCE_FILE = `${STATE_DIR}/evidence.jsonl`;
const LEGACY_EVIDENCE_FILE = `${STATE_DIR}/evidence.json`;

export function evidenceDirPath(root) {
  return path.join(root, EVIDENCE_DIR);
}

function shardPath(root, taskId) {
  return path.join(root, EVIDENCE_DIR, `${taskId}.jsonl`);
}

export function evidenceArchivePath(root) {
  return path.join(root, EVIDENCE_ARCHIVE_DIR);
}

function legacyLogPath(root) {
  return path.join(root, EVIDENCE_FILE);
}

function legacyJsonPath(root) {
  return path.join(root, LEGACY_EVIDENCE_FILE);
}

const shardCache = new Map();

async function appendEvent(file, event) {
  await appendDurable(file, `${JSON.stringify(event)}\n`);
}

function parseLines(text, file) {
  const lines = text.split('\n');
  const events = [];
  const tornFinalLine = !text.endsWith('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      if (tornFinalLine && index === lines.length - 1) continue;
      throw new ProtocolError(
        'EVIDENCE_CORRUPT',
        `evidence log is corrupt at line ${index + 1}: ${file}`,
        { file, line: index + 1 },
        4
      );
    }
  }
  return events;
}

async function readFileEvents(file) {
  let text;
  try {
    text = await readText(file);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const digest = crypto.createHash('sha256').update(text).digest('hex');
  const cached = shardCache.get(file);
  if (cached?.digest === digest) return cached.events;
  const events = parseLines(text, file);
  shardCache.set(file, { digest, events });
  return events;
}

export function foldEvidence(events) {
  const records = new Map();
  for (const event of events) {
    if (event.type === 'add') {
      const { type, ...record } = event;
      records.set(record.id, { ...record, retracted: record.retracted ?? null });
    } else if (event.type === 'retract') {
      const record = records.get(event.id);
      if (record) record.retracted = { by: event.by, at: event.at, reason: event.reason };
    }
  }
  return [...records.values()];
}

async function listShardFiles(root) {
  const names = await listDirStrict(evidenceDirPath(root));
  return names
    .filter((name) => name.endsWith('.jsonl'))
    .map((name) => path.join(evidenceDirPath(root), name))
    .sort();
}

async function writeShard(file, records) {
  await ensureDir(path.dirname(file));
  const text = records.length > 0 ? `${records.map((record) => JSON.stringify({ type: 'add', ...record })).join('\n')}\n` : '';
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await writeText(tmp, text);
  await syncFile(tmp);
  await renameWithRetry(tmp, file);
  await syncDirectory(path.dirname(file));
}

async function collectLegacy(root) {
  const groups = new Map();
  const addRecord = (record) => {
    if (!record?.taskId || !record?.id) return;
    if (!groups.has(record.taskId)) groups.set(record.taskId, new Map());
    groups.get(record.taskId).set(record.id, record);
  };

  if (await exists(legacyJsonPath(root))) {
    const data = JSON.parse(await readText(legacyJsonPath(root)));
    for (const item of Array.isArray(data.items) ? data.items : []) addRecord(item);
  }
  if (await exists(legacyLogPath(root))) {
    for (const record of foldEvidence(parseLines(await readText(legacyLogPath(root)), legacyLogPath(root)))) {
      addRecord(record);
    }
  }
  return groups;
}

async function mergedShard(file, legacy) {
  const items = foldEvidence(await readFileEvents(file));
  if (!legacy) return items;
  const records = new Map(legacy);
  for (const record of items) {
    if (!records.has(record.id)) records.set(record.id, record);
  }
  return [...records.values()];
}

// A read-only request sees the same merged records as migration. Only shards
// actually checked by the gate contribute to the approval summary.
export function evidencePreview(root) {
  let legacy;
  const shards = new Map();
  async function readShard(taskId) {
    if (!shards.has(taskId)) {
      const items = await mergedShard(shardPath(root, taskId), legacy.get(taskId));
      shards.set(taskId, items.filter((item) => item.taskId === taskId));
    }
    return shards.get(taskId);
  }
  async function list(taskId) {
    legacy ??= await collectLegacy(root);
    if (taskId) return readShard(taskId);
    const items = [];
    const remaining = new Set(legacy.keys());
    for (const file of await listShardFiles(root)) {
      const id = path.basename(file, '.jsonl');
      items.push(...await readShard(id));
      remaining.delete(id);
    }
    for (const id of remaining) items.push(...legacy.get(id).values());
    return items;
  }
  return { list, checked: [], head: undefined };
}

export async function migrateLegacyEvidence(root) {
  const hasLegacy = (await exists(legacyJsonPath(root))) || (await exists(legacyLogPath(root)));
  if (!hasLegacy) return false;

  const groups = await collectLegacy(root);
  for (const [taskId, records] of groups) {
    const file = shardPath(root, taskId);
    await writeShard(file, await mergedShard(file, records));
  }

  for (const legacy of [legacyJsonPath(root), legacyLogPath(root)]) {
    if (await exists(legacy)) {
      try {
        await renameWithRetry(legacy, `${legacy}.migrated`);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
  }
  return true;
}

export async function readEvidenceEvents(root, { taskId = null } = {}) {
  await migrateLegacyEvidence(root);
  if (taskId) return readFileEvents(shardPath(root, taskId));
  const events = [];
  for (const file of await listShardFiles(root)) events.push(...(await readFileEvents(file)));
  return events;
}

async function loadEvidence(root, options = {}) {
  await migrateLegacyEvidence(root);
  return { schemaVersion: 3, items: foldEvidence(await readEvidenceEvents(root, options)) };
}

export async function listEvidence(root, taskId = null) {
  const { items } = await loadEvidence(root, taskId ? { taskId } : {});
  return taskId ? items.filter((item) => item.taskId === taskId) : items;
}

export async function addEvidence(root, { taskId, kind, uri, verdict, by, note = null, proves = null, supersedes = null, verificationLevel = 'asserted', command = null, exitCode = null }) {
  if (!taskId) throw new UsageError('evidence add needs --task <T-NNN>');
  if (!isTaskId(taskId)) throw new UsageError(`task id '${taskId}' does not look like T-001 or T-<8 hex>`);
  if (!EVIDENCE_KINDS.includes(kind)) {
    throw new UsageError(`--kind must be one of: ${EVIDENCE_KINDS.join(', ')}`);
  }
  if (!EVIDENCE_VERDICTS.includes(verdict)) {
    throw new UsageError(`--verdict must be one of: ${EVIDENCE_VERDICTS.join(', ')}`);
  }
  if (!uri) throw new UsageError('evidence add needs --uri <file|url|commit>');
  assertMaxLength(uri, 'uri', 500);
  if (note !== null) assertMaxLength(note, 'note', 2000);
  const actor = parseActor(by);
  const level = String(verificationLevel ?? 'asserted').trim().toLowerCase();
  if (!EVIDENCE_LEVELS.includes(level)) {
    throw new UsageError(`--verification-level must be one of: ${EVIDENCE_LEVELS.join(', ')}`);
  }
  if (proves !== null) {
    if (String(proves).trim() === '') throw new UsageError('--proves must name what the evidence proves');
    assertMaxLength(proves, 'proves', 500);
  }
  let cleanCommand = null;
  if (command !== null && command !== undefined && String(command).trim() !== '') {
    cleanCommand = String(command).trim();
    assertMaxLength(cleanCommand, 'command', 1000);
  }
  let cleanExit = null;
  if (exitCode !== null && exitCode !== undefined && String(exitCode).trim() !== '') {
    const parsed = Number(exitCode);
    if (!Number.isInteger(parsed) || parsed < 0) throw new UsageError('--exit-code must be a non-negative integer');
    cleanExit = parsed;
  }
  if ((cleanCommand === null) !== (cleanExit === null)) {
    throw new UsageError('--command and --exit-code must be given together');
  }
  if (level === 'machine' && cleanCommand === null) {
    throw new UsageError('machine evidence needs --command and --exit-code');
  }
  if (level === 'independent' && !['human', 'reviewer', 'verifier'].includes(actor.role)) {
    throw new RefusedError(
      'EVIDENCE_INDEPENDENT_ROLE',
      `${actor.raw} cannot record independent evidence; allowed: human, reviewer, verifier`,
      { actor: actor.raw, allowed: ['human', 'reviewer', 'verifier'] }
    );
  }
  if (cleanExit !== null && ((cleanExit === 0) !== (verdict === 'pass'))) {
    throw new UsageError('machine evidence verdict must match its exit code: 0 is pass, non-zero is fail');
  }
  let provesValue = proves === null ? null : String(proves).trim();
  const { tasks } = await parseTasks(root);
  const task = taskById(tasks, taskId);
  if (task && provesValue !== null) {
    const criteria = parseAcceptanceCriteria(task.acceptance);
    if (criteria.explicit) {
      const ids = parseProvesIds(provesValue);
      const known = new Set(criteria.items.map((item) => item.id));
      const unknown = ids.filter((id) => !known.has(id));
      const parts = provesValue.split(',').map((part) => part.trim()).filter(Boolean);
      if (ids.length === 0 || unknown.length > 0 || ids.length !== parts.length) {
        throw new RefusedError(
          'EVIDENCE_PROVES_UNKNOWN',
          `evidence proves '${provesValue}' must name acceptance criteria of ${taskId}: ${criteria.items.map((item) => item.id).join(', ')}`,
          { task: taskId, proves: provesValue, criteria: criteria.items.map((item) => item.id), unknown }
        );
      }
      provesValue = ids.join(',');
    }
  }

  let digest = null;
  const remote = /^https?:\/\//.test(uri) || /^[0-9a-f]{7,40}$/i.test(uri);
  const local = path.resolve(root, uri);
  if (!remote) {
    const relative = path.relative(root, local);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new UsageError('--uri must stay inside the project; use a URL or a commit for external evidence');
    }
    if (await exists(local)) digest = await fileSha256(local);
  }

  let superseded = [];
  if (supersedes !== null) {
    const ids = (Array.isArray(supersedes) ? supersedes : String(supersedes).split(','))
      .map((value) => String(value).trim())
      .filter(Boolean);
    if (ids.length === 0) throw new UsageError('--supersedes needs at least one evidence id');
    if (!RETRACTOR_ROLES.includes(actor.role)) {
      throw new RefusedError('EVIDENCE_SUPERSEDE_ROLE', `${actor.raw} cannot supersede evidence; allowed: ${RETRACTOR_ROLES.join(', ')}`, {
        actor: actor.raw,
        allowed: RETRACTOR_ROLES
      });
    }
    const active = await listEvidence(root, taskId);
    for (const id of ids) {
      const previous = active.find((item) => item.id === id);
      if (!previous) throw new RefusedError('EVIDENCE_UNKNOWN', `no evidence record '${id}'`, { evidence: id });
      if (previous.taskId !== taskId) {
        throw new RefusedError('EVIDENCE_SUPERSEDE_TASK', `${id} belongs to ${previous.taskId}, not ${taskId}`, {
          evidence: id,
          task: taskId,
          owner: previous.taskId
        });
      }
      if (previous.retracted) {
        throw new RefusedError('EVIDENCE_ALREADY_RETRACTED', `evidence ${id} is already retracted`, { evidence: id });
      }
    }
    superseded = ids;
  }
  const git = await gitInfo(root);
  const record = {
    type: 'add',
    id: `EV-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    taskId,
    kind,
    uri,
    sha256: digest,
    verdict,
    producedBy: actor.raw,
    producedAt: nowIso(),
    agent: currentAgent(),
    session: currentSession(),
    note,
    proves: provesValue,
    verificationLevel: level,
    command: cleanCommand,
    exitCode: cleanExit,
    commit: git.commit,
    dirty: git.dirty,
    worktree: git.worktree
  };
  const signingKey = await loadSigningKey();
  const sealed = withProof(record, signingKey);
  await appendEvent(shardPath(root, taskId), sealed);
  for (const id of superseded) {
    await appendEvent(shardPath(root, taskId), {
      type: 'retract',
      id,
      by: actor.raw,
      at: nowIso(),
      reason: `superseded by ${record.id}`,
      supersedes: record.id
    });
  }
  const { type, ...rest } = sealed;
  return { ...rest, superseded };
}

const RETRACTOR_ROLES = ['human', 'reviewer', 'verifier'];

export async function retractEvidence(root, evidenceId, { by, reason }) {
  if (!evidenceId) throw new UsageError('evidence retract needs an evidence id');
  if (!by) throw new UsageError('evidence retract needs --by <role>:<name>');
  if (!reason || String(reason).trim() === '') {
    throw new UsageError('evidence retract needs --reason "<why>"');
  }
  assertMaxLength(reason, 'reason', 1000);
  const actor = parseActor(by);
  if (!RETRACTOR_ROLES.includes(actor.role)) {
    throw new RefusedError(
      'EVIDENCE_RETRACT_ROLE',
      `${actor.raw} cannot retract evidence; allowed: ${RETRACTOR_ROLES.join(', ')}`,
      { actor: actor.raw, allowed: RETRACTOR_ROLES }
    );
  }

  await migrateLegacyEvidence(root);
  const shards = await listShardFiles(root);
  for (const file of shards) {
    const record = foldEvidence(await readFileEvents(file)).find((item) => item.id === evidenceId);
    if (!record) continue;
    if (record.retracted) {
      throw new RefusedError('EVIDENCE_ALREADY_RETRACTED', `evidence ${evidenceId} is already retracted`, {
        evidence: evidenceId
      });
    }
    const event = { type: 'retract', id: evidenceId, by: actor.raw, at: nowIso(), reason: String(reason).trim() };
    await appendEvent(file, event);
    return { ...record, retracted: { by: event.by, at: event.at, reason: event.reason } };
  }
  throw new RefusedError('EVIDENCE_UNKNOWN', `no evidence record '${evidenceId}'`, {
    evidence: evidenceId,
    root,
    shards: shards.length
  });
}

export async function verifyTaskEvidence(root, taskId, options) {
  return (await inspectTaskEvidence(root, taskId, options)).checks;
}

export async function inspectTaskEvidence(root, taskId, { head: headOverride = null, preview = null, task = null } = {}) {
  // `report` verifies every done task; without an override each one spawned a
  // `git rev-parse` (1,038 calls on a real board, 4.2 s).
  if (preview && preview.head === undefined) preview.head = await headCommit(root);
  const head = preview ? preview.head : headOverride ?? (await headCommit(root));
  const records = preview ? await preview.list(taskId) : await listEvidence(root, taskId);
  const all = records.filter((item) => !item.retracted);
  // Evidence made against another commit describes a tree that no longer
  // exists. It stays in the ledger, but it neither proves nor blocks the
  // current tree.
  const items = all.filter((item) => !item.commit || !head || item.commit === head);
  const stale = all.filter((item) => item.commit && head && item.commit !== head);
  if (preview) preview.checked.push({ items, stale });
  const checks = [];
  const add = (code, severity, message, extra = {}) =>
    checks.push(makeCheck(code, severity, message, { stage: 'executing', task: taskId, ...extra }));

  if (all.length === 0) {
    add('EVIDENCE_MISSING', 'fail', `task ${taskId} has no active evidence`);
    return { checks, items, stale };
  }
  if (items.length === 0) {
    add('EVIDENCE_STALE', 'fail', `task ${taskId} has only evidence from other commits; re-run the check`, {
      evidence: stale.map((item) => item.id),
      head
    });
    return { checks, items, stale };
  }
  if (stale.length > 0) {
    add('EVIDENCE_STALE_TREE', 'warn', `${stale.length} evidence item(s) target another commit and were ignored`, {
      evidence: stale.map((item) => item.id),
      head
    });
  }

  const fails = items.filter((item) => item.verdict === 'fail');
  const passes = items.filter((item) => item.verdict === 'pass');
  const inconclusive = items.filter((item) => item.verdict === 'inconclusive');

  for (const item of fails) {
    add('EVIDENCE_FAIL', 'fail', `task ${taskId} has failing evidence ${item.id} (${item.uri})`, { evidence: item.id });
  }
  if (passes.length === 0) {
    add('EVIDENCE_NO_PASS', 'fail', `task ${taskId} has no passing evidence`);
  }
  // HEAD moves constantly in a shared tree. Only closure-bound states care that
  // the evidence was produced before the current commit.
  if (!task) {
    try {
      const { tasks } = await parseTasks(root);
      task = taskById(tasks, taskId);
    } catch {
      task = null;
    }
  }
  const drifted = ['done', 'review'].includes(task?.status) ? stale : [];
  if (drifted.length > 0) {
    add(
      'EVIDENCE_TREE_DRIFT',
      'warn',
      `task ${taskId} has ${drifted.length} evidence item(s) from another commit; HEAD is ${head.slice(0, 7)}`,
      { evidence: drifted.map((item) => item.id), head }
    );
  }
  if (inconclusive.length > 0) {
    add(
      'EVIDENCE_INCONCLUSIVE',
      passes.length > 0 ? 'warn' : 'fail',
      `task ${taskId} has ${inconclusive.length} inconclusive evidence item(s); inconclusive is not a pass`,
      { evidence: inconclusive.map((item) => item.id) }
    );
  }
  if (task) {
    const criteria = parseAcceptanceCriteria(task.acceptance);
    if (criteria.explicit) {
      const coverage = acceptanceCoverage(task.acceptance, items);
      const missing = coverage.items.filter((item) => !item.covered);
      if (missing.length > 0) {
        add(
          'EVIDENCE_ACCEPTANCE_UNCOVERED',
          'fail',
          `task ${taskId} has no passing evidence for acceptance ${missing.map((item) => item.id).join(', ')}`,
          { task: taskId, criteria: missing.map((item) => item.id) }
        );
      } else {
        add(
          'EVIDENCE_ACCEPTANCE_COVERED',
          'pass',
          `task ${taskId} has passing evidence for all ${coverage.total} acceptance criteria`,
          { task: taskId, criteria: coverage.items.map((item) => item.id) }
        );
      }
    }
  }
  return { checks, items, stale };
}

export async function requirePassingEvidence(root, taskId) {
  const checks = await verifyTaskEvidence(root, taskId);
  const blocking = checks.filter((check) => check.severity === 'fail' || check.severity === 'unavailable');
  if (blocking.length > 0) {
    throw new RefusedError(
      'EVIDENCE_REQUIRED',
      `task ${taskId} cannot be marked done: ${blocking.map((check) => check.message).join('; ')}`,
      { checks }
    );
  }
  return checks;
}
