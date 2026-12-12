import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, makeProject } from './helpers.mjs';

const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

test('--session stamps evidence and audit so a ledger can answer "which session"', async () => {
  const dir = await makeProject('generic');
  try {
    await execFileAsync(process.execPath, [
      bin, 'evidence', 'add', '--task', 'T-001', '--kind', 'test', '--uri', 'manual',
      '--verdict', 'pass', '--by', 'executor:a', '--session', 's-123', '--dir', dir
    ]);
    const { stdout } = await execFileAsync(process.execPath, [
      bin, 'evidence', 'list', '--task', 'T-001', '--json', '--dir', dir
    ]);
    assert.equal(JSON.parse(stdout).data.items[0].session, 's-123');

    const audit = await execFileAsync(process.execPath, [bin, 'status', '--json', '--dir', dir]);
    assert.ok(audit.stdout);
    const raw = await (await import('node:fs/promises')).readFile(path.join(dir, '.trellis/audit.jsonl'), 'utf8');
    assert.match(raw, /"session":"s-123"/);
  } finally {
    await cleanup(dir);
  }
});

test('without a session the field is null rather than absent', async () => {
  const dir = await makeProject('generic');
  try {
    await execFileAsync(process.execPath, [
      bin, 'evidence', 'add', '--task', 'T-001', '--kind', 'test', '--uri', 'manual',
      '--verdict', 'pass', '--by', 'executor:a', '--dir', dir
    ]);
    const { stdout } = await execFileAsync(process.execPath, [
      bin, 'evidence', 'list', '--task', 'T-001', '--json', '--dir', dir
    ]);
    assert.equal(JSON.parse(stdout).data.items[0].session, null);
  } finally {
    await cleanup(dir);
  }
});
