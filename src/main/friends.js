'use strict';
// Friends and chat: one connection to the friends server, shared by the launcher window and the running game.
const WebSocket = require('ws');
const crypto = require('crypto');
const EP = require('./endpoints');
const config = require('./config');
const store = require('./store');
const auth = require('./auth');
const bus = require('./bus');
const { fetchRaw, fetchJson } = require('./util');

const EMPTY = () => ({ friends: [], requests: [], sent: [], blocked: [] });
let ws = null, state = 'off', problem = null, me = null, lists = EMPTY();
let retry = null, tries = 0, seq = 0, gen = 0;
let activity = { mode: 'menu' };
const waiting = new Map(); // request number -> { resolve, reject, timer }
const chats = new Map(); // friend id -> messages, oldest first

const ERRORS = {
  not_found: 'No Clawd player with that name. They need to open Friends in Clawd once.', yourself: 'That is you.', already_friends: 'You are already friends.', bad_name: 'That is not a Minecraft name.', you_blocked: 'You blocked this player. Unblock them first.',
  too_many_friends: 'The friend list is full.', too_many_requests: 'Too many open requests. Cancel one first.', not_friends: 'You can only message friends.', too_long: 'A message can have up to 500 characters.', slow_down: 'Slow down a little.', empty: 'Write something first.',
};
const cfg = () => store.get().friends;
/* ---- hosting on this computer: enough for people on the same network, and for trying it out ---- */
const HOST_PORT = Number(process.env.CLAWD_HOST_PORT) || 8787;
let host = null;
let hostTurn = Promise.resolve();
const keepHost = () => (hostTurn = hostTurn.catch(() => {}).then(switchHost)); // one at a time, or two starts fight over the port
async function switchHost() {
  const want = cfg().enabled && cfg().host;
  if (want && !host) { const P = require('./paths'); host = await require('../../server/server').start({ port: HOST_PORT, data: require('path').join(P.BASE, 'friends-server'), sessionUrl: EP.SESSION }); }
  else if (!want && host) { const h = host; host = null; h.close(); }
}
/** What others on this network type in. */
function lanAddress() { for (const list of Object.values(require('os').networkInterfaces())) for (const n of list) if (n.family === 'IPv4' && !n.internal) return `ws://${n.address}:${HOST_PORT}`; return `ws://127.0.0.1:${HOST_PORT}`; }
const address = () => { if (cfg().host) return `ws://127.0.0.1:${HOST_PORT}`; const a = (cfg().server || config.friendsServer || '').trim(); return /^wss?:\/\//.test(a) ? a : ''; };
const snapshot = () => ({ state, problem, me, ...lists, builtIn: !!config.friendsServer, server: address(), hosting: host ? lanAddress() : '' });
const changed = () => bus.emit('friends', snapshot());
function set(next, why = null) { if (state === next && problem === why) return; state = next; problem = why; changed(); }

function send(type, body = {}) {
  return new Promise((resolve, reject) => {
    if (!ws || state !== 'online') return reject(Object.assign(new Error('Friends are offline right now.'), { offline: true }));
    const re = ++seq; const timer = setTimeout(() => { waiting.delete(re); reject(new Error('The friends server did not answer. Try again.')); }, 10000);
    waiting.set(re, { resolve, reject, timer }); ws.send(JSON.stringify({ type, re, ...body }));
  });
}
const quiet = (type, body) => { send(type, body).catch(() => {}); };

/** Prove the account to the friends server through Mojang. The Minecraft token only ever goes to Mojang. */
async function prove(nonce) {
  const rec = await auth.session();
  const serverId = crypto.createHash('sha1').update('clawd-friends:' + nonce).digest('hex');
  const r = await fetchRaw(`${EP.SESSION}/session/minecraft/join`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accessToken: rec.mcToken, selectedProfile: rec.id, serverId }) });
  if (r.status === 403) { const j = await r.json().catch(() => ({})); throw Object.assign(new Error(/multiplayer|Insufficient/i.test(JSON.stringify(j)) ? 'Online play is turned off for this account, so Friends cannot be used.' : 'Minecraft did not confirm this account. Sign in again in Settings, Accounts.'), { final: true }); }
  if (!r.ok) throw new Error(`Minecraft did not confirm this account (HTTP ${r.status}).`);
  return rec;
}

