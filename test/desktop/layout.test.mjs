import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const asset = path => readFile(new URL('../../src/remote/panel-assets/' + path, import.meta.url), 'utf8');
const chrome = process.env.CHROME_BIN || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);

test('workspace landmarks and accessible controls remain linked', async () => {
  const html = await asset('index.html');
  for (const [,id] of html.matchAll(/aria-controls="([^"]+)"/g)) assert.ok(html.includes('id="' + id + '"'));
  assert.match(html, /id="agent-messages"[^>]*role="log"/);
  assert.match(html, /id="agent-confirm"[^>]*disabled/);
});

// Runs inside a temporary, offline page with real panel code and deferred fetches.
async function exercise(narrow, desktopStore = false) {
  const get = id => document.getElementById(id);
  const click = id => get(id).click();
  const tick = () => new Promise(resolve => setTimeout(resolve, 10));
  const errors = [];
  const check = (cond, msg) => { if (!cond) errors.push(msg); };
  const hit = id => {
    const el = get(id), rect = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(rect.x + rect.width/2, rect.y + rect.height/2));
  };
  const history = () => desktopStore ? window.__sessionDisk.sessions : JSON.parse(sessionStorage.getItem('trellis.agent.sessions'));
  const input = get('agent-input');
  const enter = isComposing => input.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,isComposing}));
  const runId = 'run-0123456789abcdef';
  const result = {kind:'result', runId, phase:'completed', tasks:[{taskId:'T-001',receiptStatus:'unverified',verified:false}]};
  const requests = [];
  window.fetch = url => new Promise(resolve => {
    requests.push({url, reply:value => resolve(Response.json(value))});
  });
  const respond = async (route, value) => {
    const request = requests.shift();
    check(request?.url === '/api/v1/agent/' + route, 'unexpected request: ' + route);
    request?.reply(value);
    await tick();
  };
  if (desktopStore) {
    await tick();
    check(history()[0]?.id === 'persisted-session','desktop history was not restored');
    check(get('agent-confirm').disabled,'restored desktop history reused authorization');
    check(!get('agent-refresh').disabled,'restored desktop run cannot be inspected');
  }
  const sendPlan = async () => {
    input.value = '安排任务';
    enter(true);
    check(!requests.length, 'IME Enter submitted');
    enter(false);
    await respond('message',{kind:'plan', nonce:'a'.repeat(32), expiresAt:Date.now()+60000,
      assignments:[{taskId:'T-001',writeDomains:['src']}], maxRounds:1, timeoutMs:1000, previewDigest:'b'.repeat(64)});
  };
  check(hit('agent-send') && input.clientWidth > (narrow ? innerWidth * .7 : 520), 'composer too small or covered');
  document.querySelector('[data-view="activity"]').click();
  check(get('activity-view').hidden === false && get('agent-messages').hidden,'activity navigation did not switch views');
  document.querySelector('[data-view="review"]').click();
  check(get('review-view').hidden === false && get('activity-view').hidden,'review navigation did not switch views');
  document.querySelector('[data-view="chat"]').click();
  check(get('agent-form').hidden === false && get('review-view').hidden,'chat navigation did not restore composer');
  for (const [toggle,control] of [['toggle-sessions','new-session'],['toggle-inspector','agent-refresh']]) {
    click(toggle);
    if (!narrow) click(toggle);
    check(hit(control) && get('drawer-backdrop').hidden !== narrow, 'covered: ' + control);
    if (narrow) {
      document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));
      check(get('drawer-backdrop').hidden && document.activeElement === get(toggle),'Escape focus');
    }
  }
  const newSession = () => { if (narrow) click('toggle-sessions'); click('new-session'); };
  for (let i=0; i<3; i++) newSession();
  if (desktopStore) await tick();
  check(document.querySelectorAll('#agent-timeline .empty').length === 1,'duplicate empty states');
  await sendPlan();
  const owner = history()[0].id;
  if (narrow) click('toggle-inspector');
  click('agent-confirm'); click('agent-confirm');
  if (narrow) click('close-inspector');
  newSession();
  await respond('confirm',result);
  check(history().find(s => s.id === owner)?.runId === runId,'missing original run');
  check(!history()[0].runId && !history()[0].messages.length && get('agent-refresh').disabled,'wrong conversation');
  check(!requests.length,'stale polling or replay');
  if (desktopStore) check(window.__sessionDisk.activeSessionId === history()[0]?.id,'desktop session save did not finish');
  if (narrow) click('toggle-sessions');
  document.querySelectorAll('.session-item')[1].click();
  check(document.querySelector('.inline-plan') && get('agent-confirm').disabled,'history lost plan or restored authorization');
  click('agent-refresh');
  newSession();
  await respond('result',result);
  check(!get('agent-timeline').textContent.includes(runId),'stale result');
  await sendPlan();
  click('agent-clear');
  check(get('agent-confirm').disabled,'clear retained authorization');
  return errors.join(', ') || 'PASS';
}

