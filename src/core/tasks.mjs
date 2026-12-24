import crypto from 'node:crypto';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { ROLES, TASK_STATUSES, TASK_PRIORITIES, TASK_PRIORITY_RANK, META_DIR } from './constants.mjs';
import { ARTIFACTS } from './artifacts.mjs';
import { makeCheck } from './checks.mjs';
import { referenceSnapshot, validateSourceRef } from './refs.mjs';
import { RefusedError } from './errors.mjs';
import { UsageError } from './errors.mjs';
import {
  exists,
  readText,
  parseMarkdownTable,
  parseScope,
  isSafeDomain,
  splitSections,
  normalizeHeading,
  normalizeSource,
  isScopeProse,
  escapeCell,
  splitTableRow,
  writeText
} from './util.mjs';

export const TASKS_FILE = 'docs/TASKS.md';
const TASK_HEADERS = [
  'ID',
  'Milestone',
  'Title',
  'Role',
  'Scope',
  'Depends on',
  'Acceptance',
  'Verification',
  'Status',
  'Priority'
];

const HEADER_ALIASES = {
  id: 'id',
  milestone: 'milestone',
  title: 'title',
  role: 'role',
  scope: 'scope',
  dependson: 'dependsOn',
  depends: 'dependsOn',
  dependencies: 'dependsOn',
  acceptance: 'acceptance',
  verification: 'verification',
  status: 'status',
  priority: 'priority',
  created: 'createdAt',
  createdat: 'createdAt',
  parent: 'parent',
  source: 'source'
};

function normalizeHeader(value) {
  return String(value)
    .toLowerCase()
    .replace(/[\s_.:-]+/g, '');
}

function parseDepends(value) {
  const raw = String(value ?? '').trim();
  if (!raw || raw === '-') return [];
  return [...new Set(raw.split(',').map((item) => item.trim()).filter(Boolean))];
}

function splitRow(line) {
  return splitTableRow(line);
}

// One `status` used to parse the whole board a dozen times (see issue 11:
// `parses = 2 + 10·N`). The parse is a pure function of the file's bytes, so
// cache on a content hash — never on mtime, which `git checkout` rewrites and
// which a same-size edit defeats. The cached value is cloned on the way out:
// callers have always owned the objects they get back and some of them mutate.
let taskCache = null;

export function clearTaskCache() {
  taskCache = null;
}

export async function parseTasks(root) {
  const file = path.join(root, META_DIR, TASKS_FILE);
  if (!(await exists(file))) {
    return { tasks: [], error: { code: 'TASKS_MISSING', message: `${TASKS_FILE} does not exist` } };
  }
  const text = await readText(file);
  const key = crypto.createHash('sha256').update(text).digest('hex');
  if (taskCache && taskCache.root === root && taskCache.key === key) {
    return structuredClone(taskCache.value);
  }
  const value = parseTaskText(text);
  taskCache = { root, key, value };
  return structuredClone(value);
}

