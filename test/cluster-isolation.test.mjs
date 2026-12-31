import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runVm, sourceFiles, verifyResult } from '../examples/cluster-isolation/run.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const runner = join(root, 'examples/cluster-isolation/run.mjs');
const config = readFileSync(join(dirname(runner), 'alpine.yaml'), 'utf8');
const success = { ok: true, workers: 3, done: 3, modelCalls: 0 };

test('VM transfer only includes manifest files and refuses links', t => {
  const files = sourceFiles(root);
  const dir = mkdtempSync(join(tmpdir(), 'trellis-manifest-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const name of [...Object.keys(files), '.trellis/state.json', '.git/config', '.env', '.ssh/id_ed25519',
    'src/core/private.mjs', 'src/remote/cluster/client.key', 'templates/LOCAL.md', 'examples/token.json']) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), name);
  }
  const selected = sourceFiles(dir);
  for (const required of ['examples/local-cluster.mjs','src/remote/cluster/center.mjs','src/remote/cluster/worker.mjs']) {
    assert.equal(selected[required], required);
  }
  assert.doesNotMatch(JSON.stringify(selected), /[.]trellis|[.]git|[.]env|[.]ssh|private|client[.]key|LOCAL|token/);
  const file = join(dir, 'examples/local-cluster.mjs');
  rmSync(file);
  linkSync(join(dir, '.env'), file);
  assert.throws(() => sourceFiles(dir), /regular source/);
  rmSync(join(dir, 'examples'), { recursive: true });
  symlinkSync(join(dir, 'src'), join(dir, 'examples'), 'junction');
  assert.throws(() => sourceFiles(dir), /source directory/);
});

test('guest uses pinned image, no mounts, no user keys, no automatic port forwards', () => {
  for (const setting of ['vmType: vz','mounts: []','loadDotSSHPubKeys: false','forwardAgent: false',
    'propagateProxyEnv: false','guestIP: 0.0.0.0','guestIPMustBeZero: false',
    'proto: any','guestPortRange: [1,65535]','ignore: true']) assert.ok(config.includes(setting));
  assert.match(config, /digest: sha512:[a-f0-9]{128}/);
});

test('missing Lima fails without a local fallback or success receipt', () => {
  const result = spawnSync(process.execPath, [runner, '--limactl', join(dirname(runner), 'not-installed')], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /limactl unavailable/);
  assert.equal(result.stdout, '');
});

test('a local image with the wrong checksum is refused before startup', () => {
  const result = spawnSync(process.execPath, [runner, '--limactl', process.execPath, '--image', runner], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /SHA-512 mismatch/);
  assert.equal(result.stdout, '');
});

test('successful exit alone cannot prove isolated completion', () => {
  assert.deepEqual(verifyResult(JSON.stringify(success)), { ...success, isolation: 'lima-vz' });
  for (const mismatch of [{ ok: false }, { workers: 2 }, { done: '3' }, { done: 2 }, { modelCalls: undefined }, { modelCalls: 1 }]) {
    assert.throws(() => verifyResult(JSON.stringify({ ...success, ...mismatch })), /did not verify/);
  }
  for (const output of ['', 'PASS', '{}', 'null', '{}'+JSON.stringify(success)]) assert.throws(() => verifyResult(output));
});

test('disposable VM has a private environment and is removed even on failed boot or guest exit',
  { skip: process.platform === 'win32' }, t => {
    for (const failure of [null, 'start', 'shell', 'delete']) {
      const calls = [];
      let scratch;
      const execute = (binary, args, { cwd, env, input }) => {
        calls.push(args[0]);
        scratch = cwd;
        assert.deepEqual(Object.keys(env).sort(), ['HOME','LIMA_HOME','PATH','TMPDIR']);
        assert.equal(env.LIMA_HOME, join(cwd, 'vms'));
        if (args[0] === 'start') mkdirSync(join(env.LIMA_HOME,'cluster'), { recursive: true });
        if (args[0] === 'shell') {
          assert.equal(input, 'only-code');
          assert.match(args.at(-1), /env -i .*node examples[/]local-cluster[.]mjs --check/);
          assert.match(args.at(-1), /virtiofs/);
        }
        if (args[0] === 'delete') assert.deepEqual(args, ['delete','--force','cluster']);
        return { status: args[0] === failure ? 1 : 0, stdout: JSON.stringify(success) };
      };
      const run = () => runVm('stub', config, 'only-code', execute);
      if (failure) assert.throws(run, failure === 'delete' ? /cleanup failed/ : /limactl .* failed/);
      else assert.equal(run().ok, true);
      if (failure === 'delete') t.after(() => rmSync(scratch, { recursive: true, force: true }));
      assert.equal(existsSync(scratch), failure === 'delete');
      assert.deepEqual(calls, failure === 'start' ? ['start','delete'] : ['start','shell','delete']);
    }
  });
