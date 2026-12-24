import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { approveGate } from '../src/core/gates.mjs';
import { addChange, addRecord, addTask, finishTask, resolveRecord, startTask } from '../src/core/mutations.mjs';
import { agentBrief, nextAction, projectContext, projectStatus, taskShow } from '../src/core/project.mjs';
import { appendTask, cleanup, makeProject, replace } from './helpers.mjs';
import { runCli } from './cli-inproc.mjs';

const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

async function approvePlan(dir) {
  for (const [gate, by] of [
    ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
    ['G3', 'human:alice'], ['G4', 'coordinator:kim']
  ]) await approveGate(dir, gate, { by });
}

test('gate reads name real approvers and the human-only waiver template', async () => {
  const dir = await makeProject('generic');
  try {
    const next = await nextAction(dir, 'executor');
    assert.equal(next.kind, 'gate');
    assert.deepEqual(next.gate.approvers, ['human']);
    assert.equal(next.command, 'trellis gate G0 --approve --by human:<name>');
    assert.match(next.waiveCommand, /^trellis gate G0 --waive --by human:<name> --reason/);

    const status = await projectStatus(dir);
    assert.equal(status.next.command, next.command);
    assert.deepEqual(status.next.gate.approvers, ['human']);
    assert.equal(status.next.waiveCommand, next.waiveCommand);

    const brief = await agentBrief(dir, { role: 'executor' });
    assert.deepEqual(brief.gate.approvers, ['human']);
    assert.equal(brief.commands.waive, next.waiveCommand);

    const context = await projectContext(dir, { role: 'executor' });
    assert.equal(context.gate.command, next.command);
    assert.equal(context.gate.waiveCommand, next.waiveCommand);
    assert.ok(context.intake.guidance);
    assert.match(context.intake.commands.decision, /record add --kind decision --global/);
    assert.match(context.intake.commands.confirm, /record resolve .* --by human/);
  } finally {
    await cleanup(dir);
  }
});

test('a pending task review routes every approval to G5 with its task id', async () => {
  const dir = await makeProject('generic');
  try {
    await approvePlan(dir);
    await startTask(dir, 'T-001', { by: 'executor:alice' });
    await finishTask(dir, 'T-001', { run: 'true', by: 'executor:alice', disposition: 'clear' });
    const review = await nextAction(dir, 'reviewer');
    assert.equal(review.kind, 'gate');
    assert.deepEqual(review.gate.approvers, ['reviewer']);
    assert.equal(review.command, 'trellis gate G5 --task T-001 --approve --by reviewer:<name>');
    const context = await projectContext(dir, { role: 'reviewer' });
    const brief = await agentBrief(dir, { role: 'executor' });
    const shown = await taskShow(dir, 'T-001', { context: true });
    assert.equal((await projectStatus(dir)).next.command, review.command);
    assert.equal(context.next.command, review.command);
    assert.equal(context.commands.approve, review.command);
    assert.equal(context.commands.waive, null);
    assert.equal(brief.commands.approve, null);
    assert.ok(brief.commands.request.includes(review.command));
    assert.equal(brief.guide.gate, 'G5');
    assert.equal(shown.gate.id, 'G5');
    assert.equal(shown.gate.task, 'T-001');
    assert.equal(shown.gate.waiveCommand, null);
    for (const command of ['status', 'context']) {
      const { stdout } = await runCli([command, '--panel', '--dir', dir]);
      assert.match(stdout, /G5 Task review for T-001/);
      assert.ok(stdout.includes(review.command));
    }
  } finally {
    await cleanup(dir);
  }
});

