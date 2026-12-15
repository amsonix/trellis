import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initProject } from '../src/core/project.mjs';
import { claimTask, heartbeatLease, reapLeases } from '../src/core/mutations.mjs';
import { leaseStatus } from '../src/core/lease.mjs';
import { listIntegrations } from '../src/core/integrations.mjs';
import { runCli } from './cli-inproc.mjs';

test('a lease heartbeat renews liveness; only the holder may renew', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-live-'));
  try {
    await initProject({ dir, name: 'live', profile: 'generic' });
    await claimTask(dir, 'T-001', { by: 'executor:w1' });
    const first = (await leaseStatus(dir))[0];
    assert.ok(first.heartbeatAt, 'acquire records the first heartbeat');
    await new Promise((resolve) => setTimeout(resolve, 5));
    const renewed = await heartbeatLease(dir, 'T-001', { by: 'executor:w1' });
    assert.notEqual(renewed.heartbeatAt, first.heartbeatAt);
    assert.equal(renewed.heartbeatCount, 1);
    await assert.rejects(
      () => heartbeatLease(dir, 'T-001', { by: 'executor:w2' }),
      (error) => error.code === 'LEASE_NOT_HOLDER'
    );
    await assert.rejects(
      () => heartbeatLease(dir, 'T-002', { by: 'executor:w1' }),
      (error) => error.code === 'LEASE_NOT_HELD'
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('lease reap --observe reports stale leases without releasing them', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-live-'));
  try {
    await initProject({ dir, name: 'live', profile: 'generic' });
    await claimTask(dir, 'T-001', { by: 'executor:w1' });
    const file = path.join(dir, '.trellis/leases.json');
    const ledger = JSON.parse(await readFile(file, 'utf8'));
    ledger.items[0].createdAt = '2020-01-01T00:00:00.000Z';
    ledger.items[0].heartbeatAt = '2020-01-01T00:00:00.000Z';
    await writeFile(file, JSON.stringify(ledger));

    const observed = await reapLeases(dir, { by: 'human:alice', olderThanHours: 1, observe: true });
    assert.equal(observed.observe, true);
    assert.deepEqual(observed.wouldRelease, ['T-001']);
    assert.deepEqual(observed.released, []);
    assert.equal((await leaseStatus(dir)).length, 1, 'observe must not mutate');

    const reaped = await reapLeases(dir, { by: 'human:alice', olderThanHours: 1 });
    assert.deepEqual(reaped.released, ['T-001']);
    assert.equal((await leaseStatus(dir)).length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('integration intents prevent two writers on one target', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-int-'));
  try {
    await initProject({ dir, name: 'integrations', profile: 'generic' });
    let result = await runCli(['integration', 'open', '--target', 'main', '--task', 'T-001',
      '--commit', 'abc1234', '--note', 'landing the parser', '--by', 'operator:ops', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /integration I-001: main/);

    result = await runCli(['integration', 'list', '--dir', dir]);
    assert.match(result.stdout, /I-001 \[open\] main by operator:ops \(T-001\)/);

    result = await runCli(['integration', 'open', '--target', 'main', '--by', 'operator:ops', '--dir', dir]);
    assert.equal(result.code, 3);
    assert.match(result.stderr, /INTEGRATION_CONFLICT/);

    result = await runCli(['integration', 'open', '--target', 'dev', '--by', 'operator:ops', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);

    result = await runCli(['integration', 'close', 'I-001', '--by', 'executor:w1', '--dir', dir]);
    assert.equal(result.code, 3);
    assert.match(result.stderr, /INTEGRATION_ROLE/);

    result = await runCli(['integration', 'close', 'I-001', '--by', 'operator:ops',
      '--outcome', 'merged', '--commit', 'deadbeef', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /closed I-001 \(merged\)/);

    result = await runCli(['integration', 'close', 'I-001', '--by', 'operator:ops', '--dir', dir]);
    assert.equal(result.code, 3);
    assert.match(result.stderr, /INTEGRATION_CLOSED/);

    result = await runCli(['integration', 'close', 'I-404', '--by', 'operator:ops', '--dir', dir]);
    assert.equal(result.code, 3);
    assert.match(result.stderr, /INTEGRATION_UNKNOWN/);

    result = await runCli(['integration', 'list', '--open', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /I-002 \[open\] dev/);
    assert.ok(!result.stdout.includes('I-001'), 'closed intent is not in --open');

    result = await runCli(['integration', 'close', 'I-002', '--by', 'operator:ops', '--outcome', 'abandoned', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal((await listIntegrations(dir, { state: 'open' })).length, 0);

    for (const args of [
      ['integration', 'open', '--by', 'operator:ops'],
      ['integration', 'open', '--target', 'x', '--by', 'operator:ops', '--commit', 'nope'],
      ['integration', 'close', '--by', 'operator:ops'],
      ['integration', 'nope']
    ]) {
      result = await runCli([...args, '--dir', dir]);
      assert.equal(result.code, 2, `${args.join(' ')}: ${result.stderr}`);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('lease status and heartbeat are available through the CLI', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-live-cli-'));
  try {
    await initProject({ dir, name: 'livecli', profile: 'generic' });
    await claimTask(dir, 'T-001', { by: 'executor:w1' });
    let result = await runCli(['lease', 'status', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /T-001/);
    assert.match(result.stdout, /seen /);
    result = await runCli(['lease', 'heartbeat', 'T-001', '--by', 'executor:w1', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /heartbeat T-001/);

    const file = path.join(dir, '.trellis/leases.json');
    const ledger = JSON.parse(await readFile(file, 'utf8'));
    ledger.items[0].createdAt = '2020-01-01T00:00:00.000Z';
    ledger.items[0].heartbeatAt = '2020-01-01T00:00:00.000Z';
    await writeFile(file, JSON.stringify(ledger));
    result = await runCli(['lease', 'status', '--dir', dir]);
    assert.match(result.stdout, /STALE/);
    result = await runCli(['lease', 'reap', '--older-than', '1', '--by', 'human:alice', '--observe', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /would reap 1 lease/);
    assert.equal((await leaseStatus(dir)).length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
