'use strict';
// Accounts: linking, encrypted storage, automatic refresh, switching, sign-out, skins and capes.
// Passwords are never seen here. Tokens are encrypted by the operating system (DPAPI / Keychain / libsecret).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const P = require('./paths');
const EP = require('./endpoints');
const store = require('./store');
const bus = require('./bus');
const ms = require('./microsoft');
const { fetchRaw, download } = require('./util');
const { AuthError } = ms;

let electron = {};
try { const e = require('electron'); if (e && e.app) electron = e; } catch {}
let crypt = electron.safeStorage || null;
if (crypt && process.env.CLAWD_TEST_KEYRING === '1' && process.platform === 'linux' && !electron.app.isPackaged) crypt.setUsePlainTextEncryption(true); // test suite only
const RENEW_EARLY = 15 * 60 * 1000;
const refreshing = new Map(); // account id -> promise; refresh tokens rotate, so only one refresh may run at a time
let attempt = null; // the sign-in in progress
let db = null;
let unreadable = false;

function canEncrypt() {
  try {
    if (!crypt || !crypt.isEncryptionAvailable()) return false;
    const testing = process.env.CLAWD_TEST_KEYRING === '1' && !(electron.app && electron.app.isPackaged);
    if (process.platform === 'linux' && !testing && crypt.getSelectedStorageBackend && crypt.getSelectedStorageBackend() === 'basic_text') return false;
    return true;
  } catch { return false; }
}
function load() {
  if (db) return db;
  db = { accounts: [] };
  if (fs.existsSync(P.ACCOUNTS) && canEncrypt()) {
    try { const d = JSON.parse(crypt.decryptString(fs.readFileSync(P.ACCOUNTS))); if (Array.isArray(d.accounts)) db = d; }
    catch { unreadable = true; try { fs.renameSync(P.ACCOUNTS, P.ACCOUNTS + '.unreadable'); } catch {} }
  }
  return db;
}
function persist() {
  if (!canEncrypt()) return false;
  const tmp = P.ACCOUNTS + '.tmp';
  fs.writeFileSync(tmp, crypt.encryptString(JSON.stringify(db)), { mode: 0o600 });
  fs.renameSync(tmp, P.ACCOUNTS);
  return true;
}
const activeId = () => { const d = load(); const id = store.get().activeAccount; return d.accounts.some((a) => a.id === id) ? id : (d.accounts[0] || {}).id || null; };
const view = (a) => ({ id: a.id, name: a.name, uuid: a.id, skinUrl: a.skinUrl || null, skinVariant: a.skinVariant || 'CLASSIC', capes: a.capes || [], active: activeId() === a.id, needsSignIn: !!a.needsSignIn });
function list() { return { accounts: load().accounts.map(view), secureStorage: canEncrypt(), unreadable }; }
const changed = () => bus.emit('accounts', list());

function applyProfile(rec, p) {
  const https = (u) => (u ? String(u).replace(/^http:/, 'https:') : null); // Mojang still returns http:// texture links
  rec.name = p.name;
  const skin = (p.skins || []).find((s) => s.state === 'ACTIVE') || (p.skins || [])[0];
  rec.skinUrl = skin ? https(skin.url) : null;
  rec.skinVariant = skin ? skin.variant : 'CLASSIC';
  rec.capes = (p.capes || []).map((c) => ({ id: c.id, alias: c.alias, url: https(c.url), active: c.state === 'ACTIVE' }));
}

/* ---------------------------------- linking ---------------------------------- */

const step = (s) => bus.emit('auth:step', s);

async function finishLink(msToken, clientId, mine) {
  const s = await ms.minecraftSession(msToken, clientId, step);
  if (mine && mine.cancelled) throw new AuthError('CANCELLED', 'Sign-in cancelled.');
  const d = load();
  let rec = d.accounts.find((a) => a.id === s.profile.id);
  if (!rec) { rec = { id: s.profile.id, addedAt: Date.now() }; d.accounts.push(rec); }
  Object.assign(rec, { refresh: msToken.refresh_token || rec.refresh, clientId: clientId || '', mcToken: s.mcToken, mcExpiresAt: s.mcExpiresAt, xuid: s.xuid, needsSignIn: false });
  applyProfile(rec, s.profile);
  unreadable = false;
  persist();
  store.set({ activeAccount: rec.id });
  changed();
  return { account: view(rec), ...list() };
}

function cancelLink() { if (attempt) { attempt.cancelled = true; if (attempt.win && !attempt.win.isDestroyed()) attempt.win.destroy(); attempt = null; } }
const customClient = () => { const id = store.get().msClientId || ''; return ms.isGuid(id) ? id : ''; };

