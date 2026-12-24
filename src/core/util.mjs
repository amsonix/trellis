import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROLES } from './constants.mjs';
import { UsageError } from './errors.mjs';

/** Resolve symlinks; null when the path does not exist. */
export async function realPath(file) {
  try {
    return await fs.realpath(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function exists(file) {
  try {
    await fs.access(file);
    return true;
  } catch {
    return false;
  }
}

export async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

export async function readText(file) {
  return fs.readFile(file, 'utf8');
}

export async function renameWithRetry(from, to, attempts = 6) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      await fs.rename(from, to);
      return;
    } catch (error) {
      const transient = ['EPERM', 'EBUSY', 'EACCES'].includes(error.code);
      if (!transient || i === attempts - 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 20 * (i + 1)));
    }
  }
}

export async function syncFile(file) {
  try {
    const handle = await fs.open(file, 'r+');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch {
    // Best effort: some filesystems do not support fsync on this handle.
  }
}

export async function syncDirectory(dir) {
  try {
    const handle = await fs.open(dir, 'r');
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch {
    // Windows and some network filesystems cannot fsync a directory.
  }
}

export async function writeText(file, text) {
  await ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    await fs.writeFile(tmp, text, 'utf8');
    await syncFile(tmp);
    await renameWithRetry(tmp, file);
  } catch (error) {
    await removeFile(tmp).catch(() => {});
    throw error;
  }
  await syncDirectory(path.dirname(file));
}

export async function readJson(file) {
  return JSON.parse(await readText(file));
}

export async function writeJson(file, value) {
  await writeText(file, `${JSON.stringify(value, null, 2)}\n`);
}

/** Append text without fsync, for callers that only need the write. */
export async function appendText(file, text) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.appendFile(file, text, 'utf8');
}

// Only for append-only files while holding the project write lock. Restore
// the original byte boundary even if the append itself failed partway.
export async function appendCheckpoint(file) {
  const before = await statIfExists(file);
  return async () => {
    if (!before) return removeFile(file);
    const current = await statIfExists(file);
    if (current?.size > before.size) await fs.truncate(file, before.size);
  };
}

/** Create or open a file exclusively (the lock file's atomic create). */
export async function openExclusive(file) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  return fs.open(file, 'wx');
}

/** Bump mtime; a file that vanished is not an error for a heartbeat. */
export async function touch(file) {
  try {
    await fs.utimes(file, new Date(), new Date());
  } catch {
    // The holder released the lock; nothing to touch.
  }
}

/** Remove one file, ignoring a missing one. */
export async function removeFile(file) {
  await fs.rm(file, { force: true });
}

/** Remove a tree, ignoring a missing one. */
export async function removeTree(directory) {
  await fs.rm(directory, { recursive: true, force: true });
}

/** Recursive copy with the parent directory created. */
export async function copyTree(source, destination) {
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.cp(source, destination, { recursive: true });
}

/** Write a new file and fail if one already exists (init's skill install). */
export async function writeTextExclusive(file, text) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text, { encoding: 'utf8', flag: 'wx' });
}

