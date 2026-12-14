import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The `task finish` bug of 0.9.41-0.9.56 was pure wiring: the CLI called the
// library without the parameter the library required. Every library test passed
// because none of them went through the CLI. This suite therefore drives every
// write command through the CLI and asserts the command actually succeeded.
const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

function runner(dir) {
  return async function run(args) {
    try {
      const { stdout, stderr } = await execFileAsync(process.execPath, [bin, ...args, '--dir', dir], {
        maxBuffer: 32 * 1024 * 1024
      });
      return { code: 0, stdout, stderr };
    } catch (error) {
      return { code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
    }
  };
}

test('every write command works through the CLI end to end', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-wiring-'));
  const run = runner(dir);
  try {
    assert.equal((await run(['init', dir, '--name', 'wiring'])).code, 0);

    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
      ['G3', 'human:alice'], ['G4', 'coordinator:kim']
    ]) {
      const approved = await run(['gate', gate, '--approve', '--by', by]);
      assert.equal(approved.code, 0, `${gate}: ${approved.stderr}`);
    }

    const added = await run([
      'task', 'add', '--title', 'Wire it', '--scope', 'scripts/w', '--acceptance', 'wired',
      '--verification', 'true', '--by', 'coordinator:kim'
    ]);
    assert.equal(added.code, 0, added.stderr);

    const edited = await run(['task', 'edit', 'T-002', '--title', 'Wire it well', '--by', 'architect:ann']);
    assert.equal(edited.code, 0, edited.stderr);

    const claimed = await run(['task', 'claim', 'T-002', '--by', 'executor:w1']);
    assert.equal(claimed.code, 0, claimed.stderr);

    const gap = await run(['record', 'add', '--kind', 'gap', '--text', 'left open', '--from', 'T-002', '--by', 'executor:w1']);
    assert.equal(gap.code, 0, gap.stderr);

    const finished = await run([
      'task', 'finish', 'T-002', '--run', 'true', '--disposition', 'clear',
      '--report', 'done through the CLI', '--by', 'executor:w1'
    ]);
    assert.equal(finished.code, 0, finished.stderr);
    assert.match(finished.stdout, /report RP-001/);

    const reports = await run(['task', 'reports', 'T-002', '--json']);
    assert.equal(reports.code, 0, reports.stderr);
    assert.equal(JSON.parse(reports.stdout).data.length, 1);

    const reportShow = await run(['task', 'report-show', 'RP-001']);
    assert.equal(reportShow.code, 0, reportShow.stderr);
    assert.match(reportShow.stdout, /done through the CLI/);

    const asked = await run(['task', 'ask', 'T-002', '--question', 'which way?', '--by', 'coordinator:kim']);
    assert.equal(asked.code, 0, asked.stderr);
    const decisionId = JSON.parse((await run(['record', 'list', '--kind', 'decision', '--status', 'open', '--json'])).stdout).data[0].id;

    const answered = await run([
      'task', 'answer', decisionId, '--decision', 'this way', '--follow-up', 'none', '--by', 'human:alice'
    ]);
    assert.equal(answered.code, 0, answered.stderr);

    const resolvedGap = JSON.parse((await run(['record', 'list', '--kind', 'gap', '--json'])).stdout).data[0];
    const recordResolve = await run([
      'record', 'resolve', resolvedGap.id, '--resolution', 'closed', '--follow-up', 'none', '--by', 'human:alice'
    ]);
    assert.equal(recordResolve.code, 0, recordResolve.stderr);

    const evidence = await run([
      'evidence', 'add', '--task', 'T-001', '--kind', 'test', '--uri', 'manual', '--verdict', 'pass', '--by', 'executor:w1'
    ]);
    assert.equal(evidence.code, 0, evidence.stderr);

    const claimedAgain = await run(['task', 'claim', 'T-001', '--by', 'executor:w1']);
    assert.equal(claimedAgain.code, 0, claimedAgain.stderr);
    const released = await run(['lease', 'release', 'T-001', '--by', 'executor:w1']);
    assert.equal(released.code, 0, released.stderr);

    const stats = await run(['board', 'stats', '--json']);
    assert.equal(stats.code, 0, stats.stderr);
    assert.ok(JSON.parse(stats.stdout).data.bytes > 0);

    const search = await run(['search', 'left open', '--json']);
    assert.equal(search.code, 0, search.stderr);

    const coverage = await run(['plan', 'coverage', '--json']);
    assert.equal(coverage.code, 0, coverage.stderr);

    const skills = await run(['skill', 'sync', '--force']);
    assert.equal(skills.code, 0, skills.stderr);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
