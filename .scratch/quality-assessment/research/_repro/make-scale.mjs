// Build the same scale the 0.9.60/0.9.61 release notes claim: a 1,424-task
// board and a 315-record ledger. The claims are 6.19 MB -> 210 KB (tasks) and
// 524 KB -> 146 KB (records); this script measures the same two numbers on a
// fresh project so the notes can be checked rather than trusted.
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.argv[2] ?? here;
const dir = await mkdtemp(path.join(os.tmpdir(), 'trellis-scale-'));

const { initProject } = await import(path.join(root, 'src/core/project.mjs'));
const { addRecord } = await import(path.join(root, 'src/core/records.mjs'));

await initProject({ dir, name: 'scale' });

const boardFile = path.join(dir, '.trellis/docs/TASKS.md');
const text = await readFile(boardFile, 'utf8');
const rows = [];
for (let i = 2; i <= 1424; i += 1) {
  rows.push(
    `| T-${String(i).padStart(3, '0')} | M0 | Task ${i} with a title of the length a real board carries | executor | docs/t${i} | - | accept ${i} | verify ${i} | todo | medium | 2026-01-01 | - | ROADMAP#M0/exit-1 |`
  );
}
await writeFile(boardFile, `${text}${rows.join('\n')}\n`);

const long = 'x'.repeat(400);
for (let i = 0; i < 315; i += 1) {
  await addRecord(dir, {
    kind: i % 3 === 0 ? 'decision' : 'gap',
    text: `${long} record ${i}`,
    severity: i % 4 === 0 ? 'high' : 'medium',
    fromTask: `T-${String((i % 1423) + 1).padStart(3, '0')}`,
    by: 'reviewer:scale'
  });
}

console.log(dir);
