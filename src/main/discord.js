'use strict';
// Discord Rich Presence over Discord's local socket, with privacy controls. Needs a Discord Application ID (Settings > Discord).
const net = require('net');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const store = require('./store');
const bus = require('./bus');
const config = require('./config');

const LOADERS = { fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' };

let conn = null; // { sock, id, ready }
let wanted = false;
let retry = null;
let problem = null;
let state = { mode: 'menu' };
let lastSent = '';
const cfg = () => store.get().discord;
const status = () => ({ connected: !!(conn && conn.ready), enabled: cfg().enabled, hasClientId: !!cfg().clientId, problem });
const tell = () => bus.emit('discord', status());

function socketPaths() {
  const ids = [...Array(10).keys()];
  if (process.platform === 'win32') return ids.map((i) => `\\\\?\\pipe\\discord-ipc-${i}`);
  const base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || os.tmpdir();
  return ['', 'app/com.discordapp.Discord', 'snap.discord', 'app/dev.vencord.Vesktop'].flatMap((d) => ids.map((i) => path.join(base, d, `discord-ipc-${i}`))).filter((p) => fs.existsSync(p));
}
const open = (p) => new Promise((res) => { const s = net.createConnection(p); s.once('connect', () => { s.removeAllListeners('error'); res(s); }); s.once('error', () => res(null)); });
function write(sock, op, obj) {
  const d = Buffer.from(JSON.stringify(obj)); const head = Buffer.alloc(8);
  head.writeUInt32LE(op, 0); head.writeUInt32LE(d.length, 4);
  if (sock.writable) sock.write(Buffer.concat([head, d]));
}

async function connect() {
  const id = cfg().clientId;
  if (conn || !wanted || !id) return;
  const mine = (conn = { id, ready: false });
  let sock = null;
  for (const p of socketPaths()) { sock = await open(p); if (sock) break; }
  if (conn !== mine) { if (sock) sock.destroy(); return; }
  if (!sock) { conn = null; return again(); } // Discord is not running
  mine.sock = sock;
  let buf = Buffer.alloc(0);
  sock.on('error', () => {});
  sock.on('close', () => { if (conn === mine) { conn = null; lastSent = ''; tell(); again(); } });
  sock.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 8 && buf.length >= 8 + buf.readUInt32LE(4)) {
      const op = buf.readUInt32LE(0), n = buf.readUInt32LE(4);
      let msg = {}; try { msg = JSON.parse(buf.subarray(8, 8 + n).toString()); } catch {}
      buf = buf.subarray(8 + n);
      if (op === 3) write(sock, 4, msg); // ping -> pong
      else if (op === 2) { problem = msg.code === 4000 ? 'Discord does not know this application ID.' : msg.message || null; sock.destroy(); }
      else if (msg.evt === 'READY') { problem = null; mine.ready = true; push(); tell(); }
    }
  });
  write(sock, 0, { v: 1, client_id: id });
}
function again() { if (retry || !wanted) return; retry = setTimeout(() => { retry = null; connect(); }, 15000); if (retry.unref) retry.unref(); }
async function disconnect() {
  wanted = false; clearTimeout(retry); retry = null;
  const c = conn; conn = null; lastSent = '';
  if (c && c.sock) await new Promise((r) => { if (c.ready) write(c.sock, 1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid }, nonce: crypto.randomUUID() }); c.sock.end(r); setTimeout(r, 300); });
}

/** Addresses worth showing. Numbers, home networks and local names stay private: they point at somebody's house. */
function publicAddress(a) {
  const host = String(a || '').replace(/:\d+$/, '').replace(/\.$/, '').toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) || /^[\d.]+$/.test(host) || /\.(local|lan|home|internal|localhost)$/.test(host)) return '';
  return host;
}
function build() {
  const c = cfg();
  const a = { assets: { large_image: 'clawd', large_text: 'Clawd Launcher' }, instance: false };
  a.state = (c.customStatus || config.madeBy).slice(0, 128);
  if (state.mode === 'playing') {
    const ip = state.activity === 'multiplayer' && c.showServer ? publicAddress(state.server) : '';
    a.details = state.activity === 'multiplayer' ? ip || 'Playing multiplayer' : state.activity === 'singleplayer' ? 'Singleplayer' : 'In the main menu';
    const bits = []; // shown when someone points at the logo
    if (c.showVersion && state.mcVersion) bits.push(`${state.loader && state.loader !== 'vanilla' ? LOADERS[state.loader] + ' ' : 'Minecraft '}${state.mcVersion}`);
    if (c.showInstance && state.instance) bits.push(state.instance);
    if (bits.length) a.assets.large_text = bits.join(', ').slice(0, 128);
    if (c.showTime && state.startedAt) a.timestamps = { start: state.startedAt };
  } else a.details = 'Idling';
  if (a.state.length < 2) a.state = `${a.state} `.padEnd(2); // Discord rejects one-character lines
  const ok = (u) => /^https:\/\/\S+$/.test(u || '');
  const buttons = c.buttons ? [ok(c.websiteUrl) && { label: 'Website', url: c.websiteUrl }, ok(c.discordUrl) && { label: 'Discord', url: c.discordUrl }].filter(Boolean) : [];
  if (buttons.length) a.buttons = buttons;
  return a;
}
function push() {
  if (!conn || !conn.ready) return;
  const activity = build(); const key = JSON.stringify(activity);
  if (key === lastSent) return;
  lastSent = key;
  write(conn.sock, 1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity }, nonce: crypto.randomUUID() });
}
function setState(next) { state = { ...state, ...next }; push(); bus.emit('activity', state); }
function reset() { state = { mode: 'menu' }; push(); bus.emit('activity', state); }
async function applySettings() {
  const c = cfg(); const on = c.enabled && !!c.clientId;
  if (!on || (conn && conn.id !== c.clientId)) { await disconnect(); problem = null; }
  wanted = on;
  if (on) { await connect(); push(); }
  tell();
}
module.exports = { publicAddress, disconnect, setState, reset, applySettings, status };
