import test from 'node:test';
import assert from 'node:assert/strict';
import { codexAdapter } from '../src/runtime/codex.mjs';
import { runProcess } from '../src/runtime/process.mjs';

// Drive the process boundary locally. No command lookup, user config or model.
const threadId = 'private-thread';
const turnId = 'private-turn';
const prompt = 'private-task';
const model = 'fixture-model';
const context = { threadId, turnId };
const completed = (status = 'completed', id = turnId) => ({
  method: 'turn/completed', params: { threadId, turn: { id, status } }
});
const message = (body, turn = turnId) => ({
  method: 'item/completed', params: { threadId, turnId: turn,
    item: { type: 'agentMessage', phase: 'final_answer', text: JSON.stringify(body) } }
});

function fixture() {
  const sent = [], events = [];
  let ended = false;
  const io = { send: packet => sent.push(JSON.parse(JSON.stringify(packet))), end() { ended = true; } };
  const controller = new AbortController();
  async function run(script, { resolved = model, rounds = 2 } = {}) {
    return codexAdapter({
      root: '.', model, prompt, signal: controller.signal, maxRounds: rounds,
      async emit(kind, payload = {}) {
        events.push({ kind, payload });
        if (payload.needsUser) throw Error('NEEDS_USER');
        if (kind === 'question') return { kind: 'reply', payload: { text: 'answer' } };
      },
      async process(spec) {
        assert.equal(spec.command, 'codex');
        assert.deepEqual(spec.args, ['app-server', '--listen', 'stdio://']);
        assert.ok(!JSON.stringify(spec.args).includes(prompt));
        const line = packet => spec.onLine(JSON.stringify(packet), io);
        const response = result => line({ id: sent.at(-1).id, result });
        await spec.onStart(io);
        assert.equal(sent[0].method, 'initialize');
        await response({ userAgent: 'codex/0.180.0' });
        assert.equal(sent[1].method, 'initialized');
        assert.equal(sent[2].method, 'thread/start');
        assert.equal(sent[2].params.model, model);
        assert.equal(sent[2].params.ephemeral, true);
        await response({ thread: { id: threadId }, model: resolved, modelProvider: 'fixture' });
        assert.equal(sent.at(-1).method, 'turn/start');
        assert.equal(sent.at(-1).params.threadId, threadId);
        assert.equal(sent.at(-1).params.input[0].text, prompt);
        await response({ turn: { id: turnId, status: 'inProgress' } });
        await script({ line, response, stop: () => spec.onStop(io) });
      }
    });
  }
  return { run, sent, events, controller, get ended() { return ended; } };
}

test('Codex binds tool questions, continues a bounded turn and only emits a sanitized result after close', async () => {
  const f = fixture();
  await f.run(async ({ line, response }) => {
    await line({ method: 'item/completed', params: { ...context,
      item: { type: 'agentMessage', phase: 'partial_answer', text: 'private-data' } } });
    await line({ method: 'item/tool/requestUserInput', id: 89,
      params: { ...context, questions: [{ id: 'field', question: 'which?', isSecret: false }] } });
    assert.deepEqual(f.sent.at(-1), { id: 89, result: { answers: { field: { answers: ['answer'] } } } });
    await line(message({ kind: 'question', text: 'again?', needsUser: false }));
    await line(completed());
    assert.equal(f.sent.at(-1).method, 'turn/start');
    assert.match(f.sent.at(-1).params.input[0].text, /answer/);
    await response({ turn: { id: 'second', status: 'inProgress' } });
    await line(message({ kind: 'result', verified: true, extra: 'private-data' }, 'second'));
    await line(completed('completed', 'second'));
    assert.equal(f.ended, true);
    assert.equal(f.events.some(e => e.kind === 'result'), false);
  });
  assert.deepEqual(f.events.map(e => e.kind), ['started', 'question', 'question', 'result']);
  assert.equal(f.events[0].payload.resolved, model);
  assert.equal(f.events.at(-1).payload.verified, false);
  assert.doesNotMatch(JSON.stringify(f.events), /private-/);
});

