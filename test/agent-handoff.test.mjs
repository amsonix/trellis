import test from 'node:test';
import assert from 'node:assert/strict';
import { fork, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { reportTask } from '../src/core/mutations.mjs';
import { cleanup, read, replace, write } from './helpers.mjs';

const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));
const env = { PATH: process.env.PATH, USER: 'fixture', USERNAME: 'fixture' };
if (process.platform === 'win32') Object.assign(env, { SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec });

function cli(dir, args, refusal = null) {
  const result = spawnSync(process.execPath, [bin, ...args, '--dir', dir, '--json'], {
    cwd: dir, env, encoding: 'utf8', timeout: 30_000
  });
  if (result.error) throw result.error;
  const { ok, data, error } = JSON.parse(result.stdout);
  assert.equal(result.status, refusal ? 3 : 0, `${args[0]} ${args[1]}: ${error?.code}`);
  assert.equal(ok, !refusal);
  if (refusal) assert.equal(error.code, refusal);
  return refusal ? error.details : data;
}

// The verifier knows the fixture contract, not the consumer's implementation.
const verifier = `
import { readFileSync } from 'node:fs';
const load = file => JSON.parse(readFileSync(file, 'utf8'));
switch (process.argv[2]) {
  case 'T-001': process.exitCode = JSON.stringify(load('numbers.json')) === '[2,3]' ? 0 : 1; break;
  case 'T-002': process.exitCode = load('factor.json') === 4 ? 0 : 1; break;
  case 'T-003': {
    const [x, y] = load('numbers.json');
    if (load('answer.json') !== (x + y) * load('factor.json')) {
      console.log('STALE_ANSWER');
      process.exitCode = 1;
    }
    break;
  }
  default: process.exitCode = 2;
}
`;

async function fixture(dir) {
  cli(dir, ['init', '--profile', 'generic', '--name', 'handoff']);
  await write(dir, 'verify.mjs', verifier);
  await replace(dir, '.trellis/docs/TASKS.md', /^\| T-001 .*$/m, [
    '| T-001 | M0 | Numbers | executor | numbers.json | - | Pair | node verify.mjs T-001 | todo | high | 2026-01-01 | - | ROADMAP#M0/exit-1,PROJECT#AC-1,PROJECT#AC-2 |',
    '| T-002 | M0 | Factor | executor | factor.json | - | Multiplier | node verify.mjs T-002 | todo | high | 2026-01-01 | - | ROADMAP#M0/exit-1 |',
    '| T-003 | M0 | Answer | executor | answer.json | T-001, T-002 | Scaled sum | node verify.mjs T-003 | todo | high | 2026-01-01 | - | ROADMAP#M0/exit-1 |',
    '| T-004 | M0 | Conflict probe | executor | numbers.json | - | Probe | manual | todo | low | 2026-01-01 | - | ROADMAP#M0/exit-1 |'
  ].join('\n'));
  for (const [gate, by] of [
    ['G0', 'human:fixture'], ['G1', 'architect:fixture'], ['G2', 'architect:fixture'],
    ['G3', 'human:fixture'], ['G4', 'coordinator:fixture']
  ]) cli(dir, ['gate', gate, '--approve', '--by', by]);
}

// Run this same module as two persistent clients. Neither may finish until the
// parent has observed both leases in a single read and released the barrier.
function worker(dir, by) {
  let task, report;
  process.on('message', async (command) => {
    if (command === 'finish') {
      const done = cli(dir, ['task', 'finish', task.id, '--by', by, '--run', task.verification, '--clear', '--report', report]);
      process.send({ report: done.report.id, evidence: done.evidence.id });
      return;
    }
    const started = cli(dir, ['task', 'start', command, '--by', by]);
    task = started.task;
    const [file] = task.scope;
    report = file;
    if (task.id === 'T-003') {
      const inputs = [], ids = [];
      for (const id of task.dependsOn) {
        const upstream = cli(dir, ['task', 'show', id, '--context']);
        assert.equal(upstream.task.status, 'done');
        const archived = cli(dir, ['task', 'report-show', upstream.reports.latest.id]);
        assert.equal(archived.taskId, id);
        assert.deepEqual([archived.text], upstream.task.scope);
        inputs.push(JSON.parse(await read(dir, archived.text)));
        ids.push(archived.id);
      }
      const [numbers, factor] = inputs;
      await write(dir, file, JSON.stringify(numbers.reduce((sum, n) => sum + n * factor, 0)));
      report = `${file} from ${ids.join(', ')}`;
    } else {
      await write(dir, file, task.id === 'T-001' ? '[2,3]' : '4');
    }
    process.send(started.lease);
  });
}

