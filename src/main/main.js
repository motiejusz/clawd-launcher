'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, nativeImage, Notification, Tray, Menu, nativeTheme } = require('electron');
const fs = require('fs');
const path = require('path');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) { app.quit(); process.exit(0); }

const P = require('./paths');
const store = require('./store');
const bus = require('./bus');
const util = require('./util');
const instances = require('./instances');
const versions = require('./versions');
const java = require('./java');
const auth = require('./auth');
const modrinth = require('./modrinth');
const perf = require('./performance');
const launch = require('./launch');
const servers = require('./servers');
const news = require('./news');
const monitor = require('./monitor');
const discord = require('./discord');
const downloads = require('./downloads');
const friends = require('./friends');
const bridge = require('./bridge');
const updater = require('./updater');
const config = require('./config');

let win = null;
let tray = null;
let quitting = false;
const ASSETS = path.join(__dirname, '..', 'renderer', 'assets');
/** Window, taskbar and tray picture follow the logo chosen in Settings. */
function logoImage() {
  const who = store.get().logo; if (who === 'explorer' || who === 'detective') return nativeImage.createFromPath(path.join(ASSETS, who + '.png'));
  return nativeImage.createFromPath(path.join(__dirname, process.platform === 'win32' ? 'icon.ico' : 'icon.png')); // closer crop, so Clawd fills the taskbar
}

/* ---------------------------------- window ---------------------------------- */

function createWindow() {
  const isMac = process.platform === 'darwin';
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 1000, minHeight: 640, show: false, frame: false,
    titleBarStyle: isMac ? 'hiddenInset' : undefined, backgroundColor: store.get().windowBg || '#1A181B', icon: logoImage(), title: 'Clawd Launcher',
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, backgroundThrottling: true },
  });
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); openExternal(url); } });
  const sendState = () => send('window:state', { maximized: win.isMaximized() });
  win.on('maximize', sendState); win.on('unmaximize', sendState);
  win.on('close', (e) => {
    // Closing the window while a game is running only hides the launcher so playtime and Discord status keep working.
    if (!quitting && launch.listRunning().length) { e.preventDefault(); ensureTray(); win.hide(); }
  });
  win.on('closed', () => { win = null; });
}

function send(channel, data) { if (win && !win.isDestroyed()) win.webContents.send(channel, data); }
function openExternal(url) { if (/^https:\/\//i.test(url)) shell.openExternal(url); }

/** System notification, only when nothing else can show it: no game running and this window not in front. */
function desktopNote(title, body, chat) {
  if (!Notification.isSupported() || launch.listRunning().length || (win && win.isVisible() && win.isFocused())) return;
  const n = new Notification({ title, body, icon: logoImage(), silent: true });
  n.on('click', () => { showWindow(); send('friends:event', { kind: 'open', id: chat || '' }); }); n.show();
}
function ensureTray() {
  if (tray) return;
  tray = new Tray(logoImage().resize({ width: 20, height: 20 }));
  tray.setToolTip('Clawd Launcher');
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Show Clawd Launcher', click: () => showWindow() }, { type: 'separator' }, { label: 'Quit', click: () => { quitting = true; app.quit(); } }]));
  tray.on('click', showWindow);
}
function showWindow() {
  if (!win) createWindow(); else { win.show(); if (win.isMinimized()) win.restore(); win.focus(); }
}

bus.on('window', (what) => {
  if (!win) return;
  if (what === 'minimize') win.minimize();
  else if (what === 'hide') { ensureTray(); win.hide(); }
  else if (what === 'show') showWindow();
});
bus.on('downloads', (d) => send('downloads', d));
bus.on('launch:status', (d) => send('launch:status', d));
bus.on('launch:log', (d) => send('launch:log', d));
bus.on('running', (d) => send('running', d));
bus.on('monitor:game', (d) => send('monitor:game', d));
bus.on('stats-changed', () => send('stats-changed'));
bus.on('accounts', (d) => send('accounts', d));
bus.on('monitor:fps', (d) => send('monitor:fps', d));
bus.on('friends', (d) => send('friends', d));
bus.on('friends:event', (d) => { send('friends:event', d); if (d.kind === 'request') desktopNote(d.name, 'wants to be your friend'); });
bus.on('friends:message', (d) => { send('friends:message', d); if (!d.mine) desktopNote(d.name, d.text, d.with); });
bus.on('auth:step', (d) => send('auth:step', d));
bus.on('discord', (d) => send('discord', d));
bus.on('update', (d) => send('update', d));
bus.on('notify', (n) => {
  const list = [{ ...n, id: Date.now() + Math.random() }, ...store.get().notifications].slice(0, 60);
  store.set({ notifications: list });
  send('notify', list[0]);
});

/* ----------------------------------- IPC ----------------------------------- */

function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try { return { ok: true, data: await fn(...args) }; }
    catch (e) { return { ok: false, error: String((e && e.message) || (typeof e === 'string' ? e : 'Something went wrong')), code: e && e.code, offline: !!(e && e.offline) }; }
  });
}

