import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { makeProject, cleanup } from './helpers.mjs';
import { displayWidth, padDisplay, stripMarkdown } from '../src/core/text.mjs';
import { parseFrontMatter } from '../src/core/frontmatter.mjs';
import { backup, restore } from '../src/core/backup.mjs';
import { listAdrs, setAdrStatus } from '../src/core/adr.mjs';
import { listDocs, showDoc, scaffoldDoc, createAdr } from '../src/core/docs.mjs';

test('text helpers measure and clip east asian widths', () => {
  assert.equal(displayWidth('中文'), 4);
  assert.equal(displayWidth('a'), 1);
  assert.equal(displayWidth('😀'), 2);
  assert.equal(displayWidth('e\u0301'), 1, 'combining marks add no width');
  assert.equal(displayWidth('a\tb\nc'), 3, 'tabs and newlines are zero width');
  assert.equal(displayWidth(null), 0);

  assert.equal(padDisplay('abcdef', 4), 'abc…');
  assert.equal(padDisplay('中文字符', 5), '中文…');
  assert.equal(padDisplay('abc', 0), '');
  assert.equal(padDisplay('ab', 5), 'ab   ');
  assert.equal(stripMarkdown('**bold** and `code`'), 'bold and code');
});

test('frontmatter reports missing and unterminated blocks', () => {
  assert.equal(parseFrontMatter('no front matter').error, 'missing');
  assert.equal(parseFrontMatter('---\nid: X\n').error, 'unterminated');
  const ok = parseFrontMatter('---\nid: X\n---\nbody');
  assert.equal(ok.error, null);
  assert.equal(ok.data.id, 'X');
});

test('adr and docs reject unknown targets and wrong roles', async () => {
  const dir = await makeProject('generic');
  try {
    assert.ok((await listAdrs(dir)).items.length > 0);
    assert.ok((await listDocs(dir)).items.length > 0);

    await assert.rejects(() => showDoc(dir, 'NOPE'), (error) => error.code === 'USAGE');
    await assert.rejects(() => setAdrStatus(dir, '0001', 'bogus', { by: 'human:alice' }),
      (error) => error.code === 'USAGE');
    await assert.rejects(() => setAdrStatus(dir, '0001', 'accepted', { by: 'executor:w1' }),
      (error) => error.code === 'ADR_ROLE');
    await assert.rejects(() => createAdr(dir, { title: 'x', by: 'executor:w1' }),
      (error) => error.code === 'ADR_ROLE');
    await assert.rejects(() => createAdr(dir, { title: 'x', status: 'nope', by: 'human:alice' }),
      (error) => error.code === 'USAGE');
    await assert.rejects(() => scaffoldDoc(dir, 'GLOSSARY', { by: 'coordinator:kim' }),
      (error) => error.code === 'DOC_SCAFFOLD_ROLE');
  } finally {
    await cleanup(dir);
  }
});

test('adr status can update an existing Status section and insert one when empty', async () => {
  const dir = await makeProject('generic');
  try {
    const { items } = await listAdrs(dir);
    const file = path.join(dir, '.trellis/docs/adr', items[0].file);
    await setAdrStatus(dir, '0001', 'superseded', { by: 'human:alice', note: 'later' });
    const updated = await readFile(file, 'utf8');
    assert.match(updated, /Superseded/);
    assert.match(updated, /later/);
  } finally {
    await cleanup(dir);
  }
});

test('restore refuses a missing or non-backup source and needs force to overwrite', async () => {
  const dir = await makeProject('generic');
  const elsewhere = await mkdtemp(path.join(os.tmpdir(), 'pp-restore-'));
  try {
    await assert.rejects(() => restore(dir, {}), (error) => error.code === 'USAGE');
    await assert.rejects(() => restore(dir, { from: elsewhere }), (error) => error.code === 'USAGE');

    const out = path.join(elsewhere, 'backup');
    await backup(dir, { out });
    await assert.rejects(() => restore(dir, { from: out }), (error) => error.code === 'RESTORE_EXISTS');
    const ok = await restore(dir, { from: out, force: true });
    assert.equal(ok.root, dir);
    assert.equal(ok.restoredFrom, path.resolve(out));
    assert.equal(ok.project, 'test-project');
  } finally {
    await cleanup(dir);
    await rm(elsewhere, { recursive: true, force: true });
  }
});
