import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { desktopSmokeArguments } from './smoke-arguments.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const executable = resolve(process.argv[2] ?? '');
if (!process.argv[2]) throw new Error('Usage: node scripts/desktop/app-smoke.mjs <packaged-electron-executable>');
const base = await mkdtemp(join(tmpdir(),'trellis-desktop-app-smoke-'));
const project = join(base,'valid-project');
const invalid = join(base,'invalid-project');
await (await import('node:fs/promises')).mkdir(invalid);
const init = spawnSync(process.execPath,[join(root,'bin/trellis.mjs'),'init',project,'--name','desktop-smoke'],{ cwd:root, encoding:'utf8', timeout:30000 });
assert.equal(init.status,0,init.stderr || init.stdout);

async function launch(projectRoot, expectedCode) {
  return await new Promise((resolveResult,reject) => {
    const child = spawn(executable,desktopSmokeArguments(process.platform, { ...process.env, TRELLIS_DESKTOP_SMOKE_PROJECT:projectRoot }),{
      cwd:root,
      env:{ ...process.env, CI:'true', GITHUB_ACTIONS:'true', TRELLIS_DESKTOP_SMOKE_PROJECT:projectRoot },
      stdio:['ignore','pipe','pipe'],
      windowsHide:true
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data',chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data',chunk => { stderr += chunk; });
    const timer = setTimeout(() => { child.kill(); reject(new Error('Packaged GUI smoke timed out\n' + stdout + stderr)); },45000);
    child.once('error',error => { clearTimeout(timer); reject(error); });
    child.once('exit',(code,signal) => {
      clearTimeout(timer);
      if (code !== expectedCode) return reject(new Error('Packaged GUI smoke exit mismatch: expected ' + expectedCode + ', received ' + code + ' (' + signal + ')\n' + stdout + stderr));
      resolveResult({ code,stdout,stderr });
    });
  });
}

try {
  const good = await launch(project,0);
  assert.match(good.stdout,/desktop smoke passed: project center loaded/u);
  assert.equal((await readdir(join(project,'.trellis'))).includes('project-worker.lock'),false,'desktop app must clean up its worker lock on exit');
  const bad = await launch(invalid,2);
  assert.match(bad.stderr,/desktop smoke failed:/u);
  assert.deepEqual(await readdir(invalid),[],'invalid project selection must not initialize or write into the selected directory');
  console.log(JSON.stringify({ ok:true,executable,validProject:'opened session center and exited cleanly',invalidProject:'refused without writes' }));
} finally {
  await rm(base,{ recursive:true,force:true });
}
