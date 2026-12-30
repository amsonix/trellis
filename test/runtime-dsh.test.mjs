import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runProcess } from '../src/runtime/process.mjs';
import { dshAdapter } from '../src/runtime/dsh.mjs';

const sessionId = 'session-12345678-1234-4321-8123-123456789abc';
const start = { type: 'session', sessionId, cwd: 'private-directory' };
const final = (body, kind = 'completed') => ({ type: 'final', sessionId, reason: { kind }, text: JSON.stringify(body) });
const result = final({ kind: 'result', verified: true, resolved: 'private-model' });
const ask = final({ kind: 'question', text: '数值?', needsUser: false });

function fixture(rounds, options = {}) {
  const events = [], launches = [], controller = new AbortController();
  const run = () => dshAdapter({
    prompt: 'private-task', signal: controller.signal,
    model: options.model ?? 'configured', maxRounds: options.maxRounds ?? 2,
    async emit(kind, payload) {
      events.push({ kind, payload });
      if (payload.needsUser) throw Error('NEEDS_USER');
      if (kind === 'question') return { kind: 'reply', payload: { text: '2' } };
    },
    async process(spec) {
      const round = rounds[launches.length];
      const input = [];
      launches.push({ command: spec.command, args: spec.args, input });
      await spec.onStart({ send: value => input.push(value), end: () => input.push(null) });
      for (const event of round) await spec.onLine(typeof event === 'string' ? event : JSON.stringify(event));
      assert.equal(events.some(e => e.kind === 'result'), false);
      if (options.abort) controller.abort();
      if (options.crash) throw Object.assign(Error('HOST_EXIT'), { code: 'HOST_EXIT' });
    }
  });
  return { events, launches, run };
}