function parseTaskText(text) {
  const table = parseMarkdownTable(text);
  if (!table) {
    return { tasks: [], error: { code: 'TASKS_TABLE_MISSING', message: `${TASKS_FILE} has no Markdown table` } };
  }

  const mapping = {};
  table.headers.forEach((header, index) => {
    const key = HEADER_ALIASES[normalizeHeader(header)];
    if (key) mapping[key] = index;
  });
  const missing = ['id', 'milestone', 'title', 'role', 'scope', 'dependsOn', 'acceptance', 'verification', 'status']
    .filter((key) => mapping[key] === undefined);
  if (missing.length > 0) {
    return {
      tasks: [],
      error: {
        code: 'TASKS_HEADER_INVALID',
        message: `${TASKS_FILE} is missing columns: ${missing.join(', ')}`,
        headers: table.headers
      }
    };
  }

  const tasks = [];
  for (let index = 0; index < table.rows.length; index += 1) {
    const row = table.rows[index];
    if (row.every((cell) => !cell)) continue;
    if (row[0].startsWith('<!--')) continue;
    const id = row[mapping.id]?.trim();
    if (!id) continue;
    const rowMisaligned = row.length !== table.headers.length;
    tasks.push({
      id,
      milestone: row[mapping.milestone]?.trim() ?? '',
      title: row[mapping.title]?.trim() ?? '',
      role: row[mapping.role]?.trim().toLowerCase() ?? '',
      scope: parseScope(row[mapping.scope]),
      dependsOn: parseDepends(row[mapping.dependsOn]),
      acceptance: row[mapping.acceptance]?.trim() ?? '',
      verification: row[mapping.verification]?.trim() ?? '',
      status: ((row[mapping.status]?.trim().toLowerCase() || 'todo').split(/[\s—–:()]+/)[0] || 'todo'),
      statusValid: TASK_STATUSES.includes((row[mapping.status]?.trim().toLowerCase() || 'todo').split(/[\s—–:()]+/)[0] || 'todo'),
      priority: (row[mapping.priority]?.trim().toLowerCase() || 'medium'),
      priorityValid: TASK_PRIORITIES.includes((row[mapping.priority]?.trim().toLowerCase() || 'medium')),
      createdAt: row[mapping.createdAt]?.trim() || null,
      rowMisaligned,
      rowCells: row.length,
      expectedCells: table.headers.length,
      parent: (() => {
        const raw = row[mapping.parent]?.trim();
        return raw && raw !== '-' ? raw : null;
      })(),
      source: (() => {
        const raw = row[mapping.source]?.trim();
        return raw && raw !== '-' ? normalizeSource(raw) : null;
      })(),
      row: table.start + 2 + index
    });
  }
  let maxRowBytes = 0;
  for (const row of table.rows) {
    let size = 0;
    for (const cell of row) size += Buffer.byteLength(cell ?? '');
    if (size > maxRowBytes) maxRowBytes = size;
  }
  return {
    tasks,
    error: null,
    board: { bytes: Buffer.byteLength(text), rows: table.rows.length, maxRowBytes }
  };
}

export function taskById(tasks, id) {
  return tasks.find((task) => task.id === id);
}

function dependencyClosure(byId) {
  const closure = new Map();
  function visit(id, seen = new Set()) {
    if (closure.has(id)) return closure.get(id);
    if (seen.has(id)) return new Set();
    seen.add(id);
    const result = new Set();
    const task = byId.get(id);
    if (task) {
      for (const dependency of task.dependsOn) {
        result.add(dependency);
        for (const nested of visit(dependency, seen)) result.add(nested);
      }
    }
    closure.set(id, result);
    return result;
  }
  return visit;
}

