import path from 'node:path';
import { META_DIR } from './constants.mjs';
import { RefusedError, UsageError } from './errors.mjs';
import { appendDurable, ensureDir, nowIso, parseMarkdownTable, readText, writeText, splitTableRow, syncDirectory, syncFile } from './util.mjs';
import { TASKS_FILE, isTaskId } from './tasks.mjs';

// Thresholds from the board-scaling research: a 1 MB board costs about 100 ms
// of parsing per command, 8 MB about 1.2 s. They are warnings, not rules.
const WARN_BYTES = Number.parseInt(process.env.TRELLIS_BOARD_WARN_BYTES ?? String(1024 * 1024), 10);
const FAIL_BYTES = Number.parseInt(process.env.TRELLIS_BOARD_FAIL_BYTES ?? String(8 * 1024 * 1024), 10);
const WARN_ROW_BYTES = 1024;
const FAIL_ROW_BYTES = 8 * 1024;

function boardPath(root) {
  return path.join(root, META_DIR, TASKS_FILE);
}

export function boardWarnings({ bytes = 0, maxRowBytes = 0 } = {}) {
  const warnings = [];
  if (bytes >= FAIL_BYTES) warnings.push({ code: 'BOARD_TOO_LARGE', level: 'fail', bytes, limit: FAIL_BYTES });
  else if (bytes >= WARN_BYTES) warnings.push({ code: 'BOARD_LARGE', level: 'warn', bytes, limit: WARN_BYTES });
  if (maxRowBytes >= FAIL_ROW_BYTES) warnings.push({ code: 'ROW_TOO_LARGE', level: 'fail', bytes: maxRowBytes });
  else if (maxRowBytes >= WARN_ROW_BYTES) warnings.push({ code: 'ROW_LARGE', level: 'warn', bytes: maxRowBytes });
  return warnings;
}

export async function boardStats(root) {
  const file = boardPath(root);
  const text = await readText(file);
  const bytes = Buffer.byteLength(text);
  const table = parseMarkdownTable(text);
  if (!table) {
    throw new RefusedError('TASKS_TABLE_MISSING', `${TASKS_FILE} has no Markdown table`, { file });
  }
  const columnBytes = table.headers.map(() => 0);
  let maxRow = { bytes: 0, line: 0 };
  table.rows.forEach((row, index) => {
    let rowBytes = 0;
    row.forEach((cell, column) => {
      const size = Buffer.byteLength(cell ?? '');
      columnBytes[column] = (columnBytes[column] ?? 0) + size;
      rowBytes += size;
    });
    if (rowBytes > maxRow.bytes) maxRow = { bytes: rowBytes, line: table.start + 2 + index + 1 };
  });
  const columns = table.headers.map((name, index) => ({
    name,
    bytes: columnBytes[index] ?? 0,
    percent: bytes > 0 ? Math.round(((columnBytes[index] ?? 0) / bytes) * 1000) / 10 : 0
  }));
  const warnings = boardWarnings({ bytes, maxRowBytes: maxRow.bytes }).map((warning) =>
    warning.code === 'ROW_LARGE' || warning.code === 'ROW_TOO_LARGE' ? { ...warning, line: maxRow.line } : warning
  );
  return {
    path: `${META_DIR}/${TASKS_FILE}`,
    bytes,
    rows: table.rows.length,
    columns: columns.sort((a, b) => b.bytes - a.bytes),
    maxRow,
    warnings
  };
}

export async function stripBoardColumn(root, column, { dryRun = false } = {}) {
  if (!column) throw new UsageError('board strip needs --column <name>');
  const file = boardPath(root);
  const text = await readText(file);
  const lines = text.split('\n');

  let headerIndex = -1;
  let columnIndex = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (!/^\s*\|/.test(lines[i])) continue;
    const cells = splitTableRow(lines[i]);
    const found = cells.findIndex((cell) => cell.trim() === String(column).trim());
    if (found !== -1) {
      headerIndex = i;
      columnIndex = found;
      break;
    }
  }
  if (headerIndex === -1) {
    throw new RefusedError('BOARD_COLUMN_UNKNOWN', `${TASKS_FILE} has no column named '${column}'`, { column });
  }

  const dropped = [];
  let removedRows = 0;
  for (let i = headerIndex; i < lines.length; i += 1) {
    if (!/^\s*\|/.test(lines[i])) continue;
    const cells = splitTableRow(lines[i]);
    if (cells.length <= columnIndex) continue;
    if (i > headerIndex && /^\s*\|[\s:-]+\|\s*$/.test(lines[i])) {
      // separator row: keep the shape by dropping the same cell
    }
    dropped.push(cells[columnIndex]);
    cells.splice(columnIndex, 1);
    lines[i] = `| ${cells.join(' | ')} |`;
    if (i > headerIndex) removedRows += 1;
  }

  const next = lines.join('\n');
  const before = Buffer.byteLength(text);
  const after = Buffer.byteLength(next);
  if (!dryRun) {
    await writeText(file, next);
    await syncFile(file);
    await syncDirectory(path.dirname(file));
  }
  return {
    column,
    dryRun,
    rows: removedRows,
    bytesBefore: before,
    bytesAfter: after,
    bytesSaved: before - after
  };
}


