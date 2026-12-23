import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initProject } from '../src/core/project.mjs';
import { cleanup } from './helpers.mjs';

const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

async function run(cwd, args, env = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [bin, ...args], {
      cwd,
      env: { ...process.env, ...env }
    });
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
  }
}

async function project(name) {
  const dir = await mkdtemp(path.join(os.tmpdir(), `pp-${name}-`));
  await initProject({ dir, name, profile: 'generic' });
  return dir;
}

test('TRELLIS_DIR supplies the project root, and explicit arguments win', async () => {
  const alpha = await project('alpha');
  const beta = await project('beta');
  const elsewhere = await mkdtemp(path.join(os.tmpdir(), 'pp-elsewhere-'));
  try {
    const fromEnv = await run(elsewhere, ['status', '--json'], { TRELLIS_DIR: alpha });
    assert.equal(fromEnv.code, 0, fromEnv.stderr);
    const envelope = JSON.parse(fromEnv.stdout);
    assert.equal(envelope.data.project.name, 'alpha');
    assert.equal(envelope.meta.defaults.dir, 'TRELLIS_DIR');

    const explicit = await run(elsewhere, ['status', '--json', '--dir', beta], { TRELLIS_DIR: alpha });
    assert.equal(explicit.code, 0, explicit.stderr);
    const explicitEnvelope = JSON.parse(explicit.stdout);
    assert.equal(explicitEnvelope.data.project.name, 'beta');
    assert.equal(explicitEnvelope.meta?.defaults?.dir, undefined);

    const positional = await run(elsewhere, ['status', beta, '--json'], { TRELLIS_DIR: alpha });
    assert.equal(positional.code, 0, positional.stderr);
    assert.equal(JSON.parse(positional.stdout).data.project.name, 'beta');
  } finally {
    await cleanup(alpha);
    await cleanup(beta);
    await cleanup(elsewhere);
  }
});

test('TRELLIS_DIR reaches commands that resolve their root themselves', async () => {
  const alpha = await project('alpha');
  const elsewhere = await mkdtemp(path.join(os.tmpdir(), 'pp-elsewhere-'));
  try {
    // `task` and `search` bypass the shared dir resolver, so they are the
    // controls that prove the default is applied in more than one place.
    const tasks = await run(elsewhere, ['task', 'list', '--json'], { TRELLIS_DIR: alpha });
    assert.equal(tasks.code, 0, tasks.stderr);
    assert.equal(JSON.parse(tasks.stdout).data.tasks.length, 1);

    const search = await run(elsewhere, ['search', 'Bootstrap'], { TRELLIS_DIR: alpha });
    assert.equal(search.code, 0, search.stderr);
    assert.match(search.stdout, /T-001/);
  } finally {
    await cleanup(alpha);
    await cleanup(elsewhere);
  }
});

test('TRELLIS_ACTOR fills --by but never bypasses a role check', async () => {
  const dir = await project('actor');
  try {
    const added = await run(dir, [
      'record', 'add', '--kind', 'gap', '--text', 'from the environment', '--from', 'T-001', '--json'
    ], { TRELLIS_ACTOR: 'executor:bot' });
    assert.equal(added.code, 0, added.stderr);
    const envelope = JSON.parse(added.stdout);
    assert.equal(envelope.data.by, 'executor:bot');
    assert.equal(envelope.meta.defaults.actor, 'TRELLIS_ACTOR');

    const explicit = await run(dir, [
      'record', 'add', '--kind', 'gap', '--text', 'explicit wins', '--from', 'T-001',
      '--by', 'architect:ann', '--json'
    ], { TRELLIS_ACTOR: 'executor:bot' });
    assert.equal(explicit.code, 0, explicit.stderr);
    assert.equal(JSON.parse(explicit.stdout).data.by, 'architect:ann');

    // A human-only operation still refuses an executor default: the shortcut
    // supplies the string, not the permission.
    const canceled = await run(dir, ['task', 'cancel', 'T-001', '--reason', 'nope', '--json'], {
      TRELLIS_ACTOR: 'executor:bot'
    });
    assert.equal(canceled.code, 3);
    assert.equal(JSON.parse(canceled.stdout).error.code, 'TASK_CANCEL_ROLE');
  } finally {
    await cleanup(dir);
  }
});
