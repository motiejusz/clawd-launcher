'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('clawd', {
  platform: process.platform,
  // Plain { ok, data | error, code, offline }: the bridge strips extra fields from thrown errors, so core.js does the throwing.
  call: (channel, ...args) => ipcRenderer.invoke(channel, ...args),
  on(channel, cb) {
    const h = (_e, data) => cb(data);
    ipcRenderer.on(channel, h);
    return () => ipcRenderer.removeListener(channel, h);
  },
  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
});
