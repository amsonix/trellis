import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initProject } from '../src/core/project.mjs';
import { approveGate } from '../src/core/gates.mjs';
import { addRecord } from '../src/core/records.mjs';
import { clearTaskCache } from '../src/core/tasks.mjs';

// Keep the large-board `status` snapshot small: task candidates belong only to
// `next`, not duplicated inside `status.next`.
const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

async function run(dir, args) {
  const { stdout } = await execFileAsync(process.execPath, [bin, ...args, '--dir', dir], {
    maxBuffer: 64 * 1024 * 1024
  });
  return { bytes: Buffer.byteLength(stdout), data: JSON.parse(stdout).data };
}

test('status and next stay inside a payload budget on a large board', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-bounds-'));
  try {
    await initProject({ dir, name: 'bounds', profile: 'generic' });
    const file = path.join(dir, '.trellis/docs/TASKS.md');
    const text = await readFile(file, 'utf8');
    // Realistic row width: the previous fixture used ~193-byte rows while the
    // real board averages 3,213, so the budget passed only on a toy board.
    const rows = [];
    const pad = (text, length) => text.padEnd(length, 'x');
    for (let i = 2; i <= 1400; i += 1) {
      rows.push(
        `| T-${String(i).padStart(3, '0')} | M0 | ${pad(`Task ${i} `, 500)} | executor | bench/t${i} | - | ` +
          `${pad('acceptance text ', 900)} | ${pad('verification text ', 900)} | todo | medium | 2026-01-01 | - | ROADMAP#M0/exit-1 |`
      );
    }
    await writeFile(file, `${text}${rows.join('\n')}\n`);
    clearTaskCache();

    for (let i = 0; i < 200; i += 1) {
      await addRecord(dir, {
        kind: 'gap', text: `open gap ${i} on T-001 ${'x'.repeat(1500)}`, fromTask: 'T-001', by: 'executor:w1'
      });
    }
    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
      ['G3', 'human:alice'], ['G4', 'coordinator:kim']
    ]) await approveGate(dir, gate, { by });

    const status = await run(dir, ['status', '--json']);
    // Baseline was 31,976 B; status no longer duplicates the next task cards.
    assert.ok(status.bytes < 24 * 1024, `status --json was ${status.bytes} bytes`);
    assert.ok(status.data.attention.length <= 50, `attention had ${status.data.attention.length}`);
    assert.ok(status.data.attentionTotal > 50, 'attentionTotal must report the real count');
    assert.equal(status.data.attentionTruncated, true);
    assert.equal(status.data.next.kind, 'tasks');
    assert.equal(status.data.next.tasksTotal, 1400);
    assert.equal('tasks' in status.data.next, false, 'status must not duplicate next candidate cards');
    assert.equal('candidateCount' in status.data.next, false, 'status is not a candidate-selection surface');

    const next = await run(dir, ['next', '--json']);
    assert.ok(next.bytes < 24 * 1024, `next --json was ${next.bytes} bytes`);
    assert.ok(next.data.tasks.length <= 10, `next returned ${next.data.tasks.length} tasks`);
    assert.equal(next.data.truncated, true);
    assert.ok(next.data.tasksTotal > 10);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
