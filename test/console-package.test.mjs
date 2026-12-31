import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../',import.meta.url));
const options = { cwd, encoding:'utf8', timeout:30000 };
const docs = ['README.md','README.zh.md','SPEC.md','SPEC.zh.md','docs/security-model.md',
  'examples/host-orchestrator.md','examples/agent-handoff.md','examples/local-runtime-control.md'];
const assets = ['bin/trellis.mjs','src/core/console-view.mjs','skills/trellis/SKILL.md','examples/verify-handoff.mjs',
  ...['index.html','style.css','app.mjs','view.mjs','server.mjs','snapshot.mjs'].map(f => 'src/console/' + f),
  ...['control','plan','run','coordinator','process','messages','observations','codex','dsh'].map(f => 'src/runtime/' + f + '.mjs')];

function checkFiles(files) {
  for (const file of [...docs,...assets]) assert.ok(files.has(file), 'missing ' + file);
  for (const file of files) assert.doesNotMatch(file,/(^|[/])([.]trellis|[.]scratch|[.]agents|[.]git|test|node_modules)([/]|$)|[.]log$|run-[a-f0-9]{16}[.]json$/);
}

test('npm ships the local clients and contracts without private boards or runtime dependencies', async () => {
  const pkg = JSON.parse(await readFile(path.join(cwd,'package.json'),'utf8'));
  for (const key of ['dependencies','optionalDependencies','peerDependencies']) assert.deepEqual(pkg[key] ?? {},{});
  const args = ['pack','--dry-run','--json','--offline','--ignore-scripts'];
  const out = process.platform === 'win32'
    ? execFileSync(process.execPath,[process.env.npm_execpath ?? path.join(path.dirname(process.execPath),'node_modules/npm/bin/npm-cli.js'),...args],options)
    : execFileSync('npm',args,options);
  const [pack] = JSON.parse(out);
  const files = new Set(pack.files.map(f => f.path));
  checkFiles(files);
  for (const leak of ['.trellis/tmp/runtime/run-0123456789abcdef.json','.scratch/notes.md','src/.agents/local']) {
    assert.throws(() => checkFiles(new Set([...files,leak])),assert.AssertionError);
  }
  files.delete('src/console/index.html');
  assert.throws(() => checkFiles(files),/missing src[/]console[/]index.html/);
});

test('init installs the preview and authorization rules for local dispatch', async t => {
  const dir = await mkdtemp(path.join(tmpdir(),'trellis-delivery-'));
  t.after(() => rm(dir,{ recursive:true, force:true }));
  execFileSync(process.execPath,['bin/trellis.mjs','init',dir,'--empty-tasks'],options);
  const skill = await readFile(path.join(dir,'.agents/skills/trellis/SKILL.md'),'utf8');
  assert.ok(!/never spawns an agent|has no execution engine/i.test(skill),'installed skill denies host dispatch');
  const text = skill.replace(/\s+/g,' ');
  assert.match(text,/trellis run.{0,80}preview.{0,80}--assign/i);
  assert.match(text,/explicit operator approval.{0,120}--authorize <confirmation>/i);
});

for (const file of ['README.md','README.zh.md','examples/host-orchestrator.md']) {
  test(file + ' distinguishes runtime observations from the third handoff review', async () => {
    const text = (await readFile(path.join(cwd,file),'utf8')).replace(/\s+/g,' ');
    assert.ok(!/real two-model handoff remains unverified|真实双模型交接尚未验收|[*][*]Unverified[.][*][*]/i.test(text),
      'stale handoff verdict in ' + file);
    for (const term of ['--authorize','verified: false','RP-026','gpt-6.3-astra','hy4-flash','27.634','138']) {
      assert.ok(text.includes(term),file + ' missing ' + term);
    }
    assert.match(text,/final step|末步/i);
    assert.match(text,/27 (?:steps|步).{0,50}(?:unknown|未知)/i);
  });
}

test('help and both language editions describe local Console controls and explicit authorization', async () => {
  const help = cmd => execFileSync(process.execPath,['bin/trellis.mjs',cmd,'--help'],options);
  const ui = help('ui');
  assert.doesNotMatch(ui,/read-only Trellis Console/i);
  assert.match(ui,/Local.*Console.*preview.*authoriz.*start.*pause.*cancel[\s\S]*--port/i);
  assert.match(help('run'),/Preview[\s\S]*--assign[\s\S]*--authorize/);
  for (const file of docs.slice(0,4)) {
    const body = await readFile(path.join(cwd,file),'utf8');
    assert.match(body,/(?:trellis ui|bin\/trellis\.mjs ui)/,file + ' missing UI command');
    assert.match(body,/(?:trellis run|bin\/trellis\.mjs run)/,file + ' missing run command');
    for (const term of ['127.0.0.1','--authorize','configured','verified']) {
      assert.ok(body.includes(term),file + ' missing ' + term);
    }
    if (file.startsWith('SPEC')) {
      for (const term of ['/api/v1/control/', 'POST', 'X-Trellis-Console-CSRF', 'preview', 'start', 'pause', 'cancel']) {
        assert.ok(body.includes(term),file + ' missing ' + term);
      }
    } else {
      assert.match(body, /Runtime control|Runtime 控制/);
      assert.match(body, /one-use|一次性/);
      assert.match(body, /pause|暂停/);
      assert.match(body, /cancel|取消/);
    }
    assert.doesNotMatch(body,/no scheduler|没有调度器|没有看板/);
  }
});
