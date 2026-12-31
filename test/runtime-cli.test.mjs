import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { chmod, access, readFile, realpath, readdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cleanup, makeProject, write, replace, appendTask } from './helpers.mjs';
import { approveGate, startTask } from '../src/core/mutations.mjs';
import { acquireLease, leaseStatus } from '../src/core/lease.mjs';
import { runCommand } from '../src/runtime/run.mjs';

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
  await access(path.join(root,'.trellis/tmp/runtime/authorizations'));
  assert.deepEqual((await readdir(path.join(root,'.trellis/tmp/runtime/authorizations'))).filter(name => name.endsWith('.pending')).length > 0, true);
  assert.deepEqual(await leaseStatus(root),[]);
});

test('an unapproved Gate cannot be authorized through the CLI', async t => {
  const root = await makeProject('generic');
  t.after(() => cleanup(root));
  const started = path.join(root,'host-started');
  await write(root,'dsh','#!' + process.execPath + '\nrequire("node:fs").writeFileSync(' + JSON.stringify(started) + ', "started");\n');
  await chmod(path.join(root,'dsh'),0o700);
  const result = await invoke(root,...assign);
  assert.equal(result.ok,false);
  await assert.rejects(access(started),'a blocked Gate must not launch a host');
  assert.deepEqual(await leaseStatus(root),[]);
});

