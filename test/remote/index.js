import { claimRemoteLease } from '../../src/core/remote-scheduler.mjs';
import fs from 'node:fs/promises';
import { listEvidence } from '../../src/core/evidence.mjs';
import { listTaskReports, readTaskReport } from '../../src/core/reports.mjs';
import { verifyTask } from '../../src/core/project.mjs';
import https from 'node:https';
import net from 'node:net';
import { once } from 'node:events';
import { X509Certificate } from 'node:crypto';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cleanup, makeProject, read, replace, appendTask } from '../helpers.mjs';
import { approveGate } from '../../src/core/gates.mjs';
import { acquireLease } from '../../src/core/lease.mjs';
import { createRemoteScheduler } from '../../src/remote/scheduler.mjs';

const domains = ['src','test','package.json','README.md'];
const claim = { credential:'a', taskId:'T-001', domains, requestId:'take', attemptId:'first', ttlMs:100 };
const replacement = { ...claim, credential:'b', attemptId:'second', requestId:'replace' };
const binding = ({ leaseId, attemptId, fencingToken }) => ({ leaseId, attemptId, fencingToken });
const admin = { credential:'operator' };
const board = '.trellis/docs/TASKS.md';
const sha = data => createHash('sha256').update(data).digest('hex');

async function fixture(t) {
  const root = await makeProject('generic');
  t.after(() => cleanup(root));
  await replace(root,board,'Build, test, and lint pass','A1: build; A2: test');
  await appendTask(root,'| T-002 | M0 | Docs | executor | docs | - | Documentation | inspect | todo | medium | 2026-01-01 | - | ROADMAP#M0/exit-1 |');
  const git = (...args) => execFileSync('git',args,{ cwd:root, encoding:'utf8' }).trim();
  git('init','-q');
  git('-c','user.name=Fixture','-c','user.email=test@example.invalid','commit','--allow-empty','-qm','base');
  for (const [n,role] of ['human','architect','architect','human','coordinator'].entries()) {
    await approveGate(root,'G'+n,{ by:role+':fixture' });
  }
  const projectId = 'demo';
  const anchor = { projectId, counter:0, lastObservedAt:0, revision:0 };
  const clock = { time:1000 };
  const options = {
    root, projectId, now:() => clock.time,
    authenticateWorker:key => ['a','b'].includes(key) ? key : null,
    authorizeOperator:key => key === admin.credential ? 'operator:fixture' : null,
    fencingStore:{
      read:async () => structuredClone(anchor),
      compareAndSet:async (_,expected,next) => {
        assert.deepEqual(expected,anchor);
        Object.assign(anchor,next);
        return true;
      }
    }
  };
  const restart = () => createRemoteScheduler(options);
  const center = restart();
  for (const workerId of ['a','b']) await center.registerWorker({ ...admin,workerId,projects:[projectId],actions:['claim','pull','renew','submit','receipt'] });
  return { root,git,clock,center,restart,options };
}

test('partition and restart: expired attempts block both local and remote redispatch', async t => {
  const { root,clock,center,restart } = await fixture(t);
  const lease = await center.claim(claim);
  clock.time = lease.expiresAt;
  const recovered = restart();
  await assert.rejects(recovered.claim(replacement),{ code:'REMOTE_LEASE_CONFLICT' });
  await assert.rejects(acquireLease(root,{ taskId:'T-001',actor:'executor:local',domains,now:clock.time }),{ code:'LEASE_CONFLICT' });
  assert.equal((await recovered.snapshot()).leases[lease.leaseId].state,'frozen');
});

