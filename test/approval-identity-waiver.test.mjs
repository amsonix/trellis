import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initProject, projectStatus, runChecks } from '../src/core/project.mjs';
import { approveGate, waiveGate, gateSatisfied } from '../src/core/gates.mjs';
import { loadState, saveState } from '../src/core/store.mjs';

test('approvals record an asserted identity and independent flag', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-identity-'));
  try {
    await initProject({ dir, name: 'identity', profile: 'generic' });
    await approveGate(dir, 'G0', { by: 'human:alice' });
    const state = await loadState(dir);
    const identity = state.gates.G0.identity;
    assert.equal(identity.mode, 'asserted');
    assert.equal(identity.principal, 'human:alice');
    assert.equal(identity.osUser, null);
    assert.ok('agent' in identity && 'session' in identity);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a waiver is an object with a digest, check and expiry', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-identity-'));
  try {
    await initProject({ dir, name: 'identity', profile: 'generic' });
    await approveGate(dir, 'G0', { by: 'human:alice' });
    const until = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const waived = await waiveGate(dir, 'G1', {
      by: 'human:alice',
      reason: 'research is not needed for this one',
      until,
      check: 'RESEARCH_REQUIRED_OR_WAIVE'
    });
    assert.equal(waived.status, 'waived');
    assert.equal(waived.until, until);
    const state = await loadState(dir);
    const waiver = state.gates.G1.waiver;
    assert.equal(waiver.check, 'RESEARCH_REQUIRED_OR_WAIVE');
    assert.equal(waiver.until, until);
    assert.equal(waiver.grantedBy, 'human:alice');
    assert.match(waiver.digest.hash, /^[0-9a-f]{64}$/);
    assert.equal(waiver.identity.mode, 'asserted');
    assert.equal(waiver.identity.principal, 'human:alice');
    assert.equal(waiver.identity.osUser, null);
    assert.equal(gateSatisfied(state, 'G1'), true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('an expired waiver stops satisfying the gate and blocks later gates', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-identity-'));
  try {
    await initProject({ dir, name: 'identity', profile: 'generic' });
    await approveGate(dir, 'G0', { by: 'human:alice' });
    await waiveGate(dir, 'G1', {
      by: 'human:alice',
      reason: 'temporary',
      until: new Date(Date.now() + 60_000).toISOString()
    });
    const state = await loadState(dir);
    state.gates.G1.waiver.until = new Date(Date.now() - 60_000).toISOString();
    await saveState(dir, state);

    const status = await projectStatus(dir);
    assert.equal(status.gates.G1.status, 'expired');
    const checks = await runChecks(dir);
    const expired = checks.checks.find((check) => check.code === 'GATE_WAIVER_EXPIRED');
    assert.ok(expired, 'an expired waiver is a failing check');
    assert.equal(expired.severity, 'fail');
    assert.equal(checks.exitCode, 3);
    assert.equal(checks.checks.some((check) => check.code === 'GATE_WAIVER_EXPIRED' && check.severity === 'fail'), true);

    await assert.rejects(
      () => approveGate(dir, 'G2', { by: 'architect:ann' }),
      (error) => error.code === 'GATE_OUT_OF_ORDER'
    );
    const reapproved = await approveGate(dir, 'G1', { by: 'architect:ann' });
    assert.equal(reapproved.status, 'passed');
    const after = await loadState(dir);
    assert.equal(after.gates.G1.waiver, null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('waiver --until must be in the future', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-identity-'));
  try {
    await initProject({ dir, name: 'identity', profile: 'generic' });
    await assert.rejects(
      () => waiveGate(dir, 'G1', {
        by: 'human:alice', reason: 'old', until: new Date(Date.now() - 60_000).toISOString()
      }),
      (error) => error.code === 'USAGE'
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('a waiver defaults to 30 days, honors the env default, and --permanent has no expiry', async () => {
  const one = await mkdtemp(path.join(os.tmpdir(), 'pp-identity-'));
  const two = await mkdtemp(path.join(os.tmpdir(), 'pp-identity-'));
  const three = await mkdtemp(path.join(os.tmpdir(), 'pp-identity-'));
  try {
    for (const dir of [one, two, three]) {
      await initProject({ dir, name: 'identity', profile: 'generic' });
      await approveGate(dir, 'G0', { by: 'human:alice' });
    }
    const before = Date.now();
    await waiveGate(one, 'G1', { by: 'human:alice', reason: 'temporary' });
    let waiver = (await loadState(one)).gates.G1.waiver;
    assert.equal(waiver.defaulted, true);
    assert.equal(waiver.permanent, false);
    const days = (Date.parse(waiver.until) - before) / 86_400_000;
    assert.ok(days > 29.9 && days < 30.1, `expected ~30 days, got ${days}`);

    const previous = process.env.TRELLIS_WAIVER_DEFAULT_DAYS;
    process.env.TRELLIS_WAIVER_DEFAULT_DAYS = '7';
    try {
      await waiveGate(two, 'G1', { by: 'human:alice', reason: 'week' });
    } finally {
      if (previous === undefined) delete process.env.TRELLIS_WAIVER_DEFAULT_DAYS;
      else process.env.TRELLIS_WAIVER_DEFAULT_DAYS = previous;
    }
    waiver = (await loadState(two)).gates.G1.waiver;
    assert.equal(waiver.defaulted, true);
    const weekDays = (Date.parse(waiver.until) - before) / 86_400_000;
    assert.ok(weekDays > 6.9 && weekDays < 7.1, `expected ~7 days, got ${weekDays}`);

    await waiveGate(three, 'G1', { by: 'human:alice', reason: 'forever', permanent: true });
    waiver = (await loadState(three)).gates.G1.waiver;
    assert.equal(waiver.defaulted, false);
    assert.equal(waiver.permanent, true);
    assert.equal(waiver.until, null);
    await assert.rejects(
      () => waiveGate(three, 'G2', { by: 'human:alice', reason: 'x', permanent: true, until: new Date(Date.now() + 60_000).toISOString() }),
      (error) => error.code === 'USAGE'
    );
  } finally {
    await rm(one, { recursive: true, force: true });
    await rm(two, { recursive: true, force: true });
    await rm(three, { recursive: true, force: true });
  }
});
