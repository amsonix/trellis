import test from 'node:test';
import assert from 'node:assert/strict';
import { makeProject, cleanup } from './helpers.mjs';
import { runCli } from './cli-inproc.mjs';

async function finishable(dir) {
  let result = await runCli(['task', 'claim', 'T-001', '--by', 'executor:w1', '--dir', dir]);
  assert.equal(result.code, 0, result.stderr);
  result = await runCli(['evidence', 'add', '--task', 'T-001', '--kind', 'test', '--uri', 'npm test',
    '--verdict', 'pass', '--by', 'executor:w1', '--dir', dir]);
  assert.equal(result.code, 0, result.stderr);
}

test('task report --state done carries a deprecation pointing at task finish', async () => {
  const dir = await makeProject('generic');
  try {
    const json = await runCli(['task', 'report', 'T-001', '--state', 'todo', '--by', 'executor:w1', '--dir', dir, '--json']);
    assert.equal(json.code, 0, json.stderr);
    assert.equal(JSON.parse(json.stdout).meta, undefined, 'non-done reports have no deprecation');
    await finishable(dir);

    const result = await runCli(['task', 'report', 'T-001', '--state', 'done', '--by', 'executor:w1', '--dir', dir, '--json']);
    assert.equal(result.code, 0, result.stderr);
    const payload = JSON.parse(result.stdout);
    assert.match(payload.meta.deprecated, /task finish/);
    assert.equal(payload.data.task.status, 'done');
  } finally {
    await cleanup(dir);
  }
});

test('task report --state done prints a warning in human mode', async () => {
  const dir = await makeProject('generic');
  try {
    await finishable(dir);
    const result = await runCli(['task', 'report', 'T-001', '--state', 'done', '--by', 'executor:w1', '--dir', dir]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stderr, /warning: .*task report --state done/);
  } finally {
    await cleanup(dir);
  }
});

test('task derive is gone; task add --parent/--follow-up-of is the only way', async () => {
  const dir = await makeProject('generic');
  try {
    const removed = await runCli(['task', 'derive', 'T-001', '--title', 'Boundary', '--scope', 'src/child',
      '--acceptance', 'boundary handled', '--verification', 'manual',
      '--by', 'architect:ann', '--dir', dir]);
    assert.equal(removed.code, 2);
    assert.match(removed.stderr, /unknown task subcommand 'derive'/);

    const added = await runCli(['task', 'add', '--parent', 'T-001', '--title', 'Boundary',
      '--scope', 'src/child', '--acceptance', 'boundary handled', '--verification', 'manual',
      '--by', 'architect:ann', '--dir', dir, '--json']);
    assert.equal(added.code, 0, added.stderr);
    assert.equal(JSON.parse(added.stdout).data.task.parent, 'T-001');
  } finally {
    await cleanup(dir);
  }
});

test('board strip is marked as an expert command in meta and human output', async () => {
  const dir = await makeProject('generic');
  try {
    const json = await runCli(['board', 'strip', '--column', 'Priority', '--dry-run', '--dir', dir, '--json']);
    assert.equal(json.code, 0, json.stderr);
    assert.match(JSON.parse(json.stdout).meta.expert, /compact --board-only/);
    const human = await runCli(['board', 'strip', '--column', 'Priority', '--dry-run', '--dir', dir]);
    assert.equal(human.code, 0, human.stderr);
    assert.match(human.stderr, /^note: .*board strip/m);
  } finally {
    await cleanup(dir);
  }
});
