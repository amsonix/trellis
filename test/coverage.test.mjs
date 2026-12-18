import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { planCoverage, projectAcceptanceFromMarkdown, researchReferencesFromMarkdown } from '../src/core/coverage.mjs';
import { addRecord } from '../src/core/records.mjs';
import { addTask, claimTask, editTask, addEvidence, reportTask } from '../src/core/mutations.mjs';
import { approveGate, projectStatus, taskShow } from '../src/core/project.mjs';
import { createAdr } from '../src/core/docs.mjs';
import { parseTasks } from '../src/core/tasks.mjs';
import { appendTask, cleanup, makeProject, replace } from './helpers.mjs';

const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

test('coverage maps ROADMAP exit criteria through Source', async () => {
  const dir = await makeProject('generic');
  try {
    let coverage = await planCoverage(dir);
    const m0 = coverage.milestones.find((item) => item.id === 'M0');
    assert.equal(m0.criteria.length, 3);
    assert.equal(m0.criteria[0].covered, true);
    assert.deepEqual(m0.criteria[0].tasks, ['T-001']);
    assert.deepEqual(m0.uncovered, [2, 3]);

    await addTask(dir, {
      title: 'Exit two', scope: 'docs/b', acceptance: 'b', verification: 'manual',
      source: 'ROADMAP#M0/exit-2', by: 'architect:ann'
    });
    coverage = await planCoverage(dir);
    const updated = coverage.milestones.find((item) => item.id === 'M0');
    assert.equal(updated.criteria[1].covered, true);
    assert.deepEqual(updated.uncovered, [3]);

    await addTask(dir, {
      title: 'Whole milestone', scope: 'docs/c', acceptance: 'c', verification: 'manual',
      source: 'ROADMAP#M0', by: 'architect:ann'
    });
    coverage = await planCoverage(dir);
    assert.deepEqual(coverage.milestones.find((item) => item.id === 'M0').uncovered, []);
  } finally {
    await cleanup(dir);
  }
});

test('PROJECT acceptance IDs are parsed from ordered and checkbox lists', () => {
  const parsed = projectAcceptanceFromMarkdown([
    '# Project',
    '## Acceptance',
    '1. AC-1: The first criterion is verifiable.',
    '- [ ] AC-2: The second criterion is verifiable.'
  ].join('\n'));
  assert.deepEqual(parsed.criteria, [
    { id: 'AC-1', text: 'The first criterion is verifiable.' },
    { id: 'AC-2', text: 'The second criterion is verifiable.' }
  ]);
  assert.deepEqual(parsed.untracked, []);
});

test('a resolved RESEARCH question remains addressable from its finding', () => {
  const refs = researchReferencesFromMarkdown([
    '# Research',
    '## Findings',
    '### F1 — Q7 — answer to the resolved question'
  ].join('\n'));
  assert.deepEqual(refs.questions, ['Q7']);
  assert.deepEqual(refs.findings, ['F1']);
});

test('an invalid source is refused', async () => {
  const dir = await makeProject('generic');
  try {
    await assert.rejects(
      () => addTask(dir, {
        title: 'Bad source', scope: 'docs/b', acceptance: 'b', verification: 'manual',
        source: 'ROADMAP#M0/exit-9', by: 'architect:ann'
      }),
      (error) => error.code === 'TASK_INVALID'
    );
    await assert.rejects(
      () => addTask(dir, {
        title: 'Bad artifact', scope: 'docs/c', acceptance: 'c', verification: 'manual',
        source: 'NOPE#section', by: 'architect:ann'
      }),
      (error) => error.code === 'TASK_INVALID'
    );
  } finally {
    await cleanup(dir);
  }
});

test('status reports uncovered criteria for an active milestone', async () => {
  const dir = await makeProject('generic');
  try {
    const status = await projectStatus(dir);
    assert.ok(status.attention.some((item) => item.code === 'MILESTONE_UNCOVERED' && item.milestone === 'M0'));
  } finally {
    await cleanup(dir);
  }
});

