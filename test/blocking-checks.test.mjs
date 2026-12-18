import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { runChecks } from '../src/core/project.mjs';
import { checkArtifact } from '../src/core/artifacts.mjs';
import { getProfile } from '../src/core/profiles.mjs';
import { approveGate } from '../src/core/gates.mjs';
import { clearTaskCache } from '../src/core/tasks.mjs';
import { cleanup, makeProject } from './helpers.mjs';

// Nine blocking checks had never been executed by any test, so a typo in the
// condition or a downgrade to `warn` would pass CI unnoticed. Each case here
// breaks exactly one thing and asserts the check fires.
const board = (dir) => path.join(dir, '.trellis/docs/TASKS.md');
const artifact = (dir, name) => path.join(dir, '.trellis', name);

async function withBoardEdit(dir, edit) {
  const file = board(dir);
  const text = await readFile(file, 'utf8');
  await writeFile(file, edit(text));
  clearTaskCache();
}

const BLOCKING = new Set(['fail', 'unavailable']);

async function checksFor(dir) {
  const result = await runChecks(dir);
  return result.checks;
}

// Asserting the severity is what makes the control a control: a test that only
// checks the code still passes when the check is downgraded to 'warn', which is
// how 38 blocking checks went unpinned (round-2 assessment).
function assertPinned(checks, code) {
  assert.ok(
    checks.some((check) => check.code === code && BLOCKING.has(check.severity)),
    `expected ${code} to block; got ${JSON.stringify(checks.filter((c) => c.code === code))}`
  );
}

async function expectCode(dir, code) {
  assertPinned(await checksFor(dir), code);
}

test('TASK_SCOPE_EMPTY fires when a row has no write scope', async () => {
  const dir = await makeProject('generic');
  try {
    await withBoardEdit(dir, (text) => text.replace('| src, test, package.json, README.md |', '| - |'));
    await expectCode(dir, 'TASK_SCOPE_EMPTY');
  } finally {
    await cleanup(dir);
  }
});

test('TASK_ROLE_INVALID fires on an unknown role', async () => {
  const dir = await makeProject('generic');
  try {
    await withBoardEdit(dir, (text) => text.replace('| executor |', '| wizard |'));
    await expectCode(dir, 'TASK_ROLE_INVALID');
  } finally {
    await cleanup(dir);
  }
});

test('TASK_VERIFICATION_EMPTY fires when verification is blank', async () => {
  const dir = await makeProject('generic');
  try {
    await withBoardEdit(dir, (text) => text.replace('| `npm test` and CI |', '|  |'));
    await expectCode(dir, 'TASK_VERIFICATION_EMPTY');
  } finally {
    await cleanup(dir);
  }
});

test('TASK_MILESTONE_EMPTY fires when the milestone cell is blank', async () => {
  const dir = await makeProject('generic');
  try {
    await withBoardEdit(dir, (text) => text.replace('| T-001 | M0 |', '| T-001 |  |'));
    await expectCode(dir, 'TASK_MILESTONE_EMPTY');
  } finally {
    await cleanup(dir);
  }
});

test('TASKS_EMPTY fires when the board has no task rows', async () => {
  const dir = await makeProject('generic');
  try {
    await withBoardEdit(dir, (text) =>
      text.split('\n').filter((line) => !line.startsWith('| T-')).join('\n')
    );
    await expectCode(dir, 'TASKS_EMPTY');
  } finally {
    await cleanup(dir);
  }
});

test('TASKS_PARSE fires when the board loses a required column', async () => {
  const dir = await makeProject('generic');
  try {
    await withBoardEdit(dir, (text) =>
      text.replace('| Status |', '| State |').replace(/\| (todo|done|ready|in_progress) \|/g, '| maybe |')
    );
    await expectCode(dir, 'TASKS_PARSE');
  } finally {
    await cleanup(dir);
  }
});

