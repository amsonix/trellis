import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, read } from './helpers.mjs';

const cli = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

test('CLI keeps absolute init results but stores only relative paths and declared identities', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-private-root-'));
  t.after(() => cleanup(dir));
  const env = {
    PATH: process.env.PATH,
    USER: 'private-user-sentinel', USERNAME: 'private-username-sentinel',
    HOME: dir, API_TOKEN: 'private-token-sentinel',
    TRELLIS_AGENT: 'worker-a', TRELLIS_SESSION: 'session-a'
  };
  if (process.platform === 'win32') env.SystemRoot = process.env.SystemRoot;
  const run = (...args) => JSON.parse(execFileSync(process.execPath, args, { cwd: dir, env, encoding: 'utf8' }));
  const command = (...args) => run(cli, ...args, '--json').data;
  assert.deepEqual(run('-p', 'JSON.stringify([process.env.USER, process.env.USERNAME, process.env.API_TOKEN])'),
    [env.USER, env.USERNAME, env.API_TOKEN]);
  const init = command('init', dir, '--name', 'fixture');
  assert.equal(init.dir, dir);
  assert.equal(init.managementDir, path.join(dir, '.trellis'));
  command('gate', 'G0', '--approve', '--by', 'human:alice', '--dir', dir);
  command('gate', 'G1', '--waive', '--by', 'human:bob', '--reason', 'fixture', '--dir', dir);

  const stateText = await read(dir, '.trellis/state.json');
  const auditText = await read(dir, '.trellis/audit.jsonl');
  const state = JSON.parse(stateText);
  const audit = auditText.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(state.audit, audit);
  const event = audit.find(entry => entry.action === 'project.init');
  assert.equal(event.detail.dir, '.');
  assert.equal(event.detail.managementDir, '.trellis');
  for (const [gate, principal] of [[state.gates.G0, 'human:alice'], [state.gates.G1, 'human:bob']]) {
    assert.deepEqual(gate.identity, {
      mode: 'asserted', principal, osUser: null, agent: env.TRELLIS_AGENT, session: env.TRELLIS_SESSION
    });
  }
  assert.deepEqual(state.gates.G1.waiver.identity, state.gates.G1.identity);
  for (const text of [stateText, auditText]) {
    for (const marker of [path.basename(dir), env.USER, env.USERNAME, env.API_TOKEN]) {
      assert.equal(text.includes(marker), false, 'unexpected private marker in ledger');
    }
  }
});