test('task derive creates an explicit child that inherits the source', async () => {
  const dir = await makeProject('generic');
  try {
    const result = await execFileAsync(process.execPath, [
      bin, 'task', 'derive', 'T-001',
      '--title', 'Boundary', '--scope', 'src/child',
      '--acceptance', 'boundary handled', '--verification', 'manual',
      '--kind', 'child', '--by', 'architect:ann', '--json'
    ], { cwd: dir });
    const data = JSON.parse(result.stdout).data;
    assert.equal(data.task.parent, 'T-001');
    assert.equal(data.task.source, 'ROADMAP#M0/exit-1,PROJECT#AC-1,PROJECT#AC-2');
  } finally {
    await cleanup(dir);
  }
});

test('plan coverage is exposed through the CLI and --strict fails on gaps', async () => {
  const dir = await makeProject('generic');
  try {
    await replace(dir, '.trellis/docs/ROADMAP.md', '**Status:** planned', '**Status:** active');
    await addTask(dir, {
      title: 'Exit two', scope: 'docs/exit-two', acceptance: 'exit two', verification: 'manual',
      source: 'ROADMAP#M0/exit-2', by: 'coordinator:kim'
    });
    await addTask(dir, {
      title: 'Exit three', scope: 'docs/exit-three', acceptance: 'exit three', verification: 'manual',
      source: 'ROADMAP#M0/exit-3', by: 'coordinator:kim'
    });
    await addTask(dir, {
      title: 'First useful slice', scope: 'docs/slice', acceptance: 'slice', verification: 'manual',
      milestone: 'M1', source: 'ROADMAP#M1/exit-1', by: 'coordinator:kim'
    });
    await addTask(dir, {
      title: 'Reproducible result', scope: 'docs/repro', acceptance: 'repro', verification: 'manual',
      milestone: 'M1', source: 'ROADMAP#M1/exit-2', by: 'coordinator:kim'
    });

    await editTask(dir, 'T-001', {
      source: 'ROADMAP#M0/exit-1,PROJECT#AC-1', by: 'coordinator:kim'
    });
    const json = await execFileAsync(process.execPath, [bin, 'plan', 'coverage', '--json'], { cwd: dir });
    const data = JSON.parse(json.stdout).data;
    assert.equal(data.totals.uncovered, 0, 'all ROADMAP exits are covered');
    assert.equal(data.totals.projectAcceptanceUncovered, 1, 'one G0 acceptance is not linked');

    let strict;
    try {
      await execFileAsync(process.execPath, [bin, 'plan', 'coverage', '--strict'], { cwd: dir });
      strict = 0;
    } catch (error) {
      strict = error.code;
    }
    assert.equal(strict, 3);

    await editTask(dir, 'T-001', {
      source: 'ROADMAP#M0/exit-1,PROJECT#AC-1,PROJECT#AC-2', by: 'coordinator:kim'
    });
    const complete = await execFileAsync(process.execPath, [bin, 'plan', 'coverage', '--strict', '--json'], { cwd: dir });
    assert.equal(JSON.parse(complete.stdout).ok, true, 'all tracked G0 acceptance and G3 exits now link to tasks');
  } finally {
    await cleanup(dir);
  }
});

test('--strict mirrors G3: planned milestone gaps are advisory, active ones block', async () => {
  const dir = await makeProject('generic');
  try {
    const cli = async (args) => {
      try {
        const { stdout } = await execFileAsync(process.execPath, [bin, ...args, '--dir', dir]);
        return { code: 0, stdout };
      } catch (error) {
        return { code: error.code, stdout: error.stdout };
      }
    };
    // The template has M0/M1 planned with uncovered exits; G3 accepts that.
    const data = await planCoverage(dir);
    assert.ok(data.totals.uncovered > 0);
    const lenient = await cli(['plan', 'coverage', '--strict']);
    assert.equal(lenient.code, 0, 'planned milestones do not fail strict');

    await replace(dir, '.trellis/docs/ROADMAP.md', '**Status:** planned', '**Status:** active');
    const strict = await cli(['plan', 'coverage', '--strict']);
    assert.equal(strict.code, 3);
    assert.match(strict.stdout, /note: M1 not active/);
  } finally {
    await cleanup(dir);
  }
});

