import path from 'node:path';
import { META_DIR } from './constants.mjs';
import { RefusedError, UsageError, ProtocolError } from './errors.mjs';
import { exists, nowIso, parseActor, syncFile, syncDirectory, appendDurable, readText } from './util.mjs';
import { sourceMap } from './coverage.mjs';
import { parseTasks, isTaskId } from './tasks.mjs';
import { proposalSnapshot } from './proposal.mjs';
import { compareProposals, proposalHistory } from './revision.mjs';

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

async function loadRecords(root, onSnapshot) {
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
      if (event.proposal) onSnapshot?.(event.id, event.proposal);
      map.set(event.id, {
        id: event.id,
        kind: event.kind,
        text: event.text,
        ...(event.proposal ? { hasProposal: true } : {}),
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

// A global decision can predate the task. Its Source link is as important
// as the originating task or an explicit mention in the record text.
export function recordsForTask(records, taskId, source) {
  const refs = new Set(String(source ?? '').split(',').map((part) => part.trim()));
  const escaped = String(taskId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const mention = new RegExp(`(^|[^A-Za-z0-9-])${escaped}(?![A-Za-z0-9-])`);
  return records.filter((record) =>
    refs.has(`RECORD#${record.id}`) || record.fromTask === taskId || mention.test(record.text ?? '')
  );
}

export async function listRecords(root, { openOnly = false, kind = null, fromTask = null, status = null, severity = null, related = null, source } = {}) {
  const records = [...(await loadRecords(root)).values()];
  if (related && source === undefined) source = sourceMap((await parseTasks(root)).tasks ?? []).get(related);
  const selected = related ? recordsForTask(records, related, source) : records;
  return selected
    .filter((record) => (openOnly ? record.status === 'open' : true))
    .filter((record) => (kind ? record.kind === kind : true))
    .filter((record) => (fromTask ? record.fromTask === fromTask : true))
    .filter((record) => (status ? record.status === status : true))
    .filter((record) => (severity ? record.severity === severity : true))
    .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
}

function nextId(records) {
  const used = new Set(records.keys());
  let n = 1;
  while (used.has(`R-${String(n).padStart(3, '0')}`)) n += 1;
  return `R-${String(n).padStart(3, '0')}`;
}

export async function addRecord(root, { kind, text, fromTask = null, severity = 'medium', owner = null, by, global = false, proposal }) {
  let snapshot;
  if (proposal !== undefined) {
    if (kind !== undefined || text !== undefined || fromTask || global) {
      throw new UsageError('Supply proposal separately from kind, text, from and global');
    }
    ({ text, snapshot } = proposalSnapshot(proposal));
    kind = 'decision';
    global = true;
  }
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
  await appendEvent(recordsPath(root), snapshot ? { ...record, proposal: snapshot } : record);
  if (snapshot) record.hasProposal = true;
  return { ...record, status: 'open', resolution: null, resolvedAt: null, resolvedBy: null };
}

function restoreProposal(record, stored) {
  if (record.kind !== 'decision' || record.fromTask || !stored) {
    throw new RefusedError('PROPOSAL_NOT_STORED', `${record.id} has no saved global proposal`, { decision: record.id });
  }
  try {
    const { text, snapshot } = proposalSnapshot(stored, record.text);
    return { ...snapshot, text };
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    throw new RefusedError('PROPOSAL_STALE', `${record.id} saved fields disagree with its review text`, { decision: record.id });
  }
}

export async function proposalLedger(root, ids) {
  const snapshots = new Map();
  const ledger = await loadRecords(root, (key, snapshot) => {
    if (!ids || ids.includes(key)) snapshots.set(key, snapshot);
  });
  return {
    records: [...ledger.values()],
    milestoneFor: (id) => snapshots.get(id)?.milestone?.id,
    restore: (record) => restoreProposal(record, snapshots.get(record.id))
  };
}

export async function proposalRecords(root, id, compareTo) {
  const { records, restore } = await proposalLedger(root, [id, compareTo]);
  const record = await getRecord(root, id, records);
  const proposal = restore(record);
  if (compareTo !== undefined) {
    const other = await getRecord(root, compareTo, records);
    const after = id === compareTo ? proposal : restore(other);
    return { records, record, proposal, other, after };
  }
  return { records, record, proposal };
}

export async function showProposal(root, id, compareTo) {
  const { records, record, proposal, other, after } = await proposalRecords(root, id, compareTo);
  if (other) return compareProposals(record, proposal, other, after);
  const { status, resolution, resolvedBy, followUp } = record;
  return { decision: id, status, resolution, resolvedBy, followUp, proposal, history: proposalHistory(records, id) };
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

export async function recordRefsForTask(root, taskId, { limit = 3, records = null, source } = {}) {
  const matched = records ? recordsForTask(records, taskId, source) : await listRecords(root, { related: taskId, source });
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

export async function getRecord(root, id, records = null) {
  const record = records ? records.find((item) => item.id === id) : (await loadRecords(root)).get(id);
  if (!record) {
    throw new RefusedError(
      'RECORD_UNKNOWN',
      `no record '${id}' in ${recordsPath(root)}; if '${id}' is not a project directory, pass --dir <project>`,
      { record: id, root }
    );
  }
  return record;
}