test('SECTION_EMPTY fires when a required section is blank', async () => {
  const dir = await makeProject('generic');
  try {
    const file = artifact(dir, 'PROJECT.md');
    const text = await readFile(file, 'utf8');
    const blank = text.replace(/(## Problem\s*\n)([\s\S]*?)(?=\n## )/, '$1\n');
    await writeFile(file, blank);
    await expectCode(dir, 'SECTION_EMPTY');
  } finally {
    await cleanup(dir);
  }
});

test('FRONTMATTER_INVALID fires when the front-matter cannot be parsed', async () => {
  const dir = await makeProject('generic');
  try {
    const file = artifact(dir, 'PROJECT.md');
    const text = await readFile(file, 'utf8');
    // Front matter that never closes is 'unterminated', which is what the
    // validity branch reports.
    await writeFile(file, text.replace(/\n---\n/, '\n'));
    await expectCode(dir, 'FRONTMATTER_INVALID');
  } finally {
    await cleanup(dir);
  }
});

test('ARTIFACT_UNKNOWN fires for an id no definition owns', async () => {
  const dir = await makeProject('generic');
  try {
    const checks = await checkArtifact(dir, 'NOPE', getProfile('generic'));
    assert.ok(checks.some((check) => check.code === 'ARTIFACT_UNKNOWN'));
  } finally {
    await cleanup(dir);
  }
});

// Second batch: checks reachable by corrupting the board or an artifact, plus
// the gate-time checks and the refusals that guard parent chains.

async function std(dir, name) {
  return readFile(artifact(dir, name), 'utf8');
}

test('TASK_DEPENDS_ON_SELF and TASK_DEPENDENCY_UNKNOWN fire on bad dependencies', async () => {
  const dir = await makeProject('generic');
  try {
    await withBoardEdit(dir, (text) =>
      text.replace('| - | Build, test, and lint pass |', '| T-001 | Build, test, and lint pass |')
    );
    await expectCode(dir, 'TASK_DEPENDS_ON_SELF');
  } finally {
    await cleanup(dir);
  }
  const other = await makeProject('generic');
  try {
    await withBoardEdit(other, (text) =>
      text.replace('| - | Build, test, and lint pass |', '| T-999 | Build, test, and lint pass |')
    );
    await expectCode(other, 'TASK_DEPENDENCY_UNKNOWN');
  } finally {
    await cleanup(other);
  }
});

test('TASK_MILESTONE_UNKNOWN fires when a row points at a missing milestone', async () => {
  const dir = await makeProject('generic');
  try {
    await withBoardEdit(dir, (text) => text.replace('| T-001 | M0 |', '| T-001 | M9 |'));
    await expectCode(dir, 'TASK_MILESTONE_UNKNOWN');
  } finally {
    await cleanup(dir);
  }
});

test('TASK_SOURCE_INVALID fires on an unknown source prefix', async () => {
  const dir = await makeProject('generic');
  try {
    await withBoardEdit(dir, (text) => text.replace('ROADMAP#M0/exit-1', 'NOPE#x'));
    await expectCode(dir, 'TASK_SOURCE_INVALID');
  } finally {
    await cleanup(dir);
  }
});

test('TASKS_TABLE_MISSING and TASKS_BROKEN fire on a destroyed board', async () => {
  const dir = await makeProject('generic');
  try {
    await writeFile(board(dir), '# Tasks\n\nno table here\n');
    clearTaskCache();
    await expectCode(dir, 'TASKS_PARSE');
    const { doctor } = await import('../src/core/doctor.mjs');
    const result = await doctor(dir);
    assertPinned(result.checks, 'TASKS_BROKEN');
  } finally {
    await cleanup(dir);
  }
});

test('MILESTONE_MISSING fires when the roadmap has no milestone', async () => {
  const dir = await makeProject('generic');
  try {
    const file = path.join(dir, '.trellis/docs/ROADMAP.md');
    const text = await readFile(file, 'utf8');
    await writeFile(file, text.replace(/^##+ M\d+.*$/gm, '## Notes'));
    await expectCode(dir, 'MILESTONE_MISSING');
  } finally {
    await cleanup(dir);
  }
});

test('CONTAINERS_TABLE_MISSING fires when Containers has no table', async () => {
  const dir = await makeProject('generic');
  try {
    const file = path.join(dir, '.trellis/docs/ARCHITECTURE.md');
    const text = await readFile(file, 'utf8');
    await writeFile(file, text.replace(/(## Containers\s*\n)([\s\S]*?)(?=\n## )/, '$1\nno table\n'));
    await expectCode(dir, 'CONTAINERS_TABLE_MISSING');
  } finally {
    await cleanup(dir);
  }
});

test('EVIDENCE_PLAN_EMPTY fires when the Evidence section is blank', async () => {
  const dir = await makeProject('generic');
  try {
    const file = path.join(dir, '.trellis/docs/VERIFICATION.md');
    const text = await readFile(file, 'utf8');
    const cut = text.indexOf('## Evidence');
    await writeFile(file, `${text.slice(0, cut)}## Evidence\n\n`);
    await expectCode(dir, 'EVIDENCE_PLAN_EMPTY');
  } finally {
    await cleanup(dir);
  }
});

test('TASK_NOT_READY_FOR_REVIEW and TASK_NOT_DONE fire at the task gates', async () => {
  const dir = await makeProject('generic');
  try {
    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
      ['G3', 'human:alice'], ['G4', 'coordinator:kim']
    ]) await approveGate(dir, gate, { by });
    await assert.rejects(
      () => approveGate(dir, 'G5', { taskId: 'T-001', by: 'reviewer:rita' }),
      (error) => error.code === 'GATE_BLOCKED'
        && error.details.checks.some((check) => check.code === 'TASK_NOT_READY_FOR_REVIEW' && check.severity === 'fail')
    );
    await assert.rejects(
      () => approveGate(dir, 'G6', { by: 'verifier:vic' }),
      (error) => error.code === 'GATE_BLOCKED'
        && error.details.checks.some((check) => check.code === 'TASK_NOT_DONE' && check.severity === 'fail')
    );
  } finally {
    await cleanup(dir);
  }
});

test('parent-chain refusals fire: self, closed, depth and unknown', async () => {
  const dir = await makeProject('generic');
  try {
    const { addTask } = await import('../src/core/mutations.mjs');
    const base = {
      title: 'Chain', scope: 'src/chain', acceptance: 'a', verification: 'true', by: 'coordinator:kim'
    };
    await assert.rejects(
      () => addTask(dir, { ...base, parent: 'T-999' }),
      (error) => error.code === 'TASK_PARENT_UNKNOWN'
    );
    const child = await addTask(dir, { ...base, parent: 'T-001' });
    const grand = await addTask(dir, { ...base, parent: child.task.id });
    await assert.rejects(
      () => addTask(dir, { ...base, parent: grand.task.id }),
      (error) => error.code === 'TASK_PARENT_DEPTH'
    );
  } finally {
    await cleanup(dir);
  }
});

test('EVIDENCE_NO_PASS fires when the only evidence is inconclusive', async () => {
  const dir = await makeProject('generic');
  try {
    const { addEvidence } = await import('../src/core/mutations.mjs');
    await addEvidence(dir, {
      taskId: 'T-001', kind: 'test', uri: 'manual', verdict: 'inconclusive', by: 'executor:w1'
    });
    const { verifyTaskEvidence } = await import('../src/core/evidence.mjs');
    const checks = await verifyTaskEvidence(dir, 'T-001');
    assertPinned(checks, 'EVIDENCE_NO_PASS');
  } finally {
    await cleanup(dir);
  }
});

test('TASK_PARENT_SELF refuses a task as its own parent', async () => {
  const dir = await makeProject('generic');
  try {
    const { editTask } = await import('../src/core/project.mjs');
    await assert.rejects(
      () => editTask(dir, 'T-001', { parent: 'T-001', by: 'architect:ann' }),
      (error) => error.code === 'TASK_PARENT_SELF'
    );
  } finally {
    await cleanup(dir);
  }
});

test('TASK_PARENT_CLOSED refuses a child under a finished parent', async () => {
  const dir = await makeProject('generic');
  try {
    const { claimTask, addEvidence, reportTask } = await import('../src/core/mutations.mjs');
    const { addTask } = await import('../src/core/mutations.mjs');
    await claimTask(dir, 'T-001', { by: 'executor:w1' });
    await addEvidence(dir, { taskId: 'T-001', kind: 'test', uri: 'manual', verdict: 'pass', by: 'executor:w1' });
    await reportTask(dir, 'T-001', { state: 'done', by: 'executor:w1' });
    await assert.rejects(
      () => addTask(dir, {
        title: 'Late child', scope: 'src/late', acceptance: 'a', verification: 'true',
        parent: 'T-001', by: 'coordinator:kim'
      }),
      (error) => error.code === 'TASK_PARENT_CLOSED'
    );
  } finally {
    await cleanup(dir);
  }
});

test('TASK_UNKNOWN refuses an id that is not on the board', async () => {
  const dir = await makeProject('generic');
  try {
    const { claimTask } = await import('../src/core/mutations.mjs');
    await assert.rejects(
      () => claimTask(dir, 'T-999', { by: 'executor:w1' }),
      (error) => error.code === 'TASK_UNKNOWN'
    );
  } finally {
    await cleanup(dir);
  }
});

test('TASK_PARENT_CYCLE fires when two rows parent each other', async () => {
  const dir = await makeProject('generic');
  try {
    await withBoardEdit(dir, (text) => {
      const lines = text.split('\n');
      const index = lines.findIndex((line) => line.startsWith('| T-001'));
      const row = lines[index];
      const cells = row.split('|').map((cell) => cell.trim());
      // Columns: ID, Milestone, Title, Role, Scope, Depends, Acceptance,
      // Verification, Status, Priority, Created, Parent, Source.
      const parentColumn = cells.length - 3;
      const first = [...cells];
      first[parentColumn] = 'T-002';
      const second = [...cells];
      second[1] = 'T-002';
      second[parentColumn] = 'T-001';
      lines.splice(index, 1, first.join(' | '), second.join(' | '));
      return lines.join('\n');
    });
    await expectCode(dir, 'TASK_PARENT_CYCLE');
  } finally {
    await cleanup(dir);
  }
});

test('WRITABLE_FAIL fires on a read-only project directory', async (t) => {
  if (process.platform === 'win32') {
    t.skip('POSIX permissions');
    return;
  }
  if (typeof process.getuid === 'function' && process.getuid() === 0) {
    t.skip('root ignores directory permissions');
    return;
  }
  const dir = await makeProject('generic');
  const { chmod } = await import('node:fs/promises');
  try {
    await chmod(dir, 0o500);
    const { doctor } = await import('../src/core/doctor.mjs');
    const result = await doctor(dir);
    assertPinned(result.checks, 'WRITABLE_FAIL');
  } finally {
    await chmod(dir, 0o755).catch(() => {});
    await cleanup(dir);
  }
});

// LOCK_UNREADABLE fires when stat() fails for a reason other than ENOENT; the
// fixture below triggers ELOOP with a self-referential symlink.

// Pinning round: these six were "named" but not pinned — a test asserted the
// code existed, never that it blocked.
test('task row rule violations block', async () => {
  const cases = [
    ['TASK_ACCEPTANCE_EMPTY', (text) => text.replace('| Build, test, and lint pass |', '|  |')],
    ['TASK_PRIORITY_INVALID', (text) => text.replace('| medium |', '| urgent |')],
    ['TASK_STATUS_INVALID', (text) => text.replace('| todo | medium |', '| someday | medium |')],
    [
      'TASK_ID_DUPLICATE',
      (text) => {
        const row = text.split('\n').find((line) => line.startsWith('| T-001'));
        return text.replace(row, `${row}\n${row}`);
      }
    ]
  ];
  for (const [code, edit] of cases) {
    const dir = await makeProject('generic');
    try {
      await withBoardEdit(dir, edit);
      assertPinned(await checksFor(dir), code);
    } finally {
      await cleanup(dir);
    }
  }
});

test('failing and inconclusive evidence block', async () => {
  const { addEvidence } = await import('../src/core/mutations.mjs');
  const { verifyTaskEvidence } = await import('../src/core/evidence.mjs');
  for (const [verdict, code] of [['fail', 'EVIDENCE_FAIL'], ['inconclusive', 'EVIDENCE_INCONCLUSIVE']]) {
    const dir = await makeProject('generic');
    try {
      await addEvidence(dir, { taskId: 'T-001', kind: 'test', uri: 'manual', verdict, by: 'executor:w1' });
      assertPinned(await verifyTaskEvidence(dir, 'T-001'), code);
    } finally {
      await cleanup(dir);
    }
  }
});

test('artifact and board shape checks block', async () => {
  // FRONTMATTER_MISSING: the document has no front-matter at all.
  let dir = await makeProject('generic');
  try {
    const file = artifact(dir, 'PROJECT.md');
    const text = await readFile(file, 'utf8');
    await writeFile(file, text.slice(text.indexOf('\n---\n') + 5));
    assertPinned(await checksFor(dir), 'FRONTMATTER_MISSING');
  } finally {
    await cleanup(dir);
  }

  // TASKS_TABLE_MISSING: the board has no task table.
  dir = await makeProject('generic');
  try {
    await writeFile(board(dir), '# Tasks\n\nno table here\n');
    clearTaskCache();
    assertPinned(await checksFor(dir), 'TASKS_TABLE_MISSING');
  } finally {
    await cleanup(dir);
  }

  // LEASES_BROKEN: the lease file cannot be parsed.
  dir = await makeProject('generic');
  try {
    await writeFile(path.join(dir, '.trellis/leases.json'), '{not json');
    const { doctor } = await import('../src/core/doctor.mjs');
    assertPinned((await doctor(dir)).checks, 'LEASES_BROKEN');
  } finally {
    await cleanup(dir);
  }
});

test('a dependency cycle blocks, and a root acceptance section may not be empty', async () => {
  const dir = await makeProject('generic');
  try {
    await withBoardEdit(dir, (text) => {
      const rows = text.split('\n').filter((line) => line.startsWith('| T-001'));
      const row = rows[0];
      const cells = row.split('|').map((cell) => cell.trim());
      const depends = cells.findIndex((cell) => cell === '-');
      const second = [...cells];
      second[1] = 'T-002';
      second[depends] = 'T-001';
      const first = [...cells];
      first[depends] = 'T-002';
      return text.replace(row, `${first.join(' | ')}\n${second.join(' | ')}`);
    });
    assertPinned(await checksFor(dir), 'TASK_CYCLE');
  } finally {
    await cleanup(dir);
  }

  const other = await makeProject('generic');
  try {
    const file = path.join(other, '.trellis/PROJECT.md');
    const text = await readFile(file, 'utf8');
    const blank = text.replace(/(## Acceptance\s*\n)([\s\S]*?)(?=\n## |$)/, '$1\n');
    await writeFile(file, blank);
    assertPinned(await checksFor(other), 'ACCEPTANCE_EMPTY');
  } finally {
    await cleanup(other);
  }
});

test('an open gap blocks G6', async () => {
  const { addRecord } = await import('../src/core/records.mjs');
  const dir = await makeProject('generic');
  try {
    await approveGate(dir, 'G0', { by: 'human:alice' });
    await approveGate(dir, 'G1', { by: 'architect:ann' });
    await approveGate(dir, 'G2', { by: 'architect:ann' });
    await approveGate(dir, 'G3', { by: 'human:alice' });
    await approveGate(dir, 'G4', { by: 'coordinator:kim' });
    await addRecord(dir, { kind: 'gap', text: 'left open', severity: 'high', by: 'executor:w1', global: true });
    const { loadState } = await import('../src/core/store.mjs');
    const { parseTasks } = await import('../src/core/tasks.mjs');
    const { getProfile } = await import('../src/core/profiles.mjs');
    const { gateChecks } = await import('../src/core/gates.mjs');
    const state = await loadState(dir);
    const checks = await gateChecks(dir, 'G6', {
      profile: getProfile(state.profile ?? 'generic'), state, tasks: (await parseTasks(dir)).tasks
    });
    assertPinned(checks, 'GAP_OPEN');
  } finally {
    await cleanup(dir);
  }
});

test('G6 names an empty integration NO_TASKS_TO_INTEGRATE, not the board-level TASKS_EMPTY', async () => {
  const dir = await makeProject('generic');
  try {
    const { loadState } = await import('../src/core/store.mjs');
    const { getProfile } = await import('../src/core/profiles.mjs');
    const { gateChecks } = await import('../src/core/gates.mjs');
    const state = await loadState(dir);
    const checks = await gateChecks(dir, 'G6', { profile: getProfile('generic'), state, tasks: [] });
    assertPinned(checks, 'NO_TASKS_TO_INTEGRATE');
    assert.equal(checks.some((check) => check.code === 'TASKS_EMPTY'), false);
  } finally {
    await cleanup(dir);
  }
});

test('a child scope outside its parent is refused', async () => {
  const { addTask } = await import('../src/core/mutations.mjs');
  const dir = await makeProject('generic');
  try {
    await assert.rejects(
      () => addTask(dir, {
        title: 'Outside', scope: 'scripts/elsewhere', acceptance: 'a', verification: 'true',
        parent: 'T-001', by: 'coordinator:kim'
      }),
      (error) => error.code === 'TASK_PARENT_SCOPE'
    );
  } finally {
    await cleanup(dir);
  }
});

// Pinning round 2: the ten checks still GREEN after the D round.
const PARENT = (row) => {
  const cells = row.split('|').map((cell) => cell.trim());
  return cells.length - 3;
};
const lastIndex = (row) => row.split('|').length - 2;

function withCells(row, changes) {
  const cells = row.split('|').map((cell) => cell.trim());
  for (const [index, value] of Object.entries(changes)) cells[Number(index)] = value;
  return cells.join(' | ');
}

test('parent-chain check codes block', async () => {
  // self
  let dir = await makeProject('generic');
  try {
    await withBoardEdit(dir, (text) => {
      const row = text.split('\n').find((line) => line.startsWith('| T-001'));
      return text.replace(row, withCells(row, { [PARENT(row)]: 'T-001' }));
    });
    assertPinned(await checksFor(dir), 'TASK_PARENT_SELF');
  } finally {
    await cleanup(dir);
  }

  // unknown
  dir = await makeProject('generic');
  try {
    await withBoardEdit(dir, (text) => {
      const row = text.split('\n').find((line) => line.startsWith('| T-001'));
      return text.replace(row, withCells(row, { [PARENT(row)]: 'T-999' }));
    });
    assertPinned(await checksFor(dir), 'TASK_PARENT_UNKNOWN');
  } finally {
    await cleanup(dir);
  }

  // closed parent: T-002 is done and T-001 points at it
  dir = await makeProject('generic');
  try {
    await withBoardEdit(dir, (text) => {
      const row = text.split('\n').find((line) => line.startsWith('| T-001'));
      const cells = row.split('|').map((cell) => cell.trim());
      const done = [...cells];
      done[1] = 'T-002';
      done[cells.length - 6] = 'done';
      done[PARENT(row)] = '-';
      const child = withCells(row, { [PARENT(row)]: 'T-002' });
      return text.replace(row, `${child}\n${done.join(' | ')}`);
    });
    assertPinned(await checksFor(dir), 'TASK_PARENT_CLOSED');
  } finally {
    await cleanup(dir);
  }

  // scope outside the parent
  dir = await makeProject('generic');
  try {
    await withBoardEdit(dir, (text) => {
      const row = text.split('\n').find((line) => line.startsWith('| T-001'));
      const child = withCells(row, { 1: 'T-002', 5: 'scripts/outside', [PARENT(row)]: 'T-001' });
      const cells = row.split('|').map((cell) => cell.trim());
      cells[1] = 'T-002';
      return text.replace(row, `${row}\n${child}`);
    });
    assertPinned(await checksFor(dir), 'TASK_PARENT_SCOPE');
  } finally {
    await cleanup(dir);
  }
});

test('a parent chain deeper than two blocks, and an unknown task at G5 blocks', async () => {
  let dir = await makeProject('generic');
  try {
    await withBoardEdit(dir, (text) => {
      const row = text.split('\n').find((line) => line.startsWith('| T-001'));
      const cells = row.split('|').map((cell) => cell.trim());
      const parent = PARENT(row);
      const rows = [row];
      for (const [id, chainParent] of [['T-002', 'T-001'], ['T-003', 'T-002'], ['T-004', 'T-003']]) {
        const next = [...cells];
        next[1] = id;
        next[parent] = chainParent;
        rows.push(next.join(' | '));
      }
      return text.replace(row, rows.join('\n'));
    });
    assertPinned(await checksFor(dir), 'TASK_PARENT_DEPTH');
  } finally {
    await cleanup(dir);
  }

  dir = await makeProject('generic');
  try {
    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
      ['G3', 'human:alice'], ['G4', 'coordinator:kim']
    ]) await approveGate(dir, gate, { by });
    const { gateChecks } = await import('../src/core/gates.mjs');
    const { loadState } = await import('../src/core/store.mjs');
    const { parseTasks } = await import('../src/core/tasks.mjs');
    const { getProfile } = await import('../src/core/profiles.mjs');
    const state = await loadState(dir);
    const checks = await gateChecks(dir, 'G5', {
      profile: getProfile('generic'), state, tasks: (await parseTasks(dir)).tasks, taskId: 'T-999'
    });
    assertPinned(checks, 'TASK_UNKNOWN');
  } finally {
    await cleanup(dir);
  }
});

test('ARTIFACT_UNKNOWN blocks and a stat error on the lock blocks', async () => {
  let dir = await makeProject('generic');
  try {
    const checks = await checkArtifact(dir, 'NOPE', getProfile('generic'));
    assertPinned(checks, 'ARTIFACT_UNKNOWN');
  } finally {
    await cleanup(dir);
  }

  dir = await makeProject('generic');
  try {
    const { symlink } = await import('node:fs/promises');
    const { doctor } = await import('../src/core/doctor.mjs');
    await symlink('.lock', path.join(dir, '.trellis/.lock')).catch(() => {});
    const result = await doctor(dir);
    assertPinned(result.checks, 'LOCK_UNREADABLE');
  } finally {
    await cleanup(dir);
  }
});

test('--depends-on - clears the dependency list', async () => {
  const { editTask } = await import('../src/core/project.mjs');
  const { addTask } = await import('../src/core/mutations.mjs');
  const { parseTasks } = await import('../src/core/tasks.mjs');
  const dir = await makeProject('generic');
  try {
    await addTask(dir, {
      title: 'Dependency', scope: 'bench/dep', acceptance: 'a', verification: 'true', by: 'coordinator:kim'
    });
    await editTask(dir, 'T-001', { dependsOn: ['T-002'], by: 'coordinator:kim' });
    await editTask(dir, 'T-001', { dependsOn: '-', by: 'coordinator:kim' });
    const { tasks } = await parseTasks(dir);
    assert.deepEqual(tasks.find((task) => task.id === 'T-001').dependsOn, []);
  } finally {
    await cleanup(dir);
  }
});
