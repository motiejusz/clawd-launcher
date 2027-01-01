'use strict';
/* New versions of Clawd itself. The release workflow publishes them on GitHub; this finds them, and one click installs and restarts. */
const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const bus = require('./bus');
const launch = require('./launch');
const store = require('./store');

const TEST = !app.isPackaged && process.env.CLAWD_UPDATE_URL; // scripts/test-update.js
const EVERY = 20 * 60e3;
let ready = null; // version that is downloaded and checked
let now = { state: 'none', version: null, percent: 0, problem: null }; // none, available, downloading, restarting
let updater = null, last = 0, checking = null;

const set = (patch) => { now = { ...now, ...patch }; bus.emit('update', now); };
/** Only builds that know where their updates are published can look for them. */
const can = () => {
  if (TEST) return true;
  try { return app.isPackaged && !process.env.PORTABLE_EXECUTABLE_FILE && /^(url|repo):\s*\S/m.test(fs.readFileSync(path.join(process.resourcesPath, 'app-update.yml'), 'utf8')); } catch { return false; }
};

function engine() {
  if (updater) return updater;
  updater = require('electron-updater').autoUpdater;
  updater.autoDownload = false; updater.autoInstallOnAppQuit = store.get().autoUpdate; updater.allowDowngrade = false; updater.logger = null;
  if (TEST) { const f = path.join(require('./paths').BASE, 'test-update.yml'); fs.writeFileSync(f, `provider: generic\nurl: ${TEST}\nupdaterCacheDirName: clawd-test\n`); updater.forceDevUpdateConfig = true; updater.updateConfigPath = f; }
  updater.on('download-progress', (p) => { const percent = Math.floor(p.percent); if (now.state === 'downloading' && percent !== now.percent) set({ percent }); });
  updater.on('error', () => {}); // every call below reports its own failure
  return updater;
}

/** Ask the feed. Resolves with the current state; a failed check leaves everything as it was. */
function check() {
  if (!can()) return Promise.resolve(now);
  if (now.state === 'downloading' || now.state === 'restarting') return Promise.resolve(now);
  return (checking ||= (async () => {
    try {
      last = Date.now(); const r = await engine().checkForUpdates();
      if (r && r.isUpdateAvailable) { if (now.state !== 'available' || now.version !== r.updateInfo.version) set({ state: 'available', version: r.updateInfo.version, problem: null }); } else if (now.state !== 'none') set({ state: 'none', version: null, problem: null });
      if (now.state === 'available' && store.get().autoUpdate) quietly();
      return now;
    } finally { checking = null; }
  })());
}

let fetching = null;
/** Download in the background. The button stays as it is; without success the button simply downloads again. */
function quietly() {
  const v = now.version; if (ready === v || fetching) return fetching;
  return (fetching = engine().downloadUpdate().then(() => { ready = v; bus.emit('update-ready', v); }).catch(() => {}).finally(() => { fetching = null; }));
}
/** Settings > Launcher > Update by itself. */
function applySettings() { if (!updater) return; updater.autoInstallOnAppQuit = store.get().autoUpdate; if (store.get().autoUpdate && now.state === 'available') quietly(); }

/** The button: download, verify, install without questions, start again. */
async function install() {
  if (now.state !== 'available') return now;
  if (launch.listRunning().length) throw new Error('Close Minecraft first, then update.');
  set({ state: 'downloading', percent: 0, problem: null });
  if (fetching) await fetching;
  try { if (ready !== now.version) await engine().downloadUpdate(); ready = now.version; } catch { set({ state: 'available', problem: 'The update could not be downloaded. Check your connection and try again.' }); throw new Error(now.problem); }
  if (launch.listRunning().length) { set({ state: 'available' }); throw new Error('The update is ready and installs when you close Clawd.'); }
  set({ state: 'restarting', percent: 100 });
  setTimeout(() => { // long enough to read "Restarting"
    const failed = (e) => { ready = null; engine().removeListener('error', failed); set({ state: 'available', problem: 'The update could not be installed. Try again.' }); };
    engine().once('error', failed); try { engine().quitAndInstall(true, true); } catch (e) { failed(e); }
  }, 700);
  return now;
}

function start() {
  if (!can()) return;
  const quiet = () => check().catch(() => {}); quiet(); setInterval(quiet, EVERY).unref();
  app.on('browser-window-focus', () => { if (Date.now() - last > 5 * 60e3) quiet(); });
}
module.exports = { applySettings, can, check, install, start, state: () => now };
