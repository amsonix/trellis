import { test as nodeTest } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { existsSync } from 'node:fs';
import { mkdir,mkdtemp,rm,symlink,writeFile } from 'node:fs/promises';
import { join,resolve,delimiter } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { createSampleBoard } from '../src/remote/cluster/fixture.mjs';
import { git } from '../src/remote/cluster/sample.mjs';
import { projectPlan,prepareWorktrees } from '../src/runtime/worktrees.mjs';

const test = process.getuid ? nodeTest : nodeTest.skip;
async function project(t) {
  const dir = await mkdtemp(join(tmpdir(),'trellis-center-test-'));
  t.after(() => rm(dir,{ recursive:true,force:true }));
  const root = await createSampleBoard(dir);
  await writeFile(join(root,'file.txt'),'base');
  git(root,['add','-f','.trellis/PROJECT.md','.trellis/docs/TASKS.md','file.txt']);
  git(root,['commit','-qm','tracked board']);
  return root;
}

test('a tracked board remains in the Git index without a physical copy or staged deletions',async t => {
  const root = await project(t);
  const assignments = [{ taskId:'T-001',writeDomains:['alpha.txt'] }];
  const plan = await projectPlan(root,1,assignments);
  const worktrees = await prepareWorktrees(root,{ project:plan,assignments });
  const { cwd } = worktrees.get('T-001');
  assert.ok(existsSync(join(cwd,'file.txt')));
  assert.equal(existsSync(join(cwd,'.trellis')),false);
  assert.equal(git(cwd,['diff','--cached','--name-status']),'');
  assert.equal(git(cwd,['status','--porcelain']),'');
  assert.equal(git(cwd,['ls-files','-v','.trellis/PROJECT.md']),'S .trellis/PROJECT.md');
  assert.ok(existsSync(join(root,'.trellis/PROJECT.md')));
});

async function launch(t,args,env) {
  const child = spawn(process.execPath,['examples/remote-deployment/main.mjs',...args],{ env,stdio:'pipe' });
  const closed = once(child,'close');
  t.after(async () => { child.stdin.end(); await closed; });
  const output = createInterface({ input:child.stdout })[Symbol.asyncIterator]();
  const next = async () => JSON.parse((await output.next()).value);
  const { mode,url,port } = await next();
  assert.equal(port,null);
  assert.equal(new URL(url).hostname,'127.0.0.1');
  const api = async (route='snapshot',body,nonce) => {
    const response = await fetch(url+'/api/v1/'+route,{ method:body ? 'POST':'GET',headers:{
      Origin:url,'Content-Type':'application/json','X-Trellis-Cluster':'1',...(nonce && {'X-Trellis-Cluster-CSRF':nonce})
    },body:JSON.stringify(body) });
    return { status:response.status,...await response.json() };
  };
  async function done() {
    for (let n=0;n<150;n++) {
      const state = await api();
      if (state.tasks?.[0]?.status === 'done') return state.tasks[0];
      if (['failed','stopped','unknown'].includes(state.runtime?.phase)) assert.fail(JSON.stringify(state));
      await delay(100);
    }
    assert.fail('no verified result');
  }
  return { mode,api,done,async command(value) { child.stdin.write(value+'\n'); return next(); } };
}

test('one command opens a local panel, confirms an automatic target and returns evidence',async t => {
  const { mode,api,done,command } = await launch(t,['center'],{ PATH:process.env.PATH });
  assert.equal(mode,'local');
  const task = { workerId:null,taskId:'T-001' };
  const { resolvedWorkerId,csrfNonce } = await api('preview',task);
  assert.equal(resolvedWorkerId,'local');
  assert.deepEqual((await command('status')).attempts,[]);
  assert.ok((await api('assign',{...task,confirm:true},csrfNonce)).accepted);
  const receipt = await done();
  assert.ok(receipt.reportId && receipt.evidenceIds.length === 1);
  assert.equal((await command('status')).attempts[0].board.reportId,receipt.reportId);
  assert.equal((await api('assign',{...task,confirm:true},csrfNonce)).status,403);
});

function fakeDsh(cli) {
  const fs = require('node:fs');
  const { actor,board,taskId,workspace } = JSON.parse(fs.readFileSync(0,'utf8'));
  const call = args => require('node:child_process').execFileSync(process.execPath,[cli,'task',...args,'--by',actor,'--dir',board]);
  const sessionId = 'session-12345678-1234-1234-1234-123456789abc';
  console.log(JSON.stringify({ type:'session',sessionId }));
  call(['start',taskId]);
  fs.writeFileSync('alpha.txt','center-flow');
  call(['finish',taskId,'--run','cd '+workspace+' && test -s alpha.txt','--proves','A1','--report','Check alpha.txt','--clear']);
  console.log(JSON.stringify({ type:'final',sessionId,reason:{kind:'completed'},text:'{"kind":"result"}' }));
}

test('project HTTP to Runtime to offline DSH requires fresh consent and preserves the verified checkout',async t => {
  const root = await project(t);
  const bin = join(root,'test-bin');
  await mkdir(bin);
  const gitPath = process.env.PATH.split(delimiter).map(dir => join(dir,'git')).find(existsSync);
  await symlink(gitPath,join(bin,'git'));
  await writeFile(join(bin,'dsh'),'#!'+process.execPath+'\n('+fakeDsh.toString()+')('+JSON.stringify(resolve('bin/trellis.mjs'))+');\n',{mode:0o700});
  const { mode,api,done } = await launch(t,['project',root,'1'],{ PATH:bin });
  assert.equal(mode,'project');
  const body = { assign:'T-001:dsh:configured',maxRounds:2,timeoutMs:30000 };
  const start = value => api('runtime/start',{ confirm:true },value);
  assert.equal((await start('made-up')).status,403);
  const plan = await api('runtime/preview',body);
  assert.equal(plan.status,200);
  assert.equal(plan.confirmation,undefined);
  assert.equal(plan.maxConcurrency,1);
  const cwd = join(root,'.trellis/worktrees/T-001');
  assert.equal(existsSync(cwd),false);
  assert.ok((await start(plan.csrfNonce)).accepted);
  assert.equal((await start(plan.csrfNonce)).status,403);
  const receipt = await done();
  assert.ok(receipt.reportId && receipt.evidenceIds.length);
  assert.equal(existsSync(join(cwd,'.trellis')),false);
  assert.equal(git(cwd,['status','--porcelain']),'?? alpha.txt');
  assert.equal(existsSync(join(root,'alpha.txt')),false);
  assert.equal((await api('runtime/preview',body)).status,409);
});
