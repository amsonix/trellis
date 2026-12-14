import test from 'node:test';
import assert from 'node:assert/strict';
import { HINTS, withHint } from '../src/core/hints.mjs';
import { ProtocolError, RefusedError } from '../src/core/errors.mjs';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The assessment found 64 of 86 error codes never said what to do next. A hint
// that does not name an action is decoration, so this suite requires one.
const ACTION = /`[^`]+`/;

test('every hint names an executable step', () => {
  for (const [code, hint] of Object.entries(HINTS)) {
    const text = typeof hint === 'function' ? hint({ gate: 'G2' }) : hint;
    assert.match(text, ACTION, `${code} hint has no command: ${text}`);
  }
});

test('a hint can read its refusal details', () => {
  const error = new RefusedError('TASK_BEFORE_PLAN', 'once G2 is approved', { gate: 'G3' });
  assert.match(error.message, /trellis gate G3 --approve/);
});

test('parseLimit rejects a non-number as usage, not internal', async () => {
  const { parseLimit } = await import('../src/core/page.mjs');
  assert.throws(() => parseLimit('nope'), (error) => error.code === 'USAGE');
});

test('an error without guidance gains its hint exactly once', () => {
  const error = new RefusedError('TASK_UNKNOWN', 'task T-999 is not on the task board');
  assert.match(error.message, /not on the task board — run `trellis task list`/);
  assert.equal(error.message.split('—').length, 2, error.message);

  const twice = new RefusedError('TASK_UNKNOWN', 'task T-999 is not on the task board — run `trellis task list`');
  assert.equal(twice.message.match(/`trellis task list`/g).length, 1, twice.message);
});

test('a message that already names a step is left alone', () => {
  const message = 'no record R-9; pass --dir <project> if this is an id';
  assert.equal(withHint('RECORD_UNKNOWN', message), message);
});

test('a code with no hint keeps its message unchanged', () => {
  const error = new ProtocolError('SOMETHING_ELSE', 'plain message');
  assert.equal(error.message, 'plain message');
});

test('every refusal code in src has a hint', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const files = [];
  const walk = async (dir) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.endsWith('.mjs')) files.push(full);
    }
  };
  await walk(path.join(root, 'src'));
  const codes = new Set();
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    for (const match of text.matchAll(/(?:RefusedError|UnavailableError|ProtocolError)\(\s*'([A-Z_]+)'/g)) {
      codes.add(match[1]);
    }
  }
  const missing = [...codes].filter((code) => !HINTS[code]);
  assert.deepEqual(missing, [], `refusal codes without a hint: ${missing.join(', ')}`);
});

test('every hint names a trellis command and a known family', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const source = await readFile(path.join(root, 'src/cli.mjs'), 'utf8');
  const families = new Set([...source.matchAll(/^\s{2}'?([a-z]+)(?::[a-z-]+)?'?:\s*\[/gm)].map((m) => m[1]));
  for (const [code, hint] of Object.entries(HINTS)) {
    const text = typeof hint === 'function' ? hint({ gate: 'G2' }) : hint;
    const command = [...text.matchAll(/`(trellis ([a-z]+)[^`]*)`/g)][0];
    assert.ok(command, `${code} hint names no trellis command: ${text}`);
    assert.ok(families.has(command[2]), `${code} hint names unknown family '${command[2]}': ${text}`);
  }
});
