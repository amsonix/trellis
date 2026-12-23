import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initProject, runChecks, syncSkill } from '../src/core/project.mjs';
import { addTask } from '../src/core/mutations.mjs';
import { approveGate } from '../src/core/gates.mjs';
import { doctor } from '../src/core/doctor.mjs';
import { scaffoldDoc } from '../src/core/docs.mjs';

const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

async function blank() {
  return mkdtemp(path.join(os.tmpdir(), 'trellis-minimal-'));
}

test('init --minimal writes the required artifacts and defers the rest', async () => {
  const dir = await blank();
  try {
    const data = await initProject({ dir, name: 'minimal', profile: 'generic', minimal: true });
    for (const file of [
      '.trellis/PROJECT.md',
      '.trellis/docs/ARCHITECTURE.md',
      '.trellis/docs/ROADMAP.md',
      '.trellis/docs/TASKS.md',
      '.trellis/docs/VERIFICATION.md',
      '.trellis/README.md',
      '.agents/skills/trellis/SKILL.md',
      'AGENTS.md'
    ]) {
      assert.ok(data.created.includes(file), `minimal init did not create ${file}`);
    }
    for (const file of [
      '.trellis/docs/RESEARCH.md',
      '.trellis/docs/OPERATIONS.md',
      '.trellis/docs/GLOSSARY.md',
      '.trellis/docs/INVARIANTS.md',
      '.agents/skills/trellis/references/g0-project.md',
      '.agents/skills/trellis-research/SKILL.md'
    ]) {
      assert.ok(!data.created.includes(file), `minimal init created ${file}`);
      assert.ok(data.deferred.includes(file), `minimal init did not defer ${file}`);
    }
    assert.ok(!data.created.some((file) => file.startsWith('.trellis/docs/adr/')));
    assert.equal(data.minimal, true);
    assert.deepEqual(data.gates, ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a minimal project still checks: only the deferred optional artifacts warn', async () => {
  const dir = await blank();
  try {
    await initProject({ dir, name: 'minimal', profile: 'generic', minimal: true });
    const result = await runChecks(dir);
    const blocking = result.checks.filter((check) => check.severity === 'fail' || check.severity === 'unavailable');
    assert.deepEqual(blocking, []);
    const research = result.checks.find((check) => check.code === 'ARTIFACT_MISSING' && check.artifact === 'RESEARCH');
    assert.ok(research, 'the deferred RESEARCH artifact must be reported');
    assert.equal(research.severity, 'warn');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the profile still decides which artifacts are required', async () => {
  const dir = await blank();
  try {
    const data = await initProject({ dir, name: 'web', profile: 'web-app', minimal: true });
    assert.ok(data.created.includes('.trellis/docs/OPERATIONS.md'), 'web-app requires OPERATIONS');
    assert.ok(!data.created.includes('.trellis/docs/RESEARCH.md'), 'web-app RESEARCH is optional');
    assert.ok(data.deferred.includes('.trellis/docs/RESEARCH.md'));
    assert.deepEqual(data.gates, ['G0', 'G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('minimal init cannot bypass the gated board', async () => {
  const dir = await blank();
  try {
    await initProject({ dir, name: 'minimal', profile: 'generic', minimal: true, emptyTasks: true });
    await assert.rejects(
      () => addTask(dir, {
        title: 'too early', scope: 'src/a', acceptance: 'a', verification: 'manual', by: 'coordinator:kim'
      }),
      (error) => error.code === 'TASK_BEFORE_PLAN'
    );
    await approveGate(dir, 'G0', { by: 'human:alice' });
    // G1 still requires RESEARCH, even though minimal deferred the file.
    await assert.rejects(
      () => approveGate(dir, 'G1', { by: 'architect:ann' }),
      (error) => error.code === 'GATE_BLOCKED' &&
        (error.details?.checks ?? []).some((check) => check.code === 'RESEARCH_REQUIRED_OR_WAIVE')
    );
    await scaffoldDoc(dir, 'RESEARCH', { by: 'architect:ann' });
    await approveGate(dir, 'G1', { by: 'architect:ann' });
    await approveGate(dir, 'G2', { by: 'architect:ann' });
    const { task } = await addTask(dir, {
      title: 'planned task', scope: 'src/a', acceptance: 'a', verification: 'manual', by: 'architect:ann'
    });
    assert.equal(task.id, 'T-001');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('skill sync --force installs the deferred guides and companion skills', async () => {
  const dir = await blank();
  try {
    await initProject({ dir, name: 'minimal', profile: 'generic', minimal: true });
    const before = await doctor(dir);
    assert.ok(before.checks.some((check) => check.code === 'SKILL_FILE_UNTRACKED'));

    await syncSkill(dir, { force: true });
    const after = await doctor(dir);
    assert.ok(after.checks.some((check) => check.code === 'SKILL_FILE_OK'), 'doctor still reports missing skill files');
    assert.ok(!after.checks.some((check) => check.code === 'SKILL_FILE_MISSING'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the CLI exposes init --minimal and its deferred list', async () => {
  const dir = await blank();
  try {
    const { stdout } = await execFileAsync(process.execPath, [bin, 'init', dir, '--minimal', '--json']);
    const envelope = JSON.parse(stdout);
    assert.equal(envelope.ok, true);
    assert.equal(envelope.data.minimal, true);
    assert.ok(envelope.data.deferred.length > 0);
    assert.ok(envelope.data.gates.includes('G0'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