const imgDataUrl = (file, maxW = 1920, q = 85) => {
  const img = nativeImage.createFromPath(file);
  if (img.isEmpty()) throw new Error('That file is not a readable image');
  const { width } = img.getSize();
  const out = width > maxW ? img.resize({ width: maxW, quality: 'good' }) : img;
  return 'data:image/jpeg;base64,' + out.toJPEG(q).toString('base64');
};

// window
handle('win:minimize', () => win && win.minimize());
handle('win:maximize', () => { if (win) win.isMaximized() ? win.unmaximize() : win.maximize(); });
handle('win:close', () => win && win.close());

// app + settings
handle('app:info', async () => {
  let gpu = null;
  try {
    const g = await app.getGPUInfo('basic');
    const d = (g.gpuDevice || []).find((x) => x.active) || (g.gpuDevice || [])[0];
    if (d) gpu = d.deviceString || (g.auxAttributes && g.auxAttributes.glRenderer) || `GPU ${Number(d.vendorId).toString(16)}:${Number(d.deviceId).toString(16)}`;
  } catch {}
  launch.setGpu(gpu);
  return { version: app.getVersion(), base: P.BASE, hardware: launch.hw(), canUpdate: updater.can(), madeBy: config.madeBy, electron: process.versions.electron, systemDark: nativeTheme.shouldUseDarkColors };
});
handle('settings:get', () => store.get());
handle('settings:set', (patch) => {
  const s = store.set(patch);
  if ('downloadLimitKBps' in patch) util.setSpeedLimit(s.downloadLimitKBps);
  if ('discord' in patch) discord.applySettings();
  if ('friends' in patch) { if (['enabled', 'server', 'host'].some((k) => k in patch.friends)) friends.restart(); else friends.pushStatus(); }
  if ('autoUpdate' in patch) updater.applySettings();
  if ('logo' in patch) { if (win && process.platform !== 'darwin') win.setIcon(logoImage()); if (tray) tray.setImage(logoImage().resize({ width: 20, height: 20 })); }
  return s;
});
handle('settings:reset', () => { const s = store.reset(); util.setSpeedLimit(0); discord.applySettings(); friends.restart(); return s; });
handle('settings:pickBackground', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose a background image', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
  if (r.canceled) return null;
  const name = 'background-' + Date.now() + '.jpg';
  fs.writeFileSync(path.join(P.BACKGROUNDS, name), Buffer.from(imgDataUrl(r.filePaths[0]).split(',')[1], 'base64'));
  const old = store.get().background;
  if (old) fs.rmSync(path.join(P.BACKGROUNDS, path.basename(old)), { force: true });
  store.set({ background: name });
  return name;
});
handle('settings:clearBackground', () => {
  const old = store.get().background;
  if (old) fs.rmSync(path.join(P.BACKGROUNDS, path.basename(old)), { force: true });
  store.set({ background: null });
});
handle('settings:background', () => {
  const b = store.get().background;
  if (!b) return null;
  try { return 'data:image/jpeg;base64,' + fs.readFileSync(path.join(P.BACKGROUNDS, path.basename(b))).toString('base64'); } catch { return null; }
});
handle('app:openExternal', (url) => openExternal(url));
handle('app:openBase', () => shell.openPath(P.BASE));
handle('app:notifications', () => store.get().notifications);
handle('app:clearNotifications', () => { store.set({ notifications: [] }); });

