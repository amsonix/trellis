import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { initProject, projectStatus } from '../src/core/project.mjs';
import { approveGate } from '../src/core/gates.mjs';
import { addTask } from '../src/core/mutations.mjs';
import { compactBoard } from '../src/core/board.mjs';
import { compact } from '../src/core/mutations.mjs';
import { parseTasks } from '../src/core/tasks.mjs';
import { completeTask, cleanup } from './helpers.mjs';

const long = 'A very long acceptance statement that explains every edge case '.repeat(20).trim();

async function admitted(dir) {
  await initProject({ dir, name: 'boardcompact', profile: 'generic' });
  for (const [gate, by] of [
    ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
    ['G3', 'human:alice'], ['G4', 'coordinator:kim']
  ]) await approveGate(dir, gate, { by });
}

test('compact --board moves done-row prose into reports and keeps the graph', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-board-'));
  try {
    await admitted(dir);
    const doneTask = await addTask(dir, {
      title: 'Done with long prose', scope: 'bench/done', acceptance: long, verification: long,
      by: 'coordinator:kim'
    });
    await completeTask(dir, doneTask.task.id, { by: 'executor:w1' });
    const openTask = await addTask(dir, {
      title: 'Still open', scope: 'bench/open', acceptance: long, verification: long,
      by: 'coordinator:kim'
    });
    const beforeTasks = (await parseTasks(dir)).tasks;
    const board = path.join(dir, '.trellis/docs/TASKS.md');
    const beforeText = await readFile(board, 'utf8');

    const dry = await compactBoard(dir, { dryRun: true });
    assert.equal(dry.compacted, 1);
    assert.ok(dry.bytesSaved > 1000);
    assert.equal(await readFile(board, 'utf8'), beforeText, 'dry run leaves the board alone');

    const result = await compact(dir, { board: true });
    assert.equal(result.board.compacted, 1);
    const afterText = await readFile(board, 'utf8');
    assert.ok(Buffer.byteLength(afterText) < Buffer.byteLength(beforeText));
    assert.match(afterText, /see \.trellis\/reports\/board\/T-002\.md/);
    assert.ok(afterText.includes(long.slice(0, 60)), 'the open row keeps its prose');

    const afterTasks = (await parseTasks(dir)).tasks;
    const fields = (task) => ({
      id: task.id, milestone: task.milestone, role: task.role, scope: task.scope,
      dependsOn: task.dependsOn, status: task.status, source: task.source, parent: task.parent
    });
    assert.deepEqual(afterTasks.map(fields), beforeTasks.map(fields), 'graph fields stay identical');
    assert.equal(afterTasks.find((task) => task.id === doneTask.task.id).title, 'Done with long prose');
    assert.equal(afterTasks.find((task) => task.id === doneTask.task.id).acceptance, 'see .trellis/reports/board/T-002.md');
    assert.equal(afterTasks.find((task) => task.id === openTask.task.id).acceptance, long);

    const archive = await readFile(path.join(dir, '.trellis/reports/board/T-002.md'), 'utf8');
    assert.ok(archive.includes(long));
    const index = await readFile(path.join(dir, '.trellis/reports/board/index.jsonl'), 'utf8');
    assert.match(index, /"taskId":"T-002"/);

    const status = await projectStatus(dir);
    assert.deepEqual(status.staleGates, [], 'prose compaction is content drift, not a stale plan gate');
    const again = await compactBoard(dir);
    assert.equal(again.compacted, 0);
    assert.equal(again.skipped, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('compactBoard archives unknown columns such as provenance', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-board-'));
  try {
    const docs = path.join(dir, '.trellis/docs');
    await mkdir(docs, { recursive: true });
    const header = '| ID | Milestone | Title | Role | Scope | Depends on | Acceptance | Verification | Status | Priority | 出处 |';
    const separator = '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |';
    const row = (id, status, provenance) =>
      `| ${id} | M0 | Task | executor | src | - | long acceptance | long verification | ${status} | medium | ${provenance} |`;
    const board = path.join(docs, 'TASKS.md');
    await writeFile(board, [
      '# Tasks', '', header, separator,
      row('T-001', 'done', 'provenance text that is very long '.repeat(10)),
      row('T-002', 'todo', 'open provenance '.repeat(10)), ''
    ].join('\n'));
    const result = await compactBoard(dir);
    assert.equal(result.compacted, 1);
    assert.ok(result.columns.includes('出处'));
    const text = await readFile(board, 'utf8');
    const lines = text.split('\n');
    const doneLine = lines.find((line) => line.startsWith('| T-001 |'));
    const openLine = lines.find((line) => line.startsWith('| T-002 |'));
    assert.match(doneLine, /see \.trellis\/reports\/board\/T-001\.md/);
    assert.ok(openLine.includes('open provenance'), 'open rows keep unknown columns');
    assert.ok(doneLine.includes('| T-001 | M0 | Task | executor | src | - |'), 'graph columns stay');
    const archive = await readFile(path.join(dir, '.trellis/reports/board/T-001.md'), 'utf8');
    assert.ok(archive.includes('provenance text that is very long'));
    assert.ok(archive.includes('long acceptance'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

import { runCli } from './cli-inproc.mjs';

test('compact --board is available from the CLI', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-board-cli-'));
  try {
    await admitted(dir);
    const added = await addTask(dir, {
      title: 'CLI compact', scope: 'bench/cli', acceptance: long, verification: long,
      by: 'coordinator:kim'
    });
    await completeTask(dir, added.task.id, { by: 'executor:w1' });
    const result = await runCli(['compact', '--board', '--dry-run', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /board: compacted 1 done row\(s\)/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


test('compactBoard truncates a long done title and archives the full text', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-board-'));
  try {
    const docs = path.join(dir, '.trellis/docs');
    await mkdir(docs, { recursive: true });
    const header = '| ID | Milestone | Title | Role | Scope | Depends on | Acceptance | Verification | Status | Priority |';
    const separator = '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |';
    const title = `Long title ${'segment '.repeat(30)}`.trim();
    await writeFile(path.join(docs, 'TASKS.md'), [
      '# Tasks', '', header, separator,
      `| T-001 | M0 | ${title} | executor | src | - | acceptance | verification | done | medium |`, ''
    ].join('\n'));
    const result = await compactBoard(dir);
    assert.equal(result.compacted, 1);
    assert.ok(result.columns.includes('Title'));
    const { splitTableRow } = await import('../src/core/util.mjs');
    const line = (await readFile(path.join(docs, 'TASKS.md'), 'utf8')).split('\n').find((row) => row.startsWith('| T-001 |'));
    const cell = splitTableRow(line)[2];
    assert.equal(cell.length, 121);
    assert.ok(cell.endsWith('…'));
    const archive = await readFile(path.join(dir, '.trellis/reports/board/T-001.md'), 'utf8');
    assert.ok(archive.includes(title));
    const again = await compactBoard(dir);
    assert.equal(again.compacted, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


test('compact --board-only leaves evidence, audit, and state untouched', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-board-only-'));
  try {
    await admitted(dir);
    const added = await addTask(dir, {
      title: 'Board only', scope: 'bench/only', acceptance: long, verification: long,
      by: 'coordinator:kim'
    });
    await completeTask(dir, added.task.id, { by: 'executor:w1' });
    const evidenceFile = path.join(dir, `.trellis/evidence/${added.task.id}.jsonl`);
    const auditFile = path.join(dir, '.trellis/audit.jsonl');
    const stateFile = path.join(dir, '.trellis/state.json');
    const before = {
      evidence: await readFile(evidenceFile, 'utf8'),
      audit: await readFile(auditFile, 'utf8'),
      state: await readFile(stateFile, 'utf8')
    };
    const result = await compact(dir, { boardOnly: true });
    assert.equal(result.board.compacted, 1);
    assert.equal(result.evidence, null);
    assert.equal(result.audit, null);
    assert.equal(result.logs, null);
    assert.equal(await readFile(evidenceFile, 'utf8'), before.evidence);
    assert.equal(await readFile(auditFile, 'utf8'), before.audit);
    assert.equal(await readFile(stateFile, 'utf8'), before.state);
    assert.ok((await readFile(path.join(dir, '.trellis/docs/TASKS.md'), 'utf8')).includes('see .trellis/reports/board/'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the CLI exposes --board-only and rejects conflicting maintenance flags', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-board-only-cli-'));
  try {
    await admitted(dir);
    const added = await addTask(dir, {
      title: 'CLI board only', scope: 'bench/onlycli', acceptance: long, verification: long,
      by: 'coordinator:kim'
    });
    await completeTask(dir, added.task.id, { by: 'executor:w1' });
    const result = await runCli(['compact', '--board-only', '--dry-run', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stdout, /evidence: skipped \(--board-only\)/);
    assert.match(result.stdout, /board: compacted 1 done row\(s\)/);
    assert.match(result.stdout, /\(dry run\)/);

    let bad = await runCli(['compact', '--board-only', '--archive-retracted', '1', '--dir', dir]);
    assert.equal(bad.code, 2);
    assert.match(bad.stderr, /cannot be combined/);
    bad = await runCli(['compact', '--board-only', '--logs-keep', '30', '--dir', dir]);
    assert.equal(bad.code, 2);
    assert.match(bad.stderr, /cannot be combined/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
