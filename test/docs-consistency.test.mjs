import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The assessment found the README advertising 23 of 40 MCP tools, HELP omitting
// the whole `record` family, and a duplicate HELP key printing "undefined".
// These are cheap invariants, so they get tests rather than another audit.
const execFileAsync = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const bin = path.join(root, 'bin/trellis.mjs');

process.env.TRELLIS_MCP_WRITE = '1';
const { readTools, writeTools } = await import('../src/mcp/server.mjs');

async function run(args) {
  const { stdout } = await execFileAsync(process.execPath, [bin, ...args], { cwd: root });
  return stdout;
}

test('README lists exactly the MCP tools the server exposes', async () => {
  const readme = await readFile(path.join(root, 'README.md'), 'utf8');
  const documented = new Set(readme.match(/trellis_[a-z0-9_]+/g) ?? []);
  const actual = new Set([...readTools, ...writeTools].map((tool) => tool.name));
  for (const name of actual) {
    assert.ok(documented.has(name), `README does not list ${name}`);
  }
  for (const name of documented) {
    assert.ok(actual.has(name), `README lists ${name}, which the server does not expose`);
  }
});

test('--help shows every command family', async () => {
  const help = await run(['--help']);
  for (const family of ['task', 'evidence', 'record', 'lease', 'gate', 'doc', 'adr', 'milestone', 'plan', 'profile', 'board', 'skill']) {
    assert.ok(new RegExp(`^\\s*trellis ${family}\\b`, 'm').test(help), `--help omits '${family}'`);
  }
});

test('every per-command help page renders without undefined', async () => {
  const help = await run(['--help']);
  const pairs = [...help.matchAll(/^\s*trellis ([a-z0-9]+)(?: <[^>]*>)?/gm)].map((match) => match[1]);
  // Placeholders such as `<G0..G7>` are not families.
  const families = [...new Set(pairs)].filter((name) => /^[a-z][a-z0-9]*$/.test(name));
  for (const family of families) {
    const page = await run(['help', family]);
    assert.ok(!page.includes('undefined'), `help ${family} printed undefined`);
  }
});

test('the HELP table has no duplicate keys', async () => {
  const source = await readFile(path.join(root, 'src/cli.mjs'), 'utf8');
  const start = source.indexOf('const HELP = {');
  const end = source.indexOf('\n};', start);
  const block = source.slice(start, end);
  const keys = [...block.matchAll(/^\s{2}'([^']+)':/gm)].map((match) => match[1]);
  const seen = new Set();
  const duplicates = keys.filter((key) => (seen.has(key) ? true : (seen.add(key), false)));
  assert.deepEqual(duplicates, [], `duplicate HELP keys: ${duplicates.join(', ')}`);
});

test('no usage string still teaches the retired Q-NNN form', async () => {
  const source = await readFile(path.join(root, 'src/cli.mjs'), 'utf8');
  assert.ok(!source.includes('<Q-NNN>'), 'usage still mentions <Q-NNN>');
});

test('the documents state the behaviours the code implements', async () => {
  const spec = await readFile(path.join(root, 'SPEC.md'), 'utf8');
  const readme = await readFile(path.join(root, 'README.md'), 'utf8');
  // next is bounded and says so.
  assert.match(spec, /tasksTotal/);
  assert.match(spec, /truncated/);
  // ask does not move the task.
  assert.match(spec, /leaves the task status unchanged/);
  // no document teaches the retired pending status as a live target.
  assert.ok(!readme.includes('move a decision request to `pending`'));
  assert.ok(!spec.includes('moves the task to `pending`'));
});

test('no document teaches that task ask blocks a task', async () => {
  for (const name of ['AGENTS.md', 'README.md', 'README.zh.md']) {
    const text = await readFile(path.join(root, name), 'utf8');
    assert.ok(!/task ask[^\n]*blocks the task/i.test(text), `${name} still says task ask blocks the task`);
    assert.ok(!text.includes('置为阻塞'), `${name} still says task ask blocks the task`);
    assert.ok(!text.includes('<Q-NNN>'), `${name} still teaches <Q-NNN>`);
  }
});
