#!/usr/bin/env node
// Fails when the release identity disagrees with itself.
//
//   node scripts/release-check.mjs            verify version <-> PROTOCOL_VERSION <-> CHANGELOG
//   node scripts/release-check.mjs --tag vX   also require the tag to match
//
// The release workflow runs the strict form; `npm test` covers the same logic.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { changelogVersion, releaseProblems } from '../src/core/release.mjs';
import { PROTOCOL_VERSION } from '../src/core/constants.mjs';

const execFileAsync = promisify(execFile);
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const args = process.argv.slice(2);
const tagIndex = args.indexOf('--tag');
const tag = tagIndex >= 0 ? args[tagIndex + 1] : null;

const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const changelog = await readFile(path.join(root, 'CHANGELOG.md'), 'utf8');

let gitTag = tag;
if (gitTag === null && process.env.GITHUB_REF_NAME) gitTag = process.env.GITHUB_REF_NAME;
if (gitTag === null && args.includes('--tag-from-git')) {
  try {
    gitTag = (await execFileAsync('git', ['describe', '--tags', '--exact-match'], { cwd: root })).stdout.trim();
  } catch {
    gitTag = ''; // untagged: only the version invariants apply
  }
}

const failures = releaseProblems({
  version: pkg.version,
  protocolVersion: PROTOCOL_VERSION,
  changelogVersion: changelogVersion(changelog),
  tag: gitTag === '' ? null : gitTag
});

if (failures.length > 0) {
  for (const failure of failures) console.error(`release-check: ${failure}`);
  process.exit(1);
}
console.log(`release-check: ok (${pkg.version}${gitTag ? `, ${gitTag}` : ', untagged'})`);
