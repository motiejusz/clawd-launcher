'use strict';
// Friends, presence and chat for Clawd Launcher.
// Who you are is proven through Mojang's session service, exactly like joining a Minecraft server:
// the launcher tells Mojang "I am joining <hash>", this server asks Mojang "did they?". No password or token is ever sent here.
// Settings: PORT (8787), DATA (folder for the database), SESSION_URL (tests only), TRUST_PROXY=1 behind a reverse proxy.
const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { DatabaseSync } = require('node:sqlite');

const LIMITS = { text: 500, friends: 200, requests: 50, history: 200, keepDays: 30, perIp: 20 };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
/** Both sides work the hash out themselves, so this exchange can never be used to log into some other server as the player. */
const joinHash = (nonce) => crypto.createHash('sha1').update('clawd-friends:' + nonce).digest('hex');

function start({ port = Number(process.env.PORT) || 8787, data = process.env.DATA || path.join(__dirname, 'data'), sessionUrl = process.env.SESSION_URL || 'https://sessionserver.mojang.com', trustProxy = process.env.TRUST_PROXY === '1' } = {}) {
  fs.mkdirSync(data, { recursive: true });
  const db = new DatabaseSync(path.join(data, 'friends.db'));
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY, name TEXT NOT NULL, seen INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS players_name ON players (name COLLATE NOCASE);
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, id TEXT NOT NULL, until INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS links (a TEXT NOT NULL, b TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (a, b));
    CREATE TABLE IF NOT EXISTS messages (n INTEGER PRIMARY KEY AUTOINCREMENT, pair TEXT NOT NULL, sender TEXT NOT NULL, at INTEGER NOT NULL, text TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS messages_pair ON messages (pair, n);
    CREATE TABLE IF NOT EXISTS reads (id TEXT NOT NULL, other TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (id, other));`);
  // links: kind 'friend' is stored both ways, 'request' and 'block' one way (a asked / a blocked b)
  const q = (sql) => { const s = db.prepare(sql); return { get: (...a) => s.get(...a), all: (...a) => s.all(...a), run: (...a) => s.run(...a) }; };
  const Q = {
    player: q('SELECT * FROM players WHERE id = ?'), byName: q('SELECT * FROM players WHERE name = ? COLLATE NOCASE ORDER BY seen DESC LIMIT 1'),
    save: q('INSERT INTO players VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, seen = excluded.seen'),
    addSession: q('INSERT INTO sessions VALUES (?, ?, ?)'), session: q('SELECT id FROM sessions WHERE hash = ? AND until > ?'), endSession: q('DELETE FROM sessions WHERE hash = ?'),
    link: q('SELECT kind FROM links WHERE a = ? AND b = ?'), setLink: q('INSERT OR REPLACE INTO links VALUES (?, ?, ?, ?)'), cut: q('DELETE FROM links WHERE a = ? AND b = ?'),
    of: q('SELECT p.id, p.name, p.seen FROM links l JOIN players p ON p.id = l.b WHERE l.a = ? AND l.kind = ? ORDER BY p.name COLLATE NOCASE'), asking: q("SELECT p.id, p.name FROM links l JOIN players p ON p.id = l.a WHERE l.b = ?1 AND l.kind = 'request' AND NOT EXISTS (SELECT 1 FROM links x WHERE x.a = ?1 AND x.b = l.a AND x.kind = 'block') ORDER BY l.at DESC LIMIT 50"),
    count: q('SELECT count(*) c FROM links WHERE a = ? AND kind = ?'),
    say: q('INSERT INTO messages (pair, sender, at, text) VALUES (?, ?, ?, ?)'), history: q('SELECT * FROM (SELECT * FROM messages WHERE pair = ? AND n < ? ORDER BY n DESC LIMIT 50) ORDER BY n'), last: q('SELECT max(n) n FROM messages WHERE pair = ?'),
    unread: q('SELECT count(*) c FROM messages WHERE pair = ? AND sender = ? AND n > coalesce((SELECT n FROM reads WHERE id = ? AND other = ?), 0)'), read: q('INSERT OR REPLACE INTO reads VALUES (?, ?, ?)'),
    trim: q('DELETE FROM messages WHERE pair = ? AND n <= (SELECT n FROM messages WHERE pair = ? ORDER BY n DESC LIMIT 1 OFFSET ?)'), wipe: q('DELETE FROM messages WHERE pair = ?'),
  };
  const pair = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`);
  const clean = () => { db.prepare('DELETE FROM messages WHERE at < ?').run(Date.now() - LIMITS.keepDays * 864e5); db.prepare('DELETE FROM sessions WHERE until < ?').run(Date.now()); };
  clean(); const cleaner = setInterval(clean, 3600e3);

  const online = new Map(); // player id -> Set of connections
  const presence = new Map(); // player id -> { text, server }
  const perIp = new Map();
  const to = (id, type, body = {}) => { for (const c of online.get(id) || []) c.send(type, body); };
  const friendsOf = (id) => Q.of.all(id, 'friend').map((f) => ({ id: f.id, name: f.name, online: online.has(f.id), seen: f.seen, status: presence.get(f.id) || null, unread: Q.unread.get(pair(id, f.id), f.id, id, f.id).c }));
  const lists = (id) => to(id, 'lists', { friends: friendsOf(id), requests: Q.asking.all(id).map((r) => ({ id: r.id, name: r.name })), sent: Q.of.all(id, 'request').map((r) => ({ id: r.id, name: r.name })), blocked: Q.of.all(id, 'block').map((r) => ({ id: r.id, name: r.name })) });
  const tellFriends = (id) => { const p = Q.player.get(id); for (const f of Q.of.all(id, 'friend')) to(f.id, 'presence', { id, name: p.name, online: online.has(id), seen: p.seen, status: presence.get(id) || null }); };
  const isFriend = (a, b) => (Q.link.get(a, b) || {}).kind === 'friend';
  const kind = (a, b) => (Q.link.get(a, b) || {}).kind;
  class Oops extends Error {}
  const uuid = (v) => { if (typeof v !== 'string' || !/^[0-9a-f]{32}$/.test(v)) throw new Oops('bad_request'); return v; };
  const befriend = (a, b) => { if (Q.count.get(a, 'friend').c >= LIMITS.friends || Q.count.get(b, 'friend').c >= LIMITS.friends) throw new Oops('too_many_friends'); Q.setLink.run(a, b, 'friend', Date.now()); Q.setLink.run(b, a, 'friend', Date.now()); lists(a); lists(b); };

  const actions = {
    add(me, { name }) {
      if (typeof name !== 'string' || !/^\w{2,16}$/.test(name)) throw new Oops('bad_name');
      const p = Q.byName.get(name);
      if (!p) throw new Oops('not_found'); if (p.id === me) throw new Oops('yourself');
      if (isFriend(me, p.id)) throw new Oops('already_friends'); if (kind(me, p.id) === 'block') throw new Oops('you_blocked');
      if (kind(p.id, me) === 'request') return befriend(me, p.id);
      if (Q.count.get(me, 'request').c >= LIMITS.requests) throw new Oops('too_many_requests');
      // someone who blocked you looks exactly like someone who has not answered
      Q.setLink.run(me, p.id, 'request', Date.now()); lists(me); if (kind(p.id, me) !== 'block') { lists(p.id); to(p.id, 'request', { id: me, name: Q.player.get(me).name }); }
      return { name: p.name };
    },
    accept(me, { id }) { if (kind(uuid(id), me) !== 'request') throw new Oops('no_request'); befriend(me, id); },
    decline(me, { id }) { if (kind(uuid(id), me) === 'request') Q.cut.run(id, me); lists(me); },
    cancel(me, { id }) { if (kind(me, uuid(id)) === 'request') Q.cut.run(me, id); lists(me); lists(id); },
    remove(me, { id }) { if (isFriend(me, uuid(id))) { Q.cut.run(me, id); Q.cut.run(id, me); Q.wipe.run(pair(me, id)); } lists(me); lists(id); },
    block(me, { id }) { uuid(id); if (!Q.player.get(id) || id === me) throw new Oops('not_found'); if (kind(id, me) !== 'block') Q.cut.run(id, me); Q.setLink.run(me, id, 'block', Date.now()); Q.wipe.run(pair(me, id)); lists(me); lists(id); },
    unblock(me, { id }) { if (kind(me, uuid(id)) === 'block') Q.cut.run(me, id); lists(me); },
    say(me, { id, text }) {
      if (typeof text !== 'string' || !isFriend(me, uuid(id))) throw new Oops('not_friends');
      const t = text.replace(/[\u0000-\u0009\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim(); if (!t) throw new Oops('empty'); if (t.length > LIMITS.text) throw new Oops('too_long');
      const at = Date.now(); const n = Number(Q.say.run(pair(me, id), me, at, t).lastInsertRowid); Q.trim.run(pair(me, id), pair(me, id), LIMITS.history); Q.read.run(me, id, n);
      const name = Q.player.get(me).name; to(id, 'message', { with: me, n, from: me, name, at, text: t }); to(me, 'message', { with: id, n, from: me, name, at, text: t });
    },
    history(me, { id, before }) { if (!isFriend(me, uuid(id))) throw new Oops('not_friends'); return { id, messages: Q.history.all(pair(me, id), Number.isSafeInteger(before) ? before : Number.MAX_SAFE_INTEGER).map((m) => ({ n: m.n, from: m.sender, at: m.at, text: m.text })) }; },
    read(me, { id }) { uuid(id); const l = Q.last.get(pair(me, id)); if (l && l.n) Q.read.run(me, id, l.n); to(me, 'read', { id }); },
    typing(me, { id }) { if (isFriend(me, uuid(id))) to(id, 'typing', { id: me }); },
    status(me, { text, server }) { const s = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, '').slice(0, n) : ''); const next = { text: s(text, 40), server: s(server, 80) }; if (JSON.stringify(next) === JSON.stringify(presence.get(me))) return; presence.set(me, next); tellFriends(me); },
  };

  async function verify(id, name, nonce) {
    const r = await fetch(`${sessionUrl}/session/minecraft/hasJoined?username=${encodeURIComponent(name)}&serverId=${joinHash(nonce)}`, { signal: AbortSignal.timeout(10000) });
    if (r.status !== 200) return null;
    const p = await r.json(); return p.id === id ? p : null; // name as Mojang spells it
  }

  const server = http.createServer((req, res) => { res.setHeader('Content-Type', 'text/plain'); res.end(`Clawd friends server is running. ${online.size} online.\n`); });
  let closing = false;
  const wss = new WebSocketServer({ server, maxPayload: 8192 });
  wss.on('connection', (ws, req) => {
    const ip = trustProxy ? String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress : req.socket.remoteAddress;
    if ((perIp.get(ip) || 0) >= LIMITS.perIp) return ws.close(1013);
    perIp.set(ip, (perIp.get(ip) || 0) + 1);
    const c = { id: null, nonce: crypto.randomBytes(16).toString('hex'), claim: null, budget: 20, over: 0, alive: true, busy: false, send: (type, body = {}) => { if (ws.readyState === 1) ws.send(JSON.stringify({ type, ...body })); } };
    const late = setTimeout(() => { if (!c.id) ws.close(4001, 'login'); }, 30000);
    const refill = setInterval(() => { c.budget = Math.min(20, c.budget + 2); }, 1000); // bursts of 20, then 2 a second
    const enter = (p, token) => {
      clearTimeout(late); c.id = p.id; Q.save.run(p.id, p.name, Date.now());
      if (!online.has(p.id)) online.set(p.id, new Set()); const first = !online.get(p.id).size; online.get(p.id).add(c);
      c.send('ready', { id: p.id, name: p.name, token }); lists(p.id); if (first) tellFriends(p.id);
    };
    ws.on('pong', () => { c.alive = true; }); ws.on('error', () => {});
    ws.on('message', async (raw) => {
      if (c.budget <= 0) { if (++c.over > 100) return ws.close(1008); let re; try { re = JSON.parse(raw).re; } catch {} return c.send('error', { code: 'slow_down', re }); } c.budget--;
      let m; try { m = JSON.parse(raw); } catch { return ws.close(1003); }
      if (!m || typeof m !== 'object') return ws.close(1003);
      if (!c.id) {
        if (c.busy) return; c.busy = true;
        try {
          if (m.type === 'resume' && typeof m.token === 'string') { const s = Q.session.get(sha(m.token), Date.now()); const p = s && Q.player.get(s.id); if (p) return enter(p); return c.send('challenge', { nonce: c.nonce }); }
          if (m.type === 'hello') return c.send('challenge', { nonce: c.nonce });
          if (m.type === 'joined' && /^[0-9a-f]{32}$/.test(m.id || '') && /^\w{1,16}$/.test(m.name || '')) {
            const p = await verify(m.id, m.name, c.nonce); c.nonce = crypto.randomBytes(16).toString('hex'); // one try per nonce
            if (!p) return c.send('denied');
            const token = crypto.randomBytes(32).toString('hex'); Q.addSession.run(sha(token), p.id, Date.now() + 60 * 864e5); return enter(p, token);
          }
        } catch { c.send('denied', { retry: true }); } finally { c.busy = false; }
        return;
      }
      if (m.type === 'signout') { if (typeof m.token === 'string') Q.endSession.run(sha(m.token)); return ws.close(1000); }
      const act = Object.hasOwn(actions, m.type) ? actions[m.type] : null; if (!act) return c.send('error', { code: 'bad_request', re: m.re });
      try { c.send('done', { re: m.re, ...(act(c.id, m) || {}) }); } catch (e) { if (!(e instanceof Oops)) console.error(e); c.send('error', { code: e instanceof Oops ? e.message : 'server', re: m.re }); }
    });
    ws.on('close', () => {
      clearTimeout(late); clearInterval(refill); const left = perIp.get(ip) - 1; if (left > 0) perIp.set(ip, left); else perIp.delete(ip);
      if (closing) return; const set = c.id && online.get(c.id); if (!set) return; set.delete(c);
      if (!set.size) { online.delete(c.id); presence.delete(c.id); const p = Q.player.get(c.id); if (p) Q.save.run(p.id, p.name, Date.now()); tellFriends(c.id); }
    });
    ws.clawd = c;
  });
  const beat = setInterval(() => { for (const ws of wss.clients) { if (ws.clawd && !ws.clawd.alive) { ws.terminate(); continue; } if (ws.clawd) ws.clawd.alive = false; ws.ping(); } }, 30000);
  wss.on('error', () => {}); // ws repeats the server's errors; the one below answers them
  return new Promise((ok, no) => { server.once('error', (e) => { closing = true; clearInterval(beat); clearInterval(cleaner); db.close(); no(e); }); server.listen(port, () => ok({ port: server.address().port, joinHash, close: () => { closing = true; clearInterval(beat); clearInterval(cleaner); for (const ws of wss.clients) ws.terminate(); wss.close(); server.close(); db.close(); } })); });
}
module.exports = { start, joinHash };
if (require.main === module) start().then((s) => { console.log(`Clawd friends server on port ${s.port}`); for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { s.close(); process.exit(0); }); });
