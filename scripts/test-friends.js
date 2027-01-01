'use strict';
process.env.CLAWD_HOST_PORT = process.env.CLAWD_HOST_PORT || '18788';
// Friends end to end: the real server, the launcher's client, and the real mod code playing in a stand-in game.
// The last part needs the mod built with mod/tools/build.py and is skipped otherwise.
const fs = require('fs'); const os = require('os'); const path = require('path'); const assert = require('assert'); const crypto = require('crypto');
const { spawn } = require('child_process'); const WebSocket = require('ws'); const mock = require('./mock');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what, ms = 15000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('Timed out: ' + what); await sleep(25); } };

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'clawd-friends-')); process.env.CLAWD_HOME = path.join(tmp, 'home');
  const m = await mock.start(); Object.assign(process.env, m.env); const { ms } = m;
  const { start, joinHash } = require('../server/server'); let srv = await start({ port: 0, data: path.join(tmp, 'db'), sessionUrl: process.env.CLAWD_SESSION }); const port = srv.port;
  const src = (n) => require('../src/main/' + n); const auth = src('auth'), store = src('store'), friends = src('friends'), bus = src('bus'), bridge = src('bridge'), P = src('paths');
  auth._test.setCrypt({ isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'x', encryptString: (s) => Buffer.from(s).map((b) => b ^ 0x5a), decryptString: (b) => Buffer.from(b).map((x) => x ^ 0x5a).toString() });
  let n = 0, failed = 0; const test = async (name, fn) => { try { await fn(); n++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n' + (e.stack || e)); } };

  /** Another player, speaking the protocol directly. */
  const player = async (name, { token, lie } = {}) => {
    const id = crypto.createHash('md5').update(name).digest('hex'); const mc = 'tok-' + name; ms.mcTokens.set(mc, { uuid: id, name });
    const ws = new WebSocket(`ws://127.0.0.1:${port}`); const got = []; let re = 0; ws.on('error', () => {}); ws.on('message', (d) => got.push(JSON.parse(d))); await new Promise((r) => ws.once('open', r));
    const p = { id, name, got, ws, raw: (o) => ws.send(JSON.stringify(o)), wait: (f, what) => until(() => got.find(typeof f === 'string' ? (x) => x.type === f : f), what || f), last: (t) => [...got].reverse().find((x) => x.type === t), do: async (type, b = {}) => { const k = ++re; p.raw({ type, re: k, ...b }); const a = await until(() => got.find((x) => x.re === k), type); if (a.type === 'error') throw Object.assign(new Error(a.code), { code: a.code }); return a; }, close: () => ws.close() };
    if (token) p.raw({ type: 'resume', token }); else {
      p.raw({ type: 'hello' }); const c = await p.wait('challenge');
      if (!lie) await fetch(`${process.env.CLAWD_SESSION}/session/minecraft/join`, { method: 'POST', body: JSON.stringify({ accessToken: mc, selectedProfile: id, serverId: joinHash(c.nonce) }) });
      p.raw({ type: 'joined', id, name }); if (lie) return p;
    }
    const r = await p.wait('ready'); p.token = r.token || token; return p;
  };
  const code = (p, c) => assert.rejects(p, { code: c });

  console.log('Server');
  let ann, ben, cat;
  await test('nobody gets in under someone else\'s name', async () => { const x = await player('Faker', { lie: true }); await x.wait('denied'); x.raw({ type: 'add', re: 1, name: 'Ann' }); await sleep(100); assert(!x.got.some((g) => g.re === 1 && g.type === 'done')); x.close(); const y = new WebSocket(`ws://127.0.0.1:${port}`); await new Promise((r) => y.once('open', r)); y.send(JSON.stringify({ type: 'resume', token: 'f'.repeat(64) })); const a = await new Promise((r) => y.once('message', (d) => r(JSON.parse(d)))); assert.equal(a.type, 'challenge'); y.close(); });
  await test('request, accept, both see each other', async () => { ann = await player('Ann'); ben = await player('Ben'); await code(ann.do('add', { name: 'Nobody' }), 'not_found'); await code(ann.do('add', { name: 'ann' }), 'yourself'); await code(ann.do('say', { id: ben.id, text: 'hi' }), 'not_friends'); await ann.do('add', { name: 'bEN' }); await ben.wait('request'); await code(ann.do('accept', { id: ben.id }), 'no_request'); await ben.do('accept', { id: ann.id }); await until(() => ann.last('lists').friends.length === 1, 'list'); assert(ann.last('lists').friends[0].online); });
  await test('chat, unread, history, control characters', async () => { await ann.do('say', { id: ben.id, text: 'hi\u202e there\u0007' }); const g = await ben.wait('message'); assert.equal(g.text, 'hi there'); assert.equal(g.name, 'Ann'); await code(ann.do('say', { id: ben.id, text: ' ' }), 'empty'); await code(ann.do('say', { id: ben.id, text: 'x'.repeat(501) }), 'too_long'); ben.close(); await ann.wait((x) => x.type === 'presence' && !x.online, 'offline'); await ann.do('say', { id: ben.id, text: 'later' }); ben = await player('Ben', { token: ben.token }); assert.equal(ben.last('lists') || (await ben.wait('lists')), ben.last('lists')); assert.equal(ben.last('lists').friends[0].unread, 2); await ben.do('read', { id: ann.id }); assert.deepEqual((await ben.do('history', { id: ann.id })).messages.map((x) => x.text), ['hi there', 'later']); });
  await test('strangers cannot read or follow anyone', async () => { cat = await player('Cat'); await code(cat.do('history', { id: ann.id }), 'not_friends'); await ann.do('status', { text: 'Playing Minecraft', server: 'donutsmp.net' }); await ben.wait((x) => x.type === 'presence' && x.status && x.status.server === 'donutsmp.net', 'status'); await sleep(50); assert(!cat.got.some((x) => x.type === 'presence')); });
  await test('block is silent and complete', async () => { await ann.do('block', { id: cat.id }); await cat.do('add', { name: 'Ann' }); await sleep(50); assert(!ann.got.some((x) => x.type === 'request' && x.id === cat.id)); await ann.do('unblock', { id: cat.id }); await ann.do('block', { id: cat.id }); assert.equal(ann.last('lists').requests.length, 0); });
  await test('floods and junk are stopped', async () => { const z = await player('Zed'); for (let i = 0; i < 40; i++) z.raw({ type: 'read', re: 1000 + i, id: 'a'.repeat(32) }); await z.wait((x) => x.code === 'slow_down', 'limit'); await sleep(1200); z.ws.send('{'); await new Promise((r) => z.ws.once('close', r)); const big = await player('Big'); big.ws.send('x'.repeat(9000)); await new Promise((r) => big.ws.once('close', r)); for (const t of ['constructor', '__proto__', 'toString']) { await code(cat.do(t), 'bad_request'); } });

  console.log('Launcher');
  ms.approved = true; const events = []; bus.on('friends:message', (e) => events.push(e));
  await test('without an account or address it waits politely', async () => { await friends.start(); assert.equal(friends.snapshot().state, 'setup'); store.set({ friends: { server: `ws://127.0.0.1:${port}` } }); await friends.restart(); assert.equal(friends.snapshot().state, 'signin'); });
  await test('hosting survives several restarts at once', async () => {
    store.set({ friends: { host: true } }); await Promise.all([friends.restart(), friends.restart(), friends.restart()]); assert(store.get().friends.host); assert(friends.snapshot().hosting); assert.equal(friends.snapshot().problem, null);
    store.set({ friends: { host: false } }); await Promise.all([friends.restart(), friends.restart()]); assert.equal(friends.snapshot().hosting, ''); assert.equal(friends.snapshot().state, 'signin');
  });
  await test('hosting on a port somebody else uses says so and turns itself off', async () => {
    const taken = require('net').createServer(); await new Promise((r) => taken.listen(Number(process.env.CLAWD_HOST_PORT), r)); store.set({ friends: { host: true } }); await friends.restart();
    assert.equal(friends.snapshot().state, 'setup'); assert.match(friends.snapshot().problem, /already uses this port/); assert.equal(store.get().friends.host, false); await new Promise((r) => taken.close(r)); await friends.restart(); assert.equal(friends.snapshot().state, 'signin');
  });
  await test('connects by itself after sign-in; only Mojang sees the token', async () => { const s = await auth.startCode(); await auth.waitForCode(s.attempt); await until(() => friends.snapshot().state === 'online', 'online'); assert.equal(friends.snapshot().me.name, 'Rolandas'); assert(!fs.readFileSync(path.join(tmp, 'db', 'friends.db')).includes(auth._test.raw().accounts[0].mcToken)); });
  await test('add, chat both ways, friendly errors', async () => { await assert.rejects(friends.send('add', { name: 'Nobody' }), /No Clawd player/); await friends.send('add', { name: 'Ben' }); await ben.wait((x) => x.type === 'request' && x.name === 'Rolandas'); await ben.do('accept', { id: 'a'.repeat(32) }); await until(() => friends.snapshot().friends.length, 'friend'); await friends.history(ben.id); await friends.say(ben.id, 'labas ąčęėįšųūž 👋'); await ben.wait((x) => x.text === 'labas ąčęėįšųūž 👋', 'message'); await ben.do('say', { id: 'a'.repeat(32), text: 'hey' }); await until(() => events.some((e) => e.text === 'hey' && !e.mine), 'reply'); assert.equal(friends.snapshot().friends[0].unread, 1); friends.read(ben.id); await until(() => !friends.snapshot().friends[0].unread, 'read'); assert.equal((await friends.history(ben.id)).length, 2); assert((await friends.head(ben.id)).startsWith('data:image/png')); });
  await test('friends see the server only if you allow it', async () => { const d = src('discord'); d.setState({ mode: 'playing', activity: 'multiplayer', server: 'donutsmp.net' }); await ben.wait((x) => x.id === 'a'.repeat(32) && x.status && x.status.server === 'donutsmp.net', 'server'); store.set({ friends: { showServer: false } }); friends.pushStatus(); await until(() => { const p = ben.last('presence'); return p.status && p.status.text === 'Playing Minecraft' && p.status.server === ''; }, 'hidden'); store.set({ friends: { showServer: true } }); d.reset(); });
  await test('server restart: reconnects without bothering Mojang, nothing lost', async () => { const joins = m.state.hits['/session/session/minecraft/join']; srv.close(); await until(() => friends.snapshot().state === 'offline', 'offline'); await assert.rejects(friends.say(ben.id, 'x'), /offline/); srv = await start({ port, data: path.join(tmp, 'db'), sessionUrl: process.env.CLAWD_SESSION }); await until(() => friends.snapshot().state === 'online' && friends.snapshot().friends.length, 'back', 20000); assert.equal(m.state.hits['/session/session/minecraft/join'], joins); ben = await player('Ben', { token: ben.token }); assert.equal((await friends.history(ben.id)).length, 2); });

  const built = path.join(__dirname, '..', 'mod', 'build', 'direct', 'classes');
  if (fs.existsSync(built)) {
    console.log('In game');
    await test('a wrong secret is refused', async () => { const t = await bridge.ticket('inst-1'); const s = require('net').connect(Number(t.value.split(':')[0]), '127.0.0.1'); s.write('auth\twrong\n'); await new Promise((r) => s.once('close', r)); t.end(); });
    await test('the real mod shows friends, gets a message, answers, and reports FPS and server', async () => {
      const t = await bridge.ticket('inst-1'); const fps = [], servers = []; bus.on('game:fps', (x) => fps.push(x)); bus.on('game:server', (x) => servers.push(x.server));
      const shots = process.env.MODSHOTS || path.join(tmp, 'shots'); const c = spawn('sh', [path.join(__dirname, '..', 'mod/tools/preview.sh'), shots, `-Dclawd.bridge=${t.value}`, ...(process.env.MODLANG ? [`-Dclawd.lang=${process.env.MODLANG}`] : [])], { stdio: ['ignore', 'pipe', 'pipe'] }); let out = ''; c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (out += d));
      await until(() => bridge.linked('inst-1'), 'link', 60000); await until(() => /switches itself off/.test(out), 'menu checks', 60000); await ben.do('say', { id: 'a'.repeat(32), text: 'Are you coming to the mine?' });
      const exit = await new Promise((r) => c.once('close', r)); assert.equal(exit, 0, out.slice(-1500)); console.log(out.split('\n').filter((l) => /^  ok/.test(l)).map((l) => '     ' + l.trim().slice(3)).join('\n'));
      assert((await ben.do('history', { id: 'a'.repeat(32) })).messages.some((x) => /torches/.test(x.text))); assert(fps.length || servers.includes('donutsmp.net')); await until(() => !bridge.linked('inst-1'), 'unlink'); t.end();
    });
  } else console.log('In game: skipped, build the mod with mod/tools/build.py first');

  friends.disconnect(); bridge.close(); for (const p of [ann, ben, cat]) p.close(); srv.close(); m.close();
  console.log(`\n${n} passed${failed ? `, ${failed} FAILED` : ''}`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
