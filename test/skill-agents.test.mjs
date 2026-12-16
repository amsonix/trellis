import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initProject, syncSkill } from '../src/core/project.mjs';
import { doctor } from '../src/core/doctor.mjs';
import { runCli } from './cli-inproc.mjs';

test('init and skill sync track the skill hash, and doctor reports drift', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-skill-'));
  try {
    await initProject({ dir, name: 'skill', profile: 'generic' });
    let result = await doctor(dir);
    assert.ok(result.checks.some((check) => check.code === 'SKILL_OK'), 'healthy skill is tracked');

    await writeFile(path.join(dir, '.agents/skills/trellis/SKILL.md'), 'hand-edited skill\n');
    result = await doctor(dir);
    assert.ok(result.checks.some((check) => check.code === 'SKILL_DRIFT' && check.severity === 'warn'));
    await syncSkill(dir, { force: true });
    result = await doctor(dir);
    assert.ok(result.checks.some((check) => check.code === 'SKILL_OK'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('init --agents-md writes a managed pointer and sync preserves user content', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-agents-'));
  try {
    let result = await runCli(['init', dir, '--name', 'agents', '--agents-md']);
    assert.equal(result.code, 0, result.stderr);
    const file = path.join(dir, 'AGENTS.md');
    let text = await readFile(file, 'utf8');
    assert.match(text, /<!-- trellis:begin -->/);
    assert.match(text, /trellis next/);

    const userText = `# Team rules\n\n${text}`;
    await writeFile(file, userText);
    result = await runCli(['skill', 'sync', '--agents-md', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    text = await readFile(file, 'utf8');
    assert.ok(text.startsWith('# Team rules'));
    assert.equal(text.match(/<!-- trellis:begin -->/g).length, 1, 'pointer is not duplicated');
    const again = await runCli(['skill', 'sync', '--agents-md', '--dir', dir]);
    assert.equal(again.code, 0, again.stderr);
    assert.equal(await readFile(file, 'utf8'), text);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


test('doctor reports an unreadable skill as a failing check', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-skill-'));
  try {
    await initProject({ dir, name: 'skill', profile: 'generic' });
    const file = path.join(dir, '.agents/skills/trellis/SKILL.md');
    await rm(file);
    await mkdir(file);
    const result = await doctor(dir);
    assert.ok(result.checks.some((check) => check.code === 'SKILL_UNREADABLE' && check.severity === 'fail'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('init creates the AGENTS pointer by default only when the file is absent', async () => {
  const fresh = await mkdtemp(path.join(os.tmpdir(), 'pp-agents-'));
  const existing = await mkdtemp(path.join(os.tmpdir(), 'pp-agents-'));
  try {
    let result = await runCli(['init', fresh, '--name', 'agents-default']);
    assert.equal(result.code, 0, result.stderr);
    assert.match(await readFile(path.join(fresh, 'AGENTS.md'), 'utf8'), /trellis next/);

    await writeFile(path.join(existing, 'AGENTS.md'), '# Hand-written team rules\n');
    result = await runCli(['init', existing, '--name', 'agents-existing']);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(await readFile(path.join(existing, 'AGENTS.md'), 'utf8'), '# Hand-written team rules\n');

    result = await runCli(['skill', 'sync', '--agents-md', '--dir', existing]);
    assert.equal(result.code, 0, result.stderr);
    const text = await readFile(path.join(existing, 'AGENTS.md'), 'utf8');
    assert.ok(text.startsWith('# Hand-written team rules'));
    assert.match(text, /trellis next/);
  } finally {
    await rm(fresh, { recursive: true, force: true });
    await rm(existing, { recursive: true, force: true });
  }
});
