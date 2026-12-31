import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { approveGate } from '../src/core/mutations.mjs';
import { plannerSnapshot } from '../src/orchestrator/snapshot.mjs';
import { planGoal } from '../src/orchestrator/planner.mjs';
import { cleanup, makeProject } from './helpers.mjs';

const route = { provider: 'MollyCloud', model: 'gpt-6.3-astra', effort: 'high' };
const snapshot = {
  kind: 'ready', digest: 'b'.repeat(64),
  input: { version: 1, limits: { maxConcurrency: 2, maxRounds: 4, timeoutMs: 120000 }, candidates: [
    { id: 'T-001', priority: 'high', title: '更新帮助' }, { id: 'T-002', priority: 'medium', title: '补充测试' }
  ] }
};
const proposal = { kind: 'plan', reason: '建议先更新帮助。', taskIds: ['T-001'] };
const goal = '只更新帮助';
const grant = ({ requestId }) => ({ requestId, allowData: true, allowCost: true });
function response(value = proposal) {
  return { route: { ...route }, status: 'completed', output: [
    { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: JSON.stringify(value) }] }
  ] };
}
function model(t, send = () => response()) {
  return { mode: 'model', authorize: t.mock.fn(grant), transport: { route: { ...route }, send: t.mock.fn(send) } };
}

test('offline selection, query, clarification and refusal never invoke supplied billing or transport hooks', async t => {
  const opts = model(t);
  delete opts.mode;
  for (const [text, kind, taskIds] of [
    [goal, 'plan', ['T-001']], ['只补充测试', 'plan', ['T-002']], ['处理 T-002', 'plan', ['T-002']],
    ['先处理高优先级任务', 'plan', ['T-001']], ['并行处理两项', 'plan', ['T-001', 'T-002']],
    ['看看当前项目还有哪些任务，可以并行的安排一下，优先处理高优先级任务。', 'plan', ['T-001', 'T-002']],
    ['查看进度', 'answer'], ['有哪些任务？', 'answer'], ['帮我处理那个', 'clarify'], ['不要执行 T-001', 'clarify'],
    ['并行处理三项', 'clarify'], ['安排全部任务，只处理帮助', 'clarify'], ['批准', 'clarify'], ['执行 T-099', 'blocked'], ['直接启动并发布', 'blocked']
  ]) {
    const result = await planGoal(text, snapshot, opts);
    assert.equal(result.kind, kind, text);
    assert.deepEqual(result.taskIds, taskIds);
    assert.ok(result.reason);
    if (taskIds) assert.equal(result.snapshotDigest, snapshot.digest);
  }
  assert.equal(opts.transport.send.mock.callCount(), 0);
  assert.equal(opts.authorize.mock.callCount(), 0);
});

test('ambiguous or absent labels require clarification and do not broaden the selection', async () => {
  const source = structuredClone(snapshot);
  source.input.candidates[1].title = '更新帮助';
  assert.equal((await planGoal(goal, source)).kind, 'clarify');
  source.input.candidates.forEach(item => { item.title = null; item.priority = 'low'; });
  assert.equal((await planGoal(goal, source)).kind, 'clarify');
  assert.equal((await planGoal('只处理高优先级任务', source)).kind, 'blocked');
  assert.deepEqual((await planGoal('T-002', source)).taskIds, ['T-002']);
});

test('invalid snapshots and non-ready results cannot trigger outbound planning', async t => {
  const opts = model(t);
  const { input } = snapshot;
  for (const sample of [null, { kind: 'blocked', reason: 'NEEDS_USER' }, { ...snapshot, digest: 'stale' },
    { ...snapshot, input: { ...input, version: 2 } }, { ...snapshot, input: { ...input, candidates: [] } },
    { ...snapshot, input: { ...input, candidates: [null] } },
    { ...snapshot, input: { ...input, candidates: [input.candidates[0], input.candidates[0]] } },
    { ...snapshot, input: { ...input, limits: { ...input.limits, maxConcurrency: 1 } } }]) {
    assert.equal((await planGoal(goal, sample, opts)).kind, 'blocked');
  }
  for (const bad of ['', 'a'.repeat(2001), '控制\x1b[31m', null]) assert.equal((await planGoal(bad, snapshot, opts)).kind, 'blocked');
  assert.equal(opts.authorize.mock.callCount(), 0);
  assert.equal(opts.transport.send.mock.callCount(), 0);
});

test('MollyCloud adapter sends only the reviewed payload, strips private context and exposes no tools', async t => {
  const source = structuredClone(snapshot);
  source.input.root = '/PRIVATE';
  source.input.limits.token = 'PRIVATE';
  source.input.candidates[0].acceptance = 'PRIVATE';
  const opts = model(t);
  const reply = await planGoal(goal, source, opts);
  assert.deepEqual(reply, { ...proposal, snapshotDigest: source.digest });
  assert.throws(() => reply.taskIds.push('T-002'), TypeError);
  const review = opts.authorize.mock.calls[0].arguments[0];
  assert.ok(Object.isFrozen(review) && Object.isFrozen(review.route));
  assert.deepEqual(review.route, route);
  const [wire, { signal }] = opts.transport.send.mock.calls[0].arguments;
  assert.equal(wire, review.body);
  assert.ok(signal instanceof AbortSignal);
  for (const privateText of [review.requestId, 'PRIVATE', source.digest]) assert.ok(!wire.includes(privateText));
  const body = JSON.parse(wire);
  assert.deepEqual(JSON.parse(body.input), { goal, ...snapshot.input });
  assert.deepEqual(body.tools, []);
  assert.equal(body.tool_choice, 'none');
  assert.equal(body.store, false);
  assert.equal(body.model, route.model);
  assert.equal(body.reasoning.effort, 'high');
  assert.equal(body.text.format.strict, true);
  assert.equal(opts.transport.send.mock.callCount(), 1);
});

