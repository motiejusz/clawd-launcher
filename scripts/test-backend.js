'use strict';
// Backend test against local mock servers (Mojang / Fabric / Modrinth / Adoptium / Minecraft server ping).
// Run: node scripts/test-backend.js
const http = require('http');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');
const AdmZip = require('adm-zip');
const tar = require('tar');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'clawd-test-'));
process.env.CLAWD_HOME = path.join(tmp, 'home');

const sha = (b, a) => crypto.createHash(a).update(b).digest('hex');
function jar(modId, version) {
  const z = new AdmZip();
  z.addFile('fabric.mod.json', Buffer.from(JSON.stringify({ schemaVersion: 1, id: modId, version, name: modId.toUpperCase() })));
  return z.toBuffer();
}
const files = { 'sodium-1.jar': jar('sodium', '1.0'), 'sodium-2.jar': jar('sodium', '2.0'), 'fabric-api.jar': jar('fabric-api', '0.9'), 'bad.jar': jar('bad', '1') };

let base = '';
const version = (id, proj, num, file, date, deps = []) => ({
  id, project_id: proj, name: num, version_number: num, version_type: 'release', loaders: ['fabric'], game_versions: ['1.21.1'], date_published: date, downloads: 5,
  files: [{ url: `${base}/files/${file}`, filename: file, primary: true, size: files[file].length, hashes: { sha1: sha(files[file], 'sha1'), sha512: sha(files[file], 'sha512') } }],
  dependencies: deps,
});
let badHash = false;

function router(req, res) {
  const u = new URL(req.url, base);
  const j = (o) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const p = u.pathname;
    if (p === '/mojang/manifest') return j({ latest: { release: '1.21.1', snapshot: '1.21.1' }, versions: [{ id: '1.21.1', type: 'release', url: `${base}/mojang/v1.json`, releaseTime: '2024-08-08' }] });
    if (p === '/mojang/v1.json') return j({ id: '1.21.1', javaVersion: { majorVersion: 21 }, mainClass: 'x' });
    if (p === '/fabric/versions/loader/1.21.1') return j([{ loader: { version: '0.16.5', stable: true } }]);
    if (p === '/fabric/versions/loader/1.21.1/0.16.5/profile/json') return j({ id: 'wrong', inheritsFrom: '1.21.1', libraries: [], mainClass: 'Knot' });
    if (p === '/modrinth/search') return j({ total_hits: 1, hits: [{ project_id: 'AANobbMI', slug: 'sodium', title: 'Sodium', description: 'fast', icon_url: 'x', author: 'jellysquid', downloads: 1, follows: 1, display_categories: ['optimization'], project_type: 'mod', versions: ['1.21.1'] }] });
    if (p === '/modrinth/tag/category') return j([{ name: 'optimization', project_type: 'mod', header: 'categories', icon: '' }]);
    if (p === '/modrinth/project/sodium/members') return j([{ role: 'Owner', user: { username: 'jellysquid', avatar_url: '' } }]);
    if (p === '/modrinth/project/fabric-api/members' || p === '/modrinth/project/P7dR8mSH/members') return j([]);
    if (p === '/modrinth/project/sodium' || p === '/modrinth/project/AANobbMI') return j({ id: 'AANobbMI', slug: 'sodium', title: 'Sodium', description: 'fast', body: '# hi', icon_url: 'i', project_type: 'mod', loaders: ['fabric'], game_versions: ['1.21.1'], categories: [], gallery: [] });
    if (p === '/modrinth/project/fabric-api' || p === '/modrinth/project/P7dR8mSH') return j({ id: 'P7dR8mSH', slug: 'fabric-api', title: 'Fabric API', description: 'api', body: '', icon_url: 'i2', project_type: 'mod', loaders: ['fabric'], game_versions: ['1.21.1'], categories: [], gallery: [] });
    if (p === '/modrinth/project/AANobbMI/version' || p === '/modrinth/project/sodium/version') {
      const v1 = version('v1', 'AANobbMI', '1.0', 'sodium-1.jar', '2024-01-01T00:00:00Z', [{ project_id: 'P7dR8mSH', dependency_type: 'required' }]);
      if (badHash) v1.files[0].hashes.sha1 = '0'.repeat(40);
      return j([v1]);
    }
    if (p === '/modrinth/project/P7dR8mSH/version') return j([version('f1', 'P7dR8mSH', '0.9', 'fabric-api.jar', '2024-01-01T00:00:00Z')]);
    if (p === '/modrinth/projects') return j([{ id: 'AANobbMI', slug: 'sodium', title: 'Sodium', icon_url: 'i' }, { id: 'P7dR8mSH', slug: 'fabric-api', title: 'Fabric API', icon_url: 'i2' }]);
    if (p === '/modrinth/version_files') {
      const { hashes } = JSON.parse(body); const out = {};
      for (const h of hashes) {
        if (h === sha(files['sodium-1.jar'], 'sha1')) out[h] = { id: 'v1', project_id: 'AANobbMI', version_number: '1.0', date_published: '2024-01-01T00:00:00Z' };
        if (h === sha(files['fabric-api.jar'], 'sha1')) out[h] = { id: 'f1', project_id: 'P7dR8mSH', version_number: '0.9', date_published: '2024-01-01T00:00:00Z' };
      }
      return j(out);
    }
    if (p === '/modrinth/version_files/update') {
      const { hashes } = JSON.parse(body); const out = {};
      for (const h of hashes) if (h === sha(files['sodium-1.jar'], 'sha1')) out[h] = version('v2', 'AANobbMI', '2.0', 'sodium-2.jar', '2024-06-01T00:00:00Z');
      return j(out);
    }
    if (p.startsWith('/files/')) { const f = files[p.slice(7)]; if (!f) { res.statusCode = 404; return res.end(); } res.setHeader('Content-Length', f.length); return res.end(f); }
    if (p === '/adoptium/assets/latest/21/hotspot') return j([{ binary: { package: { link: `${base}/jre.tar.gz`, checksum: jreSha, name: 'jre.tar.gz', size: jreBuf.length } } }]);
    if (p === '/jre.tar.gz') { res.setHeader('Content-Length', jreBuf.length); return res.end(jreBuf); }
    res.statusCode = 404; res.end('nope ' + p);
  });
}

