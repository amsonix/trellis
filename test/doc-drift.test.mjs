import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, makeProject } from './helpers.mjs';

const execFileAsync = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const bin = path.join(root, 'bin/trellis.mjs');

async function run(dir, args) {
  try {
    const { stdout } = await execFileAsync(process.execPath, [bin, ...args], { cwd: dir });
    return { code: 0, stdout, stderr: '' };
  } catch (error) {
    return { code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
  }
}

// A command that was deleted must not survive in the documents an agent reads,
// or the agent is told to run something the binary does not have.
const REMOVED = ['task decide'];

test('no document advertises a command the CLI does not have', async () => {
  for (const file of ['SPEC.md', 'README.md', 'README.zh.md', 'skills/trellis/SKILL.md']) {
    const text = await readFile(path.join(root, file), 'utf8');
    for (const removed of REMOVED) {
      assert.ok(!text.includes(removed), `${file} still mentions '${removed}'`);
    }
  }
});

test('a subcommand that belongs to task is refused under evidence', async () => {
  const dir = await makeProject('generic');
  try {
    const before = await run(dir, ['task', 'list', '--json']);
    assert.equal(JSON.parse(before.stdout).data.tasks.length, 1);

    const show = await run(dir, ['evidence', 'show', 'T-001', '--dir', dir]);
    assert.equal(show.code, 2);
    assert.match(show.stderr, /unknown evidence subcommand 'show'/);

    const derive = await run(dir, [
      'evidence', 'derive', 'T-001', '--title', 'x', '--scope', 's',
      '--acceptance', 'a', '--verification', 'v', '--by', 'executor:a', '--dir', dir
    ]);
    assert.equal(derive.code, 2);
    assert.match(derive.stderr, /unknown evidence subcommand 'derive'/);

    // The false dispatch used to create a task as a side effect.
    const after = await run(dir, ['task', 'list', '--json']);
    assert.equal(JSON.parse(after.stdout).data.tasks.length, 1);
  } finally {
    await cleanup(dir);
  }
});

test('the unknown-subcommand message lists every real subcommand', async () => {
  const dir = await makeProject('generic');
  try {
    const result = await run(dir, ['task', 'nope', '--dir', dir]);
    assert.equal(result.code, 2);
    for (const sub of ['finish', 'report-save', 'reports', 'recover', 'derive', 'edit']) {
      assert.ok(result.stderr.includes(sub), `message omits '${sub}'`);
    }
  } finally {
    await cleanup(dir);
  }
});

test('task show prints its records, so the skill instruction is true', async () => {
  const dir = await makeProject('generic');
  try {
    await run(dir, ['record', 'add', '--kind', 'gap', '--text', 'error path uncovered', '--from', 'T-001', '--by', 'executor:a', '--dir', dir]);
    const shown = await run(dir, ['task', 'show', 'T-001', '--dir', dir]);
    assert.equal(shown.code, 0);
    assert.match(shown.stdout, /R-001/);
    assert.match(shown.stdout, /error path uncovered/);
  } finally {
    await cleanup(dir);
  }
});

test('doc show renders a document and doc derive is not a hidden write path', async () => {
  const dir = await makeProject('generic');
  try {
    const shown = await run(dir, ['doc', 'show', 'PROJECT', '--dir', dir]);
    assert.equal(shown.code, 0, shown.stderr);
    assert.match(shown.stdout, /id: PROJECT/);

    // The doc block carried stale copies of the task handlers: `doc derive`
    // appended a task row while its help listed only list|show|check|scaffold.
    const before = JSON.parse((await run(dir, ['task', 'list', '--json', '--dir', dir])).stdout).data.total;
    const derived = await run(dir, [
      'doc', 'derive', 'T-001', '--title', 'x', '--scope', 's',
      '--acceptance', 'a', '--verification', 'v', '--by', 'executor:a', '--dir', dir
    ]);
    assert.equal(derived.code, 2);
    assert.match(derived.stderr, /unknown doc subcommand 'derive'/);
    const after = JSON.parse((await run(dir, ['task', 'list', '--json', '--dir', dir])).stdout).data.total;
    assert.equal(after, before);
  } finally {
    await cleanup(dir);
  }
});

test('search resolves its root from --dir or cwd, never from the query', async () => {
  const dir = await makeProject('generic');
  try {
    await run(dir, ['record', 'add', '--kind', 'gap', '--text', 'tenant isolation', '--global', '--by', 'executor:a', '--dir', dir]);
    const fromCwd = await execFileAsync(process.execPath, [bin, 'search', 'tenant'], { cwd: dir });
    assert.match(fromCwd.stdout, /R-001/);
    const withDir = await run(dir, ['search', 'tenant', '--dir', dir]);
    assert.match(withDir.stdout, /R-001/);
  } finally {
    await cleanup(dir);
  }
});