function connect() {
  clearTimeout(retry); retry = null;
  if (ws || !cfg().enabled) return;
  if (!address()) return set('setup');
  const account = auth.list().accounts.find((a) => a.active);
  if (!account) return set('signin');
  const mine = ++gen; const url = address(); set('connecting');
  let sock; try { sock = new WebSocket(url, { handshakeTimeout: 15000, maxPayload: 1 << 20 }); } catch { return set('offline', 'The friends server address is not valid.'); }
  ws = sock;
  let beat = null; const alive = () => { clearTimeout(beat); beat = setTimeout(() => sock.terminate(), 75000); }; // the server pings every 30 s
  const say = (o) => sock.readyState === 1 && sock.send(JSON.stringify(o));
  sock.on('open', () => { alive(); const t = auth.secret(account.id, 'friends'); say(t && t.url === url ? { type: 'resume', token: t.token } : { type: 'hello' }); });
  sock.on('ping', alive); sock.on('error', () => {});
  sock.on('message', async (raw) => {
    if (mine !== gen) return; let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.type === 'challenge') { try { const rec = await prove(m.nonce); say({ type: 'joined', id: rec.id, name: rec.name }); } catch (e) { set('offline', e.message); if (e.final) stopTrying(); sock.close(); } return; }
    if (m.type === 'denied') { set('offline', m.retry ? 'Minecraft services did not answer. Trying again soon.' : 'Minecraft did not confirm this account. Sign in again in Settings, Accounts.'); if (!m.retry) auth.secret(account.id, 'friends', null); return sock.close(); }
    if (m.type === 'ready') { tries = 0; me = { id: m.id, name: m.name }; if (m.token) auth.secret(account.id, 'friends', { url, token: m.token }); chats.clear(); set('online'); pushStatus(); return; }
    receive(m);
  });
  sock.on('close', () => {
    clearTimeout(beat); if (mine !== gen) return;
    ws = null; for (const w of waiting.values()) { clearTimeout(w.timer); w.reject(new Error('Friends are offline right now.')); } waiting.clear();
    if (state === 'online' || state === 'connecting') set('offline', null);
    if (!stopped) { retry = setTimeout(connect, Math.min(60000, 1500 * 2 ** tries++) * (0.7 + Math.random() * 0.6)); }
  });
}
let stopped = false;
function stopTrying() { stopped = true; }
function disconnect() { gen++; clearTimeout(retry); retry = null; const s = ws; ws = null; me = null; lists = EMPTY(); chats.clear(); for (const w of waiting.values()) { clearTimeout(w.timer); w.reject(new Error('Friends are offline right now.')); } waiting.clear(); if (s) s.close(); }
/** After settings or the active account change. */
async function restart() {
  stopped = false; tries = 0; disconnect(); if (!cfg().enabled) { set('off'); return keepHost(); }
  state = 'connecting'; problem = null; changed();
  try { await keepHost(); } catch (e) { store.set({ friends: { host: false } }); return set('setup', e.code === 'EADDRINUSE' ? 'Another program already uses this port. Close it and try again.' : `The server could not start: ${e.message}`); }
  connect(); changed();
}

function receive(m) {
  if (m.type === 'done' || m.type === 'error') { const w = waiting.get(m.re); if (!w) return; waiting.delete(m.re); clearTimeout(w.timer); if (m.type === 'done') w.resolve(m); else w.reject(new Error(ERRORS[m.code] || 'That did not work. Try again.')); return; }
  if (m.type === 'lists') { lists = { friends: m.friends, requests: m.requests, sent: m.sent, blocked: m.blocked }; for (const id of chats.keys()) if (!m.friends.some((f) => f.id === id)) chats.delete(id); return changed(); }
  if (m.type === 'presence') { const f = lists.friends.find((x) => x.id === m.id); if (!f) return; const came = !f.online && m.online; Object.assign(f, { name: m.name, online: m.online, seen: m.seen, status: m.status }); changed(); if (came) bus.emit('friends:event', { kind: 'online', id: m.id, name: m.name }); return; }
  if (m.type === 'request') return bus.emit('friends:event', { kind: 'request', id: m.id, name: m.name });
  if (m.type === 'message') {
    const mine = m.from === me.id; const list = chats.get(m.with); if (list) list.push({ n: m.n, from: m.from, at: m.at, text: m.text });
    const f = lists.friends.find((x) => x.id === m.with); if (f && !mine) { f.unread++; changed(); }
    bus.emit('friends:message', { with: m.with, n: m.n, mine, name: m.name, at: m.at, text: m.text }); return;
  }
  if (m.type === 'read') { const f = lists.friends.find((x) => x.id === m.id); if (f && f.unread) { f.unread = 0; changed(); } return; }
  if (m.type === 'typing') bus.emit('friends:event', { kind: 'typing', id: m.id });
}

async function history(id, before) {
  if (!before && chats.has(id)) return chats.get(id);
  const r = await send('history', { id, before });
  const list = before ? [...r.messages, ...(chats.get(id) || [])] : r.messages; chats.set(id, list); return list;
}
const say = (id, text) => send('say', { id, text });
const read = (id) => { const f = lists.friends.find((x) => x.id === id); if (f && f.unread) quiet('read', { id }); };

/* ---- what friends see about you ---- */
function pushStatus() {
  const { publicAddress } = require('./discord');
  const playing = activity.mode === 'playing'; const server = playing && activity.activity === 'multiplayer' && cfg().showServer ? publicAddress(activity.server) : '';
  quiet('status', { text: playing ? (activity.activity === 'singleplayer' ? 'Singleplayer' : 'Playing Minecraft') : 'In the launcher', server: server || '' });
}
bus.on('activity', (a) => { activity = a; if (state === 'online') pushStatus(); });
let lastAccount;
bus.on('accounts', (l) => { const id = (l.accounts.find((a) => a.active) || {}).id; if (id !== lastAccount) { const first = lastAccount === undefined; lastAccount = id; if (!first || state === 'signin') restart(); } });

/** A friend's skin picture, through Mojang's public profile. */
const heads = new Map();
async function head(id) {
  if (!/^[0-9a-f]{32}$/.test(id)) throw new Error('Unknown player');
  if (!heads.has(id)) { const p = (async () => { const j = await fetchJson(`${EP.SESSION}/session/minecraft/profile/${id}`); const t = JSON.parse(Buffer.from(j.properties.find((x) => x.name === 'textures').value, 'base64').toString()); return auth.texture(t.textures.SKIN.url); })(); p.catch(() => heads.delete(id)); heads.set(id, p); }
  return heads.get(id);
}
function start() { lastAccount = (auth.list().accounts.find((a) => a.active) || {}).id; return restart(); }
module.exports = { start, restart, disconnect, stopHost: () => { if (host) host.close(); host = null; }, snapshot, send, history, say, read, head, pushStatus };
