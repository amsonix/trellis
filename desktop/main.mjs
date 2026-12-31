import { fileURLToPath } from 'node:url';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { startProjectCenter } from '../src/remote/deployment/project.mjs';

const preloadPath = fileURLToPath(new URL('./preload.cjs', import.meta.url));

export function isAllowedCenterUrl(value, expected) {
  try {
    const target = new URL(value);
    const center = new URL(expected);
    return target.protocol === 'http:' && center.protocol === 'http:' &&
      target.hostname === '127.0.0.1' && center.hostname === '127.0.0.1' &&
      target.port !== '' && target.origin === center.origin &&
      target.username === '' && target.password === '';
  } catch {
    return false;
  }
}

export function desktopWindowOptions(preload = preloadPath) {
  return {
    width: 1360,
    height: 900,
    minWidth: 900,
    minHeight: 640,
    show: false,
    webPreferences: {
      preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  };
}

export function desktopSmokeProject(_argv = process.argv, env = process.env) {
  if (env.CI !== 'true' || env.GITHUB_ACTIONS !== 'true' || typeof env.TRELLIS_DESKTOP_SMOKE_PROJECT !== 'string') return null;
  return env.TRELLIS_DESKTOP_SMOKE_PROJECT;
}

const sessionLoadChannel = 'trellis:agent-sessions:load';
const sessionSaveChannel = 'trellis:agent-sessions:save';
const maxSessionFileBytes = 2 * 1024 * 1024;

function shortText(value, limit) {
  return typeof value === 'string' ? value.slice(0, limit) : '';
}

export function sanitizeSessionState(value) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.sessions)) {
    return { version:1, sessions:[], activeSessionId:null };
  }
  const sessions = value.sessions.slice(0, 20).flatMap(item => {
    if (!item || typeof item.id !== 'string' || !Array.isArray(item.messages)) return [];
    const session = {
      id:shortText(item.id,64),
      title:shortText(item.title,120) || '新会话',
      updatedAt:Number.isFinite(item.updatedAt) ? item.updatedAt : 0,
      messages:item.messages.slice(-80).flatMap(message => {
        if (!message || !['user','assistant'].includes(message.role) || typeof message.text !== 'string') return [];
        const safe = { role:message.role, text:message.text.slice(0,20000) };
        if (message.plan && typeof message.plan === 'object' && Array.isArray(message.plan.assignments)) {
          safe.plan = {
            kind:'plan',
            assignments:message.plan.assignments.slice(0,50).map(row => ({
              taskId:shortText(row?.taskId,64), host:shortText(row?.host,80), provider:shortText(row?.provider,80),
              model:shortText(row?.model,100), effort:shortText(row?.effort,40),
              writeDomains:Array.isArray(row?.writeDomains) ? row.writeDomains.slice(0,30).map(path => shortText(path,240)) : []
            })),
            maxRounds:Number.isInteger(message.plan.maxRounds) ? message.plan.maxRounds : null,
            timeoutMs:Number.isInteger(message.plan.timeoutMs) ? message.plan.timeoutMs : null,
            previewDigest:shortText(message.plan.previewDigest,128)
          };
        }
        return [safe];
      })
    };
    if (typeof item.runId === 'string' && /^[a-zA-Z0-9-]{1,128}$/u.test(item.runId)) session.runId = item.runId;
    return [session];
  });
  const activeSessionId = sessions.some(session => session.id === value.activeSessionId) ? value.activeSessionId : sessions[0]?.id || null;
  return { version:1, sessions, activeSessionId };
}

