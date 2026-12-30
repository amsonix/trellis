import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initProject, runChecks } from '../src/core/project.mjs';
import { approveGate, waiveGate } from '../src/core/gates.mjs';
import { makeProject, cleanup } from './helpers.mjs';
import { addTask, addTaskEvidence } from '../src/core/mutations.mjs';
import { loadState, saveState } from '../src/core/store.mjs';
import { doctor } from '../src/core/doctor.mjs';
import { addTrustedKey } from '../src/core/signing.mjs';
import { verifyTaskEvidence } from '../src/core/evidence.mjs';
import { runCli } from './cli-inproc.mjs';

async function keys(root) {
  const pair = crypto.generateKeyPairSync('ed25519');
  const privatePath = path.join(root, 'signing.pem');
  const publicPath = path.join(root, 'signing.pub.pem');
  await writeFile(privatePath, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }));
  await writeFile(publicPath, pair.publicKey.export({ type: 'spki', format: 'pem' }));
  return { privatePath, publicPath };
}

async function withSigningKey(value, fn) {
  const previous = process.env.TRELLIS_SIGNING_KEY;
  process.env.TRELLIS_SIGNING_KEY = value;
  try {
    return await fn();
  } finally {
    if (previous === undefined) delete process.env.TRELLIS_SIGNING_KEY;
    else process.env.TRELLIS_SIGNING_KEY = previous;
  }
}

test('a signed approval verifies after a human trusts the key and fails after tampering', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-sign-'));
  const keyDir = await mkdtemp(path.join(os.tmpdir(), 'pp-keys-'));
  try {
    await initProject({ dir, name: 'signing', profile: 'generic' });
    const { privatePath, publicPath } = await keys(keyDir);
    await withSigningKey(privatePath, () => approveGate(dir, 'G0', { by: 'human:alice' }));

    let state = await loadState(dir);
    assert.equal(state.gates.G0.identity.mode, 'signed');
    assert.equal(state.gates.G0.identity.osUser, null);
    assert.equal(state.gates.G0.proof.alg, 'ed25519');
    assert.match(state.gates.G0.proof.keyId, /^[0-9a-f]{16}$/);

    let checks = await runChecks(dir);
    assert.ok(checks.checks.some((check) => check.code === 'SIGNATURE_UNTRUSTED' && check.severity === 'warn'));

    let result = await runCli(['trust', 'add', '--role', 'human', '--key', publicPath, '--by', 'human:alice', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /trusted for human/);
    result = await runCli(['trust', 'list', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /human/);
    assert.match(result.stdout, /human:alice/);

    checks = await runChecks(dir);
    assert.ok(checks.checks.some((check) => check.code === 'SIGNATURE_OK' && check.severity === 'pass'));
    assert.equal(checks.checks.some((check) => check.code === 'SIGNATURE_UNTRUSTED'), false);
    assert.ok((await doctor(dir)).checks.some((check) => check.code === 'SIGNATURE_OK'));

    state = await loadState(dir);
    state.gates.G0.note = 'tampered';
    await saveState(dir, state);
    checks = await runChecks(dir);
    const invalid = checks.checks.find((check) => check.code === 'SIGNATURE_INVALID');
    assert.ok(invalid, 'tampering invalidates the signature');
    assert.equal(invalid.severity, 'fail');
    assert.equal(checks.exitCode, 3);
    assert.ok((await doctor(dir)).checks.some((check) => check.code === 'SIGNATURE_INVALID' && check.severity === 'fail'));
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(keyDir, { recursive: true, force: true });
  }
});

test('legacy signed identities verify unchanged, but clearing their OS user invalidates the proof', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  const { privatePath, publicPath } = await keys(dir);
  const { keyId } = await addTrustedKey(dir, { role: 'human', keyPath: publicPath, by: 'human:alice' });
  // Historical payload, keys in canonical order. Do not use the current identity builder or signer.
  const legacy = {
    approvedBy: 'human:alice', at: '2025-01-01T00:00:00.000Z', id: 'G0',
    identity: { agent: null, mode: 'signed', osUser: 'legacy-user-sentinel', principal: 'human:alice', session: null },
    note: null, reason: null, status: 'passed'
  };
  const value = crypto.sign(null, Buffer.from(JSON.stringify(legacy)), await readFile(privatePath)).toString('base64');
  const state = await loadState(dir);
  state.gates.G0 = { ...legacy, proof: { alg: 'ed25519', keyId, value } };
  await saveState(dir, state);
  const checks = await runChecks(dir);
  assert.ok(checks.checks.some(check => check.code === 'SIGNATURE_OK' && check.severity === 'pass'));
  const loaded = await loadState(dir);
  assert.deepEqual(loaded.gates.G0, state.gates.G0);
  loaded.gates.G0.identity.osUser = null;
  await saveState(dir, loaded);
  const tampered = await runChecks(dir);
  assert.equal(tampered.exitCode, 3);
  assert.ok(tampered.checks.some(check => check.code === 'SIGNATURE_INVALID' && check.severity === 'fail'));
});

