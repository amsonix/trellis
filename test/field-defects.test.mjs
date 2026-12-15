import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addEvidence, claimTask, reportTask } from '../src/core/mutations.mjs';
import { editTask, projectStatus, runChecks, taskShow } from '../src/core/project.mjs';
import { addRecord, resolveRecord } from '../src/core/records.mjs';
import { parseTasks, updateTaskScope } from '../src/core/tasks.mjs';
import { covers, parseScope } from '../src/core/util.mjs';
import { cleanup, makeProject } from './helpers.mjs';

const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));
const board = (dir) => path.join(dir, '.trellis/docs/TASKS.md');

async function run(dir, args) {
  try {
    const { stdout } = await execFileAsync(process.execPath, [bin, ...args], { cwd: dir });
    return { code: 0, stdout };
  } catch (error) {
    return { code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
  }
}

test('#1 a second done report still requires evidence', async () => {
  const dir = await makeProject('generic');
  try {
    const text = await readFile(board(dir), 'utf8');
    await writeFile(board(dir), text.replace('| todo |', '| done |'));

    await assert.rejects(
      () => reportTask(dir, 'T-001', { state: 'done', by: 'executor:b' }),
      (error) => error.code === 'EVIDENCE_REQUIRED'
    );

    await claimTask(dir, 'T-001', { by: 'executor:a' }).catch(() => {});
    await addEvidence(dir, {
      taskId: 'T-001', kind: 'test', uri: 'manual', verdict: 'pass', by: 'executor:a'
    });
    const again = await reportTask(dir, 'T-001', { state: 'done', by: 'executor:b' });
    assert.equal(again.idempotent, true);
    const audit = await readFile(path.join(dir, '.trellis/audit.jsonl'), 'utf8');
    assert.match(audit, /"action":"task\.done"/);
  } finally {
    await cleanup(dir);
  }
});

test('#2 editing scope refuses to delete prose in the cell', async () => {
  const dir = await makeProject('generic');
  try {
    const text = await readFile(board(dir), 'utf8');
    await writeFile(board(dir), text.replace(
      'src, test, package.json, README.md',
      'scripts/a.sh  # 只碰入口, bench/x.md'
    ));

    await assert.rejects(
      () => editTask(dir, 'T-001', {
        scope: 'scripts/a.sh, bench/x.md, bench/y.md', by: 'architect:a'
      }),
      (error) => error.code === 'TASK_SCOPE_PROSE'
    );
    assert.match(await readFile(board(dir), 'utf8'), /只碰入口/);

    await assert.rejects(
      () => updateTaskScope(dir, 'T-001', ['scripts/a.sh']),
      (error) => error.code === 'TASK_SCOPE_PROSE'
    );

    await editTask(dir, 'T-001', {
      scope: 'scripts/a.sh, bench/x.md, bench/y.md', force: true, by: 'architect:a'
    });
    const after = await readFile(board(dir), 'utf8');
    assert.doesNotMatch(after, /只碰入口/);
    assert.match(after, /bench\/y\.md/);
    await updateTaskScope(dir, 'T-001', ['scripts/a.sh']);
  } finally {
    await cleanup(dir);
  }
});

test('#2b a prose scope entry is visible in check', async () => {
  const dir = await makeProject('generic');
  try {
    const text = await readFile(board(dir), 'utf8');
    await writeFile(board(dir), text.replace(
      'src, test, package.json, README.md',
      'scripts/a.sh  # 只碰入口, bench/x.md'
    ));
    const checks = await runChecks(dir);
    assert.ok(checks.checks.some((item) => item.code === 'TASK_SCOPE_PROSE'));
  } finally {
    await cleanup(dir);
  }
});

test('#3 releasing an unheld lease is a success and is audited', async () => {
  const dir = await makeProject('generic');
  try {
    await claimTask(dir, 'T-001', { by: 'executor:a' });
    const first = await run(dir, ['lease', 'release', 'T-001', '--by', 'executor:a', '--json']);
    assert.equal(first.code, 0);
    const second = await run(dir, ['lease', 'release', 'T-001', '--by', 'executor:b', '--json']);
    assert.equal(second.code, 0);
    assert.equal(JSON.parse(second.stdout).data.alreadyReleased, true);
    const audit = await readFile(path.join(dir, '.trellis/audit.jsonl'), 'utf8');
    assert.match(audit, /"action":"lease\.released"/);
    assert.match(audit, /"action":"lease\.release\.noop"/);
  } finally {
    await cleanup(dir);
  }
});

test('#4 a record id is not mistaken for a project directory', async () => {
  const dir = await makeProject('generic');
  try {
    await addRecord(dir, { kind: 'gap', text: 'x', by: 'executor:a', global: true });
    const result = await run(dir, [
      'record', 'resolve', 'R-001', '--resolution', 'y', '--follow-up', 'none',
      '--by', 'human:alice', '--json'
    ]);
    assert.equal(result.code, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).data.status, 'resolved');
  } finally {
    await cleanup(dir);
  }
});

test('#5 record list and record resolve agree, and unknown names the ledger', async () => {
  const dir = await makeProject('generic');
  try {
    const record = await addRecord(dir, { kind: 'gap', text: 'x', by: 'executor:a', global: true });
    const listed = await run(dir, ['record', 'list', '--status', 'open', '--json']);
    assert.equal(JSON.parse(listed.stdout).data[0].id, record.id);
    const resolved = await run(dir, [
      'record', 'resolve', record.id, '--resolution', 'y', '--follow-up', 'none',
      '--by', 'human:alice', '--json'
    ]);
    assert.equal(resolved.code, 0, resolved.stderr);

    await assert.rejects(
      () => resolveRecord(dir, 'R-999', { resolution: 'y', by: 'human:alice', followUp: 'none' }),
      (error) => error.code === 'RECORD_UNKNOWN' && /records\.jsonl/.test(error.message)
    );
  } finally {
    await cleanup(dir);
  }
});

test('#6 backticked scope paths are normalised and authorise their file', async () => {
  const dir = await makeProject('generic');
  try {
    assert.deepEqual(parseScope('scripts/a.sh, `bench/b.md`'), ['scripts/a.sh', 'bench/b.md']);
    assert.equal(covers('bench/b.md', 'bench/b.md'), true);

    const text = await readFile(board(dir), 'utf8');
    await writeFile(board(dir), text.replace(
      'src, test, package.json, README.md',
      '`bench/b.md`, scripts/a.sh'
    ));
    const { tasks } = await parseTasks(dir);
    assert.deepEqual(tasks[0].scope, ['bench/b.md', 'scripts/a.sh']);
    const checks = await runChecks(dir);
    assert.equal(checks.checks.some((item) => item.code === 'TASK_SCOPE_PROSE'), false);

    const shown = await taskShow(dir, 'T-001');
    assert.deepEqual(shown.task.scope, ['bench/b.md', 'scripts/a.sh']);
  } finally {
    await cleanup(dir);
  }
});