// Construct an actual commit without moving HEAD. The fixture's trusted
// observations are independent of fields sent over the Worker connection.
function stage({ root,git,options },lease) {
  const run = (args,input) => execFileSync('git',args,{ cwd:root,input,encoding:'utf8' }).trim();
  const content = 'verified build output\n';
  const blob = run(['hash-object','-w','--stdin'],content);
  const tree = run(['mktree'],'100644 blob '+blob+'\tREADME.md\n');
  const commitRef = git('-c','user.name=Fixture','-c','user.email=test@example.invalid','commit-tree',tree,'-p',lease.baseRef,'-m','result');
  const artifact = { path:'README.md',size:Buffer.byteLength(content),sha256:sha(content) };
  const evidence = { taskId:lease.taskId,kind:'test',uri:commitRef,verdict:'pass',proves:'A1,A2' };
  const submission = { ...binding(lease),workerId:lease.workerId,projectId:lease.projectId,taskId:lease.taskId,baseRef:lease.baseRef,
    commitRef,report:'Build and tests passed',artifacts:[artifact],evidence:[evidence] };
  options.verifyExit = observed => observed.leaseId === lease.leaseId;
  options.verifyEvidence = result => result.commitRef === commitRef && result.evidence[0]?.uri === commitRef;
  options.verifyCommit = (ref,base,scope,paths) => ref === commitRef && git('rev-parse',ref+'^') === base &&
    git('diff','--name-only',base,ref) === paths.join('\n') && scope.includes('README.md');
  options.inspectArtifact = (item,ref) => {
    if (ref !== commitRef || item.path !== artifact.path) return false;
    const bytes = execFileSync('git',['cat-file','blob',ref+':'+item.path],{ cwd:root });
    return bytes.length === item.size && sha(bytes) === item.sha256;
  };
  return { credential:'a',...binding(lease),requestId:'send',submission };
}

test('a lost acknowledgment can be recovered after restart without accepting a second report', async t => {
  const f = await fixture(t);
  const before = await read(f.root,board);
  const lease = await f.center.claim(claim);
  const request = stage(f,lease);
  const center = f.restart();
  const query = { credential:'a',...binding(lease) };
  assert.equal((await center.receipt(query)).result,null);
  const receipt = await center.submit(request);
  assert.equal(receipt.verified,true);
  // Reconstruct the Worker client with only its original binding.
  const recovered = f.restart();
  await assert.rejects(recovered.receipt({ ...query,credential:'b' }),{ code:'REMOTE_LEASE_STALE' });
  await assert.rejects(recovered.submit(request),{ code:'REMOTE_SUBMISSION_REPLAY' });
  await assert.rejects(recovered.submit({ ...request,requestId:'changed',submission:{ ...request.submission,report:'replacement' } }),{ code:'REMOTE_SUBMISSION_REPLAY' });
  await assert.rejects(recovered.renew({ ...query,requestId:'late',ttlMs:100 }),{ code:'REMOTE_LEASE_STALE' });
  const { result,state } = await recovered.receipt(query);
  assert.equal(state,'submitted');
  assert.deepEqual(result,receipt);
  const snapshot = await recovered.snapshot();
  const accepted = snapshot.audit.filter(row => row.action === 'lease.submit.verify' && row.outcome === 'accepted');
  assert.equal(accepted.length,1);
  const [entry] = accepted;
  assert.deepEqual(binding(entry),binding(lease));
  assert.equal(entry.workerId,lease.workerId);
  assert.equal(entry.taskId,lease.taskId);
  const stored = snapshot.receipts['result:'+entry.leaseId];
  assert.equal(stored.digest,sha(JSON.stringify(result)));
  for (const field of ['artifacts','evidence','report','commitRef']) assert.deepEqual(stored.value[field],request.submission[field]);
  assert.equal(JSON.stringify(snapshot.audit).includes(result.report),false);
  assert.equal(await read(f.root,board),before.replace('| todo |','| done |'));
  await assert.rejects(recovered.claim(replacement),{ code:'REMOTE_TASK_NOT_CANDIDATE' });
  await checkBoard(f,lease,result);
});