function client(dir, by) {
  const child = fork(fileURLToPath(import.meta.url), ['--handoff-worker', by], {
    cwd: dir, env, execArgv: [], timeout: 90_000
  });
  // The workers inherit stdio. Wait for the process itself, not the streams
  // shared with the test runner after the parent disconnects the IPC channel.
  const exited = once(child, 'exit');
  return {
    pid: child.pid,
    async request(command) {
      const reply = once(child, 'message');
      child.send(command);
      const [value] = await Promise.race([reply, exited.then(([code]) => assert.fail(`${by} exited: ${code}`))]);
      return value;
    },
    async stop() {
      if (child.connected) child.disconnect();
      const [code, signal] = await exited;
      assert.equal(code, 0, `${by} stopped unexpectedly: ${signal ?? code}`);
    }
  };
}

async function checkStaleAnswers(dir) {
  // Mutate copies only: never rewrite a finished producer's leased output.
  const copy = path.join(dir, 'controls');
  await mkdir(copy);
  await copyFile(path.join(dir, 'answer.json'), path.join(copy, 'answer.json'));
  for (const [numbers, factor] of [['[2,5]', '4'], ['[2,3]', '6']]) {
    await write(copy, 'numbers.json', numbers);
    await write(copy, 'factor.json', factor);
    const result = spawnSync(process.execPath, ['../verify.mjs', 'T-003'], { cwd: copy, env, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.equal(result.stdout.trim(), 'STALE_ANSWER');
  }
}

if (process.argv[2] === '--handoff-worker' && process.send) {
  worker(process.cwd(), process.argv[3]);
} else test('two offline clients hold disjoint leases and hand off both reports and artifacts', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'trellis-handoff-'));
  const clients = [];
  t.after(async () => {
    try {
      await Promise.all(clients.map((child) => child.stop()));
    } finally {
      await cleanup(dir);
    }
  });
  await fixture(dir);
  const next = () => {
    const batch = cli(dir, ['next', '--batch', '2', '--role', 'executor', '--context']);
    assert.equal(batch.kind, 'tasks');
    assert.equal(batch.source, 'ready');
    return batch.tasks.map(({ id }) => id);
  };
  const leases = () => cli(dir, ['lease', 'status']).items.sort((a, b) => a.taskId.localeCompare(b.taskId));
  const batch = next();
  assert.deepEqual(batch, ['T-001', 'T-002']);
  const actors = ['executor:a', 'executor:b'];
  for (const actor of actors) clients.push(client(dir, actor));
  const [a, b] = clients;
  assert.notEqual(a.pid, b.pid);
  const held = await Promise.all([a.request(batch[0]), b.request(batch[1])]);
  assert.deepEqual(leases(), held);
  assert.deepEqual(held.map(({ taskId, actor, domains }) => [taskId, actor, domains]), [
    ['T-001', actors[0], ['numbers.json']], ['T-002', actors[1], ['factor.json']]
  ]);

  const board = await read(dir, '.trellis/docs/TASKS.md');
  const probe = id => ['task', 'claim', id, '--by', 'executor:probe'];
  const conflict = cli(dir, probe('T-004'), 'LEASE_CONFLICT');
  assert.equal(conflict.conflicts[0].taskId, 'T-001');
  assert.deepEqual(cli(dir, probe('T-003'), 'TASK_BLOCKED_BY_DEPENDENCY').waitingOn, batch);
  // CLI report --state done is a usage error; exercise the actual zero-evidence guard.
  await assert.rejects(reportTask(dir, 'T-001', { state: 'done', by: actors[0] }),
    err => err.code === 'EVIDENCE_REQUIRED' && err.details.checks.some(c => c.code === 'EVIDENCE_MISSING'));
  assert.equal(await read(dir, '.trellis/docs/TASKS.md'), board);
  assert.deepEqual(leases(), held);
  cli(dir, ['task', 'cancel', 'T-004', '--by', 'coordinator:fixture', '--reason', 'Probe complete']);

  const first = await a.request('finish');
  assert.deepEqual(cli(dir, probe('T-003'), 'TASK_BLOCKED_BY_DEPENDENCY').waitingOn, ['T-002']);
  assert.deepEqual(leases(), [held[1]]);
  const second = await b.request('finish');
  assert.deepEqual(leases(), []);
  const downstream = next();
  assert.deepEqual(downstream, ['T-003']);
  const last = await b.request(downstream[0]);
  assert.equal(last.actor, actors[1]);
  assert.deepEqual(leases(), [last]);
  assert.equal(JSON.parse(await read(dir, 'answer.json')), 20);
  await checkStaleAnswers(dir);
  const third = await b.request('finish');
  assert.deepEqual(leases(), []);

  const results = [first, second, third];
  assert.equal(new Set(results.map(r => r.report)).size, 3);
  for (const [i, id] of [...batch, ...downstream].entries()) {
    const shown = cli(dir, ['task', 'show', id, '--context']);
    assert.equal(shown.task.status, 'done');
    assert.deepEqual(shown.evidence, { active: 1, passing: [results[i].evidence], failing: [] });
    assert.equal(shown.reports.latest.id, results[i].report);
    assert.equal(shown.reports.latest.by, i === 0 ? actors[0] : actors[1]);
    cli(dir, ['verify', id]);
  }
  const report = cli(dir, ['task', 'report-show', third.report]);
  assert.equal(report.text, `answer.json from ${first.report}, ${second.report}`);
});
