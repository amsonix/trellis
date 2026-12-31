import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDesktopController, desktopSmokeProject, desktopWindowOptions, installProjectMenu, isAllowedCenterUrl } from '../../desktop/main.mjs';
import { assertPackagedEntries, normalizeAsarFiles, removeInstallerSmokeDirectory } from '../../scripts/desktop/package-audit.mjs';
import { desktopBuildArguments } from '../../scripts/desktop/build.mjs';
import { desktopSmokeArguments } from '../../scripts/desktop/smoke-arguments.mjs';
import { createSampleBoard } from '../../src/remote/cluster/fixture.mjs';

class FakeWindow extends EventEmitter {
  constructor(options) {
    super();
    this.options = options;
    this.loaded = null;
    this.shown = false;
    this.destroyed = false;
    this.webContents = new EventEmitter();
    this.webContents.setWindowOpenHandler = handler => { this.webContents.windowOpenHandler = handler; };
    this.webContents.getURL = () => this.loaded;
  }
  async loadURL(url) { this.loaded = url; }
  show() { this.shown = true; }
  close() {
    let prevented = false;
    this.emit('close', { preventDefault() { prevented = true; } });
    if (!prevented) this.emit('closed');
  }
  destroy() { this.destroyed = true; this.emit('closed'); }
}

function makeHarness({ selection = { canceled: false, filePaths: ['/tmp/existing-project'] }, startCenter } = {}) {
  const app = new EventEmitter();
  app.quitCount = 0;
  app.recent = [];
  app.addRecentDocument = path => app.recent.push(path);
  app.quit = () => { app.quitCount += 1; };
  const dialog = {
    showOpenDialog: async () => selection,
    errors: [],
    showErrorBox(title, detail) { this.errors.push({ title, detail }); }
  };
  const windows = [];
  const BrowserWindow = class extends FakeWindow {
    constructor(options) { super(options); windows.push(this); }
  };
  return { app, dialog, windows, BrowserWindow, controller: createDesktopController({ app, BrowserWindow, dialog, startCenter }) };
}

test('desktop window has isolated and sandboxed renderer without Node integration', () => {
  const options = desktopWindowOptions('/tmp/preload.cjs');
  assert.equal(options.width, 1360);
  assert.equal(options.webPreferences.preload, '/tmp/preload.cjs');
  assert.equal(options.webPreferences.contextIsolation, true);
  assert.equal(options.webPreferences.sandbox, true);
  assert.equal(options.webPreferences.nodeIntegration, false);
  assert.equal(options.webPreferences.webSecurity, true);
  assert.equal(options.webPreferences.allowRunningInsecureContent, false);
});

test('packaged desktop smoke mode requires explicit CI markers and project argument', () => {
  assert.equal(desktopSmokeProject([], { CI:'true', GITHUB_ACTIONS:'true', TRELLIS_DESKTOP_SMOKE_PROJECT:'/tmp/project' }), '/tmp/project');
  assert.equal(desktopSmokeProject([], { CI:'true', GITHUB_ACTIONS:'true' }), null);
  assert.equal(desktopSmokeProject([], { CI:'true', GITHUB_ACTIONS:'false', TRELLIS_DESKTOP_SMOKE_PROJECT:'/tmp/project' }), null);
  assert.equal(desktopSmokeProject([], { CI:'false', GITHUB_ACTIONS:'true', TRELLIS_DESKTOP_SMOKE_PROJECT:'/tmp/project' }), null);
});

test('Linux x64 build selects AppImage and deb on Linux and refuses another host', () => {
  assert.deepEqual(desktopBuildArguments('linux','linux'),['--linux']);
  assert.throws(() => desktopBuildArguments('linux','darwin'),/must be built on Linux/u);
  assert.throws(() => desktopBuildArguments('unknown','linux'),/Usage:/u);
});

