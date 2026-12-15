import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `task list` on a 1,424-task board produced 6.2 MB: every row carried its
// acceptance and verification prose. A list is for scanning; the prose is one
// `task show` away. The page must also say when it is a page.
const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

async function run(dir, args) {
  try {
    const { stdout } = await execFileAsync(process.execPath, [bin, ...args, '--dir', dir], {
      maxBuffer: 64 * 1024 * 1024
    });
    return { code: 0, stdout };
  } catch (error) {
    return { code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
  }
}

async function bigBoard(dir, count) {
  const file = path.join(dir, '.trellis/docs/TASKS.md');
  const text = await readFile(file, 'utf8');
  const rows = [];
  for (let i = 2; i <= count; i += 1) {
    rows.push(`| T-${String(i).padStart(3, '0')} | M0 | Task ${i} | executor | docs/t${i} | - | accept ${i} | verify ${i} | todo | medium | 2026-01-01 | - | ROADMAP#M0/exit-1 |`);
  }
  await writeFile(file, `${text}${rows.join('\n')}\n`);
}

test('task list returns cards and honours the page contract', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-list-shape-'));
  try {
    assert.equal((await run(dir, ['init', dir, '--name', 'shape'])).code, 0);
    await bigBoard(dir, 250);

    const page = JSON.parse((await run(dir, ['task', 'list', '--json'])).stdout).data;
    assert.equal(page.total, 250);
    assert.equal(page.tasks.length, 200);
    assert.equal(page.truncated, true);
    assert.equal(page.projected, true);
    assert.ok(!('acceptance' in page.tasks[0]), 'cards must not carry prose');

    const all = JSON.parse((await run(dir, ['task', 'list', '--limit', '0', '--json'])).stdout).data;
    assert.equal(all.tasks.length, 250);
    assert.equal(all.truncated, false);

    const full = JSON.parse((await run(dir, ['task', 'list', '--full', '--json'])).stdout).data;
    assert.ok('acceptance' in full.tasks[0]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('record list pages and summarises, and record show keeps the full text', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-record-shape-'));
  try {
    assert.equal((await run(dir, ['init', dir, '--name', 'records'])).code, 0);
    const long = 'x'.repeat(400);
    for (let i = 0; i < 210; i += 1) {
      const added = await run(dir, ['record', 'add', '--kind', 'gap', '--text', `${long} ${i}`, '--global', '--by', 'executor:a']);
      assert.equal(added.code, 0, added.stderr);
    }

    const page = JSON.parse((await run(dir, ['record', 'list', '--json'])).stdout);
    assert.equal(page.meta.total, 210);
    assert.equal(page.meta.truncated, true);
    assert.equal(page.data.length, 200);
    assert.equal(page.data[0].textTruncated, true);
    assert.ok(page.data[0].text.length <= 161);

    const all = JSON.parse((await run(dir, ['record', 'list', '--limit', '0', '--full', '--json'])).stdout);
    assert.equal(all.data.length, 210);
    assert.equal(all.meta.truncated, false);

    const shown = JSON.parse((await run(dir, ['record', 'show', 'R-001', '--json'])).stdout);
    assert.equal(shown.data.text.length, 402);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the human task list works on the default card payload', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-list-human-'));
  try {
    assert.equal((await run(dir, ['init', dir, '--name', 'human'])).code, 0);
    // The card projection dropped scope/acceptance, and the printer still
    // called .join on them: every human `task list` crashed after one line.
    const printed = await run(dir, ['task', 'list']);
    assert.equal(printed.code, 0, printed.stderr);
    assert.match(printed.stdout, /T-001/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('the human task list says when it is a page', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-list-page-'));
  try {
    assert.equal((await run(dir, ['init', dir, '--name', 'page'])).code, 0);
    await bigBoard(dir, 210);
    const printed = await run(dir, ['task', 'list']);
    assert.equal(printed.code, 0, printed.stderr);
    assert.match(printed.stdout, /\(200 of 210/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
