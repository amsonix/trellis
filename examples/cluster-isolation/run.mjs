// Disposable Apple Silicon VM. The host checkout is never mounted in the guest.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('../../', import.meta.url));
const template = readFileSync(new URL('./alpine.yaml', import.meta.url), 'utf8');

// Explicit manifest. Extra files (even code) in the checkout never enter the VM.
const sources = {
  '': ['package.json'],
  examples: ['local-cluster.mjs'],
  'src/core': ['acceptance.mjs', 'adr.mjs', 'artifacts.mjs', 'backup.mjs', 'board.mjs', 'canonical.mjs',
    'changes.mjs', 'checks.mjs', 'compact.mjs', 'console-view.mjs', 'constants.mjs', 'coverage.mjs',
    'docs.mjs', 'doctor.mjs', 'errors.mjs', 'evidence.mjs', 'export-a2a.mjs', 'extension.mjs',
    'frontmatter.mjs', 'gates.mjs', 'git.mjs', 'guides.mjs', 'hints.mjs', 'identity.mjs', 'inbox.mjs',
    'intake.mjs', 'integrations.mjs', 'lease.mjs', 'lock.mjs', 'milestones.mjs', 'mutations.mjs',
    'page.mjs', 'profiles.mjs', 'project.mjs', 'proposal-impact.mjs', 'proposal-status.mjs',
    'proposal.mjs', 'records.mjs', 'refs.mjs', 'release.mjs', 'remote-scheduler.mjs', 'remote-worker.mjs',
    'reports.mjs', 'revision.mjs', 'scope.mjs', 'search.mjs', 'sessions.mjs', 'signing.mjs', 'store.mjs',
    'tasks.mjs', 'text.mjs', 'trace.mjs', 'util.mjs'],
  'src/remote': ['board.mjs', 'fencing-store.mjs', 'panel.mjs', 'scheduler.mjs', 'worker.mjs'],
  'src/remote/cluster': ['center.mjs', 'channel.mjs', 'fixture.mjs', 'sample.mjs', 'supervisor.mjs', 'worker.mjs'],
  'src/remote/panel-assets': ['index.html', 'panel.css', 'panel.mjs'],
  'templates': ['ADR-0001.md', 'ARCHITECTURE.md', 'GLOSSARY.md', 'INVARIANTS.md', 'OPERATIONS.md',
    'PROJECT.md', 'README.md', 'RESEARCH.md', 'ROADMAP.md', 'TASKS.md', 'VERIFICATION.md'],
  'skills/trellis/references': ['g0-project.md', 'g1-research.md', 'g2-architecture.md', 'g3-plan.md',
    'g4-ready.md', 'g5-review.md', 'g6-integration.md', 'g7-release.md'],
};
for (const name of ['trellis','trellis-domain','trellis-debug','trellis-inquiry','trellis-review','trellis-research']) {
  sources['skills/' + name] = ['SKILL.md'];
}

export function sourceFiles(dir) {
  const files = {};
  for (const [folder, names] of Object.entries(sources)) {
    let base = dir;
    for (const part of folder.split('/')) {
      base = join(base, part);
      if (!lstatSync(base).isDirectory()) throw new Error('Expected source directory: ' + folder);
    }
    for (const name of names) {
      const file = join(base, name);
      const stat = lstatSync(file);
      if (!stat.isFile() || stat.nlink !== 1) throw new Error('Expected regular source file: ' + name);
      files[folder ? folder + '/' + name : name] = readFileSync(file, 'utf8');
    }
  }
  return files;
}

// No host paths, shell interpolation of source text or guest credentials in the test process.
const guestScript = readFileSync(new URL('./guest.sh', import.meta.url), 'utf8');

export function verifyResult(output) {
  const result = JSON.parse(output);
  if (result?.ok !== true || result.workers !== 3 || result.done !== 3 || result.modelCalls !== 0) {
    throw new Error('Guest cluster did not verify three completions with zero model calls');
  }
  return { ok: true, workers: result.workers, done: result.done, modelCalls: result.modelCalls, isolation: 'lima-vz' };
}

function run({ limactl, image }) {
  const executable = limactl || process.env.PATH?.split(':').filter(Boolean).map(dir => join(dir, 'limactl')).find(existsSync);
  if (!executable || !existsSync(executable)) throw new Error('limactl unavailable. See examples/cluster-isolation/README.md');
  const binary = realpathSync(executable);
  let config = template;
  if (image) {
    const file = resolve(image);
    if (!lstatSync(file).isFile() || createHash('sha512').update(readFileSync(file)).digest('hex') !== template.match(/sha512:([a-f0-9]{128})/)[1]) {
      throw new Error('Alpine image SHA-512 mismatch');
    }
    config = template.replace(/location: ".*"/, () => 'location: ' + JSON.stringify(file));
  }
  if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('Requires Apple Silicon macOS with VZ');
  return runVm(binary, config, JSON.stringify(sourceFiles(root)));
}

export function runVm(binary, config, input, execute = spawnSync) {
  const scratch = mkdtempSync('/tmp/trellis-vm-'); // short path required for Unix sockets
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: join(scratch,'home'),
    LIMA_HOME: join(scratch,'vms'), TMPDIR: join(scratch,'tmp') };
  function guest(args, stdin, timeout = 180000) {
    const result = execute(binary, args, { cwd: scratch, env, input: stdin, timeout, encoding: 'utf8' });
    if (result.status !== 0 || result.error) {
      throw new Error('limactl ' + args[0] + ' failed (' + (result.error?.code || result.signal || result.status) + '). ' +
        (result.stderr || '').trim().slice(-500));
    }
    return result.stdout;
  }
  try {
    if (execute === spawnSync) console.error('Starting temporary Lima VM in ' + scratch);
    mkdirSync(env.HOME);
    mkdirSync(env.TMPDIR);
    writeFileSync(join(scratch,'cluster.yaml'), config);
    guest(['start','--tty=false','--timeout=8m','cluster.yaml'], undefined, 540000);
    return verifyResult(guest(['shell','--shell=/bin/sh','--workdir=/tmp','cluster','sh','-c',guestScript], input));
  } finally {
    if (existsSync(join(env.LIMA_HOME,'cluster'))) {
      try { guest(['delete','--force','cluster']); }
      catch (error) { throw new Error('VM cleanup failed. Retained ' + scratch + '. ' + error.message); }
    }
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { limactl: { type: 'string' }, image: { type: 'string' } } });
    console.log(JSON.stringify(run(values)));
  } catch (error) {
    console.error('Isolation check failed. ' + error.message);
    process.exitCode = 1;
  }
}
