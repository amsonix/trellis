/**
 * Change-level work: a proposal with its own scope and acceptance, separate
 * from the project's plan gates. Work that keeps arriving after `maintained`
 * used to force G3/G4 re-approval each time a row was added; a change gives
 * that work a small object that can be linked from a task, verified and
 * archived without rewriting the plan.
 */
import path from 'node:path';
import { STATE_DIR } from './constants.mjs';
import { RefusedError, UsageError } from './errors.mjs';
import { appendText, assertMaxLength, ensureDir, exists, isSafeDomain, nowIso, parseActor, parseScope, readText } from './util.mjs';
import { parseTasks } from './tasks.mjs';

const CHANGES_FILE = `${STATE_DIR}/changes.jsonl`;
const CHANGE_STATUSES = ['open', 'archived'];

export function changesPath(root) {
  return path.join(root, CHANGES_FILE);
}

function foldChanges(events) {
  const changes = new Map();
  for (const event of events) {
    if (event.type === 'add') {
      const { type, ...record } = event;
      changes.set(record.id, { ...record, status: 'open', archivedAt: null, archivedBy: null, archiveNote: null });
    } else if (event.type === 'archive') {
      const record = changes.get(event.id);
      if (record) {
        record.status = 'archived';
        record.archivedAt = event.at;
        record.archivedBy = event.by;
        record.archiveNote = event.note ?? null;
      }
    }
  }
  return [...changes.values()].sort((a, b) => numericId(a.id) - numericId(b.id));
}

function numericId(id) {
  const match = /^C-(\d+)$/.exec(String(id ?? ''));
  return match ? Number(match[1]) : 0;
}

async function readChangeEvents(root) {
  const file = changesPath(root);
  if (!(await exists(file))) return [];
  const text = await readText(file);
  const events = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      throw new RefusedError('CHANGES_CORRUPT', `changes log is corrupt at ${file}; inspect or restore it before continuing`, { file });
    }
  }
  return events;
}

export async function listChanges(root, { status = null } = {}) {
  const changes = foldChanges(await readChangeEvents(root));
  if (status) return changes.filter((change) => change.status === status);
  return changes;
}

export async function getChange(root, changeId) {
  if (!/^C-\d+$/.test(changeId)) throw new UsageError(`change id '${changeId}' does not look like C-001`);
  return (await listChanges(root)).find((change) => change.id === changeId) ?? null;
}

function nextChangeId(changes) {
  const max = changes.reduce((highest, change) => Math.max(highest, numericId(change.id)), 0);
  return `C-${String(max + 1).padStart(3, '0')}`;
}

async function appendChangeEvent(root, event) {
  await ensureDir(path.dirname(changesPath(root)));
  await appendText(changesPath(root), `${JSON.stringify(event)}\n`);
}

export async function prepareChange(root, { title, scope, acceptance, spec = null, by } = {}) {
  if (!by) throw new UsageError('change add needs --by <role>:<name>');
  const actor = parseActor(by);
  const cleanTitle = String(title ?? '').trim();
  if (!cleanTitle) throw new UsageError('change add needs --title');
  if (/[|\n\r]/.test(cleanTitle)) throw new UsageError('--title must not contain "|" or a newline');
  assertMaxLength(cleanTitle, 'title', 200);
  const cleanAcceptance = String(acceptance ?? '').trim();
  if (!cleanAcceptance) throw new UsageError('change add needs --acceptance');
  if (/[|\n\r]/.test(cleanAcceptance)) throw new UsageError('--acceptance must not contain "|" or a newline');
  assertMaxLength(cleanAcceptance, 'acceptance', 2000);
  const domains = parseScope(scope);
  if (domains.length === 0) throw new UsageError('change add needs --scope with at least one relative path');
  for (const domain of domains) {
    if (!isSafeDomain(domain)) {
      throw new UsageError(`--scope '${domain}' is unsafe: use a relative path without '..', '*', an absolute path or a backslash`);
    }
  }
  if (spec !== null) {
    if (/[|\n\r]/.test(spec)) throw new UsageError('--spec must not contain "|" or a newline');
    assertMaxLength(spec, 'spec', 2000);
  }
  const changes = await listChanges(root);
  const id = nextChangeId(changes);
  return {
    id,
    title: cleanTitle,
    scope: domains.join(', '),
    acceptance: cleanAcceptance,
    spec: spec === null ? null : String(spec).trim(),
    createdAt: nowIso(),
    createdBy: actor.raw
  };
}

export async function commitChange(root, record, note = null) {
  await appendChangeEvent(root, { type: 'add', ...record, note });
  return { ...record, status: 'open', archivedAt: null, archivedBy: null, archiveNote: null };
}

export async function addChange(root, options = {}) {
  const record = await prepareChange(root, options);
  return commitChange(root, record, options.note);
}

export async function archiveChange(root, changeId, { by, note = null } = {}) {
  if (!by) throw new UsageError('change archive needs --by <role>:<name>');
  const actor = parseActor(by);
  const change = await getChange(root, changeId);
  if (!change) throw new RefusedError('CHANGE_UNKNOWN', `change ${changeId} does not exist`, { change: changeId });
  if (change.status === 'archived') {
    throw new RefusedError('CHANGE_ALREADY_ARCHIVED', `change ${changeId} is already archived`, { change: changeId });
  }
  const { tasks } = await parseTasks(root);
  const open = tasks.filter((task) =>
    String(task.source ?? '').split(',').includes(`CHANGE#${changeId}`) &&
    !['done', 'canceled'].includes(task.status)
  );
  if (open.length > 0) {
    throw new RefusedError(
      'CHANGE_OPEN_TASKS',
      `change ${changeId} still has open task(s): ${open.map((task) => task.id).join(', ')}`,
      { change: changeId, tasks: open.map((task) => task.id) }
    );
  }
  await appendChangeEvent(root, { type: 'archive', id: changeId, at: nowIso(), by: actor.raw, note });
  return {
    ...change,
    status: 'archived',
    archivedAt: nowIso(),
    archivedBy: actor.raw,
    archiveNote: note
  };
}

/** A task belongs to a change when its Source carries CHANGE#C-NNN. */
export function isChangeTask(task) {
  return String(task.source ?? '')
    .split(',')
    .some((part) => /^CHANGE#C-\d+$/.test(part.trim()));
}
