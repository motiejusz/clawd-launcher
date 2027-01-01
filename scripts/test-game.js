'use strict';
// Sign-in, launching and Discord, end to end, against the local stand-ins. Needs a JDK 21 (java + javac).
const fs = require('fs'); const os = require('os'); const path = require('path'); const assert = require('assert');
const mock = require('./mock');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what, ms = 15000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('Timed out: ' + what); await sleep(50); } };

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'clawd-game-'));
  process.env.CLAWD_HOME = path.join(tmp, 'home'); process.env.XDG_RUNTIME_DIR = tmp;
  const m = await mock.start(); Object.assign(process.env, m.env); const { ms } = m;
  const src = (n) => require('../src/main/' + n);
  const auth = src('auth'), store = src('store'), inst = src('instances'), launch = src('launch'), bus = src('bus'), P = src('paths'), perf = src('performance'), discord = src('discord'), game = src('game');
  // stand-in for the OS keychain: reversible, and obviously not plain text
  auth._test.setCrypt({ isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'gnome_libsecret', encryptString: (s) => Buffer.from(s).map((b) => b ^ 0x5a), decryptString: (b) => Buffer.from(b).map((x) => x ^ 0x5a).toString() });
  let n = 0, failed = 0;
  const test = async (name, fn) => { try { await fn(); n++; console.log('  ok   ' + name); } catch (e) { failed++; console.log('  FAIL ' + name + '\n' + (e.stack || e)); } };
  const rejects = async (p, code) => { try { await p; } catch (e) { assert.equal(e.code, code, `${e.code}: ${e.message}`); assert(e.message.length > 15 && !/object Object/.test(e.message)); return e; } throw new Error('expected ' + code); };
  const signIn = async () => { ms.approved = true; const s = await auth.startCode(); return auth.waitForCode(s.attempt); };
  const restart = () => auth._test.forget();

  console.log('Sign-in');
  await test('browser code sign-in waits for approval, then links the account', async () => {
    const s = await auth.startCode();
    assert.equal(s.userCode, 'ABCD-1234'); assert.equal(s.url, 'https://www.microsoft.com/link?otc=ABCD-1234');
    const p = auth.waitForCode(s.attempt); await sleep(350); ms.approved = true;
    const r = await p; assert.equal(r.account.name, 'Rolandas'); assert(r.account.active); assert.equal(ms.ticket.slice(0, 2), 't='); assert(r.account.skinUrl.startsWith('https://'));
  });
  await test('tokens on disk are encrypted and survive a restart without another sign-in', async () => {
    const raw = fs.readFileSync(P.ACCOUNTS).toString('latin1'); assert(!raw.includes('rt1') && !raw.includes('refresh'));
    restart(); ms.calls.length = 0; const a = await auth.launchAuth(); assert.equal(a.name, 'Rolandas'); assert.equal(a.xuid, '2535'); assert.equal(ms.calls.length, 0);
  });
  await test('an expiring session renews itself and saves the rotated token', async () => {
    auth._test.raw().accounts[0].mcExpiresAt = Date.now() + 1000; const old = auth._test.raw().accounts[0].refresh;
    await auth.autoLogin(); restart(); const a = auth._test.raw().accounts[0]; assert.notEqual(a.refresh, old); assert(a.mcExpiresAt > Date.now() + 3600e3);
    a.mcExpiresAt = 0; await auth.session(); // the saved token must be the one that still works
  });
  await test('simultaneous renewals use the refresh token only once', async () => { auth._test.raw().accounts[0].mcExpiresAt = 0; ms.calls.length = 0; await Promise.all([auth.session(), auth.session(), auth.launchAuth()]); assert.equal(ms.calls.filter((c) => c.endsWith('token.srf')).length, 1); });
  await test('no internet: account stays linked and can play offline', async () => { auth._test.raw().accounts[0].mcExpiresAt = 0; ms.down = true; const a = await auth.launchAuth(); assert(a.offline); assert.equal(a.accessToken, '0'); assert(!auth.list().accounts[0].needsSignIn); const e = await rejects(auth.startCode(), 'OFFLINE'); assert(e.offline); ms.down = false; });
  await test('second account, switching, and sign-out', async () => {
    const one = auth.list().accounts[0].id; ms.uuid = 'b'.repeat(32); ms.name = 'Second'; await signIn();
    assert.equal(auth.list().accounts.length, 2); assert.equal((await auth.launchAuth()).name, 'Second');
    auth.setActive(one); assert.equal((await auth.launchAuth()).name, 'Rolandas'); restart(); assert.equal(auth.list().accounts.find((a) => a.active).id, one);
    auth.remove(one); assert.equal((await auth.launchAuth()).name, 'Second'); auth.remove('b'.repeat(32)); assert(!fs.existsSync(P.ACCOUNTS)); restart(); assert.equal(auth.list().accounts.length, 0); await assert.rejects(auth.launchAuth(), { code: 'NO_ACCOUNT' });
    ms.uuid = 'a'.repeat(32); ms.name = 'Rolandas';
  });
  await test('every refusal gives a clear reason', async () => {
    ms.declined = true; await rejects(signIn(), 'DECLINED'); ms.declined = false;
    ms.xerr = 2148916233; await rejects(signIn(), 'NO_XBOX'); ms.xerr = 2148916238; await rejects(signIn(), 'XBOX_CHILD'); ms.xerr = null;
    ms.owned = false; await rejects(signIn(), 'NOT_OWNED'); ms.entitled = true; await rejects(signIn(), 'NO_PROFILE'); ms.owned = true; ms.entitled = false;
    ms.rate = true; await rejects(signIn(), 'RATE_LIMIT'); ms.rate = false;
    ms.approved = false; ms.codeLife = 0.3; const s = await auth.startCode(); await rejects(auth.waitForCode(s.attempt), 'CODE_EXPIRED'); ms.codeLife = 0;
    const c = await auth.startCode(); const w = auth.waitForCode(c.attempt); auth.cancelLink(); await rejects(w, 'CANCELLED'); assert.equal(auth.list().accounts.length, 0);
  });
  await test('own Azure application uses the Entra endpoints', async () => {
    store.set({ msClientId: '12345678-1234-1234-1234-123456789abc' }); ms.approved = true; const s = await auth.startCode(); assert.equal(s.userCode, 'ENTR-0001'); await auth.waitForCode(s.attempt); assert.equal(ms.ticket.slice(0, 2), 'd=');
    ms.notApproved = true; await rejects(signIn(), 'APP_NOT_APPROVED'); ms.notApproved = false; store.set({ msClientId: '' });
  });
  await test('skin upload and capes', async () => {
    const id = auth.list().accounts[0].id; const png = Buffer.alloc(40); png.writeUInt32BE(0x89504e47, 0); png.writeUInt32BE(64, 16); png.writeUInt32BE(64, 20); const f = path.join(tmp, 'skin.png'); fs.writeFileSync(f, png);
    await auth.uploadSkin(id, f, 'slim'); assert.equal(ms.skinUploads, 1); png.writeUInt32BE(128, 16); fs.writeFileSync(f, png); await assert.rejects(auth.uploadSkin(id, f), /64x64/);
    assert.equal((await auth.equipCape(id, 'c2')).accounts[0].capes.find((c) => c.active).id, 'c2'); assert(!(await auth.equipCape(id, null)).accounts[0].capes.some((c) => c.active));
    for (const k of ms.mcTokens.keys()) ms.mcTokens.set(k, false); await auth.equipCape(id, 'c1'); // token revoked early: renews and retries
  });
  await test('a sign-in ended by Microsoft asks for a new one', async () => { const a = auth._test.raw().accounts[0]; a.mcExpiresAt = 0; ms.badGrant = true; await rejects(auth.launchAuth(), 'SESSION_EXPIRED'); assert(auth.list().accounts[0].needsSignIn); ms.badGrant = false; await signIn(); assert(!auth.list().accounts[0].needsSignIn); });

  console.log('Launching');
  const events = []; bus.on('launch:status', (e) => events.push(e));
  const dc = await mock.discord(tmp); assert.equal(store.get().discord.clientId, '1588605657244893259'); await discord.applySettings();
  const play = async (o, opts = {}, patch) => {
    let i = inst.create({ name: o.name || o.loader, preset: 'balanced', ...o }); if (patch) { inst.update(i.id, patch); i = inst.get(i.id); }
    events.length = 0; await launch.launch(i.id, opts); await until(() => events.some((e) => e.stage === 'running'), 'game start');
    const dir = inst.gameDir(i.id); const txt = fs.readFileSync(path.join(dir, 'started.txt'), 'utf8').split('\n');
    const args = txt.filter((l) => l.startsWith('ARG ')).map((l) => l.slice(4)); const jvm = txt.filter((l) => l.startsWith('JVM ')).map((l) => l.slice(4));
    return { i, dir, args, jvm, cp: txt.find((l) => l.startsWith('CP ')).slice(3), loader: txt.find((l) => l.startsWith('LOADER ')).slice(7), arg: (k) => args[args.indexOf(k) + 1], quit: async () => { fs.writeFileSync(path.join(dir, 'quit'), ''); return until(() => events.find((e) => ['closed', 'crashed'].includes(e.stage)), 'game exit'); } };
  };
  await test('vanilla: downloads, verifies, starts, logs, closes', async () => {
    const g = await play({ name: 'Vanilla', mcVersion: '1.21.11', loader: 'vanilla' });
    assert.equal(g.arg('--username'), 'Rolandas'); assert.equal(g.arg('--uuid'), 'a'.repeat(32)); assert(g.arg('--accessToken').startsWith('h.')); assert.equal(g.arg('--version'), '1.21.11'); assert.equal(g.arg('--width'), '1280'); assert(!g.args.includes('--demo')); assert(!g.args.some((a) => a.includes('${')));
    assert(!g.cp.includes('other-os')); assert(g.jvm.some((x) => x.startsWith('-Xmx'))); assert(g.jvm.some((x) => x.startsWith('-Dlog4j.configurationFile=')));
    assert(launch.logOf(g.i.id).some((l) => /^\[\d\d:\d\d:\d\d\] \[Render thread\/INFO\]: Sound engine started$/.test(l)));
    await until(() => launch.listRunning()[0], 'running'); await sleep(2600); const end = await g.quit(); assert.equal(end.stage, 'closed');
    const r = inst.get(g.i.id); assert.equal(r.sessions, 1); assert(r.runs[0].startupMs > 100 && r.runs[0].startupMs < 10000); assert(r.runs[0].peakRamMB > 5); assert(perf.benchmarks()[0].runs >= 1);
    assert(!fs.readFileSync(path.join(inst.dirOf(g.i.id), 'launcher-output.log'), 'utf8').includes(g.arg('--accessToken')));
  });
  await test('second launch works with no internet at all', async () => { const before = { ...m.state.hits }; const i = inst.list().find((x) => x.name === 'Vanilla'); fs.rmSync(path.join(inst.gameDir(i.id), 'quit')); events.length = 0; await launch.launch(i.id); await until(() => events.some((e) => e.stage === 'running'), 'start'); launch.stop(i.id); const e = await until(() => events.find((x) => ['closed', 'crashed'].includes(x.stage)), 'stop'); assert.equal(e.stage, 'closed'); assert.deepEqual(Object.keys(m.state.hits).filter((k) => m.state.hits[k] !== before[k]), []); });
  await test('1.8.9: old argument format, natives, classic server join', async () => { const g = await play({ name: 'Old', mcVersion: '1.8.9', loader: 'vanilla' }, { server: 'play.example.com:25570' }); assert.equal(g.arg('--server'), 'play.example.com'); assert.equal(g.arg('--port'), '25570'); assert.equal(g.arg('--userProperties'), '{}'); const nat = g.jvm.find((x) => x.startsWith('-Djava.library.path=')).slice(20); assert(fs.existsSync(path.join(nat, 'liblwjgl.so'))); assert(!fs.existsSync(path.join(nat, 'META-INF'))); await g.quit(); });
  await test('Fabric with performance mods, joining a server', async () => { const g = await play({ name: 'Fab', mcVersion: '1.21.11', loader: 'fabric', preset: 'maximum_fps' }, { server: 'mc.example.com' }); assert.equal(g.loader, 'yes'); assert.equal(g.arg('--quickPlayMultiplayer'), 'mc.example.com'); const mods = fs.readdirSync(path.join(g.dir, 'mods')); assert(mods.includes('sodium-1.0.jar') && mods.includes('fabric-api-1.0.jar') && mods.includes('clawd-client.jar'), mods.join()); assert(g.jvm.some((x) => /^-Dclawd\.bridge=\d+:[0-9a-f]{48}$/.test(x))); assert.equal(inst.get(g.i.id).loaderVersion, '0.18.1'); assert.equal(store.get().recentServers[0], 'mc.example.com'); await g.quit(); assert(launch.removePerfMods(g.i.id).removed >= 5); assert.equal(fs.readdirSync(path.join(g.dir, 'mods')).filter((f) => f.endsWith('.jar') && f !== 'clawd-client.jar').length, 0); });
  await test('Quilt', async () => { const g = await play({ name: 'Q', mcVersion: '1.21.4', loader: 'quilt' }); assert.equal(g.loader, 'yes'); await g.quit(); });
  for (const [loader, mc, id] of [['forge', '1.20.1', '1.20.1-forge-47.4.0'], ['neoforge', '1.21.1', 'neoforge-21.1.201']]) await test(`${loader}: runs the installer steps and its JVM arguments`, async () => { const g = await play({ name: loader, mcVersion: mc, loader }); assert.equal(g.loader, 'yes'); assert.equal(g.arg('--launchTarget'), 'client'); assert(g.jvm.includes(`-DignoreList=x,${id}.jar`)); assert(g.cp.endsWith(`${id}.jar`)); assert(fs.existsSync(path.join(P.ROOT, 'libraries/demo/patched/1/patched-1-client.jar'))); await g.quit(); });
  await test('every preset starts the JVM', async () => { for (const preset of Object.keys(perf.PRESETS)) { const g = await play({ name: 'P' + preset, mcVersion: '1.21.4', loader: 'vanilla', preset }); await g.quit(); } });
  await test('world join, fullscreen and manual memory', async () => { const g = await play({ name: 'W', mcVersion: '1.21.4', loader: 'vanilla' }, { world: 'My World' }, { memoryMB: 1536, resolution: { fullscreen: true }, jvmArgs: '-Dmine=1' }); assert.equal(g.arg('--quickPlaySingleplayer'), 'My World'); assert(g.args.includes('--fullscreen') && !g.args.includes('--width')); assert(g.jvm.includes('-Xmx1536M') && g.jvm.includes('-Dmine=1')); await g.quit(); });
  await test('a crash is detected and explained', async () => { const i = inst.create({ name: 'Boom', mcVersion: '1.21.4', loader: 'vanilla' }); fs.mkdirSync(inst.gameDir(i.id), { recursive: true }); fs.writeFileSync(path.join(inst.gameDir(i.id), 'crash'), ''); events.length = 0; await launch.launch(i.id); const e = await until(() => events.find((x) => x.stage === 'crashed'), 'crash'); assert.equal(e.problems[0].id, 'oom'); });
  await test('the in-game menu goes only where it fits, and leaves if the first start fails', async () => {
    const q = inst.list().find((x) => x.name === 'Q'); assert(!fs.existsSync(path.join(inst.gameDir(q.id), 'mods', 'clawd-client.jar')));
    const i = inst.create({ name: 'First', mcVersion: '1.21.11', loader: 'fabric', preset: 'custom' }); const mod = path.join(inst.gameDir(i.id), 'mods', 'clawd-client.jar'); fs.mkdirSync(path.dirname(mod), { recursive: true }); fs.writeFileSync(path.join(inst.gameDir(i.id), 'crash'), '');
    events.length = 0; await launch.launch(i.id); await until(() => events.find((x) => x.stage === 'crashed'), 'crash'); assert.equal(inst.get(i.id).clawdMod, false); fs.rmSync(path.join(inst.gameDir(i.id), 'crash'));
    events.length = 0; await launch.launch(i.id); await until(() => events.find((x) => x.stage === 'running'), 'start'); assert(!fs.existsSync(mod)); launch.stop(i.id); await until(() => events.find((x) => x.stage === 'closed'), 'stop');
    const { blamed } = src('clientmod'); assert(blamed('java.lang.NoSuchMethodError\n at gg.clawd.client.Hud.render(Hud.java:1)')); assert(!blamed('java.lang.Error\n at com.other.Mod.run\n-- System Details --\n clawd: Clawd Client 1.0.0\n gg.clawd.client.ClawdClient'));
  });
  await test('a damaged library is replaced by Repair', async () => { const f = path.join(P.ROOT, 'libraries/demo/library/1/library-1.jar'); const good = fs.readFileSync(f); fs.writeFileSync(f, Buffer.alloc(good.length)); await game.ensureFiles('1.21.11', tmp, { deep: true }); assert(fs.readFileSync(f).equals(good)); });
  await test('a library with a wrong checksum is never used', async () => { m.state.corruptLib = true; fs.rmSync(path.join(P.ROOT, 'libraries/demo/library'), { recursive: true }); const i = inst.create({ name: 'Bad', mcVersion: '1.20.6', loader: 'vanilla' }); await assert.rejects(launch.launch(i.id), /Checksum mismatch/); assert.equal(launch.listRunning().length, 0); m.state.corruptLib = false; fs.rmSync(path.join(P.ROOT, 'versions/1.20.6'), { recursive: true }); });
  await test('Stop while still preparing cancels cleanly', async () => { const i = inst.create({ name: 'Cancel', mcVersion: '1.20.6', loader: 'vanilla' }); const p = launch.launch(i.id); launch.stop(i.id); assert((await p).cancelled); assert.equal(launch.listRunning().length, 0); });

  console.log('Discord');
  await test('presence follows the game and respects privacy', async () => {
    await until(() => dc.seen.length, 'presence'); assert(dc.seen.some((a) => a && a.details === 'Idling' && a.state === "Made by Clawd Studio's" && /^https:.*discord\.png$/.test(a.assets.large_image) && !a.buttons && !a.timestamps)); assert(dc.seen.some((a) => a && a.details === 'mc.example.com' && a.state === "Made by Clawd Studio's" && a.assets.large_text === 'Minecraft 1.21.11'));
    for (const [a, b] of [['donutsmp.net:25565', 'donutsmp.net'], ['DonutSMP.net.', 'donutsmp.net'], ['84.15.2.9', ''], ['192.168.1.4:25565', ''], ['localhost', ''], ['pc.local', '']]) assert.equal(discord.publicAddress(a), b, a);
    dc.seen.length = 0; store.set({ discord: { showServer: false, showInstance: false, customStatus: 'Hello' } }); await discord.applySettings(); const g = await play({ name: 'SecretName', mcVersion: '1.21.11', loader: 'fabric' }, { server: 'mc.example.com' }); await until(() => dc.seen.some((a) => a && a.details === 'Playing multiplayer' && a.state === 'Hello'), 'private presence'); assert(!/SecretName|example\.com/.test(JSON.stringify(dc.seen))); await g.quit();
    store.set({ discord: { enabled: false } }); await discord.applySettings(); assert(!discord.status().connected);
  });
  await test('reconnects after Discord restarts', async () => { store.set({ discord: { enabled: true } }); await discord.applySettings(); await until(() => discord.status().connected, 'connect'); dc.close(); await until(() => !discord.status().connected, 'disconnect'); const again = await mock.discord(tmp); await until(() => again.seen.length, 'automatic reconnect', 20000); again.close(); });

  await discord.disconnect(); m.close();
  console.log(`\n${n} passed${failed ? `, ${failed} FAILED` : ''}`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
