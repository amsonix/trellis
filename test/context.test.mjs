import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { approveGate } from '../src/core/gates.mjs';
import { addRecord, addTask, askTask, claimTask, registerProposal, resolveRecord } from '../src/core/mutations.mjs';
import { projectContext, proposalImpact, proposalStatus } from '../src/core/project.mjs';
import { updateTaskStatus } from '../src/core/tasks.mjs';
import { cleanup, completeTask, makeProject, replace, write } from './helpers.mjs';
import { runCli } from './cli-inproc.mjs';

const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

async function run(dir, args) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [bin, ...args], { cwd: dir });
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
  }
}

async function approvePlan(dir) {
  for (const [gate, by] of [
    ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
    ['G3', 'human:alice'], ['G4', 'coordinator:kim']
  ]) await approveGate(dir, gate, { by });
}

// A read command must leave the ledger byte-identical. Comparing every file
// catches an accidental lock, audit entry, lease refresh or state rewrite that
// a status-only assertion would miss.
async function snapshot(dir) {
  const entries = (await readdir(dir, { recursive: true })).sort();
  const out = {};
  for (const entry of entries) {
    const full = path.join(dir, entry);
    if (!(await stat(full)).isFile()) continue;
    out[entry] = createHash('sha256').update(await readFile(full)).digest('hex');
  }
  return out;
}

test('context aggregates the project without writing the ledger', async () => {
  const dir = await makeProject('generic');
  try {
    const before = await snapshot(path.join(dir, '.trellis'));
    const data = await projectContext(dir, { role: 'executor' });
    assert.equal(data.stage, 'intake');
    assert.equal(data.gate.id, 'G0');
    assert.equal(data.gate.needsUser, true);
    assert.equal(data.next.kind, 'gate');
    assert.equal(data.next.needsUser, true);
    assert.deepEqual(data.tasks.candidates, []);
    assert.ok(data.read.some((item) => item.endsWith('PROJECT.md')));
    assert.ok(data.guide);
    assert.equal(data.intake.assessment, undefined);
    const review = await projectContext(dir, { requirement: 'Bootstrap', scope: 'src/ui', milestone: 'M1' });
    assert.equal(review.intake.assessment.tasks.items[0].id, 'T-001');
    assert.deepEqual(review.next, data.next);
    assert.deepEqual(review.tasks.candidates, []);
    assert.deepEqual(review.intake.assessment.gates.ifRoadmapStructureChanges, []);
    assert.equal(review.intake.proposal, undefined);
    const draft = await projectContext(dir, { requirement: 'Bootstrap', proposal: true });
    assert.equal(draft.intake.proposal.phase, 'planning');
    assert.deepEqual(draft.next, data.next);
    assert.deepEqual(draft.tasks.candidates, []);
    const after = await snapshot(path.join(dir, '.trellis'));
    assert.deepEqual(after, before);
  } finally {
    await cleanup(dir);
  }
});

test('inbox pages full record groups independently and leaves the project byte-identical', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  const common = { by: 'coordinator:kim', global: true };
  for (let n = 1; n <= 21; n++) {
    await addRecord(dir, { ...common, kind: 'decision', text: `Request ${n}\n${'Details '.repeat(50)}` });
  }
  await addRecord(dir, { ...common, kind: 'gap', text: 'Later', severity: 'low' });
  await addRecord(dir, { ...common, kind: 'gap', text: 'Urgent', severity: 'high' });
  const before = await snapshot(dir);
  const args = ['context', '--dir', dir, '--inbox', '--limit', '1'];
  const result = await runCli([...args, '--json']);
  assert.equal(result.code, 0, result.stderr);
  const { inbox } = JSON.parse(result.stdout).data;
  assert.equal(inbox.decisions.total, 21);
  assert.equal(inbox.decisions.items.length, 1);
  assert.equal(inbox.decisions.truncated, true);
  const first = inbox.decisions.items[0];
  assert.equal(first.textTruncated, true);
  assert.equal(first.commands.show, 'trellis record show R-001');
  assert.match(first.commands.required, /resolve R-001 .*--follow-up required --by human:/);
  assert.match(first.commands.none, /--follow-up none --by human:/);
  assert.equal(inbox.gaps.total, 2);
  assert.equal(inbox.gaps.items[0].text, 'Urgent');
  assert.equal(inbox.gaps.items[0].blocksG6, true);
  assert.equal(inbox.gate.command, 'trellis gate G0 --approve --by human:<name>');
  const { stdout } = await runCli(args);
  assert.match(stdout, /1\/21/);
  assert.match(stdout, /trellis record show R-001/);
  assert.match(stdout, /--limit 0/);
  assert.doesNotMatch(stdout, /\nDetails|R-002/);
  const normal = await runCli(['context', '--dir', dir]);
  assert.match(normal.stdout, /21 decision\(s\) need a human.*--inbox/);
  const shown = await runCli(['record', 'show', 'R-001', '--dir', dir]);
  assert.ok(shown.stdout.includes(first.commands.required));
  assert.ok(shown.stdout.includes(first.commands.none));
  const all = await projectContext(dir, { inbox: true, limit: 0 });
  assert.equal(all.inbox.decisions.items.length, 21);
  assert.equal(all.inbox.gaps.items[1].blocksG6, false);
  assert.deepEqual(await snapshot(dir), before);
});

