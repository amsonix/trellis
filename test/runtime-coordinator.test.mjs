import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { cleanup, makeProject, read, replace, write } from './helpers.mjs';
import { approveGate, finishTask, startTask } from '../src/core/mutations.mjs';
import { listRecords, leaseStatus, parseTasks, listEvidence } from '../src/index.mjs';
import { coordinate, runtimeNext } from '../src/runtime/coordinator.mjs';
import { messageChannel } from '../src/runtime/messages.mjs';

const worker = fileURLToPath(new URL('./fixtures/runtime-worker.mjs', import.meta.url));
const assignments = ['T-001', 'T-002', 'T-003'].map(taskId => ({ taskId, host: 'mock', model: 'fake' }));
const tmp = '.trellis/tmp/runtime';

async function board(t, count = 1, ready = true, dependencies = 'T-001, T-002') {
  const root = await makeProject('generic');
  t.after(() => cleanup(root));
  await write(root, 'check.mjs',
    "import {readFileSync} from 'node:fs';const [file,expected]=process.argv.slice(2);if(readFileSync(file,'utf8')!==expected)process.exitCode=1;");
  await replace(root, '.trellis/docs/TASKS.md', /^\| T-001 .*$/m, [
    '| T-001 | M0 | Numbers | executor | pair | - | Pair | node check.mjs pair [2,3] | todo | high | 2026-01-01 | - | ROADMAP#M0/exit-1,PROJECT#AC-1,PROJECT#AC-2 |',
    '| T-002 | M0 | Factor | executor | factor | - | Factor | node check.mjs factor 4 | todo | high | 2026-01-01 | - | ROADMAP#M0/exit-1 |',
    `| T-003 | M0 | Scaled | executor | answer | ${dependencies} | Sum | node check.mjs answer 20 | todo | high | 2026-01-01 | - | ROADMAP#M0/exit-1 |`
  ].slice(0, count).join('\n'));
  if (ready) for (const [id, role] of ['human','architect','architect','human','coordinator'].entries()) {
    await approveGate(root, 'G' + id, { by: role + ':fixture' });
  }
  return root;
}

function adapter(mode, starts) {
  return async ctx => {
    starts.push(ctx.taskId);
    await ctx.process({
      command: process.execPath, args: [worker, '--runtime-worker', mode],
      onStart(io) { io.send(ctx); },
      async onLine(line, io) {
        const reply = await ctx.receive(JSON.parse(line));
        if (reply) io.send(reply);
      }
    });
  };
}

test('only authorized next tasks dispatch, never a gate, dependency or in-progress fallback', async t => {
  const root = await board(t, 1, false);
  const calls = [];
  const opts = { adapters: { mock: adapter('empty', calls) }, assignments };
  assert.equal((await coordinate(root, { ...opts, authorized: true })).needsUser, true);
  const ready = await board(t);
  assert.equal((await coordinate(ready, opts)).phase, 'preview');
  await assert.rejects(readdir(path.join(ready, tmp)), { code: 'ENOENT' });
  await coordinate(ready, { ...opts, authorized: true, assignments: assignments.slice(2) });
  await startTask(ready, 'T-001', { by: 'executor:other' });
  assert.equal((await runtimeNext(ready)).source, undefined);
  await coordinate(ready, { ...opts, authorized: true });
  assert.deepEqual(calls, []);
});

test('a question accepts just one matching reply from its intended pipe', () => {
  const ids = { runId: 'r', attemptId: 'a', taskId: 'T-001' };
  const channel = messageChannel(ids);
  const event = { version: 1, ...ids, messageId: 'm', kind: 'started', payload: {} };
  const accept = (overrides, from = 'host') => channel.accept({ ...event, ...overrides }, from);
  for (const invalid of [{ version: 2 }, { runId: 'b' }, { taskId: 'T-002' }, { attemptId: 'x' },
    { kind: 'custom' }, { payload: { text: 'x'.repeat(65536) } }]) assert.throws(() => accept(invalid));
  accept({});
  assert.throws(() => accept({}));
  const reply = { messageId: 'r1', replyTo: 'q', kind: 'reply', payload: { text: 'ok' } };
  assert.throws(() => accept(reply, 'coordinator'));
  accept({ kind: 'question', messageId: 'q', payload: { text: 'hi' } });
  assert.throws(() => accept(reply));
  assert.throws(() => accept({ ...reply, replyTo: 'false' }, 'coordinator'));
  accept(reply, 'coordinator');
  assert.throws(() => accept({ ...reply, messageId: 'r2' }, 'coordinator'));
  accept({ kind: 'result', messageId: 'done' });
  assert.throws(() => accept({ kind: 'result', messageId: 'again' }));
});