test('Linux packages define a maintainer so deb metadata can be built', async () => {
  const config = await readFile(new URL('../../scripts/desktop/electron-builder.yml', import.meta.url), 'utf8');
  assert.match(config, /^linux:\n(?:.*\n)*?  maintainer: Trellis maintainers$/mu);
  assert.match(config, /^linux:\n(?:.*\n)*?  artifactName: Trellis-\$\{version\}-\$\{arch\}\.\$\{ext\}$/mu);
});

test('Linux GUI smoke disables Chromium sandbox only for the marked CI launch', () => {
  assert.deepEqual(desktopSmokeArguments('linux',{ CI:'true',GITHUB_ACTIONS:'true',TRELLIS_DESKTOP_SMOKE_PROJECT:'/tmp/project' }),['--no-sandbox']);
  assert.deepEqual(desktopSmokeArguments('linux',{ CI:'true',GITHUB_ACTIONS:'false',TRELLIS_DESKTOP_SMOKE_PROJECT:'/tmp/project' }),[]);
  assert.deepEqual(desktopSmokeArguments('linux',{ CI:'true',GITHUB_ACTIONS:'true' }),[]);
  assert.deepEqual(desktopSmokeArguments('darwin',{ CI:'true',GITHUB_ACTIONS:'true',TRELLIS_DESKTOP_SMOKE_PROJECT:'/tmp/project' }),[]);
});

test('package audit normalizes Windows asar paths and keeps a negative control', () => {
  const files = normalizeAsarFiles('\\desktop\\main.mjs\r\n/desktop/preload.cjs\r\n/src/runtime/project-worker-child.mjs');
  assert.ok(files.includes('/desktop/main.mjs'));
  assert.throws(() => assertPackagedEntries(files), /missing/);
});

test('installer smoke cleanup retries transient Windows locks and rejects permanent errors', async () => {
  let calls = 0;
  await removeInstallerSmokeDirectory('unused', {
    attempts:2,
    retryDelay:0,
    remove:async () => {
      calls += 1;
      if (calls < 3) throw Object.assign(new Error('locked'), { code:'EBUSY' });
    }
  });
  assert.equal(calls,3);
  let permanentCalls = 0;
  await assert.rejects(removeInstallerSmokeDirectory('unused', {
    attempts:5,
    retryDelay:0,
    remove:async () => {
      permanentCalls += 1;
      throw Object.assign(new Error('denied'), { code:'EACCES' });
    }
  }), /denied/u);
  assert.equal(permanentCalls,1,'permanent cleanup failures must not be hidden or retried');
});

test('loopback URL guard accepts only the active center origin', () => {
  const expected = 'http://127.0.0.1:49152/';
  assert.equal(isAllowedCenterUrl('http://127.0.0.1:49152/', expected), true);
  for (const value of ['https://127.0.0.1:49152/', 'http://localhost:49152/', 'http://127.0.0.2:49152/', 'http://127.0.0.1:49153/', 'http://127.0.0.1:49152.evil.test/', 'http://user@127.0.0.1:49152/', 'file:///tmp/index.html', 'javascript:alert(1)']) {
    assert.equal(isAllowedCenterUrl(value, expected), false, value);
  }
});

test('project picker cancellation starts no project center or window', async () => {
  let starts = 0;
  const harness = makeHarness({ selection: { canceled: true, filePaths: [] }, startCenter: async () => { starts += 1; } });
  assert.deepEqual(await harness.controller.openProject(), { canceled: true });
  assert.equal(starts, 0);
  assert.equal(harness.windows.length, 0);
});

