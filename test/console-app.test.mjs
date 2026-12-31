import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Exercise the browser entry point without a dependency or a running browser.
// Only expose text insertion and the controls present in the shipped page.
async function page(t) {
  const html = await readFile(new URL('../src/console/index.html', import.meta.url), 'utf8');
  const controls = new Map();
  class Element {
    dataset = {};
    children = [];
    value = '';
    listeners = {};
    addEventListener(name, fn) { this.listeners[name] = fn; }
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children = items; }
    get textContent() { return this.children.map(child => child.textContent ?? child).join(''); }
    set textContent(text) { this.replaceChildren(String(text)); }
    setAttribute(key, value) { this[key] = value; }
    focus() { document.activeElement = this; }
    scrollIntoView() {}
    get isConnected() { return nodes().includes(this); }
    get classList() { return { contains: name => this.className === name }; }
    closest(selector) { return selector === 'button[data-task]' && this.dataset.task ? this : null; }
  }
  for (const [, id] of html.matchAll(/ id="([^"]+)"/g)) controls.set(id, new Element());
  const descendants = el => el.children.filter(c => c instanceof Element).flatMap(c => [c, ...descendants(c)]);
  const nodes = () => [...controls.values()].flatMap(descendants);
  const document = Object.assign(new Element(), {
    activeElement: new Element(), getElementById: id => controls.get(id), createElement: () => new Element(),
    querySelectorAll(selector) {
      assert.equal(selector, '[data-task]');
      return nodes().filter(n => n.dataset.task);
    },
    querySelector(selector) {
      assert.equal(selector, '[aria-pressed="true"]');
      return nodes().find(n => n['aria-pressed'] === 'true');
    }
  });
  for (const [key, value] of Object.entries({ document, matchMedia: () => ({ matches: false }) })) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => original ? Object.defineProperty(globalThis, key, original) : delete globalThis[key]);
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  return { document, control: document.getElementById, descendants };
}

