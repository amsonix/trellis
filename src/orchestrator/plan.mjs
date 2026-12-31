import { realpath } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { isTaskId, parseTasks } from '../core/tasks.mjs';
import { isScopeProse, overlaps, sha256 } from '../core/util.mjs';
import { createRunPlan, runPlanDigest } from '../runtime/plan.mjs';
import { projectPlan } from '../runtime/worktrees.mjs';
import { plannerSnapshot } from './snapshot.mjs';

// Operator-selected presets, never planner output or evidence of a served model.
export const executionRoutes = Object.freeze({
  codex: Object.freeze({ host: 'codex', provider: 'MollyCloud', model: 'gpt-6.3-astra', effort: 'high' }),
  dsh: Object.freeze({ host: 'dsh', provider: 'OpenCode Go', model: 'hy4-flash', effort: 'high' })
});

const blocked = reason => Object.freeze({ kind: 'blocked', reason });
const fields = (value, keys) => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

function validProposal(value) {
  if (!fields(value, ['kind', 'reason', 'taskIds', 'snapshotDigest']) || value.kind !== 'plan' ||
      typeof value.snapshotDigest !== 'string' || !/^[a-f0-9]{64}$/.test(value.snapshotDigest) ||
      typeof value.reason !== 'string' || !value.reason.trim() || value.reason.length > 500) return false;
  const ids = value.taskIds;
  return Array.isArray(ids) && ids.length > 0 && ids.length <= 3 && new Set(ids).size === ids.length &&
    ids.every(id => typeof id === 'string' && isTaskId(id));
}

function readSettings(settings) {
  if (!fields(settings, ['limits', 'routes']) || !fields(settings.limits, ['maxConcurrency', 'maxRounds', 'timeoutMs'])) return null;
  const { maxConcurrency, maxRounds, timeoutMs } = settings.limits;
  const routes = settings.routes;
  if (!Array.isArray(routes) || !routes.length || routes.length > 3 ||
      ![maxConcurrency, maxRounds, timeoutMs].every(Number.isSafeInteger)) return null;
  // Normalize key order and detach all mutable inputs before the first await.
  const presets = [];
  for (const route of routes) {
    const preset = Object.values(executionRoutes).find(item => isDeepStrictEqual(item, route));
    if (!preset) return null;
    presets.push(preset);
  }
  return { limits: { maxConcurrency, maxRounds, timeoutMs }, routes: presets };
}

// Reject ambiguous spellings before comparing paths on case-insensitive hosts.
function safeScopes(assignments) {
  const previous = [];
  for (const { writeDomains } of assignments) {
    const current = [];
    for (const name of writeDomains) {
      const domain = name.normalize('NFC').toLowerCase();
      if (isScopeProse(domain) || /[\p{Cf}:]/u.test(domain) ||
          domain.split('/').some(part => !part || part === '.' || part === '..' || part === '.git' || part === '.trellis') ||
          previous.some(other => overlaps(other, domain))) return false;
      current.push(domain);
    }
    previous.push(...current);
  }
  return true;
}

// The center supplies settings separately from planGoal's untrusted suggestion.
// Build a read-only preview. Only the later Worker control may issue a ticket.
export async function previewPlan(directory, proposal, settings) {
  if (!validProposal(proposal)) return blocked('INVALID_PROPOSAL');
  const config = readSettings(settings);
  if (!config) return blocked('INVALID_SETTINGS');
  const { limits, routes } = config;
  const { maxConcurrency, maxRounds, timeoutMs } = limits;
  const { snapshotDigest } = proposal;
  const selected = new Set(proposal.taskIds);
  if (selected.size > maxConcurrency) return blocked('INVALID_LIMITS');
  const sample = { ...limits, expectedDigest: snapshotDigest };
  try {
    const root = await realpath(directory);
    const snapshot = await plannerSnapshot(root, sample);
    if (snapshot.kind !== 'ready') return snapshot;
    const candidates = snapshot.input.candidates.map(c => c.id);
    // Slot assignment follows the full trusted batch, never the order or
    // subset returned by a model. A single preset can serve multiple slots.
    const slots = new Map(candidates.map((id, i) => [id, routes[i % routes.length]]));
    const ids = candidates.filter(id => selected.has(id));
    if (ids.length !== selected.size) return blocked('NOT_A_CANDIDATE');
    const assignments = ids.map(taskId => {
      const { host, model } = slots.get(taskId);
      return { taskId, host, model: host === 'dsh' ? 'configured' : model };
    });
    const { tasks, error } = await parseTasks(root);
    if (error) return blocked('BOARD_UNAVAILABLE');
    const plan = createRunPlan({ candidates, assignments, tasks, maxRounds, timeoutMs, interactive: false, hosts: {} });
    if (!safeScopes(plan.assignments)) return blocked('INVALID_SCOPE');
    const project = await projectPlan(root, maxConcurrency, plan.assignments);
    // Recheck across the separate task and Git reads, including unselected
    // candidates. A snapshot digest is a freshness check, not authorization.
    const current = await plannerSnapshot(root, sample);
    if (current.kind !== 'ready') return current;
    if (!isDeepStrictEqual(config, settings)) return blocked('SETTINGS_CHANGED');
    const preview = {
      kind: 'preview', version: 1, snapshotDigest, settingsDigest: runPlanDigest(config),
      project: Object.freeze({ id: sha256(root), ...project }), candidates: Object.freeze(candidates),
      maxRounds, timeoutMs,
      assignments: Object.freeze(plan.assignments.map(({ taskId, taskHash, writeDomains, requested }) => Object.freeze({
        taskId, taskHash, writeDomains: Object.freeze(writeDomains), ...slots.get(taskId), requested
      })))
    };
    return Object.freeze({ ...preview, previewDigest: runPlanDigest(preview) });
  } catch (error) {
    return blocked(error?.code === 'RUN_PLAN_INVALID' ? 'INVALID_SCOPE' : 'PROJECT_UNAVAILABLE');
  }
}

// Compare against the original preview retained locally by the controller.
// Never use a client-supplied digest alone as proof of operator approval.
export async function revalidatePlan(directory, proposal, settings, reviewed) {
  const current = await previewPlan(directory, proposal, settings);
  if (current.kind !== 'preview') return current;
  return isDeepStrictEqual(reviewed, current) ? current : blocked('PREVIEW_CHANGED');
}