test('two parallel child claims, matching replies, verified reports and dependent consumption', { timeout: 45000 }, async t => {
  const root = await board(t, 3);
  const starts = [];
  const prior = process.env.RUNTIME_TEST_CREDENTIAL;
  process.env.RUNTIME_TEST_CREDENTIAL = 'fixture-secret-key';
  t.after(() => { if (prior == null) delete process.env.RUNTIME_TEST_CREDENTIAL; else process.env.RUNTIME_TEST_CREDENTIAL = prior; });
  let release;
  const barrier = new Promise(resolve => { release = resolve; });
  let simultaneous, snapshot, count = 0;
  const result = await coordinate(root, { assignments, authorized: true, adapters: { mock: adapter('ask', starts) },
    async answer(question) {
      assert.equal(question.payload.text, 'fixture-sensitive-question');
      if (++count === 2) {
        simultaneous = await leaseStatus(root);
        const [name] = (await readdir(path.join(root, tmp))).filter(n => n.endsWith('.json'));
        snapshot = await read(root, path.join(tmp, name));
        if (process.platform !== 'win32') assert.equal((await stat(path.join(root, tmp, name))).mode & 0o077, 0);
        release();
      }
      await barrier;
      return 'proceed';
    }
  });
  assert.equal(result.phase, 'completed', JSON.stringify(result));
  assert.equal(new Set(simultaneous.map(l => l.actor)).size, 2);
  assert.equal(JSON.parse(snapshot).attempts.length, 2);
  assert.deepEqual(starts, assignments.map(a => a.taskId));
  assert.equal(await read(root, 'answer'), '20');
  assert.deepEqual(await leaseStatus(root), []);
  assert.deepEqual(await readdir(path.join(root, tmp)), []);
  for (const attempt of result.attempts) {
    assert.equal(attempt.verified, false);
    assert.match(attempt.reportId, /^RP-/);
    const [evidence] = await listEvidence(root, attempt.taskId);
    assert.equal(evidence.producedBy, attempt.actor);
    assert.deepEqual(attempt.evidenceIds, [evidence.id]);
  }
  assert.doesNotMatch(snapshot + JSON.stringify(result), /fixture-|RUNTIME_TEST_CREDENTIAL/);
  assert.ok(!snapshot.includes(root));
});

function probe(starts) {
  return { command: process.execPath, args: ['-e', 'console.log("ok")'],
    onStart() { starts.push('spawn'); }, onLine(line) { starts.push(line); } };
}

test('same batch pause blocks adapter launch after dependency handoff', async t => {
  const root = await board(t, 3, true, 'T-001');
  const by = 'executor:upstream';
  const { task } = await startTask(root, 'T-001', { by });
  await write(root, 'pair', '[2,3]');
  await finishTask(root, task.id, { by, run: task.verification, disposition: 'clear', report: 'pair' });
  // Disable optional observations so the question precedes the first asynchronous
  // report read, independent of filesystem speed.
  await mkdir(path.join(root, '.trellis/tmp'), { recursive: true });
  await write(root, tmp, 'unavailable');
  for (const payload of [{ needsUser: true }, { type: 'decision' }, { type: 'permission' },
    { type: 'gate' }, { type: 'approval' }, null]) {
    const starts = [];
    const result = await coordinate(root, { assignments, authorized: true, answer: payload ? () => 'ignored' : undefined,
      adapters: { mock: async ctx => {
        starts.push(ctx.taskId);
        if (ctx.taskId === 'T-002') {
          await ctx.emit('started');
          try { await ctx.emit('question', { text: 'Pause', ...payload }); }
          catch (error) { starts.push(error.code); throw error; }
        } else await ctx.process(probe(starts));
      } }
    });
    assert.deepEqual(result.attempts.map(a => a.taskId), ['T-002', 'T-003']);
    assert.deepEqual(starts, ['T-002', 'NEEDS_USER']);
    assert.equal(result.needsUser, true);
    assert.deepEqual(result.attempts.map(a => a.code), ['NEEDS_USER', 'NEEDS_USER']);
  }
  assert.deepEqual(await leaseStatus(root), []);
});

