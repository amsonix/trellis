import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  displayWidth,
  padDisplay,
  preferPanel,
  renderContextPanel,
  renderInbox,
  renderProposalStatus,
  renderStatusPanel,
  renderStoredProposal,
  stripMarkdown
} from '../src/core/text.mjs';
import { cleanup, makeProject } from './helpers.mjs';

const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

test('inbox identifies both holders of a conflicting scope, not a free task', () => {
  const empty = { total: 0, items: [] };
  const inbox = {
    decisions: empty, gaps: empty, checks: empty, followUps: empty,
    leaseConflicts: { total: 1, items: [{ id: 'T-003', heldBy: ['T-001', 'T-002'] }] }
  };
  const view = { project: { name: 'fixture' }, stage: 'executing', inbox };
  const text = renderInbox(view);
  assert.match(text, /T-003 held up by T-001, T-002/);
  assert.doesNotMatch(text, /No pending items/);
  assert.match(renderInbox({ ...view, inbox: { ...inbox, leaseConflicts: empty } }), /No pending items/);
});

test('proposal status separates missing work from failed verification and pending decisions', () => {
  const tasks = ['todo', 'done'].map((status, i) => ({
    id: 'T-00' + (i + 1), title: 'check', status, checks: [{ code: 'EVIDENCE_MISSING' }]
  }));
  const proposal = {
    requirement: 'Export', status: 'registered', milestones: ['M0'], tasks,
    history: [], changes: [], pendingReviews: [], next: { reason: 'review', command: 'trellis next' },
    progress: { done: 1, total: 2, verified: 0, canceled: 0 },
    issues: [{ record: 'R-001', code: 'DECISION_OPEN', severity: 'fail' }]
  };
  const text = renderProposalStatus({ proposals: [proposal], projectGates: [] });
  assert.doesNotMatch(text, /T-001.*EVIDENCE_MISSING/);
  assert.match(text, /T-002.*EVIDENCE_MISSING/);
  assert.ok(text.includes('Integration issues (1): R-001 DECISION_OPEN [fail]'));
});

test('stored proposal history marks a text-only decision separately from a saved draft', () => {
  const rendered = renderStoredProposal({
    decision: 'R-002', status: 'open', proposal: { text: 'Export plan' },
    history: [{ id: 'R-001', status: 'resolved', followUp: 'required', hasProposal: false },
      { id: 'R-002', status: 'open', hasProposal: true }]
  });
  assert.ok(rendered.includes('History: R-001 [required, text only], R-002 [open]'));
  assert.ok(rendered.endsWith('Export plan'));
});

test('display width counts CJK as two columns and ignores combining marks', () => {
  assert.equal(displayWidth('ab'), 2);
  assert.equal(displayWidth('中文'), 4);
  assert.equal(displayWidth('e\u0301'), 1);
  assert.equal(displayWidth('🙂'), 2);
  assert.equal(displayWidth(padDisplay('中', 4)), 4);
});

test('markdown decoration is stripped before rendering', () => {
  assert.equal(stripMarkdown('**Bold** and `code`'), 'Bold and code');
});

test('the panel keeps every line the same display width', () => {
  const data = {
    project: { name: '中文项目', profile: 'generic' },
    stage: 'executing',
    gates: { G0: { id: 'G0', title: 'Scope', status: 'passed' }, G1: { id: 'G1', title: 'Research', status: 'pending' } },
    tasks: { total: 2, done: 1, canceled: 0, in_progress: 1, todo: 0, ready: 0, blocked: 0, review: 0 },
    checks: { summary: { pass: 1, warn: 0, fail: 0, unavailable: 0 } },
    leases: [{ taskId: 'T-002', actor: 'executor:x', createdAt: new Date().toISOString() }],
    attention: [{ code: 'X', message: '**bold** `code` 中文' }],
    next: { kind: 'tasks', tasksTotal: 1, command: 'trellis next' }
  };
  const panel = renderStatusPanel(data);
  const lines = panel.split('\n');
  const widths = new Set(lines.map((line) => displayWidth(line)));
  assert.equal(widths.size, 1, `ragged panel: ${[...widths].join(',')}`);
  assert.ok(!panel.includes('**'));
  assert.ok(!panel.includes('`'));
});

test('status --panel renders and --json wins over it', async () => {
  const dir = await makeProject('generic');
  try {
    const panel = await execFileAsync(process.execPath, [bin, 'status', '--panel'], { cwd: dir });
    assert.match(panel.stdout, /┌/);
    assert.match(panel.stdout, /stage:/);

    const json = await execFileAsync(process.execPath, [bin, 'status', '--panel', '--json'], { cwd: dir });
    const data = JSON.parse(json.stdout);
    assert.equal(data.ok, true);
    assert.ok(!json.stdout.includes('┌'));

    const help = await execFileAsync(process.execPath, [bin, 'help', 'status'], { cwd: dir });
    assert.match(help.stdout, /--panel/);
    assert.match(help.stdout, /Options:/);
  } finally {
    await cleanup(dir);
  }
});

test('preferPanel: --json always wins, --panel and a TTY opt in', () => {
  assert.equal(preferPanel(), false);
  assert.equal(preferPanel({ isTTY: true }), true);
  assert.equal(preferPanel({ panel: true }), true);
  assert.equal(preferPanel({ panel: true, json: true }), false);
  assert.equal(preferPanel({ isTTY: true, json: true }), false);
});

test('the context panel keeps every line the same display width', () => {
  const data = {
    project: { name: '中文项目', profile: 'generic' },
    stage: 'executing',
    role: 'executor:alice',
    gate: { id: 'G4', title: 'Ready', status: 'passed', needsUser: true },
    tasks: {
      candidates: [{ id: 'T-001', title: '**Bold** task', role: 'executor' }],
      excluded: [{ id: 'T-002', code: 'LEASE_CONFLICT', heldBy: ['T-001'] }],
      active: [{ id: 'T-001', title: 'Active', lease: { actor: 'executor:alice' }, records: [] }],
      totalReady: 1
    },
    records: { openTotal: 1, decisionsNeedingHuman: [{ id: 'R-001', text: '`which way?`' }] },
    leases: { mine: [{ taskId: 'T-001' }], heldTotal: 1 },
    checks: {
      summary: { pass: 1, warn: 0, fail: 0, unavailable: 0 },
      blocking: [{ code: 'X_CODE', severity: 'fail', message: '**bad** `check`' }]
    },
    next: { command: 'trellis task show T-001 --context', reason: 'open decision' }
  };
  const panel = renderContextPanel(data);
  const widths = new Set(panel.split('\n').map((line) => displayWidth(line)));
  assert.equal(widths.size, 1, `ragged panel: ${[...widths].join(',')}`);
  assert.ok(!panel.includes('**'));
  assert.ok(!panel.includes('`'));
  assert.match(panel, /NEEDS USER/);
  assert.match(panel, /trellis task show T-001 --context/);
});

test('context --panel renders and --json wins over it', async () => {
  const dir = await makeProject('generic');
  try {
    const panel = await execFileAsync(process.execPath, [bin, 'context', '--panel'], { cwd: dir });
    assert.match(panel.stdout, /┌/);
    assert.match(panel.stdout, /next:/);

    const json = await execFileAsync(process.execPath, [bin, 'context', '--panel', '--json'], { cwd: dir });
    assert.equal(JSON.parse(json.stdout).ok, true);
    assert.ok(!json.stdout.includes('┌'));

    const help = await execFileAsync(process.execPath, [bin, 'help', 'context'], { cwd: dir });
    assert.match(help.stdout, /--panel/);
  } finally {
    await cleanup(dir);
  }
});
