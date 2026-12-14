// Two boards that differ only in the record ledger: 200 claimable tasks, with
// 315 records vs 0 records. `next` inlines each ready task's records, so the
// difference isolates the cost of the per-task record lookup.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = process.argv[2];
const records = Number(process.argv[3] ?? 315);

const { initProject } = await import(path.join(root, 'src/core/project.mjs'));
const { addRecord } = await import(path.join(root, 'src/core/records.mjs'));
const { approveGate } = await import(path.join(root, 'src/core/gates.mjs'));

const dir = path.join(here, 'proj', `amp-${records}`);
await mkdir(path.dirname(dir), { recursive: true });
await initProject({ dir, name: 'amp' });

const boardFile = path.join(dir, '.trellis/docs/TASKS.md');
const text = await readFile(boardFile, 'utf8');
const rows = [];
for (let i = 2; i <= 200; i += 1) {
  rows.push(
    `| T-${String(i).padStart(3, '0')} | M0 | Task ${i} | executor | mod${i} | - | accept ${i} | verify ${i} | todo | medium | 2026-01-01 | - | ROADMAP#M0/exit-1 |`
  );
}
await writeFile(boardFile, `${text}${rows.join('\n')}\n`);

// G4 satisfied and G6 not: the stage is `executing`, which is the branch that
// inlines records into every ready task.
for (const [gate, by] of [['G0', 'human:amp'], ['G1', 'architect:amp'], ['G2', 'architect:amp'], ['G3', 'human:amp']]) {
  await approveGate(dir, gate, { by });
}
for (const [gate, by] of [['G3', 'human:amp'], ['G4', 'coordinator:amp']]) {
  await approveGate(dir, gate, { by });
}

const long = 'y'.repeat(400);
for (let i = 0; i < records; i += 1) {
  await addRecord(dir, {
    kind: i % 3 === 0 ? 'decision' : 'gap',
    text: `${long} record ${i}`,
    severity: 'medium',
    fromTask: `T-${String((i % 199) + 2).padStart(3, '0')}`,
    by: 'reviewer:amp'
  });
}

console.log(dir);
