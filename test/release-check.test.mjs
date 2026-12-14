import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PROTOCOL_VERSION } from '../src/core/constants.mjs';
import { changelogVersion, releaseProblems } from '../src/core/release.mjs';

// `release-tarball.mjs` used to warn on a mismatched tag and carry on, and the
// workflow published any `v*` tag. Fifteen releases in four days is how that
// goes unnoticed.
const root = fileURLToPath(new URL('..', import.meta.url));

test('a consistent release has no problems', () => {
  assert.deepEqual(
    releaseProblems({ version: '1.2.3', protocolVersion: '1.2.3', changelogVersion: '1.2.3', tag: 'v1.2.3' }),
    []
  );
  assert.deepEqual(
    releaseProblems({ version: '1.2.3', protocolVersion: '1.2.3', changelogVersion: '1.2.3' }),
    [],
    'untagged development builds are allowed'
  );
});

test('each disagreement is named', () => {
  const failures = releaseProblems({
    version: '1.2.3', protocolVersion: '1.2.2', changelogVersion: '1.2.1', tag: 'v1.2.4'
  });
  assert.ok(failures.some((failure) => failure.includes('PROTOCOL_VERSION')), failures.join('; '));
  assert.ok(failures.some((failure) => failure.includes('CHANGELOG')), failures.join('; '));
  assert.ok(failures.some((failure) => failure.includes('git tag')), failures.join('; '));
  assert.ok(releaseProblems({ version: 'nope', protocolVersion: 'nope', changelogVersion: 'nope' })
    .some((failure) => failure.includes('not x.y.z')));
});

test('changelogVersion reads the first released heading', () => {
  assert.equal(changelogVersion('## [Unreleased]\n\n## [0.9.70] - 2026-12-14\n'), '0.9.70');
  assert.equal(changelogVersion('## [1.0.0] - x\n'), '1.0.0');
  assert.equal(changelogVersion('no headings'), null);
});

test('the repository itself is internally consistent', async () => {
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const changelog = await readFile(path.join(root, 'CHANGELOG.md'), 'utf8');
  assert.deepEqual(
    releaseProblems({ version: pkg.version, protocolVersion: PROTOCOL_VERSION, changelogVersion: changelogVersion(changelog) }),
    []
  );
});