// When drafts are supplied, compare only pairs involving a new row. Keep
// previews and TASK_SCOPE_OVERLAP on the same dependency and ancestry rules.
export function* concurrentScopeOverlaps(tasks, drafts) {
  const all = drafts ? [...tasks, ...drafts] : tasks;
  const byId = new Map(all.map((task) => [task.id, task]));
  const dependenciesOf = dependencyClosure(byId);
  const active = tasks.filter((task) => ['todo', 'ready', 'in_progress'].includes(task.status));
  const firstNew = drafts ? active.length : 0;
  if (drafts) active.push(...drafts);

  function isAncestor(ancestor, descendant) {
    if (!descendant.parent) return false;
    const seen = new Set();
    let cursor = byId.get(descendant.parent);
    while (cursor && !seen.has(cursor.id)) {
      if (cursor.id === ancestor.id) return true;
      seen.add(cursor.id);
      cursor = byId.get(cursor.parent);
    }
    return false;
  }

  for (let i = 0; i < active.length; i += 1) {
    const a = active[i];
    for (let j = Math.max(i + 1, firstNew); j < active.length; j += 1) {
      const b = active[j];
      if (dependenciesOf(b.id).has(a.id) || (!drafts && dependenciesOf(a.id).has(b.id))) continue;
      if (isAncestor(a, b) || isAncestor(b, a)) continue;
      for (const left of a.scope) {
        for (const right of b.scope) {
          if (left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`)) {
            yield { tasks: [a.id, b.id], domains: [left, right] };
          }
        }
      }
    }
  }
}

export async function milestonesFromRoadmap(root) {
  const file = path.join(root, META_DIR, 'docs/ROADMAP.md');
  if (!(await exists(file))) return [];
  const text = await readText(file);
  const sections = splitSections(text);
  return sections
    .filter((section) => /^m\d+\b/.test(section.key) || /^m\d+\b/.test(normalizeHeading(section.title)))
    .map((section) => {
      const statusLine = section.content
        .split('\n')
        .map((line) => line.trim())
        .find((line) => /^\*\*Status:\*\*/i.test(line));
      const declared = statusLine
        ? statusLine.replace(/^\*\*Status:\*\*/i, '').trim().split(/[\s(—–-]+/)[0].toLowerCase()
        : 'planned';
      const criteria = section.content
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => /^[-*]\s*\[[ xX]\]\s+/.test(line))
        .map((line, index) => ({
          index: index + 1,
          text: line.replace(/^[-*]\s*\[[ xX]\]\s+/, '').trim(),
          checked: /\[[xX]\]/.test(line)
        }));
      return {
        id: section.title.split(/\s+/)[0],
        title: section.title,
        key: section.key,
        content: section.content,
        declared,
        criteria
      };
    });
}

export function validateTasks(tasks, {
  milestones = [],
  projectAcceptanceIds = null,
  researchQuestionIds = null,
  researchFindingIds = null,
  adrIds = null
} = {}) {
  const checks = [];
  const add = (code, severity, message, extra = {}) => {
    checks.push(makeCheck(code, severity, message, { stage: 'ready', ...extra }));
  };

  if (tasks.length === 0) {
    add('TASKS_EMPTY', 'fail', 'the task table has no tasks');
    return checks;
  }

  const seen = new Set();
  for (const task of tasks) {
    if (seen.has(task.id)) add('TASK_ID_DUPLICATE', 'fail', `duplicate task id '${task.id}'`, { task: task.id });
    seen.add(task.id);
  }

  const ids = new Set(tasks.map((task) => task.id));
  const parentById = new Map(tasks.map((task) => [task.id, task]));
  for (const task of tasks) {
    if (task.parent) {
      if (task.parent === task.id) {
        add('TASK_PARENT_SELF', 'fail', `task ${task.id} cannot be its own parent`, { task: task.id });
      } else if (!parentById.has(task.parent)) {
        add('TASK_PARENT_UNKNOWN', 'fail', `task ${task.id} has unknown parent '${task.parent}'`, { task: task.id, parent: task.parent });
      } else {
        const parent = parentById.get(task.parent);
        if (['done', 'canceled'].includes(parent.status)) {
          add('TASK_PARENT_CLOSED', 'fail', `task ${task.id} has parent ${parent.id} which is already ${parent.status}`, { task: task.id, parent: parent.id });
        }
        for (const domain of task.scope) {
          if (!parent.scope.some((prefix) => domain === prefix || domain.startsWith(`${prefix}/`))) {
            add('TASK_PARENT_SCOPE', 'fail', `task ${task.id} scope '${domain}' is outside parent ${parent.id}`, { task: task.id, parent: parent.id });
          }
        }
        let cursor = parent;
        let depth = 1;
        const chain = new Set([task.id]);
        while (cursor) {
          if (chain.has(cursor.id)) {
            add('TASK_PARENT_CYCLE', 'fail', `task ${task.id} parent chain has a cycle`, { task: task.id });
            break;
          }
          chain.add(cursor.id);
          if (depth > 2) {
            add('TASK_PARENT_DEPTH', 'fail', `task ${task.id} parent chain is deeper than 2`, { task: task.id });
            break;
          }
          cursor = cursor.parent ? parentById.get(cursor.parent) : null;
          depth += 1;
        }
      }
    }
  }
  for (const task of tasks) {
    if (task.source) {
      const snapshot = referenceSnapshot({
        acceptanceIds: projectAcceptanceIds ?? [],
        researchQuestionIds: researchQuestionIds ?? [],
        researchFindingIds: researchFindingIds ?? [],
        adrIds: adrIds ?? [],
        milestones,
        knownArtifacts: Object.keys(ARTIFACTS)
      });
      for (const part of task.source.split(',')) {
        const result = validateSourceRef(part, snapshot);
        if (!result.valid) {
          add('TASK_SOURCE_INVALID', 'fail', `task ${task.id} source '${part}' ${result.reason}`, {
            task: task.id,
            source: part
          });
        }
      }
    }
    if (!isTaskId(task.id)) {
      add('TASK_ID_FORMAT', 'warn', `task id '${task.id}' does not look like T-001 or T-<8 hex>`, { task: task.id });
    }
    if (!ROLES.includes(task.role)) {
      add('TASK_ROLE_INVALID', 'fail', `task ${task.id} has unknown role '${task.role}'`, { task: task.id });
    }
    if (task.rowMisaligned) {
      add(
        'ROW_MISALIGNED',
        'fail',
        `task ${task.id} row has ${task.rowCells} cells; the header has ${task.expectedCells}`,
        { task: task.id, cells: task.rowCells, expected: task.expectedCells }
      );
    }
    if (!TASK_STATUSES.includes(task.status)) {
      add('TASK_STATUS_INVALID', 'fail', `task ${task.id} has unknown status '${task.status}'`, { task: task.id });
    }
    if (task.scope.length === 0) {
      add('TASK_SCOPE_EMPTY', 'fail', `task ${task.id} has no write scope`, { task: task.id });
    }
    for (const domain of task.scope) {
      if (isScopeProse(domain)) {
        add(
          'TASK_SCOPE_PROSE',
          'warn',
          `task ${task.id} scope '${domain}' is text, not a path; it authorises no file`,
          { task: task.id, scope: domain }
        );
      }
      if (!isSafeDomain(domain)) {
        add(
          'TASK_SCOPE_INVALID',
          'fail',
          `task ${task.id} has an unsafe write scope '${domain}'; use a relative path without '..', '*' or an absolute path`,
          { task: task.id, domain }
        );
      }
    }
    if (!task.acceptance) {
      add('TASK_ACCEPTANCE_EMPTY', 'fail', `task ${task.id} has no acceptance criterion`, { task: task.id });
    }
    if (!task.verification) {
      add('TASK_VERIFICATION_EMPTY', 'fail', `task ${task.id} has no verification method`, { task: task.id });
    }
    if (!TASK_PRIORITIES.includes(task.priority)) {
      add('TASK_PRIORITY_INVALID', 'fail', `task ${task.id} has unknown priority '${task.priority}'`, { task: task.id });
    }
    if (!task.milestone) {
      add('TASK_MILESTONE_EMPTY', 'fail', `task ${task.id} has no milestone`, { task: task.id });
    } else if (milestones.length > 0 && !milestones.some((milestone) => milestone.id === task.milestone)) {
      add('TASK_MILESTONE_UNKNOWN', 'fail', `task ${task.id} points at unknown milestone '${task.milestone}'`, { task: task.id });
    }
    for (const dependency of task.dependsOn) {
      if (dependency === task.id) {
        add('TASK_DEPENDS_ON_SELF', 'fail', `task ${task.id} depends on itself`, { task: task.id });
      } else if (!ids.has(dependency)) {
        add('TASK_DEPENDENCY_UNKNOWN', 'fail', `task ${task.id} depends on unknown task '${dependency}'`, {
          task: task.id,
          dependency
        });
      }
    }
  }

  for (const cycle of dependencyCycles(tasks)) {
    add('TASK_CYCLE', 'fail', `task graph has a cycle: ${cycle}`);
  }

  // Two tasks that may run concurrently must not share a write domain unless
  // one depends on the other (which serializes them).
  for (const overlap of concurrentScopeOverlaps(tasks)) {
    const [a, b] = overlap.tasks;
    const [left, right] = overlap.domains;
    add(
      'TASK_SCOPE_OVERLAP',
      'warn',
      `tasks ${a} and ${b} can run concurrently and share a write domain (${left} / ${right}); lease at claim prevents concurrent writes`,
      overlap
    );
  }

  return checks;
}

export function dependencyCycles(tasks) {
  // Cycle detection: 0 = unvisited, 1 = in stack, 2 = done.
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const color = new Map();
  const cycles = [];
  function visit(id, stack) {
    const state = color.get(id) ?? 0;
    if (state === 2) return;
    if (state === 1) {
      cycles.push([...stack.slice(stack.indexOf(id)), id].join(' -> '));
      return;
    }
    color.set(id, 1);
    const task = byId.get(id);
    if (task) {
      for (const dependency of task.dependsOn) {
        if (byId.has(dependency)) visit(dependency, [...stack, id]);
      }
    }
    color.set(id, 2);
  }
  for (const task of tasks) visit(task.id, []);
  return cycles;
}

export function readyTasks(tasks, role) {
  const done = new Set(tasks.filter((task) => task.status === 'done').map((task) => task.id));
  return tasks
    .filter((task) => ['todo', 'ready'].includes(task.status))
    .filter((task) => task.dependsOn.every((dependency) => done.has(dependency)))
    .filter((task) => !role || task.role === role)
    .sort((a, b) => {
      const rank = (TASK_PRIORITY_RANK[a.priority] ?? 1) - (TASK_PRIORITY_RANK[b.priority] ?? 1);
      if (rank !== 0) return rank;
      // Older first; a missing date is treated as the oldest.
      const aDate = a.createdAt ?? '0000-00-00';
      const bDate = b.createdAt ?? '0000-00-00';
      const byAge = aDate.localeCompare(bDate);
      return byAge !== 0 ? byAge : a.id.localeCompare(b.id);
    });
}

export function isTaskId(value) {
  return /^T-(?:\d+|[0-9a-f]{8})$/.test(String(value ?? ''));
}

export function nextTaskId(tasks, mode = 'seq') {
  if (mode === 'hash') {
    const used = new Set(tasks.map((task) => task.id));
    for (let attempt = 0; attempt < 1000; attempt += 1) {
      const id = `T-${crypto.randomBytes(4).toString('hex')}`;
      if (!used.has(id)) return id;
    }
    throw new Error('could not allocate a unique task id');
  }
  const highest = tasks
    .map((task) => /^T-(\d+)$/.exec(task.id))
    .filter(Boolean)
    .map((match) => Number(match[1]))
    .reduce((max, value) => Math.max(max, value), 0);
  return `T-${String(highest + 1).padStart(3, '0')}`;
}

export async function prepareTaskRows(root, tasks, { requireSource = false, updates = [] } = {}) {
  const file = path.join(root, META_DIR, TASKS_FILE);
  const text = await readText(file);
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => /^\s*\|/.test(line));
  if (start < 0) throw new UsageError(`${TASKS_FILE} has no Markdown table to append to`);
  const keys = splitRow(lines[start]).map((cell) => HEADER_ALIASES[normalizeHeader(cell)]);
  if (requireSource && !keys.includes('source')) {
    throw new UsageError(`Add a Source column to ${TASKS_FILE} before registering a proposal`);
  }
  if (!keys.includes('priority') && tasks.some((task) => (task.priority ?? 'medium') !== 'medium')) {
    throw new UsageError(
      `${TASKS_FILE} has no 'priority' column; append it as the last column (Trellis reads by header name; appending keeps positional readers stable)`
    );
  }
  const rows = tasks.map((task) => {
    const values = {
      ...task, scope: task.scope.join(', '), dependsOn: task.dependsOn.join(', ') || '-',
      priority: task.priority ?? 'medium', createdAt: task.createdAt ?? new Date().toISOString().slice(0, 10)
    };
    return `| ${keys.map((key) => values[key] ?? '-').join(' | ')} |`;
  });
  let end = start;
  while (end < lines.length && /^\s*\|/.test(lines[end])) end++;
  if (updates.length) {
    const patches = new Map(updates.map(({ id, ...fields }) => [id, fields]));
    const idColumn = keys.indexOf('id');
    for (let i = start + 2; i < end; i++) {
      const cells = splitRow(lines[i]);
      const fields = patches.get(cells[idColumn]);
      if (!fields) continue;
      for (const [key, value] of Object.entries(fields)) {
        const column = keys.indexOf(key);
        if (column < 0 || column >= cells.length) throw new UsageError(`Missing ${key} cell for ${cells[idColumn]}`);
        cells[column] = key === 'dependsOn' ? value.join(', ') || '-' : value;
      }
      lines[i] = `| ${cells.map(escapeCell).join(' | ')} |`;
    }
  }
  lines.splice(end, 0, ...rows);
  const updated = lines.join('\n');
  if (requireSource || updates.length) {
    // Check the actual Markdown representation before replacing the board.
    const parsed = new Map(parseTaskText(updated).tasks.map((task) => [task.id, task]));
    for (const task of [...tasks, ...updates]) {
      const stored = parsed.get(task.id);
      if (!stored || stored.rowMisaligned || Object.keys(task).some((key) => !isDeepStrictEqual(stored[key], task[key]))) {
        throw new UsageError(`${task.id} cannot be represented faithfully in ${TASKS_FILE}`);
      }
    }
  }
  return { file, original: text, updated };
}

export async function appendTaskRows(root, tasks, options) {
  const { file, updated } = await prepareTaskRows(root, tasks, options);
  await writeText(file, updated);
}

export async function updateTaskFields(root, id, fields, { force = false } = {}) {
  const file = path.join(root, META_DIR, TASKS_FILE);
  const text = await readText(file);
  const lines = text.split(/\r?\n/);
  const mapping = {};
  for (const line of lines) {
    if (!/^\s*\|/.test(line)) continue;
    const header = splitRow(line);
    header.forEach((cell, index) => {
      const key = HEADER_ALIASES[normalizeHeader(cell)];
      if (key) mapping[key] = index;
    });
    break;
  }
  for (const key of Object.keys(fields)) {
    if (mapping[key] === undefined) {
      throw new UsageError(
        `${TASKS_FILE} has no '${key}' column; append it as the last column (Trellis reads by header name; appending keeps positional readers stable)`
      );
    }
  }
  let changed = false;
  for (let i = 0; i < lines.length; i += 1) {
    if (!/^\s*\|/.test(lines[i])) continue;
    const cells = splitRow(lines[i]);
    if (cells[0] !== id) continue;
    for (const [key, value] of Object.entries(fields)) {
      const index = mapping[key];
      if (index >= cells.length) {
        throw new UsageError(`row ${id} has no cell for '${key}'; fix ${TASKS_FILE}`);
      }
      if (key === 'scope' && !force) {
        const prose = String(cells[index] ?? '')
          .split(',')
          .map((part) => part.trim())
          .filter((part) => isScopeProse(part));
        if (prose.length > 0) {
          throw new RefusedError(
            'TASK_SCOPE_PROSE',
            `the Scope cell of ${id} contains text that is not a path; rewriting it would delete that text. Re-run with --force to drop it, or edit the cell by hand.`,
            { task: id, prose }
          );
        }
      }
      cells[index] = value;
    }
    lines[i] = `| ${cells.join(' | ')} |`;
    changed = true;
    break;
  }
  if (!changed) throw new UsageError(`task ${id} is not on the task board`);
  await writeText(file, lines.join('\n'));
}

export async function updateTaskScope(root, id, scope, { force = false } = {}) {
  const file = path.join(root, META_DIR, TASKS_FILE);
  const text = await readText(file);
  const lines = text.split(/\r?\n/);
  let scopeIndex = -1;
  for (const line of lines) {
    if (!/^\s*\|/.test(line)) continue;
    const header = splitRow(line);
    const found = header.findIndex((cell) => HEADER_ALIASES[normalizeHeader(cell)] === 'scope');
    if (found !== -1) {
      scopeIndex = found;
      break;
    }
  }
  if (scopeIndex === -1) throw new UsageError(`${TASKS_FILE} has no Scope column`);
  let changed = false;
  for (let i = 0; i < lines.length; i += 1) {
    if (!/^\s*\|/.test(lines[i])) continue;
    const cells = splitRow(lines[i]);
    if (cells[0] !== id) continue;
    if (cells.length <= scopeIndex) continue;
    // The domain cell may also carry prose for humans. Rewriting the cell as
    // `scope.join(', ')` deletes that text with no trace, so refuse instead
    // unless the caller explicitly says to drop it.
    const prose = cells[scopeIndex]
      .split(',')
      .map((part) => part.trim())
      .filter((part) => isScopeProse(part));
    if (prose.length > 0 && !force) {
      throw new RefusedError(
        'TASK_SCOPE_PROSE',
        `the Scope cell of ${id} contains text that is not a path; rewriting it would delete that text. Re-run with --force to drop it, or edit the cell by hand.`,
        { task: id, prose }
      );
    }
    cells[scopeIndex] = scope.join(', ');
    lines[i] = `| ${cells.join(' | ')} |`;
    changed = true;
    break;
  }
  if (!changed) throw new UsageError(`task ${id} is not on the task board`);
  await writeText(file, lines.join('\n'));
}

export async function updateTaskStatus(root, id, status) {
  const file = path.join(root, META_DIR, TASKS_FILE);
  const text = await readText(file);
  const lines = text.split(/\r?\n/);
  let statusIndex = -1;
  for (const line of lines) {
    if (!/^\s*\|/.test(line)) continue;
    const header = splitRow(line);
    const found = header.findIndex((cell) => HEADER_ALIASES[normalizeHeader(cell)] === 'status');
    if (found !== -1) {
      statusIndex = found;
      break;
    }
  }
  let changed = false;
  for (let i = 0; i < lines.length; i += 1) {
    if (!/^\s*\|/.test(lines[i])) continue;
    const cells = splitRow(lines[i]);
    if (cells[0] !== id) continue;
    if (cells.length < 2) continue;
    cells[statusIndex === -1 ? cells.length - 1 : statusIndex] = status;
    lines[i] = `| ${cells.join(' | ')} |`;
    changed = true;
    break;
  }
  if (!changed) return false;
  await writeText(file, lines.join('\n'));
  return true;
}
