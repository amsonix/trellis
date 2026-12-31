import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdir, readFile, realpath, symlink, writeFile } from 'node:fs/promises';
import { join, resolve, delimiter } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { approveGate } from '../src/core/mutations.mjs';
import { acquireLease, leaseStatus } from '../src/core/lease.mjs';
import { projectWorkerEnvironment, startProjectWorker } from '../src/runtime/project-worker.mjs';
import { cleanup, makeProject, replace, write } from './helpers.mjs';

const testHost = process.platform === 'win32' ? test.skip : test;
const assign = 'T-001:dsh:configured';
const cli = resolve('bin/trellis.mjs');
const git = (cwd,...args) => execFileSync('git',['-c','user.name=fixture','-c','user.email=fixture@example.invalid',...args],{ cwd,encoding:'utf8' }).trim();

// Executed by the shebang fixtures. The fixture PATH contains only git and these two stubs.
function fakeHost(cli,mode) {
  const fs = require('node:fs');
  const assert = require('node:assert/strict');
  const send = event => console.log(JSON.stringify(event));
  function work({ actor,taskId,board,workspace }) {
    assert.equal(board,'../../..');
    assert.equal(workspace,'.trellis/worktrees/'+taskId);
    assert.equal(fs.existsSync('.trellis'),false);
    assert.equal(fs.readFileSync('base','utf8'),'committed');
    assert.equal(process.env.PRIVATE_TEST_KEY,undefined);
    const call = args => require('node:child_process').execFileSync(process.execPath,[cli,'task',...args,'--by',actor,'--dir',board]);
    call(['start',taskId]);
    fs.writeFileSync(taskId+'.txt',String(process.ppid));
    if (mode === 'hang') { setInterval(() => {},1000); return false; }
    // A sequential implementation could not reach this barrier.
    if (mode === 'three') {
      const limit = Date.now()+45000;
      while (![1,2,3].every(n => fs.existsSync('../T-00'+n+'/T-00'+n+'.txt'))) {
        if (Date.now() > limit) throw Error('Missing concurrent task');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,25);
      }
    }
    const verify = mode === 'wrong-root' ? 'echo wrong' : 'cd '+workspace+' && test -s '+taskId+'.txt';
    call(['finish',taskId,'--run',verify,'--clear','--report','Output in '+workspace]);
    return true;
  }
  if (process.argv[2] === 'headless') {
    const sessionId = 'session-12345678-1234-1234-1234-123456789abc';
    send({type:'session',sessionId});
    if (work(JSON.parse(fs.readFileSync(0,'utf8')))) send({type:'final',sessionId,reason:{kind:'completed'},text:'{"kind":"result"}'});
    return;
  }
  require('node:readline').createInterface({input:process.stdin}).on('line',line => {
    const { id,method,params } = JSON.parse(line);
    if (method === 'initialize') send({ id,result:{ userAgent:'fixture' } });
    if (method === 'thread/start') {
      assert.equal(params.cwd,process.cwd());
      send({ id,result:{ thread:{ id:'thread' },model:params.model } });
    }
    if (method === 'turn/start') {
      send({id,result:{ turn:{id:'turn',status:'inProgress'} }});
      if (!work(JSON.parse(params.input[0].text))) return;
      send({method:'item/completed',params:{ threadId:'thread',turnId:'turn',item:{type:'agentMessage',text:'{"kind":"result"}'} }});
      send({method:'turn/completed',params:{ threadId:'thread',turn:{id:'turn',status:'completed'} }});
    }
  });
}

