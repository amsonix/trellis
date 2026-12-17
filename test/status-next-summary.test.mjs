import test from 'node:test';
import assert from 'node:assert/strict';
import { renderStatusPanel } from '../src/core/text.mjs';
import { approveGate } from '../src/core/gates.mjs';
import { projectStatus, nextAction } from '../src/core/project.mjs';
import { runCli } from './cli-inproc.mjs';
import { makeProject, cleanup } from './helpers.mjs';

async function enterExecution(dir) {
  for (const [gate, by] of [
    ['G0', 'human:alice'], ['G1', 'architect:ann'], ['G2', 'architect:ann'],
    ['G3', 'human:alice'], ['G4', 'coordinator:kim']
  ]) await approveGate(dir, gate, { by });
}

test('status keeps a next summary while next remains the candidate-set API', async () => {
  const dir = await makeProject('generic');
  try {
    await enterExecution(dir);
    const status = await projectStatus(dir);
    assert.equal(status.next.kind, 'tasks');
    assert.equal(status.next.tasksTotal, 1);
    assert.equal(status.next.command, 'trellis next');
    assert.equal('tasks' in status.next, false);
    assert.equal('candidateCount' in status.next, false);

    const next = await nextAction(dir);
    assert.equal(next.kind, 'tasks');
    assert.equal(next.tasks.length, 1);
    assert.equal(next.tasks[0].id, 'T-001');

    const panel = renderStatusPanel(status);
    assert.match(panel, /run trellis next for candidates/);
    assert.doesNotMatch(panel, /T-001/);

    const cli = await runCli(['status', '--dir', dir]);
    assert.equal(cli.code, 0, cli.stderr);
    assert.match(cli.stdout, /run trellis next for the candidate set/);
    assert.doesNotMatch(cli.stdout, /T-001 Bootstrap the project/);
  } finally {
    await cleanup(dir);
  }
});
