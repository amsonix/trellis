import { test as nodeTest } from 'node:test';
import assert from 'node:assert/strict';
import { spawn,execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { mkdtemp,mkdir,writeFile,rm,chmod,readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixture } from '../../src/remote/cluster/fixture.mjs';
import { configuration } from '../../src/remote/deployment/config.mjs';
import { initializeCenter,startCenter } from '../../src/remote/deployment/center.mjs';
import { runWorker } from '../../src/remote/deployment/client.mjs';
import https from 'node:https';

const entry = fileURLToPath(new URL('../../examples/remote-deployment/main.mjs',import.meta.url));
const supported = ['darwin','linux'].includes(process.platform);
const test = supported ? nodeTest : nodeTest.skip;
const run = (...args) => JSON.parse(execFileSync(process.execPath,[entry,...args],{ encoding:'utf8',timeout:30000,stdio:'pipe' }));
const denied = (...args) => assert.throws(() => run(...args),err => err.status === 1 && err.stderr === '' &&
  err.stdout.trim() === '{"ok":false,"error":"REFUSED"}');

if (!supported) nodeTest('deployment refuses platforms without the POSIX permission checks',() => {
  denied('check',entry);
});

async function setup(t) {
  const base = await mkdtemp(join(tmpdir(),'trellis-deploy-'));
  t.after(async () => {
    try { await t.center?.close(); }
    finally { await rm(base,{ recursive:true,force:true }); }
  });
  const { peers,pins } = await fixture(base);
  const folder = async name => { const dir = join(base,name); await mkdir(dir,{ mode:0o700 }); return dir; };
  const config = {};
  for (const [id,peer] of Object.entries(peers)) {
    const keys = await folder(id+'-keys');
    for (const [type,value] of Object.entries(peer)) await writeFile(join(keys,type+'.pem'),value,{ mode:0o600 });
    config[id] = { version:1,projectId:'demo-lan',host:'127.0.0.1',port:0,data:await folder(id+'-data'),keys,
      ...(id === 'center' ? { role:'center',anchor:await folder('external') } : { role:'worker',workerId:id }) };
  }
  async function save(id,patch = {}) {
    const file = join(base,id+'.json');
    await writeFile(file,JSON.stringify({ ...config[id],...patch }),{ mode:0o600 });
    return file;
  }
  return { pins,config,save };
}

async function start(t,file) {
  const child = spawn(process.execPath,[entry,'center',file],{ stdio:'pipe' });
  const closed = once(child,'close');
  t.after(async () => { if (child.exitCode === null) child.kill(); await closed; });
  const lines = createInterface({ input:child.stdout })[Symbol.asyncIterator]();
  async function read() {
    const line = await lines.next();
    assert.equal(line.done,false);
    return JSON.parse(line.value);
  }
  const ready = await read();
  assert.ok(ready.ok && ready.port > 0);
  return { port:ready.port,async command(cmd) { child.stdin.write(cmd+'\n'); return read(); },
    async close() { child.stdin.end(); assert.equal((await closed)[0],0); } };
}

test('deployment rejects incompatible versions, public binds, shared storage and exposed keys',async t => {
  const { config,save } = await setup(t);
  for (const patch of [{ version:2 },{ host:'0.0.0.0' },{ host:'8.8.8.8' },{ anchor:config.center.data },
    { keys:config.alpha.keys },{ projectId:'../other' },{ command:'arbitrary' }]) denied('check',await save('center',patch));
  const file = await save('center');
  const info = run('check',file);
  assert.equal(info.version,1);
  assert.ok(info.git && info.node && info.tls);
  assert.equal(info.fingerprint.length,95);
  denied('worker',file);
  await chmod(config.center.anchor,0o755);
  denied('check',file);
  await chmod(config.center.anchor,0o700);
  await chmod(join(config.center.keys,'key.pem'),0o644);
  denied('check',file);
});

test('separate processes enforce mTLS enrolment, single-task assignment, rotation, revocation and restart',{ timeout:90000 },async t => {
  const { config,save,pins } = await setup(t);
  const file = await save('center');
  assert.ok(run('init',file).ok);
  denied('init',file);
  const center = await start(t,file);
  const { command,port } = center;
  denied('center',file);
  const alpha = await save('alpha',{ port });
  denied('worker',alpha);
  assert.ok((await command('register alpha '+pins.alpha)).ok);
  assert.equal((await command('register other '+pins.alpha)).ok,false);
  denied('worker',alpha);
  assert.ok((await command('assign alpha T-001')).ok);
  denied('worker',await save('bravo',{ port,workerId:'alpha' }));
  denied('worker',await save('alpha',{ port,projectId:'other' }));
  const staged = run('worker',await save('alpha',{ port }));
  assert.equal(staged.state,'staged');
  assert.equal(staged.taskId,'T-001');
  assert.equal(run('receipt',alpha,staged.leaseId).state,'active');
  denied('worker',alpha);
  assert.equal((await command('rotate alpha '+pins.bravo)).ok,false);
  assert.equal((await command('accept '+staged.leaseId+' wrong verified-exit')).ok,false);
  assert.equal((await command('accept '+staged.leaseId+' '+staged.attemptId)).ok,false);
  const accept = 'accept '+staged.leaseId+' '+staged.attemptId+' verified-exit';
  const receipt = await command(accept);
  assert.ok(receipt.ok && receipt.board.reportId && receipt.board.evidenceIds.length === 1);
  assert.equal((await command(accept)).ok,false);
  assert.ok((await command('rotate alpha '+pins.bravo)).ok);
  assert.equal((await command('register old '+pins.alpha)).ok,false);
  await center.close();
  const resumed = await start(t,file);
  denied('receipt',await save('alpha',{ port:resumed.port }),staged.leaseId);
  assert.ok((await resumed.command('assign alpha T-002')).ok);
  denied('worker',await save('alpha',{ port:resumed.port }));
  const replacement = await save('bravo',{ port:resumed.port,workerId:'alpha' });
  assert.equal(run('receipt',replacement,staged.leaseId).state,'submitted');
  const attempt = run('worker',replacement);
  assert.equal(attempt.taskId,'T-002');
  assert.ok((await resumed.command('revoke alpha')).ok);
  assert.equal((await resumed.command('accept '+attempt.leaseId+' '+attempt.attemptId+' verified-exit')).ok,false);
  assert.equal((await resumed.command('assign alpha T-003')).ok,false);
  denied('worker',replacement);
  const state = JSON.parse(await readFile(join(config.center.data,'board/.trellis/remote/scheduler.json'),'utf8'));
  assert.equal(state.leases[attempt.leaseId].state,'frozen');
  assert.equal(state.leases[staged.leaseId].state,'submitted');
  assert.doesNotMatch(JSON.stringify(state),/Bearer |BEGIN PRIVATE KEY/);
  await resumed.close();
});

test('restart fences an unconfirmed attempt until revocation and independent operator release',async t => {
  const { save,pins } = await setup(t);
  const config = await configuration(await save('center'));
  await initializeCenter(config);
  const first = t.center = await startCenter(config);
  await first.command('register alpha '+pins.alpha);
  await first.command('register bravo '+pins.bravo);
  await first.command('assign alpha T-001');
  const job = await runWorker(await configuration(await save('alpha',{ port:first.port })));
  await first.close();
  t.center = null;
  const resumed = t.center = await startCenter(config);
  assert.deepEqual(resumed.outstanding,[job.leaseId]);
  const binding = job.leaseId+' '+job.attemptId+' verified-exit';
  await assert.rejects(resumed.command('accept '+binding));
  await assert.rejects(resumed.command('assign bravo T-001'));
  await assert.rejects(resumed.command('release '+binding));
  await resumed.command('revoke alpha');
  await assert.rejects(resumed.command('release '+job.leaseId+' '+job.attemptId));
  await resumed.command('release '+binding);
  await resumed.command('assign bravo T-001');
  const replacement = await runWorker(await configuration(await save('bravo',{ port:resumed.port })));
  assert.notEqual(replacement.leaseId,job.leaseId);
  await assert.rejects(resumed.command('accept '+binding));
  assert.equal((await resumed.command('accept '+replacement.leaseId+' '+replacement.attemptId+' verified-exit')).state,'submitted');
});

test('two Workers use distinct pinned identities, stage concurrently and read only their own receipts',async t => {
  const { save,pins } = await setup(t);
  const config = await configuration(await save('center'));
  await initializeCenter(config);
  const center = await startCenter(config);
  t.center = center;
  const { port,command } = center;
  const a = await configuration(await save('alpha',{ port }));
  const b = await configuration(await save('bravo',{ port }));
  await command('register alpha '+pins.alpha);
  await command('register bravo '+pins.bravo);
  await assert.rejects(command('assign alpha T-003'));
  await command('assign alpha T-001');
  await assert.rejects(command('assign bravo T-001'));
  await command('assign bravo T-002');
  const [first,second] = await Promise.all([runWorker(a),runWorker(b)]);
  const { attempts } = await command('status');
  assert.equal(attempts.length,2);
  assert.ok(attempts.every(l => l.staged && l.state === 'active' && !l.board));
  for (const l of [first,second]) await command('accept '+l.leaseId+' '+l.attemptId+' verified-exit');
  await assert.rejects(runWorker(a,second.leaseId));
  const result = await runWorker(a,first.leaseId);
  assert.equal(result.state,'submitted');
  assert.ok(result.board.reportId && result.board.evidenceIds.length === 1);
});

test('live API denies other versions, unrecognized actions and stale or transferred authorizations',async t => {
  const { save,pins } = await setup(t);
  const config = await configuration(await save('center'));
  await initializeCenter(config);
  const center = await startCenter(config);
  t.center = center;
  const { port,command } = center;
  const a = await configuration(await save('alpha',{ port }));
  const b = await configuration(await save('bravo',{ port }));
  await command('register alpha '+pins.alpha);
  await command('assign alpha T-001');
  const post = (client,path,token) => new Promise((resolve,reject) => {
    const req = https.request({ ...client.tls,host:client.host,port,path,agent:false,method:'POST',
      headers:{ 'content-type':'application/json',...(token ? { authorization:'Bearer '+token } : {}) }
    },res => {
      let data = '';
      res.on('data',part => { data += part; });
      res.on('end',() => resolve({ status:res.statusCode,body:JSON.parse(data) }));
    });
    req.on('error',reject);
    req.end(JSON.stringify({ workerId:'alpha' }));
  });
  for (const path of ['/v2/demo-lan/session','/v1/other/session','/v1/demo-lan/accept','/v1/demo-lan/register']) {
    assert.equal((await post(a,path)).status,403);
  }
  const { body:{ token } } = await post(a,'/v1/demo-lan/session');
  assert.ok(token);
  assert.equal((await post(b,'/v1/demo-lan/claim',token)).status,403);
  await command('rotate alpha '+pins.bravo);
  assert.equal((await post(a,'/v1/demo-lan/claim',token)).status,403);
  assert.equal((await command('status')).attempts.length,0);
});
