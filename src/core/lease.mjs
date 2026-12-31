import path from 'node:path';
import { RefusedError, UsageError } from './errors.mjs';
import { appendDurable, covers, exists, nowIso, overlaps, parseActor, readJson, writeJson } from './util.mjs';
import { STATE_DIR } from './constants.mjs';
import { currentAgent } from './identity.mjs';
import { parseTasks, taskById } from './tasks.mjs';
import { withLock } from './lock.mjs';

const LEASES_FILE = `${STATE_DIR}/leases.json`;
const LEASE_ARCHIVE = `${STATE_DIR}/leases.archive.jsonl`;

function leasesPath(root) {
  return path.join(root, LEASES_FILE);
}

async function appendArchive(root, leases) {
  if (leases.length === 0) return;
  const file = path.join(root, LEASE_ARCHIVE);
  await appendDurable(file, `${leases.map((lease) => JSON.stringify(lease)).join('\n')}\n`);
}

async function loadLeases(root, { migrate = true } = {}) {
  const file = leasesPath(root);
  let data;
  try {
    data = await readJson(file);
  } catch (error) {
    if (error.code === 'ENOENT') return { schemaVersion: 2, items: [] };
    throw error;
  }
  const items = Array.isArray(data.items) ? data.items : [];
  const released = items.filter((lease) => lease.state !== 'held');
  const held = items.filter((lease) => lease.state === 'held');
  // Older ledgers kept released leases forever; move them to the archive once.
  if (migrate && released.length > 0) {
    await appendArchive(root, released);
    await writeJson(file, { schemaVersion: 2, items: held });
  }
  return { schemaVersion: 2, items: held };
}

async function saveLeases(root, ledger) {
  await writeJson(leasesPath(root), {
    schemaVersion: 2,
    items: ledger.items.filter((lease) => lease.state === 'held')
  });
}

export async function leaseStatus(root, options) {
  const ledger = await loadLeases(root, options);
  return ledger.items.filter((lease) => lease.state === 'held');
}

