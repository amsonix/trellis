// Check the arithmetic independently. Host receipts and reports require separate review.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

function readArtifact(dir, name) {
  const file = join(dir, name);
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > 4096) throw new Error('INVALID_FILE');
  const text = readFileSync(file, 'utf8');
  // Reject fractional or exponent literals before JSON.parse can round them.
  if (/[.eE]/.test(text)) throw new Error('INVALID_INPUT');
  return JSON.parse(text);
}

function checkAnswer([x, y], factor, answer) {
  if ((BigInt(x) + BigInt(y)) * BigInt(factor) !== BigInt(answer)) {
    throw new Error('STALE_ANSWER');
  }
}

function verify(numbers, factor, answer) {
  if (!Array.isArray(numbers) || numbers.length !== 2 ||
      ![...numbers, factor, answer].every(Number.isSafeInteger)) {
    throw new Error('INVALID_INPUT');
  }
  const [x, y] = numbers;
  // A zero multiplier or sum would mask a change to the other input.
  if (factor === 0 || x === -y) throw new Error('DEGENERATE_INPUT');
  checkAnswer(numbers, factor, answer);
  assert.throws(() => checkAnswer([-x, -y], factor, answer), { message: 'STALE_ANSWER' });
  assert.throws(() => checkAnswer(numbers, -factor, answer), { message: 'STALE_ANSWER' });
}

function selfTest() {
  const pair = Object.freeze([2, 3]);
  verify(pair, 4, 20);
  verify([7, -2], -3, -15);
  assert.throws(() => verify([2, 5], 4, 20), /STALE_ANSWER/);
  assert.throws(() => verify(pair, 5, 20), /STALE_ANSWER/);
  assert.throws(() => verify(pair, 4, 21), /STALE_ANSWER/);
  assert.throws(() => verify([2, -2], 4, 0), /DEGENERATE_INPUT/);
  assert.throws(() => verify(pair, 0, 0), /DEGENERATE_INPUT/);
  assert.throws(() => verify([2, 3, 4], 4, 20), /INVALID_INPUT/);
  assert.throws(() => verify(pair, '4', 20), /INVALID_INPUT/);
  assert.throws(() => verify(pair, 4, 2 ** 53), /INVALID_INPUT/);
}

// One provider response per collector. Only the authorized observer can attest
// to the origin of these events. No configuration or assistant text is evidence.
function requireReceipt(condition) {
  if (!condition) throw new Error('INVALID_RECEIPT');
}