test('a stale G0 directs readers to re-approve G0 before considering G1', async () => {
  const dir = await makeProject('generic');
  try {
    await approveGate(dir, 'G0', { by: 'human:alice' });
    await replace(dir, '.trellis/PROJECT.md', 'test-project', 'updated-project');
    const next = await nextAction(dir);
    assert.equal(next.gate.stale, true);
    assert.deepEqual(next.gate.approvers, ['human']);
    assert.equal(next.command, 'trellis gate G0 --approve --by human:<name>');
    assert.equal(next.waiveCommand, null);
    assert.match(next.reason, /re-approve/);
    assert.equal((await projectStatus(dir)).next.gate.stale, true);
    for (const command of [['status'], ['next'], ['brief'], ['context'], ['context', '--panel'], ['status', '--panel']]) {
      const { stdout } = await runCli([...command, '--dir', dir]);
      assert.match(stdout, /re-approve/);
      assert.match(stdout, /trellis gate G0 --approve/);
      assert.doesNotMatch(stdout, /--waive/);
    }
    for (const data of [await agentBrief(dir), await projectContext(dir)]) {
      assert.equal(data.gate.id, 'G0');
      assert.equal(data.gate.stale, true);
      assert.equal(data.commands.approve, next.command);
      assert.equal(data.commands.waive, null);
      assert.equal(data.guide.gate, 'G0');
    }
  } finally {
    await cleanup(dir);
  }
});