test('approval shows the routed gate, changes and only eligible independent role templates', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  const read = async () => (await projectContext(dir, { role: 'executor', approval: true })).approval;
  const initial = await read();
  assert.equal(initial.id, 'G0');
  assert.equal(initial.previous, null);
  assert.deepEqual(initial.changed, []);
  assert.deepEqual(initial.artifacts, ['PROJECT']);
  assert.ok(initial.read.includes('.trellis/PROJECT.md'));
  assert.equal(initial.guide, 'trellis guide G0');
  assert.equal(initial.evidence, null);
  assert.deepEqual(initial.actions, [{ role: 'human', command: 'trellis gate G0 --approve --by human:<name>' }]);
  await approveGate(dir, 'G0', { by: 'human:alice' });
  assert.deepEqual((await read()).actions.map((item) => item.role), ['architect', 'human']);
  await replace(dir, '.trellis/PROJECT.md', 'test-project', 'another-project');
  const before = await snapshot(dir);
  const stale = await read();
  assert.equal(stale.stale, true);
  assert.equal(stale.blocked, false);
  assert.equal(stale.previous.approvedBy, 'human:alice');
  assert.deepEqual(stale.changed, ['PROJECT']);
  const cli = await runCli(['context', '--approval', '--role', 'executor', '--dir', dir, '--json']);
  assert.deepEqual(JSON.parse(cli.stdout).data.approval, stale);
  assert.deepEqual(await snapshot(dir), before);
});

test('planning approval includes the files to inspect and suppresses waiver hints on blocked gates', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  const read = async () => (await projectContext(dir, { approval: true })).approval;
  await approveGate(dir, 'G0', { by: 'human:alice' });
  await approveGate(dir, 'G1', { by: 'architect:ann' });
  assert.ok((await read()).read.includes('.trellis/docs/adr/*.md'));
  await approveGate(dir, 'G2', { by: 'architect:ann' });
  assert.equal((await read()).tasks.total, 1);
  await approveGate(dir, 'G3', { by: 'human:alice' });
  assert.ok((await read()).read.includes('.trellis/docs/ROADMAP.md'));
  await rm(path.join(dir, '.trellis/docs/RESEARCH.md'));
  const blocked = await read();
  assert.equal(blocked.id, 'G1');
  assert.deepEqual(blocked.actions, []);
  assert.doesNotMatch(JSON.stringify(blocked), /--approve|--waive/);
  const panel = await runCli(['context', '--approval', '--dir', dir, '--panel', '--limit', '1']);
  assert.match(panel.stdout, /trellis doc check RESEARCH/);
  assert.doesNotMatch(panel.stdout, /--approve|--waive|re-approve/);
});