test('G3 refuses a PROJECT acceptance with no task Source and accepts the linked edge', async () => {
  const dir = await makeProject('generic');
  try {
    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann']
    ]) await approveGate(dir, gate, { by });

    await editTask(dir, 'T-001', {
      source: 'ROADMAP#M0/exit-1,PROJECT#AC-1', by: 'coordinator:kim'
    });
    await assert.rejects(
      () => approveGate(dir, 'G3', { by: 'human:alice' }),
      (error) => error.code === 'GATE_BLOCKED' &&
        error.details.checks.some((check) => check.code === 'PROJECT_ACCEPTANCE_UNCOVERED')
    );

    await editTask(dir, 'T-001', {
      source: 'ROADMAP#M0/exit-1,PROJECT#AC-1,PROJECT#AC-2', by: 'coordinator:kim'
    });
    const approved = await approveGate(dir, 'G3', { by: 'human:alice' });
    assert.equal(approved.status, 'passed');
  } finally {
    await cleanup(dir);
  }
});

test('legacy unnumbered PROJECT acceptance warns but does not block G3', async () => {
  const dir = await makeProject('generic');
  try {
    await replace(dir, '.trellis/PROJECT.md', 'AC-1: A person can tell', 'A person can tell');
    await replace(dir, '.trellis/PROJECT.md', 'AC-2: The acceptance criteria', 'The acceptance criteria');
    await editTask(dir, 'T-001', { source: 'ROADMAP#M0/exit-1', by: 'coordinator:kim' });
    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann']
    ]) await approveGate(dir, gate, { by });

    const approved = await approveGate(dir, 'G3', { by: 'human:alice' });
    assert.equal(approved.status, 'passed');
    assert.ok(approved.checks.some((check) =>
      check.code === 'PROJECT_ACCEPTANCE_UNTRACKED' && check.severity === 'warn'
    ));
  } finally {
    await cleanup(dir);
  }
});

test('G3 rejects a manually edited task Source that names no PROJECT acceptance', async () => {
  const dir = await makeProject('generic');
  try {
    await appendTask(dir,
      '| T-002 | M0 | Invalid project link | executor | src/invalid-link | - | a | manual | todo | medium | - | - | PROJECT#AC-99 |'
    );
    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann']
    ]) await approveGate(dir, gate, { by });
    await assert.rejects(
      () => approveGate(dir, 'G3', { by: 'human:alice' }),
      (error) => error.code === 'GATE_BLOCKED' &&
        error.details.checks.some((check) => check.code === 'PROJECT_ACCEPTANCE_SOURCE_INVALID')
    );
  } finally {
    await cleanup(dir);
  }
});

test('G3 rejects duplicate PROJECT acceptance IDs', async () => {
  const dir = await makeProject('generic');
  try {
    await replace(dir, '.trellis/PROJECT.md', 'AC-2:', 'AC-1:');
    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann']
    ]) await approveGate(dir, gate, { by });
    await assert.rejects(
      () => approveGate(dir, 'G3', { by: 'human:alice' }),
      (error) => error.code === 'GATE_BLOCKED' &&
        error.details.checks.some((check) => check.code === 'PROJECT_ACCEPTANCE_ID_DUPLICATE')
    );
  } finally {
    await cleanup(dir);
  }
});