test('valid existing project opens only its loopback center with window protections', async () => {
  const started = { url: 'http://127.0.0.1:49152/', close: async () => {} };
  const roots = [];
  const harness = makeHarness({ startCenter: async root => { roots.push(root); return started; } });
  await harness.controller.openProject();
  assert.deepEqual(roots, ['/tmp/existing-project']);
  assert.equal(harness.windows.length, 1);
  const window = harness.windows[0];
  assert.equal(window.loaded, started.url);
  assert.equal(window.shown, true);
  assert.deepEqual(harness.app.recent,['/tmp/existing-project']);
  assert.deepEqual(window.webContents.windowOpenHandler(), { action: 'deny' });
  let prevented = false;
  window.webContents.emit('will-navigate', { preventDefault() { prevented = true; } }, 'https://example.test/');
  assert.equal(prevented, true);
});

test('desktop menu exposes project selection and native recent documents', async () => {
  const app = {};
  let template;
  const Menu = {
    buildFromTemplate(value) { template = value; return { template:value }; },
    setApplicationMenu(value) { this.current = value; }
  };
  let opened = 0;
  const menu = installProjectMenu({ app, Menu, openProject:async () => { opened += 1; } });
  assert.equal(Menu.current,menu);
  assert.ok(template[0].submenu.some(item => item.role === 'recentdocuments'));
  template[0].submenu.find(item => item.label === 'Open Trellis project…').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(opened,1);
});

test('session IPC is limited to the active loopback window and removed on close', async () => {
  const handlers = new Map();
  const ipcMain = {
    handle(channel, handler) { assert.equal(handlers.has(channel),false); handlers.set(channel,handler); },
    removeHandler(channel) { handlers.delete(channel); }
  };
  const values = { version:1, sessions:[], activeSessionId:null };
  const sessionStore = { async load() { return values; }, async save(next) { Object.assign(values,next); return { saved:true }; } };
  const harness = makeHarness({
    startCenter:async () => ({ url:'http://127.0.0.1:49152/', close:async () => {} })
  });
  const controller = createDesktopController({
    app:harness.app, BrowserWindow:harness.BrowserWindow, dialog:harness.dialog,
    ipcMain, sessionStore,
    startCenter:async () => ({ url:'http://127.0.0.1:49152/', close:async () => {} })
  });
  await controller.openProject();
  const window = harness.windows[0];
  const load = handlers.get('trellis:agent-sessions:load');
  const save = handlers.get('trellis:agent-sessions:save');
  assert.equal(typeof load,'function');
  const trusted = { sender:window.webContents, senderFrame:{ url:'http://127.0.0.1:49152/' } };
  assert.deepEqual(await load(trusted),values);
  assert.deepEqual(await save(trusted,{ version:1, sessions:[{ id:'one' }], activeSessionId:'one' }),{ saved:true });
  assert.equal(values.activeSessionId,'one');
  await assert.rejects(load({ sender:window.webContents, senderFrame:{ url:'https://example.test/' } }),/refused/);
  await assert.rejects(save({ sender:{}, senderFrame:{ url:'http://127.0.0.1:49152/' } },{}),/refused/);
  await controller.shutdown();
  window.emit('closed');
  assert.equal(handlers.size,0);
});

test('invalid project center is closed and never loaded', async () => {
  let closes = 0;
  const harness = makeHarness({ startCenter: async () => ({ url: 'https://example.test/', close: async () => { closes += 1; } }) });
  await assert.rejects(harness.controller.openProject(), /valid loopback URL/);
  assert.equal(closes, 1);
  assert.equal(harness.windows.length, 0);
});

test('closing the desktop window waits for the project center to stop', async () => {
  let closeCount = 0;
  const harness = makeHarness({ startCenter: async () => ({ url: 'http://127.0.0.1:49152/', close: async () => { closeCount += 1; } }) });
  await harness.controller.openProject();
  const window = harness.windows[0];
  window.close();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(closeCount, 1);
  assert.equal(window.destroyed, false);
});

test('failed shutdown leaves the window open and does not retry or clear the center', async () => {
  let closeCount = 0;
  const harness = makeHarness({ startCenter: async () => ({ url: 'http://127.0.0.1:49152/', close: async () => { closeCount += 1; throw new Error('still active'); } }) });
  await harness.controller.openProject();
  const window = harness.windows[0];
  window.close();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(closeCount, 1);
  assert.equal(window.destroyed, false);
  assert.match(harness.dialog.errors[0].detail, /still active/);
  assert.equal(harness.dialog.errors.length, 1);
});

