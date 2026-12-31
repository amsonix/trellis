import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, mkdir, symlink, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createWorkerTaskPackage, verifyWorkerSubmission, verifyWorkerTaskPackage } from '../src/core/remote-worker.mjs';
import { createIsolatedWorkerWorkspace, executeWorkerTask } from '../src/remote/worker.mjs';

const task = { id:'T-024',title:'Remote worker',acceptance:'A1: isolated execution; A2: verified result',verification:'test',scope:['src','test'] };
const lease = { projectId:'p1',taskId:'T-024',workerId:'worker-a',attemptId:'attempt-1',leaseId:'lease-1',fencingToken:3,expiresAt:5000 };
const baseRef = 'a'.repeat(40);
const makePackage = () => createWorkerTaskPackage({ projectId:'p1',task,lease,baseRef });
const commitRef = 'b'.repeat(40);
const result = () => ({ projectId:'p1',taskId:'T-024',workerId:'worker-a',attemptId:'attempt-1',leaseId:'lease-1',fencingToken:3,baseRef,commitRef,report:'Implemented and checked.',artifacts:[{ path:'src/worker.mjs',size:12,sha256:'c'.repeat(64) }],evidence:[{ taskId:'T-024',kind:'test',uri:commitRef,verdict:'pass',proves:'A1,A2' }] });
const verifierOptions = { expected:{ ...lease,projectId:'p1',baseRef,domains:task.scope },task,verifyCommit:async () => true,inspectArtifact:async () => true };

test('task package is minimal, integrity protected and excludes center ledger fields', () => {
  const pack = makePackage();
  assert.throws(() => createWorkerTaskPackage({ projectId:'p1',task,lease,baseRef:'HEAD' }),{ code:'USAGE' });
  assert.throws(() => verifyWorkerTaskPackage(null),{ code:'REMOTE_PACKAGE_INVALID' });
  assert.deepEqual(Object.keys(pack).sort(),['attemptId','baseRef','lease','packageHash','projectId','protocolVersion','task','taskId'].sort());
  assert.equal(Object.hasOwn(pack,'records'),false); assert.equal(Object.hasOwn(pack,'state'),false);
  assert.equal(verifyWorkerTaskPackage(pack).taskId,'T-024');
  assert.throws(() => verifyWorkerTaskPackage({ ...pack,task:{ ...pack.task,scope:['.trellis'] } }),{ code:'REMOTE_PACKAGE_INVALID' });
  const malicious = { ...pack,packageHash:'0'.repeat(64) };
  assert.throws(() => verifyWorkerTaskPackage(malicious),{ code:'REMOTE_PACKAGE_INVALID' });
  assert.throws(() => createWorkerTaskPackage({ projectId:'p1',task:{ ...task,scope:['.trellis'] },lease,baseRef }),{ code:'REMOTE_SCOPE_INVALID' });
});

test('center verifies result identity, attempt, commit, artifacts, report and all acceptance evidence', async () => {
  const verified = await verifyWorkerSubmission(result(),verifierOptions);
  const { report, ...incomplete } = result();
  for (const payload of [null,incomplete,{ ...result(),credential:'extra' }]) {
    await assert.rejects(verifyWorkerSubmission(payload,verifierOptions),{ code:'REMOTE_RESULT_INVALID' });
  }
  for (const ref of [baseRef,'main']) {
    await assert.rejects(verifyWorkerSubmission({ ...result(),commitRef:ref },verifierOptions),{ code:'REMOTE_COMMIT_REF_INVALID' });
  }
  await assert.rejects(verifyWorkerSubmission({ ...result(),artifacts:[] },verifierOptions),{ code:'REMOTE_ARTIFACTS_REQUIRED' });
  for (const path of ['src/.GIT/config','src/.trellis/state.json','src/a/../b','docs/foreign']) {
    const artifacts = [{ ...result().artifacts[0],path }];
    await assert.rejects(verifyWorkerSubmission({ ...result(),artifacts },verifierOptions),{ code:'REMOTE_ARTIFACT_INVALID' });
  }
  assert.equal(verified.verified,true); assert.equal(verified.taskId,'T-024');
  await assert.rejects(verifyWorkerSubmission({ ...result(),workerId:'worker-forged' },verifierOptions),{ code:'REMOTE_RESULT_BINDING_MISMATCH' });
  await assert.rejects(verifyWorkerSubmission({ ...result(),attemptId:'attempt-old' },verifierOptions),{ code:'REMOTE_RESULT_BINDING_MISMATCH' });
  await assert.rejects(verifyWorkerSubmission({ ...result(),report:'   ' },verifierOptions),{ code:'REMOTE_REPORT_REQUIRED' });
  await assert.rejects(verifyWorkerSubmission({ ...result(),evidence:[] },verifierOptions),{ code:'REMOTE_EVIDENCE_INCOMPLETE' });
  await assert.rejects(verifyWorkerSubmission({ ...result(),artifacts:[{ path:'../.trellis/state.json',size:10,sha256:'d'.repeat(64) }] },verifierOptions),{ code:'REMOTE_ARTIFACT_INVALID' });
  await assert.rejects(verifyWorkerSubmission(result(),{ ...verifierOptions,verifyCommit:async () => false }),{ code:'REMOTE_COMMIT_UNVERIFIED' });
  await assert.rejects(verifyWorkerSubmission(result(),{ ...verifierOptions,inspectArtifact:async () => false }),{ code:'REMOTE_ARTIFACT_UNVERIFIED' });
});

