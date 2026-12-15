import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COVERAGE_EXEMPT,
  FILE_FLOORS,
  MODULE_FLOORS,
  evaluateFileFloors,
  mergeCoverage,
  mergeRows,
  parseFileRows
} from '../scripts/coverage-gate.mjs';

const sample = [
  'ℹ src               |        |          |         | ',
  'ℹ  cli.mjs          |  91.43 |    46.84 |   84.62 | 1-2',
  'ℹ  core             |        |          |         | ',
  'ℹ   project.mjs     |  94.24 |    78.76 |   86.93 | ',
  'ℹ   server.mjs      |  72.90 |    77.78 |    7.84 | ',
  'ℹ  mcp              |        |          |         | ',
  'ℹ   server.mjs      |  93.39 |    66.67 |  100.00 | ',
  'ℹ all files         |  92.71 |    77.40 |   87.03 | '
].join('\n');

test('parseFileRows keys modules by path, keeping same-named servers apart', () => {
  const rows = parseFileRows(sample);
  assert.equal(rows.get('src/cli.mjs').branches, 46.84);
  assert.equal(rows.get('src/core/project.mjs').lines, 94.24);
  assert.equal(rows.get('src/core/server.mjs').functions, 7.84);
  assert.equal(rows.get('src/mcp/server.mjs').branches, 66.67);
  assert.equal(rows.size, 4, 'both server.mjs rows survive');
});

test('a named module below its floor fails the gate', () => {
  const rows = new Map([['cli.mjs', { lines: 90, branches: 20, functions: 90 }]]);
  const failures = evaluateFileFloors(rows);
  assert.ok(failures.some((failure) => failure.includes('cli.mjs branches')), failures.join('; '));
});

test('an unnamed module below the default floor fails the gate', () => {
  const rows = new Map([['newmod.mjs', { lines: 59, branches: 40, functions: 80 }]]);
  const failures = evaluateFileFloors(rows);
  assert.ok(failures.some((failure) => failure.includes('default floor')), failures.join('; '));
});

test('a module above every floor passes, and the exempt server is ignored', () => {
  assert.deepEqual(evaluateFileFloors(new Map([['cli.mjs', FILE_FLOORS['cli.mjs']]])), []);
  assert.ok(COVERAGE_EXEMPT.has('server.mjs'));
  assert.deepEqual(
    evaluateFileFloors(new Map([['server.mjs', { lines: 1, branches: 1, functions: 1 }]])),
    []
  );
  const strict = new Map([['x.mjs', MODULE_FLOORS]]);
  assert.deepEqual(evaluateFileFloors(strict), []);
});

test('two runs merge conservatively: the lower number per module wins', () => {
  const a = new Map([['cli.mjs', { lines: 97, branches: 61, functions: 92 }]]);
  const b = new Map([['cli.mjs', { lines: 97, branches: 58, functions: 92 }]]);
  const merged = mergeRows(a, b);
  assert.equal(merged.get('cli.mjs').branches, 58);
  assert.equal(mergeCoverage({ lines: 92, branches: 81, functions: 87 }, { lines: 92, branches: 79, functions: 87 }).branches, 79);
  const onlyA = new Map([['x.mjs', { lines: 90, branches: 70, functions: 80 }]]);
  assert.equal(mergeRows(onlyA, new Map()).get('x.mjs').branches, 70);
});
