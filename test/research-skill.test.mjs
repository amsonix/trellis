import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initProject, syncSkill } from '../src/core/project.mjs';
import { loadState, saveState } from '../src/core/store.mjs';
import { doctor } from '../src/core/doctor.mjs';

test('init installs the trellis-research skill, tracks it, and doctor reports it', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-research-skill-'));
  try {
    await initProject({ dir, name: 'research-skill', profile: 'generic' });
    const file = path.join(dir, '.agents/skills/trellis-research/SKILL.md');
    const text = await readFile(file, 'utf8');
    assert.match(text, /^---\nname: trellis-research$/m);
    assert.match(text, /RESEARCH\.md/);
    assert.match(text, /trellis guide G1/);
    const state = await loadState(dir);
    assert.equal(state.skill.companions.length, 1);
    assert.equal(state.skill.companions[0].path, '.agents/skills/trellis-research/SKILL.md');
    assert.match(state.skill.companions[0].sha256, /^[0-9a-f]{64}$/);
    const checks = (await doctor(dir)).checks;
    assert.ok(checks.some((check) => check.code === 'COMPANION_OK' && check.severity === 'pass'));
    const again = await syncSkill(dir);
    assert.equal(again.changed, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('doctor reports companion drift/missing and skill sync repairs only with force', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-research-skill-'));
  try {
    await initProject({ dir, name: 'research-skill', profile: 'generic' });
    const file = path.join(dir, '.agents/skills/trellis-research/SKILL.md');
    const original = await readFile(file, 'utf8');
    await writeFile(file, 'hand-edited\n');
    let checks = (await doctor(dir)).checks;
    assert.ok(checks.some((check) => check.code === 'COMPANION_DRIFT' && check.severity === 'warn'));
    await assert.rejects(() => syncSkill(dir), (error) => error.code === 'SKILL_EXISTS');
    await syncSkill(dir, { force: true });
    assert.equal(await readFile(file, 'utf8'), original);
    checks = (await doctor(dir)).checks;
    assert.ok(checks.some((check) => check.code === 'COMPANION_OK'));

    await rm(file);
    checks = (await doctor(dir)).checks;
    assert.ok(checks.some((check) => check.code === 'COMPANION_MISSING' && check.severity === 'warn'));
    await syncSkill(dir, { force: true });
    assert.equal(await readFile(file, 'utf8'), original);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('projects with old skill metadata get COMPANION_UNTRACKED until synced', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-research-skill-'));
  try {
    await initProject({ dir, name: 'research-skill', profile: 'generic' });
    const state = await loadState(dir);
    delete state.skill.companions;
    await saveState(dir, state);
    const checks = (await doctor(dir)).checks;
    assert.ok(checks.some((check) => check.code === 'COMPANION_UNTRACKED' && check.severity === 'warn'));
    await syncSkill(dir, { force: true });
    const repaired = await loadState(dir);
    assert.equal(repaired.skill.companions.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