export async function leaseConflicts(root, { taskId, domains, now = null, includeRemote = true }) {
  const ledger = await loadLeases(root);
  const wanted = (domains ?? []).map((domain) => String(domain).trim()).filter(Boolean);
  const conflicts = [];
  for (const lease of ledger.items.filter((item) => item.state === 'held')) {
    if (lease.taskId === taskId) continue;
    for (const a of wanted) {
      for (const b of lease.domains) {
        if (overlaps(a, b)) conflicts.push({ domain: a, taskId: lease.taskId, actor: lease.actor, other: b });
      }
    }
  }
  if (!includeRemote) return conflicts;
  let remote;
  try { remote = await readJson(path.join(root, STATE_DIR, 'remote', 'scheduler.json')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  for (const lease of Object.values(remote?.leases ?? {})) {
    // Expiry fences writes but cannot prove that an attempt has exited.
    const live = lease?.state === 'active' || lease?.state === 'frozen' || (lease?.state === 'submitted' && !lease.board);
    if (!live || (lease.taskId !== taskId && !wanted.some((a) => (lease.domains ?? []).some((b) => overlaps(a, b))))) continue;
    conflicts.push({ domain: wanted.find((a) => (lease.domains ?? []).some((b) => overlaps(a, b))) ?? null, taskId: lease.taskId, actor: `remote:${lease.workerId}`, other: lease.leaseId });
  }
  return conflicts;
}

export async function acquireLease(root, { taskId, actor, domains, now = null }) {
  if (!taskId) throw new UsageError('a task id is required to acquire a lease');
  const parsedActor = parseActor(actor);
  const wanted = [...new Set((domains ?? []).map((domain) => String(domain).trim()).filter(Boolean))];
  if (wanted.length === 0) throw new UsageError('a lease needs at least one domain');

  return withLock(root, async () => {
  const ledger = await loadLeases(root);
  const held = ledger.items.filter((lease) => lease.state === 'held');
  const existing = held.find((lease) => lease.taskId === taskId);
  if (existing) return existing;

  const maxLeases = Number.parseInt(process.env.TRELLIS_MAX_LEASES ?? '0', 10);
  if (Number.isInteger(maxLeases) && maxLeases > 0) {
    const mine = held.filter((lease) => lease.actor === parsedActor.raw).length;
    if (mine >= maxLeases) {
      throw new RefusedError(
        'LEASE_LIMIT',
        `${parsedActor.raw} already holds ${mine} lease(s); TRELLIS_MAX_LEASES=${maxLeases}`,
        { actor: parsedActor.raw, held: mine, limit: maxLeases }
      );
    }
  }

  const conflicts = await leaseConflicts(root, { taskId, domains: wanted, now });
  if (conflicts.length > 0) {
    throw new RefusedError(
      'LEASE_CONFLICT',
      `cannot lease ${wanted.join(', ')} for ${taskId}: ${conflicts
        .map((conflict) => `${conflict.domain} is held by ${conflict.taskId} (${conflict.actor})`)
        .join('; ')}`,
      { conflicts }
    );
  }

  const at = nowIso();
  const lease = {
    id: `L-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    taskId,
    actor: parsedActor.raw,
    agent: currentAgent(),
    domains: wanted,
    state: 'held',
    createdAt: at,
    heartbeatAt: at,
    releasedAt: null
  };
  ledger.items.push(lease);
  await saveLeases(root, ledger);
  return lease;
  });
}

/** The last time the holder showed life; older leases fall back to createdAt. */
export function leaseLastSeen(lease) {
  return lease?.heartbeatAt ?? lease?.createdAt ?? null;
}

export async function heartbeatLease(root, taskId, { by } = {}) {
  if (!taskId) throw new UsageError('lease heartbeat needs a task id');
  if (!by) throw new UsageError('lease heartbeat needs --by <role>:<name>');
  const parsed = parseActor(by);
  const ledger = await loadLeases(root);
  const lease = ledger.items.find((item) => item.taskId === taskId && item.state === 'held');
  if (!lease) {
    throw new RefusedError('LEASE_NOT_HELD', `task ${taskId} holds no lease`, { task: taskId });
  }
  if (lease.actor !== parsed.raw) {
    throw new RefusedError('LEASE_NOT_HOLDER', `lease ${lease.id} for ${taskId} is held by ${lease.actor}, not ${parsed.raw}`, {
      task: taskId,
      holder: lease.actor,
      actor: parsed.raw
    });
  }
  lease.heartbeatAt = nowIso();
  lease.heartbeatCount = (lease.heartbeatCount ?? 0) + 1;
  await saveLeases(root, ledger);
  return lease;
}

export async function releaseLease(root, taskId, actor = null) {
  if (!taskId) throw new UsageError('releaseLease needs a task id');
  const parsedActor = actor ? parseActor(actor) : null;
  const ledger = await loadLeases(root);
  const released = [];
  for (const lease of ledger.items) {
    if (lease.taskId === taskId && lease.state === 'held') {
      lease.state = 'released';
      lease.releasedAt = nowIso();
      lease.releasedBy = parsedActor?.raw ?? null;
      released.push(lease);
    }
  }
  if (released.length === 0) return false;
  await appendArchive(root, released);
  await saveLeases(root, ledger);
  return true;
}

export async function guardCommit(root, { taskId, stagedPaths, observe = false }) {
  if (!taskId) throw new UsageError('guard commit needs --task <T-NNN>');
  if (!Array.isArray(stagedPaths) || stagedPaths.length === 0) {
    throw new UsageError('guard commit needs a non-empty list of staged paths');
  }

  const { tasks } = await parseTasks(root);
  const task = taskById(tasks, taskId);
  const violations = [];
  if (!task) {
    violations.push({ code: 'TASK_UNKNOWN', message: `task ${taskId} is not on the task board`, path: null });
  }

  const held = (await loadLeases(root)).items.filter((lease) => lease.state === 'held');
  for (const file of stagedPaths) {
    const relative = file.replace(/^\.\//, '');
    if (task) {
      const inScope = task.scope.some((domain) => covers(domain, relative));
      if (!inScope) {
        violations.push({
          code: 'OUT_OF_SCOPE',
          message: `${relative} is outside the write scope of ${taskId} (${task.scope.join(', ')})`,
          path: relative
        });
      }
    }
    for (const lease of held) {
      if (lease.taskId === taskId) continue;
      if (lease.domains.some((domain) => covers(domain, relative))) {
        violations.push({
          code: 'FOREIGN_LEASE',
          message: `${relative} is leased by ${lease.taskId} (${lease.actor})`,
          path: relative,
          holder: lease.taskId,
          actor: lease.actor
        });
      }
    }
  }

  return {
    ok: observe ? true : violations.length === 0,
    observed: observe,
    taskId,
    stagedPaths,
    violations
  };
}