test('model mismatch, rerouting, secret input and permissions require a person without replying', async () => {
  for (const packet of [null,
    { method: 'model/rerouted', params: { ...context, fromModel: model, toModel: 'other' } },
    { method: 'item/tool/requestUserInput', id: 4, params: { ...context,
      questions: [{ id: 'key', question: 'private-secret', isSecret: true }] } },
    { method: 'item/commandExecution/requestApproval', id: 6, params: context }
  ]) {
    const f = fixture();
    await assert.rejects(f.run(({ line }) => line(packet), { resolved: packet ? model : 'other' }), /NEEDS_USER/);
    assert.equal(f.sent.at(-1).method, packet ? 'turn/start' : 'thread/start');
    assert.equal(f.events.at(-1).payload.needsUser, true);
    assert.doesNotMatch(JSON.stringify(f.events), /private-|"verified":true/);
  }
});

test('interrupt addresses only the active turn and late completion cannot become a result', async () => {
  const f = fixture();
  await assert.rejects(f.run(async ({ stop, line }) => {
    f.controller.abort();
    await stop();
    assert.equal(f.sent.at(-1).method, 'turn/interrupt');
    assert.deepEqual(f.sent.at(-1).params, context);
    await line(message({ kind: 'result' }));
    await line(completed());
  }), { name: 'AbortError' });
  assert.equal(f.events.some(e => e.kind === 'result'), false);
});

test('Codex rejects invalid, cross-turn, duplicate, failed and incomplete output even on exit zero', async () => {
  for (const packets of [[], [{ id: 'wrong', result: {} }], [{ id: 3, error: { message: 'private-log' } }],
    [{ method: 'error', params: { ...context, willRetry: true } }, message({ kind: 'result' }), completed()],
    [{ jsonrpc: '1.0', method: 'turn/completed', params: context }], [completed()],
    [message({ kind: 'result' }), completed('interrupted')], [message({ kind: 'result' }), completed('failed')],
    [message({ kind: 'result' }), completed('completed', 'other')], [message({ kind: 'result' }), completed(), completed()],
    [message({ kind: 'question', text: 'again?', needsUser: false }), completed()],
    [message({ kind: 'result' }, 'other'), completed()], [message({ kind: 'unknown' }), completed()]]) {
    const f = fixture();
    await assert.rejects(f.run(async ({ line }) => { for (const p of packets) await line(p); }, { rounds: 1 }), /HOST_PROTOCOL|ROUND_LIMIT/);
    assert.equal(f.events.some(e => e.kind === 'result'), false);
    assert.equal(f.sent.filter(p => p.method === 'turn/start').length, 1);
  }
});

test('stdio framing waits for process close and refuses torn output or nonzero exit', async () => {
  const worker = [
    "const reader = require('node:readline').createInterface({input: process.stdin});",
    "function send(obj) { const line = JSON.stringify(obj); process.stdout.write(line.slice(0, 3)); console.log(line.slice(3)); }",
    "reader.on('line', line => {",
    "  const {method, id, params} = JSON.parse(line);",
    "  if (method === 'initialize') send({id, result:{userAgent:'codex/0.180.0'}});",
    "  if (method === 'thread/start') send({id, result:{thread:{id:'private-thread'}, model:params.model}});",
    "  if (method === 'turn/start') {",
    "    send({id, result:{turn:{id:'private-turn', status:'inProgress'}}});",
    '    send(' + JSON.stringify(message({ kind: 'result' })) + ');',
    '    send(' + JSON.stringify(completed()) + ');',
    "    if (process.argv[1] === 'torn') process.stdout.write('{');",
    "    if (process.argv[1] === 'crash') process.exitCode = 9;",
    '  }',
    '});'
  ].join(' ');
  for (const mode of ['ok', 'crash', 'torn']) {
    const signal = AbortSignal.timeout(8000);
    const events = [];
    const result = codexAdapter({ signal, prompt, model, root: '.', maxRounds: 1,
      emit(kind) { events.push(kind); },
      process(spec) {
        return runProcess({ ...spec, command: process.execPath, args: ['-e', worker, mode] },
          { signal, root: '.', attemptId: 'fixture' });
      }
    });
    if (mode === 'ok') await result;
    else await assert.rejects(result, { code: mode === 'crash' ? 'HOST_EXIT' : 'HOST_PROTOCOL' });
    assert.deepEqual(events, mode === 'ok' ? ['started', 'result'] : ['started']);
  }
});
