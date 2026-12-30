import test from 'node:test';
import assert from 'node:assert/strict';
import { taskView, inboxRows, acceptanceRows } from '../src/console/view.mjs';

const tasks = [
  { id:'T-001', status:'done', title:'<img onerror="alert(1)"> & 任务', reports:['RP-001'], dependsOn:[] },
  { id:'T-002', status:'todo', title:'任务', scope:['src/ui'], dependsOn:['T-001'], parent:'T-003' }
];

test('status and keyword intersect, preserve selection on refresh and handle empty lists', () => {
  const query = { status:'todo', query:' 任务 ' };
  const result = taskView(tasks, query);
  assert.deepEqual(result.rows, [tasks[1]]);
  assert.equal(result.selected.id, 'T-002');
  assert.equal(taskView(tasks, {selected:'T-002'}).selected.id, 'T-002');
  assert.equal(taskView(tasks, {...query, query:'SRC/UI'}).selected.id, 'T-002');
  assert.equal(taskView(tasks, {...query, query:'RP-001'}).selected, null);
  assert.equal(taskView([], query).selected, null);
  assert.deepEqual(taskView(tasks, {}).downstream, ['T-002']);
  assert.equal(taskView(tasks, {}).selected.title, tasks[0].title);
});

test('every inbox group keeps references, including both conflicting tasks and decision six', () => {
  const decisions = Array.from({length:6}, (_,i) => ({id:'R-' + i, task:'T-001'}));
  const rows = inboxRows({ inbox:{ decisions, reviews:['T-002'], leaseConflicts:[{id:'T-002',heldBy:['T-001']}],
    checks:[{code:'EVIDENCE_MISSING', task:'T-002'}], gaps:[{id:'R-6'}], followUps:[{id:'R-7'}] } });
  assert.ok(rows.some(r => r.label.includes('R-5') && r.ids.includes('T-001')));
  assert.ok(rows.some(r => r.label.includes('EVIDENCE_MISSING')));
  assert.ok(rows.some(r => r.ids.join() === 'T-002,T-001'));
  assert.deepEqual(inboxRows({ inbox:{} }), []);
});

test('Core coverage is separate from verdicts, missing evidence and free prose', () => {
  const evidence = ['pass','fail','retracted','inconclusive'].map((verdict,i) => ({id:'EV-'+i, verdict, proves:['A1']}));
  const criteria = {items:[{id:'A1',text:'one',covered:true}, {id:'A2',text:'two',covered:false}]};
  const rows = acceptanceRows({criteria,evidence});
  assert.deepEqual(rows[0].proofs,evidence);
  assert.equal(rows[0].covered,true);
  assert.deepEqual(rows[1].proofs,[]);
  assert.deepEqual(acceptanceRows({acceptance:'free', evidence:[]}), [{text:'free', proofs:[]}]);
});

test('default browser APIs receive their global receiver and the page loads initially', async t => {
  const { pollConsole } = await import('../src/console/app.mjs');
  let rendered = false;
  for (const name of ['setTimeout','clearTimeout','setInterval','fetch']) {
    t.mock.method(globalThis, name, function () {
      assert.equal(this === globalThis, true, name);
      return { ok: true, json: () => ({version:1,sampledAt:new Date().toISOString(),tasks:[]}) };
    });
  }
  await pollConsole(() => { rendered = true; }, () => assert.fail('browser disconnected')).first;
  assert.equal(rendered, true);
});
