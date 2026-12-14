#!/usr/bin/env node
// Negative-control audit for blocking checks.
//
// The quality assessment found that 38 of 58 blocking checks have no test that
// can make them fail: downgrading their severity to 'warn' leaves the suite
// green. This script makes that condition executable.
//
//   node scripts/negative-controls.mjs                 list blocking codes and
//                                                      whether a test names them
//   node scripts/negative-controls.mjs --run            mutate each unnamed (or
//                                                      all) code in a throwaway
//                                                      copy and report whether
//                                                      the suite turns red
//   node scripts/negative-controls.mjs --code X --run   one code
//   node scripts/negative-controls.mjs --run-all        every code, not just
//                                                      the unnamed ones
//
// A copy is made per code and the mutation is applied to the copy: the working
// tree is never written. `--run` costs one full suite per code (~90 s), so it
// is a maintenance command, not a CI gate.
//
// The previous version of this file mutated the working tree while running the
// suite in an unmutated copy, and reported every code as GREEN; it also read
// severity as a literal, so five conditional checks were invisible.

import { execFile } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const shouldRun = args.includes('--run') || args.includes('--run-all');
const runAll = args.includes('--run-all');
const only = args.includes('--code') ? args[args.indexOf('--code') + 1] : null;

async function sourceFiles() {
  const { stdout } = await execFileAsync('find', [path.join(root, 'src'), '-name', '*.mjs']);
  return stdout.trim().split('\n').filter(Boolean);
}

/** Index of the `)` that closes the `(` at `open`, skipping strings. */
function closingParen(text, open) {
  let depth = 0;
  let quote = null;
  for (let i = open; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') quote = ch;
    else if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Top-level comma ranges of a call's argument list. */
function argumentRanges(text, open, close) {
  const ranges = [];
  let start = open + 1;
  let depth = 0;
  let quote = null;
  for (let i = open + 1; i < close; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') quote = ch;
    else if (ch === '(' || ch === '[' || ch === '{') depth += 1;
    else if (ch === ')' || ch === ']' || ch === '}') depth -= 1;
    else if (ch === ',' && depth === 0) {
      ranges.push([start, i]);
      start = i + 1;
    }
  }
  ranges.push([start, close]);
  return ranges;
}

/** Calls of makeCheck/add, with code, severity range and blocking flag. */
export function checkSites(text) {
  const sites = [];
  const seen = new Set();
  for (const match of text.matchAll(/\b(?:makeCheck|add)\(/g)) {
    const open = text.indexOf('(', match.index);
    const close = closingParen(text, open);
    if (close < 0) continue;
    const ranges = argumentRanges(text, open, close);
    if (ranges.length < 2) continue;
    const severity = text.slice(ranges[1][0], ranges[1][1]).trim();
    const firstArg = text.slice(ranges[0][0], ranges[0][1]);
    // `makeCheck(cond ? 'A' : 'B', ...)` shares one severity argument between
    // two codes: emit a site for each so neither is invisible.
    for (const literal of firstArg.matchAll(/'([A-Z_]{3,})'/g)) {
      const key = `${literal[1]}@${match.index}`;
      if (seen.has(key)) continue;
      seen.add(key);
      sites.push({
        code: literal[1],
        blocking: /'fail'|'unavailable'/.test(severity),
        open,
        close,
        severityRange: ranges[1],
        shared: /\?/.test(firstArg)
      });
    }
  }
  return sites;
}

/** Replace the severity argument of every site for `code` in `source`. */
export function downgrade(source, code) {
  const sites = checkSites(source).filter((site) => site.code === code);
  let out = source;
  for (const site of sites.reverse()) {
    out =
      out.slice(0, site.severityRange[0]) +
      " 'warn' " +
      out.slice(site.severityRange[1]);
  }
  return { text: out, count: sites.length };
}

function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

async function namedInTests(code) {
  const { stdout } = await execFileAsync('grep', ['-rlF', code, path.join(root, 'test')]).catch(() => ({
    stdout: ''
  }));
  const files = stdout.trim().split('\n').filter(Boolean);
  for (const file of files) {
    const text = stripComments(await readFile(file, 'utf8'));
    if (text.includes(code)) return true;
  }
  return false;
}

async function suiteGoesRed(copy, code) {
  const checksFile = path.join(copy, 'src/core/checks.mjs');
  const text = await readFile(checksFile, 'utf8');
  // Runtime override: exact for ternary sites, which a text rewrite cannot
  // target, and it keeps the working tree untouched.
  if (!text.includes('TRELLIS_DOWNGRADE')) {
    await writeFile(
      checksFile,
      text.replace(
        'if (!SEVERITIES.includes(severity)) {',
        "if (process.env.TRELLIS_DOWNGRADE === code && severity !== 'pass') severity = 'warn';\n  if (!SEVERITIES.includes(severity)) {"
      )
    );
  }
  try {
    await execFileAsync(process.execPath, ['--test'], {
      cwd: copy,
      env: { ...process.env, TRELLIS_DOWNGRADE: code },
      maxBuffer: 64 * 1024 * 1024
    });
    return { changed: ['src/core/checks.mjs'], red: false };
  } catch {
    return { changed: ['src/core/checks.mjs'], red: true };
  }
}

async function sourceFilesIn(base) {
  const { stdout } = await execFileAsync('find', [path.join(base, 'src'), '-name', '*.mjs']);
  return stdout.trim().split('\n').filter(Boolean);
}

async function main() {
const files = await sourceFiles();
const codes = new Map();
for (const file of files) {
  const text = await readFile(file, 'utf8');
  for (const site of checkSites(text)) {
    if (!site.blocking) continue;
    if (!codes.has(site.code)) codes.set(site.code, new Set());
    codes.get(site.code).add(file);
  }
}

const rows = [];
for (const [id, sites] of [...codes.entries()].sort()) {
  if (only && id !== only) continue;
  rows.push({ id, files: [...sites], named: await namedInTests(id) });
}

const unnamed = rows.filter((row) => !row.named);
console.log(
  `blocking codes: ${rows.length}; named in tests: ${rows.length - unnamed.length}; unnamed: ${unnamed.length}`
);
for (const row of unnamed) console.log(`  ${row.id}`);

if (shouldRun) {
  const targets = only || runAll ? rows : unnamed;
  if (targets.length === 0) {
    console.log('\nNothing to run: pass --run-all to test named codes too.');
  } else {
    console.log(`\nMutating ${targets.length} code(s) to 'warn' in a throwaway copy each...`);
    for (const row of targets) {
      const copy = await mkdtemp(path.join(os.tmpdir(), `pp-neg-${row.id.toLowerCase()}-`));
      try {
        await cp(root, copy, {
          recursive: true,
          filter: (source) => !source.includes('/.git') && !source.includes('/.scratch')
        });
        const { changed, red } = await suiteGoesRed(copy, row.id);
        console.log(
          `  ${row.id.padEnd(28)} ${red ? 'RED (pinned)' : changed.length ? 'GREEN (no control)' : 'not emitted in src'}`
        );
      } finally {
        await rm(copy, { recursive: true, force: true });
      }
    }
  }
}
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  await main();
}
