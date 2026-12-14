import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from '../scripts/health.mjs';

// AGENTS.md said `src/core/` stays mostly free of the filesystem and that only
// store/evidence/lease touch `.trellis/`. The assessment measured both claims
// as false, and no test noticed. The invariants that hold are enforced; the
// counts that do not yet hold are ratcheted so they cannot grow silently.
const root = fileURLToPath(new URL('..', import.meta.url));

test('the module graph has no cycles and core does not depend on adapters', async () => {
  const report = await analyze();
  assert.deepEqual(report.cycles, []);
  assert.deepEqual(report.layering, []);
});

test('boundary counts and dead exports stay at or below the recorded baseline', async () => {
  const baseline = JSON.parse(await readFile(path.join(root, 'scripts/health-baseline.json'), 'utf8'));
  const report = await analyze();
  const allowedFs = new Set(baseline.fsImporters);
  const allowedStore = new Set(baseline.storeImporters);
  const newFs = report.fsImporters.filter((file) => !allowedFs.has(file));
  const newStore = report.storeImporters.filter((file) => !allowedStore.has(file));
  assert.deepEqual(newFs, [], `new core modules importing node:fs: ${newFs.join(', ')}`);
  assert.deepEqual(newStore, [], `new core modules importing store: ${newStore.join(', ')}`);
  const known = new Set(baseline.deadExports);
  assert.deepEqual(
    report.deadExports.filter((entry) => !known.has(entry)),
    [],
    'a new export is unused by every other module; use it, export it from index, or delete it'
  );
});
