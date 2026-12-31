import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs, { mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createFencingStore } from '../src/remote/fencing-store.mjs';
import { createRemoteScheduler } from '../src/remote/scheduler.mjs';
import { cleanup, makeProject } from './helpers.mjs';

const unavailable = { code:'REMOTE_FENCING_STORE_UNAVAILABLE' };
const projectId = 'alpha';
const initial = { projectId,counter:0,lastObservedAt:0,revision:0 };
const first = { projectId,counter:1,lastObservedAt:1000,revision:1 };
async function fixture(t) {
  const parent = await mkdtemp(path.join(os.tmpdir(),'trellis-fence-'));
  t.after(() => cleanup(parent));
  const root = path.join(parent,'project');
  const directory = path.join(parent,'anchors');
  await mkdir(root);
  return { parent,root,directory,projectId };
}

// Separate Node processes share neither JS state nor a lock manager.
async function advance(options,next) {
  const module = new URL('../src/remote/fencing-store.mjs',import.meta.url).href;
  const program = [
    'const { createFencingStore } = await import(process.argv[1]);',
    'const store = await createFencingStore(JSON.parse(process.argv[2]));',
    'const args = JSON.parse(process.argv[3]);',
    'console.log(await store.compareAndSet(...args));'
  ].join(' ');
  const { stdout } = await promisify(execFile)(process.execPath,['--input-type=module','-e',program,module,
    JSON.stringify(options),JSON.stringify([projectId,initial,next])]);
  return JSON.parse(stdout);
}

test('explicit bootstrap only, per-project isolation and exactly one concurrent CAS winner across processes', async t => {
  const options = await fixture(t);
  const store = await createFencingStore(options);
  await assert.rejects(store.read(projectId),unavailable);
  await assert.rejects(store.compareAndSet(projectId,initial,first),unavailable);
  await assert.rejects(readdir(options.directory),{ code:'ENOENT' });
  await store.initialize();
  assert.deepEqual(await store.read(projectId),initial);
  const attempts = [first,{ ...first,lastObservedAt:1001 },{ ...first,lastObservedAt:1010 }];
  const won = await Promise.all(attempts.map(candidate => advance(options,candidate)));
  assert.equal(won.filter(Boolean).length,1);
  const restarted = await createFencingStore(options);
  const current = attempts[won.indexOf(true)];
  assert.deepEqual(await restarted.read(projectId),current);
  await assert.rejects(restarted.initialize(),unavailable);
  await assert.rejects(restarted.read('other'),unavailable);
  assert.equal(await restarted.compareAndSet(projectId,initial,first),false);
  const other = await createFencingStore({ ...options,projectId:'other' });
  await other.initialize();
  assert.deepEqual(await other.read('other'),{ ...initial,projectId:'other' });
  assert.deepEqual(await store.read(projectId),current);
});

test('monotonic counters, clocks and revisions reject rollback, skips and malformed values', async t => {
  const options = await fixture(t);
  const store = await createFencingStore(options);
  await store.initialize();
  assert.equal(await store.compareAndSet(projectId,initial,first),true);
  const next = { ...first,revision:2 };
  for (const patch of [ { counter:0 },{ counter:3 },{ revision:1 },{ revision:3 },{ counter:1.5 },
    { lastObservedAt:999 },{ projectId:'foreign' },{ lastObservedAt:Number.MAX_SAFE_INTEGER+1 },{ extra:true } ]) {
    assert.equal(await store.compareAndSet(projectId,first,{ ...next,...patch }),false);
  }
  assert.deepEqual(await store.read(projectId),first);
  assert.equal(await store.compareAndSet(projectId,first,next),true);
});