test('RESEARCH question/finding Source refs are validated and load research in task context', async () => {
  const dir = await makeProject('generic');
  try {
    const added = await addTask(dir, {
      title: 'Research-backed work', scope: 'src/research-work', acceptance: 'work', verification: 'manual',
      source: 'ROADMAP#M0/exit-2,RESEARCH#F1,RESEARCH#Q1', by: 'architect:ann'
    });
    assert.equal(added.task.source, 'ROADMAP#M0/exit-2,RESEARCH#F1,RESEARCH#Q1');
    const shown = await taskShow(dir, added.task.id, { context: true });
    assert.ok(shown.read.includes('.trellis/docs/RESEARCH.md'));

    await assert.rejects(
      () => addTask(dir, {
        title: 'Bad research ref', scope: 'src/bad-research-ref', acceptance: 'bad', verification: 'manual',
        source: 'RESEARCH#F9', by: 'architect:ann'
      }),
      (error) => error.code === 'TASK_INVALID' &&
        error.details.checks.some((check) => check.code === 'TASK_SOURCE_INVALID')
    );
  } finally {
    await cleanup(dir);
  }
});

test('G3 rejects a manually edited task Source with an unknown RESEARCH finding', async () => {
  const dir = await makeProject('generic');
  try {
    await appendTask(dir,
      '| T-002 | M0 | Invalid research link | executor | src/invalid-research-link | - | a | manual | todo | medium | - | - | RESEARCH#F9 |'
    );
    const coverage = await planCoverage(dir);
    assert.deepEqual(coverage.research.invalidRefs, [
      { task: 'T-002', source: 'RESEARCH#F9', reason: 'names no RESEARCH question or finding' }
    ]);
    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann']
    ]) await approveGate(dir, gate, { by });
    await assert.rejects(
      () => approveGate(dir, 'G3', { by: 'human:alice' }),
      (error) => error.code === 'GATE_BLOCKED' &&
        error.details.checks.some((check) => check.code === 'RESEARCH_SOURCE_INVALID')
    );
  } finally {
    await cleanup(dir);
  }
});

test('plan coverage strict rejects an invalid RESEARCH anchor even when all criteria are mapped', async () => {
  const dir = await makeProject('generic');
  try {
    for (const [milestone, criterion] of [
      ['M0', 2], ['M0', 3], ['M1', 1], ['M1', 2]
    ]) await addTask(dir, {
      title: `${milestone} exit ${criterion}`,
      scope: `docs/${milestone.toLowerCase()}-exit-${criterion}`,
      acceptance: 'exit covered',
      verification: 'manual',
      milestone,
      source: `ROADMAP#${milestone}/exit-${criterion}`,
      by: 'coordinator:kim'
    });
    await appendTask(dir,
      '| T-006 | M1 | Invalid research source | executor | docs/invalid-research-source | - | a | manual | todo | medium | - | - | RESEARCH#F99 |'
    );

    const coverage = await planCoverage(dir);
    assert.equal(coverage.totals.uncovered, 0);
    assert.equal(coverage.totals.projectAcceptanceUncovered, 0);
    assert.equal(coverage.totals.orphanTasks, 0);
    assert.equal(coverage.totals.invalidResearchRefs, 1);

    let strict;
    try {
      await execFileAsync(process.execPath, [bin, 'plan', 'coverage', '--strict'], { cwd: dir });
      strict = 0;
    } catch (error) {
      strict = error.code;
    }
    assert.equal(strict, 3);
  } finally {
    await cleanup(dir);
  }
});

test('G3 rejects duplicate RESEARCH finding IDs', async () => {
  const dir = await makeProject('generic');
  try {
    await replace(
      dir,
      '.trellis/docs/RESEARCH.md',
      '## Prior art',
      '### F1 — Q1 — duplicated finding\n\n## Prior art'
    );
    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann']
    ]) await approveGate(dir, gate, { by });
    await assert.rejects(
      () => approveGate(dir, 'G3', { by: 'human:alice' }),
      (error) => error.code === 'GATE_BLOCKED' &&
        error.details.checks.some((check) => check.code === 'RESEARCH_SOURCE_ID_DUPLICATE')
    );
  } finally {
    await cleanup(dir);
  }
});

