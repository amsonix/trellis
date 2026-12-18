import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { planTrace } from '../src/core/trace.mjs';
import { addTask, editTask } from '../src/core/mutations.mjs';
import { runCli } from './cli-inproc.mjs';
import { appendTask, cleanup, makeProject, replace } from './helpers.mjs';

const codes = (trace) => trace.breaks.map((item) => item.code);

test('trace walks the template chain and reports uncited research and ADRs', async () => {
  const dir = await makeProject('generic');
  try {
    const trace = await planTrace(dir);
    assert.deepEqual(trace.project.acceptance.map((item) => item.id), ['AC-1', 'AC-2']);
    for (const item of trace.project.acceptance) {
      assert.equal(item.covered, true);
      assert.equal(item.inPlan, true);
      assert.deepEqual(item.tasks.items, ['T-001']);
      assert.deepEqual(item.roadmap.items, ['M0/exit-1']);
    }
    assert.equal(trace.summary.acceptance.linked, 2);
    assert.equal(trace.summary.acceptance.inPlan, 2);

    const research = trace.research.nodes;
    assert.deepEqual(research.map((item) => item.id).sort(), ['F1', 'Q1']);
    assert.ok(research.every((item) => item.tasks.total === 0));
    assert.equal(trace.summary.research.cited, 0);

    assert.equal(trace.adrs.nodes[0].id, '0001');
    assert.equal(trace.summary.adrs.cited, 0);

    const roadmap = trace.roadmap.milestones.find((item) => item.id === 'M0');
    assert.equal(roadmap.criteria[0].projectLinks.total, 2);
    assert.equal(roadmap.criteria[1].tasks.total, 0);

    assert.deepEqual(codes(trace), [
      'RESEARCH_UNCITED', 'RESEARCH_UNCITED', 'ADR_UNCITED'
    ]);
    assert.deepEqual(trace.summary.breaks, { fail: 0, warn: 2, info: 1, total: 3, shown: 3 });
  } finally {
    await cleanup(dir);
  }
});

test('a fully cited chain has no breaks and passes --strict', async () => {
  const dir = await makeProject('generic');
  try {
    await editTask(dir, 'T-001', {
      source: 'ROADMAP#M0/exit-1,PROJECT#AC-1,PROJECT#AC-2,RESEARCH#F1,RESEARCH#Q1,ADR#0001',
      by: 'coordinator:kim'
    });
    const trace = await planTrace(dir);
    assert.deepEqual(trace.breaks, []);
    assert.equal(trace.summary.research.cited, 2);
    assert.equal(trace.summary.adrs.cited, 1);

    const strict = await runCli(['plan', 'trace', '--strict', '--dir', dir]);
    assert.equal(strict.code, 0, strict.stdout + strict.stderr);
  } finally {
    await cleanup(dir);
  }
});

test('a hand-edited dangling Source is a fail, and --strict exits 3', async () => {
  const dir = await makeProject('generic');
  try {
    await appendTask(dir,
      '| T-002 | M0 | Dangling | executor | src/dangling | - | a | manual | todo | medium | - | - | PROJECT#AC-99,RESEARCH#F9,ADR#9999 |'
    );
    const trace = await planTrace(dir);
    const dangling = trace.breaks.filter((item) => item.code === 'TASK_SOURCE_DANGLING');
    assert.equal(dangling.length, 3);
    assert.ok(dangling.every((item) => item.severity === 'fail'));

    const strict = await runCli(['plan', 'trace', '--strict', '--dir', dir]);
    assert.equal(strict.code, 3);
    const lenient = await runCli(['plan', 'trace', '--dir', dir]);
    assert.equal(lenient.code, 0);
  } finally {
    await cleanup(dir);
  }
});

test('an exit with tasks but no PROJECT link and an AC with no exit are reported', async () => {
  const dir = await makeProject('generic');
  try {
    await editTask(dir, 'T-001', {
      source: 'PROJECT#AC-1,PROJECT#AC-2,RESEARCH#F1,RESEARCH#Q1,ADR#0001',
      by: 'coordinator:kim'
    });
    await addTask(dir, {
      title: 'Exit two work', scope: 'docs/exit-two', acceptance: 'a', verification: 'manual',
      source: 'ROADMAP#M0/exit-2', by: 'coordinator:kim'
    });

    const trace = await planTrace(dir);
    assert.equal(trace.project.acceptance.every((item) => item.inPlan === false), true);
    assert.equal(trace.breaks.filter((item) => item.code === 'PROJECT_AC_NO_PLAN').length, 2);
    const exitTwo = trace.breaks.find((item) => item.code === 'ROADMAP_EXIT_NO_PROJECT');
    assert.equal(exitTwo.exit, 2);
    assert.deepEqual(exitTwo.tasks, ['T-002']);
  } finally {
    await cleanup(dir);
  }
});

test('per-node lists are bounded while totals stay exact', async () => {
  const dir = await makeProject('generic');
  try {
    for (let index = 2; index <= 12; index += 1) {
      await addTask(dir, {
        title: `Slice ${index}`, scope: `docs/slice-${index}`, acceptance: 'a', verification: 'manual',
        source: 'PROJECT#AC-1', by: 'coordinator:kim'
      });
    }
    const trace = await planTrace(dir);
    const ac = trace.project.acceptance.find((item) => item.id === 'AC-1');
    assert.equal(ac.tasks.total, 12);
    assert.equal(ac.tasks.items.length, 10);
    assert.equal(ac.tasks.truncated, true);
  } finally {
    await cleanup(dir);
  }
});

test('trace is read-only and its JSON stays a summary', async () => {
  const dir = await makeProject('generic');
  try {
    const ledger = path.join(dir, '.trellis/state.json');
    const before = await readFile(ledger, 'utf8');
    const result = await runCli(['plan', 'trace', '--json', '--dir', dir]);
    assert.equal(result.code, 0);
    const payload = JSON.parse(result.stdout);
    assert.equal(payload.ok, true);
    assert.equal(payload.data.summary.acceptance.total, 2);
    assert.ok(payload.data.summary.breaks.total > 0);
    assert.equal(await readFile(ledger, 'utf8'), before, 'trace must not write the ledger');
  } finally {
    await cleanup(dir);
  }
});

test('trace refuses a directory that is not a Trellis project', async () => {
  const dir = path.join(os.tmpdir(), `pp-not-trellis-${process.pid}-${Date.now()}`);
  const result = await runCli(['plan', 'trace', '--dir', dir]);
  assert.equal(result.code, 4);
  assert.match(result.stderr, /no PROJECT\.md/);
});
