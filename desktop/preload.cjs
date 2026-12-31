'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// The renderer can persist conversation history only. It cannot choose paths,
// read files, launch processes or reuse a saved execution authorization.
contextBridge.exposeInMainWorld('trellisDesktop', Object.freeze({
  loadSessions: () => ipcRenderer.invoke('trellis:agent-sessions:load'),
  saveSessions: value => ipcRenderer.invoke('trellis:agent-sessions:save', value)
}));
