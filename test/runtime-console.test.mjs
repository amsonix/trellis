import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, symlink, unlink } from 'node:fs/promises';
import { cleanup, makeProject, write } from './helpers.mjs';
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