test('a plan outside the exact next candidate snapshot is rejected before host start', async t => {
  const root = await fixture(t);
  await appendTask(root,'| T-002 | M0 | Blocked | executor | blocked | T-001 | Blocked by first task | node check.mjs blocked ok | todo | medium | 2026-01-01 | - | ROADMAP#M0/exit-1,PROJECT#AC-1 |');
  const started = path.join(root,'host-started');
  await write(root,'dsh','#!' + process.execPath + '\nrequire("node:fs").writeFileSync(' + JSON.stringify(started) + ', "started");\n');
  await chmod(path.join(root,'dsh'),0o700);
  const result = await invoke(root,'--assign','T-002:dsh:configured');
  assert.equal(result.ok,false);
  assert.equal(result.error.code,'USAGE');
  await assert.rejects(access(started));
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

test('authorized CLI success and replay after completion each write one redacted audit', async t => {
  const root = await fixture(t);
  const started = path.join(root,'host-started');
  const worker = [
    'const fs = require("node:fs");',
    'fs.appendFileSync(' + JSON.stringify(started) + ',"start");',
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
  const before = await readFile(path.join(root,'.trellis/audit.jsonl'),'utf8').catch(()=>'');
  assert.equal(before.includes('runtime.cli.start'),false,'preview must not mutate the audit');
  const args = [...assign,'--authorize',preview.data.confirmation];
  const result = await invoke(root,...args);
  assert.equal(result.data.phase,'completed',JSON.stringify(result));
  const replay = await invoke(root,...args);
  assert.equal(replay.error.code,'USAGE');
  assert.equal(await readFile(started,'utf8'),'start','replay must not launch a second host');
  const audit = (await readFile(path.join(root,'.trellis/audit.jsonl'),'utf8')).split('\n').filter(Boolean).map(JSON.parse);
  const starts = audit.filter(row=>row.action==='runtime.cli.start');
  assert.deepEqual(starts.map(row=>row.detail.outcome),['completed','refused']);
  const [entry, refusal] = starts;
  assert.equal(entry.actor,'operator:local');
  assert.equal(entry.detail.outcome,'completed');
  assert.equal(entry.detail.planDigest,preview.data.planDigest);
  assert.equal(entry.detail.assignments[0].taskId,'T-001');
  assert.ok(entry.detail.assignments[0].writeDomains.includes('src'));
  assert.equal(entry.detail.assignments[0].host,'dsh');
  assert.equal(entry.detail.assignments[0].requested,'configured');
  assert.equal(entry.detail.timeoutMs,120000);
  assert.equal(refusal.actor,'operator:local');
  assert.equal(refusal.detail.runId,null);
  assert.deepEqual(refusal.detail.assignments,entry.detail.assignments);
  assert.deepEqual(refusal.detail.candidates,[]);
  assert.match(refusal.detail.planDigest,/^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(starts).includes(root));
  assert.ok(!JSON.stringify(starts).includes(preview.data.confirmation));
  assert.doesNotMatch(JSON.stringify(starts),/private-sentinel|fixture-user|session-12345678/);
});

test('authorized CLI refusal audits the plan without launching the fake host', async t => {
  const root = await fixture(t);
  const started = path.join(root,'host-started');
  await write(root,'dsh','#!' + process.execPath + '\nrequire("node:fs").writeFileSync(' + JSON.stringify(started) + ',"started");\n');
  await chmod(path.join(root,'dsh'),0o700);
  const preview = await invoke(root,...assign);
  const refused = await invoke(root,...assign,'--authorize','0'.repeat(64));
  assert.equal(refused.ok,false);
  await assert.rejects(access(started));
  const audit = (await readFile(path.join(root,'.trellis/audit.jsonl'),'utf8')).split('\n').filter(Boolean).map(JSON.parse);
  const entry = audit.find(row=>row.action==='runtime.cli.start');
  assert.ok(entry,'refused authorized CLI run is audited');
  assert.equal(entry.detail.outcome,'refused');
  assert.equal(entry.detail.planDigest,preview.data.planDigest);
  assert.ok(!JSON.stringify(entry).includes('0'.repeat(64)));
  assert.equal(audit.filter(row=>row.action==='runtime.cli.start').length,1);
});

test('authorized CLI audits claimed targets and omits invalid assignment input', async t => {
  const root = await fixture(t);
  const started = path.join(root,'host-started');
  await write(root,'dsh','#!' + process.execPath + '\nrequire("node:fs").writeFileSync(' + JSON.stringify(started) + ',"started");\n');
  await chmod(path.join(root,'dsh'),0o700);
  const { data } = await invoke(root,...assign);
  await startTask(root,'T-001',{by:'executor:other'});
  for (const args of [assign,['--assign','T-001:codex:sk-secret-input']]) {
    assert.equal((await invoke(root,...args,'--authorize',data.confirmation)).error.code,'USAGE');
  }
  await assert.rejects(access(started));
  const audit = await readFile(path.join(root,'.trellis/audit.jsonl'),'utf8');
  const starts = audit.split('\n').filter(Boolean).map(JSON.parse).filter(row=>row.action==='runtime.cli.start');
  assert.deepEqual(starts.map(row=>row.detail.outcome),['refused','refused']);
  assert.equal(starts[0].detail.assignments[0].taskId,'T-001');
  assert.deepEqual(starts[1].detail.assignments,[]);
  assert.ok(!audit.includes(data.confirmation));
  assert.ok(!audit.includes('sk-secret-input'));
});

test('runtime control execution path leaves its CLI audit to the Console', async t => {
  const root = await fixture(t);
  await assert.rejects(runCommand(root,{assign:'T-001:dsh:configured',authorize:'0'.repeat(64)},{onControl(){}}));
  const audit = (await readFile(path.join(root,'.trellis/audit.jsonl'),'utf8').catch(()=>'')).split('\n').filter(Boolean).map(JSON.parse);
  assert.equal(audit.some(row=>row.action==='runtime.cli.start'),false);
});

test('authorized plan outside next candidates is refused before host launch', async t => {
  const root = await fixture(t);
  const started = path.join(root,'host-started');
  await write(root,'dsh','#!' + process.execPath + '\nrequire("node:fs").writeFileSync(' + JSON.stringify(started) + ',"started");\n');
  await chmod(path.join(root,'dsh'),0o700);
  await appendTask(root,'| T-002 | M0 | Extra one | executor | other | - | Extra | echo ok | todo | medium | 2026-01-01 | - | ROADMAP#M0/exit-1 |');
  await appendTask(root,'| T-003 | M0 | Extra two | executor | other-two | - | Extra | echo ok | todo | low | 2026-01-01 | - | ROADMAP#M0/exit-1 |');
  const preview = await invoke(root,...assign);
  assert.equal(preview.data.candidates.includes('T-003'),false);
  const refused = await invoke(root,'--assign','T-003:dsh:configured','--authorize',preview.data.confirmation);
  assert.equal(refused.ok,false);
  await assert.rejects(access(started));
  const audit = (await readFile(path.join(root,'.trellis/audit.jsonl'),'utf8')).split('\n').filter(Boolean).map(JSON.parse);
  const entry = audit.find(row=>row.action==='runtime.cli.start');
  assert.equal(entry.detail.outcome,'refused');
  assert.ok(entry.detail.planDigest);
  assert.equal(audit.filter(row=>row.action==='runtime.cli.start').length,1);
});

test('previewed plan losing its write-domain lease is refused before host launch', async t => {
  const root = await fixture(t);
  const started = path.join(root,'host-started');
  await write(root,'dsh','#!' + process.execPath + '\nrequire("node:fs").writeFileSync(' + JSON.stringify(started) + ',"started");\n');
  await chmod(path.join(root,'dsh'),0o700);
  const preview = await invoke(root,...assign);
  await acquireLease(root,{taskId:'T-002',actor:'executor:holder',domains:['src']});
  const refused = await invoke(root,...assign,'--authorize',preview.data.confirmation);
  assert.equal(refused.ok,false);
  assert.equal(refused.ok,false,JSON.stringify(refused));
  await assert.rejects(access(started));
  const audit = (await readFile(path.join(root,'.trellis/audit.jsonl'),'utf8')).split('\n').filter(Boolean).map(JSON.parse);
  const entry = audit.find(row=>row.action==='runtime.cli.start');
  assert.equal(entry.detail.outcome,'refused');
  assert.match(entry.detail.planDigest,/^[a-f0-9]{64}$/);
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
  await access(path.join(root,'.trellis/tmp/runtime/authorizations'));
});