test('proposal progress reads legacy evidence without migration and excludes stale passes on solo boards', async (t) => {
  const dir = await makeProject('solo');
  t.after(() => cleanup(dir));
  for (const gate of ['G0', 'G3']) await approveGate(dir, gate, { by: 'human:a' });
  const { intake } = await projectContext(dir, {
    requirement: 'Export', proposal: true, milestone: 'M1', exit: 1, scope: 'reports', acceptance: 'A1: CSV; A2: BOM', verification: 'test'
  });
  const by = 'coordinator:kim';
  const record = await addRecord(dir, { by, proposal: intake.proposal });
  await resolveRecord(dir, record.id, { by: 'human:a', resolution: 'Accepted', followUp: 'required' });
  const { ids } = await registerProposal(dir, intake.proposal, { decision: record.id, by, change: 'new' });
  await updateTaskStatus(dir, ids.P1, 'done');
  const item = { taskId: ids.P1, kind: 'test', uri: 'test', verdict: 'pass', producedBy: 'executor:a' };
  await write(dir, '.trellis/evidence.json', JSON.stringify({ items: [
    { ...item, id: 'EV-old', commit: 'other', proves: 'A1' }, { ...item, id: 'EV-live', proves: 'A2' }
  ] }));
  await execFileAsync('git', ['init', '--quiet'], { cwd: dir });
  await execFileAsync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.com',
    'commit', '--allow-empty', '--no-gpg-sign', '-m', 'fixture'], { cwd: dir });
  const before = await snapshot(path.join(dir, '.trellis'));
  const { proposals: [status] } = await proposalStatus(dir, ids.P1);
  assert.equal(status.tasks[0].g5, 'skipped');
  assert.deepEqual(status.tasks[0].stale, ['EV-old']);
  assert.equal(status.progress.covered, 1);
  assert.equal(status.progress.verified, 0);
  assert.equal(status.status, 'needs_verification');
  const { proposals: [impact] } = await proposalImpact(dir, record.id, { requirement: 'Keep CSV and add Excel' });
  assert.deepEqual(impact.ifReopenedClearsG5, []);
  assert.deepEqual(impact.tasks[0].stale, ['EV-old']);
  assert.equal(impact.passesToReview, 1);
  assert.deepEqual(impact.tasks[0].coverage.items.map((item) => item.evidence), [[], ['EV-live']]);
  assert.deepEqual(await snapshot(path.join(dir, '.trellis')), before);
});

test('revision refreshes an unrecorded draft against live exits without migrating legacy files', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  await approvePlan(dir);
  await claimTask(dir, 'T-001', { by: 'executor:alice' });
  const { intake } = await projectContext(dir, {
    requirement: 'Export', proposal: true, milestone: 'M1', exit: 1, scope: 'reports', acceptance: 'CSV', verification: 'test'
  });
  const draft = intake.proposal;
  await replace(dir, '.trellis/docs/ROADMAP.md', draft.tasks[0].exitText, 'Updated target');
  await write(dir, '.trellis/leases.json', JSON.stringify({ items: [{ id: 'L-old', state: 'released' }] }));
  await write(dir, '.trellis/evidence.json', JSON.stringify({ items: [{ id: 'EV-old', taskId: 'T-001', verdict: 'pass' }] }));
  const before = await snapshot(dir);
  const revised = await projectContext(dir, { fromProposal: intake.proposal, edits: {} });
  assert.equal(revised.intake.proposal.revision.bases[0].decision, null);
  assert.deepEqual(revised.intake.proposal.revision.changes[0].fields.exitText, {
    before: draft.tasks[0].exitText, after: 'Updated target'
  });
  assert.deepEqual(await snapshot(dir), before);
});

