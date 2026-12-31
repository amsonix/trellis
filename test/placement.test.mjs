import test from 'node:test';
import assert from 'node:assert/strict';
import { selectWorker, workerSettings } from '../src/remote/placement.mjs';

const invalid = { code: 'WORKER_POLICY_INVALID' };
const unavailable = { code: 'WORKER_UNAVAILABLE' };
const local = { workerId: 'local', online: true, load: 2, capacity: 3, capabilities: ['synthetic', 'codex'] };
const alpha = { workerId: 'alpha', online: true, load: 1, capacity: 2, capabilities: ['synthetic', 'dsh'] };
const bravo = { workerId: 'bravo', online: true, load: 0, capacity: 1, capabilities: ['synthetic'] };
const workers = [alpha, bravo, local];

test('defaults run locally with three slots and remote access explicitly disabled', () => {
  const defaults = { localEnabled: true, remoteEnabled: false, maxConcurrency: 3, preferLocal: true };
  assert.deepEqual(workerSettings(), defaults);
  assert.deepEqual(workerSettings({ localWorker: {}, scheduler: {} }), defaults);
  assert.deepEqual(workerSettings({ localWorker: { enabled: false } }), { ...defaults, localEnabled: false });
  assert.deepEqual(workerSettings({ localWorker: { enabled: false }, remoteWorkers: { enabled: true } }),
    { ...defaults, localEnabled: false, remoteEnabled: true });
  assert.deepEqual(workerSettings({ localWorker: { maxConcurrency: 1 }, remoteWorkers: { enabled: true },
    scheduler: { preferLocal: false } }), { ...defaults, maxConcurrency: 1, remoteEnabled: true, preferLocal: false });
});

test('reject non-JSON sections, unknown fields, invalid switches and limits without coercion', () => {
  for (const value of [null, [], 'false', 0, 1]) {
    assert.throws(() => workerSettings({ localWorker: { enabled: value } }), invalid, String(value));
    assert.throws(() => workerSettings({ remoteWorkers: { enabled: value } }), invalid);
    assert.throws(() => workerSettings({ scheduler: { preferLocal: value } }), invalid);
  }
  for (const value of [null, [], false, 'false', 1, new Date()]) {
    assert.throws(() => workerSettings(value), invalid);
    for (const name of ['localWorker', 'remoteWorkers', 'scheduler']) {
      assert.throws(() => workerSettings({ [name]: value }), invalid);
      assert.throws(() => workerSettings({ [name]: { unknown: true } }), invalid);
    }
  }
  for (const maxConcurrency of [null, true, 0, -1, 4, 1.5, '2', Infinity, NaN]) {
    assert.throws(() => workerSettings({ localWorker: { enabled: false, maxConcurrency } }), invalid);
  }
  assert.throws(() => workerSettings({ localWorkers: { enabled: false } }), invalid);
});

test('automatic placement prefers a capable local worker, then compares utilization without mutating inventory', () => {
  const before = structuredClone(workers);
  assert.equal(selectWorker(workers), 'local');
  assert.equal(selectWorker(workers, { preferLocal: false }), 'bravo');
  assert.equal(selectWorker(workers, { capability: 'dsh' }), 'alpha');
  assert.equal(selectWorker(workers, { capability: 'codex', preferLocal: false }), 'local');
  for (const patch of [{ online: false }, { load: 3 }, { capabilities: [] }]) {
    assert.equal(selectWorker([alpha, { ...local, ...patch }]), 'alpha');
  }
  const larger = { ...bravo, capacity: 5, load: 2 };
  assert.equal(selectWorker([alpha, larger]), 'bravo');
  assert.equal(selectWorker([larger, alpha]), 'bravo');
  const tied = { ...bravo, capacity: 4, load: 2 };
  assert.equal(selectWorker([tied, alpha]), 'alpha');
  assert.equal(selectWorker([alpha, tied]), 'alpha');
  assert.deepEqual(workers, before);
});

test('local, remote and specific targets stay within their permitted inventory', () => {
  assert.equal(selectWorker(workers, { target: 'local', preferLocal: false }), 'local');
  assert.equal(selectWorker(workers, { target: 'remote' }), 'bravo');
  assert.equal(selectWorker(workers, { target: 'remote', capability: 'dsh' }), 'alpha');
  assert.equal(selectWorker(workers, { target: 'alpha' }), 'alpha');
  assert.throws(() => selectWorker([local], { target: 'remote' }), unavailable);
  assert.throws(() => selectWorker([alpha, bravo], { target: 'local' }), unavailable);
  assert.throws(() => selectWorker(workers, { target: 'missing' }), unavailable);
  assert.throws(() => selectWorker(workers, { target: 'local', capability: 'dsh' }), unavailable);
  assert.throws(() => selectWorker(workers, { target: 'remote', capability: 'codex' }), unavailable);
  assert.throws(() => selectWorker(workers, { target: 'bravo', capability: 'dsh' }), unavailable);
  for (const machine of workers) {
    for (const patch of [{ online: false }, { load: machine.capacity }, { capacity: 0 }]) {
      const pool = workers.map(w => w === machine ? { ...machine, ...patch } : w);
      assert.throws(() => selectWorker(pool, { target: machine.workerId }), unavailable);
    }
  }
});

test('no online slot or matching capability refuses automatic placement', () => {
  assert.throws(() => selectWorker([]), unavailable);
  assert.throws(() => selectWorker(workers, { capability: 'gpu' }), unavailable);
  assert.throws(() => selectWorker([{ ...alpha, online: false }, { ...bravo, load: 1 }, { ...local, load: 4 }]), unavailable);
});

test('ambiguous worker identities and malformed placement inputs are refused', () => {
  for (const value of [null, {}, 'local', [null], [local, local], [alpha, local, alpha]]) {
    assert.throws(() => selectWorker(value), invalid);
  }
  for (const patch of [{ workerId: 'auto' }, { workerId: 'remote' }, { workerId: '' }, { workerId: '../id' },
    { online: 1 }, { online: 'false' }, { load: -1 }, { load: NaN }, { load: 0.5 }, { capacity: '2' },
    { capacity: -1 }, { capacity: Number.MAX_SAFE_INTEGER + 1 }, { capabilities: 'dsh' }, { capabilities: [null] }]) {
    assert.throws(() => selectWorker([local, { ...alpha, ...patch }]), invalid);
  }
  assert.throws(() => selectWorker([{ ...local, capacity: 4 }]), invalid);
  for (const options of [null, [], { preferLocal: 1 }, { capability: null }, { target: '' },
    { target: false }, { target: ' alpha' }, { workerId: 'alpha' }]) {
    assert.throws(() => selectWorker(workers, options), invalid);
  }
});
