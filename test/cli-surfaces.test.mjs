import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The quality assessment found that 19 of 62 CLI surfaces had never been
// invoked in their CLI form, and that every recent P0 lived on a surface no
// test touched (`task finish`, `doc show`, `doc derive`, `task list` human
// output). This suite runs every surface once, records failures, and reports
// them together — one broken command must not hide the next.
const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

const failures = [];

async function step(dir, args, codes = [0], name = args.join(' ')) {
  const result = await run(dir, args, name);
  if (!codes.includes(result.code)) {
    failures.push({ name, code: result.code, expected: codes, stderr: result.stderr.split('\n').slice(0, 2).join(' ') });
  }
  return result;
}

const expect = step;

async function run(dir, args, name = args.join(' ')) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [bin, ...args, '--dir', dir], {
      maxBuffer: 64 * 1024 * 1024
    });
    return { code: 0, stdout, stderr, name };
  } catch (error) {
    return { code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '', name };
  }
}

test('every CLI surface answers once through the CLI', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-surfaces-'));
  failures.length = 0;
  try {
    await step(dir, ['init', dir, '--name', 'surfaces']);
    await execFileAsync('git', ['init', '-q'], { cwd: dir }).catch(() => {});

    // Read surfaces
    for (const args of [
      ['status'], ['status', '--panel'], ['next'], ['next', '--context'],
      ['brief'], ['report'], ['doctor'], ['search', 'bootstrap'],
      ['plan', 'coverage'], ['profile', 'list'], ['lease', 'status'],
      ['board', 'stats'], ['task', 'list'], ['record', 'list'],
      ['evidence', 'list'], ['doc', 'list'], ['doc', 'show', 'PROJECT'],
      ['doc', 'check', 'PROJECT'], ['adr', 'list'], ['milestone', 'list'],
      ['milestone', 'status', 'M0'], ['help'], ['help', 'task']
    ]) await step(dir, args);

    // Documents that can be scaffolded
    // Every document exists in the template, so scaffolding is a documented
    // refusal rather than a success.
    await expect(dir, ['doc', 'scaffold', 'GLOSSARY', '--by', 'architect:ann'], [3]);

    // ADRs: one per lifecycle branch
    await step(dir, ['adr', 'new', '--title', 'Use a queue', '--by', 'architect:ann']);
    await step(dir, ['adr', 'new', '--title', 'Use a log', '--by', 'architect:ann']);
    await step(dir, ['adr', 'new', '--title', 'Use polling', '--by', 'architect:ann']);
    await step(dir, ['adr', 'new', '--title', 'Use push', '--by', 'architect:ann']);
    await step(dir, ['adr', 'status', '0002']);
    await step(dir, ['adr', 'accept', '0002', '--by', 'human:alice']);
    await step(dir, ['adr', 'reject', '0003', '--by', 'human:alice']);
    await step(dir, ['adr', 'supersede', '0004', '--by', 'human:alice']);
    await step(dir, ['adr', 'set-status', '0005', 'accepted', '--by', 'human:alice']);

    // Gates
    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
      ['G3', 'human:alice'], ['G4', 'coordinator:kim']
    ]) await step(dir, ['gate', gate, '--approve', '--by', by]);

    // Tasks: add, edit, derive, claim, ask, answer, report, finish
    await step(dir, ['task', 'add', '--title', 'Second', '--scope', 'scripts/b',
      '--acceptance', 'a', '--verification', 'true', '--by', 'coordinator:kim']);
    await step(dir, ['task', 'edit', 'T-002', '--title', 'Second, revised', '--by', 'architect:ann']);
    await step(dir, ['task', 'derive', 'T-001', '--kind', 'child', '--title', 'Third',
      '--scope', 'src/third', '--acceptance', 'a', '--verification', 'true', '--by', 'coordinator:kim']);
    // A follow-up needs a parent that is in progress or done: a documented refusal.
    await expect(dir, ['task', 'derive', 'T-001', '--kind', 'follow-up', '--title', 'Fourth',
      '--scope', 'src/fourth', '--acceptance', 'a', '--verification', 'true', '--by', 'coordinator:kim'], [3]);
    await step(dir, ['task', 'claim', 'T-002', '--by', 'executor:w1']);
    await step(dir, ['scope', 'suggest', '--task', 'T-002']);
    await step(dir, ['guard', 'commit', '--task', 'T-002', '--paths', 'scripts/b/x.md']);
    await step(dir, ['task', 'ask', 'T-002', '--question', 'which way?', '--by', 'coordinator:kim']);
    const open = JSON.parse(
      (await step(dir, ['record', 'list', '--kind', 'decision', '--status', 'open', '--json'])).stdout || '{}'
    );
    const decisionId = (open.data ?? [])[0]?.id;
    assert.ok(decisionId, 'task ask must create a decision record');
    await step(dir, ['task', 'answer', decisionId, '--decision', 'this way', '--follow-up', 'none', '--by', 'human:alice']);
    await step(dir, ['record', 'add', '--kind', 'gap', '--text', 'left open', '--from', 'T-002', '--by', 'executor:w1']);
    const gap = JSON.parse(
      (await step(dir, ['record', 'list', '--kind', 'gap', '--json'])).stdout || '{}'
    ).data?.[0];
    assert.ok(gap, 'record add must create the gap');
    await step(dir, ['record', 'show', gap.id]);
    await step(dir, ['record', 'resolve', gap.id, '--resolution', 'closed', '--follow-up', 'none', '--by', 'human:alice']);
    await step(dir, ['task', 'report-save', 'T-002', '--text', 'done by hand', '--by', 'executor:w1']);
    await step(dir, ['task', 'reports', 'T-002']);
    await step(dir, ['task', 'report-show', 'RP-001']);
    await step(dir, ['task', 'finish', 'T-002', '--run', 'true', '--disposition', 'clear',
      '--report', 'finished in the matrix', '--by', 'executor:w1']);
    await step(dir, ['task', 'show', 'T-002', '--context']);

    // Evidence: add, list, retract
    await step(dir, ['evidence', 'add', '--task', 'T-003', '--kind', 'test', '--uri', 'manual',
      '--verdict', 'pass', '--by', 'executor:w1']);
    const evidence = JSON.parse(
      (await step(dir, ['evidence', 'list', '--task', 'T-003', '--json'])).stdout || '{}'
    ).data?.items?.[0];
    assert.ok(evidence, 'evidence add must create a record');
    await step(dir, ['evidence', 'retract', evidence.id, '--by', 'reviewer:rita', '--reason', 'replaced']);

    // Task recover: in_progress with no lease
    await step(dir, ['task', 'claim', 'T-003', '--by', 'executor:w1']);
    await step(dir, ['lease', 'release', 'T-003', '--by', 'executor:w1']);
    await step(dir, ['task', 'recover', 'T-003', '--by', 'human:alice', '--reason', 'lane died']);

    // Task cancel
    await step(dir, ['task', 'add', '--title', 'Doomed', '--scope', 'scripts/d',
      '--acceptance', 'a', '--verification', 'true', '--by', 'coordinator:kim']);
    const cancelled = JSON.parse((await step(dir, ['task', 'list', '--json'])).stdout || '{}').data?.tasks ?? [];
    const doomed = cancelled.find((task) => task.title === 'Doomed');
    assert.ok(doomed, 'the doomed task must exist');
    await step(dir, ['task', 'cancel', doomed.id, '--by', 'human:alice', '--reason', 'not needed']);

    // Leases
    await step(dir, ['lease', 'reap', '--by', 'human:alice', '--older-than', '1']);

    // Maintenance and export
    await step(dir, ['reindex']);
    await step(dir, ['compact', '--dry-run']);
    await step(dir, ['export', '--a2a']);
    await step(dir, ['backup', '--out', path.join(dir, 'backup')]);
    await step(dir, ['restore', '--from', path.join(dir, 'backup'), '--force']);
    await step(dir, ['skill', 'sync', '--force']);

    // Milestones need every task closed; clear the remainder first.
    for (let pass = 0; pass < 3; pass += 1) {
      for (const task of JSON.parse((await step(dir, ['task', 'list', '--json'])).stdout || '{}').data?.tasks ?? []) {
        if (!['done', 'canceled'].includes(task.status)) {
          // Best effort: a parent refuses while its child is still open, so
          // later passes pick it up. This is cleanup, not a surface test.
          await run(dir, ['task', 'cancel', task.id, '--by', 'human:alice', '--reason', 'closing the matrix']);
        }
      }
    }
    await step(dir, ['milestone', 'close', 'M0', '--by', 'human:alice', '--note', 'checked']);
    await step(dir, ['milestone', 'reopen', 'M0', '--by', 'human:alice', '--note', 'not yet']);

    assert.deepEqual(failures, [], `CLI surfaces failed:\n${JSON.stringify(failures, null, 2)}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
