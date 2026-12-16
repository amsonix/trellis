/**
 * Integration intent: a small record that names who is landing on which
 * target, for which task and commit. It does not merge anything; it only makes
 * "somebody is already landing there" visible before two agents fight over the
 * target branch. One open intent per target is allowed.
 */
import path from 'node:path';
import { STATE_DIR } from './constants.mjs';
import { RefusedError, UsageError } from './errors.mjs';
import { appendText, ensureDir, exists, nowIso, parseActor, readText } from './util.mjs';
import { isTaskId } from './tasks.mjs';

const INTEGRATIONS_FILE = `${STATE_DIR}/integrations.jsonl`;
const OUTCOMES = ['merged', 'abandoned'];
const INTEGRATOR_ROLES = ['human', 'coordinator', 'operator', 'verifier'];

function integrationsPath(root) {
  return path.join(root, INTEGRATIONS_FILE);
}

function numericId(id) {
  const match = /^I-(\d+)$/.exec(String(id ?? ''));
  return match ? Number(match[1]) : 0;
}

function foldIntegrations(events) {
  const items = new Map();
  for (const event of events) {
    if (event.type === 'open') {
      const { type, ...record } = event;
      items.set(record.id, { ...record, state: 'open', closedAt: null, closedBy: null, outcome: null });
    } else if (event.type === 'close') {
      const record = items.get(event.id);
      if (record) {
        record.state = 'closed';
        record.closedAt = event.at;
        record.closedBy = event.by;
        record.outcome = event.outcome;
        if (event.commit) record.closeCommit = event.commit;
      }
    }
  }
  return [...items.values()].sort((a, b) => numericId(a.id) - numericId(b.id));
}

async function readEvents(root) {
  const file = integrationsPath(root);
  if (!(await exists(file))) return [];
  const events = [];
  for (const line of (await readText(file)).split('\n')) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line));
    } catch {
      throw new RefusedError('INTEGRATIONS_CORRUPT', `integration log is corrupt at ${file}; inspect or restore it before continuing`, { file });
    }
  }
  return events;
}

export async function listIntegrations(root, { state = null, target = null } = {}) {
  return foldIntegrations(await readEvents(root)).filter((item) =>
    (state ? item.state === state : true) && (target ? item.target === target : true)
  );
}

export async function openIntegration(root, { target, by, taskId = null, commit = null, note = null } = {}) {
  if (!by) throw new UsageError('integration open needs --by <role>:<name>');
  const actor = parseActor(by);
  const cleanTarget = String(target ?? '').trim();
  if (!cleanTarget) throw new UsageError('integration open needs --target <ref>');
  if (/[|\n\r]/.test(cleanTarget)) throw new UsageError('--target must not contain "|" or a newline');
  if (cleanTarget.length > 200) throw new UsageError('--target is too long (max 200)');
  const cleanTask = taskId === null || taskId === undefined || String(taskId).trim() === '' ? null : String(taskId).trim();
  if (cleanTask && !isTaskId(cleanTask)) throw new UsageError(`--task '${cleanTask}' does not look like T-001 or T-<8 hex>`);
  const cleanCommit = commit === null || commit === undefined || String(commit).trim() === '' ? null : String(commit).trim();
  if (cleanCommit && !/^[0-9a-f]{7,40}$/i.test(cleanCommit)) throw new UsageError('--commit must be a commit id (7-40 hex characters)');
  const cleanNote = note === null || note === undefined ? null : String(note);
  if (cleanNote !== null && cleanNote.length > 1000) throw new UsageError('--note is too long (max 1000)');
  const items = await listIntegrations(root, { state: 'open', target: cleanTarget });
  if (items.length > 0) {
    throw new RefusedError(
      'INTEGRATION_CONFLICT',
      `target ${cleanTarget} already has open integration ${items[0].id} by ${items[0].by}`,
      { target: cleanTarget, integration: items[0].id, by: items[0].by }
    );
  }
  const all = foldIntegrations(await readEvents(root));
  const max = all.reduce((highest, item) => Math.max(highest, numericId(item.id)), 0);
  const id = `I-${String(max + 1).padStart(3, '0')}`;
  const record = {
    id,
    target: cleanTarget,
    taskId: cleanTask,
    commit: cleanCommit,
    note: cleanNote,
    by: actor.raw,
    createdAt: nowIso()
  };
  await ensureDir(path.dirname(integrationsPath(root)));
  await appendText(integrationsPath(root), `${JSON.stringify({ type: 'open', ...record })}\n`);
  return { ...record, state: 'open', closedAt: null, closedBy: null, outcome: null };
}

export async function closeIntegration(root, id, { by, outcome = 'merged', commit = null } = {}) {
  if (!by) throw new UsageError('integration close needs --by <role>:<name>');
  if (!id) throw new UsageError('integration close needs an integration id');
  const actor = parseActor(by);
  if (!INTEGRATOR_ROLES.includes(actor.role)) {
    throw new RefusedError(
      'INTEGRATION_ROLE',
      `${actor.raw} cannot close an integration; allowed: ${INTEGRATOR_ROLES.join(', ')}`,
      { actor: actor.raw, allowed: INTEGRATOR_ROLES }
    );
  }
  const cleanOutcome = String(outcome ?? 'merged').trim().toLowerCase();
  if (!OUTCOMES.includes(cleanOutcome)) throw new UsageError(`--outcome must be one of: ${OUTCOMES.join(', ')}`);
  const cleanCommit = commit === null || commit === undefined || String(commit).trim() === '' ? null : String(commit).trim();
  if (cleanCommit && !/^[0-9a-f]{7,40}$/i.test(cleanCommit)) throw new UsageError('--commit must be a commit id (7-40 hex characters)');
  const all = foldIntegrations(await readEvents(root));
  const item = all.find((entry) => entry.id === id);
  if (!item) throw new RefusedError('INTEGRATION_UNKNOWN', `integration ${id} does not exist`, { integration: id });
  if (item.state !== 'open') {
    throw new RefusedError('INTEGRATION_CLOSED', `integration ${id} is already closed`, { integration: id });
  }
  const at = nowIso();
  await appendText(integrationsPath(root), `${JSON.stringify({ type: 'close', id, at, by: actor.raw, outcome: cleanOutcome, commit: cleanCommit })}\n`);
  return {
    ...item,
    state: 'closed',
    closedAt: at,
    closedBy: actor.raw,
    outcome: cleanOutcome,
    ...(cleanCommit ? { closeCommit: cleanCommit } : {})
  };
}
