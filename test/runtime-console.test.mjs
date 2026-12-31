import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { createRuntimeControl } from '../src/runtime/control.mjs';
import { chmod, mkdir, readFile, symlink, unlink, access } from 'node:fs/promises';
import { cleanup, makeProject, write } from './helpers.mjs';
import { approveGate } from '../src/core/mutations.mjs';
import { startConsole } from '../src/console/server.mjs';
import { snapshot } from '../src/console/snapshot.mjs';
import { readObservations } from '../src/runtime/observations.mjs';
import { runtimeRows } from '../src/console/view.mjs';

test('observations expire separately from leases, reject rollback, unknown versions, links and unsafe fields', async t => {
  const root = await makeProject();
  t.after(() => cleanup(root));
  const dir = '.trellis/tmp/runtime';
  await mkdir(path.join(root,dir), {recursive:true});
  const runId = 'run-0123456789abcdef';
  const file = dir + '/' + runId + '.json';
  const now = Date.now();
  const record = { version:1, runId, sequence:2, observedAt:now, expiresAt:now+8000, attempts:[{
    attemptId:'attempt-0123456789abcdef', taskId:'T-001', host:'dsh', phase:'running', actor:'private-sentinel',
    modelStatus:'requested', verified:true, session:root, code:null, startedAt:now, deadline:now+10000
  }] };
  const save = changes => write(root,file,JSON.stringify({...record,...changes}));
  await save({});
  const data = await snapshot(root);
  assert.equal(data.attempts.length,1);
  assert.doesNotMatch(JSON.stringify(data.attempts), /private-sentinel|verified":true|session|actor/);
  assert.ok(!JSON.stringify(data.attempts).includes(root));
  assert.equal(runtimeRows(data.attempts,'T-001',now)[0].phase,'running');
  assert.equal(runtimeRows(data.attempts,'T-001',now+8000).length,0);
  assert.deepEqual(await readObservations(root,now+8000),[]);
  for (const changes of [{sequence:1},{version:2},{expiresAt:now+9000},{attempts:[{...record.attempts[0],phase:'private-sentinel'}]}, {junk:'x'.repeat(70000)}]) {
    await save(changes);
    assert.deepEqual(await readObservations(root,now),[]);
  }
  await unlink(path.join(root,file));
  await write(root,'spoof',JSON.stringify({...record,sequence:3}));
  if (process.platform !== 'win32') await symlink(path.join(root,'spoof'),path.join(root,file));
  assert.deepEqual(await readObservations(root,now),[]);
});

test('a rejected launch cannot claim a start or record the OS account or arbitrary input', async t => {
  const root = await makeProject('generic');
  t.after(() => cleanup(root));
  for (const [id,role] of ['human','architect','architect','human','coordinator'].entries()) {
    await approveGate(root,'G' + id,{by:role + ':fixture'});
  }
  t.mock.method(os,'userInfo',() => ({username:'private-account-sentinel'}));
  const oldPath = process.env.PATH;
  process.env.PATH = root; // No host executable. Never resolve a real DSH.
  t.after(() => { process.env.PATH = oldPath; });
  const control = createRuntimeControl(root);
  const {confirmation} = await control.request('preview',{assign:'T-001:dsh:configured'});
  await assert.rejects(control.request('pause',{runId:'private-input-sentinel'}));
  const start = await control.request('start',{confirmation}).catch(() => null);
  const log = await readFile(path.join(root,'.trellis/audit.jsonl'),'utf8');
  const entries = log.trim().split('\n').map(JSON.parse).filter(e => e.action.startsWith('runtime.control.'));
  assert.equal(entries.at(-1).detail.outcome,'refused');
  assert.equal(start,null);
  assert.equal(control.status().phase,'failed');
  assert.ok(entries.every(e => e.actor === 'operator:local'));
  assert.ok(!log.includes('private-account-sentinel') && !log.includes('private-input-sentinel') && !log.includes(confirmation));
});

test('local Runtime controls share one-use run authorization and audit scoped outcomes', { timeout:20000 }, async t => {
  if (process.platform === 'win32') return t.skip('Unix shebang fixture');
  const root = await makeProject('generic');
  t.after(() => cleanup(root));
  for (const [id,role] of ['human','architect','architect','human','coordinator'].entries()) {
    await approveGate(root,'G' + id,{by:role + ':fixture'});
  }
  const marker = path.join(root,'host-started');
  const cli = path.resolve('bin/trellis.mjs');
  const worker = [
    'const fs=require("node:fs");',
    'fs.writeFileSync(' + JSON.stringify(marker) + ',"started");',
    'const input=JSON.parse(fs.readFileSync(0,"utf8"));',
    'const send=event=>console.log(JSON.stringify({sessionId:"session-12345678-1234-1234-1234-123456789abc",...event}));',
    'send({type:"session"});',
    'const call=args=>require("node:child_process").execFileSync(process.execPath,[' + JSON.stringify(cli) + ',"task",...args,"--by",input.actor]);',
    'call(["start",input.taskId]);',
    'call(["finish","--clear","--run","echo control","--report","local control report"]);',
    'send({type:"final",reason:{kind:"completed"},text:JSON.stringify({kind:"result"})});'
  ].join('\n');
  await write(root,'dsh','#!' + process.execPath + '\n' + worker);
  await chmod(path.join(root,'dsh'),0o700);
  const oldPath = process.env.PATH;
  process.env.PATH = root;
  t.after(() => { process.env.PATH = oldPath; });
  const {server,url} = await startConsole({root});
  t.after(() => new Promise(resolve => server.close(resolve)));
  const session = await fetch(url + '/api/v1/control/session',{headers:{'x-trellis-console':'1'}});
  const {csrfNonce:initial} = await session.json();
  const post = async (action,payload,nonce,headers={}) => {
    const response = await fetch(url + '/api/v1/control/' + action,{method:'POST',headers:{
      origin:url,'content-type':'application/json','x-trellis-console':'1','x-trellis-console-csrf':nonce,...headers
    },body:JSON.stringify(payload)});
    const data = await response.json();
    return {response,data,next:response.headers.get('x-trellis-console-csrf')};
  };
  const wrongHost = await new Promise((resolve,reject) => {
    const request = http.request({hostname:'127.0.0.1',port:Number(new URL(url).port),path:'/api/v1/control/status',headers:{host:'127.0.0.1:1','x-trellis-console':'1'}},response => {
      response.resume(); response.on('end',() => resolve(response.statusCode));
    });
    request.on('error',reject); request.end();
  });
  assert.equal(wrongHost,403);
  const crossOrigin = await post('preview',{assign:'T-001:dsh:configured'},initial,{origin:'http://attacker.invalid'});
  assert.equal(crossOrigin.response.status,403);
  const invalidNonce = await post('preview',{assign:'T-001:dsh:configured'},'invalid');
  assert.equal(invalidNonce.response.status,403);
  await assert.rejects(access(marker));
  const preview = await post('preview',{assign:'T-001:dsh:configured'},initial);
  assert.equal(preview.response.status,200,JSON.stringify(preview.data));
  assert.equal(preview.data.phase,'preview');
  assert.ok(preview.data.confirmation);
  await assert.rejects(access(marker));
  const replay = await post('start',{confirmation:preview.data.confirmation},initial);
  assert.equal(replay.response.status,403);
  await assert.rejects(access(marker));
  const started = await post('start',{confirmation:preview.data.confirmation},preview.next);
  assert.equal(started.response.status,200,JSON.stringify(started.data));
  assert.equal(started.data.phase,'running');
  let status;
  for (let i=0;i<100;i+=1) {
    const response = await fetch(url + '/api/v1/control/status',{headers:{'x-trellis-console':'1'}});
    status = await response.json();
    if (['completed','failed','canceled','waiting'].includes(status.phase)) break;
    await new Promise(resolve => setTimeout(resolve,50));
  }
  assert.equal(status.phase,'completed',JSON.stringify(status));
  await access(marker);
  const stalePause = await post('pause',{runId:status.runId},started.next);
  assert.equal(stalePause.response.status,403);
  const staleCancel = await post('cancel',{runId:status.runId},stalePause.next);
  assert.equal(staleCancel.response.status,403);
  const audit = (await readFile(path.join(root,'.trellis/audit.jsonl'),'utf8')).split('\n').filter(Boolean).map(JSON.parse);
  const controls = audit.filter(item => item.action.startsWith('runtime.control.'));
  assert.ok(controls.some(item => item.action === 'runtime.control.preview' && item.detail.outcome === 'previewed'));
  assert.ok(controls.some(item => item.action === 'runtime.control.start' && item.detail.outcome === 'started'));
  assert.ok(controls.some(item => item.action === 'runtime.control.preview' && item.detail.outcome === 'refused'));
  assert.ok(controls.every(item => item.actor.startsWith('operator:') && item.detail.scope?.every(row => Array.isArray(row.scope))),JSON.stringify(controls));
});

test('preview cannot replace an active or pausing local run', { timeout:10000 }, async t => {
  const root = await makeProject('generic');
  t.after(() => cleanup(root));
  for (const [id,role] of ['human','architect','architect','human','coordinator'].entries()) {
    await approveGate(root,'G' + id,{by:role + ':fixture'});
  }
  const worker = [
    'process.on("SIGTERM",() => {});',
    'process.stdout.write(JSON.stringify({type:"session",sessionId:"session-12345678-1234-1234-1234-123456789abc"})+"\n");',
    'setInterval(() => {},1000);'
  ].join('\n');
  await write(root,'dsh','#!' + process.execPath + '\n' + worker);
  await chmod(path.join(root,'dsh'),0o700);
  const oldPath = process.env.PATH;
  process.env.PATH = root;
  t.after(() => { process.env.PATH = oldPath; });
  const control = createRuntimeControl(root);
  const assignment = {assign:'T-001:dsh:configured'};
  const preview = await control.request('preview',assignment);
  const started = await control.request('start',{confirmation:preview.confirmation});
  assert.equal(started.phase,'running');
  await assert.rejects(control.request('preview',assignment),/Runtime unavailable/);
  assert.equal(control.status().phase,'running');
  assert.equal(control.status().runId,started.runId);
  const pausing = control.request('pause',{runId:started.runId});
  assert.equal(control.status().phase,'pausing');
  const previewWhilePausing = assert.rejects(control.request('preview',assignment),/Runtime unavailable/);
  const canceling = control.request('cancel',{runId:started.runId});
  assert.equal(control.status().phase,'canceling');
  const previewWhileCanceling = assert.rejects(control.request('preview',assignment),/Runtime unavailable/);
  await pausing;
  await canceling;
  await Promise.all([previewWhilePausing,previewWhileCanceling]);
  for (let attempt=0;attempt<100 && ['canceling','running','pausing'].includes(control.status().phase);attempt+=1) {
    await new Promise(resolve => setTimeout(resolve,20));
  }
  assert.ok(!['canceling','running','pausing'].includes(control.status().phase),'fake host must be confirmed stopped');
});