test('approval reads legacy evidence and leases in memory and distinguishes stale and retracted evidence', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  await approvePlan(dir);
  await completeTask(dir, 'T-001');
  await write(dir, '.trellis/leases.json', JSON.stringify({ items: [{ id: 'L-old', state: 'released' }] }));
  const item = { taskId: 'T-001', kind: 'test', uri: 'test', verdict: 'fail', producedBy: 'executor:old' };
  await write(dir, '.trellis/evidence.json', JSON.stringify({ items: [
    { ...item, id: 'EV-old', commit: 'other' }, { ...item, id: 'EV-gone', retracted: { reason: 'mistake' } },
    { ...item, id: 'EV-other', taskId: 'T-002' }
  ] }));
  await execFileAsync('git', ['init', '--quiet'], { cwd: dir });
  await execFileAsync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.com',
    'commit', '--allow-empty', '--no-gpg-sign', '-m', 'fixture'], { cwd: dir });
  const before = await snapshot(dir);
  const { approval } = await projectContext(dir, { approval: true, limit: 1 });
  assert.equal(approval.id, 'G5');
  assert.equal(approval.taskDetail.id, 'T-001');
  assert.equal(approval.actions[0].command, 'trellis gate G5 --task T-001 --approve --by reviewer:<name>');
  assert.equal(approval.evidence.total, 2);
  assert.equal(approval.evidence.passing, 1);
  assert.equal(approval.evidence.failing, 0);
  assert.equal(approval.evidence.stale, 1);
  assert.equal(approval.evidence.truncated, true);
  assert.ok(approval.warnings.total > 0);
  const panel = await runCli(['context', '--approval', '--dir', dir, '--limit', '1']);
  assert.match(panel.stdout, /Acceptance: .+/);
  assert.match(panel.stdout, /1 passing .* 0 failing .* 1 stale/);
  assert.match(panel.stdout, /--limit 0/);
  assert.ok(panel.stdout.includes(approval.command));
  const full = (await projectContext(dir, { approval: true, limit: 0 })).approval;
  assert.equal(full.evidence.items[1].id, 'EV-old');
  assert.equal(full.evidence.items[1].stale, true);
  assert.deepEqual(await snapshot(dir), before);
});

test('inbox checks the selected project gate and does not suggest a blocked approval', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  await approveGate(dir, 'G0', { by: 'human:alice' });
  await replace(dir, '.trellis/PROJECT.md', '## Problem', '## Missing');
  const { inbox } = await projectContext(dir, { inbox: true });
  assert.equal(inbox.gate.id, 'G0');
  assert.equal(inbox.gate.stale, true);
  assert.equal(inbox.gate.blocked, true);
  assert.equal(inbox.gate.blockers.items[0].artifact, 'PROJECT');
  assert.equal(inbox.gate.command, 'trellis doc check PROJECT');
  const { approval } = await projectContext(dir, { approval: true });
  assert.deepEqual(approval.actions, []);
  assert.equal(approval.blockers.items[0].command, inbox.gate.command);
  const card = await runCli(['context', '--dir', dir, '--approval']);
  assert.match(card.stdout, /trellis doc check PROJECT/);
  assert.doesNotMatch(card.stdout, /--approve|--waive|re-approve/);
  const { stdout } = await runCli(['context', '--dir', dir, '--inbox', '--panel']);
  assert.match(stdout, /blocked/);
  assert.doesNotMatch(stdout, /--approve|re-approve/);
});

test('inbox distinguishes task questions, outstanding follow-ups and a future gate', async (t) => {
  const dir = await makeProject('generic');
  t.after(() => cleanup(dir));
  await approvePlan(dir);
  const by = 'executor:alice';
  await claimTask(dir, 'T-001', { by });
  await askTask(dir, 'T-001', { by, question: 'CSV?' });
  const read = async () => (await projectContext(dir, { inbox: true, role: by })).inbox;
  const open = await read();
  assert.equal(open.gate, null);
  assert.equal((await projectContext(dir, { approval: true, role: by })).approval, null);
  assert.match((await runCli(['context', '--approval', '--dir', dir])).stdout, /No gate/);
  assert.equal(open.decisions.items[0].fromTask, 'T-001');
  await resolveRecord(dir, 'R-001', { by: 'human:alice', resolution: 'Rework T-001', followUp: 'required' });
  const after = await read();
  assert.equal(after.decisions.total, 0);
  assert.equal(after.followUps.items[0].source, 'RECORD#R-001');
  assert.equal(after.followUps.items[0].code, 'DECISION_UNFULFILLED');
  assert.equal(after.followUps.items[0].blocksG6, true);
  const shown = await runCli(['record', 'show', 'R-001', '--dir', dir]);
  assert.doesNotMatch(shown.stdout, /record resolve/);
});

test('inbox refuses ambiguous modes and invalid options', async () => {
  for (const extra of [['--inbox'], ['--requirement', 'x'], ['--proposal'], ['--limit', '-1']]) {
    assert.equal((await runCli(['context', '--approval', ...extra])).code, 2);
  }
  await assert.rejects(projectContext('.', { approval: 'true' }), { code: 'USAGE' });
  for (const args of [['context', '--requirement', 'x'], ['context', '--proposal'], ['context', '--scope', 'src'],
    ['context', '--limit', '2x'], ['next']]) {
    assert.equal((await runCli([...args, '--inbox'])).code, 2);
  }
  await assert.rejects(projectContext('.', { inbox: 'true' }), { code: 'USAGE' });
  await assert.rejects(projectContext('.', { inbox: true, limit: -1 }), { code: 'USAGE' });
});