test('revocation freezes the attempt until an operator obtains independent exit confirmation', async t => {
  const f = await fixture(t);
  const lease = await f.center.claim(claim);
  const request = stage(f,lease);
  const stop = { ...admin,workerId:'a',...binding(lease) };
  await f.center.revoke({ ...admin,workerId:'a' });
  const recovered = f.restart();
  for (const method of ['submit','taskPackage','renew','receipt']) await assert.rejects(recovered[method]({ ...request,ttlMs:100 }),{ code:'REMOTE_FORBIDDEN' });
  await assert.rejects(recovered.claim(replacement),{ code:'REMOTE_LEASE_CONFLICT' });
  await assert.rejects(recovered.confirmStopped({ ...stop,credential:'a' }),{ code:'REMOTE_FORBIDDEN' });
  await assert.rejects(f.center.confirmStopped(stop),{ code:'REMOTE_EXIT_UNCONFIRMED' });
  assert.equal((await recovered.snapshot()).leases[lease.leaseId].stoppedAt,null);
  assert.equal((await recovered.confirmStopped(stop)).state,'stopped');
  const next = await recovered.claim(replacement);
  assert.ok(next.fencingToken > lease.fencingToken);
  await assert.rejects(recovered.submit(request),{ code:'REMOTE_FORBIDDEN' });
  assert.equal((await recovered.snapshot()).leases[next.leaseId].state,'active');
});

test('expiry during verification aborts the write and a clock rollback cannot revive it', async t => {
  const f = await fixture(t);
  const lease = await f.center.claim(claim);
  const request = stage(f,lease);
  f.options.verifyExit = async () => { f.clock.time = lease.expiresAt; return true; };
  const center = f.restart();
  await assert.rejects(center.submit(request),{ code:'REMOTE_LEASE_STALE' });
  f.clock.time--;
  await assert.rejects(center.submit(request),{ code:'REMOTE_CLOCK_ROLLBACK' });
  f.clock.time++;
  await assert.rejects(center.claim(claim),{ code:'REMOTE_LEASE_STALE' });
  assert.deepEqual(await center.receipt(request),{ taskId:lease.taskId,state:'frozen',result:null });
  assert.equal((await center.snapshot()).audit.filter(entry => entry.action === 'lease.freeze').length,1);
});

test('stale task, wrong baseline, evidence or artifact cannot consume a valid attempt', async t => {
  const f = await fixture(t);
  const lease = await f.center.claim(claim);
  const request = stage(f,lease);
  const center = f.restart();
  const before = await read(f.root,board);
  const { evidence,artifacts } = request.submission;
  const bad = (patch,code) => assert.rejects(center.submit({ ...request,submission:{ ...request.submission,...patch } }),{ code });
  await bad({ baseRef:'b'.repeat(40) },'REMOTE_RESULT_BINDING_MISMATCH');
  await bad({ artifacts:[{ ...artifacts[0],sha256:'0'.repeat(64) }] },'REMOTE_ARTIFACT_UNVERIFIED');
  await bad({ evidence:[{ ...evidence[0],uri:'../foreign' }] },'REMOTE_EVIDENCE_INVALID');
  await bad({ evidence:[{ ...evidence[0],proves:'A1,A2,A3' }] },'REMOTE_EVIDENCE_INVALID');
  await bad({ evidence:[{ ...evidence[0],uri:'README.md' }] },'REMOTE_EVIDENCE_INVALID');
  await bad({ evidence:[{ ...evidence[0],proves:'A1' }] },'REMOTE_EVIDENCE_INCOMPLETE');
  assert.equal((await center.receipt(request)).state,'active');
  assert.equal(await read(f.root,board),before);
  assert.deepEqual(await listEvidence(f.root,lease.taskId),[]);
  assert.deepEqual(await listTaskReports(f.root,{ taskId:lease.taskId }),[]);
  await replace(f.root,board,'A2: test','A2: changed');
  await assert.rejects(center.taskPackage(request),{ code:'REMOTE_TASK_NOT_CANDIDATE' });
  await assert.rejects(center.submit(request),{ code:'REMOTE_TASK_NOT_CANDIDATE' });
  assert.equal((await center.receipt(request)).result,null);
});