// versions + java
handle('mc:versions', () => versions.listMinecraft());
handle('loader:versions', (loader, mc) => versions.loaderVersions(loader, mc));
handle('java:list', () => java.listAll());
handle('java:install', (major) => java.install(Number(major)));

// instances
handle('inst:list', () => instances.list());
handle('inst:get', (id) => instances.get(id));
handle('inst:create', (o) => instances.create(o));
handle('inst:update', (id, patch) => instances.update(id, patch));
handle('inst:remove', (id) => instances.remove(id));
handle('inst:duplicate', (id) => instances.duplicate(id));
handle('inst:repair', async (id) => {
  if (launch.listRunning().some((r) => r.id === id)) throw new Error('Close the game before repairing it.');
  const inst = instances.get(id);
  const rm = (p) => fs.rmSync(p, { recursive: true, force: true });
  const vers = path.join(P.ROOT, 'versions');
  rm(path.join(vers, inst.mcVersion, `${inst.mcVersion}.json`)); // metadata is fetched again; jars are checked by checksum
  if (inst.loader !== 'vanilla' && fs.existsSync(vers)) for (const d of fs.readdirSync(vers)) if (d !== inst.mcVersion && d.toLowerCase().includes(inst.loader) && (d.includes(inst.mcVersion) || (inst.loaderVersion && d.includes(inst.loaderVersion)))) rm(path.join(vers, d));
  const modsDir = instances.contentDir(id, 'mods');
  if (fs.existsSync(modsDir)) for (const f of fs.readdirSync(modsDir)) if (f.endsWith('.part')) rm(path.join(modsDir, f));
  const t = downloads.create(`Repairing ${inst.name}`);
  try {
    const jv = await java.resolve({ major: await versions.javaMajorFor(inst.mcVersion), customPath: inst.javaPath || store.get().javaPath, auto: store.get().autoJava });
    const { versionId } = await versions.installLoader(inst, { java: jv.path });
    await require('./game').ensureFiles(versionId, instances.gameDir(id), { deep: true });
    t.done();
  } catch (e) { t.fail(e); throw e; }
  return true;
});
handle('inst:pickIcon', async (id) => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose an icon', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
  if (r.canceled) return null;
  const img = nativeImage.createFromPath(r.filePaths[0]);
  if (img.isEmpty()) throw new Error('That file is not a readable image');
  return instances.update(id, { icon: 'data:image/png;base64,' + img.resize({ width: 128, height: 128 }).toPNG().toString('base64') });
});
handle('inst:openFolder', (id, sub = '') => {
  const allowed = ['', 'mods', 'resourcepacks', 'shaderpacks', 'saves', 'screenshots', 'logs', 'config', 'crash-reports'];
  if (!allowed.includes(sub)) throw new Error('Not allowed');
  const dir = path.join(instances.gameDir(id), sub);
  util.ensureDir(dir);
  return shell.openPath(dir);
});
handle('inst:content', (id, kind) => instances.listContent(id, kind));
handle('inst:toggle', (id, kind, files, enabled) => { for (const f of files) instances.toggleContent(id, kind, f, enabled); });
handle('inst:removeContent', (id, kind, files) => { modrinth.snapshotContent(id, 'before-remove'); for (const f of files) instances.removeContent(id, kind, f); });
handle('inst:addFiles', (id, kind, paths) => paths.map((p) => instances.addFileToContent(id, kind, p)));
handle('inst:pickFiles', async (id, kind) => {
  const ext = kind === 'mods' ? ['jar'] : ['zip'];
  const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters: [{ name: kind === 'mods' ? 'Mods' : 'Packs', extensions: ext }] });
  return r.canceled ? [] : r.filePaths.map((p) => instances.addFileToContent(id, kind, p));
});
handle('inst:diagnose', (id) => instances.diagnoseMods(id));
handle('inst:packOrder', (id) => instances.resourcePackOrder(id));
handle('inst:setPackOrder', (id, active) => instances.setResourcePackOrder(id, active));
handle('inst:worlds', (id) => instances.worlds(id));
handle('inst:backupWorld', (id, world) => instances.backupWorld(id, world, 'manual'));
handle('inst:backups', (id) => instances.listBackups(id));
handle('inst:restoreBackup', (id, file) => instances.restoreBackup(id, file));
handle('inst:deleteWorld', (id, world) => { instances.backupWorld(id, world, 'before-delete'); fs.rmSync(util.within(path.join(instances.gameDir(id), 'saves'), world), { recursive: true, force: true }); });
handle('inst:screenshots', (id) => instances.screenshots(id).map((s) => ({ file: s.file, modified: s.modified, size: s.size })));
handle('inst:thumb', (id, file) => {
  const full = util.within(path.join(instances.gameDir(id), 'screenshots'), file);
  const img = nativeImage.createFromPath(full);
  return img.isEmpty() ? null : 'data:image/jpeg;base64,' + img.resize({ width: 480, quality: 'good' }).toJPEG(80).toString('base64');
});
const pictures = new Map(); // large enough for Home; the newest dozen stay in memory
handle('inst:picture', (id, file) => {
  const full = util.within(path.join(instances.gameDir(id), 'screenshots'), file); const key = full + fs.statSync(full).mtimeMs; if (pictures.has(key)) return pictures.get(key);
  const img = nativeImage.createFromPath(full); if (img.isEmpty()) return null;
  const url = 'data:image/jpeg;base64,' + (img.getSize().width > 1600 ? img.resize({ width: 1600, quality: 'best' }) : img).toJPEG(86).toString('base64'); pictures.set(key, url); if (pictures.size > 12) pictures.delete(pictures.keys().next().value); return url;
});
handle('shots:recent', (n = 3, id = null) => (id ? [{ id }] : instances.list()).flatMap((i) => { try { return instances.screenshots(i.id).slice(0, n).map((s) => ({ id: i.id, file: s.file, modified: s.modified })); } catch { return []; } }).sort((a, b) => b.modified - a.modified).slice(0, n));
handle('inst:openScreenshot', (id, file) => shell.openPath(util.within(path.join(instances.gameDir(id), 'screenshots'), file)));
handle('inst:logs', (id) => instances.logs(id).map((l) => ({ kind: l.kind, name: l.name, modified: l.modified })));
handle('inst:readLog', (id, name) => {
  const text = instances.readLog(id, name);
  return { text, problems: require('./diagnostics').diagnose(text) };
});
handle('inst:export', async (id) => {
  const inst = instances.get(id);
  const r = await dialog.showSaveDialog(win, { title: 'Export instance', defaultPath: `${util.safeName(inst.name)}.clawdpack`, filters: [{ name: 'Clawd instance', extensions: ['clawdpack'] }] });
  if (r.canceled) return null;
  return instances.exportInstance(id, r.filePath);
});
handle('inst:import', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Clawd instance or Modrinth pack', extensions: ['clawdpack', 'mrpack', 'zip'] }] });
  if (r.canceled) return null;
  const f = r.filePaths[0];
  return /\.mrpack$/i.test(f) ? modrinth.importMrpack(f) : instances.importInstance(f);
});

