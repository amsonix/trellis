import { parseScope } from './util.mjs';
import { UsageError } from './errors.mjs';

// Pagination and card shapes were written three times (task list CLI, task list
// MCP, record list CLI/MCP), and they drifted: the CLI card carried `source`
// and `effectiveSource`, the MCP card did not, and `total` meant "after
// filtering" in one place and "all tasks" in another. One definition here.

export const PAGE_LIMIT = 200;
export const SUMMARY_CHARS = 160;

export function clampText(value, max = SUMMARY_CHARS) {
  if (typeof value !== 'string') return value;
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

export function paginate(items, { limit = PAGE_LIMIT } = {}) {
  const total = items.length;
  const page = limit > 0 ? items.slice(0, limit) : items;
  return { items: page, total, truncated: page.length < total };
}

/**
 * A task card is what a list needs: identity, state, and the links that make
 * the next call possible. Prose (acceptance, verification) stays behind
 * `task show` and `--full`.
 */
export function taskCard(task, { effectiveSource = null, children = [] } = {}) {
  return {
    id: task.id,
    milestone: task.milestone,
    title: task.title,
    role: task.role,
    status: task.status,
    priority: task.priority,
    parent: task.parent ?? null,
    source: task.source ?? null,
    effectiveSource,
    children: children.map((child) => child.id),
    openChildren: children.filter((child) => !['done', 'canceled'].includes(child.status)).length
  };
}

export function fullTask(task, options = {}) {
  return { ...task, ...taskCard(task, options) };
}

/** A record card keeps the claim, not the argument: full text is `record show`. */
export function recordCard(record) {
  const text = clampText(record.text);
  const resolution = clampText(record.resolution);
  return {
    id: record.id,
    kind: record.kind,
    status: record.status,
    severity: record.severity,
    fromTask: record.fromTask,
    createdAt: record.createdAt,
    text,
    resolution,
    textTruncated: text !== record.text || resolution !== record.resolution
  };
}

export function parseLimit(value, { fallback = PAGE_LIMIT } = {}) {
  if (value === undefined || value === null || value === '') return fallback;
  const limit = Number.parseInt(value, 10);
  if (!Number.isFinite(limit) || limit < 0) throw new UsageError('--limit must be zero or a positive integer');
  return limit;
}

/** Scope helpers used by the task card callers. */
export function childrenOf(tasks, id) {
  return tasks.filter((task) => task.parent === id);
}

export function scopeOf(task) {
  return parseScope(task.scope);
}
