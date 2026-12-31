import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, makeProject } from './helpers.mjs';
import { parseTasks } from '../src/core/tasks.mjs';
import { createRunPlan, runPlanDigest, validateRunPlan, issueRunAuthorization, consumeRunAuthorization } from '../src/runtime/plan.mjs';

async function fixture(t) {
  const root = await makeProject('generic');
  t.after(() => cleanup(root));
  const { tasks } = await parseTasks(root);
  const task = tasks.find(item => item.id === 'T-001');
  const candidates = [task.id];
  const args = {
    candidates,
    assignments: [{ taskId:task.id, host:'codex', model:'auto/gpt-6.3-astra' }],
    tasks,
    maxRounds:4,
    timeoutMs:120000,
    interactive:false,
    hosts:{ codex:{ version:'0.1.0' } }
  };
  return { root, tasks, task, candidates, args, plan:createRunPlan(args) };
}

test('runtime plan binds exact next candidates, task scope and run limits', async t => {
  const { task, candidates, tasks, args, plan } = await fixture(t);
  assert.equal(validateRunPlan(plan, { candidates, tasks }), true);
  assert.equal(runPlanDigest(plan).length,64);
  assert.throws(() => validateRunPlan({ ...plan, candidates:['T-002'] }, { candidates, tasks }), { code:'RUN_PLAN_INVALID' });
  assert.throws(() => createRunPlan({ ...args, candidates:['T-002'] }), { code:'RUN_PLAN_INVALID' });
  assert.throws(() => validateRunPlan({ ...plan, maxRounds:101 }, { candidates, tasks }), { code:'RUN_PLAN_INVALID' });
  assert.throws(() => validateRunPlan({ ...plan, timeoutMs:0 }, { candidates, tasks }), { code:'RUN_PLAN_INVALID' });
  assert.throws(() => validateRunPlan({ ...plan, assignments:[{ ...plan.assignments[0], writeDomains:['src/other'] }] }, { candidates, tasks }), { code:'RUN_PLAN_INVALID' });
  const changedTasks = tasks.map(item => item.id === task.id ? { ...item, acceptance:'changed' } : item);
  assert.throws(() => validateRunPlan(plan, { candidates, tasks:changedTasks }), { code:'RUN_PLAN_INVALID' });
});

test('run authorization is bound to the plan and can be consumed once', async t => {
  const { root, plan } = await fixture(t);
  const issued = await issueRunAuthorization(root, plan);
  assert.equal(issued.confirmation.length,64);
  assert.ok(issued.confirmationExpiresAt > Date.now());
  await assert.rejects(consumeRunAuthorization(root, issued.confirmation, { ...plan, timeoutMs:plan.timeoutMs + 1 }), { code:'RUN_PLAN_INVALID' });
  assert.equal(await consumeRunAuthorization(root, issued.confirmation, plan), true);
  await assert.rejects(consumeRunAuthorization(root, issued.confirmation, plan), { code:'RUN_PLAN_INVALID' });
});

test('concurrent use of one authorization has one winner', async t => {
  const { root, plan } = await fixture(t);
  const { confirmation } = await issueRunAuthorization(root, plan);
  const results = await Promise.allSettled([
    consumeRunAuthorization(root, confirmation, plan),
    consumeRunAuthorization(root, confirmation, plan)
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length,1);
  assert.equal(results.filter(result => result.status === 'rejected').length,1);
});

test('expired authorization cannot launch a later run', async t => {
  const { root, plan } = await fixture(t);
  const now = Date.now();
  const { confirmation } = await issueRunAuthorization(root, plan, now);
  await assert.rejects(consumeRunAuthorization(root, confirmation, plan, now + 5 * 60 * 1000), { code:'RUN_PLAN_INVALID' });
});
