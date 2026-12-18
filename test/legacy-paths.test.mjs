import test from 'node:test';
import assert from 'node:assert/strict';
import { makeProject, cleanup } from './helpers.mjs';
import { runCli } from './cli-inproc.mjs';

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

test('task report cannot set done; task finish is the only completion path', async () => {
  const dir = await makeProject('generic');
  try {
    await runCli(['task', 'claim', 'T-001', '--by', 'executor:w1', '--dir', dir]);
    await runCli(['evidence', 'add', '--task', 'T-001', '--kind', 'test', '--uri', 'npm test',
      '--verdict', 'pass', '--by', 'executor:w1', '--dir', dir]);

    const removed = await runCli(['task', 'report', 'T-001', '--state', 'done', '--by', 'executor:w1', '--dir', dir]);
    assert.equal(removed.code, 2);
    assert.match(removed.stderr, /task finish/);

    const finished = await runCli(['task', 'finish', 'T-001', '--run', 'true', '--disposition', 'clear',
      '--by', 'executor:w1', '--dir', dir, '--json']);
    assert.equal(finished.code, 0, finished.stderr);
    assert.equal(JSON.parse(finished.stdout).data.task.status, 'done');
  } finally {
    await cleanup(dir);
  }
});

test('board strip stays an expert command with a dry-run and a note', async () => {
  const dir = await makeProject('generic');
  try {
    const json = await runCli(['board', 'strip', '--column', 'Priority', '--dry-run', '--dir', dir, '--json']);
    assert.equal(json.code, 0, json.stderr);
    assert.match(JSON.parse(json.stdout).meta.expert, /compact --board-only/);
    const human = await runCli(['board', 'strip', '--column', 'Priority', '--dry-run', '--dir', dir]);
    assert.equal(human.code, 0, human.stderr);
    assert.match(human.stderr, /^note: .*board strip/m);
    const stats = await runCli(['board', 'stats', '--dir', dir, '--json']);
    assert.equal(stats.code, 0, stats.stderr);
    assert.ok(JSON.parse(stats.stdout).data.bytes > 0);
  } finally {
    await cleanup(dir);
  }
});