test('context, brief and next expose milestone and Source without changing hard gates', async () => {
  const dir = await makeProject('generic');
  try {
    await approvePlan(dir);
    const next = await nextAction(dir, 'executor', { context: true });
    assert.equal(next.tasks[0].milestone, 'M0');
    assert.equal((await agentBrief(dir)).commands.blocked, null);
    const { stdout } = await runCli(['next', '--context', '--dir', dir]);
    assert.match(stdout, /milestone: M0 .* ROADMAP#M0\/exit-1/);
    assert.match(next.tasks[0].effectiveSource, /ROADMAP#M0\/exit-1/);

    await startTask(dir, 'T-001', { by: 'executor:alice' });
    const context = await projectContext(dir, { role: 'executor:alice' });
    assert.equal(context.tasks.active[0].milestone, 'M0');
    assert.match(context.tasks.active[0].effectiveSource, /ROADMAP#M0\/exit-1/);
    assert.ok(context.intake.guidance);

    const brief = await agentBrief(dir, { role: 'executor' });
    assert.equal(brief.task.milestone, 'M0');
    assert.match((await agentBrief(dir)).commands.blocked, /task ask T-001 .* --by executor:/);
    assert.match(brief.task.effectiveSource, /ROADMAP#M0\/exit-1/);

    // In-scope follow-up needs no new change or confirmation record.
    const followUp = await addTask(dir, {
      title: 'In-scope detail', scope: 'src/detail', acceptance: 'a', verification: 'true',
      followUpOf: 'T-001', by: 'executor:alice'
    });
    assert.equal(followUp.task.role, 'executor');

    const backlog = await runTemplate(dir, context.intake.commands.backlog);
    assert.equal(backlog.tasks.find((task) => task.id === 'T-001').status, 'in_progress');
    assert.ok(backlog.tasks.some((task) => task.id === followUp.task.id));
  } finally {
    await cleanup(dir);
  }
});

// Single-word fixture values let the CLI consume the advertised flags directly.
async function runTemplate(dir, template, values = {}) {
  let command = template;
  for (const [key, value] of Object.entries(values)) command = command.replaceAll(key, value);
  const [binName, ...args] = command.replaceAll('"', '').split(' ');
  assert.equal(binName, 'trellis');
  if (!args.includes('--json')) args.push('--json');
  const result = await runCli([...args, '--dir', dir]);
  assert.equal(result.code, 0, result.stdout);
  return JSON.parse(result.stdout).data;
}

test('intake templates link the decision, M1 exit and change through G6', async () => {
  const dir = await makeProject('generic');
  try {
    await approvePlan(dir);
    const { commands } = (await projectContext(dir)).intake;
    const fields = {
      '<role>:<name>': 'coordinator:kim', '<proposal>': 'Export', '<title>': 'Export',
      '<paths>': 'src/export', '<a>': 'CSV', '<v>': 'true'
    };
    const decision = await runTemplate(dir, commands.decision, fields);
    const resolved = await runTemplate(dir, commands.confirm, {
      '<R-NNN>': decision.id, '<decision>': 'accepted', '<name>': 'alice'
    });
    assert.equal(resolved.followUp, 'required');
    const change = await runTemplate(dir, commands.change, fields);
    const { task } = await runTemplate(dir, commands.task, {
      ...fields, 'C-NNN': change.id, 'R-NNN': decision.id, 'Mx': 'M1', 'exit-N': 'exit-1'
    });
    assert.equal(task.milestone, 'M1');
    assert.deepEqual(task.source.split(',').sort(), ['CHANGE#C-001', 'RECORD#R-001', 'ROADMAP#M1/exit-1']);
    const other = await runTemplate(dir, commands.decision, { ...fields, '<proposal>': 'Defer' });
    const closed = await runTemplate(dir, commands.close, {
      '<R-NNN>': other.id, '<decision>': 'deferred', '<name>': 'alice'
    });
    assert.equal(closed.followUp, 'none');
    for (const id of ['T-001', task.id]) {
      await startTask(dir, id, { by: 'executor:alice' });
      await finishTask(dir, id, { run: 'true', by: 'executor:alice', disposition: 'clear' });
      if (id === 'T-001') assert.equal((await nextAction(dir)).tasks[0].id, task.id);
      const shown = await taskShow(dir, id, { context: true });
      assert.equal(shown.gate.id, 'G5');
      assert.equal(shown.gate.task, id);
    }
    for (const id of ['T-001', task.id]) {
      const review = await projectContext(dir, { role: 'reviewer' });
      assert.equal(review.gate.task, id);
      await runTemplate(dir, review.commands.approve, { '<name>': 'bob' });
    }
    const integration = await nextAction(dir);
    assert.equal(integration.gate.id, 'G6');
    const result = await runTemplate(dir, integration.command, { '<name>': 'ann' });
    assert.equal(result.status, 'passed');
  } finally {
    await cleanup(dir);
  }
});

test('task show --context prints milestone, effective Source and gate approvers', async () => {
  const dir = await makeProject('generic');
  try {
    await approvePlan(dir);
    await startTask(dir, 'T-001', { by: 'executor:alice' });
    const { stdout } = await execFileAsync(process.execPath, [bin, 'task', 'show', 'T-001', '--context'], { cwd: dir });
    assert.match(stdout, /milestone: M0/);
    assert.match(stdout, /ROADMAP#M0\/exit-1/);
    assert.match(stdout, /gate: G6 .* approvers: verifier, human/);
    assert.match(stdout, /waive:/);
  } finally {
    await cleanup(dir);
  }
});

test('requirement review connects decisions, changes, inherited sources and immediate dependencies', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  const by = 'coordinator:kim';
  const decision = await addRecord(dir, { kind: 'decision', text: '选择格式', global: true, by });
  await resolveRecord(dir, decision.id, { resolution: '支持批量导出', by: 'human:alice', followUp: 'required' });
  await addChange(dir, { title: 'CSV reports', scope: 'reports', acceptance: 'valid rows', by });
  await appendTask(dir, '| T-002 | M1 | Reports | executor | reports | T-001 | rows | true | todo | medium | - | - | RECORD#R-001,CHANGE#C-001,ROADMAP#M1/exit-1 |');
  await appendTask(dir, '| T-003 | M1 | Headers | executor | reports/header | - | labels | true | todo | medium | - | T-002 | - |');
  await appendTask(dir, '| T-004 | M1 | Publish | executor | dist | T-002 | live | true | todo | medium | - | - | ROADMAP#M1/exit-2 |');
  const { intake } = await projectContext(dir, { requirement: '批量导出' });
  const review = intake.assessment;
  assert.deepEqual(review.tasks.items.map((task) => task.id), ['T-002', 'T-003']);
  const [parent, child] = review.tasks.items;
  assert.deepEqual(parent.dependsOn, ['T-001']);
  assert.deepEqual(parent.dependents, ['T-004']);
  assert.deepEqual(parent.children, ['T-003']);
  assert.equal(child.parent, 'T-002');
  assert.match(child.effectiveSource, /RECORD#R-001/);
  assert.equal(review.records.items[0].followUp, 'required');
  assert.equal(review.changes.items[0].id, 'C-001');
  assert.equal(review.milestones.items[0].criteria[0].source, 'ROADMAP#M1/exit-1');
  assert.deepEqual(review.milestones.items[0].criteria[0].tasks, ['T-002', 'T-003']);
  const byChange = (await projectContext(dir, { requirement: 'CSV' })).intake.assessment;
  assert.equal(byChange.tasks.total, 2);
  assert.equal(byChange.records.items[0].resolution, '支持批量导出');
});

test('scope review distinguishes a live lease from task similarity and previews current approvals', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  await approvePlan(dir);
  await startTask(dir, 'T-001', { by: 'executor:alice' });
  const options = { requirement: '导出', scope: './src/export/,src/export', milestone: 'M8' };
  const review = (await projectContext(dir, options)).intake.assessment;
  assert.deepEqual(review.scope, ['src/export']);
  assert.deepEqual(review.tasks.items[0].reasons, ['scope']);
  assert.equal(review.leaseConflicts[0].actor, 'executor:alice');
  assert.deepEqual(review.gates.ifRoadmapStructureChanges, ['G3', 'G4']);
  assert.deepEqual(review.gates.ifChangeTaskAdded, []);
  assert.match(review.guidance, /M8.*ROADMAP/);
  await replace(dir, '.trellis/docs/ROADMAP.md', 'Build, test and lint', '批量导出');
  const after = (await projectContext(dir, { requirement: '导出', scope: 'src2' })).intake.assessment;
  assert.deepEqual(after.gates.alreadyStale, ['G3', 'G4']);
  assert.match(after.guidance, /trellis next/);
  assert.deepEqual(after.gates.ifRoadmapStructureChanges, []);
  assert.deepEqual(after.leaseConflicts, []);
  assert.equal(after.tasks.total, 0);
  assert.deepEqual(after.milestones.items[0].reasons, ['text']);
});

test('review looks beyond the first page, includes closed work and reports truncation', async (t) => {
  const dir = await makeProject('solo');
  t.after(() => cleanup(dir));
  await appendTask(dir, '| T-002 | M1 | 导出 | executor | reports | - | csv | true | done | medium | - | - | ROADMAP#M1/exit-1 |');
  await appendTask(dir, '| T-003 | M1 | 导出 | executor | files | - | zip | true | canceled | medium | - | - | ROADMAP#M1/exit-1 |');
  const options = { requirement: '导出', limit: 1 };
  const page = (await projectContext(dir, options)).intake.assessment.tasks;
  assert.equal(page.truncated, true);
  assert.equal(page.total, 2);
  const all = (await projectContext(dir, { ...options, limit: 0 })).intake.assessment.tasks;
  assert.deepEqual(all.items.map((task) => task.status), ['done', 'canceled']);
  const empty = (await projectContext(dir, { requirement: '登录' })).intake.assessment;
  assert.equal(empty.milestones.total, 0);
  assert.match(empty.guidance, /ROADMAP/);
});

test('short result pages keep the strongest task together with its source and milestone', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  for (const text of ['DeviceLost', 'DeviceLost requires independent device checks on Metal']) {
    await addRecord(dir, { kind: 'decision', text, global: true, by: 'coordinator:kim' });
  }
  await appendTask(dir, '| T-002 | M1 | DeviceLost 恢复 | executor | platform | - | isolation | true | todo | medium | - | - | RECORD#R-002 |');
  const options = { requirement: 'DeviceLost 恢复', scope: 'src', limit: 1 };
  const review = (await projectContext(dir, options)).intake.assessment;
  assert.equal(review.tasks.items[0].id, 'T-002');
  assert.equal(review.records.items[0].id, 'R-002');
  assert.equal(review.milestones.items[0].id, 'M1');
  const explicit = await projectContext(dir, { ...options, milestone: 'M0' });
  assert.equal(explicit.intake.assessment.milestones.items[0].id, 'M0');
});

test('context requirement works in plain, panel and JSON, and rejects invalid inputs', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  const args = ['context', '--dir', dir];
  const review = [...args, '--requirement', 'Bootstrap', '--milestone', 'M0', '--scope', 'src/new'];
  for (const flags of [[], ['--panel'], ['--json']]) {
    const result = await runCli([...review, ...flags]);
    assert.equal(result.code, 0, result.stdout);
    assert.match(result.stdout, /Bootstrap/);
    assert.match(result.stdout, /T-001/);
    assert.match(result.stdout, /ROADMAP#M0\/exit-1/);
  }
  for (const flags of [['--requirement', ' '], ['--scope', 'src'], ['--requirement', 'x', '--scope', '../oops'],
    ['--requirement', 'x', '--limit', '-1'], ['--requirement', 'x', '--limit', '2x']]) {
    const result = await runCli([...args, ...flags, '--json']);
    assert.equal(result.code, 2, result.stdout);
  }
});

test('proposal separates evidence for reuse from the requested scope and acceptance, even on a short page', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  await appendTask(dir, '| T-002 | M1 | 导出 | executor | reports | - | csv | true | done | high | - | - | ROADMAP#M1/exit-1 |');
  await appendTask(dir, '| T-003 | M1 | 批量导出历史报表 | executor | reports | T-002 | zip | npm test | todo | medium | - | - | ROADMAP#M1/exit-2 |');
  const options = { requirement: '导出', limit: 1, proposal: true };
  const { intake } = await projectContext(dir, options);
  assert.equal(intake.assessment.tasks.items[0].status, 'done');
  const draft = intake.proposal;
  assert.equal(draft.reuse.id, 'T-003');
  assert.equal(draft.reuse.effectiveSource, 'ROADMAP#M1/exit-2');
  assert.deepEqual(draft.reuse.dependsOn, ['T-002']);
  assert.equal(draft.milestone.id, 'M1');
  assert.deepEqual(draft.tasks[0].scope, []);
  assert.equal(draft.tasks[0].acceptance, null);
  assert.equal(draft.tasks[0].source, null);
  assert.deepEqual(draft.tasks[0].dependsOn, []);
  assert.match(draft.text, /T-003.*批量导出/);
  assert.match(draft.text, /T-002/);
  assert.match(draft.text, /acceptance/i);
  assert.match(draft.text, /verification/i);
  const wide = await projectContext(dir, { ...options, limit: 0 });
  assert.deepEqual(wide.intake.proposal, draft);
});

test('proposal previews only new unordered overlaps and counts each linked exit once across pages', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  await appendTask(dir, '| T-002 | M1 | Other | executor | src/api | - | csv | true | todo | high | - | - | ROADMAP#M1 |');
  await appendTask(dir, '| T-003 | M1 | Old | executor | src/api | - | zip | true | done | medium | - | - | - |');
  const options = {
    requirement: 'Bootstrap', scope: 'unused', milestone: 'M0', proposal: true, limit: 1,
    draftTasks: [
      { title: 'API', scope: 'src/api', exit: 1, dependsOn: ['T-001'] },
      { title: 'Client', scope: 'src/api/client,ui', exit: 2, dependsOn: ['P1', 'T-002'] },
      { title: 'Widget', scope: 'ui/form', exit: 2 }
    ]
  };
  const { intake } = await projectContext(dir, options);
  assert.ok(intake.assessment.tasks.truncated);
  const { diff, text } = intake.proposal;
  assert.deepEqual(diff.scope, ['src/api', 'src/api/client', 'ui', 'ui/form']);
  assert.deepEqual(diff.outsideReuse, ['ui', 'ui/form']);
  assert.deepEqual(diff.overlaps, { total: 2, items: [
    { tasks: ['T-002', 'P1'], domains: ['src/api', 'src/api'] },
    { tasks: ['P2', 'P3'], domains: ['ui', 'ui/form'] }
  ] });
  assert.deepEqual(diff.dependencies, [
    { task: 'P1', needs: 'T-001', status: 'todo' },
    { task: 'P2', needs: 'P1', status: 'draft' },
    { task: 'P2', needs: 'T-002', status: 'todo' }
  ]);
  assert.deepEqual(diff.coverage, { before: 1, after: 2, total: 3, exits: [
    { source: 'ROADMAP#M0/exit-1', checked: false, existing: ['T-001'], drafts: ['P1'] },
    { source: 'ROADMAP#M0/exit-2', checked: false, existing: [], drafts: ['P2', 'P3'] }
  ] });
  assert.match(text, /\+3 tasks/);
  assert.match(text, /T-002.*P1.*src\/api/);
  assert.match(text, /P1 needs T-001 \[todo\]/);
  assert.match(text, /1\/3 → 2\/3/);
  assert.doesNotMatch(text, /unused/);
  assert.deepEqual((await projectContext(dir, { ...options, limit: 0 })).intake.proposal, intake.proposal);
  const other = await projectContext(dir, { ...options, milestone: 'M1' });
  const { coverage } = other.intake.proposal.diff;
  assert.equal(coverage.before, 2);
  assert.equal(coverage.after, 2);
  assert.deepEqual(coverage.exits.map((exit) => exit.existing), [['T-002'], ['T-002']]);
});

test('checked exits and missing links add no projected coverage, and overlap examples stay bounded', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  await replace(dir, '.trellis/docs/ROADMAP.md', '[ ] A reviewer', '[x] A reviewer');
  const { intake } = await projectContext(dir, {
    requirement: 'Reports', proposal: true, milestone: 'M1', scope: 'ui',
    draftTasks: Array.from({ length: 6 }, (_, i) => ({ title: 'Draft ' + i, exit: i ? undefined : 2 }))
  });
  const { diff, text } = intake.proposal;
  assert.equal(diff.coverage.before, 0);
  assert.equal(diff.coverage.after, 0);
  assert.equal(diff.coverage.exits[0].checked, true);
  assert.match(text, /ROADMAP#M1\/exit-2.*checked.*P1/);
  assert.match(text, /10 of 15/);
  assert.equal(diff.overlaps.items.length, 10);
  assert.equal(diff.overlaps.total, 15);
});

test('scope overlap, missing milestones and closed exits do not silently select work', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  const options = { requirement: '新功能', scope: 'src/ui', proposal: true };
  const { intake } = await projectContext(dir, options);
  assert.equal(intake.proposal.reuse, null);
  assert.equal(intake.proposal.milestone, null);
  assert.equal(intake.proposal.diff.coverage, null);
  const missing = await projectContext(dir, { ...options, milestone: 'M8' });
  assert.equal(missing.intake.proposal.milestone.status, 'missing');
  assert.equal(missing.intake.proposal.tasks[0].milestone, null);
  await replace(dir, '.trellis/docs/ROADMAP.md', '**Status:** planned', '**Status:** done');
  const closed = await projectContext(dir, { ...options, milestone: 'M0' });
  assert.equal(closed.intake.proposal.milestone.status, 'done');
  assert.equal(closed.intake.proposal.tasks[0].milestone, null);
  assert.equal(closed.intake.proposal.diff.coverage, null);
  assert.match(closed.intake.proposal.text, /closed/);
});

