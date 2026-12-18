import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The same reference syntax is repeated across SPEC, README, the G0-G3 guides
// and the templates. Each copy is a chance to drift (`PROJECT#A1`,
// `RESEARCH#Q`, `ADR#1`). This pins the grammar in one place; CHANGELOG is
// exempt because it records history, and .scratch is not shipped.
const root = fileURLToPath(new URL('..', import.meta.url));

const FIXED_FILES = ['README.md', 'README.zh.md', 'SPEC.md', 'AGENTS.md', 'skills/trellis/SKILL.md'];
const WALKED_DIRS = ['skills/trellis/references', 'templates'];

const FAMILY = {
  PROJECT: /^(?:AC-\d+|AC-N)$/,
  RESEARCH: /^(?:[FQ]\d+|[FQ]-N)$/,
  ADR: /^(?:\d{4}|NNNN)$/,
  ROADMAP: /^(?:M\d+(?:\/exit-\d+)?|Mx\/exit-N|\.\.\.)$/
};

export function grammarProblems(files) {
  const problems = [];
  for (const { file, text } of files) {
    for (const match of text.matchAll(/\b(PROJECT|RESEARCH|ADR|ROADMAP)#([A-Za-z0-9_./-]+)/g)) {
      const [token, family, value] = match;
      if (!FAMILY[family].test(value)) problems.push(`${file}: ${token}`);
    }
  }
  return problems;
}

async function shippedDocs() {
  const files = [];
  for (const relative of FIXED_FILES) {
    files.push({ file: relative, text: await readFile(path.join(root, relative), 'utf8') });
  }
  for (const dir of WALKED_DIRS) {
    for (const entry of await readdir(path.join(root, dir))) {
      if (!entry.endsWith('.md')) continue;
      const relative = path.posix.join(dir, entry);
      files.push({ file: relative, text: await readFile(path.join(root, dir, entry), 'utf8') });
    }
  }
  return files;
}

test('shipped documents use one canonical reference grammar', async () => {
  assert.deepEqual(grammarProblems(await shippedDocs()), []);
});

test('the grammar check can fail on a drifted token', () => {
  assert.deepEqual(grammarProblems([{ file: 'fixture.md', text: 'see PROJECT#A1 and ADR#1' }]), [
    'fixture.md: PROJECT#A1',
    'fixture.md: ADR#1'
  ]);
  assert.deepEqual(grammarProblems([{ file: 'fixture.md', text: 'PROJECT#AC-1, RESEARCH#F2, ADR#0003, ROADMAP#M0/exit-1' }]), []);
});
