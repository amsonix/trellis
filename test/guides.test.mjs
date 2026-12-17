import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initProject, syncSkill } from '../src/core/project.mjs';
import { doctor } from '../src/core/doctor.mjs';
import { loadState } from '../src/core/store.mjs';
import { runCli } from './cli-inproc.mjs';

test('init installs the G0-G7 guides, tracks their hashes, and recommends the G0 guide', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-guides-'));
  try {
    const init = await runCli(['init', dir, '--name', 'guidecheck']);
    assert.equal(init.code, 0, init.stderr);
    const state = await loadState(dir);
    assert.equal(state.skill.files.length, 13);
    const guides = state.skill.files.filter((file) => file.path.includes('/references/'));
    assert.equal(guides.length, 8);
    for (const reference of guides) {
      assert.match(reference.sha256, /^[0-9a-f]{64}$/);
      assert.ok((await readFile(path.join(dir, reference.path), 'utf8')).length > 500);
    }
    const guide = await runCli(['guide', 'G1', '--json']);
    assert.equal(guide.code, 0, guide.stderr);
    const data = JSON.parse(guide.stdout).data;
    assert.equal(data.gate, 'G1');
    assert.match(data.text, /# G1 Research guide/);
    const alias = await runCli(['guide', 'RESEARCH', '--json']);
    assert.equal(JSON.parse(alias.stdout).data.id, 'g1-research');
    const list = await runCli(['guide', '--json']);
    assert.equal(JSON.parse(list.stdout).data.guides.length, 8);

    const brief = JSON.parse((await runCli(['brief', '--dir', dir, '--json'])).stdout).data;
    assert.equal(brief.guide.gate, 'G0');
    assert.ok(brief.read.includes(brief.guide.path));
    assert.ok(brief.read.includes('.trellis/PROJECT.md'));

    const check = await doctor(dir);
    assert.ok(check.checks.some((item) => item.code === 'SKILL_FILE_OK' && item.severity === 'pass'));
    assert.equal(check.checks.some((item) => item.code === 'SKILL_FILE_MISSING'), false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('doctor reports guide drift/missing and skill sync --force repairs them', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-guides-'));
  try {
    await initProject({ dir, name: 'guidedrift', profile: 'generic' });
    const guidePath = path.join(dir, '.agents/skills/trellis/references/g1-research.md');
    await writeFile(guidePath, 'custom guide edit\n');
    let checks = (await doctor(dir)).checks;
    assert.ok(checks.some((item) => item.code === 'SKILL_FILE_DRIFT' && item.severity === 'warn'));
    await assert.rejects(() => syncSkill(dir), (error) => error.code === 'SKILL_EXISTS');
    await syncSkill(dir, { force: true });
    checks = (await doctor(dir)).checks;
    assert.ok(checks.some((item) => item.code === 'SKILL_FILE_OK'));

    await rm(guidePath);
    checks = (await doctor(dir)).checks;
    assert.ok(checks.some((item) => item.code === 'SKILL_FILE_MISSING' && item.severity === 'warn'));
    await syncSkill(dir, { force: true });
    assert.match(await readFile(guidePath, 'utf8'), /^# G1 Research guide/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('unknown guide topics are usage errors', async () => {
  const result = await runCli(['guide', 'no-such-guide']);
  assert.equal(result.code, 2);
  assert.match(result.stderr, /unknown guide/);
});
