import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { approveGate } from '../src/core/gates.mjs';
import { addTask, finishTask, startTask } from '../src/core/mutations.mjs';
import { agentBrief, nextAction, projectContext, projectStatus } from '../src/core/project.mjs';
import { addRecord, resolveRecord } from '../src/core/records.mjs';
import { addChange } from '../src/core/changes.mjs';
import { cleanup, makeProject } from './helpers.mjs';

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

test('G5 and stale gates also expose their approvers', async () => {
  const dir = await makeProject('generic');
  try {
    await approvePlan(dir);
    await startTask(dir, 'T-001', { by: 'executor:alice' });
    await finishTask(dir, 'T-001', { run: 'true', by: 'executor:alice', disposition: 'clear' });
    const review = await nextAction(dir, 'reviewer');
    assert.equal(review.kind, 'gate');
    assert.deepEqual(review.gate.approvers, ['reviewer']);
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
    assert.match(next.tasks[0].effectiveSource, /ROADMAP#M0\/exit-1/);

    await startTask(dir, 'T-001', { by: 'executor:alice' });
    const context = await projectContext(dir, { role: 'executor:alice' });
    assert.equal(context.tasks.active[0].milestone, 'M0');
    assert.match(context.tasks.active[0].effectiveSource, /ROADMAP#M0\/exit-1/);
    assert.ok(context.intake.guidance);

    const brief = await agentBrief(dir, { role: 'executor' });
    assert.equal(brief.task.milestone, 'M0');
    assert.match(brief.task.effectiveSource, /ROADMAP#M0\/exit-1/);

    // In-scope follow-up needs no new change or confirmation record.
    const followUp = await addTask(dir, {
      title: 'In-scope detail', scope: 'src/detail', acceptance: 'a', verification: 'true',
      followUpOf: 'T-001', by: 'executor:alice'
    });
    assert.equal(followUp.task.role, 'executor');

    // A global decision record can carry the agent's proposal for human
    // confirmation, and an out-of-plan change remains a separate path.
    const decision = await addRecord(dir, {
      kind: 'decision', text: 'Proposal for out-of-plan work', by: 'coordinator:kim', global: true
    });
    await resolveRecord(dir, decision.id, {
      resolution: 'accepted', by: 'human:alice', followUp: 'none'
    });
    const change = await addChange(dir, {
      title: 'Out-of-plan work', scope: 'src/new', acceptance: 'new behavior works',
      by: 'coordinator:kim'
    });
    const changed = await addTask(dir, {
      title: 'Out-of-plan task', scope: 'src/new', acceptance: 'a', verification: 'true',
      change: change.id, by: 'coordinator:kim'
    });
    assert.equal(changed.task.source, `CHANGE#${change.id}`);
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