async function setup(t,mode='normal',maxConcurrency=3) {
  const root = await realpath(await makeProject('generic'));
  let worker;
  t.after(async () => {
    try { await worker?.close(); }
    finally { await cleanup(root); }
  });
  await replace(root,'.trellis/docs/TASKS.md',/^\| T-001 .*$/m,[1,2,3,4].map(n =>
    '| T-00'+n+' | M0 | Task | executor | T-00'+n+'.txt | - | file created | test | todo | high | 2026-01-01 | - | ROADMAP#M0/exit-1,PROJECT#AC-1,PROJECT#AC-2 |').join('\n'));
  await write(root,'base','committed');
  git(root,'init','-q');
  git(root,'add','-f','base','.trellis/PROJECT.md');
  git(root,'commit','-qm','base');
  await write(root,'base','uncommitted');
  for (const [id,role] of ['human','architect','architect','human','coordinator'].entries()) {
    await approveGate(root,'G'+id,{ by:role+':fixture' });
  }
  const bin = join(root,'fixtures');
  await mkdir(bin);
  const path = process.env.PATH;
  const executable = path.split(delimiter).map(dir => join(dir,'git')).find(existsSync);
  await symlink(executable,join(bin,'git'));
  if (mode !== 'missing') for (const host of ['codex','dsh']) {
    await writeFile(join(bin,host),'#!'+process.execPath+'\n('+fakeHost.toString()+')('+JSON.stringify(cli)+','+JSON.stringify(mode)+');\n');
    await chmod(join(bin,host),0o700);
  }
  try {
    process.env.PATH = bin;
    worker = await startProjectWorker({ root,maxConcurrency });
  } finally { process.env.PATH = path; }
  return { root,worker };
}

async function until(read) {
  const end = Date.now()+65000;
  do {
    const result = await read();
    if (result) return result;
    await delay(100);
  } while (Date.now() < end);
  assert.fail('Timed out awaiting project Worker');
}

test('invalid project capacity is refused before forking',async () => {
  for (const maxConcurrency of [0,4,2.5,'3']) await assert.rejects(startProjectWorker({ maxConcurrency }),{code:'INVALID_CAPACITY'});
});

test('Electron project workers receive RunAsNode without inheriting unrelated environment',() => {
  const source = { PATH:'/bin', ELECTRON_RUN_AS_NODE:'0', SECRET_SENTINEL:'hidden' };
  assert.deepEqual(projectWorkerEnvironment(source,true),{ PATH:'/bin', ELECTRON_RUN_AS_NODE:'1' });
  assert.deepEqual(projectWorkerEnvironment(source,false),{ PATH:'/bin' });
});

testHost('three concurrent Codex/DSH stubs share one board and retain distinct detached checkouts',async t => {
  const { root,worker } = await setup(t,'three');
  const ids = ['T-001','T-002','T-003'];
  assert.deepEqual((await worker.status()).candidates,ids);
  const triple = assign+',T-002:codex:fixture,T-003:dsh:configured';
  await assert.rejects(worker.request('preview',{ assign:triple+',T-004:codex:fixture' }));
  const preview = await worker.request('preview',{ assign:triple });
  assert.deepEqual(preview.project,{ maxConcurrency:3,baseRef:git(root,'rev-parse','HEAD') });
  assert.ok(!existsSync(join(root,'.trellis/worktrees')));
  const auth = { confirmation:preview.confirmation };
  const start = await worker.request('start',auth);
  await assert.rejects(worker.request('start',auth));
  assert.deepEqual(start.tasks,ids);
  const result = await until(async () => (await worker.status()).result);
  assert.equal(result.phase,'completed',JSON.stringify(result));
  assert.equal(result.attempts.length,3);
  const parents = new Set();
  for (const item of result.attempts) {
    assert.equal(item.workspace,'.trellis/worktrees/'+item.taskId);
    const cwd = join(root,item.workspace);
    assert.equal(git(cwd,'rev-parse','HEAD'),preview.project.baseRef);
    assert.equal(existsSync(join(cwd,'.trellis')),false);
    assert.equal(existsSync(join(root,item.taskId+'.txt')),false);
    parents.add(Number(await readFile(join(cwd,item.taskId+'.txt'),'utf8')));
    assert.ok(item.reportId && item.evidenceIds.length === 1 && !item.verified);
  }
  assert.equal(parents.size,1);
  assert.ok(!parents.has(process.pid));
  assert.deepEqual(await leaseStatus(root),[]);
  const audit = await readFile(join(root,'.trellis/audit.jsonl'),'utf8');
  assert.ok(audit.includes(preview.planDigest) && !audit.includes(preview.confirmation) && !audit.includes(root));
  await worker.close();
  await assert.rejects(worker.status(),{ code:'WORKER_CLOSED' });
});