test('window construction failure still shuts down the local project center', async () => {
  let closes = 0;
  const app = new EventEmitter();
  const dialog = { showOpenDialog: async () => ({ canceled: false, filePaths: ['/tmp/project'] }), showErrorBox() {} };
  const controller = createDesktopController({
    app,
    dialog,
    BrowserWindow: class { constructor() { throw new Error('window unavailable'); } },
    startCenter: async () => ({ url: 'http://127.0.0.1:49152/', close: async () => { closes += 1; } })
  });
  await assert.rejects(controller.openProject(), /window unavailable/);
  assert.equal(closes, 1);
});

test('app quit is held until the project center confirms shutdown', async () => {
  let closeCount = 0;
  const harness = makeHarness({ startCenter: async () => ({ url: 'http://127.0.0.1:49152/', close: async () => { closeCount += 1; } }) });
  harness.controller.installQuitGuard();
  await harness.controller.openProject();
  let prevented = false;
  harness.app.emit('before-quit', { preventDefault() { prevented = true; } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(prevented, true);
  assert.equal(closeCount, 1);
  assert.equal(harness.app.quitCount, 1);
});

const integration = process.getuid ? test : test.skip;

integration('real project center opens an existing board, releases its port and removes only its own lock', async t => {
  const base = await mkdtemp(join(tmpdir(), 'trellis-desktop-'));
  const root = await createSampleBoard(base);
  const stateBefore = await readFile(join(root, '.trellis/state.json'), 'utf8');
  const auditBefore = await readFile(join(root, '.trellis/audit.jsonl'), 'utf8');
  const harness = makeHarness({ selection: { canceled: false, filePaths: [root] } });
  t.after(async () => { try { await harness.controller.shutdown(); } finally { await rm(base, { recursive:true, force:true }); } });
  await harness.controller.openProject();
  const url = harness.windows[0].loaded;
  assert.equal(new URL(url).hostname, '127.0.0.1');
  const response = await fetch(url + '/api/v1/snapshot', { headers: { 'X-Trellis-Cluster': '1' } });
  assert.equal(response.status, 200);
  const state = await response.json();
  assert.equal(state.mode, 'project');
  assert.equal(state.runtime.phase, 'idle');
  assert.equal(state.workers[0].workerId, 'local');
  assert.equal((await readdir(join(root, '.trellis'))).includes('project-worker.lock'), true);
  await harness.controller.shutdown();
  assert.equal((await readdir(join(root, '.trellis'))).includes('project-worker.lock'), false);
  assert.equal(await readFile(join(root, '.trellis/state.json'), 'utf8'), stateBefore);
  assert.equal(await readFile(join(root, '.trellis/audit.jsonl'), 'utf8'), auditBefore);
  await assert.rejects(fetch(url + '/api/v1/snapshot', { headers: { 'X-Trellis-Cluster': '1' } }));
});

integration('non-project and incomplete project are refused without initialization or writes', async t => {
  const base = await mkdtemp(join(tmpdir(), 'trellis-desktop-invalid-'));
  t.after(() => rm(base, { recursive: true, force: true }));
  const plain = join(base, 'plain');
  const incomplete = join(base, 'incomplete');
  await mkdir(plain);
  await mkdir(join(incomplete, '.trellis'), { recursive: true });
  for (const root of [plain, incomplete]) {
    const before = await readdir(root, { recursive: true });
    const harness = makeHarness({ selection: { canceled: false, filePaths: [root] } });
    await assert.rejects(harness.controller.openProject());
    assert.equal(harness.windows.length, 0);
    assert.deepEqual(await readdir(root, { recursive: true }), before);
  }
});