test('adding to a signed ready graph preserves the proof and requires G4 reapproval', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  const { privatePath, publicPath } = await keys(dir);
  for (const [gate, by] of [
    ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'], ['G3', 'human:alice']
  ]) await approveGate(dir, gate, { by });
  const by = 'coordinator:kim';
  await addTrustedKey(dir, { role: 'coordinator', keyPath: publicPath, by: 'human:alice' });
  await withSigningKey(privatePath, () => approveGate(dir, 'G4', { by }));
  const before = (await loadState(dir)).gates.G4;
  await addTask(dir, { title: 'Extra', scope: 'lib/extra', acceptance: 'ok', verification: 'true', by });
  assert.deepEqual((await loadState(dir)).gates.G4, before);
  const { checks } = await runChecks(dir);
  assert.ok(checks.some((check) => check.code === 'SIGNATURE_OK'));
  assert.ok(checks.some((check) => check.code === 'GATE_STALE' && check.gate === 'G4'));
  await withSigningKey(privatePath, () => approveGate(dir, 'G4', { by }));
  assert.equal((await runChecks(dir)).exitCode, 0);
});

test('a signed waiver carries the proof too', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-sign-'));
  const keyDir = await mkdtemp(path.join(os.tmpdir(), 'pp-keys-'));
  try {
    await initProject({ dir, name: 'signing', profile: 'generic' });
    const { privatePath, publicPath } = await keys(keyDir);
    await withSigningKey(privatePath, () => waiveGate(dir, 'G1', {
      by: 'human:alice', reason: 'not needed', until: new Date(Date.now() + 86400000).toISOString()
    }));
    const state = await loadState(dir);
    assert.equal(state.gates.G1.identity.mode, 'signed');
    assert.equal(state.gates.G1.identity.osUser, null);
    assert.equal(state.gates.G1.waiver.identity.osUser, null);
    assert.equal(state.gates.G1.proof.alg, 'ed25519');
    await addTrustedKey(dir, { role: 'human', keyPath: publicPath, by: 'human:alice' });
    const checks = await runChecks(dir);
    assert.ok(checks.checks.some((check) => check.code === 'SIGNATURE_OK'));
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(keyDir, { recursive: true, force: true });
  }
});

test('trust add is human-only, rejects bad keys, and a corrupt trust file fails check', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-sign-'));
  const keyDir = await mkdtemp(path.join(os.tmpdir(), 'pp-keys-'));
  try {
    await initProject({ dir, name: 'signing', profile: 'generic' });
    const { publicPath } = await keys(keyDir);
    await assert.rejects(
      () => addTrustedKey(dir, { role: 'human', keyPath: publicPath, by: 'executor:w1' }),
      (error) => error.code === 'TRUST_ROLE'
    );
    const bad = path.join(keyDir, 'bad.pem');
    await writeFile(bad, 'not a key\n');
    await assert.rejects(
      () => addTrustedKey(dir, { role: 'human', keyPath: bad, by: 'human:alice' }),
      (error) => error.code === 'USAGE'
    );
    await writeFile(path.join(dir, '.trellis/trust.json'), '{not json');
    const checks = await runChecks(dir);
    assert.ok(checks.checks.some((check) => check.code === 'TRUST_CORRUPT' && check.severity === 'fail'));
    assert.equal(checks.exitCode, 3);
    assert.ok((await doctor(dir)).checks.some((check) => check.code === 'TRUST_CORRUPT' && check.severity === 'fail'));
    let result = await runCli(['trust', 'add', '--role', 'human', '--key', publicPath, '--by', 'human:alice', '--dir', dir]);
    assert.equal(result.code, 3);
    assert.match(result.stderr, /TRUST_CORRUPT/);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(keyDir, { recursive: true, force: true });
  }
});