test('disallow the project, its ancestors, aliases into the project and post-open redirection', async t => {
  const options = await fixture(t);
  await assert.rejects(createFencingStore({ ...options,root:path.join(options.parent,'missing') }),unavailable);
  const alias = path.join(options.parent,'alias');
  await symlink(options.root,alias,'junction');
  for (const directory of [options.root,options.parent,path.join(alias,'data'),path.join(options.root,'.trellis','remote')]) {
    await assert.rejects(createFencingStore({ ...options,directory }),unavailable);
  }
  assert.deepEqual(await readdir(options.root),[]);
  const store = await createFencingStore(options);
  await store.initialize();
  await rename(options.directory,options.directory+'-preserved');
  await symlink(options.root,options.directory,'junction');
  await assert.rejects(store.read(projectId),unavailable);
  await assert.rejects(store.compareAndSet(projectId,initial,first),unavailable);
  assert.deepEqual(await readdir(options.root),[]);
});

test('failed replacement keeps the previous anchor and releases the writer for retry', async t => {
  const options = await fixture(t);
  const store = await createFencingStore(options);
  await store.initialize();
  const dir = path.join(options.directory,(await readdir(options.directory))[0]);
  const fault = t.mock.method(fs,'rename',async () => {
    throw Object.assign(new Error('injected write failure'),{ code:'EIO' });
  });
  await assert.rejects(store.compareAndSet(projectId,initial,first),unavailable);
  fault.mock.restore();
  assert.deepEqual(await readdir(dir),['anchor.json']);
  const restarted = await createFencingStore(options);
  assert.deepEqual(await restarted.read(projectId),initial);
  assert.equal(await restarted.compareAndSet(projectId,initial,first),true);
  assert.deepEqual(await restarted.read(projectId),first);
});

test('orphan lock, corruption and missing anchor never trigger implicit reset', async t => {
  const options = await fixture(t);
  const store = await createFencingStore(options);
  await store.initialize();
  const dir = path.join(options.directory,(await readdir(options.directory))[0]);
  const anchor = path.join(dir,'anchor.json');
  const lock = path.join(dir,'writer.lock');
  await mkdir(lock);
  await assert.rejects(store.read(projectId),unavailable);
  assert.equal(await store.compareAndSet(projectId,initial,first),false);
  assert.deepEqual(JSON.parse(await readFile(anchor,'utf8')),initial);
  await rm(lock,{ recursive:true });
  for (const value of ['{', JSON.stringify({ ...initial,projectId:'foreign' }),JSON.stringify({ ...initial,counter:-1 })]) {
    await writeFile(anchor,value);
    await assert.rejects(store.read(projectId),unavailable);
    await assert.rejects(store.compareAndSet(projectId,initial,first),unavailable);
    assert.equal(await readFile(anchor,'utf8'),value);
  }
  await rm(anchor);
  const restarted = await createFencingStore(options);
  await assert.rejects(restarted.read(projectId),unavailable);
  await assert.rejects(restarted.initialize(),unavailable);
  await assert.rejects(restarted.compareAndSet(projectId,initial,first),unavailable);
});

test('a center can restart but restoring only the old project checkpoint fails closed', async t => {
  const root = await makeProject('generic');
  t.after(() => cleanup(root));
  const options = { ...await fixture(t),root };
  const fencingStore = await createFencingStore(options);
  await fencingStore.initialize();
  const restart = async () => createRemoteScheduler({ root,projectId,now:() => 1000,
    authorizeOperator:() => 'operator:fixture',fencingStore:await createFencingStore(options) });
  const center = await restart();
  const before = await center.snapshot();
  await center.registerWorker({ workerId:'one',projects:[projectId],actions:['pull'] });
  const state = await (await restart()).snapshot();
  assert.equal(state.anchorRevision,1);
  assert.equal(state.workers.one.workerId,'one');
  await writeFile(path.join(root,'.trellis','remote','scheduler.json'),JSON.stringify(before));
  await assert.rejects((await restart()).snapshot(),{ code:'REMOTE_COUNTER_ROLLBACK' });
  assert.equal((await fencingStore.read(projectId)).revision,1);
});