export function createSessionStore(directory) {
  const file = join(directory,'agent-sessions.json');
  return {
    async load() {
      try {
        const text = await readFile(file,'utf8');
        if (Buffer.byteLength(text) > maxSessionFileBytes) return { version:1, sessions:[], activeSessionId:null };
        return sanitizeSessionState(JSON.parse(text));
      } catch (error) {
        if (error.code === 'ENOENT' || error instanceof SyntaxError) return { version:1, sessions:[], activeSessionId:null };
        throw error;
      }
    },
    async save(value) {
      const state = sanitizeSessionState(value);
      const text = JSON.stringify(state);
      if (Buffer.byteLength(text) > maxSessionFileBytes) throw new Error('Agent session history exceeds the local storage limit');
      await mkdir(directory,{ recursive:true, mode:0o700 });
      const temporary = join(directory,'.agent-sessions-' + randomBytes(12).toString('hex') + '.tmp');
      try {
        await writeFile(temporary,text,{ flag:'wx', mode:0o600 });
        await rename(temporary,file);
      } finally {
        await rm(temporary,{ force:true });
      }
      return { saved:true, sessionCount:state.sessions.length };
    }
  };
}

export function createProjectSessionStore(userDataDirectory, projectRoot) {
  const key = createHash('sha256').update(projectRoot).digest('hex');
  return createSessionStore(join(userDataDirectory,'agent-sessions',key));
}

export function createDesktopController({ app, BrowserWindow, dialog, ipcMain = null, sessionStore = null, startCenter = startProjectCenter }) {
  if (!app || typeof BrowserWindow !== 'function' || !dialog || typeof startCenter !== 'function') {
    throw new TypeError('Electron app, BrowserWindow, dialog, and startCenter are required');
  }

  let center = null;
  let window = null;
  let shutdownPromise = null;
  let allowWindowClose = false;
  let allowAppQuit = false;
  let removeSessionHandlers = () => {};

  async function shutdown() {
    if (!center) return;
    if (!shutdownPromise) {
      const activeCenter = center;
      shutdownPromise = Promise.resolve().then(() => activeCenter.close()).then(() => {
        if (center === activeCenter) center = null;
        shutdownPromise = null;
      }, error => {
        shutdownPromise = null;
        throw error;
      });
    }
    return shutdownPromise;
  }

  async function openProject({ selectedRoot = null } = {}) {
    if (center || window) throw new Error('A Trellis project is already open');
    const picked = selectedRoot === null ? await dialog.showOpenDialog({ properties: ['openDirectory'] }) : null;
    if (picked?.canceled) return { canceled: true };
    const [root] = selectedRoot === null ? picked?.filePaths ?? [] : [selectedRoot];
    if (typeof root !== 'string' || root.length === 0) throw new Error('Choose an existing Trellis project directory');

    const projectSessions = typeof sessionStore === 'function' ? sessionStore(root) : sessionStore;
    center = await startCenter(root, 3);
    if (!center || typeof center.url !== 'string' || typeof center.close !== 'function' ||
        !isAllowedCenterUrl(center.url, center.url)) {
      const invalidCenter = center;
      await invalidCenter?.close?.();
      if (center === invalidCenter) center = null;
      throw new Error('Project center did not provide a valid loopback URL');
    }

    const projectCenter = center;
    let nextWindow;
    try {
      nextWindow = new BrowserWindow(desktopWindowOptions());
      window = nextWindow;
      if (ipcMain && projectSessions) {
        const allowedSender = event => event.sender === nextWindow.webContents &&
          isAllowedCenterUrl(event.senderFrame?.url || event.sender.getURL(),projectCenter.url);
        const load = async event => {
          if (!allowedSender(event)) throw new Error('Agent session access refused');
          return projectSessions.load();
        };
        const save = async (event,value) => {
          if (!allowedSender(event)) throw new Error('Agent session access refused');
          return projectSessions.save(value);
        };
        ipcMain.handle(sessionLoadChannel,load);
        ipcMain.handle(sessionSaveChannel,save);
        removeSessionHandlers = () => {
          ipcMain.removeHandler(sessionLoadChannel);
          ipcMain.removeHandler(sessionSaveChannel);
        };
      }
      nextWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      nextWindow.webContents.on('will-navigate', (event, url) => {
        if (!isAllowedCenterUrl(url, projectCenter.url)) event.preventDefault();
      });
      nextWindow.webContents.on('will-attach-webview', event => event.preventDefault());
      nextWindow.on('close', event => {
        if (allowWindowClose) return;
        event.preventDefault();
        void shutdown().then(() => {
          allowWindowClose = true;
          nextWindow.close();
        }).catch(error => {
          dialog.showErrorBox('Trellis is still running', 'The local project center could not be confirmed as stopped. Keep this window open and retry.\n' + error.message);
        });
      });
      nextWindow.on('closed', () => {
        removeSessionHandlers();
        removeSessionHandlers = () => {};
        if (window === nextWindow) window = null;
        allowWindowClose = false;
      });

      await nextWindow.loadURL(projectCenter.url);
      app.addRecentDocument?.(root);
      nextWindow.show();
    } catch (error) {
      try { await shutdown(); } catch (closeError) {
        dialog.showErrorBox('Trellis could not start', 'The project center failed to open and could not be confirmed as stopped.\n' + closeError.message);
      }
      nextWindow?.destroy();
      window = null;
      throw error;
    }
    return { canceled: false, window: nextWindow };
  }

  function installQuitGuard() {
    app.on('before-quit', event => {
      if (allowAppQuit) return;
      event.preventDefault();
      void shutdown().then(() => {
        allowAppQuit = true;
        app.quit();
      }).catch(error => {
        dialog.showErrorBox('Trellis is still running', 'The local project center could not be confirmed as stopped. Quit was canceled.\n' + error.message);
      });
    });
  }

  return { openProject, shutdown, installQuitGuard };
}

