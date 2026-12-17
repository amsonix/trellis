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
    const companions = state.skill.files.filter((item) => !item.path.includes('/references/'));
    assert.equal(companions.length, 5);
    assert.deepEqual(companions.map((item) => item.path), [
      '.agents/skills/trellis-research/SKILL.md',
      '.agents/skills/trellis-inquiry/SKILL.md',
      '.agents/skills/trellis-domain/SKILL.md',
      '.agents/skills/trellis-review/SKILL.md',
      '.agents/skills/trellis-debug/SKILL.md'
    ]);
    for (const companion of companions) assert.match(companion.sha256, /^[0-9a-f]{64}$/);
    for (const [name, marker] of [
      ['trellis-inquiry', /PROJECT\.md/],
      ['trellis-domain', /GLOSSARY\.md/],
      ['trellis-review', /two axes/i],
      ['trellis-debug', /red-capable/i]
    ]) {
      const file = path.join(dir, `.agents/skills/${name}/SKILL.md`);
      assert.match(await readFile(file, 'utf8'), marker);
    }
    const checks = (await doctor(dir)).checks;
    assert.ok(checks.some((check) => check.code === 'SKILL_FILE_OK' && check.severity === 'pass'));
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
    assert.ok(checks.some((check) => check.code === 'SKILL_FILE_DRIFT' && check.severity === 'warn'));
    await assert.rejects(() => syncSkill(dir), (error) => error.code === 'SKILL_EXISTS');
    await syncSkill(dir, { force: true });
    assert.equal(await readFile(file, 'utf8'), original);
    checks = (await doctor(dir)).checks;
    assert.ok(checks.some((check) => check.code === 'SKILL_FILE_OK'));

    await rm(file);
    checks = (await doctor(dir)).checks;
    assert.ok(checks.some((check) => check.code === 'SKILL_FILE_MISSING' && check.severity === 'warn'));
    await syncSkill(dir, { force: true });
    assert.equal(await readFile(file, 'utf8'), original);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('projects with old split skill metadata get SKILL_FILE_UNTRACKED until synced', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-research-skill-'));
  try {
    await initProject({ dir, name: 'research-skill', profile: 'generic' });
    const state = await loadState(dir);
    state.skill.references = state.skill.files.filter((file) => file.path.includes('/references/'));
    state.skill.companions = state.skill.files.filter((file) => !file.path.includes('/references/'));
    delete state.skill.files;
    await saveState(dir, state);
    const checks = (await doctor(dir)).checks;
    assert.ok(checks.some((check) => check.code === 'SKILL_FILE_UNTRACKED' && check.severity === 'warn'));
    await syncSkill(dir, { force: true });
    const repaired = await loadState(dir);
    assert.equal(repaired.skill.files.length, 13);
    assert.equal(repaired.skill.references, undefined);
    assert.equal(repaired.skill.companions, undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('companion skills stay thin routers and point at the gate guide', async () => {
  const companions = ['trellis-research', 'trellis-inquiry', 'trellis-domain', 'trellis-review', 'trellis-debug'];
  for (const name of companions) {
    const text = await readFile(new URL(`../skills/${name}/SKILL.md`, import.meta.url), 'utf8');
    assert.ok(text.length < 2000, `${name} is a method essay again (${text.length} bytes)`);
    assert.match(text, /trellis guide/, `${name} must point at the guide`);
    assert.match(text, /never|Never/, `${name} must keep the no-self-approval rule`);
  }
  const main = await readFile(new URL('../skills/trellis/SKILL.md', import.meta.url), 'utf8');
  assert.ok(main.length < 17500, `main skill is growing again (${main.length} bytes)`);
  assert.match(main, /trellis help <command>/);
});
