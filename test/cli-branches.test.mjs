import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initProject } from '../src/core/project.mjs';
import { approveGate } from '../src/core/gates.mjs';
import { claimTask } from '../src/core/mutations.mjs';
import { addRecord, resolveRecord } from '../src/core/records.mjs';
import { addTask } from '../src/core/mutations.mjs';

// Round 8 left validation and guard branches uncovered.
const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

async function cli(dir, args) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [bin, ...args, '--dir', dir], {
      maxBuffer: 64 * 1024 * 1024
    });
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
  }
}

function cliWithStdin(dir, args, input) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [bin, ...args, '--dir', dir]);
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(input);
  });
}

async function admitted(dir) {
  await initProject({ dir, name: 'branches', profile: 'generic' });
  for (const [gate, by] of [
    ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
    ['G3', 'human:alice'], ['G4', 'coordinator:kim']
  ]) await approveGate(dir, gate, { by });
}

test('task add --from rejects bad JSON from stdin', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-branch-'));
  try {
    await initProject({ dir, name: 'branches', profile: 'generic' });
    const result = await cliWithStdin(dir, ['task', 'add', '--from', '-', '--by', 'coordinator:kim'], 'not json');
    assert.equal(result.code, 2);
    assert.match(result.stderr, /cannot read task JSON/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('derive, verify and guard report their missing arguments', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-branch-'));
  try {
    await initProject({ dir, name: 'branches', profile: 'generic' });
    const cases = [
      [['task', 'derive'], 'task derive needs a source task id'],
      [['task', 'derive', 'T-001'], 'task derive needs --title'],
      [['verify'], 'verify needs a task id'],
      [['guard', 'commit'], 'guard commit needs --task'],
      [['guard', 'commit', '--task', 'T-001'], 'guard commit needs --staged'],
      [['guard', 'commit', '--task', 'T-001', '--paths', ''], 'guard commit needs --staged'],
      [['compact', '--archive-retracted', '-1'], '--archive-retracted needs a positive number'],
      [['compact', '--logs-keep', '0'], '--logs-keep needs a positive number of days']
    ];
    for (const [args, message] of cases) {
      const result = await cli(dir, args);
      assert.equal(result.code, 2, `${args.join(' ')} -> ${result.code}: ${result.stderr}`);
      assert.match(result.stderr, new RegExp(message), args.join(' '));
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('claim prints its work package, and --dry-run prints the lease', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-branch-'));
  try {
    await admitted(dir);
    const dry = await cli(dir, ['task', 'claim', 'T-001', '--by', 'executor:w1', '--dry-run']);
    assert.match(dry.stdout, /would claim T-001/);
    const claimed = await cli(dir, ['task', 'claim', 'T-001', '--by', 'executor:w1']);
    assert.match(claimed.stdout, /claimed T-001; lease/);
    assert.match(claimed.stdout, /acceptance:/);
    assert.match(claimed.stdout, /finish: trellis task finish/);

    await addRecord(dir, { kind: 'gap', text: 'watch this', fromTask: 'T-001', by: 'executor:w1' });
    const second = await cli(dir, ['task', 'claim', 'T-002', '--by', 'executor:w1']);
    assert.notEqual(second.code, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('guard commit prints block and observe outcomes; verify prints its checks', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-branch-'));
  try {
    await admitted(dir);
    await claimTask(dir, 'T-001', { by: 'executor:w1' });
    const outside = await cli(dir, ['guard', 'commit', '--task', 'T-001', '--paths', 'docs/elsewhere.md']);
    assert.equal(outside.code, 3);
    assert.match(outside.stdout, /BLOCK \[/);

    const observed = await cli(dir, ['guard', 'commit', '--task', 'T-001', '--paths', 'docs/elsewhere.md', '--observe']);
    assert.equal(observed.code, 0);
    assert.match(observed.stdout, /WOULD-BLOCK/);
    assert.match(observed.stdout, /observe mode/);

    const covered = await cli(dir, ['guard', 'commit', '--task', 'T-001', '--paths', 'src/inside.mjs']);
    assert.match(covered.stdout, /covers all 1 staged path/);

    const verify = await cli(dir, ['verify', 'T-001']);
    assert.notEqual(verify.code, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('brief prints blocking checks', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-branch-'));
  try {
    await initProject({ dir, name: 'branches', profile: 'generic' });
    const file = path.join(dir, '.trellis/PROJECT.md');
    const text = await readFile(file, 'utf8');
    await writeFile(file, text.replace(/(## Problem\s*\n)([\s\S]*?)(?=\n## )/, '$1\n'));
    const brief = await cli(dir, ['brief']);
    assert.match(brief.stdout, /FAIL SECTION_EMPTY/);
    assert.match(brief.stdout, /Checks: \d+ pass/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('claim prints open and settled records and archived reports', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-branch-'));
  try {
    await admitted(dir);
    await addRecord(dir, { kind: 'gap', text: 'watch', fromTask: 'T-001', by: 'executor:w1' });
    await addRecord(dir, { kind: 'decision', text: 'which?', fromTask: 'T-001', by: 'executor:w1' });
    await resolveRecord(dir, 'R-002', { resolution: 'that way', by: 'human:alice', followUp: 'none' });
    await cli(dir, ['task', 'report-save', 'T-001', '--text', 'earlier', '--by', 'executor:w1']);
    const claimed = await cli(dir, ['task', 'claim', 'T-001', '--by', 'executor:w1']);
    assert.match(claimed.stdout, /open R-001 \[gap\] watch/);
    assert.match(claimed.stdout, /settled R-002: that way/);
    assert.match(claimed.stdout, /reports: 1 archived/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('task show prints parent and children, and --ready filters', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-branch-'));
  try {
    await admitted(dir);
    await addTask(dir, { title: 'Child', scope: 'src/child', acceptance: 'a', verification: 'true', parent: 'T-001', by: 'coordinator:kim' });
    const parent = await cli(dir, ['task', 'show', 'T-001', '--context']);
    assert.match(parent.stdout, /children: T-002:todo/);
    const child = await cli(dir, ['task', 'show', 'T-002', '--context']);
    assert.match(child.stdout, /parent task: T-001/);

    await claimTask(dir, 'T-002', { by: 'executor:w1' });
    const ready = await cli(dir, ['task', 'list', '--ready']);
    assert.match(ready.stdout, /T-001/);
    assert.ok(!/^T-002/m.test(ready.stdout), ready.stdout);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('guard commit --staged needs a git repository', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-branch-'));
  try {
    await initProject({ dir, name: 'branches', profile: 'generic' });
    const result = await cli(dir, ['guard', 'commit', '--task', 'T-001', '--staged']);
    assert.equal(result.code, 4);
    assert.match(result.stderr, /cannot read staged paths with git/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
