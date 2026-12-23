import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const bin = fileURLToPath(new URL('../bin/trellis.mjs', import.meta.url));

async function run(args) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [bin, ...args]);
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
  }
}

test('bash completion is derived from the help table', async () => {
  const { code, stdout } = await run(['completion', 'bash']);
  assert.equal(code, 0);
  assert.match(stdout, /complete -F _trellis trellis/);
  for (const command of ['init', 'status', 'next', 'brief', 'context', 'task', 'evidence', 'gate', 'plan', 'doctor', 'completion']) {
    assert.ok(stdout.includes(command), `bash script omits ${command}`);
  }
  assert.match(stdout, /task\) COMPREPLY=\( \$\(compgen -W "[^"]*start[^"]*finish/);
});

test('zsh and fish completion render their shell idioms', async () => {
  const zsh = await run(['completion', 'zsh']);
  assert.equal(zsh.code, 0);
  assert.match(zsh.stdout, /^#compdef trellis/);
  assert.match(zsh.stdout, /_describe -t commands 'trellis command' commands/);
  assert.match(zsh.stdout, /compdef _trellis trellis/);
  assert.match(zsh.stdout, /task\) _values 'subcommand' list show/);

  const fish = await run(['completion', 'fish']);
  assert.equal(fish.code, 0);
  assert.match(fish.stdout, /complete -c trellis -f/);
  assert.match(fish.stdout, /complete -c trellis -n __fish_use_subcommand -a context/);
  assert.match(fish.stdout, /__fish_seen_subcommand_from task' -a '[^']*start/);
});

test('an unknown or missing shell is a usage error, and --json wraps the script', async () => {
  const missing = await run(['completion']);
  assert.equal(missing.code, 2);
  assert.match(missing.stderr, /bash, zsh, fish/);

  const unknown = await run(['completion', 'powershell']);
  assert.equal(unknown.code, 2);
  assert.match(unknown.stderr, /unknown shell 'powershell'/);

  const json = await run(['completion', 'bash', '--json']);
  assert.equal(json.code, 0);
  const envelope = JSON.parse(json.stdout);
  assert.equal(envelope.ok, true);
  assert.equal(envelope.command, 'completion');
  assert.equal(envelope.data.shell, 'bash');
  assert.match(envelope.data.script, /complete -F _trellis trellis/);
});
