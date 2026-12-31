import { lstat, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { headCommit } from '../core/git.mjs';
import { leaseConflicts } from '../core/lease.mjs';
import { consoleInputs } from '../core/project.mjs';
import { fileSha256, listDirStrict, sha256, statIfExists } from '../core/util.mjs';
import { runCommand } from '../runtime/run.mjs';

const blocked = reason => Object.freeze({ kind: 'blocked', reason });

// Only a plain, short label may cross the planner boundary. Discard the whole
// label on a suspicious match rather than trying to reconstruct a safe suffix.
function label(title) {
  if (!title || title.length > 160 || !/^[\p{L}\p{M}\p{N} .,_()，。、“”（）-]+$/u.test(title)) return null;
  if (/bearer|api[ _-]?key|password|secret|token|sk-|gh[pousr]_|github_pat_|AKIA|密钥|口令|密码|令牌/i.test(title) ||
      /[A-Za-z0-9_-]{32}/.test(title)) return null;
  return title;
}

// Optimistic read across the Runtime and Core projections. Include membership
// as well as content. Never take a write lock or retry a changed proposal.
async function revision(root) {
  const dir = join(root, '.trellis');
  const locked = () => statIfExists(join(dir, '.lock'));
  if (await locked()) return null;
  const names = ['state.json', 'leases.json', 'records.jsonl', 'changes.jsonl',
    'PROJECT.md', 'trust.json', 'remote/scheduler.json', 'evidence.json', 'evidence.jsonl'];
  for (const sub of ['docs', 'docs/adr', 'evidence']) {
    for (const name of await listDirStrict(join(dir, sub))) {
      if (name.endsWith(sub === 'evidence' ? '.jsonl' : '.md')) names.push(join(sub, name));
    }
  }
  const head = await headCommit(root);
  const entries = [];
  names.sort();
  for (let i = 0; i < names.length; i += 32) {
    entries.push(...await Promise.all(names.slice(i, i + 32).map(async name => {
      const file = join(dir, name);
      return [name, await statIfExists(file) ? await fileSha256(file) : null];
    })));
  }
  return await locked() ? null : { head, digest: sha256(JSON.stringify([root, head, entries])) };
}

// The trusted center retains the digest. Only input is for the tool-free
// planner, and a ready result never authorizes a provider call or a run.
export async function plannerSnapshot(directory, {
  maxConcurrency = 3, maxRounds = 4, timeoutMs = 120000, expectedDigest
} = {}) {
  if (![1, 2, 3].includes(maxConcurrency) || !Number.isSafeInteger(maxRounds) ||
      maxRounds < 1 || maxRounds > 100 || !Number.isSafeInteger(timeoutMs) ||
      timeoutMs < 1 || timeoutMs > 2147483647) return blocked('INVALID_LIMITS');
  try {
    const root = await realpath(directory);
    if (!(await lstat(join(root, '.trellis'))).isDirectory()) return blocked('BOARD_UNAVAILABLE');
    const before = await revision(root);
    if (!before) return blocked('SNAPSHOT_CHANGED');
    // Empty assignments use the project's exact executor batch and legacy
    // ledger preflight. No host lookup, authorization ticket or project write.
    const preview = await runCommand(root, { __proto__: null, 'max-rounds': maxRounds, 'timeout-ms': timeoutMs },
      { project: { maxConcurrency } });
    if (preview.needsUser) return blocked('NEEDS_USER');
    if (!preview.candidates.length) return blocked('NO_CANDIDATES');
    const { brief, tasks, leases } = await consoleInputs(root, before.head);
    if (brief.stage !== 'executing') return blocked('NEEDS_USER');
    const digest = sha256(JSON.stringify([before.digest, preview.planDigest]));
    if (expectedDigest !== undefined && expectedDigest !== digest) return blocked('SNAPSHOT_CHANGED');
    const candidates = [];
    for (const id of preview.candidates) {
      const matches = tasks.filter(task => task.id === id);
      const task = matches[0];
      if (matches.length !== 1 || task.role !== 'executor' || !['todo', 'ready'].includes(task.status) ||
          leases.some(lease => lease.taskId === id) ||
          (await leaseConflicts(root, { taskId: id, domains: task.scope })).length) {
        return blocked('CANDIDATE_UNAVAILABLE');
      }
      candidates.push(Object.freeze({ id, title: label(task.title), priority: task.priority }));
    }
    const after = await revision(root);
    if (after?.digest !== before.digest || preview.project.baseRef !== before.head) {
      return blocked('SNAPSHOT_CHANGED');
    }
    const limits = Object.freeze({ maxConcurrency, maxRounds, timeoutMs });
    const input = Object.freeze({ version: 1, limits, candidates: Object.freeze(candidates) });
    return Object.freeze({ kind: 'ready', digest, input });
  } catch {
    // Protocol and filesystem errors may contain private paths and task prose.
    return blocked('BOARD_UNAVAILABLE');
  }
}