if (process.versions.electron) {
  const { app, BrowserWindow, dialog, ipcMain, Menu } = await import('electron');
  const controller = createDesktopController({ app, BrowserWindow, dialog, ipcMain,
    sessionStore:root => createProjectSessionStore(app.getPath('userData'),root) });
  installProjectMenu({ app, Menu, openProject:() => controller.openProject() });
  controller.installQuitGuard();
  app.whenReady().then(async () => {
    const smokeProject = desktopSmokeProject();
    if (smokeProject !== null) {
      process.stdout.write('Trellis desktop smoke starting\n');
      try {
        const result = await controller.openProject({ selectedRoot:smokeProject });
        process.stdout.write('Trellis desktop smoke window loaded\n');
        if (result.canceled) throw new Error('Smoke project selection was canceled');
        const response = await fetch(result.window.webContents.getURL() + 'api/v1/snapshot',{ headers:{ 'X-Trellis-Cluster':'1' } });
        if (!response.ok) throw new Error('Project center snapshot returned HTTP ' + response.status);
        const snapshot = await response.json();
        process.stdout.write('Trellis desktop smoke snapshot loaded\n');
        if (snapshot.mode !== 'project') throw new Error('Project center did not return project mode');
        process.stdout.write('Trellis desktop smoke passed: project center loaded\n');
        await controller.shutdown();
        app.exit(0);
      } catch (error) {
        process.stderr.write('Trellis desktop smoke failed: ' + error.message + '\n');
        try { await controller.shutdown(); } catch {}
        app.exit(2);
      }
      return;
    }
    try {
      const result = await controller.openProject();
      if (result.canceled) app.quit();
    } catch (error) {
      dialog.showErrorBox('Cannot open Trellis project', error.message);
      app.quit();
    }
  });
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void controller.openProject().catch(error => dialog.showErrorBox('Cannot open Trellis project', error.message));
    }
  });
}

export function installProjectMenu({ app, Menu, openProject }) {
  if (!app || !Menu || typeof openProject !== 'function') throw new TypeError('app, Menu and openProject are required');
  const menu = Menu.buildFromTemplate([{ label:'File', submenu:[
    { label:'Open Trellis project…', accelerator:'CmdOrCtrl+O', click:() => { void openProject(); } },
    { type:'separator' },
    { role:'recentdocuments' },
    { role:'clearrecentdocuments' }
  ] }]);
  Menu.setApplicationMenu(menu);
  return menu;
}
