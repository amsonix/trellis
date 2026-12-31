import { test as nodeTest } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mkdtemp, mkdir, rm, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { initializeCenter,startCenter,startDemo } from '../src/remote/deployment/center.mjs';
import { fixture } from '../src/remote/cluster/fixture.mjs';
import { waitForJob } from '../src/remote/deployment/client.mjs';
import { configuration } from '../src/remote/deployment/config.mjs';

const test = process.getuid ? nodeTest : nodeTest.skip;
async function until(check) {
  for (let n=0;n<400;n++) {
    const value = await check();
    if (value) return value;
    await delay(50);
  }
  assert.fail('timed out');
}
const view = async center => (await fetch(center.url+'/api/v1/snapshot',{ headers:{'X-Trellis-Cluster':'1'} })).json();

test('no configuration: loopback panel, no TLS socket, three isolated jobs on the canonical sample board',async t => {
  const center = await startDemo();
  t.after(() => center.close());
  assert.equal(center.port,null);
  assert.equal(center.mode,'local');
  assert.deepEqual((await view(center)).workers,[{ workerId:'local',online:true,load:0,capacity:3,capabilities:['synthetic'] }]);
  for (const bad of ['assign remote T-001','register local x','assign auto T-004','revoke local','assign local T-001 extra']) {
    await assert.rejects(center.command(bad));
  }
  const rows = await Promise.all(['assign local T-001','assign auto T-002','assign local T-003'].map(center.command));
  assert.ok(rows.every(r => r.workerId === 'local'));
  await assert.rejects(center.command('assign auto T-001'));
  const tasks = await until(async () => {
    const { tasks } = await view(center);
    return tasks.length === 3 && tasks.every(row => row.status === 'done') && tasks;
  });
  assert.ok(tasks.every(row => row.workerId === 'local' && row.reportId && row.evidenceIds.length === 1));
  assert.equal(new Set(tasks.map(t => t.reportId)).size,3);
  assert.equal((await view(center)).workers[0].load,0);
});

async function setup(t,options={}) {
  const base = await mkdtemp(join(tmpdir(),'center-modes-'));
  t.after(async () => { try { await t.center?.close(); } finally { await rm(base,{recursive:true,force:true}); } });
  const folder = async name => { const file = join(base,name); await mkdir(file,{mode:0o700}); return file; };
  const { peers,pins } = await fixture(base);
  const data = await folder('state'),anchor = await folder('external');
  const keys = await folder('keys');
  for (const [k,value] of Object.entries(peers.center)) await writeFile(join(keys,k+'.pem'),value,{mode:0o600});
  const file = join(base,'config');
  const common = { projectId:'example',host:'127.0.0.1',port:0 };
  const config = { ...common,version:1,role:'center',data,anchor,keys,...options };
  const save = async patch => { await writeFile(file,JSON.stringify({...config,...patch}),{mode:0o600}); return configuration(file); };
  const valid = await save({});
  await initializeCenter(valid);
  const center = t.center = await startCenter(valid);
  const client = { ...common,port:center.port,tls:peers.alpha,workerId:'alpha',data:await folder('worker') };
  return { center,client,pins,save,config:valid };
}

for (const local of [true,false]) test('authenticated waiting worker and '+(local ? 'hybrid' : 'management only')+' placement',async t => {
  const { center,client,pins,save } = await setup(t,{ localWorker:{ enabled:local,maxConcurrency:1 } });
  assert.equal(center.mode,local ? 'hybrid' : 'remote');
  for (const patch of [{localWorker:{maxConcurrency:0}},{scheduler:{preferLocal:'false'}},{remoteWorkers:{arbitrary:true}}]) await assert.rejects(save(patch));
  for (const id of ['auto','remote','local']) await assert.rejects(center.command('register '+id+' '+pins.alpha));
  await center.command('register alpha '+pins.alpha);
  await assert.rejects(center.command('assign remote T-001'));
  if (!local) await assert.rejects(center.command('assign local T-001'));
  const job = waitForJob(client);
  await until(async () => (await view(center)).workers.some(w => w.workerId === 'alpha' && w.online));
  if (local) assert.equal((await center.command('assign auto T-001')).workerId,'local');
  assert.equal((await center.command('assign '+(local?'remote':'auto')+' T-002')).workerId,'alpha');
  const result = await job;
  assert.equal(result.state,'staged');
  assert.equal((await view(center)).tasks.find(t => t.taskId === 'T-002').status,'staged');
  await center.command('accept '+result.leaseId+' '+result.attemptId+' verified-exit');
  assert.ok((await view(center)).tasks.find(t => t.taskId === 'T-002').reportId);
});

test('failed local checkout never submits or silently retries, even after restarting',async t => {
  const { center,config } = await setup(t,{ remoteWorkers:{enabled:false} });
  const { git } = await import('../src/remote/cluster/sample.mjs');
  git(join(config.data,'board'),['commit','--allow-empty','-qm','different seed']);
  await center.command('assign local T-001');
  await until(async () => !(await view(center)).workers[0].online);
  await assert.rejects(center.command('assign auto T-001'));
  await center.close(); t.center = null;
  const state = JSON.parse(await readFile(join(config.data,'board/.trellis/remote/scheduler.json'),'utf8'));
  const [lease] = Object.values(state.leases);
  assert.ok(!lease.board);
  const next = t.center = await startCenter(config);
  assert.deepEqual(next.outstanding,[lease.leaseId]);
  await assert.rejects(next.command('assign local T-002'));
  await assert.rejects(next.command('accept '+lease.leaseId+' '+lease.attemptId+' verified-exit'));
});

test('project centers are exclusive, local and audit previews without starting any model',async t => {
  const { startProjectCenter } = await import('../src/remote/deployment/project.mjs');
  const { createSampleBoard } = await import('../src/remote/cluster/fixture.mjs');
  const dir = await mkdtemp(join(tmpdir(),'project-center-'));
  t.after(async () => { try { await t.center?.close(); } finally { await rm(dir,{ recursive:true,force:true }); } });
  await assert.rejects(startProjectCenter(dir));
  const root = await createSampleBoard(dir);
  const center = t.center = await startProjectCenter(root,2);
  await assert.rejects(startProjectCenter(root));
  const current = await view(center);
  assert.equal(current.mode,'project');
  assert.equal(current.workers[0].capacity,2);
  assert.equal(current.tasks.length,2);
  assert.equal(current.runtime.phase,'idle');
  await assert.rejects(center.command('assign local T-001'));
  const preview = await center.command('preview T-001:dsh:configured 2 1500');
  assert.equal(preview.confirmation,undefined);
  assert.equal(preview.maxRounds,2);
  assert.equal(preview.timeoutMs,1500);
  assert.equal(preview.project.maxConcurrency,2);
  assert.ok(preview.project.baseRef);
  await assert.rejects(center.command('start '+preview.nonce));
  assert.equal((await view(center)).runtime.phase,'preview');
  assert.ok(!(await readFile(join(root,'.trellis/audit.jsonl'),'utf8')).includes(preview.nonce));
});
