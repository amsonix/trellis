/**
 * Session pointers: a projection that lets one session omit a repeated task id.
 *
 * A pointer stores the task id, actor, root digest and last update time.
 * Every read re-validates it against the task board and the lease, and an
 * entry that no longer matches is ignored. A corrupt file costs the shortcut,
 * never a command.
 */
import path from 'node:path';
import { META_DIR } from './constants.mjs';
import { exists, nowIso, readText, sha256, writeText } from './util.mjs';

const SESSIONS_FILE = `${META_DIR}/sessions.json`;
const SCHEMA_VERSION = 1;
const DEFAULT_SESSION_TTL_MINUTES = 720;

function sessionsPath(root) {
  return path.join(root, SESSIONS_FILE);
}

function rootDigest(root) {
  return `sha256:${sha256(path.resolve(root))}`;
}

function emptyLedger() {
  return { schemaVersion: SCHEMA_VERSION, sessions: {} };
}

export async function readSessions(root) {
  const file = sessionsPath(root);
  if (!(await exists(file))) return emptyLedger();
  try {
    const parsed = JSON.parse(await readText(file));
    if (!parsed || typeof parsed !== 'object' || !parsed.sessions || typeof parsed.sessions !== 'object') {
      return emptyLedger();
    }
    return { schemaVersion: parsed.schemaVersion ?? SCHEMA_VERSION, sessions: parsed.sessions };
  } catch {
    // A convenience projection must not break `task show` or `task finish`.
    return emptyLedger();
  }
}

function sessionTtlMinutes(env = process.env) {
  const parsed = Number.parseInt(env.TRELLIS_SESSION_TTL_MINUTES ?? '', 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_SESSION_TTL_MINUTES;
}

export function liveSession(ledger, { session, root, now = Date.now(), ttlMinutes = sessionTtlMinutes() } = {}) {
  if (!session) return null;
  const entry = ledger.sessions?.[session];
  if (!entry || !entry.taskId) return null;
  const at = Date.parse(entry.updatedAt ?? '');
  if (!Number.isFinite(at) || now - at > ttlMinutes * 60 * 1000) return null;
  // Older pointers stored an absolute path. Compare it in memory only.
  if (typeof entry.root !== 'string') return null;
  const binding = path.isAbsolute(entry.root) ? rootDigest(entry.root) : entry.root;
  if (binding !== rootDigest(root)) return null;
  return entry;
}

export async function setActiveTask(root, { session, taskId, actor = null }) {
  if (!session) return null;
  const ledger = await readSessions(root);
  const cutoff = Date.now() - sessionTtlMinutes() * 60 * 1000;
  for (const [key, entry] of Object.entries(ledger.sessions)) {
    const at = Date.parse(entry?.updatedAt ?? '');
    if (!Number.isFinite(at) || at < cutoff) delete ledger.sessions[key];
  }
  const entry = { taskId, actor: actor ?? null, root: rootDigest(root), updatedAt: nowIso() };
  ledger.sessions[session] = entry;
  ledger.schemaVersion = SCHEMA_VERSION;
  await writeText(sessionsPath(root), `${JSON.stringify(ledger, null, 2)}\n`);
  return entry;
}

export async function clearActiveTask(root, { session = null } = {}) {
  if (!session) return false;
  const ledger = await readSessions(root);
  if (!ledger.sessions[session]) return false;
  delete ledger.sessions[session];
  await writeText(sessionsPath(root), `${JSON.stringify(ledger, null, 2)}\n`);
  return true;
}