/** Append one line durably: open, sync, close, then sync the directory. */
export async function appendDurable(file, text) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const handle = await fs.open(file, 'a');
  try {
    await handle.appendFile(text, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  await syncDirectory(path.dirname(file));
}

/** stat that returns null for ENOENT and throws anything else. */
export async function statIfExists(file) {
  try {
    return await fs.stat(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

/** Whether the process may write to a directory. */
export async function isWritable(directory) {
  try {
    await fs.access(directory, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

/** Names in a directory; ENOENT is empty, anything else surfaces. */
export async function listDirStrict(dir) {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries.map((entry) => entry.name);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

export function nowIso() {
  return new Date().toISOString();
}

export function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

export async function fileSha256(file) {
  const buffer = await fs.readFile(file);
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function normalizeHeading(heading) {
  return String(heading)
    .replace(/^#+\s*/, '')
    .replace(/^\d+(\.\d+)*[.)]?\s*/, '')
    .replace(/^[-*:]\s*/, '')
    .replace(/[：:]+$/, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function stripHtmlComments(text) {
  return String(text).replace(/<!--[\s\S]*?-->/g, '');
}

export function splitSections(markdown) {
  const lines = stripHtmlComments(markdown).split(/\r?\n/);
  const sections = [];
  let current = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const match = /^(#{2,3})\s+(.*)$/.exec(line);
    if (match && match[1].length === 2) {
      current = {
        title: match[2].trim(),
        key: normalizeHeading(match[2]),
        content: [],
        start: i + 1
      };
      sections.push(current);
    } else if (current) {
      current.content.push(line);
    }
  }
  return sections.map((section) => ({
    ...section,
    content: section.content.join('\n').trim()
  }));
}

export function getSection(sections, name) {
  const key = normalizeHeading(name);
  return sections.find((section) => section.key === key);
}

export function escapeCell(value) {
  return String(value ?? '').replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
}

export function splitTableRow(line) {
  const text = String(line ?? '').trim();
  const cells = [];
  let current = '';
  for (let i = 0; i < text.length; i += 1) {
    const character = text[i];
    if (character === '\\') {
      const next = text[i + 1];
      if (next === '|') {
        current += '|';
        i += 1;
        continue;
      }
      if (next === '\\') {
        current += '\\';
        i += 1;
        continue;
      }
      current += '\\';
      continue;
    }
    if (character === '|') {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += character;
  }
  cells.push(current.trim());
  if (cells[0] === '') cells.shift();
  if (cells.length > 0 && cells[cells.length - 1] === '') cells.pop();
  return cells;
}

export function parseMarkdownTable(markdown) {
  const lines = stripHtmlComments(markdown).split(/\r?\n/);
  let start = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\s*\|/.test(lines[i])) {
      start = i;
      break;
    }
  }
  if (start < 0) return null;

  const tableLines = [];
  for (let i = start; i < lines.length; i += 1) {
    if (!/^\s*\|/.test(lines[i])) break;
    tableLines.push(lines[i]);
  }
  if (tableLines.length < 2) return null;

  const split = splitTableRow;

  const headers = split(tableLines[0]);
  const separator = tableLines[1];
  if (!/^\s*\|?[\s:|-]+\|?\s*$/.test(separator)) return null;

  const rows = tableLines.slice(2).map(split);
  return { headers, rows, start, end: start + tableLines.length - 1 };
}

export function parseScope(value) {
  const raw = String(value ?? '').trim();
  if (!raw || raw === '-') return [];
  return [...new Set(
    raw
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) =>
        part
          // The board is Markdown; `\`path\`` is the natural way to write a path
          // in it. Keeping the backticks makes covers() compare them literally,
          // which authorises nothing and says nothing.
          .replace(/^`+/, '')
          .replace(/`+$/, '')
          .replace(/^\.\//, '')
          .replace(/\/\*\*$/, '')
          .replace(/\/+$/, '')
      )
      .filter(Boolean)
  )];
}

function normalizeDomain(value) {
  return String(value ?? '')
    .trim()
    .replace(/^\.\//, '')
    .replace(/\/+$/, '');
}

// A scope token is a path, not prose. Anything with whitespace or a `#`
// comment is text the board keeps for humans; it authorises no file.
export function isScopeProse(token) {
  const text = String(token ?? '').trim();
  if (!text) return false;
  return /\s/.test(text) || text.includes('#');
}

export function covers(prefix, target) {
  const a = normalizeDomain(prefix);
  const b = normalizeDomain(target);
  if (!a || a === '.' || a === '*') return true;
  if (!b) return false;
  return b === a || b.startsWith(`${a}/`);
}

export function isSafeDomain(value) {
  const domain = normalizeDomain(value);
  if (!domain || domain === '.' || domain === '*') return false;
  if (/[*?[\]]/.test(domain)) return false;
  if (domain.startsWith('/') || domain.includes('\\')) return false;
  if (domain.split('/').some((segment) => segment === '..')) return false;
  if (/[|\n\r]/.test(domain)) return false;
  if (domain.length > 200) return false;
  return true;
}

function normalizeOneSource(value) {
  const raw = String(value ?? '').trim();
  const match = /^([A-Za-z]+)#(.+)$/.exec(raw);
  if (!match) return raw;
  const artifact = match[1].toUpperCase();
  if (artifact === 'ROADMAP') {
    const [milestone, criterion] = match[2].split('/');
    return `ROADMAP#${milestone.toUpperCase()}${criterion ? `/${criterion.toLowerCase()}` : ''}`;
  }
  if (artifact === 'PROJECT' && /^AC-[1-9]\d*$/i.test(match[2].trim())) {
    return `PROJECT#${match[2].trim().toUpperCase()}`;
  }
  if (artifact === 'RESEARCH' && /^(?:F|Q)[1-9]\d*$/i.test(match[2].trim())) {
    return `RESEARCH#${match[2].trim().toUpperCase()}`;
  }
  if (artifact === 'ADR') {
    const id = match[2].trim().toUpperCase();
    if (/^\d{4}$/.test(id)) return `ADR#${id}`;
    if (/^ADR-\d{4}$/.test(id)) return `ADR#${id.slice(4)}`;
  }
  if (artifact === 'RECORD') return `RECORD#${match[2].trim().toUpperCase()}`;
  if (artifact === 'CHANGE') return `CHANGE#${match[2].trim().toUpperCase()}`;
  return `${artifact}#${match[2].trim()}`;
}

export function normalizeSource(value) {
  return String(value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map(normalizeOneSource)
    .join(',');
}

export function assertMaxLength(value, field, max) {
  const text = String(value ?? '');
  if (text.length > max) {
    throw new UsageError(`--${field} is ${text.length} characters; the limit is ${max}`);
  }
  return text;
}

export function overlaps(a, b) {
  return covers(a, b) || covers(b, a);
}

export function parseActor(value) {
  const raw = String(value ?? '').trim();
  if (!raw) throw new UsageError('an actor is required (for example human:alice or executor:worker-1)');
  const index = raw.indexOf(':');
  if (index < 0) {
    if (!ROLES.includes(raw)) {
      throw new UsageError(`actor '${raw}' must be <role>:<name> or one of: ${ROLES.join(', ')}`);
    }
    return { role: raw, name: raw, raw };
  }
  const role = raw.slice(0, index).trim();
  const name = raw.slice(index + 1).trim();
  if (!ROLES.includes(role)) {
    throw new UsageError(`unknown role '${role}' (choose: ${ROLES.join(', ')})`);
  }
  if (!name) throw new UsageError(`actor '${raw}' has no name after the colon`);
  return { role, name, raw };
}

function isNonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function hasListItem(text) {
  return /^\s*[-*]\s+\S/m.test(String(text ?? ''));
}

export function hasMermaid(text) {
  return /```mermaid\b/.test(String(text ?? ''));
}

function toPosix(file) {
  return file.split(path.sep).join('/');
}
