'use strict';
const path = require('path');
const os = require('os');
const fs = require('fs');

function baseDir() {
  if (process.env.CLAWD_HOME) return process.env.CLAWD_HOME;
  let appData;
  try {
    appData = require('electron').app.getPath('appData');
  } catch {
    appData =
      process.env.APPDATA ||
      path.join(os.homedir(), process.platform === 'darwin' ? 'Library/Application Support' : '.config');
  }
  return path.join(appData, 'ClawdLauncher');
}

const BASE = baseDir();
const P = {
  BASE,
  ROOT: path.join(BASE, 'minecraft'), // shared versions / libraries / assets
  INSTANCES: path.join(BASE, 'instances'),
  JAVA: path.join(BASE, 'java'),
  CACHE: path.join(BASE, 'cache'),
  BACKUPS: path.join(BASE, 'backups'),
  BACKGROUNDS: path.join(BASE, 'backgrounds'),
  SETTINGS: path.join(BASE, 'settings.json'),
  ACCOUNTS: path.join(BASE, 'accounts.bin'),
  STATE: path.join(BASE, 'state.json'),
};
for (const k of ['ROOT', 'INSTANCES', 'JAVA', 'CACHE', 'BACKUPS', 'BACKGROUNDS']) fs.mkdirSync(P[k], { recursive: true });
module.exports = P;