test('context returns the candidate set and a concrete next command', async () => {
  const dir = await makeProject('generic');
  try {
    await approvePlan(dir);
    const data = await projectContext(dir, { role: 'executor:alice' });
    assert.equal(data.stage, 'executing');
    assert.equal(data.role, 'executor:alice');
    assert.equal(data.tasks.candidates[0].id, 'T-001');
    assert.ok(data.tasks.candidates[0].read.includes('.trellis/docs/TASKS.md'));
    assert.equal(data.next.needsUser, false);
    assert.match(data.next.command, /^trellis task claim T-001 --by executor:<name>$/);

    // The role filter is the same one `next --role` applies: a reviewer has no
    // executor-ready task, so the context reports none instead of guessing.
    const reviewer = await projectContext(dir, { role: 'reviewer' });
    assert.equal(reviewer.tasks.totalReady, 0);
  } finally {
    await cleanup(dir);
  }
});

test('context shows an active task, its lease and an open decision', async () => {
  const dir = await makeProject('generic');
  try {
    await approvePlan(dir);
    await claimTask(dir, 'T-001', { by: 'executor:alice' });
    await askTask(dir, 'T-001', { question: 'which way?', by: 'executor:alice' });
    const data = await projectContext(dir, { role: 'executor:alice' });
    assert.equal(data.tasks.active.length, 1);
    assert.equal(data.tasks.active[0].id, 'T-001');
    assert.equal(data.tasks.active[0].lease.actor, 'executor:alice');
    assert.equal(data.leases.mine[0].taskId, 'T-001');
    assert.ok(data.records.open.some((record) => record.kind === 'decision' && record.id === 'R-001'));
    assert.ok(data.records.decisionsNeedingHuman.some((record) => record.id === 'R-001'));
    assert.match(data.tasks.active[0].finishCommand, /--clear/);
  } finally {
    await cleanup(dir);
  }
});

test('context names a lease conflict on a ready task', async () => {
  const dir = await makeProject('generic');
  try {
    await approvePlan(dir);
    await addTask(dir, {
      title: 'Overlapping work', scope: 'src/other', acceptance: 'a', verification: 'manual',
      by: 'coordinator:kim'
    });
    await claimTask(dir, 'T-001', { by: 'executor:alice' });
    const data = await projectContext(dir, { role: 'executor:bob' });
    const conflict = data.tasks.excluded.find((item) => item.id === 'T-002');
    assert.ok(conflict, 'the lease-blocked task must be named');
    assert.equal(conflict.code, 'LEASE_CONFLICT');
    assert.deepEqual(conflict.heldBy, ['T-001']);
    const { inbox } = await projectContext(dir, { inbox: true, role: 'executor:bob' });
    assert.deepEqual(inbox.leaseConflicts.items, [conflict]);
  } finally {
    await cleanup(dir);
  }
});

test('context refuses a directory that is not a Trellis project', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-context-'));
  try {
    await assert.rejects(() => projectContext(dir), (error) => error.code === 'UNAVAILABLE');
  } finally {
    await cleanup(dir);
  }
});

test('the CLI exposes context as text and JSON', async () => {
  const dir = await makeProject('generic');
  try {
    const json = await run(dir, ['context', '--role', 'executor', '--json']);
    assert.equal(json.code, 0, json.stderr);
    const envelope = JSON.parse(json.stdout);
    assert.equal(envelope.ok, true);
    assert.equal(envelope.command, 'context');
    assert.equal(envelope.data.stage, 'intake');
    assert.equal(envelope.data.project.profile, 'generic');

    const text = await run(dir, ['context', '--role', 'executor']);
    assert.equal(text.code, 0, text.stderr);
    assert.match(text.stdout, /Stage:/);
    assert.match(text.stdout, /Gate:/);
    assert.match(text.stdout, /Next:/);

    const help = await run(dir, ['help', 'context']);
    assert.match(help.stdout, /trellis context/);
  } finally {
    await cleanup(dir);
  }
});