const GRAPH_HEADERS = new Set([
  'id', 'milestone', 'role', 'scope', 'dependson', 'depends', 'dependencies',
  'status', 'priority', 'created', 'createdat', 'parent', 'source'
]);

function normalizeHeader(value) {
  return String(value).toLowerCase().replace(/[\s_.:-]+/g, '');
}

function escapeCell(value) {
  return String(value ?? '').replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
}

/**
 * Compact closed rows on the board: keep every row and every graph field,
 * move the prose columns (and unknown extra columns) of `done` rows into
 * `.trellis/reports/board/<task>.md`, and point the cells at that archive.
 * The archive keeps the column headings so nothing in the row is lost.
 */
export async function compactBoard(root, { dryRun = false } = {}) {
  const file = boardPath(root);
  const text = await readText(file);
  const lines = text.split('\n');
  let headerIndex = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\s*\|/.test(lines[i])) {
      headerIndex = i;
      break;
    }
  }
  if (headerIndex < 0) {
    throw new RefusedError('TASKS_TABLE_MISSING', `${TASKS_FILE} has no Markdown table`, { file });
  }
  const headers = splitTableRow(lines[headerIndex]).map((cell) => cell.trim());
  const normalized = headers.map(normalizeHeader);
  const idIndex = normalized.indexOf('id');
  const statusIndex = normalized.indexOf('status');
  if (idIndex < 0 || statusIndex < 0) {
    throw new RefusedError('TASKS_TABLE_MISSING', `${TASKS_FILE} has no ID/Status columns to compact`, { file });
  }
  const compactColumns = [];
  for (let col = 0; col < headers.length; col += 1) {
    const key = normalized[col];
    if (GRAPH_HEADERS.has(key) || key === 'title') continue;
    compactColumns.push(col);
  }
  const TITLE_LIMIT = 120;
  const archiveRel = `${META_DIR}/reports/board`;
  const archiveIndex = `${archiveRel}/index.jsonl`;
  const titleIndex = normalized.indexOf('title');
  const bytesBefore = Buffer.byteLength(text);
  let compacted = 0;
  let skipped = 0;
  for (let i = headerIndex + 2; i < lines.length; i += 1) {
    if (!/^\s*\|/.test(lines[i])) break;
    const cells = splitTableRow(lines[i]);
    if (cells.length <= Math.max(idIndex, statusIndex)) continue;
    if (cells[statusIndex].trim().toLowerCase() !== 'done') continue;
    const taskId = cells[idIndex].trim();
    if (!isTaskId(taskId)) continue;
    const pointer = `see ${archiveRel}/${taskId}.md`;
    const changed = compactColumns.filter((col) => {
      const value = (cells[col] ?? '').trim();
      return value !== '' && value !== pointer;
    });
    const titleBefore = titleIndex >= 0 ? (cells[titleIndex] ?? '') : '';
    const titleAfter = titleBefore.length > TITLE_LIMIT ? `${titleBefore.slice(0, TITLE_LIMIT)}…` : titleBefore;
    const titleChanged = titleAfter !== titleBefore;
    if (changed.length === 0 && !titleChanged) {
      skipped += 1;
      continue;
    }
    const at = nowIso();
    const archiveLines = [
      `# Board archive ${taskId}`,
      '',
      `- task: ${taskId}`,
      `- archivedAt: ${at}`,
      `- source: ${META_DIR}/${TASKS_FILE}`,
      '',
      'Original row columns:'
    ];
    for (let col = 0; col < headers.length; col += 1) {
      if (GRAPH_HEADERS.has(normalized[col])) continue;
      archiveLines.push('', `## ${headers[col]}`, '', cells[col] ?? '');
    }
    if (!dryRun) {
      const dir = path.join(root, archiveRel);
      await ensureDir(dir);
      const archiveFile = path.join(dir, `${taskId}.md`);
      const body = `${archiveLines.join('\n').trimEnd()}\n`;
      await writeText(archiveFile, body);
      await syncFile(archiveFile);
      await syncDirectory(dir);
      await appendDurable(path.join(dir, 'index.jsonl'), `${JSON.stringify({
        type: 'compact',
        taskId,
        path: `${archiveRel}/${taskId}.md`,
        archivedAt: at,
        bytes: Buffer.byteLength(body)
      })}\n`);
    }
    for (const col of changed) cells[col] = pointer;
    if (titleChanged) cells[titleIndex] = titleAfter;
    lines[i] = `| ${cells.map(escapeCell).join(' | ')} |`;
    compacted += 1;
  }
  const next = lines.join('\n');
  const bytesAfter = Buffer.byteLength(next);
  if (!dryRun && compacted > 0) {
    await writeText(file, next);
    await syncFile(file);
    await syncDirectory(path.dirname(file));
  }
  return {
    path: `${META_DIR}/${TASKS_FILE}`,
    dryRun,
    compacted,
    skipped,
    bytesBefore,
    bytesAfter,
    bytesSaved: bytesBefore - bytesAfter,
    archiveDir: archiveRel,
    archiveIndex,
    columns: [...compactColumns, ...(titleIndex >= 0 ? [titleIndex] : [])].map((col) => headers[col])
  };
}