test('long or multiline requirements stay intact while the draft asks for a short title', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  for (const requirement of ['导出\n历史记录', 'API | UI', 'x'.repeat(201)]) {
    const { intake } = await projectContext(dir, { requirement, proposal: true });
    assert.equal(intake.proposal.requirement, requirement);
    assert.equal(intake.proposal.tasks[0].title, null);
    assert.match(intake.proposal.text, /P1  TBD/);
    assert.match(intake.proposal.text, /use for title/);
  }
});

test('proposal follows the reuse source instead of an unrelated decision sharing a keyword', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  const options = { global: true, by: 'coordinator:kim' };
  await addRecord(dir, { ...options, kind: 'decision', text: '网络恢复' });
  const gap = await addRecord(dir, { ...options, kind: 'gap', text: '缺少设备' });
  await appendTask(dir, '| T-002 | M1 | DeviceLost 恢复 | executor | gpu | - | resume | true | todo | high | - | - | RECORD#R-002 |');
  await addRecord(dir, { fromTask: 'T-002', by: options.by, kind: 'gap', text: '恢复日志' });
  const args = ['context', '--dir', dir, '--requirement', 'DeviceLost 恢复', '--proposal', '--limit', '1',
    '--milestone', 'M1', '--exit', '2', '--scope', 'gpu,tools', '--acceptance', '可重试', '--verification', 'run test'];
  const result = await runCli([...args, '--json']);
  assert.equal(result.code, 0, result.stdout);
  const draft = JSON.parse(result.stdout).data.intake.proposal;
  assert.equal(draft.record.id, gap.id);
  assert.match(draft.text, /缺少设备/);
  assert.doesNotMatch(draft.text, /网络恢复/);
  assert.match(draft.text, /outside T-002: tools/);
  assert.equal(draft.tasks[0].source, 'ROADMAP#M1/exit-2');
  const exit = JSON.parse(result.stdout).data.intake.assessment.milestones.items[0].criteria[1];
  assert.equal(draft.tasks[0].exitText, exit.text);
  assert.ok(draft.text.includes('Exit: ' + exit.text));
  assert.equal(draft.tasks[0].acceptance, '可重试');
  assert.equal(draft.tasks[0].verification, 'run test');
  const byRecord = await projectContext(dir, { requirement: '缺少设备', proposal: true });
  assert.equal(byRecord.intake.proposal.reuse.id, 'T-002');
});

