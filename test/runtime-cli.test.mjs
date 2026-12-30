import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { chmod, access, readFile, realpath } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cleanup, makeProject, write, replace } from './helpers.mjs';
import { approveGate } from '../src/core/mutations.mjs';
import { leaseStatus } from '../src/core/lease.mjs';

const cli = path.resolve('bin/trellis.mjs');
async function invoke(root, ...args) {
  const env = { PATH:root, SystemRoot:process.env.SystemRoot, USER:'fixture-user', PRIVATE_KEY:'private-sentinel' };
  const result = await promisify(execFile)(process.execPath, [cli,'run','--dir',root,'--json',...args], { env }).catch(e => e);
  assert.ok(!result.stdout.includes(root));
  assert.doesNotMatch(result.stdout + result.stderr, /private-sentinel|fixture-user|session-12345678/);
  return JSON.parse(result.stdout || result.stderr);
}
const assign = ['--assign','T-001:dsh:configured'];
async function fixture(t) {
  const root = await makeProject('generic');
  t.after(() => cleanup(root));
  for (const [id,role] of ['human','architect','architect','human','coordinator'].entries()) {
    await approveGate(root,'G' + id,{by:role + ':fixture'});
  }
  return root;
}

test('run previews without launching and rejects misbound authorization or invalid inputs', async t => {
  const root = await fixture(t);
  const first = await invoke(root);
  assert.equal(first.data.phase,'preview');
  assert.deepEqual(first.data.candidates,['T-001']);
  const { data } = await invoke(root,...assign);
  assert.ok(data.confirmation);
  for (const args of [['--assign','T-001:dsh:fake'],['--assign','T-001:custom:fake'], ['--max-rounds','0'],
    ['--authorize','true'],['--interactive=false'],['--dir',''],['--json=false'],[...assign,'--authorize',data.confirmation,'--timeout-ms','3333']]) {
    assert.equal((await invoke(root,...args)).ok,false);
  }
  await replace(root,'.trellis/docs/TASKS.md','Bootstrap','Changed');
  assert.equal((await invoke(root,...assign,'--authorize',data.confirmation)).ok,false);
  await assert.rejects(access(path.join(root,'.trellis/tmp/runtime')));
  assert.deepEqual(await leaseStatus(root),[]);
});

test('an isolated fake DSH starts only after confirmation and the worker owns its report and evidence', async t => {
  const root = await fixture(t);
  // Only this fixture directory is on PATH. No fallback to a local host or its credentials.
  const worker = [
    'const fs = require("node:fs");',
    'const input = JSON.parse(fs.readFileSync(0,"utf8"));',
    'const sessionId = "session-12345678-1234-1234-1234-123456789abc";',
    'const send = event => console.log(JSON.stringify({sessionId,...event}));',
    'send({type:"session"});',
    'const call = args => require("node:child_process").execFileSync(process.execPath,[' + JSON.stringify(cli) + ',"task",...args,"--by",input.actor]);',
    'call(["start",input.taskId]);',
    'call(["finish","--clear","--run","echo offline","--report","offline report"]);',
    'send({type:"final",reason:{kind:"completed"},text:JSON.stringify({kind:"result"})});'
  ].join('\n');
  await write(root,'dsh','#!' + process.execPath + '\n' + worker);
  await chmod(path.join(root,'dsh'),0o700);
  const preview = await invoke(root,...assign);
  assert.equal(preview.data.phase,'preview');
  assert.deepEqual(await leaseStatus(root),[]);
  if (process.platform === 'win32') return; // No Unix shebang transport.
  const result = await invoke(root,...assign,'--authorize',preview.data.confirmation);
  assert.equal(result.data?.phase,'completed',JSON.stringify(result));
  const [attempt] = result.data.attempts;
  assert.equal(attempt.reportId,'RP-001');
  assert.equal(attempt.verified,false);
  assert.equal(attempt.evidenceIds.length,1);
  assert.deepEqual(await leaseStatus(root),[]);
  assert.match(await readFile(path.join(root,'.trellis/docs/TASKS.md'),'utf8'),/\| done \|/);
  const raw = await readFile(path.join(root,'.trellis/sessions.json'),'utf8');
  const pointer = JSON.parse(raw).sessions[attempt.attemptId];
  assert.equal(pointer.taskId,'T-001');
  assert.equal(raw.includes(path.basename(await realpath(root))),false,'session pointer exposes the workspace root');
  assert.doesNotMatch(raw,/private-sentinel|fixture-user|session-12345678/);
});

test('run refuses a board needing legacy migration without archiving anything', async t => {
  const root = await fixture(t);
  for (const [name,items] of [['leases.json',[{state:'released'}]],['evidence.json',[]]]) {
    const file = '.trellis/' + name;
    const body = JSON.stringify({items});
    await write(root,file,body);
    assert.equal((await invoke(root)).ok,false);
    assert.equal(await readFile(path.join(root,file),'utf8'),body);
    await write(root,file,JSON.stringify({items:[]}));
  }
});

test('Codex catalog IDs may have one routing prefix and the confirmation binds that route', async t => {
  const root = await fixture(t);
  const route = name => ['--assign','T-001:codex:' + name];
  const model = 'auto/gpt-6.3-astra';
  const preview = await invoke(root,...route(model));
  assert.equal(preview.ok,true);
  assert.equal(preview.data.assignments[0].requested,model);
  assert.ok(preview.data.confirmation);
  const switched = await invoke(root,...route('other/gpt-6.3-astra'),'--authorize',preview.data.confirmation);
  assert.equal(switched.error.code,'USAGE');
  for (const value of ['../model','/model','a//b','a/b/c','route/..','sk-secret/model','route/sk-secret','auto/-flag','auto/'+'x'.repeat(96)]) {
    assert.equal((await invoke(root,...route(value))).error.code,'USAGE');
  }
  await assert.rejects(access(path.join(root,'.trellis/tmp/runtime')));
});