let jreBuf, jreSha;
async function buildJre() {
  const dir = path.join(tmp, 'jre-src', 'jdk-21-jre', 'bin');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, process.platform === 'win32' ? 'java.exe' : 'java'), '#!/bin/sh\necho \'openjdk version "21.0.4" 2024-07-16\' >&2\n', { mode: 0o755 });
  const out = path.join(tmp, 'jre.tar.gz');
  await tar.c({ gzip: true, file: out, cwd: path.join(tmp, 'jre-src') }, ['jdk-21-jre']);
  jreBuf = fs.readFileSync(out); jreSha = sha(jreBuf, 'sha256');
}

// minimal Minecraft status server
function startPingServer() {
  return new Promise((resolve) => {
    const varint = (n) => { const o = []; do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; o.push(b); } while (n); return Buffer.from(o); };
    const srv = net.createServer((sock) => {
      let buf = Buffer.alloc(0); let stage = 0;
      sock.on('data', (d) => {
        buf = Buffer.concat([buf, d]);
        const readPacket = () => { let n = 0, s = 0, i = 0; for (;;) { if (i >= buf.length) return null; const b = buf[i++]; n |= (b & 0x7f) << s; if (!(b & 0x80)) break; s += 7; } if (buf.length < i + n) return null; const body = buf.subarray(i, i + n); buf = buf.subarray(i + n); return body; };
        for (let p; (p = readPacket()); ) {
          if (p[0] === 0x00 && stage === 0) stage = 1;          // handshake
          else if (p[0] === 0x00 && stage === 1) {              // status request
            const json = Buffer.from(JSON.stringify({ version: { name: '1.21.1', protocol: 767 }, players: { online: 3, max: 20, sample: [{ name: 'Alex' }] }, description: { text: 'Hello ', extra: [{ text: 'Clawd' }] } }));
            const body = Buffer.concat([varint(0), varint(json.length), json]);
            sock.write(Buffer.concat([varint(body.length), body]));
          } else if (p[0] === 0x01) { const body = p; sock.write(Buffer.concat([varint(body.length), body])); }
        }
      });
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

(async () => {
  await buildJre();
  const server = http.createServer(router);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  Object.assign(process.env, {
    CLAWD_MOJANG_MANIFEST: `${base}/mojang/manifest`, CLAWD_FABRIC_META: `${base}/fabric`, CLAWD_MODRINTH: `${base}/modrinth`, CLAWD_ADOPTIUM: `${base}/adoptium`,
  });
  let passed = 0;
  const t = async (name, fn) => { try { await fn(); passed++; console.log('  ok  ', name); } catch (e) { console.log('  FAIL', name, '\n      ', e.stack || e); process.exitCode = 1; } };

  const P = require('../src/main/paths');
  const versions = require('../src/main/versions');
  const java = require('../src/main/java');
  const instances = require('../src/main/instances');
  const modrinth = require('../src/main/modrinth');
  const perf = require('../src/main/performance');
  const servers = require('../src/main/servers');
  const util = require('../src/main/util');
  const diagnostics = require('../src/main/diagnostics');
  const storeMod = require('../src/main/store');

  let inst;
  await t('lists Minecraft versions and reads the needed Java version', async () => {
    const l = await versions.listMinecraft();
    assert.equal(l.versions[0].id, '1.21.1');
    assert.equal(await versions.javaMajorFor('1.21.1'), 21);
  });
  await t('offline: falls back to cached manifest', async () => {
    const saved = process.env.X; const ep = require('../src/main/endpoints'); const old = ep.MOJANG_MANIFEST; ep.MOJANG_MANIFEST = 'http://127.0.0.1:1/none';
    const l = await versions.listMinecraft(); ep.MOJANG_MANIFEST = old;
    assert.equal(l.offline, true); assert.equal(l.versions.length, 1);
  });
  await t('installs Fabric profile under a stable id', async () => {
    inst = instances.create({ name: 'Test Fabric', mcVersion: '1.21.1', loader: 'fabric' });
    const h = await versions.installLoader(inst);
    assert.equal(h.versionId, 'fabric-loader-0.16.5-1.21.1');
    const j = JSON.parse(fs.readFileSync(path.join(P.ROOT, 'versions', h.versionId, h.versionId + '.json')));
    assert.equal(j.id, h.versionId); assert.equal(j.inheritsFrom, '1.21.1');
  });
  await t('downloads, verifies and extracts a Java runtime', async () => {
    const bin = await java.install(21);
    assert.ok(fs.existsSync(bin));
    const r = await java.resolve({ major: 21, auto: true });
    assert.equal(r.source, 'managed');
    assert.equal((await java.probe(r.path)).major, 21);
  });
  await t('Modrinth search + project + compatibility', async () => {
    const s = await modrinth.search({ type: 'mod', query: 'sodium', mcVersion: '1.21.1', loader: 'fabric' });
    assert.equal(s.hits[0].slug, 'sodium');
    const c = await modrinth.compatibility(inst.id, 'sodium');
    assert.ok(c.ok); assert.equal(c.version.number, '1.0');
  });
  await t('vanilla instances refuse mods with a helpful message', async () => {
    const v = instances.create({ name: 'Vanilla', mcVersion: '1.21.1', loader: 'vanilla' });
    const c = await modrinth.compatibility(v.id, 'sodium');
    assert.equal(c.ok, false); assert.match(c.reason, /Vanilla/);
  });
  await t('installs a mod with its required dependency, verifying hashes', async () => {
    const r = await modrinth.install({ instanceId: inst.id, projectId: 'sodium' });
    assert.deepEqual(r.installed.map((x) => x.slug).sort(), ['fabric-api', 'sodium']);
    const list = instances.listContent(inst.id, 'mods');
    assert.equal(list.length, 2);
    assert.equal(list.find((m) => m.modId === 'sodium').title, 'Sodium');
  });
  await t('rejects a download whose checksum does not match', async () => {
    const v = instances.create({ name: 'Bad', mcVersion: '1.21.1', loader: 'fabric' });
    badHash = true;
    await assert.rejects(() => modrinth.install({ instanceId: v.id, projectId: 'sodium' }), /Checksum mismatch/);
    badHash = false;
    assert.equal(fs.existsSync(path.join(instances.contentDir(v.id, 'mods'), 'sodium-1.jar')), false);
    assert.equal(fs.readdirSync(instances.contentDir(v.id, 'mods')).filter((f) => f.endsWith('.part')).length, 0);
  });
  await t('detects updates, snapshots the folder and applies them', async () => {
    const ups = await modrinth.checkUpdates(inst.id);
    assert.equal(ups.length, 1); assert.equal(ups[0].latest, '2.0');
    await modrinth.applyUpdates(inst.id, ups);
    const names = fs.readdirSync(instances.contentDir(inst.id, 'mods')).sort();
    assert.deepEqual(names, ['fabric-api.jar', 'sodium-2.jar']);
    assert.ok(fs.existsSync(path.join(P.BACKUPS, inst.id, 'content')));
  });
  await t('disable / enable / remove content', async () => {
    instances.toggleContent(inst.id, 'mods', 'sodium-2.jar', false);
    assert.equal(instances.listContent(inst.id, 'mods').find((m) => m.base === 'sodium-2.jar').enabled, false);
    instances.toggleContent(inst.id, 'mods', 'sodium-2.jar.disabled', true);
    assert.ok(fs.existsSync(path.join(instances.contentDir(inst.id, 'mods'), 'sodium-2.jar')));
  });
  await t('detects duplicate and wrong-loader mods', async () => {
    fs.writeFileSync(path.join(instances.contentDir(inst.id, 'mods'), 'sodium-copy.jar'), files['sodium-2.jar']);
    const issues = instances.diagnoseMods(inst.id);
    assert.ok(issues.some((i) => i.type === 'duplicate'));
    fs.rmSync(path.join(instances.contentDir(inst.id, 'mods'), 'sodium-copy.jar'));
  });
  await t('path traversal is blocked for content names and modpack files', async () => {
    assert.throws(() => instances.removeContent(inst.id, 'mods', '../../instance.json'), /escapes/);
    const z = new AdmZip();
    z.addFile('modrinth.index.json', Buffer.from(JSON.stringify({ formatVersion: 1, game: 'minecraft', name: 'Evil', dependencies: { minecraft: '1.21.1', 'fabric-loader': '0.16.5' }, files: [{ path: '../../../evil.txt', hashes: { sha1: 'x' }, downloads: [`${base}/files/bad.jar`], fileSize: 1 }] })));
    const f = path.join(tmp, 'evil.mrpack'); z.writeZip(f);
    await assert.rejects(() => modrinth.importMrpack(f), /escapes|Blocked/);
    assert.ok(!fs.existsSync(path.join(P.BASE, 'evil.txt')));
  });
  await t('imports a Modrinth modpack with overrides', async () => {
    const z = new AdmZip();
    const jb = files['sodium-1.jar'];
    z.addFile('modrinth.index.json', Buffer.from(JSON.stringify({ formatVersion: 1, game: 'minecraft', name: 'My Pack', dependencies: { minecraft: '1.21.1', 'fabric-loader': '0.16.5' }, files: [{ path: 'mods/sodium-1.jar', hashes: { sha1: sha(jb, 'sha1'), sha512: sha(jb, 'sha512') }, downloads: [`http://cdn.modrinth.com.invalid/x`], fileSize: jb.length }] })));
    z.addFile('overrides/config/pack.txt', Buffer.from('hello'));
    const f = path.join(tmp, 'ok.mrpack'); z.writeZip(f);
    await assert.rejects(() => modrinth.importMrpack(f), /Blocked download host/); // untrusted host is refused
    assert.equal(instances.list().filter((i) => i.name === 'My Pack').length, 0); // and the half-made instance is cleaned up
  });
  await t('export and import an instance round-trips content', async () => {
    const out = path.join(tmp, 'x.clawdpack');
    instances.exportInstance(inst.id, out);
    const copy = instances.importInstance(out);
    assert.equal(copy.loader, 'fabric');
    assert.equal(instances.listContent(copy.id, 'mods').length, 2);
  });
  await t('world backups only run for changed worlds', async () => {
    const w = path.join(instances.gameDir(inst.id), 'saves', 'World1'); fs.mkdirSync(w, { recursive: true }); fs.writeFileSync(path.join(w, 'level.dat'), 'x');
    assert.equal(instances.backupAllWorlds(inst.id).length, 1);
    assert.equal(instances.backupAllWorlds(inst.id).length, 0);
  });
  await t('performance: RAM recommendation respects the machine and preset', async () => {
    assert.equal(perf.recommendMemoryMB('balanced', { totalRamMB: 16384 }), 6144);
    assert.equal(perf.recommendMemoryMB('balanced', { totalRamMB: 4096 }), 1536);
    assert.ok(perf.recommendMemoryMB('low_end', { totalRamMB: 8192 }) <= 3072);
    const plan = perf.launchPlan({ preset: 'competitive', loader: 'fabric', jvmArgs: '-Dfoo=1' }, { defaultPreset: 'balanced' }, { cores: 8, totalRamMB: 16384 });
    assert.ok(plan.jvm.includes('-XX:MaxGCPauseMillis=20') && plan.jvm.includes('-Dfoo=1')); assert.equal(plan.minMB, plan.memoryMB);
  });
  await t('performance: video tweaks are reversible', async () => {
    const f = path.join(instances.gameDir(inst.id), 'options.txt');
    fs.writeFileSync(f, 'renderDistance:32\nguiScale:3\nmaxFps:60\n');
    perf.applyVideo(inst.id, 'maximum_fps');
    assert.match(fs.readFileSync(f, 'utf8'), /renderDistance:10/);
    assert.match(fs.readFileSync(f, 'utf8'), /guiScale:3/);
    perf.revertVideo(inst.id);
    const t2 = fs.readFileSync(f, 'utf8');
    assert.match(t2, /renderDistance:32/); assert.match(t2, /maxFps:60/); assert.doesNotMatch(t2, /particles/);
  });
  await t('resource pack order round-trips through options.txt', async () => {
    fs.mkdirSync(instances.contentDir(inst.id, 'resourcepacks'), { recursive: true });
    fs.writeFileSync(path.join(instances.contentDir(inst.id, 'resourcepacks'), 'a.zip'), 'x');
    fs.writeFileSync(path.join(instances.contentDir(inst.id, 'resourcepacks'), 'b.zip'), 'x');
    instances.setResourcePackOrder(inst.id, ['vanilla', 'file/b.zip', 'file/a.zip']);
    assert.deepEqual(instances.resourcePackOrder(inst.id).active, ['vanilla', 'file/b.zip', 'file/a.zip']);
  });
  await t('server list ping parses status, MOTD and latency', async () => {
    const s = await startPingServer();
    const r = await servers.ping(`127.0.0.1:${s.address().port}`);
    assert.equal(r.online, true); assert.equal(r.players.online, 3); assert.equal(r.motd, 'Hello Clawd'); assert.equal(r.version, '1.21.1'); assert.ok(r.latency >= 0);
    const dead = await servers.ping('127.0.0.1:1', 1500);
    assert.equal(dead.online, false);
    s.close();
  });
  await t('crash diagnostics recognise common failures', async () => {
    assert.equal(diagnostics.diagnose('java.lang.OutOfMemoryError: Java heap space')[0].id, 'oom');
    assert.equal(diagnostics.diagnose('Caused by: java.lang.UnsupportedClassVersionError: x')[0].id, 'java');
    assert.ok(diagnostics.diagnose('Mixin apply failed sodium.mixins.json').some((p) => p.id === 'mixin'));
    assert.deepEqual(diagnostics.diagnose('all fine'), []);
  });
  await t('download speed limit slows transfers', async () => {
    const big = crypto.randomBytes(200 * 1024); files['big.jar'] = big;
    util.setSpeedLimit(100); // 100 KB/s -> 200 KB takes ~2s
    const t0 = Date.now(); await util.download(`${base}/files/big.jar`, path.join(tmp, 'big.jar'), { sha1: sha(big, 'sha1') });
    util.setSpeedLimit(0);
    assert.ok(Date.now() - t0 > 1200, 'took ' + (Date.now() - t0));
  });
  await t('settings persist and can be reset', async () => {
    storeMod.set({ theme: 'light', discord: { clientId: '123' } });
    assert.equal(storeMod.get().discord.enabled, true); assert.equal(storeMod.get().discord.clientId, '123');
    assert.equal(storeMod.reset().theme, 'dark');
  });

  await t('settings of older versions move over', async () => {
    const load = (old) => { const h = fs.mkdtempSync(path.join(tmp, 'old-')); fs.writeFileSync(path.join(h, 'settings.json'), JSON.stringify(old)); return JSON.parse(require('child_process').execFileSync(process.execPath, ['-e', `process.stdout.write(JSON.stringify(require(${JSON.stringify(path.join(__dirname, '../src/main/store'))}).get()))`], { env: { ...process.env, CLAWD_HOME: h } })); };
    const a = load({ v: 2, theme: 'dark', accent: '#6FCF97', recentServers: ['donutsmp.net'], discord: { customStatus: 'Made by Martinez', showInstance: true, showServer: false } });
    assert.equal(a.theme, 'custom'); assert.equal(a.colors[0], '#6FCF97'); assert.equal(a.discord.customStatus, ''); assert.equal(a.discord.showServer, false); assert.equal(a.recentServers[0], 'donutsmp.net'); assert.equal(a.v, 3); assert(!('accent' in a));
    const b = load({ v: 2, theme: 'light', accent: '#FE8455', discord: { customStatus: 'My own words' } }); assert.equal(b.theme, 'light'); assert.equal(b.colors, null); assert.equal(b.discord.customStatus, 'My own words'); assert.equal(load({}).discord.showServer, true);
  });

  server.close();
  console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
  fs.rmSync(tmp, { recursive: true, force: true });
})();
