import path from 'node:path';
import { META_DIR } from './constants.mjs';
import { RefusedError, UsageError, ProtocolError } from './errors.mjs';
import { exists, nowIso, parseActor, syncFile, syncDirectory, appendDurable, readText } from './util.mjs';
import { parseTasks, isTaskId } from './tasks.mjs';

const RECORDS_FILE = `${META_DIR}/records.jsonl`;

const KINDS = ['gap', 'decision'];
const STATUSES = ['open', 'resolved'];
const SEVERITIES = ['high', 'medium', 'low'];

function recordsPath(root) {
  return path.join(root, RECORDS_FILE);
}

async function appendEvent(file, event) {
  await appendDurable(file, `${JSON.stringify(event)}\n`);
}

async function loadRecords(root) {
  const file = recordsPath(root);
  if (!(await exists(file))) return new Map();
  const text = await readText(file);
  const lines = text.split('\n');
  const torn = !text.endsWith('\n');
  const map = new Map();
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      if (torn && i === lines.length - 1) continue;
      throw new ProtocolError('RECORDS_CORRUPT', `records log corrupt at line ${i + 1}`, { file, line: i + 1 }, 4);
    }
    if (event.type === 'add') {
      map.set(event.id, {
        id: event.id,
        kind: event.kind,
        text: event.text,
        fromTask: event.fromTask ?? null,
        severity: event.severity ?? 'medium',
        owner: event.owner ?? null,
        status: 'open',
        createdAt: event.createdAt,
        by: event.by,
        resolution: null,
        resolvedAt: null,
        resolvedBy: null,
        followUp: null
      });
    } else if (event.type === 'resolve') {
      const record = map.get(event.id);
      if (record) {
        record.status = 'resolved';
        record.resolution = event.resolution;
        record.resolvedAt = event.at;
        record.resolvedBy = event.by;
        record.followUp = event.followUp ?? null;
      }
    }
  }
  return map;
}