test('Console entry renders evidence, follows inbox links and expires process data independently of leases', async t => {
  const { document, control, descendants } = await page(t);
  const base = { role: 'executor', priority: 'high', scope: ['src/ui'], children: [], reports: [], evidence: [] };
  const first = { ...base, id: 'T-001', title: 'Upstream', status: 'done', dependsOn: [], acceptance: 'Free text' };
  const second = {
    ...base, id: 'T-002', title: '<img> 中文', status: 'in_progress', dependsOn: ['T-001'],
    reports: ['RP-002'], lease: { actor: 'executor:test', domains: ['src/ui'] },
    criteria: { items: [{ id: 'A1', text: 'One', covered: true }, { id: 'A2', text: 'Two', covered: false }] },
    evidence: [{ id: 'EV-pass', proves: ['A1'], verdict: 'pass' }]
  };
  let now = 10000, refresh, busy = false;
  const data = {
    version: 1, project: { name: 'Fixture' }, stage: 'executing', next: { kind: 'tasks', tasks: ['T-002'] },
    counts: { done: 1, total: 2 }, tasks: [first, second], gates: [{ id: 'G5', status: 'pending' }],
    inbox: { decisions: [{ id: 'R-001', task: 'T-002' }] },
    attempts: [{ taskId: 'T-002', host: 'mock', phase: 'running', modelStatus: 'requested',
      observedAt: now, expiresAt: now + 6000, runId: 'run-fixture', attemptId: 'attempt-fixture' }]
  };
  const timers = new Set();
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setInterval', fn => { if (fn.name === 'refresh') refresh = fn; });
  t.mock.method(globalThis, 'setTimeout', (fn, ms) => {
    const timer = { fn, at: now + ms };
    timers.add(timer);
    return timer;
  });
  t.mock.method(globalThis, 'clearTimeout', timer => timers.delete(timer));
  const controlRequests = [];
  let csrf = 'n'.repeat(64);
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    if (url === '/api/v1/control/session') return { ok:true, json:() => ({version:1,csrfNonce:csrf}) };
    if (url === '/api/v1/control/status') return { ok:true, json:() => ({phase:'idle',runId:null,tasks:[]}) };
    if (String(url).startsWith('/api/v1/control/')) {
      const action = String(url).split('/').at(-1);
      controlRequests.push({action,options});
      csrf = String(controlRequests.length).padStart(64,'n');
      const result = action === 'preview' ? {phase:'preview',confirmation:'one-use',maxRounds:4,timeoutMs:120000,
        notice:'Charges may apply.',assignments:[{taskId:'T-002',host:'dsh',requested:'configured',writeDomains:['src/ui']}]}
        : action === 'start' ? {phase:'running',runId:'run-ui',tasks:['T-002']}
        : action === 'pause' ? {phase:'pausing',runId:'run-ui'} : {phase:'canceling',runId:'run-ui'};
      return {ok:true,json:() => result,headers:{get:name => name === 'x-trellis-console-csrf' ? csrf : null}};
    }
    return busy ? { ok:false,status:503 } : {
      ok:true,json:() => structuredClone({ ...data,sampledAt:new Date(now).toISOString() })
    };
  });
  await import('../src/console/app.mjs');
  await Promise.resolve();
  await Promise.resolve();
  const detail = control('detail');
  assert.match(control('connection').textContent, /Online/);
  assert.match(detail.textContent, /Upstream.*Free text/);
  control('filter').value = 'done';
  control('filter').listeners.change();
  assert.equal(control('count').textContent, '1');
  control('search').value = 'RP-002';
  control('search').listeners.input();
  assert.match(control('list').textContent, /No matching tasks/);
  assert.equal(detail.textContent, 'No task selected');

  const jump = descendants(control('inbox')).find(n => n.dataset.task === 'T-002');
  document.listeners.click({ target: jump });
  assert.equal(control('search').value, '');
  assert.equal(control('filter').value, '');
  assert.equal(document.activeElement.dataset.task, 'T-002');
  const previousRow = document.activeElement;
  assert.match(detail.textContent, /<img> 中文.*mock.*running.*requested · Unverified/);
  assert.match(detail.textContent, /A1 · Covered.*EV-pass.*A2 · Uncovered.*Missing evidence/);
  assert.match(detail.textContent, /T-001.*executor:test.*RP-002/);

  control('assignments').value = 'T-002:dsh:configured';
  await control('preview-run').listeners.click();
  assert.equal(control('start-run').disabled,false);
  const plan = control('control-plan').textContent;
  for (const item of ['T-002','dsh','configured','src/ui','4','120000','Charges may apply.']) assert.ok(plan.includes(item),item);
  assert.ok(!plan.includes('one-use'));
  control('assignments').value = 'T-001:dsh:configured';
  control('assignments').listeners.input();
  assert.equal(control('start-run').disabled,true);
  assert.equal(control('control-plan').textContent,'');
  control('assignments').value = 'T-002:dsh:configured';
  await control('preview-run').listeners.click();
  await control('start-run').listeners.click();
  await control('pause-run').listeners.click();
  await control('cancel-run').listeners.click();
  assert.deepEqual(controlRequests.map(item => item.action),['preview','preview','start','pause','cancel']);
  assert.equal(JSON.parse(controlRequests[0].options.body).assign,'T-002:dsh:configured');
  assert.equal(JSON.parse(controlRequests[2].options.body).confirmation,'one-use');
  assert.equal(JSON.parse(controlRequests[3].options.body).runId,'run-ui');
  assert.match(controlRequests[0].options.headers['x-trellis-console-csrf'],/^n{64}$/);

  now += 2000;
  second.title = 'Updated';
  await refresh();
  assert.match(detail.textContent, /Updated/);
  assert.match(control('connection').textContent, /Online/);
  assert.notEqual(document.activeElement, previousRow);
  assert.equal(document.activeElement, document.querySelector('[aria-pressed="true"]'));
  now += 4000;
  const expiry = [...timers].filter(timer => timer.at === now);
  assert.equal(expiry.length, 1);
  expiry[0].fn();
  assert.match(detail.textContent, /Unknown.*Unverified.*executor:test/);
  assert.doesNotMatch(detail.textContent, /running|attempt-fixture/);
  busy = true;
  await refresh();
  assert.match(control('connection').textContent, /Snapshot busy.*Retrying/);
  now += 4000;
  await refresh();
  assert.match(control('connection').textContent, /Data expired/);
  assert.match(detail.textContent, /Updated/);
});
