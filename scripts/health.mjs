#!/usr/bin/env node
// Structural health for the repository itself.
//
// The quality assessment found AGENTS.md's claims about `src/core/` were false
// (15 modules import `node:fs`) and that nothing checked them. This script
// checks what can be a hard invariant, and ratchets the rest against a recorded
// baseline so the number can only go down.
//
//   node scripts/health.mjs            report and enforce
//   node scripts/health.mjs --json     machine output

import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// Baselines are written with forward slashes; Windows would otherwise report
// every existing entry as new.
const rel = (base, file) => path.relative(base, file).split(path.sep).join('/');

async function mjsFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await mjsFiles(full)));
    else if (entry.name.endsWith('.mjs')) out.push(full);
  }
  return out;
}

function importsOf(text) {
  return [...text.matchAll(/^import\s+(?:[^'"]*?\sfrom\s+)?['"](\.[^'"]+)['"]/gm)].map((match) => match[1]);
}

function exportedNames(text) {
  return [...text.matchAll(/^export\s+(?:async\s+)?(?:function|const|class)\s+([A-Za-z0-9_]+)/gm)].map((m) => m[1]);
}

export async function analyze(base = root) {
  const files = await mjsFiles(path.join(base, 'src'));
  const contents = new Map();
  for (const file of files) contents.set(file, await readFile(file, 'utf8'));

  // Tests and maintenance scripts count as users of an export: a function the
  // suite calls is not dead.
  const outside = [];
  for (const dir of ['test', 'scripts']) {
    for (const file of await mjsFiles(path.join(base, dir)).catch(() => [])) {
      outside.push(await readFile(file, 'utf8'));
    }
  }
  const outsideText = outside.join('\n');

  // Graph of local imports
  const edges = new Map();
  for (const [file, text] of contents) {
    const targets = [];
    for (const spec of importsOf(text)) {
      const resolved = path.resolve(path.dirname(file), spec);
      if (contents.has(resolved)) targets.push(resolved);
    }
    edges.set(file, targets);
  }

  // Cycles
  const cycles = [];
  const state = new Map();
  const visit = (node, stack) => {
    state.set(node, 'visiting');
    for (const next of edges.get(node) ?? []) {
      if (state.get(next) === 'visiting') {
        cycles.push([...stack.slice(stack.indexOf(next)), next].map((file) => rel(base, file)));
      } else if (!state.has(next)) visit(next, [...stack, next]);
    }
    state.set(node, 'done');
  };
  for (const file of contents.keys()) if (!state.has(file)) visit(file, [file]);

  // Layering: core must not depend on the adapters
  const layering = [];
  for (const [file, targets] of edges) {
    const from = rel(base, file);
    if (!from.startsWith('src/core/')) continue;
    for (const target of targets) {
      const targetRel = rel(base, target);
      if (targetRel.startsWith('src/mcp/') || targetRel.startsWith('src/a2a/') || targetRel === 'src/cli.mjs') {
        layering.push(`${from} -> ${targetRel}`);
      }
    }
  }

  // Boundary counts (ratcheted, not enforced as zero: the assessment measured
  // the current shape and the point is that it cannot grow unnoticed).
  const coreFiles = [...contents.keys()].filter((file) => rel(base, file).startsWith('src/core/'));
  const fsImporters = coreFiles
    .filter((file) => /from 'node:fs/.test(contents.get(file)))
    .map((file) => rel(base, file));
  const storeImporters = coreFiles
    .filter((file) => /from '\.\/store\.mjs'/.test(contents.get(file)))
    .map((file) => rel(base, file));

  // Exports nothing outside the defining file mentions
  const deadExports = [];
  for (const [file, text] of contents) {
    const where = rel(base, file);
    for (const name of exportedNames(text)) {
      const pattern = new RegExp(`\\b${name}\\b`);
      let used = false;
      for (const [other, otherText] of contents) {
        if (other === file) continue;
        if (pattern.test(otherText)) { used = true; break; }
      }
      if (!used && pattern.test(outsideText)) used = true;
      if (!used) deadExports.push(`${where}#${name}`);
    }
  }

  return { files: files.length, cycles, layering, fsImporters, storeImporters, deadExports };
}

async function main() {
  const report = await analyze();
  const baseline = JSON.parse(await readFile(path.join(root, 'scripts/health-baseline.json'), 'utf8'));
  const failures = [];

  for (const cycle of report.cycles) failures.push(`import cycle: ${cycle.join(' -> ')}`);
  for (const edge of report.layering) failures.push(`core must not import an adapter: ${edge}`);

  // Identity, not count: moving a file out and adding another must not pass.
  const allowedFs = new Set(baseline.fsImporters);
  const allowedStore = new Set(baseline.storeImporters);
  for (const file of report.fsImporters) {
    if (!allowedFs.has(file)) failures.push(`new core module importing node:fs: ${file}`);
  }
  for (const file of report.storeImporters) {
    if (!allowedStore.has(file)) failures.push(`new core module importing store: ${file}`);
  }
  const known = new Set(baseline.deadExports);
  const fresh = report.deadExports.filter((entry) => !known.has(entry));
  for (const entry of fresh) failures.push(`new dead export: ${entry}`);

  if (process.argv.includes('--json')) {
    console.log(JSON.stringify({ ...report, failures }, null, 2));
  } else {
    console.log(
      `health: ${report.files} modules, ${report.cycles.length} cycle(s), ${report.layering.length} layering violation(s)`
    );
    console.log(
      `health: core imports node:fs in ${report.fsImporters.length} file(s), ` +
        `store in ${report.storeImporters.length} file(s), ` +
        `dead exports ${report.deadExports.length} (${fresh.length} new)`
    );
  }
  if (failures.length > 0) {
    for (const failure of failures) console.error(`health: ${failure}`);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  await main();
}