test('DSH turns close stdin, rejoin only the observed session after exit and leave model unverified', async () => {
  const f = fixture([[start, { type: 'text', text: 'private-content' }, ask], [start, result]]);
  await f.run();
  assert.equal(f.launches.length, 2);
  assert.deepEqual(f.launches[0], { command: 'dsh', args: ['headless', '--json', '-'], input: ['private-task', null] });
  assert.deepEqual(f.launches[1].args, ['headless', '--json', '--session-id', sessionId, '-']);
  assert.match(f.launches[1].input[0], /2/);
  assert.equal(f.launches[1].input[1], null);
  assert.deepEqual(f.events.map(e => e.kind), ['started', 'question', 'result']);
  assert.equal(f.events[1].payload.text, '数值?');
  assert.equal(f.events[2].payload.verified, false);
  assert.doesNotMatch(JSON.stringify(f.events), /private-|session-|"resolved":"/);
});

test('only completed, matched and unique finals plus successful process exit can return a result', async () => {
  for (const events of [[], [result], [start], [start, start, result], [start, result, result],
    [start, result, { type: 'status' }], [start, { ...result, sessionId: 'other' }],
    [start, { ...result, truncated: true }], [start, final({ kind: 'result' }, 'aborted')],
    [start, { ...result, reason: null }], [start, { ...result, text: 'private-log' }],
    [start, { type: 'error', message: 'private-log' }], [start, { type: 'unexpected' }, result],
    [start, { type: 'tool_result', status: 'completed' }], [start, '{"private-log"'],
    [start, final({ kind: 'question', text: 'x'.repeat(65536), needsUser: false })]]) {
    const f = fixture([events]);
    await assert.rejects(f.run(), /HOST_PROTOCOL|OUTPUT_LIMIT/);
    assert.equal(f.events.some(e => e.kind === 'result'), false);
    assert.doesNotMatch(JSON.stringify(f.events), /private-/);
  }
  const f = fixture([[start, result]], { crash: true });
  await assert.rejects(f.run(), /HOST_EXIT/);
  assert.deepEqual(f.events.map(e => e.kind), ['started']);
});

test('no automatic approval, late result, over-budget continuation or unselectable model', async () => {
  const permission = final({ kind: 'question', text: 'private-secret', type: 'permission', needsUser: false });
  const unavailable = { type: 'tool_result', error: { code: 'APPROVAL_UNAVAILABLE', reason: 'private-tool' } };
  for (const [event, options, error] of [[permission, {}, /NEEDS_USER/], [unavailable, {}, /NEEDS_USER/],
    [ask, { maxRounds: 1 }, /ROUND_LIMIT/],
    [result, { abort: true }, /abort/i], [ask, { abort: true }, /abort/i], [result, { model: 'other' }, /HOST_PROTOCOL/]]) {
    const f = fixture([[start, event]], options);
    await assert.rejects(f.run(), error);
    assert.equal(f.launches.length, options.model ? 0 : 1);
    assert.equal(f.events.some(e => e.kind === 'result'), false);
    assert.doesNotMatch(JSON.stringify(f.events), /private-/);
  }
});

test('a resumed round cannot switch sessions or accept a late response after cancellation', async () => {
  const changed = { ...start, sessionId: sessionId.replace('1234', '2222') };
  const f = fixture([[start, ask], [changed, { ...result, sessionId: changed.sessionId }]]);
  await assert.rejects(f.run(), /HOST_PROTOCOL/);
  assert.deepEqual(f.events.map(e => e.kind), ['started', 'question']);
  const controller = new AbortController();
  let launches = 0;
  await assert.rejects(dshAdapter({
    signal: controller.signal, model: 'configured', prompt: 'task', maxRounds: 2,
    async emit(kind) {
      if (kind === 'question') {
        controller.abort();
        return { kind: 'reply', payload: { text: 'late' } };
      }
    },
    async process({ onLine }) {
      launches++;
      await onLine(JSON.stringify(start));
      await onLine(JSON.stringify(ask));
    }
  }), { name: 'AbortError' });
  assert.equal(launches, 1);
});

test('offline child splits UTF-8 NDJSON, reports no raw data and rejects a torn stream', async t => {
  const root = await mkdtemp(join(tmpdir(), 'trellis-dsh-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  for (const torn of [false, true]) {
    const events = [];
    const signal = new AbortController().signal;
    const run = dshAdapter({ prompt: 'private-task', model: 'configured', signal, maxRounds: 2,
      async emit(kind, payload) {
        events.push({ kind, payload });
        if (kind === 'question') return { kind: 'reply', payload: { text: '2' } };
      },
      process(spec) {
        const last = spec.args.includes('--session-id') ? result : ask;
        const stream = [start, { type: 'thinking', text: 'private-reasoning' }, { type: 'tool_call', input: 'private-data' },
          { type: 'status', phase: 'turn_end' }, last].map(e => JSON.stringify(e)).join('\r\n');
        const script = [
          'process.stdin.resume();',
          'const chunk = Buffer.from(' + JSON.stringify(stream + (torn ? '' : '\n')) + ');',
          "const cut = chunk.indexOf('数') + 1;",
          'process.stdout.write(chunk.subarray(0, cut));',
          'setTimeout(() => process.stdout.write(chunk.subarray(cut)), 20);'
        ].join('\n');
        return runProcess({ ...spec, env: {}, command: process.execPath, args: ['-e', script] },
          { root, signal, attemptId: 'fixture' });
      }
    });
    if (torn) await assert.rejects(run, /HOST_PROTOCOL/);
    else await run;
    assert.deepEqual(events.map(e => e.kind), torn ? ['started'] : ['started', 'question', 'result']);
    if (!torn) assert.equal(events[1].payload.text, '数值?');
    assert.doesNotMatch(JSON.stringify(events), /private-|session-/);
    assert.deepEqual(await readdir(root), []);
  }
});

test('cancelling an offline child stops a hanging headless process without restarting', { timeout: 10000 }, async () => {
  const controller = new AbortController();
  const signal = controller.signal;
  const events = [];
  let count = 0;
  const run = dshAdapter({ prompt: 'task', model: 'configured', signal, maxRounds: 2,
    async emit(kind) {
      events.push(kind);
      controller.abort(Object.assign(Error('CANCELED'), { code: 'CANCELED' }));
    },
    process(spec) {
      count++;
      const script = 'console.log(' + JSON.stringify(JSON.stringify(start)) + '); setTimeout(() => {}, 15000)';
      return runProcess({ ...spec, env: {}, command: process.execPath, args: ['-e', script] },
        { root: '.', signal, attemptId: 'fixture' });
    }
  });
  await assert.rejects(run, { code: 'CANCELED' });
  assert.deepEqual(events, ['started']);
  assert.equal(count, 1);
});