testHost('capacity, stale approval, conflicting lease and invalid controls never launch an agent',async t => {
  const { root,worker } = await setup(t,'normal',1);
  const noStart = () => assert.equal(existsSync(join(root,'.trellis/worktrees')),false);
  assert.deepEqual((await worker.status()).candidates,['T-001']);
  await assert.rejects(worker.request('start',{}));
  await assert.rejects(worker.request('preview',{ assign:assign+',T-002:codex:fixture' }));
  await assert.rejects(worker.request('preview',{ assign,command:'untrusted' }));
  await assert.rejects(worker.request('register',{ assign }));
  const preview = () => worker.request('preview',{ assign });
  const start = ({confirmation}) => worker.request('start',{ confirmation });
  const first = await preview();
  await assert.rejects(worker.request('start',{ confirmation:first.confirmation,assign }));
  const hash = createHash('sha256').update(first.confirmation).digest('hex');
  const file = join(root,'.trellis/tmp/runtime/authorizations',hash+'.pending');
  const pending = JSON.parse(await readFile(file,'utf8'));
  await writeFile(file,JSON.stringify({ ...pending,expiresAt:0 }));
  await assert.rejects(start(first));
  const moved = await preview();
  git(root,'commit','--allow-empty','-qm','new head');
  await assert.rejects(start(moved));
  const changed = await preview();
  await replace(root,'.trellis/docs/TASKS.md','file created','another requirement');
  await assert.rejects(start(changed));
  const conflict = await preview();
  await acquireLease(root,{ taskId:'T-009',actor:'executor:other',domains:['T-001.txt'] });
  await assert.rejects(start(conflict));
  noStart();
  assert.equal((await leaseStatus(root)).length,1);
});

testHost('missing host refuses authorization without creating any checkout',async t => {
  const { root,worker } = await setup(t,'missing');
  const { confirmation,assignments } = await worker.request('preview',{ assign });
  assert.equal(assignments[0].version,'unavailable');
  await assert.rejects(worker.request('start',{ confirmation }),{ code:'UNAVAILABLE' });
  assert.equal(existsSync(join(root,'.trellis/worktrees')),false);
});

testHost('pause and cancel require the current run and preserve the interrupted workspace and lease',async t => {
  const { root,worker } = await setup(t,'hang');
  const { confirmation } = await worker.request('preview',{ assign });
  const { runId } = await worker.request('start',{ confirmation });
  const output = join(root,'.trellis/worktrees/T-001/T-001.txt');
  await until(() => existsSync(output));
  await assert.rejects(worker.request('pause',{ runId:'old-run' }));
  await assert.rejects(worker.request('cancel',{ runId:'old-run' }));
  assert.equal((await worker.request('pause',{ runId })).phase,'pausing');
  assert.equal((await worker.request('cancel',{ runId })).phase,'canceling');
  const result = await until(async () => (await worker.status()).result);
  assert.equal(result.attempts[0].code,'CANCELED');
  assert.equal((await leaseStatus(root))[0].taskId,'T-001');
  assert.ok(existsSync(output));
  await assert.rejects(worker.request('start',{ confirmation }));
});

testHost('an already retained worktree cannot be replaced, even if empty',async t => {
  const { root,worker } = await setup(t);
  const { confirmation } = await worker.request('preview',{ assign });
  const retained = join(root,'.trellis/worktrees/T-001');
  await mkdir(retained,{recursive:true});
  await assert.rejects(worker.request('start',{ confirmation }));
  assert.equal(existsSync(join(retained,'.git')),false);
});

testHost('a main checkout verification cannot stand in for the isolated delivery',async t => {
  const { worker } = await setup(t,'wrong-root');
  const { confirmation } = await worker.request('preview',{ assign });
  await worker.request('start',{ confirmation });
  const result = await until(async () => (await worker.status()).result);
  assert.equal(result.attempts[0].code,'HANDOFF_INCOMPLETE');
  assert.notEqual(result.phase,'completed');
});

testHost('closing the Worker cancels and waits for the isolated host, with no implicit retry',async t => {
  const { root,worker } = await setup(t,'hang');
  const { confirmation } = await worker.request('preview',{ assign });
  await worker.request('start',{ confirmation });
  const output = join(root,'.trellis/worktrees/T-001/T-001.txt');
  await until(() => existsSync(output));
  await worker.close();
  await assert.rejects(worker.request('start',{ confirmation }),{code:'WORKER_CLOSED'});
  assert.ok(existsSync(output));
  assert.equal((await leaseStatus(root)).length,1);
  const log = await readFile(join(root,'.trellis/audit.jsonl'),'utf8');
  assert.equal(log.split('runtime.control.cancel').length,2);
});
