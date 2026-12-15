import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initProject } from '../src/core/project.mjs';

// Round-1 found `src/cli.mjs` was the least covered module and the place every
// recent defect lived. This matrix runs the documented usage errors so those
// branches are exercised, not just the happy paths.
const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

async function run(args, dir) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [bin, ...args, '--dir', dir], {
      maxBuffer: 64 * 1024 * 1024
    });
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
  }
}

const CASES = [
  [['status', '--force'], 'does not take --force'],
  [['task', 'list', '--dryRun'], /unknown option --dryRun; did you mean --dry-run/],
  [['task', 'list', '--zzz'], 'unknown option --zzz'],
  [['skill', 'bogus'], 'unknown skill subcommand'],
  [['next', '--limit', '0'], '--limit must be a positive integer'],
  [['next', '--batch', '0'], '--batch must be a positive integer'],
  [['next', '--strategy', 'bogus'], '--strategy must be priority, unblock or oldest'],
  [['board', 'bogus'], 'unknown board subcommand'],
  [['search'], 'search needs a query'],
  [['search', 'x', '--limit', '0'], '--limit must be a positive integer'],
  [['gate'], 'gate needs a gate id'],
  [['gate', 'G0'], 'gate needs --approve or --waive'],
  [['gate', 'G0', '--approve'], 'gate needs --by'],
  [['gate', 'G0', '--waive', '--by', 'human:a'], 'gate --waive needs --reason'],
  [['doc', 'show'], 'doc show needs a document id'],
  [['doc', 'check'], 'doc check needs a document id'],
  [['doc', 'scaffold'], 'doc scaffold needs a document id'],
  [['doc', 'bogus'], 'unknown doc subcommand'],
  [['plan', 'bogus'], 'unknown plan subcommand'],
  [['record', 'show'], 'record show needs a record id'],
  [['record', 'resolve'], 'record resolve needs an id'],
  [['record', 'bogus'], 'unknown record subcommand'],
  [['milestone', 'status'], 'milestone status needs a milestone id'],
  [['milestone', 'close'], 'needs a milestone id'],
  [['milestone', 'close', 'M0'], 'needs --by'],
  [['milestone', 'bogus'], 'unknown milestone subcommand'],
  [['adr', 'status'], 'adr status needs a number or file'],
  [['adr', 'accept'], 'needs a number or file'],
  [['adr', 'set-status', '0001'], 'adr set-status needs a status'],
  [['evidence', 'retract'], 'evidence retract needs an evidence id']
];

test('documented usage errors exit 2 and name what is wrong', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'pp-usage-'));
  await initProject({ dir, name: 'usage', profile: 'generic' });
  try {
    const failures = [];
    for (const [args, pattern] of CASES) {
      const result = await run(args, dir);
      const text = `${result.stdout}\n${result.stderr}`;
      const matches = typeof pattern === 'string' ? text.includes(pattern) : pattern.test(text);
      if (result.code !== 2 || !matches) {
        failures.push(`${args.join(' ')} -> exit ${result.code}: ${text.trim().split('\n')[0]}`);
      }
    }
    assert.deepEqual(failures, [], `usage cases that did not behave:\n${failures.join('\n')}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