test('proposal text can be handed to a global decision with local draft dependencies and approval impact', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  await approvePlan(dir);
  await startTask(dir, 'T-001', { by: 'executor:alice' });
  const tasks = [
    { title: '导出数据', scope: 'src/export', acceptance: 'UTF-8', verification: 'node --test', exit: 1, dependsOn: ['T-001'] },
    { title: '导出界面', scope: 'ui', acceptance: '下载成功', verification: 'UI test', exit: 2, dependsOn: ['P1'] }
  ];
  const args = ['context', '--dir', dir, '--requirement', '批量导出', '--milestone', 'M1', '--proposal', '--draft-tasks', JSON.stringify(tasks)];
  const json = await runCli([...args, '--json']);
  assert.equal(json.code, 0, json.stdout);
  const draft = JSON.parse(json.stdout).data.intake.proposal;
  assert.equal(draft.phase, 'post-plan');
  assert.equal(draft.diff.dependencies[0].status, 'in_progress');
  assert.equal(draft.diff.overlaps.total, 0);
  assert.match(draft.text, /0\/2 → 2\/2/);
  assert.deepEqual(draft.tasks.map((item) => item.key), ['P1', 'P2']);
  assert.deepEqual(draft.tasks[1].dependsOn, ['P1']);
  assert.equal(draft.tasks[1].source, 'ROADMAP#M1/exit-2');
  assert.equal(draft.leaseConflicts[0].actor, 'executor:alice');
  assert.deepEqual(draft.gates.ifRoadmapStructureChanges, ['G3', 'G4']);
  const plain = await runCli(args);
  assert.equal(plain.stdout.trim(), draft.text);
  assert.ok(draft.text.includes('ROADMAP#M1/exit-2'));
  assert.match(draft.text, /Depends on: P1/);
  assert.match(draft.text, /G3, G4/);
  assert.match(draft.text, /executor:alice/);
  assert.match(draft.text, /human/i);
  const override = await projectContext(dir, {
    requirement: '批量导出', proposal: true, scope: 'src', draftTasks: [{ title: '下载', scope: 'ui' }]
  });
  assert.equal(override.intake.assessment.leaseConflicts.length, 1);
  assert.deepEqual(override.intake.proposal.leaseConflicts, []);
  assert.doesNotMatch(override.intake.proposal.text, /executor:alice/);
  const record = await addRecord(dir, { kind: 'decision', text: draft.text, global: true, by: 'coordinator:kim' });
  assert.equal(record.text, draft.text);
  assert.equal(record.status, 'open');
});

test('proposal rejects malformed drafts, forward dependencies, missing tasks and invalid exit links', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  const args = ['context', '--dir', dir, '--json', '--proposal'];
  assert.equal((await runCli(args)).code, 2);
  assert.equal((await runCli([...args, '--requirement', 'x', '--exit', '1'])).code, 2);
  args.push('--requirement', 'feature', '--milestone', 'M1');
  for (const flags of [['--exit', '0'], ['--exit', '1.2'], ['--acceptance', 'A1: one; A1: two'],
    ['--verification', 'test', '--draft-tasks', '[{"title":"x"}]']]) {
    assert.equal((await runCli([...args, ...flags])).code, 2);
  }
  for (const value of ['oops', '[]', '[null]', '[{"title":"x","scope":"../a"}]',
    '[{"title":"x","dependsOn":["P2"]},{"title":"y"}]', '[{"title":"x","dependsOn":["T-999"]}]',
    '[{"title":"x","exit":8}]', '[{"title":"x","depends_on":["T-001"]}]']) {
    const result = await runCli([...args, '--draft-tasks', value]);
    assert.equal(result.code, 2, value);
  }
});