test('a stable ADR Source is validated and included in task context', async () => {
  const dir = await makeProject('generic');
  try {
    const adr = await createAdr(dir, { title: 'Use the event ledger', status: 'accepted', by: 'architect:ann' });
    const task = await addTask(dir, {
      title: 'Implement the ledger', scope: 'src/ledger', acceptance: 'ledger works', verification: 'manual',
      source: `ADR#${adr.number},ROADMAP#M0/exit-2`, by: 'coordinator:kim'
    });
    assert.equal(task.task.source, `ADR#${adr.number},ROADMAP#M0/exit-2`);
    const shown = await taskShow(dir, task.task.id, { context: true });
    assert.ok(shown.read.includes(adr.path));

    const coverage = await planCoverage(dir);
    assert.equal(coverage.totals.invalidAdrRefs, 0);
    assert.deepEqual(coverage.adrs.invalidRefs, []);
  } finally {
    await cleanup(dir);
  }
});

test('G3 rejects an ADR Source that names no existing architecture decision', async () => {
  const dir = await makeProject('generic');
  try {
    await appendTask(dir,
      '| T-002 | M0 | Invalid ADR link | executor | src/invalid-adr-link | - | a | manual | todo | medium | - | - | ADR#9999 |'
    );
    for (const [gate, by] of [
      ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann']
    ]) await approveGate(dir, gate, { by });
    await assert.rejects(
      () => approveGate(dir, 'G3', { by: 'human:alice' }),
      (error) => error.code === 'GATE_BLOCKED' &&
        error.details.checks.some((check) => check.code === 'ADR_SOURCE_INVALID')
    );
  } finally {
    await cleanup(dir);
  }
});

test('plan coverage strict rejects an invalid ADR Source anchor', async () => {
  const dir = await makeProject('generic');
  try {
    for (const [milestone, criterion] of [
      ['M0', 2], ['M0', 3], ['M1', 1], ['M1', 2]
    ]) await addTask(dir, {
      title: `${milestone} exit ${criterion}`,
      scope: `docs/${milestone.toLowerCase()}-adr-exit-${criterion}`,
      acceptance: 'exit covered',
      verification: 'manual',
      milestone,
      source: `ROADMAP#${milestone}/exit-${criterion}`,
      by: 'coordinator:kim'
    });
    await appendTask(dir,
      '| T-006 | M1 | Invalid ADR source | executor | docs/invalid-adr-source | - | a | manual | todo | medium | - | - | ADR#9999 |'
    );
    const coverage = await planCoverage(dir);
    assert.equal(coverage.totals.uncovered, 0);
    assert.equal(coverage.totals.projectAcceptanceUncovered, 0);
    assert.equal(coverage.totals.invalidAdrRefs, 1);
    await assert.rejects(
      () => execFileAsync(process.execPath, [bin, 'plan', 'coverage', '--strict'], { cwd: dir }),
      (error) => error.code === 3
    );
  } finally {
    await cleanup(dir);
  }
});

test('a child inherits its parent source and is not an orphan', async () => {
  const dir = await makeProject('generic');
  try {
    await addTask(dir, {
      title: 'Child', scope: 'src/child', acceptance: 'child', verification: 'manual',
      parent: 'T-001', by: 'architect:ann'
    });
    const { tasks } = await parseTasks(dir);
    const child = tasks.find((task) => task.id === 'T-002');
    assert.equal(child.source, 'ROADMAP#M0/exit-1,PROJECT#AC-1,PROJECT#AC-2');

    const coverage = await planCoverage(dir);
    const m0 = coverage.milestones.find((item) => item.id === 'M0');
    assert.deepEqual(m0.criteria[0].tasks, ['T-001', 'T-002']);
    assert.deepEqual(m0.orphans, []);
    assert.equal(coverage.totals.orphanTasks, 0);

    const shown = await taskShow(dir, 'T-002', { context: true });
    assert.equal(shown.effectiveSource, 'ROADMAP#M0/exit-1,PROJECT#AC-1,PROJECT#AC-2');
  } finally {
    await cleanup(dir);
  }
});