/** Browser sign-in, part 1: get a short code to show. Part 2 (`waitForCode`) resolves once it is approved. */
async function startCode() {
  cancelLink();
  const mine = (attempt = { id: crypto.randomUUID(), clientId: customClient() });
  const dc = await ms.startDeviceCode(mine.clientId);
  if (mine.cancelled) throw new AuthError('CANCELLED', 'Sign-in cancelled.');
  mine.dc = dc;
  return { attempt: mine.id, userCode: dc.userCode, url: dc.openUri, page: dc.verificationUri, expiresAt: dc.expiresAt };
}
async function waitForCode(id) {
  const mine = attempt;
  if (!mine || mine.id !== id || !mine.dc) throw new AuthError('CANCELLED', 'Sign-in cancelled.');
  try {
    const tok = await ms.pollDeviceCode(mine.dc, () => mine.cancelled);
    return await finishLink(tok, mine.clientId, mine);
  } finally { if (attempt === mine) attempt = null; }
}

/** Sign-in in a separate window on Microsoft's own page. The window's session lives in memory only. */
async function signInWindow(parent) {
  cancelLink();
  const mine = (attempt = { id: crypto.randomUUID() });
  const { BrowserWindow, session, shell } = electron;
  const state = crypto.randomBytes(16).toString('hex');
  const part = session.fromPartition('signin-' + mine.id);
  part.setPermissionRequestHandler((_w, _p, cb) => cb(false));
  const win = (mine.win = new BrowserWindow({
    width: 500, height: 680, parent: parent || undefined, title: 'Sign in to Microsoft', autoHideMenuBar: true, backgroundColor: '#ffffff',
    webPreferences: { session: part, sandbox: true, contextIsolation: true, nodeIntegration: false },
  }));
  win.webContents.setUserAgent(win.webContents.getUserAgent().replace(/\s(Electron|clawd-launcher|ClawdLauncher|Clawd Launcher)\/\S+/gi, ''));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  try {
    const code = await new Promise((resolve, reject) => {
      const look = (url) => { try { const c = ms.readRedirect(url, state); if (c) { resolve(c); return true; } } catch (e) { reject(e); return true; } return false; };
      for (const ev of ['will-redirect', 'will-navigate']) win.webContents.on(ev, (e, legacyUrl) => { if (look(e.url || legacyUrl)) e.preventDefault(); });
      for (const ev of ['did-navigate', 'did-redirect-navigation']) win.webContents.on(ev, (e, legacyUrl) => look(typeof legacyUrl === 'string' ? legacyUrl : e.url));
      win.webContents.on('did-fail-load', (_e, errCode, _d, url, isMain) => { if (isMain && errCode !== -3 && !look(url)) reject(new AuthError('OFFLINE', 'The Microsoft sign-in page could not load. Check your connection, or use the browser sign-in instead.', { offline: true })); });
      win.on('closed', () => reject(new AuthError('CANCELLED', 'Sign-in cancelled.')));
      win.loadURL(ms.authorizeUrl(state)).catch(() => {}); // failures arrive through did-fail-load
    });
    if (!win.isDestroyed()) win.destroy();
    step('microsoft');
    return await finishLink(await ms.exchangeCode(code), '', mine);
  } finally {
    if (!win.isDestroyed()) win.destroy();
    part.clearStorageData().catch(() => {});
    if (attempt === mine) attempt = null;
  }
}

/* ---------------------------------- sessions ---------------------------------- */

async function renew(rec) {
  if (refreshing.has(rec.id)) return refreshing.get(rec.id);
  const p = (async () => {
    if (!rec.refresh) throw new AuthError('SESSION_EXPIRED', 'Sign in again to keep using this account.');
    let tok;
    try { tok = await ms.refreshMicrosoft(rec.refresh, rec.clientId); }
    catch (e) { if (e.code === 'SESSION_EXPIRED') { rec.needsSignIn = true; persist(); changed(); } throw e; }
    if (tok.refresh_token) { rec.refresh = tok.refresh_token; persist(); } // save the rotated token before anything else can fail
    const s = await ms.minecraftSession(tok, rec.clientId);
    if (s.profile.id !== rec.id) throw new AuthError('SESSION_EXPIRED', 'This sign-in now belongs to a different player. Sign in again.');
    Object.assign(rec, { mcToken: s.mcToken, mcExpiresAt: s.mcExpiresAt, xuid: s.xuid, needsSignIn: false });
    applyProfile(rec, s.profile);
    persist(); changed();
    return rec;
  })().finally(() => refreshing.delete(rec.id));
  refreshing.set(rec.id, p);
  return p;
}
function find(id) {
  const rec = load().accounts.find((a) => a.id === (id || activeId()));
  if (!rec) throw new AuthError('NO_ACCOUNT', 'NO_ACCOUNT');
  return rec;
}
/** A valid session, renewed when it is close to expiring. */
async function session(id, { force = false } = {}) {
  const rec = find(id);
  if (!force && rec.mcToken && rec.mcExpiresAt - Date.now() > RENEW_EARLY) return rec;
  try { return await renew(rec); } catch (e) {
    if (!force && e.code !== 'SESSION_EXPIRED' && rec.mcToken && rec.mcExpiresAt > Date.now()) return rec; // still valid for now
    throw e;
  }
}
/** Session for starting the game. Without internet, a linked account can still play singleplayer. */
async function launchAuth(id) {
  let rec, offline = false;
  try { rec = await session(id); } catch (e) { if (!e.offline) { e.account = (() => { try { return find(id).name; } catch { return ''; } })(); throw e; } rec = find(id); offline = true; }
  return { name: rec.name, uuid: rec.id, accessToken: offline ? '0' : rec.mcToken, xuid: rec.xuid || '', clientId: rec.clientId || ms.DEFAULT_CLIENT, offline };
}
/** At startup: quietly renew the active account so Play is instant. Never interrupts the player. */
async function autoLogin() { const id = activeId(); if (id) { try { await session(id); } catch {} } }