// launch
handle('game:launch', (id, opts) => launch.launch(id, opts || {}));
handle('game:stop', (id) => launch.stop(id));
handle('game:running', () => launch.listRunning());
handle('game:log', (id) => launch.logOf(id));

// accounts
handle('acct:list', () => auth.list());
handle('acct:startCode', () => auth.startCode());
handle('acct:waitCode', async (id) => { const r = await auth.waitForCode(id); showWindow(); return r; });
handle('acct:window', () => auth.signInWindow(win));
handle('acct:cancel', () => auth.cancelLink());
handle('acct:active', (id) => auth.setActive(id));
handle('acct:remove', (id) => auth.remove(id));
handle('acct:refresh', (id) => auth.refreshProfile(id));
handle('acct:uploadSkin', async (id, variant) => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose a skin (64x64 PNG)', properties: ['openFile'], filters: [{ name: 'PNG', extensions: ['png'] }] });
  return r.canceled ? null : auth.uploadSkin(id, r.filePaths[0], variant);
});
handle('acct:texture', (url) => auth.texture(url));
handle('acct:cape', (id, capeId) => auth.equipCape(id, capeId));

// friends
handle('fr:get', () => friends.snapshot());
handle('fr:do', (what, body) => { if (!['add', 'accept', 'decline', 'cancel', 'remove', 'block', 'unblock'].includes(what)) throw new Error('Not allowed'); return friends.send(what, body); });
handle('fr:history', async (id, before) => { const l = await friends.history(id, before); return { me: (friends.snapshot().me || {}).id, messages: l }; });
handle('fr:say', (id, text) => friends.say(id, text));
handle('fr:read', (id) => friends.read(id));
handle('fr:typing', (id) => { friends.send('typing', { id }).catch(() => {}); });
handle('fr:retry', () => friends.restart());
handle('fr:head', (id) => friends.head(id));