test('a follow-up does not inherit the parent source', async () => {
  const dir = await makeProject('generic');
  try {
    await claimTask(dir, 'T-001', { by: 'executor:w1' });
    await addTask(dir, {
      title: 'Follow-up', scope: 'src/child', acceptance: 'follow', verification: 'manual',
      followUpOf: 'T-001', by: 'architect:ann'
    });
    const { tasks } = await parseTasks(dir);
    assert.equal(tasks.find((task) => task.id === 'T-002').source, null);
  } finally {
    await cleanup(dir);
  }
});

test('attaching an existing task to a parent inherits the source', async () => {
  const dir = await makeProject('generic');
  try {
    await addTask(dir, {
      title: 'Loose', scope: 'src/child', acceptance: 'loose', verification: 'manual',
      parent: 'T-001', source: '-', by: 'architect:ann'
    });
    await editTask(dir, 'T-002', { parent: 'T-001', by: 'architect:ann' });
    const { tasks } = await parseTasks(dir);
    assert.equal(tasks.find((task) => task.id === 'T-002').source, 'ROADMAP#M0/exit-1,PROJECT#AC-1,PROJECT#AC-2');
  } finally {
    await cleanup(dir);
  }
});

test('source accepts multiple values and RECORD#R-NNN', async () => {
  const dir = await makeProject('generic');
  try {
    await addTask(dir, {
      title: 'From a decision',
      scope: 'docs/multi',
      acceptance: 'm',
      verification: 'manual',
      source: 'RECORD#r-001,ROADMAP#M0/exit-1',
      by: 'architect:ann'
    });
    const { tasks } = await parseTasks(dir);
    const added = tasks.find((task) => task.id === 'T-002');
    assert.equal(added.source, 'RECORD#R-001,ROADMAP#M0/exit-1');

    const coverage = await planCoverage(dir);
    const m0 = coverage.milestones.find((item) => item.id === 'M0');
    assert.deepEqual(m0.criteria[0].tasks, ['T-001', 'T-002']);
  } finally {
    await cleanup(dir);
  }
});

test('invalid source prefix and malformed record id are refused', async () => {
  const dir = await makeProject('generic');
  try {
    for (const source of ['NOPE#x', 'RECORD#abc', 'ROADMAP#M0/exit-9', 'PROJECT#AC-99']) {
      await assert.rejects(
        () => addTask(dir, {
          title: 'Bad source', scope: 'docs/bad', acceptance: 'b', verification: 'manual',
          source, by: 'architect:ann'
        }),
        (error) => error.code === 'TASK_INVALID'
      );
    }
  } finally {
    await cleanup(dir);
  }
});

test('a RECORD-only source does not cover a criterion but is not an orphan', async () => {
  const dir = await makeProject('generic');
  try {
    await claimTask(dir, 'T-001', { by: 'executor:w1' });
    await addEvidence(dir, { taskId: 'T-001', kind: 'test', uri: 'manual', verdict: 'pass', by: 'executor:w1' });
    await reportTask(dir, 'T-001', { state: 'done', by: 'executor:w1' });
    await addRecord(dir, { kind: 'decision', text: 'which path?', fromTask: 'T-001', by: 'executor:w1' });

    await addTask(dir, {
      title: 'Decision follow-up',
      scope: 'docs/decision',
      acceptance: 'd',
      verification: 'manual',
      source: 'RECORD#R-001',
      by: 'architect:ann'
    });

    const coverage = await planCoverage(dir);
    const m0 = coverage.milestones.find((item) => item.id === 'M0');
    assert.ok(!m0.criteria[0].tasks.includes('T-002'));
    assert.equal(coverage.totals.orphanTasks, 0);
  } finally {
    await cleanup(dir);
  }
});