function setActive(id) { find(id); store.set({ activeAccount: id }); changed(); autoLogin(); return list(); }
function remove(id) {
  const d = load();
  const rec = d.accounts.find((a) => a.id === id);
  if (rec) { rec.refresh = null; rec.mcToken = null; }
  d.accounts = d.accounts.filter((a) => a.id !== id);
  if (d.accounts.length) persist(); else fs.rmSync(P.ACCOUNTS, { force: true });
  if (store.get().activeAccount === id) store.set({ activeAccount: d.accounts[0] ? d.accounts[0].id : null });
  changed();
  return list();
}
async function refreshProfile(id) {
  const rec = await session(id);
  try { applyProfile(rec, await ms.profile(rec.mcToken)); } catch (e) { if (e.code !== 'TOKEN') throw e; await session(id, { force: true }); }
  persist(); changed();
  return list();
}

/** Small per-account secrets (the friends session), kept in the same encrypted file. Pass a value to save, null to forget. */
function secret(id, key, value) {
  const rec = load().accounts.find((a) => a.id === id); if (!rec) return null;
  if (value !== undefined) { rec.secrets = { ...(rec.secrets || {}), [key]: value }; persist(); }
  return (rec.secrets || {})[key] || null;
}

/* ------------------------------ skins and capes ------------------------------ */

async function authed(id, route, opts) {
  const go = (rec) => fetchRaw(EP.MC_SERVICES + route, { ...opts, headers: { ...(opts.headers || {}), Authorization: `Bearer ${rec.mcToken}` } });
  let res = await go(await session(id));
  if (res.status === 401) res = await go(await session(id, { force: true }));
  return res;
}
/** Skin or cape picture as a data URL, kept on disk so it also shows offline. Texture names are content hashes, so they never go stale. */
async function texture(url) {
  const u = new URL(url); const name = path.basename(u.pathname);
  if (u.hostname !== 'textures.minecraft.net' || !/^\w+$/.test(name)) throw new Error('Not a Minecraft texture');
  const file = path.join(P.CACHE, 'textures', `${name}.png`);
  if (!fs.existsSync(file)) await download(`${EP.TEXTURES}/texture/${name}`, file);
  return 'data:image/png;base64,' + fs.readFileSync(file).toString('base64');
}
async function uploadSkin(id, filePath, variant = 'classic') {
  const bytes = fs.readFileSync(filePath);
  const png = bytes.length > 24 && bytes.readUInt32BE(0) === 0x89504e47;
  const w = png ? bytes.readUInt32BE(16) : 0, hh = png ? bytes.readUInt32BE(20) : 0;
  if (!png || bytes.length > 1024 * 1024 || w !== 64 || (hh !== 64 && hh !== 32)) throw new Error('A skin must be a 64x64 PNG image.');
  const f = new FormData();
  f.append('variant', variant === 'slim' ? 'slim' : 'classic');
  f.append('file', new Blob([bytes], { type: 'image/png' }), 'skin.png');
  const res = await authed(id, '/minecraft/profile/skins', { method: 'POST', body: f });
  if (!res.ok) throw new Error(res.status === 429 ? 'Minecraft limits how often a skin can change. Wait a minute and try again.' : `The skin could not be uploaded (HTTP ${res.status}).`);
  return refreshProfile(id);
}
async function equipCape(id, capeId) {
  const p = '/minecraft/profile/capes/active';
  const res = await authed(id, p, capeId ? { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ capeId }) } : { method: 'DELETE' });
  if (!res.ok) throw new Error(`The cape could not be changed (HTTP ${res.status}).`);
  return refreshProfile(id);
}

const _test = { setCrypt: (c) => { crypt = c; }, forget: () => { db = null; }, raw: () => load() };
module.exports = { secret, texture, list, startCode, waitForCode, signInWindow, cancelLink, setActive, remove, session, launchAuth, autoLogin, refreshProfile, uploadSkin, equipCape, canEncrypt, _test };
