#!/usr/bin/env node
// Negative-control audit for blocking checks.
//
// The quality assessment found that 31 of 58 blocking checks had no test that
// could make them fail: downgrading their severity to 'warn' left the suite
// green. This script makes that condition executable rather than a claim.
//
//   node scripts/negative-controls.mjs            list codes and whether a test names them
//   node scripts/negative-controls.mjs --run      for each un-named code, downgrade it to
//                                                'warn' in a temp copy and run the suite
//
// --run is slow (one full suite per code). It is a maintenance command, not a
// CI gate; the fixtures in test/blocking-checks.test.mjs are the fast gate.

import { execFile } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const shouldRun = args.includes('--run');
const only = args.includes('--code') ? args[args.indexOf('--code') + 1] : null;

async function sources() {
  const dir = path.join(root, 'src');
  const { stdout } = await execFileAsync('find', [dir, '-name', '*.mjs']);
  const files = stdout.trim().split('\n').filter(Boolean);
  const contents = await Promise.all(files.map(async (file) => [file, await readFile(file, 'utf8')]));
  return contents;
}

// A blocking check is a makeCheck with severity 'fail' or 'unavailable'.
function blockingCodes(contents) {
  const codes = new Map();
  for (const [file, text] of contents) {
    for (const match of text.matchAll(/(?:makeCheck|add)\(\s*'([A-Z_]+)'\s*,\s*'([a-z]+)'/g)) {
      if (match[2] !== 'fail' && match[2] !== 'unavailable') continue;
      if (!codes.has(match[1])) codes.set(match[1], new Set());
      codes.get(match[1]).add(file);
    }
  }
  return codes;
}

async function namedInTests(code) {
  const dir = path.join(root, 'test');
  const { stdout } = await execFileAsync('grep', ['-rl', code, dir]).catch(() => ({ stdout: '' }));
  return stdout.trim() !== '';
}

async function suiteGoesRed(copy, code) {
  for (const file of code.files) {
    const text = await readFile(file, 'utf8');
    await writeFile(file, text.replaceAll(`'${code.id}'`, `'${code.id}'`).replace(
      new RegExp(`makeCheck\\(\\s*'${code.id}'\\s*,\\s*'fail'`, 'g'),
      `makeCheck('${code.id}', 'warn'`
    ));
  }
  try {
    await execFileAsync(process.execPath, ['--test'], { cwd: copy, maxBuffer: 64 * 1024 * 1024 });
    return false;
  } catch {
    return true;
  }
}

const contents = await sources();
const codes = blockingCodes(contents);
const rows = [];
for (const [id, files] of [...codes.entries()].sort()) {
  if (only && id !== only) continue;
  rows.push({ id, files: [...files], named: await namedInTests(id) });
}

const unnamed = rows.filter((row) => !row.named);
console.log(`blocking codes: ${rows.length}; named in tests: ${rows.length - unnamed.length}; unnamed: ${unnamed.length}`);
for (const row of unnamed) console.log(`  ${row.id}`);

if (shouldRun && unnamed.length > 0) {
  console.log('\nDowngrading each unnamed code to warn and running the suite...');
  for (const row of unnamed) {
    const copy = await mkdtemp(path.join(os.tmpdir(), `pp-neg-${row.id.toLowerCase()}-`));
    try {
      await cp(root, copy, {
        recursive: true,
        filter: (source) => !source.includes('/.git') && !source.includes('/.scratch')
      });
      const red = await suiteGoesRed(copy, row.id);
      console.log(`  ${row.id.padEnd(28)} ${red ? 'RED (has an implicit control)' : 'GREEN (no control)'}`);
    } finally {
      await rm(copy, { recursive: true, force: true });
    }
  }
}