function digest(value) {
  requireReceipt(typeof value === 'string' && value.length <= 512 && value.trim() &&
    value.trim() === value && !/\p{Cc}/u.test(value));
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

function modelFields(host, model) {
  const modelSha256 = digest(model);
  requireReceipt(!['other', 'unknown', 'configured'].includes(model));
  // Keep exact version fingerprints even when a new name is unsafe to print.
  const printable = host === 'codex' ? /^gpt-6\.3-astra(?:-\d{4}-\d{2}-\d{2})?$/
    : /^(?:hunyuan[/-])?hy4(?:\.1)?-flash(?:-\d{8}|-\d{4}-\d{2}-\d{2})?$/;
  return { modelSha256, reportedModel: printable.test(model) ? model : null };
}

// Restrict the isolated OpenCode Go observer before it reads response chunks.
// The installed plugin and the public model catalog use different base paths.
export function isGoChatRequest(request) {
  return request?.method === 'POST' && request.origin === 'https://opencode.ai' &&
    (request.path === '/inference/go/v1/chat/completions' ||
      request.path === '/inference/go/openai/v1/chat/completions');
}

export function createReceipt(host) {
  requireReceipt(host === 'codex' || host === 'dsh');
  let responseRef, fields, complete = false, usageSeen = false, invalid = false;
  function add(event) {
    requireReceipt(!invalid && event && !event.error);
    const codex = host === 'codex';
    const data = codex ? event.response : event;
    requireReceipt(data && !data.error);
    const ref = digest(data.id);
    requireReceipt(!responseRef || ref === responseRef);
    if (codex) {
      requireReceipt(!complete && event.type === (responseRef ? 'response.completed' : 'response.created'));
      complete = event.type === 'response.completed';
      requireReceipt(!complete || data.status === undefined || data.status === 'completed');
    } else {
      requireReceipt(Array.isArray(data.choices) && data.choices.length <= 1);
      // The only permitted trailing chunk is the optional usage summary.
      if (complete) {
        requireReceipt(!usageSeen && !data.choices.length && data.usage);
        usageSeen = true;
      } else {
        requireReceipt(data.choices.length === 1 && data.choices[0] && typeof data.choices[0] === 'object');
      }
      const reason = data.choices[0]?.finish_reason;
      if (reason != null) {
        requireReceipt(['stop', 'tool_calls', 'function_call'].includes(reason));
        complete = true;
      }
    }
    responseRef = ref;
    const values = [data.model, data.headers?.['openai-model']];
    if (codex) values.push(event.headers?.['openai-model']);
    // A selection or creation event alone cannot identify a completed response.
    if (complete && !usageSeen) requireReceipt(values.some(value => value !== undefined));
    for (const value of values) {
      if (value === undefined) continue;
      const next = modelFields(host, value);
      requireReceipt(!fields || fields.modelSha256 === next.modelSha256);
      fields = next;
    }
  }
  return {
    push(event) {
      try { add(event); } catch { invalid = true; throw new Error('INVALID_RECEIPT'); }
    },
    finish() {
      requireReceipt(!invalid && complete && fields);
      invalid = true;
      return { host, source: host === 'codex' ? 'responses' : 'chat.completions',
        responseRef, ...fields, verified: false };
    }
  };
}

export function summarizeReceipt({ host, taskId, attemptId, sessionId, turnId, events }) {
  requireReceipt(host === 'codex' ? taskId === 'T-001' : ['T-002', 'T-003'].includes(taskId));
  requireReceipt(Array.isArray(events));
  const collector = createReceipt(host);
  for (const event of events) collector.push(event);
  const turn = host === 'dsh' && Number.isSafeInteger(turnId) && turnId > 0 ? String(turnId) : turnId;
  return { taskId, attemptRef: digest(attemptId), sessionRef: digest(sessionId), turnRef: digest(turn),
    ...collector.finish() };
}

const isDigest = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

function compareReference({ responseRef, modelSha256, responseId, model }) {
  requireReceipt([responseRef, modelSha256].every(isDigest));
  return digest(responseId) === responseRef && digest(model) === modelSha256;
}

// Compare an independently supplied set of hashed output IDs from one session.
// Output items can help correlate records but do not identify a serving model.
function compareItems({ sessionRef, itemRefs, itemSetSha256 }) {
  requireReceipt(isDigest(sessionRef) && isDigest(itemSetSha256));
  requireReceipt(Array.isArray(itemRefs) && itemRefs.length > 0 && itemRefs.every(isDigest));
  requireReceipt(new Set(itemRefs).size === itemRefs.length);
  const hash = createHash('sha256').update(sessionRef);
  for (const ref of [...itemRefs].sort()) hash.update('\n').update(ref);
  return hash.digest('hex') === itemSetSha256;
}

// Match the Codex leg of this fixture against a scoped Magpie projection.
// The observer's response.model corresponds to req, not necessarily served.
function compareGateway({ sessionRef, modelSha256, responseRefs, records }) {
  requireReceipt(isDigest(sessionRef) && isDigest(modelSha256) && Array.isArray(records));
  requireReceipt(Array.isArray(responseRefs) && responseRefs.length > 0 && responseRefs.every(isDigest));
  const remaining = new Set(responseRefs);
  requireReceipt(remaining.size === responseRefs.length);
  if (records.length !== remaining.size) return false;
  for (const row of records) {
    if (row?.status !== 200 || row.upstream_status !== 200 ||
        row.asked_effort !== 'high' || row.effort !== 'high' ||
        row.served !== 'gpt-6.3-astra' || row.model !== row.served ||
        digest(row.native_session) !== sessionRef || digest(row.req) !== modelSha256 ||
        !remaining.delete(digest(row.response_id))) return false;
  }
  return remaining.size === 0;
}

// Compare one terminal Go Responses request per DSH turn in the A/B/C fixture.
// The last token precedes the local message. Gateway accounting may finish later.
function compareGo({ expected, records }) {
  requireReceipt(Array.isArray(expected) && expected.length === 2 && Array.isArray(records));
  const remaining = new Map();
  const usage = ['inputTokens', 'outputTokens', 'cacheReadTokens', 'reasoningTokens'];
  for (const step of expected) {
    requireReceipt(['T-002', 'T-003'].includes(step?.taskId) && isDigest(step.sessionRef) && isDigest(step.requestRef));
    requireReceipt(['stepStartedAt', 'messageAt', 'closedAt', ...usage].every(key =>
      Number.isSafeInteger(step[key]) && step[key] >= 0));
    requireReceipt(step.stepStartedAt <= step.messageAt && step.messageAt <= step.closedAt);
    remaining.set(step.sessionRef, step);
  }
  requireReceipt(remaining.size === 2 && expected[0].taskId !== expected[1].taskId &&
    expected[0].requestRef !== expected[1].requestRef);
  if (records.length !== remaining.size) return false;
  for (const { event: e } of records) {
    if (!e || e.category !== 'inference' || e.product !== 'go' || e.provider !== 'opencode' ||
        e.method !== 'POST' || e.path !== '/inference/go/openai/v1/responses' ||
        e.protocol !== 'openai-responses' || e.transport !== 'websocket' || e.stream !== true ||
        e.statusCode !== 200 || e.outcome !== 'succeeded' || e.finish?.reason !== 'stop' ||
        e.requestedModel !== 'hy4-flash' || e.model !== e.requestedModel ||
        e.reasoningMode !== 'effort' || e.reasoningEffort !== 'high' ||
        e.attemptCount !== 1 || !Array.isArray(e.attempts) || e.attempts.length !== 1) return false;
    const [attempt] = e.attempts;
    if (attempt?.provider !== e.provider || attempt.model !== e.model || attempt.statusCode !== 200 ||
        e.sessionID !== e.requestHeaders?.['x-opencode-session'] || e.requestID !== e.id) return false;
    const ref = digest(e.sessionID);
    const step = remaining.get(ref);
    if (!step || digest(e.requestID) !== step.requestRef || e.cacheWriteTokens !== 0 ||
        usage.some(key => e[key] !== step[key])) return false;
    const times = [step.stepStartedAt, e.startedAt, e.firstTokenAt, e.lastTokenAt, e.finishedAt, step.closedAt];
    if (!times.every((time, i) => Number.isSafeInteger(time) && (!i || time >= times[i - 1])) ||
        e.lastTokenAt > step.messageAt || e.finishedAt - e.startedAt !== e.durationMs) return false;
    remaining.delete(ref);
  }
  return remaining.size === 0;
}

async function readReceiptInput() {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    requireReceipt(bytes <= 1024 * 1024);
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function goRequestTests() {
  const expected = ['T-002', 'T-003'].map((taskId, i) => ({
    taskId, sessionRef: digest('session' + i), requestRef: digest('request' + i),
    stepStartedAt: 100, messageAt: 180, closedAt: 200,
    inputTokens: 12 + i, outputTokens: 5, cacheReadTokens: 24, reasoningTokens: 3
  }));
  const records = expected.map((step, i) => ({ event: {
    sessionID: 'session' + i, requestHeaders: { 'x-opencode-session': 'session' + i },
    id: 'request' + i, requestID: 'request' + i, category: 'inference', product: 'go',
    method: 'POST', path: '/inference/go/openai/v1/responses', protocol: 'openai-responses',
    stream: true, transport: 'websocket', outcome: 'succeeded', statusCode: 200,
    provider: 'opencode', requestedModel: 'hy4-flash', model: 'hy4-flash',
    reasoningMode: 'effort', reasoningEffort: 'high', finish: { reason: 'stop' },
    attemptCount: 1, attempts: [{ provider: 'opencode', model: 'hy4-flash', statusCode: 200 }],
    startedAt: 110, firstTokenAt: 120, lastTokenAt: 175, finishedAt: 190, durationMs: 80,
    inputTokens: step.inputTokens, outputTokens: 5, cacheReadTokens: 24, cacheWriteTokens: 0, reasoningTokens: 3
  } }));
  const [b, c] = records;
  const check = rows => compareGo({ expected, records: rows });
  assert.ok(check([c, b]));
  for (const rows of [[b], [c, c], [b, c, c]]) assert.equal(check(rows), false);
  for (const patch of [{ sessionID: 'session1' }, { requestHeaders: {} }, { id: 'request1', requestID: 'request1' },
    { requestID: 'wrong' }, { statusCode: 503 }, { outcome: 'failed' }, { protocol: 'other' },
    { model: undefined }, { requestedModel: 'other' }, { reasoningEffort: 'low' }, { attemptCount: 2 },
    { attempts: [] }, { attempts: [{ ...b.event.attempts[0], model: 'other' }] },
    { startedAt: 99, durationMs: 91 }, { lastTokenAt: 181 }, { firstTokenAt: 176 },
    { finishedAt: 201, durationMs: 91 }, { inputTokens: 13 }, { reasoningTokens: undefined }, { cacheWriteTokens: 1 }]) {
    assert.equal(check([{ event: { ...b.event, ...patch } }, c]), false);
  }
  for (const patch of [{ taskId: 'T-002' }, { sessionRef: expected[0].sessionRef },
    { requestRef: expected[0].requestRef }, { messageAt: undefined }]) {
    assert.throws(() => compareGo({ expected: [expected[0], { ...expected[1], ...patch }], records }), /INVALID_RECEIPT/);
  }
}

function receiptTests() {
  goRequestTests();
  const go = { method: 'POST', origin: 'https://opencode.ai', path: '/inference/go/openai/v1/chat/completions' };
  assert.ok(isGoChatRequest(go));
  assert.ok(isGoChatRequest({ ...go, path: '/inference/go/v1/chat/completions' }));
  for (const override of [{ method: 'GET' }, { origin: 'https://opencode.ai.example.org' },
    { path: go.path + '?other=1' }, { path: go.path + '/' }, { path: '/inference/go/v1/models' },
    { path: '/inference/go/v1/responses' }, { path: '/inference/go/v1/messages' }]) {
    assert.equal(isGoChatRequest({ ...go, ...override }), false);
  }
  const context = { host: 'codex', taskId: 'T-001', attemptId: 'private-attempt',
    sessionId: 'private-session', turnId: 'private-turn' };
  const id = 'private-response';
  const model = 'gpt-6.3-astra-2026-12-01'; // Synthetic snapshot, not a catalog claim.
  const events = name => [
    { type: 'response.created', response: { id, model: name } },
    { type: 'response.completed', response: { id, model: name, output: 'private-output' } }
  ];
  const summarize = (name, extra) => summarizeReceipt({ ...context, events: events(name), ...extra });
  const known = summarize(model);
  assert.equal(known.reportedModel, model);
  assert.equal(known.verified, false);
  assert.ok(!JSON.stringify(known).includes('private-'));
  const unknown = summarize('private-version-a');
  assert.equal(unknown.reportedModel, null);
  assert.ok(!JSON.stringify(unknown).includes('private-'));
  assert.notEqual(unknown.modelSha256, summarize('private-version-b').modelSha256);
  assert.equal(compareReference({ ...unknown, responseId: id, model: 'private-version-a' }), true);
  assert.equal(compareReference({ ...unknown, responseId: 'wrong', model: 'private-version-a' }), false);
  assert.equal(compareReference({ ...unknown, responseId: id, model: 'private-version-b' }), false);
  const firstItem = digest('fixture-a');
  const lastItem = digest('fixture-b');
  const sessionRef = unknown.sessionRef;
  const itemSetSha256 = createHash('sha256').update([sessionRef, ...[firstItem, lastItem].sort()].join('\n')).digest('hex');
  const items = { sessionRef, itemSetSha256, itemRefs: [firstItem, lastItem] };
  assert.equal(compareItems(items), true);
  assert.equal(compareItems({ ...items, itemRefs: [lastItem, firstItem] }), true);
  assert.equal(compareItems({ ...items, sessionRef: digest('wrong-session') }), false);
  assert.equal(compareItems({ ...items, itemRefs: [firstItem] }), false);
  assert.equal(compareItems({ ...items, itemRefs: [firstItem, digest('wrong-item')] }), false);
  for (const itemRefs of [[], [firstItem, firstItem], ['raw-item-id'], [firstItem.toUpperCase()]]) {
    assert.throws(() => compareItems({ ...items, itemRefs }), /INVALID_RECEIPT/);
  }
  // The gateway may echo the request alias on the wire and record the
  // effective model separately. Both fields must match their own reference.
  const responseRefs = [digest(id), digest('private-second')];
  const gateway = { sessionRef: unknown.sessionRef, modelSha256: unknown.modelSha256, responseRefs };
  const row = { native_session: context.sessionId, response_id: id, req: 'private-version-a',
    served: 'gpt-6.3-astra', model: 'gpt-6.3-astra', effort: 'high', asked_effort: 'high',
    status: 200, upstream_status: 200 };
  const second = { ...row, response_id: 'private-second' };
  const check = records => compareGateway({ ...gateway, records });
  assert.equal(check([second, row]), true);
  assert.equal(check([row]), false);
  assert.equal(check([row, row]), false);
  assert.equal(check([row, second, second]), false);
  for (const change of [{ native_session: 'wrong' }, { response_id: 'wrong' }, { req: 'wrong' },
    { served: undefined }, { served: 'other' }, { model: 'other' }, { effort: 'low' },
    { asked_effort: 'low' }, { status: 400 }, { upstream_status: 503 }]) {
    assert.equal(check([row, { ...second, ...change }]), false);
  }
  assert.throws(() => compareGateway({ ...gateway, responseRefs: [], records: [] }), /INVALID_RECEIPT/);
  assert.throws(() => compareGateway({ ...gateway, responseRefs: [digest(id), digest(id)],
    records: [row, row] }), /INVALID_RECEIPT/);
  assert.equal(summarize('auto/gpt-6.3-astra').reportedModel, null);
  assert.equal(summarize('gpt-6.3-astra-2026-12-01/private').reportedModel, null);
  const chat = { id, model: 'hy4-flash', choices: [{ finish_reason: 'stop' }] };
  const dsh = { ...context, host: 'dsh', taskId: 'T-002', turnId: 1, events: [chat] };
  assert.equal(summarizeReceipt(dsh).reportedModel, chat.model);
  const usage = { ...chat, choices: [], usage: { total_tokens: 2 } };
  assert.deepEqual(summarizeReceipt({ ...dsh, events: [chat, usage] }), summarizeReceipt(dsh));
  const [start, end] = events(model);
  const header = { ...end, response: { id, headers: { 'openai-model': model } } };
  assert.deepEqual(summarizeReceipt({ ...context, events: [start, header] }), known);
  for (const bad of [[], [start], [end], [start, end, end], [start, { type: 'response.failed' }],
    [start, { ...end, response: { id } }], [start, { ...end, response: { id, model, status: 'incomplete' } }],
    [start, ...events(model)], [start, events('changed')[1]], [start, { ...end, response: { id: 'other', model } }],
    [start, { ...end, response: { id, model, headers: { 'openai-model': 'different' } } }],
    [{ type: 'thread/start', model }], events(undefined), events('other')]) {
    assert.throws(() => summarizeReceipt({ ...context, events: bad }), /INVALID_RECEIPT/);
  }
  for (const invalid of [{ ...dsh, sessionId: '' }, { ...dsh, taskId: 'T-001' },
    { ...dsh, events: [{ ...chat, choices: [] }] }, { ...dsh, events: [{ ...chat, model: 'x' }, chat] },
    { ...dsh, events: [chat, chat] }, { ...dsh, events: [chat, usage, usage] },
    { ...dsh, events: [usage, chat] }, { ...dsh, events: [{ ...chat, error: {} }] }]) {
    assert.throws(() => summarizeReceipt(invalid), /INVALID_RECEIPT/);
  }
  const rejected = createReceipt('codex');
  rejected.push(start);
  assert.throws(() => rejected.push(start), /INVALID_RECEIPT/);
  assert.throws(() => rejected.push(end), /INVALID_RECEIPT/);
  assert.throws(() => rejected.finish(), /INVALID_RECEIPT/);
}

const comparisons = new Map([
  ['--compare', compareReference],
  ['--compare-gateway', compareGateway],
  ['--compare-go', compareGo],
  ['--compare-items', compareItems]
]);

async function main(args) {
  if (args.length === 1 && args[0] === '--self-test') {
    selfTest();
    receiptTests();
    console.log('Offline self-test OK. No host execution or receipt verification.');
  } else if (args.length === 1 && args[0] === '--receipt') {
    console.log(JSON.stringify(summarizeReceipt(await readReceiptInput())));
  } else if (args.length === 1 && comparisons.has(args[0])) {
    const compare = comparisons.get(args[0]);
    const matches = compare(await readReceiptInput());
    console.log(JSON.stringify({ matches, verified: false }));
    if (!matches) process.exitCode = 1;
  } else if (args.length === 2 && args[0] === '--dir' && args[1]) {
    const dir = args[1];
    if (!lstatSync(dir).isDirectory()) throw new Error('INVALID_FILE');
    verify(readArtifact(dir, 'numbers.json'), readArtifact(dir, 'factor.json'), readArtifact(dir, 'answer.json'));
    console.log('Artifacts only: answer matches. Changed numbers and changed factor each rejected the old answer.');
  } else {
    console.error('Usage: node examples/verify-handoff.mjs --self-test | --dir <fixture> | --receipt | --compare | --compare-gateway | --compare-go | --compare-items');
    process.exitCode = 2;
  }
}

const entry = process.argv[1];
if (entry && existsSync(entry) && import.meta.url === pathToFileURL(realpathSync(entry)).href) {
  main(process.argv.slice(2)).catch(error => {
    // Filesystem and parser messages can contain local paths or fixture contents.
    const codes = ['STALE_ANSWER', 'INVALID_FILE', 'INVALID_INPUT', 'DEGENERATE_INPUT', 'INVALID_RECEIPT'];
    console.error(codes.includes(error.message) ? error.message : 'HANDOFF_CHECK_FAILED');
    process.exitCode = 1;
  });
}
