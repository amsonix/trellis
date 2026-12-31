import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createProjectSessionStore, createSessionStore, sanitizeSessionState } from '../../desktop/main.mjs';

test('desktop session history is saved locally without execution authorizations', async t => {
  const directory = await mkdtemp(join(tmpdir(),'trellis-session-store-'));
  t.after(() => rm(directory,{ recursive:true, force:true }));
  const store = createSessionStore(directory);
  const input = {
    sessions:[{
      id:'s-one', title:'Desktop work', updatedAt:42, runId:'run-abc-123', messages:[
        { role:'user', text:'Keep the conversation available after restart.' },
        { role:'assistant', text:'A plan was reviewed.', plan:{
          kind:'plan', nonce:'one-time-secret', expiresAt:9999999999999,
          assignments:[{ taskId:'T-065',host:'local',provider:'codex',model:'model',effort:'high',writeDomains:['src'] }],
          maxRounds:1, timeoutMs:120000, previewDigest:'digest'
        } }
      ]
    }], activeSessionId:'s-one'
  };
  assert.deepEqual(await store.save(input),{ saved:true, sessionCount:1 });
  const restored = await store.load();
  assert.equal(restored.activeSessionId,'s-one');
  assert.equal(restored.sessions[0].runId,'run-abc-123');
  assert.equal(restored.sessions[0].messages[1].plan.assignments[0].taskId,'T-065');
  assert.equal(Object.hasOwn(restored.sessions[0].messages[1].plan,'nonce'),false);
  assert.equal(Object.hasOwn(restored.sessions[0].messages[1].plan,'expiresAt'),false);
  const savedFile = join(directory,'agent-sessions.json');
  const mode = (await stat(savedFile)).mode & 0o777;
  if (process.platform !== 'win32') assert.equal(mode,0o600);
  assert.deepEqual(JSON.parse(await readFile(savedFile,'utf8')),restored);
});

test('desktop session storage isolates projects without storing their absolute roots', async t => {
  const directory = await mkdtemp(join(tmpdir(),'trellis-session-projects-'));
  t.after(() => rm(directory,{ recursive:true, force:true }));
  const alpha = createProjectSessionStore(directory,'/private/projects/alpha');
  const beta = createProjectSessionStore(directory,'/private/projects/beta');
  await alpha.save({ sessions:[{ id:'alpha', title:'Alpha', messages:[] }], activeSessionId:'alpha' });
  await beta.save({ sessions:[{ id:'beta', title:'Beta', messages:[] }], activeSessionId:'beta' });
  assert.equal((await alpha.load()).sessions[0].id,'alpha');
  assert.equal((await beta.load()).sessions[0].id,'beta');
  const entries = await readdir(join(directory,'agent-sessions'));
  assert.equal(entries.length,2);
  for (const entry of entries) assert.match(entry,/^[a-f0-9]{64}$/u);
  const data = entries.map(entry => readFile(join(directory,'agent-sessions',entry,'agent-sessions.json'),'utf8'));
  const contents = (await Promise.all(data)).join(' ');
  assert.equal(contents.includes('/private/projects/'),false);
});

test('session sanitizer refuses malformed state and bounds conversation data', () => {
  assert.deepEqual(sanitizeSessionState(null),{ version:1, sessions:[], activeSessionId:null });
  const sessions = Array.from({ length:25 },(_,index) => ({
    id:'s-'+index, title:'x'.repeat(200), messages:Array.from({ length:90 },() => ({ role:'system', text:'must not persist' }))
  }));
  const result = sanitizeSessionState({ sessions, activeSessionId:'missing' });
  assert.equal(result.sessions.length,20);
  assert.equal(result.sessions[0].title.length,120);
  assert.equal(result.sessions[0].messages.length,0);
  assert.equal(result.activeSessionId,'s-0');
});
