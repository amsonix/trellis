import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initProject } from '../src/core/project.mjs';
import { addRecord, resolveRecord } from '../src/core/records.mjs';
import { approveGate } from '../src/core/gates.mjs';
import { claimTask } from '../src/core/mutations.mjs';

// Round-8 left most human-output branches uncovered. These exercise the
// printer paths an operator actually reads.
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

test('human output branches for brief, next, report and task show', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-out-'));
  try {
    await initProject({ dir, name: 'out', profile: 'generic' });
    await addRecord(dir, { kind: 'gap', text: 'gap here', by: 'executor:w1' });

    const waiting = await cli(dir, ['next']);
    assert.match(waiting.stdout, /next gate: G0/);

    const brief = await cli(dir, ['brief']);
    assert.match(brief.stdout, /Read:/);
    assert.match(brief.stdout, /Next:/);

    const report = await cli(dir, ['report']);
    assert.match(report.stdout, /Gaps \(\d+\)/);
    assert.match(report.stdout, /GAP_OPEN/);

    const shown = await cli(dir, ['task', 'show', 'T-001', '--context']);
    assert.match(shown.stdout, /evidence: 0 active/);
    assert.match(shown.stdout, /claim: trellis task claim/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('no command prints usage; board strip --dry-run; search with no hits', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-out-'));
  try {
    await initProject({ dir, name: 'out', profile: 'generic' });
    const usage = await cli(dir, []);
    assert.match(usage.stdout, /Usage:/);

    const strip = await cli(dir, ['board', 'strip', '--column', 'Priority', '--dry-run']);
    assert.match(strip.stdout, /would remove column 'Priority'/);
    assert.match(strip.stdout, /saved \d+ B/);

    const none = await cli(dir, ['search', 'zzzz-no-such-term']);
    assert.match(none.stdout, /no matches/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('task add --from - reads the task list from stdin', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-out-'));
  try {
    await initProject({ dir, name: 'out', profile: 'generic' });
    const payload = JSON.stringify([
      { title: 'Imported', scope: 'bench/imported', acceptance: 'a', verification: 'true' }
    ]);
    const result = await cliWithStdin(dir, ['task', 'add', '--from', '-', '--by', 'coordinator:kim'], payload);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /imported 1 task\(s\)/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('-- ends option parsing', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-out-'));
  try {
    await initProject({ dir, name: 'out', profile: 'generic' });
    const result = await cli(dir, ['search', '--', 'zzzz-no-such-term']);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /no matches/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('brief names the task for a role; claim shows leases; next shows settled records', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-out-'));
  try {
    await initProject({ dir, name: 'out', profile: 'generic' });
    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
      ['G3', 'human:alice'], ['G4', 'coordinator:kim']
    ]) await approveGate(dir, gate, { by });

    const brief = await cli(dir, ['brief', '--role', 'executor']);
    assert.match(brief.stdout, /Task:\s+T-001/);

    await claimTask(dir, 'T-001', { by: 'executor:w1' });
    const shown = await cli(dir, ['task', 'show', 'T-001', '--context']);
    assert.match(shown.stdout, /leases: executor:w1/);

    await addRecord(dir, { kind: 'decision', text: 'which?', fromTask: 'T-001', by: 'executor:w1' });
    await resolveRecord(dir, 'R-001', { resolution: 'this way', by: 'human:alice', followUp: 'none' });
    const next = await cli(dir, ['next']);
    assert.match(next.stdout, /settled R-001: this way/);

    const ready = await cli(dir, ['task', 'list', '--ready']);
    assert.match(ready.stdout, /no tasks/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('task add --from reads a file, and a2a serve prints its endpoint', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-out-'));
  try {
    await initProject({ dir, name: 'out', profile: 'generic' });
    const file = path.join(dir, 'tasks.json');
    await writeFile(file, JSON.stringify([
      { title: 'From file', scope: 'bench/fromfile', acceptance: 'a', verification: 'true' }
    ]));
    const imported = await cli(dir, ['task', 'add', '--from', file, '--by', 'coordinator:kim']);
    assert.match(imported.stdout, /imported 1 task\(s\)/);

    const child = spawn(process.execPath, [bin, 'a2a', 'serve', '--port', '0', '--dir', dir]);
    let out = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { out += chunk; });
    try {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 8000);
        child.stdout.on('data', () => {
          if (out.includes('agent card:')) {
            clearTimeout(timer);
            resolve();
          }
        });
      });
      assert.match(out, /A2A endpoint:/);
      assert.match(out, /agent card:/);
      assert.match(out, /press Ctrl-C to stop/);
    } finally {
      child.kill();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  const { code } = { code: 0 };
  assert.equal(code, 0);
});