// A record can name a task in its text without having been filed from it:
// 292 of 309 records in a real board name a T-id, but only 12 carry
// `fromTask`. Both are the same claim, so both count.
function namesTask(record, taskId) {
  if (record.fromTask === taskId) return true;
  const escaped = String(taskId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^A-Za-z0-9-])${escaped}(?![A-Za-z0-9-])`).test(record.text ?? '');
}

export async function listRecords(root, { openOnly = false, kind = null, fromTask = null, status = null, severity = null, related = null } = {}) {
  const records = [...(await loadRecords(root)).values()];
  return records
    .filter((record) => (openOnly ? record.status === 'open' : true))
    .filter((record) => (kind ? record.kind === kind : true))
    .filter((record) => (fromTask ? record.fromTask === fromTask : true))
    .filter((record) => (status ? record.status === status : true))
    .filter((record) => (severity ? record.severity === severity : true))
    .filter((record) => (related ? namesTask(record, related) : true))
    .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
}

function nextId(records) {
  const used = new Set(records.keys());
  let n = 1;
  while (used.has(`R-${String(n).padStart(3, '0')}`)) n += 1;
  return `R-${String(n).padStart(3, '0')}`;
}

export async function addRecord(root, { kind, text, fromTask = null, severity = 'medium', owner = null, by, global = false }) {
  if (!KINDS.includes(kind)) throw new UsageError('--kind must be gap or decision');
  if (!text || String(text).trim() === '') throw new UsageError('record needs --text');
  if (!by) throw new UsageError('record needs --by <role>:<name>');
  if (!SEVERITIES.includes(severity)) throw new UsageError('--severity must be high, medium or low');
  parseActor(by);
  if (owner) parseActor(owner);
  const cleanFrom = fromTask ? String(fromTask).trim() : null;
  if (!cleanFrom && !global) {
    throw new UsageError('record add needs --from <T-NNN> (or --global for a project-level record)');
  }
  if (cleanFrom) {
    if (!isTaskId(cleanFrom)) throw new UsageError(`--from '${cleanFrom}' does not look like T-001 or T-<8 hex>`);
    const { tasks } = await parseTasks(root);
    if (!tasks.some((task) => task.id === cleanFrom)) {
      throw new RefusedError('RECORD_TASK_UNKNOWN', `task ${cleanFrom} is not on the task board`, {
        record: cleanFrom,
        task: cleanFrom
      });
    }
  }
  const records = await loadRecords(root);
  const record = {
    type: 'add',
    id: nextId(records),
    kind,
    text: String(text).trim(),
    fromTask: cleanFrom,
    severity,
    owner: owner ? String(owner).trim() : null,
    createdAt: nowIso(),
    by: String(by).trim()
  };
  await appendEvent(recordsPath(root), record);
  return { ...record, status: 'open', resolution: null, resolvedAt: null, resolvedBy: null };
}

export async function resolveRecord(root, id, { resolution, by, followUp = null }) {
  if (!id) throw new UsageError('record resolve needs an id');
  if (!resolution || String(resolution).trim() === '') throw new UsageError('record resolve needs --resolution');
  if (!by) throw new UsageError('record resolve needs --by <role>:<name>');
  const actor = parseActor(by);
  const records = await loadRecords(root);
  const record = records.get(id);
  if (!record) {
    throw new RefusedError(
      'RECORD_UNKNOWN',
      `no record '${id}' in ${recordsPath(root)}; if '${id}' is not a project directory, pass --dir <project>`,
      { record: id, root, ledger: recordsPath(root) }
    );
  }
  if (record.status === 'resolved') {
    throw new RefusedError('RECORD_RESOLVED', `record ${id} is already resolved`, { record: id });
  }
  if (record.kind === 'decision' && actor.role !== 'human') {
    throw new RefusedError('RECORD_RESOLVE_ROLE', `only a human can resolve decision ${id}`, {
      record: id,
      actor: actor.raw
    });
  }
  if (followUp !== null && !['required', 'none'].includes(followUp)) {
    throw new UsageError('--follow-up must be required or none');
  }
  if (record.kind === 'decision' && followUp === null) {
    throw new UsageError('resolving a decision needs --follow-up required|none');
  }
  const event = {
    type: 'resolve',
    id,
    resolution: String(resolution).trim(),
    at: nowIso(),
    by: actor.raw,
    followUp
  };
  await appendEvent(recordsPath(root), event);
  return { ...record, status: 'resolved', resolution: event.resolution, resolvedAt: event.at, resolvedBy: event.by, followUp };
}

export async function recordSummary(root) {
  const records = await listRecords(root, { openOnly: true });
  return {
    open: records.length,
    gap: records.filter((record) => record.kind === 'gap').length,
    decision: records.filter((record) => record.kind === 'decision').length,
    high: records.filter((record) => record.severity === 'high').length
  };
}

export async function recordRefsForTask(root, taskId, { limit = 3, records = null } = {}) {
  // Callers that need refs for many tasks pass the ledger in once: reading
  // records.jsonl per ready task made `next` O(ready × records).
  const all = records ?? (await listRecords(root));
  const matched = all.filter((record) => namesTask(record, taskId));
  const open = matched
    .filter((record) => record.status === 'open')
    .slice(0, limit)
    .map((record) => ({ id: record.id, kind: record.kind, text: record.text, status: record.status }));
  const conclusions = matched
    .filter((record) => record.status === 'resolved')
    .slice(0, limit)
    .map((record) => ({ id: record.id, text: record.text, resolution: record.resolution }));
  return { open, conclusions, openTotal: matched.filter((record) => record.status === 'open').length };
}

export async function getRecord(root, id) {
  const record = (await loadRecords(root)).get(id);
  if (!record) {
    throw new RefusedError(
      'RECORD_UNKNOWN',
      `no record '${id}' in ${recordsPath(root)}; if '${id}' is not a project directory, pass --dir <project>`,
      { record: id, root }
    );
  }
  return record;
}