test('same batch pause blocks new processes in an active adapter and retains its lease', async t => {
  const root = await board(t, 2);
  const starts = [];
  let pause, claim;
  const paused = new Promise(resolve => { pause = resolve; });
  const claimed = new Promise(resolve => { claim = resolve; });
  const result = await coordinate(root, { assignments, authorized: true, timeoutMs: 10000,
    answer: () => '   ', adapters: { mock: async ctx => {
      await ctx.emit('started');
      if (ctx.taskId === 'T-001') {
        await claimed;
        try { await ctx.emit('question', { text: 'Continue?' }); }
        finally { pause(); }
      } else {
        await startTask(root, ctx.taskId, { by: ctx.actor });
        claim();
        await paused;
        await ctx.process(probe(starts));
      }
    } }
  });
  assert.deepEqual(starts, []);
  assert.equal(result.needsUser, true);
  assert.deepEqual(result.attempts.map(a => a.code), ['NEEDS_USER', 'NEEDS_USER']);
  assert.deepEqual((await leaseStatus(root)).map(l => l.actor), [result.attempts[1].actor]);
});

for (const [mode, expected] of [['empty','HANDOFF_INCOMPLETE'], ['crash','HOST_EXIT'], ['flood','OUTPUT_LIMIT'],
  ['no-report','HANDOFF_INCOMPLETE'], ['decision','NEEDS_USER'], ['hang','TIMEOUT'], ['ask','CANCELED']]) {
  test('stop without retry or synthetic completion: ' + mode, async t => {
    const root = await board(t);
    const starts = [];
    const controller = new AbortController();
    const result = await coordinate(root, {
      assignments, authorized: true, adapters: { mock: adapter(mode, starts) }, signal: controller.signal,
      timeoutMs: mode === 'hang' ? 1200 : 10000,
      answer() { controller.abort(); return 'proceed'; }
    });
    assert.equal(result.attempts[0].code, expected, JSON.stringify(result));
    assert.notEqual(result.phase, 'completed');
    if (expected === 'CANCELED' || expected === 'TIMEOUT') {
      assert.equal(result.attempts[0].phase, 'stopped');
      assert.equal(result.phase, 'stopped');
      assert.equal(result.needsUser, false);
    }
    assert.deepEqual(starts, ['T-001']);
    if (mode === 'decision') {
      assert.equal(result.needsUser, true);
      assert.equal((await listRecords(root))[0].kind, 'decision');
    }
    if (!['no-report','hang'].includes(mode)) {
      assert.equal((await parseTasks(root)).tasks[0].status, 'in_progress');
      assert.equal((await leaseStatus(root))[0].actor, result.attempts[0].actor);
    }
  });
}

test('STOP_UNCONFIRMED leaves the run unknown and the lease held without retry', {
  skip: process.platform === 'win32', timeout: 15000
}, async t => {
  const root = await board(t);
  const starts = [];
  const controller = new AbortController();
  // Deliver real signals to the fixture, but keep reporting its process group as live.
  const kill = process.kill.bind(process);
  t.mock.method(process, 'kill', (pid, signal) => pid < 0 && signal === 0 || kill(pid, signal));
  const result = await coordinate(root, {
    assignments, authorized: true, adapters: { mock: adapter('ask', starts) }, signal: controller.signal,
    answer() { controller.abort(); return 'proceed'; }
  });
  assert.equal(result.attempts[0].code, 'STOP_UNCONFIRMED');
  assert.equal(result.attempts[0].phase, 'failed');
  assert.equal(result.phase, 'unknown');
  assert.equal(result.needsUser, true);
  assert.deepEqual(starts, ['T-001']);
  assert.equal((await leaseStatus(root))[0].actor, result.attempts[0].actor);
});

test('STOP_UNCONFIRMED takes precedence over a concurrent pause', async t => {
  const root = await board(t);
  let controls;
  const result = await coordinate(root, {
    assignments, authorized: true, onControl(value) { controls = value; },
    adapters: { mock: async () => {
      controls.pause();
      throw Object.assign(Error('unconfirmed'), { code: 'STOP_UNCONFIRMED' });
    } }
  });
  assert.equal(result.phase, 'unknown');
  assert.equal(result.needsUser, true);
});

test('qualified host selection remains resolved and cannot certify a model or expose arbitrary paths', async t => {
  const root = await board(t, 1);
  const model = 'auto/gpt-6.3-astra';
  for (const resolved of [model, 'private/path', 'auto/../file', '/tmp/private', 'auto/sk-sensitive']) {
    const result = await coordinate(root, {
      authorized: true, assignments: [{ taskId: 'T-001', host: 'mock', model }],
      adapters: { mock: async ctx => {
        await ctx.emit('started', { resolved, verified: true });
        await ctx.emit('question', { text: 'Pause', needsUser: true });
      } }
    });
    const [attempt] = result.attempts;
    assert.equal(attempt.resolved, resolved === model ? model : null);
    assert.equal(attempt.verified, false);
    assert.equal(attempt.code, 'NEEDS_USER');
  }
});
