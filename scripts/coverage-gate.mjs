#!/usr/bin/env node
/**
 * Runs the test suite with V8 coverage and fails when the totals drop below the
 * thresholds below. `node --test` has no threshold flag, so this is the gate.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const execFileAsync = promisify(execFile);
const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

export const THRESHOLDS = { lines: 80, branches: 60, functions: 70 };

// A single all-files number hides a module that carries the risk. `cli.mjs`
// held 36-44% branch coverage while every recent P0 lived in it, so the gate
// names the files that matter and gives the rest a floor too.
export const FILE_FLOORS = {
  'cli.mjs': { lines: 95, branches: 80, functions: 85 },
  'project.mjs': { lines: 88, branches: 68, functions: 80 },
  'text.mjs': { lines: 85, branches: 48, functions: 95 },
  'docs.mjs': { lines: 85, branches: 48, functions: 85 },
  'records.mjs': { lines: 90, branches: 75, functions: 90 }
};

// No module may be worse than this, named or not.
export const MODULE_FLOORS = { lines: 60, branches: 30, functions: 45 };

// Modules whose work happens in a spawned process: V8 cannot see across the
// process boundary. `coverage-gate.mjs` and `negative-controls.mjs` run the
// whole suite from their main(); their parsers are covered by unit tests., so their coverage here measures only the import. They are
// covered by the stdio tests (`test/mcp*.test.mjs`, `test/a2a*.test.mjs`).
export const COVERAGE_EXEMPT = new Set(['server.mjs', 'coverage-gate.mjs', 'negative-controls.mjs']);

export function parseFileRows(stdout) {
  const rows = new Map();
  const stack = [];
  for (const line of stdout.split('\n')) {
    const match = line.match(/^\u2139(\s*)(\S+)\s*\|\s*([\d.]*)\s*\|\s*([\d.]*)\s*\|\s*([\d.]*)\s*\|/);
    if (!match) continue;
    const [, spaces, name, lines, branches, functions] = match;
    const depth = spaces.length - 1;
    if (!lines) {
      // A directory header: remember it for the rows below.
      stack[depth] = name;
      stack.length = depth + 1;
      continue;
    }
    // Rows are keyed by path, not basename: a2a/server.mjs and mcp/server.mjs
    // are different modules, and merging them hid one of the 42.
    const key = [...stack.slice(0, depth), name].join('/');
    rows.set(key, {
      lines: Number.parseFloat(lines),
      branches: Number.parseFloat(branches),
      functions: Number.parseFloat(functions)
    });
  }
  return rows;
}

export function evaluateFileFloors(rows) {
  const failures = [];
  for (const [path, value] of rows) {
    const name = path.split('/').pop();
    if (COVERAGE_EXEMPT.has(name)) continue;
    const named = FILE_FLOORS[name];
    const floor = named ?? MODULE_FLOORS;
    const label = named ? path : `${path} (default floor)`;
    if (!(value.lines >= floor.lines)) failures.push(`${label} lines ${value.lines}% < ${floor.lines}%`);
    if (!(value.branches >= floor.branches)) failures.push(`${label} branches ${value.branches}% < ${floor.branches}%`);
    if (!(value.functions >= floor.functions)) failures.push(`${label} functions ${value.functions}% < ${floor.functions}%`);
  }
  return failures;
}

export function parseCoverage(stdout) {
  const row = stdout
    .split('\n')
    .find((line) => line.includes('all files') && line.includes('|'));
  if (!row) return null;
  const [lines, branches, functions] = row
    .split('|')
    .slice(1, 4)
    .map((cell) => Number.parseFloat(cell.trim()));
  if (![lines, branches, functions].every(Number.isFinite)) return null;
  return { lines, branches, functions };
}

export function evaluateCoverage(totals, thresholds = THRESHOLDS) {
  const failures = [];
  if (!(totals.lines >= thresholds.lines)) failures.push(`lines ${totals.lines}% < ${thresholds.lines}%`);
  if (!(totals.branches >= thresholds.branches)) failures.push(`branches ${totals.branches}% < ${thresholds.branches}%`);
  if (!(totals.functions >= thresholds.functions)) failures.push(`functions ${totals.functions}% < ${thresholds.functions}%`);
  return failures;
}

// Node's coverage merge over child processes is not stable: the same suite can
// report cli.mjs at 57-62% branches, and a line no test executes has been
// counted as covered. The gate now runs the suite twice, takes the lower
// number per module, and suppresses child-process coverage (test processes drop
// NODE_V8_COVERAGE before spawning the CLI); CLI tests run in process. This
// keeps the readings within about one point instead of several.
export function mergeCoverage(a, b) {
  if (!a || !b) return a ?? b;
  return {
    lines: Math.min(a.lines, b.lines),
    branches: Math.min(a.branches, b.branches),
    functions: Math.min(a.functions, b.functions)
  };
}

export function mergeRows(a, b) {
  const merged = new Map();
  for (const [name, value] of a) merged.set(name, { ...value });
  for (const [name, value] of b) {
    const previous = merged.get(name);
    merged.set(
      name,
      previous
        ? {
            lines: Math.min(previous.lines, value.lines),
            branches: Math.min(previous.branches, value.branches),
            functions: Math.min(previous.functions, value.functions)
          }
        : { ...value }
    );
  }
  return merged;
}

async function runSuite() {
  // Windows runners fail the suite under full file-level parallelism; use the
  // same cap as the CI test step so this gate measures coverage, not flakes.
  const concurrency = process.platform === 'win32' ? '1' : '4';
  // Test processes drop NODE_V8_COVERAGE before spawning the CLI, so coverage
  // comes from in-process tests only. Node's child-process merge is what made
  // the readings vary by several points and report unexecuted lines as covered.
  const disable = pathToFileURL(path.join(root, 'test/disable-child-coverage.mjs')).href;
  const env = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import ${disable}`.trim() };
  try {
    const { stdout } = await execFileAsync(
      process.execPath,
      ['--test', '--experimental-test-coverage', `--test-concurrency=${concurrency}`],
      { cwd: root, env, maxBuffer: 64 * 1024 * 1024 }
    );
    return { stdout, code: 0 };
  } catch (error) {
    return { stdout: error.stdout ?? '', stderr: error.stderr ?? '', code: error.code ?? 1 };
  }
}

async function main() {
  const runs = [await runSuite(), await runSuite()];
  const failed = runs.find((run) => run.code !== 0);
  if (failed) {
    const tail = `${failed.stdout}\n${failed.stderr ?? ''}`.trim().split('\n').slice(-20).join('\n');
    console.error(`coverage-gate: the test suite failed (exit ${failed.code})`);
    if (tail) console.error(tail);
    process.exit(1);
  }

  const totals = runs.map((run) => parseCoverage(run.stdout));
  if (totals.some((value) => !value)) {
    console.error('coverage-gate: no "all files" row in the coverage report');
    process.exit(1);
  }
  const conservative = mergeCoverage(totals[0], totals[1]);
  const rows = mergeRows(parseFileRows(runs[0].stdout), parseFileRows(runs[1].stdout));

  const failures = [...evaluateCoverage(conservative), ...evaluateFileFloors(rows)];
  if (failures.length > 0) {
    for (const failure of failures) console.error(`coverage-gate: ${failure}`);
    process.exit(1);
  }
  const worst = [...rows.entries()].sort((a, b) => a[1].branches - b[1].branches)[0];
  console.log(
    `coverage-gate: ok (lines ${conservative.lines}%, branches ${conservative.branches}%, functions ${conservative.functions}%; ` +
      `min of ${runs.length} runs, ${rows.size} modules, lowest branch coverage ` +
      `${worst ? `${worst[0]} ${worst[1].branches}%` : 'n/a'})`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
