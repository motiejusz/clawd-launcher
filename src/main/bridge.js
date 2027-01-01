'use strict';
// The link between the running game (Clawd Client mod) and the launcher, on this computer only.
// Each launch gets its own random secret; anything that does not know it is dropped. Format: one line per message, parts separated by tabs.
const net = require('net');
const crypto = require('crypto');
const bus = require('./bus');
const friends = require('./friends');

const esc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\r/g, '').replace(/\n/g, '\\n');
const unesc = (s) => s.replace(/\\(.)/g, (_, c) => (c === 't' ? '\t' : c === 'n' ? '\n' : c));
const secrets = new Map(); // secret -> instance id
const games = new Set();
let server = null, ready = null;

const statusText = (f) => (!f.online ? 'Offline' : (f.status && (f.status.server || f.status.text)) || 'Online');
const row = (f) => [f.id, f.name, f.online ? 1 : 0, statusText(f), f.unread || 0];
const person = (r) => [r.id, r.name, 0, '', 0];

function pushLists(g) {
  const s = friends.snapshot();
  g.send('state', s.state === 'online' ? 'online' : ['off', 'setup', 'signin'].includes(s.state) ? 'off' : 'offline');
  g.send('friends', ...[...s.friends].sort((a, b) => b.online - a.online || a.name.localeCompare(b.name)).flatMap(row));
  g.send('requests', ...s.requests.flatMap(person));
}
async function pushChat(g) { const id = g.open; if (!id) return; try { const l = await friends.history(id); const me = friends.snapshot().me; if (g.open === id) g.send('chat', id, ...l.slice(-80).flatMap((m) => [me && m.from === me.id ? 1 : 0, m.at, m.text])); } catch {} }
bus.on('friends', () => { for (const g of games) pushLists(g); });
bus.on('friends:message', (m) => { for (const g of games) { if (g.open === m.with) { friends.read(m.with); pushChat(g); } else if (!m.mine) g.send('message', m.with, m.name, m.text); } });

async function command(g, p) {
  const note = (fn) => fn().catch((e) => g.send('notice', e.message));
  switch (p[0]) {
    case 'open': g.open = p[1] || ''; if (g.open) { friends.read(g.open); await pushChat(g); } break;
    case 'send': await note(() => friends.say(p[1], p[2] || '')); break;
    case 'add': await note(async () => { await friends.send('add', { name: p[1] }); g.send('notice', `Request sent to ${p[1]}`); }); break;
    case 'accept': case 'decline': await note(() => friends.send(p[0], { id: p[1] })); break;
    case 'fps': bus.emit('game:fps', { id: g.instance, fps: Number(p[1]) || 0, low: Number(p[2]) || 0 }); break;
    case 'server': bus.emit('game:server', { id: g.instance, server: p[1] || '' }); break;
    default:
  }
}
function start() {
  if (ready) return ready;
  ready = new Promise((ok, no) => {
    server = net.createServer((sock) => {
      const g = { instance: null, open: '', send: (...parts) => { if (sock.writable) sock.write(parts.map(esc).join('\t') + '\n'); } };
      let buf = ''; sock.setEncoding('utf8'); sock.setNoDelay(true);
      const late = setTimeout(() => { if (!g.instance) sock.destroy(); }, 5000);
      sock.on('error', () => {});
      sock.on('data', (d) => {
        buf += d; if (buf.length > 65536) return sock.destroy();
        const lines = buf.split('\n'); buf = lines.pop();
        for (const line of lines) {
          const p = line.split('\t').map(unesc);
          if (g.instance) { command(g, p).catch(() => {}); continue; }
          const id = p[0] === 'auth' && secrets.get(p[1]); if (!id) return sock.destroy();
          clearTimeout(late); g.instance = id; games.add(g); pushLists(g); bus.emit('game:linked', { id });
        }
      });
      sock.on('close', () => { clearTimeout(late); games.delete(g); });
    });
    server.on('error', no);
    server.listen(0, '127.0.0.1', () => ok(server.address().port));
  });
  ready.catch(() => { ready = null; });
  return ready;
}
/** "port:secret" for one launch of one instance. */
async function ticket(instanceId) { const port = await start(); const s = crypto.randomBytes(24).toString('hex'); secrets.set(s, instanceId); return { value: `${port}:${s}`, end: () => secrets.delete(s) }; }
const linked = (instanceId) => [...games].some((g) => g.instance === instanceId);
function close() { for (const g of games) g.send('state', 'offline'); if (server) server.close(); server = null; ready = null; }
module.exports = { ticket, linked, close };