// Test-only mTLS transport. Ephemeral certificates never enter the repository.
async function certificates(t) {
  const cwd = await mkdtemp(path.join(os.tmpdir(),'trellis-tls-'));
  t.after(() => cleanup(cwd));
  const openssl = (...args) => execFileSync('openssl',args,{ cwd,stdio:'pipe' });
  const readPem = name => readFile(path.join(cwd,name));
  const keyArgs = ['-newkey','ec','-pkeyopt','ec_paramgen_curve:prime256v1','-nodes'];
  openssl('req','-x509','-new',...keyArgs,'-days','1','-subj','/CN=FixtureCA','-keyout','ca.key','-out','ca.crt',
    '-addext','basicConstraints=critical,CA:TRUE');
  const ca = await readPem('ca.crt');
  const peers = {};
  for (const name of ['localhost','a','b']) {
    openssl('req','-new',...keyArgs,'-keyout',name+'.key','-out','req','-subj','/CN='+name);
    await writeFile(path.join(cwd,'ext'),name === 'localhost' ? 'subjectAltName=DNS:localhost\nextendedKeyUsage=serverAuth\n' : 'extendedKeyUsage=clientAuth\n');
    openssl('x509','-req','-in','req','-CA','ca.crt','-CAkey','ca.key','-CAcreateserial','-days','1','-extfile','ext','-out',name+'.crt');
    peers[name] = { ca,key:await readPem(name+'.key'),cert:await readPem(name+'.crt') };
  }
  return peers;
}