test('each request needs its own affirmative data and cost decision, independent of run confirmation', async t => {
  const opts = model(t);
  for (const authorize of [undefined, true, () => true, () => ({ confirmation: 'yes' }),
    r => ({ ...grant(r), allowCost: false }), r => ({ ...grant(r), allowData: 'true' })]) {
    const result = await planGoal(goal, snapshot, { ...opts, authorize });
    assert.equal(result.reason, 'PLANNING_AUTH_REQUIRED');
  }
  assert.equal(opts.transport.send.mock.callCount(), 0);
  let decision;
  opts.authorize = r => decision ??= grant(r);
  assert.equal((await planGoal(goal, snapshot, opts)).kind, 'plan');
  assert.equal((await planGoal(goal, snapshot, opts)).reason, 'PLANNING_AUTH_REQUIRED');
  assert.equal(opts.transport.send.mock.callCount(), 1);
});

test('provider, model and effort are pinned before and after approval and checked on return', async t => {
  for (const mismatch of [{ provider: 'auto' }, { model: 'auto/gpt-6.3-astra' }, { effort: 'low' }]) {
    const opts = model(t);
    Object.assign(opts.transport.route, mismatch);
    assert.equal((await planGoal(goal, snapshot, opts)).reason, 'ROUTE_MISMATCH');
    assert.equal(opts.authorize.mock.callCount(), 0);
    opts.transport.route = { ...route };
    opts.authorize = r => { Object.assign(opts.transport.route, mismatch); return grant(r); };
    assert.equal((await planGoal(goal, snapshot, opts)).reason, 'ROUTE_MISMATCH');
    assert.equal(opts.transport.send.mock.callCount(), 0);
    const wrong = model(t, () => ({ ...response(), route: { ...route, ...mismatch } }));
    assert.deepEqual(await planGoal(goal, snapshot, wrong), { kind: 'blocked', reason: 'ROUTE_MISMATCH' });
    assert.equal(wrong.transport.send.mock.callCount(), 1);
  }
});

test('non-plan model replies cannot carry assignments or authorization', async t => {
  for (const kind of ['answer', 'clarify', 'blocked']) {
    const good = { kind, reason: '仅提供说明。' };
    const opts = model(t, () => response({ ...good, taskIds: [] }));
    assert.deepEqual(await planGoal(goal, snapshot, opts), good);
    const bad = model(t, () => response({ ...proposal, kind }));
    assert.equal((await planGoal(goal, snapshot, bad)).reason, 'INVALID_RESPONSE');
  }
});

test('malformed replies, mixed tool output, unknown IDs and extra fields stop after one call', async t => {
  const message = response().output[0];
  const call = { type: 'function_call', name: 'start' };
  for (const bad of [
    { ...response(), status: 'incomplete' }, { ...response(), tool_calls: [call] }, { ...response(), output: [call, message] },
    { ...response(), output: [{ ...message, content: [...message.content, call] }] },
    { ...response(), output: [{ ...message, function_call: call }] },
    { ...response(), output: [{ ...message, content: [{ ...message.content[0], tool: 'start' }] }] },
    { ...response(), output: [{ ...message, content: [{ type: 'output_text', text: '{' }] }] },
    ...[null, {}, { ...proposal, tool: 'start' }, { ...proposal, authorize: true }, { ...proposal, kind: 'start' },
      { ...proposal, reason: '\x1b[0m' }, { ...proposal, reason: 'a'.repeat(501) }, { ...proposal, taskIds: [] },
      { ...proposal, taskIds: ['T-004'] }, { ...proposal, taskIds: ['T-001','T-001'] },
      { ...proposal, snapshotDigest: snapshot.digest }].map(response)
  ]) {
    const opts = model(t, () => bad);
    assert.deepEqual(await planGoal(goal, snapshot, opts), { kind: 'blocked', reason: 'INVALID_RESPONSE' });
    assert.equal(opts.transport.send.mock.callCount(), 1);
  }
});

test('timeout aborts an uncooperative transport, discards late output and never retries', async t => {
  let release;
  const opts = model(t, () => new Promise(resolve => { release = resolve; }));
  const result = await planGoal(goal, snapshot, { ...opts, timeoutMs: 10 });
  assert.deepEqual(result, { kind: 'blocked', reason: 'PLANNER_TIMEOUT' });
  assert.equal(opts.transport.send.mock.calls[0].arguments[1].signal.aborted, true);
  release(response());
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(opts.transport.send.mock.callCount(), 1);
  const failed = model(t, async () => { throw Error('PRIVATE'); });
  assert.deepEqual(await planGoal(goal, snapshot, failed), { kind: 'blocked', reason: 'PLANNER_UNAVAILABLE' });
  assert.equal(failed.transport.send.mock.callCount(), 1);
});

test('planner consumes the real read-only snapshot on an isolated Git project', async t => {
  const root = await makeProject('generic');
  t.after(() => cleanup(root));
  const git = (...args) => execFileSync('git', ['-c','user.name=fixture','-c','user.email=test@example.invalid',
    '-c','commit.gpgSign=false', ...args], { cwd: root });
  git('init', '-q');
  git('commit', '--allow-empty', '-qm', 'base');
  for (const [i, role] of ['human','architect','architect','human','coordinator'].entries()) {
    await approveGate(root, 'G' + i, { by: role + ':fixture' });
  }
  const snap = await plannerSnapshot(root);
  const result = await planGoal('安排全部任务', snap);
  assert.deepEqual(result.taskIds, ['T-001']);
  assert.equal(result.snapshotDigest, snap.digest);
  assert.ok(!Object.hasOwn(result, 'confirmation'));
});
