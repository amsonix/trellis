/**
 * Fold evidence shards and rotate the audit stream.
 *
 * v3 stores one append-only shard per task. Compaction folds each shard to one
 * `add` line per record (retraction state included) and can move old retracted
 * records to evidence/archive.
 */
import path from 'node:path';
import { compactBoard } from './board.mjs';
import {
  EVIDENCE_ARCHIVE_DIR,
  EVIDENCE_DIR,
  evidenceArchivePath,
  evidenceDirPath,
  evidencePreview,
  foldEvidence,
  migrateLegacyEvidence,
  readEvidenceEvents
} from './evidence.mjs';
import { AUDIT_FILE, STATE_DIR } from './constants.mjs';
import { appendText, ensureDir, listDirStrict, readText, removeFile, renameWithRetry, statIfExists, writeText } from './util.mjs';

const DEFAULT_AUDIT_BYTES = 5 * 1024 * 1024;

async function readSize(file) {
  try {
    const text = await readText(file);
    return { lines: text.split('\n').filter(Boolean).length, bytes: Buffer.byteLength(text) };
  } catch (error) {
    if (error.code === 'ENOENT') return { lines: 0, bytes: 0 };
    throw error;
  }
}

async function shardFiles(root) {
  const names = await listDirStrict(evidenceDirPath(root));
  return names
    .filter((name) => name.endsWith('.jsonl'))
    .map((name) => path.join(evidenceDirPath(root), name))
    .sort();
}

async function writeShardFile(file, records) {
  await ensureDir(path.dirname(file));
  const text = records.length > 0 ? `${records.map((record) => JSON.stringify({ type: 'add', ...record })).join('\n')}\n` : '';
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  await writeText(tmp, text);
  await renameWithRetry(tmp, file);
}

async function compactEvidence(root, { dryRun = false, archiveRetractedDays = 0, redactWorktrees } = {}) {
  const selected = Array.isArray(redactWorktrees) ? new Set(redactWorktrees) : null;
  const redactedWorktrees = [];
  if (!dryRun) await migrateLegacyEvidence(root);

  const files = await shardFiles(root);
  let beforeLines = 0;
  let beforeBytes = 0;
  const groups = new Map();
  for (const file of files) {
    const text = await readText(file);
    beforeLines += text.split('\n').filter(Boolean).length;
    beforeBytes += Buffer.byteLength(text);
    if (!dryRun) {
      const taskId = path.basename(file, '.jsonl');
      groups.set(taskId, foldEvidence(await readEvidenceEvents(root, { taskId })));
    }
  }
  // Preview must not migrate legacy logs as a side effect of reading a shard.
  if (dryRun) {
    for (const record of await evidencePreview(root).list()) {
      if (!groups.has(record.taskId)) groups.set(record.taskId, []);
      groups.get(record.taskId).push(record);
    }
  }

  const cutoff = archiveRetractedDays > 0 ? Date.now() - archiveRetractedDays * 86_400_000 : null;
  const archived = [];
  const kept = [];
  for (const [taskId, records] of groups) {
    // Only explicitly selected, unsigned entries. Never infer the old checkout
    // from today's directory, which may be a different clone or worktree.
    if (selected) {
      for (const record of records) {
        if (!selected.has(record.id) || record.proof || typeof record.worktree !== 'string') continue;
        if (!path.win32.isAbsolute(record.worktree) && !path.posix.isAbsolute(record.worktree)) continue;
        record.worktree = null;
        redactedWorktrees.push(record.id);
      }
    }
    const old = cutoff ? records.filter((record) => record.retracted && Date.parse(record.producedAt) < cutoff) : [];
    const active = cutoff ? records.filter((record) => !old.includes(record)) : records;
    archived.push(...old.map((record) => ({ taskId, record })));
    kept.push({ taskId, records: active });
  }

  const afterLines = kept.reduce((sum, item) => sum + item.records.length, 0);
  const textLines = kept.map((item) => `${item.records.map((record) => JSON.stringify({ type: 'add', ...record })).join('\n')}${item.records.length ? '\n' : ''}`).join('');
  const after = { lines: afterLines, bytes: Buffer.byteLength(textLines) };

  if (!dryRun) {
    for (const { taskId, record } of archived) {
      const file = path.join(evidenceArchivePath(root), `${taskId}.jsonl`);
      await appendText(file, `${JSON.stringify({ type: 'add', ...record })}\n`);
    }
    for (const { taskId, records } of kept) {
      await writeShardFile(path.join(evidenceDirPath(root), `${taskId}.jsonl`), records);
    }
  }

  return {
    file: EVIDENCE_DIR,
    before: { lines: beforeLines, bytes: beforeBytes },
    after,
    archived: archived.length,
    archive: archived.length > 0 ? EVIDENCE_ARCHIVE_DIR : null,
    ...(selected ? { redactedWorktrees } : {}),
    dryRun
  };
}

async function rotateAudit(root, { maxBytes = DEFAULT_AUDIT_BYTES, dryRun = false } = {}) {
  const file = path.join(root, STATE_DIR, AUDIT_FILE);
  const stat = await statIfExists(file);
  if (!stat || stat.size <= maxBytes) return null;
  const name = `audit-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`;
  const target = path.join(root, STATE_DIR, name);
  if (!dryRun) await renameWithRetry(file, target);
  return { from: `${STATE_DIR}/${AUDIT_FILE}`, to: `${STATE_DIR}/${name}`, bytes: stat.size, dryRun };
}

export async function compactLogs(root, { days = 30, dryRun = false } = {}) {
  const dir = path.join(root, STATE_DIR, 'logs');
  const names = (await listDirStrict(dir)).filter((name) => name.endsWith('.log'));
  const events = await readEvidenceEvents(root);
  const referenced = new Set(events.filter((event) => event.type === 'add').map((event) => event.uri));
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const removed = [];
  let kept = 0;
  for (const name of names) {
    const rel = path.posix.join(STATE_DIR, 'logs', name);
    const stat = await statIfExists(path.join(dir, name));
    if (!stat) continue;
    if (referenced.has(rel) || stat.mtimeMs >= cutoff) {
      kept += 1;
      continue;
    }
    if (!dryRun) await removeFile(path.join(dir, name));
    removed.push(name);
  }
  return { removed, kept, days };
}

export async function compact(root, options = {}) {
  if (options.boardOnly) {
    const board = await compactBoard(root, { dryRun: options.dryRun });
    return { evidence: null, audit: null, logs: null, board };
  }
  const board = options.board ? await compactBoard(root, { dryRun: options.dryRun }) : null;
  const evidence = await compactEvidence(root, options);
  const audit = await rotateAudit(root, options);
  const logs = options.logsKeepDays > 0 ? await compactLogs(root, { days: options.logsKeepDays, dryRun: options.dryRun }) : null;
  return { evidence, audit, logs, board };
}