for (const [width, height, scale] of [[1360,900,1],[752,820,1.5],[390,740,2]]) {
  test('Agent layout, focus and delayed replies at ' + width + ' @' + scale, {skip:chrome ? false : 'Set CHROME_BIN for browser tests'}, async t => {
    const dir = await mkdtemp(join(tmpdir(),'trellis-layout-'));
    t.after(() => rm(dir,{recursive:true,force:true,maxRetries:5}));
    const page = join(dir,'fixture.html');
    const [html, css, js] = await Promise.all(['index.html','panel.css','panel.mjs'].map(asset));
    const source = html.replace('<link rel="stylesheet" href="/panel.css">', () => '<style>' + css + '</style>')
      .replace('<script type="module" src="/panel.mjs"></script>', () =>
        '<script>window.fetch = async () => Response.json({mode:"project",workers:[],tasks:[]})</script>' +
        '<script type="module">' + js + '</script><script type="module">(' + exercise + ')(' + (width<=1100) + ')' +
        '.catch(e=>e.message).then(value=>document.body.textContent=value)</script>');
    await writeFile(page,source);
    const {stdout} = await promisify(execFile)(chrome,['--headless','--disable-background-networking','--no-first-run',
      '--user-data-dir='+join(dir,'profile'),'--window-size='+width+','+height,'--force-device-scale-factor='+scale,
      '--virtual-time-budget=1500','--dump-dom',pathToFileURL(page).href],{timeout:30000});
    assert.equal(stdout.match(/<body>([^<]*)/)[1].trim(), 'PASS');
  });
}

test('Electron bridge restores conversations but never an old authorization', { skip:chrome ? false : 'Set CHROME_BIN for browser tests' }, async t => {
  const dir = await mkdtemp(join(tmpdir(),'trellis-desktop-bridge-'));
  t.after(() => rm(dir,{recursive:true,force:true,maxRetries:5}));
  const page = join(dir,'bridge.html');
  const [html,css,js] = await Promise.all(['index.html','panel.css','panel.mjs'].map(asset));
  const bridge = '<script>window.__sessionDisk={sessions:[{id:"persisted-session",title:"Restored conversation",updatedAt:1,runId:"run-0123456789abcdef",messages:[{role:"assistant",text:"Previous plan",plan:{kind:"plan",assignments:[{taskId:"T-001"}],maxRounds:1,timeoutMs:1000,previewDigest:"digest"}}]}],activeSessionId:"persisted-session"};window.trellisDesktop={loadSessions:async()=>structuredClone(window.__sessionDisk),saveSessions:async value=>{window.__sessionDisk=structuredClone(value);return {saved:true}}}</script>';
  const verify = 'async function verifyBridge(){await new Promise(resolve=>setTimeout(resolve,20));const title=document.getElementById("workspace-title").textContent;if(title!=="Restored conversation")return "history not restored";if(!document.getElementById("agent-confirm").disabled)return "old authorization restored";if(document.getElementById("agent-refresh").disabled)return "run history missing";document.getElementById("new-session").click();await new Promise(resolve=>setTimeout(resolve,20));if(window.__sessionDisk.sessions.length!==2)return "new session not persisted";if(window.__sessionDisk.activeSessionId!==document.querySelector(".session-item.active")?.dataset.sessionId)return "active session not saved";return "PASS"}';
  const source = html.replace('<link rel="stylesheet" href="/panel.css">',()=>'<style>'+css+'</style>')
    .replace('<script type="module" src="/panel.mjs"></script>',()=>bridge+'<script>window.fetch=async()=>Response.json({mode:"project",workers:[],tasks:[]})</script>'+
      '<script type="module">'+js+'</script><script type="module">('+verify+')().catch(e=>e.message).then(value=>document.body.textContent=value)</script>');
  await writeFile(page,source);
  const {stdout}=await promisify(execFile)(chrome,['--headless','--disable-background-networking','--no-first-run',
    '--user-data-dir='+join(dir,'profile'),'--window-size=900,700','--virtual-time-budget=1500','--dump-dom',pathToFileURL(page).href],{timeout:30000});
  assert.equal(stdout.match(/<body>([^<]*)/)[1].trim(),'PASS',stdout.slice(-1500));
});