test('loopback mTLS: two identities, partition, lost reply, late result and restart', async t => {
  const f = await fixture(t);
  const peers = await certificates(t);
  const identities = new Map(['a','b'].map(id => [new X509Certificate(peers[id].cert).fingerprint256,id]));
  let center = f.center;
  let dropReply = false, partition = false, blocked = 0, renewals = 0;
  const server = https.createServer({ ...peers.localhost,requestCert:true,rejectUnauthorized:true },async (req,res) => {
    const credential = identities.get(req.socket.getPeerCertificate().fingerprint256);
    const action = req.url.slice(1);
    if (!credential || !['claim','renew','submit','receipt','taskPackage'].includes(action)) return res.writeHead(403).end();
    if (action === 'renew') renewals++;
    let body = '';
    for await (const chunk of req) body += chunk;
    try {
      const result = await center[action]({ ...JSON.parse(body),credential });
      if (dropReply) return req.socket.destroy();
      res.end(JSON.stringify(result));
    } catch (error) { res.writeHead(409).end(JSON.stringify({ code:error.code })); }
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  // Separate loopback listener. TLS terminates only at the test center.
  // Each operation opens a new connection, including the blocked renewal.
  const proxy = net.createServer(client => {
    client.on('error',() => client.destroy());
    if (partition) {
      blocked++;
      client.destroy();
      return;
    }
    const upstream = net.connect(server.address().port,'127.0.0.1');
    upstream.on('error',() => upstream.destroy());
    client.once('close',() => upstream.destroy());
    upstream.once('close',() => client.destroy());
    client.pipe(upstream).pipe(client);
  });
  proxy.listen(0,'127.0.0.1');
  await once(proxy,'listening');
  t.after(() => new Promise(resolve => proxy.close(resolve)));
  const connect = peer => (action,body) => new Promise((resolve,reject) => {
    const req = https.request({ ...peer,host:'127.0.0.1',servername:'localhost',port:proxy.address().port,
      path:'/'+action,method:'POST',agent:false },res => {
      let response = '';
      res.on('data',chunk => { response += chunk; });
      res.on('end',() => res.statusCode === 200 ? resolve(JSON.parse(response)) : reject(JSON.parse(response)));
    });
    req.on('error',reject);
    req.end(JSON.stringify(body));
  });
  await assert.rejects(connect({ ca:peers.a.ca })('claim',claim));
  const a = connect(peers.a), b = connect(peers.b);
  const [first,second] = await Promise.all([a('claim',claim),b('claim',{ ...replacement,taskId:'T-002',domains:['docs'] })]);
  assert.equal(first.workerId,'a');
  assert.equal(second.workerId,'b');
  await assert.rejects(b('taskPackage',binding(first)),{ code:'REMOTE_LEASE_STALE' });
  assert.equal((await a('taskPackage',binding(first))).taskId,'T-001');
  const request = stage(f,first);
  center = f.restart();
  dropReply = true;
  await assert.rejects(a('submit',request),{ code:'ECONNRESET' });
  dropReply = false;
  const renewed = await b('renew',{ ...binding(second),requestId:'healthy',ttlMs:150 });
  assert.ok(renewed.expiresAt > second.expiresAt);
  assert.equal(renewals,1);
  partition = true;
  await assert.rejects(b('renew',{ ...binding(second),requestId:'extend',ttlMs:200 }),{ code:'ECONNRESET' });
  assert.equal(blocked,1);
  assert.equal(renewals,1);
  assert.equal((await center.snapshot()).leases[second.leaseId].expiresAt,renewed.expiresAt);
  f.clock.time = renewed.expiresAt;
  center = f.restart();
  partition = false;
  const resumed = connect(peers.a);
  assert.equal((await resumed('receipt',binding(first))).result.commitRef,request.submission.commitRef);
  await assert.rejects(resumed('submit',request),{ code:'REMOTE_SUBMISSION_REPLAY' });
  await assert.rejects(b('submit',{ ...binding(second),requestId:'late' }),{ code:'REMOTE_LEASE_STALE' });
  const status = await b('receipt',binding(second));
  assert.equal(status.state,'frozen');
  assert.equal(status.result,null);
  const audit = (await center.snapshot()).audit;
  assert.ok(audit.some(row => row.code === 'REMOTE_LEASE_STALE' && row.leaseId === second.leaseId && row.workerId === 'b'));
  assert.equal(audit.filter(row => row.action === 'lease.submit.verify' && row.outcome === 'accepted').length,1);
});

async function checkBoard(f,lease,result) {
  const { taskId,leaseId } = lease;
  const center = f.restart();
  const links = (await center.snapshot()).leases[leaseId].board;
  const evidence = await listEvidence(f.root,taskId);
  const reports = await listTaskReports(f.root,{ taskId });
  assert.equal(evidence.length,1);
  assert.equal(reports.length,1);
  assert.deepEqual(links,{ reportId:reports[0].id,evidenceIds:[evidence[0].id] });
  const report = await readTaskReport(f.root,links.reportId);
  for (const value of [result.report,leaseId,result.attemptId,result.commitRef,result.artifacts[0].sha256]) assert.ok(report.text.includes(value));
  assert.ok(evidence[0].note.includes(leaseId));
  assert.equal(evidence[0].proves,'A1,A2');
  assert.equal(evidence[0].verificationLevel,'asserted');
  assert.equal((await verifyTask(f.root,taskId)).exitCode,0);
  const state = JSON.parse(await read(f.root,'.trellis/state.json'));
  assert.equal(state.taskGates[taskId],undefined);
  assert.equal(state.audit.filter(item => item.action === 'task.done' && item.detail.task === taskId).length,1);
}

test('interrupted board update stays reserved and resumes from the verified receipt exactly once', async t => {
  const f = await fixture(t);
  const lease = await f.center.claim(claim);
  const request = stage(f,lease);
  const center = f.restart();
  const rename = fs.rename;
  const fault = t.mock.method(fs,'rename',async (from,to) => {
    if (to === path.join(f.root,board) && (await fs.readFile(from,'utf8')).includes('| done |')) {
      throw Object.assign(new Error('injected write failure'),{ code:'EIO' });
    }
    return rename(from,to);
  });
  await assert.rejects(center.submit(request),{ code:'EIO' });
  fault.mock.restore();
  assert.ok((await read(f.root,board)).includes('| in_progress |'));
  const recovery = { ...admin,workerId:'a',...binding(lease) };
  const restarted = f.restart();
  await assert.rejects(acquireLease(f.root,{ taskId:lease.taskId,actor:'executor:local',domains }),{ code:'LEASE_CONFLICT' });
  await assert.rejects(restarted.recoverResult({ ...recovery,credential:'a' }),{ code:'REMOTE_FORBIDDEN' });
  await assert.rejects(restarted.recoverResult({ ...recovery,attemptId:'wrong' }),{ code:'REMOTE_LEASE_STALE' });
  assert.equal((await restarted.receipt(request)).board,null);
  const pending = await restarted.snapshot();
  assert.throws(() => claimRemoteLease(pending,{ ...replacement,workerId:'b',taskId:'T-003' },f.clock.time),{ code:'REMOTE_LEASE_CONFLICT' });
  await replace(f.root,board,'A2: test','A2: changed');
  await assert.rejects(restarted.recoverResult(recovery),{ code:'REMOTE_BOARD_CONFLICT' });
  await replace(f.root,board,'A2: changed','A2: test');
  const links = await restarted.recoverResult(recovery);
  assert.deepEqual((await restarted.receipt(request)).board,links);
  assert.deepEqual(await f.restart().recoverResult(recovery),links);
  assert.ok((await read(f.root,board)).includes('| done |'));
  await checkBoard(f,lease,request.submission);
});

test('after a lost board checkpoint, recovery links existing IDs without a second task.done', async t => {
  const f = await fixture(t);
  const lease = await f.center.claim(claim);
  const request = stage(f,lease);
  const store = f.options.fencingStore;
  const cas = store.compareAndSet;
  let calls = 0;
  store.compareAndSet = (...args) => ++calls === 2 ? false : cas(...args);
  await assert.rejects(f.restart().submit(request),{ code:'REMOTE_COUNTER_CONFLICT' });
  assert.ok((await read(f.root,board)).includes('| done |'));
  const before = await listEvidence(f.root,lease.taskId);
  assert.equal(before.length,1);
  const links = await f.restart().recoverResult({ ...admin,workerId:'a',...binding(lease) });
  assert.deepEqual(links.evidenceIds,[before[0].id]);
  await checkBoard(f,lease,request.submission);
});

test('lost state checkpoint after audit flush restores the done note and never repeats the durable audit', async t => {
  const f = await fixture(t);
  const lease = await f.center.claim(claim);
  const request = stage(f,lease);
  const rename = fs.rename;
  const fault = t.mock.method(fs,'rename',async (from,to) => {
    if (to === path.join(f.root,'.trellis/state.json') && JSON.parse(await fs.readFile(from,'utf8')).taskNotes?.[lease.taskId]?.state === 'done') {
      throw Object.assign(new Error('lost task checkpoint'),{ code:'EIO' });
    }
    return rename(from,to);
  });
  await assert.rejects(f.restart().submit(request),{ code:'EIO' });
  fault.mock.restore();
  const recovery = { ...admin,workerId:'a',...binding(lease) };
  await f.restart().recoverResult(recovery);
  await f.restart().recoverResult(recovery);
  const log = (await read(f.root,'.trellis/audit.jsonl')).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(log.filter(entry => entry.action === 'task.done' && entry.detail.task === lease.taskId).length,1);
  const state = JSON.parse(await read(f.root,'.trellis/state.json'));
  assert.equal(state.taskNotes[lease.taskId].state,'done');
  await checkBoard(f,lease,request.submission);
});