test('the signing key env must be an Ed25519 private key', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-sign-'));
  const keyDir = await mkdtemp(path.join(os.tmpdir(), 'pp-keys-'));
  try {
    await initProject({ dir, name: 'signing', profile: 'generic' });
    const { publicPath } = await keys(keyDir);
    await withSigningKey(publicPath, async () => {
      await assert.rejects(
        () => approveGate(dir, 'G0', { by: 'human:alice' }),
        (error) => error.code === 'USAGE'
      );
    });
    const state = await loadState(dir);
    assert.equal(state.gates.G0.identity, undefined, 'a failed signing key does not write an approval');
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(keyDir, { recursive: true, force: true });
  }
});

test('signed evidence is verified by check and tampering fails', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-sign-'));
  const keyDir = await mkdtemp(path.join(os.tmpdir(), 'pp-keys-'));
  try {
    await initProject({ dir, name: 'signing', profile: 'generic' });
    const { privatePath, publicPath } = await keys(keyDir);
    await addTrustedKey(dir, { role: 'executor', keyPath: publicPath, by: 'human:alice' });
    await withSigningKey(privatePath, () => addTaskEvidence(dir, {
      taskId: 'T-001', kind: 'test', uri: 'manual', verdict: 'pass', by: 'executor:w1'
    }));
    const evidenceFile = path.join(dir, '.trellis/evidence/T-001.jsonl');
    const raw = await readFile(evidenceFile, 'utf8');
    assert.match(raw, /"proof"/);
    let checks = await runChecks(dir);
    assert.ok(checks.checks.some((check) => check.code === 'SIGNATURE_OK' && check.severity === 'pass'));

    const lines = raw.trimEnd().split('\n');
    const event = JSON.parse(lines[0]);
    event.verdict = 'fail';
    lines[0] = JSON.stringify(event);
    await writeFile(evidenceFile, `${lines.join('\n')}\n`);
    checks = await runChecks(dir);
    assert.ok(checks.checks.some((check) => check.code === 'SIGNATURE_INVALID' && check.severity === 'fail'));
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(keyDir, { recursive: true, force: true });
  }
});

test('gate --waive --permanent is reachable from the CLI', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-sign-'));
  try {
    await initProject({ dir, name: 'signing', profile: 'generic' });
    let result = await runCli(['gate', 'G0', '--approve', '--by', 'human:alice', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    result = await runCli(['gate', 'G1', '--waive', '--by', 'human:alice', '--reason', 'sole owner', '--permanent', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal((await loadState(dir)).gates.G1.waiver.permanent, true);
    result = await runCli(['gate', 'G1', '--approve', '--by', 'architect:ann', '--permanent', '--dir', dir]);
    assert.equal(result.code, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('re-approving a gate without a signing key clears its old proof', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-sign-'));
  const keyDir = await mkdtemp(path.join(os.tmpdir(), 'pp-keys-'));
  try {
    await initProject({ dir, name: 'signing', profile: 'generic' });
    const { privatePath } = await keys(keyDir);
    await withSigningKey(privatePath, () => approveGate(dir, 'G0', { by: 'human:alice' }));
    assert.ok((await loadState(dir)).gates.G0.proof);
    const project = path.join(dir, '.trellis/PROJECT.md');
    await writeFile(project, `${await readFile(project, 'utf8')}\n\nchanged after approval\n`);
    await approveGate(dir, 'G0', { by: 'human:alice' });
    const state = await loadState(dir);
    assert.equal(state.gates.G0.proof, undefined);
    assert.equal(state.gates.G0.identity.mode, 'asserted');
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(keyDir, { recursive: true, force: true });
  }
});

test('evidence verification matches the trusted key role to producedBy', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-sign-'));
  const keyDir = await mkdtemp(path.join(os.tmpdir(), 'pp-keys-'));
  try {
    await initProject({ dir, name: 'signing', profile: 'generic' });
    const { privatePath, publicPath } = await keys(keyDir);
    await addTrustedKey(dir, { role: 'human', keyPath: publicPath, by: 'human:alice' });
    await withSigningKey(privatePath, () => addTaskEvidence(dir, {
      taskId: 'T-001', kind: 'test', uri: 'manual', verdict: 'pass', by: 'executor:w1'
    }));
    let checks = await runChecks(dir);
    assert.ok(checks.checks.some((check) => check.code === 'SIGNATURE_UNTRUSTED' && check.severity === 'warn'));
    await addTrustedKey(dir, { role: 'executor', keyPath: publicPath, by: 'human:alice' });
    checks = await runChecks(dir);
    assert.ok(checks.checks.some((check) => check.code === 'SIGNATURE_OK' && check.severity === 'pass'));
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(keyDir, { recursive: true, force: true });
  }
});
