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
  'cli.mjs': { lines: 85, branches: 38, functions: 78 },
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
  for (const line of stdout.split('\n')) {
    const match = line.match(/^\u2139\s+(\S+\.mjs)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|\s*([\d.]+)\s*\|/);
    if (!match) continue;
    const [, name, lines, branches, functions] = match;
    const value = {
      lines: Number.parseFloat(lines),
      branches: Number.parseFloat(branches),
      functions: Number.parseFloat(functions)
    };
    // The same basename can appear under two directories; keep the worse one.
    const previous = rows.get(name);
    rows.set(name, previous
      ? {
          lines: Math.min(previous.lines, value.lines),
          branches: Math.min(previous.branches, value.branches),
          functions: Math.min(previous.functions, value.functions)
        }
      : value);
  }
  return rows;
}

export function evaluateFileFloors(rows) {
  const failures = [];
  for (const [name, value] of rows) {
    if (COVERAGE_EXEMPT.has(name)) continue;
    const named = FILE_FLOORS[name];
    const floor = named ?? MODULE_FLOORS;
    const label = named ? name : `${name} (default floor)`;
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

async function main() {
  let stdout = '';
  let stderr = '';
  let code = 0;
  // Windows runners fail the suite under full file-level parallelism; use the
  // same cap as the CI test step so this gate measures coverage, not flakes.
  const concurrency = process.platform === 'win32' ? '1' : '4';
  try {
    ({ stdout, stderr } = await execFileAsync(
      process.execPath,
      ['--test', '--experimental-test-coverage', `--test-concurrency=${concurrency}`],
      { cwd: root, maxBuffer: 64 * 1024 * 1024 }
    ));
  } catch (error) {
    code = error.code ?? 1;
    stdout = error.stdout ?? '';
    stderr = error.stderr ?? '';
  }

  if (code !== 0) {
    const tail = `${stdout}\n${stderr}`.trim().split('\n').slice(-20).join('\n');
    console.error(`coverage-gate: the test suite failed (exit ${code})`);
    if (tail) console.error(tail);
    process.exit(1);
  }

  const totals = parseCoverage(stdout);
  if (!totals) {
    console.error('coverage-gate: no "all files" row in the coverage report');
    process.exit(1);
  }

  const failures = [...evaluateCoverage(totals), ...evaluateFileFloors(parseFileRows(stdout))];
  if (failures.length > 0) {
    for (const failure of failures) console.error(`coverage-gate: ${failure}`);
    process.exit(1);
  }
  const rows = parseFileRows(stdout);
  const worst = [...rows.entries()].sort((a, b) => a[1].branches - b[1].branches)[0];
  console.log(
    `coverage-gate: ok (lines ${totals.lines}%, branches ${totals.branches}%, functions ${totals.functions}%; ` +
      `${rows.size} modules, lowest branch coverage ${worst ? `${worst[0]} ${worst[1].branches}%` : 'n/a'})`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