// modrinth
handle('mr:search', (o) => modrinth.search(o));
handle('mr:categories', (type) => modrinth.categoriesFor(type));
handle('mr:project', (id) => modrinth.project(id));
handle('mr:versions', async (id, o) => modrinth.versions(id, o || {}));
handle('mr:compat', (instanceId, id) => modrinth.compatibility(instanceId, id).then((r) => ({ ok: r.ok, reason: r.reason, type: r.type, version: r.version && { id: r.version.id, number: r.version.number } })));
handle('mr:install', (o) => modrinth.install(o));
handle('mr:installModpack', (o) => modrinth.installModpack(o));
handle('mr:checkUpdates', (id) => modrinth.checkUpdates(id));
handle('mr:applyUpdates', (id, items) => modrinth.applyUpdates(id, items));

// performance
handle('perf:info', () => ({ hardware: launch.hw(), presets: Object.keys(perf.PRESETS).map((k) => ({ id: k, mods: perf.PRESETS[k].mods, video: perf.PRESETS[k].video, ram: perf.PRESETS[k].ram })), perfMods: perf.PERF_MODS }));
handle('perf:recommend', (presetId, modded) => perf.recommendMemoryMB(presetId, { modded, totalRamMB: launch.hw().totalRamMB }));
handle('perf:applyVideo', (id, presetId) => perf.applyVideo(id, presetId));
handle('perf:revertVideo', (id) => perf.revertVideo(id));
handle('perf:hasBackup', (id) => perf.hasVideoBackup(id));
handle('perf:removeMods', (id) => launch.removePerfMods(id));
handle('perf:ensureMods', async (id) => { instances.mutate(id, (i) => { i.perfMods = true; }); await launch.ensurePerfMods(instances.get(id), store.get(), true); return instances.get(id); });
handle('perf:benchmarks', () => perf.benchmarks());
let unsubMonitor = null;
handle('perf:subscribe', () => { if (!unsubMonitor) unsubMonitor = monitor.subscribe((s) => send('monitor:system', s)); });
handle('perf:unsubscribe', () => { if (unsubMonitor) { unsubMonitor(); unsubMonitor = null; } });

// servers
handle('srv:list', () => store.get().servers);
handle('srv:add', ({ name, address }) => {
  servers.parseAddress(address);
  const list = [...store.get().servers, { id: Date.now().toString(36), name: String(name || address).slice(0, 40), address: String(address).trim() }];
  store.set({ servers: list });
  return list;
});
handle('srv:remove', (id) => { const list = store.get().servers.filter((s) => s.id !== id); store.set({ servers: list }); return list; });
handle('srv:ping', (address) => servers.ping(address));

// news, discord, downloads
handle('news:get', () => news.minecraftNews());
handle('discord:status', () => discord.status());
handle('dl:list', () => downloads.list());
handle('dl:clear', () => downloads.clearFinished());

// new versions of Clawd itself
handle('update:get', () => updater.state());
handle('update:check', () => updater.check());
handle('update:install', () => updater.install());

/* ----------------------------------- boot ----------------------------------- */

app.on('second-instance', () => showWindow());
app.on('before-quit', () => { quitting = true; friends.disconnect(); friends.stopHost(); bridge.close(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin' && !tray) app.quit(); });
app.on('activate', () => { if (!win) createWindow(); });

if (process.platform === 'win32') app.setAppUserModelId('gg.clawd.launcher');

app.whenReady().then(() => {
  if (process.platform !== 'darwin' && app.isPackaged) Menu.setApplicationMenu(null);
  util.setSpeedLimit(store.get().downloadLimitKBps);
  createWindow();
  app.getGPUInfo('basic').then((g) => { const d = (g.gpuDevice || [])[0]; launch.setGpu(d ? d.deviceString || null : null); }).catch(() => {});
  discord.applySettings();
  auth.autoLogin();
  friends.start();
  updater.start();
});
