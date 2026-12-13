import fs from 'node:fs/promises';
import path from 'node:path';
import { META_DIR } from './constants.mjs';
import { RefusedError, UsageError } from './errors.mjs';
import { parseMarkdownTable, readText, splitTableRow, syncDirectory, syncFile } from './util.mjs';
import { TASKS_FILE } from './tasks.mjs';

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
    await fs.writeFile(file, next, 'utf8');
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
