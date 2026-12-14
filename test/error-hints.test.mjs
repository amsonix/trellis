import test from 'node:test';
import assert from 'node:assert/strict';
import { HINTS, withHint } from '../src/core/hints.mjs';
import { ProtocolError, RefusedError } from '../src/core/errors.mjs';

// The assessment found 64 of 86 error codes never said what to do next. A hint
// that does not name an action is decoration, so this suite requires one.
const ACTION = /`[^`]+`/;

test('every hint names an executable step', () => {
  for (const [code, hint] of Object.entries(HINTS)) {
    assert.match(hint, ACTION, `${code} hint has no command: ${hint}`);
  }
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