async function git(cwd, ...args) { execFileSync('git',args,{ cwd,stdio:'ignore' }); }

test('isolated checkout lives outside the center and its repository, omits .trellis, and runs the worker callback', async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(),'trellis-remote-worker-')); t.after(() => rm(temp,{ recursive:true,force:true }));
  const repo = path.join(temp,'repo'); const center = path.join(temp,'center'); const workspace = path.join(temp,'worker','checkout');
  await mkdir(repo); await mkdir(center); await mkdir(path.join(center,'.trellis'),{ recursive:true });
  await writeFile(path.join(center,'.trellis','state.json'),'private');
  await git(repo,'init','-q'); await git(repo,'config','user.email','worker-test@example.invalid'); await git(repo,'config','user.name','Worker Test');
  await mkdir(path.join(repo,'src')); await writeFile(path.join(repo,'src','base.txt'),'base'); await git(repo,'add','.'); await git(repo,'commit','-qm','base');
  const ref = execFileSync('git',['rev-parse','HEAD'],{ cwd:repo,encoding:'utf8' }).trim();
  const pack = createWorkerTaskPackage({ projectId:'p1',task,lease,baseRef:ref });
  const isolated = await createIsolatedWorkerWorkspace({ repository:repo,centerRoot:center,workspaceRoot:workspace,taskPackage:pack });
  assert.equal(await readFile(path.join(isolated.path,'src','base.txt'),'utf8'),'base');
  await assert.rejects(readFile(path.join(isolated.path,'.trellis','state.json')),{ code:'ENOENT' });
  await assert.rejects(createIsolatedWorkerWorkspace({ repository:repo,centerRoot:center,workspaceRoot:workspace,taskPackage:pack }),{ code:'REMOTE_WORKSPACE_EXISTS' });
  assert.equal(execFileSync('git',['remote'],{ cwd:workspace,encoding:'utf8' }),'');
  await isolated.cleanup();
  await assert.rejects(createIsolatedWorkerWorkspace({ repository:center,centerRoot:center,workspaceRoot:workspace,taskPackage:pack }),{ code:'REMOTE_WORKSPACE_NOT_ISOLATED' });
  const alias = path.join(temp,'alias');
  await symlink(center,alias,'junction');
  await assert.rejects(createIsolatedWorkerWorkspace({ repository:repo,centerRoot:center,workspaceRoot:path.join(alias,'nested','worker'),taskPackage:pack }),{ code:'REMOTE_WORKSPACE_NOT_ISOLATED' });
  await assert.rejects(executeWorkerTask({ repository:repo,centerRoot:center,workspaceRoot:workspace,taskPackage:pack,
    execute:async ({ taskPackage }) => { taskPackage.attemptId = 'forged'; },
    collect:async () => ({ ...result(),attemptId:'forged',baseRef:ref }) }),{ code:'REMOTE_RESULT_BINDING_MISMATCH' });
  await assert.rejects(createIsolatedWorkerWorkspace({ repository:repo,centerRoot:center,workspaceRoot:path.join(center,'worker'),taskPackage:pack }),{ code:'REMOTE_WORKSPACE_NOT_ISOLATED' });
  const collected = await executeWorkerTask({ taskPackage:pack,repository:repo,centerRoot:center,workspaceRoot:workspace,execute:async ({ cwd }) => { await writeFile(path.join(cwd,'src','done.txt'),'done'); return { ok:true }; },collect:async ({ result:execution }) => ({ ...result(),baseRef:pack.baseRef,commitRef:ref,report:execution.ok ? 'completed' : '' }) });
  assert.equal(collected.attemptId,'attempt-1');
  await mkdir(path.join(repo,'.trellis'));
  await writeFile(path.join(repo,'.trellis','state.json'),'fixture');
  await git(repo,'add','-f','.trellis'); await git(repo,'commit','-qm','ledger');
  const unsafe = execFileSync('git',['rev-parse','HEAD'],{ cwd:repo,encoding:'utf8' }).trim();
  await assert.rejects(createIsolatedWorkerWorkspace({ repository:repo,centerRoot:center,workspaceRoot:workspace,
    taskPackage:createWorkerTaskPackage({ projectId:'p1',task,lease,baseRef:unsafe }) }),{ code:'REMOTE_LEDGER_EXPOSED' });
  await assert.rejects(readFile(workspace),{ code:'ENOENT' });
});

test('worker execution rejects missing handlers before checkout', async () => {
  await assert.rejects(executeWorkerTask({ taskPackage:makePackage(),repository:'/tmp/repo',centerRoot:'/tmp/center',workspaceRoot:'/tmp/work' }),{ code:'USAGE' });
});
