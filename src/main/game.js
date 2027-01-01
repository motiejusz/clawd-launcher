'use strict';
// Installs and starts Minecraft from Mojang's own version files: every file is checked against its published checksum,
// downloads share the launcher's speed limit, and the JVM/game arguments come from the version itself.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const AdmZip = require('adm-zip');
const P = require('./paths');
const EP = require('./endpoints');
const { download, pool, hashFile, readJson, writeJson, ensureDir, within } = require('./util');

const OS_NAME = { win32: 'windows', darwin: 'osx' }[process.platform] || 'linux';
const ARCH = { ia32: 'x86', x64: 'x86_64', arm64: 'arm64' }[process.arch] || process.arch;
const LIBS = path.join(P.ROOT, 'libraries');
const ASSETS = path.join(P.ROOT, 'assets');
const versionDir = (id) => path.join(P.ROOT, 'versions', id);
const versionFile = (id) => path.join(versionDir(id), `${id}.json`);

/* ------------------------------ version metadata ------------------------------ */

/** Mojang rules: nothing matches = not allowed, otherwise the last matching rule decides. */
function allowed(rules, features = {}) {
  if (!rules || !rules.length) return true;
  let ok = false;
  for (const r of rules) {
    const o = r.os || {};
    if (o.name && o.name !== OS_NAME) continue;
    if (o.arch && o.arch !== ARCH) continue;
    if (o.version && !new RegExp(o.version).test(os.release())) continue;
    if (r.features && !Object.entries(r.features).every(([k, v]) => !!features[k] === v)) continue;
    ok = r.action === 'allow';
  }
  return ok;
}

/** "group:artifact:version[:classifier][@ext]" -> repository path */
function mavenPath(name) {
  const [coords, ext = 'jar'] = name.split('@');
  const [g, a, v, c] = coords.split(':');
  return `${g.replace(/\./g, '/')}/${a}/${v}/${a}-${v}${c ? '-' + c : ''}.${ext}`;
}
const libKey = (name) => { const [c] = name.split('@'); const [g, a, , cl] = c.split(':'); return `${g}:${a}:${cl || ''}`; };

/** Version JSON with everything inherited from its parent (loader profile on top of vanilla). */
function resolveVersion(id) {
  const v = readJson(versionFile(id), null);
  if (!v) throw new Error(`Version files for ${id} are missing. Repair the instance and try again.`);
  if (!v.inheritsFrom) return { ...v, jarId: id, baseId: id };
  const base = resolveVersion(v.inheritsFrom);
  const own = new Set((v.libraries || []).map((l) => libKey(l.name)));
  return {
    ...base, ...v, id, baseId: base.baseId, jarId: base.jarId,
    libraries: [...(v.libraries || []), ...base.libraries.filter((l) => !own.has(libKey(l.name)))],
    arguments: base.arguments || v.arguments ? { game: [...((base.arguments || {}).game || []), ...((v.arguments || {}).game || [])], jvm: [...((base.arguments || {}).jvm || []), ...((v.arguments || {}).jvm || [])] } : undefined,
    minecraftArguments: v.minecraftArguments || base.minecraftArguments,
    downloads: base.downloads, assetIndex: base.assetIndex, assets: base.assets, logging: base.logging || v.logging, javaVersion: base.javaVersion,
  };
}

/** What a library entry means on this computer: a jar for the class path and/or natives to unpack. */
function libraryFiles(lib) {
  if (!allowed(lib.rules) || lib.clientreq === false) return [];
  const out = [];
  const d = lib.downloads || {};
  const nat = lib.natives && lib.natives[OS_NAME];
  if (d.artifact) out.push({ path: d.artifact.path || mavenPath(lib.name), url: d.artifact.url, sha1: d.artifact.sha1, size: d.artifact.size, cp: true });
  else if (!lib.downloads && !lib.natives) {
    const p = mavenPath(lib.name);
    let base = (lib.url || EP.MOJANG_LIBRARIES).replace(/^http:/, EP.MOJANG_LIBRARIES.startsWith('http:') ? 'http:' : 'https:').replace(/\/?$/, '/');
    if (/files\.minecraftforge\.net/.test(base)) base = EP.FORGE_MAVEN + '/';
    out.push({ path: p, url: base + p, sha1: lib.sha1, size: lib.size, cp: true });
  }
  if (nat) {
    const c = nat.replace('${arch}', process.arch === 'ia32' ? '32' : '64');
    const f = (d.classifiers || {})[c];
    if (f) out.push({ path: f.path || mavenPath(`${lib.name}:${c}`), url: f.url, sha1: f.sha1, size: f.size, natives: true, exclude: (lib.extract && lib.extract.exclude) || ['META-INF/'] });
    else if (!lib.downloads) { const p = mavenPath(`${lib.name}:${c}`); out.push({ path: p, url: (lib.url || EP.MOJANG_LIBRARIES) + p, natives: true, exclude: ['META-INF/'] }); }
  }
  return out;
}

async function good(file, f, deep) {
  let st; try { st = fs.statSync(file); } catch { return false; }
  if (!st.size || (f.size && st.size !== f.size)) return false;
  return !deep || !f.sha1 || (await hashFile(file)) === f.sha1;
}
async function fetchAll(files, { deep, label, n = 10, onProgress }) {
  let done = 0, last = 0;
  const say = (force) => { const now = Date.now(); if (force || now - last > 150) { last = now; onProgress(label, done, files.length); } };
  say(true);
  await pool(files, n, async (f) => {
    if (!(await good(f.dest, f, deep))) {
      if (!f.url) throw new Error(`${path.basename(f.dest)} is missing. Repair the instance and try again.`);
      await download(f.url, f.dest, { sha1: f.sha1, size: f.size });
    }
    done++; say();
  });
  say(true);
}

/* -------------------------------- installation -------------------------------- */

/** Download whatever is missing. deep = also re-check the checksum of files that are already here (Repair). */
async function ensureFiles(id, gameDir, { deep = false, onProgress = () => {} } = {}) {
  const v = resolveVersion(id);
  const jar = path.join(versionDir(v.jarId), `${v.jarId}.jar`);
  const c = v.downloads.client;
  await fetchAll([{ dest: jar, url: c.url, sha1: c.sha1, size: c.size }], { deep, label: 'Downloading Minecraft', onProgress });

  const libs = v.libraries.flatMap(libraryFiles).map((f) => ({ ...f, dest: within(LIBS, f.path) }));
  const unique = [...new Map(libs.map((f) => [f.dest, f])).values()];
  await fetchAll(unique, { deep, label: 'Downloading libraries', onProgress });

  const natives = path.join(versionDir(v.baseId), `natives-${OS_NAME}-${ARCH}`);
  ensureDir(natives);
  for (const f of libs.filter((x) => x.natives)) {
    const zip = new AdmZip(f.dest);
    for (const e of zip.getEntries()) {
      if (e.isDirectory || f.exclude.some((x) => e.entryName.startsWith(x))) continue;
      const out = within(natives, e.entryName);
      if (fs.existsSync(out) && fs.statSync(out).size === e.header.size) continue;
      ensureDir(path.dirname(out)); fs.writeFileSync(out, e.getData());
    }
  }

  const ai = v.assetIndex;
  const indexFile = path.join(ASSETS, 'indexes', `${ai.id}.json`);
  if (!(await good(indexFile, ai, true))) await download(ai.url, indexFile, { sha1: ai.sha1, size: ai.size });
  const index = readJson(indexFile, { objects: {} });
  const objects = [...new Map(Object.values(index.objects).map((o) => [o.hash, o])).values()].map((o) => ({ dest: path.join(ASSETS, 'objects', o.hash.slice(0, 2), o.hash), url: `${EP.MOJANG_ASSETS}/${o.hash.slice(0, 2)}/${o.hash}`, sha1: o.hash, size: o.size }));
  await fetchAll(objects, { deep, label: 'Downloading sounds and textures', n: 24, onProgress });
  let gameAssets = ASSETS; // very old versions want real file names instead of hashes
  if (index.virtual || index.map_to_resources) {
    gameAssets = index.map_to_resources ? path.join(gameDir, 'resources') : path.join(ASSETS, 'virtual', ai.id);
    for (const [name, o] of Object.entries(index.objects)) {
      const out = within(gameAssets, name);
      if (fs.existsSync(out) && fs.statSync(out).size === o.size) continue;
      ensureDir(path.dirname(out)); fs.copyFileSync(path.join(ASSETS, 'objects', o.hash.slice(0, 2), o.hash), out);
    }
  }

  let logArg = null; // Mojang's logging config also closes the Log4Shell hole in older versions, so it is not optional
  const lc = v.logging && v.logging.client;
  if (lc) {
    const f = path.join(ASSETS, 'log_configs', lc.file.id);
    if (!(await good(f, lc.file, true))) await download(lc.file.url, f, { sha1: lc.file.sha1, size: lc.file.size });
    logArg = lc.argument.replace('${path}', f);
  }
  // Forge looks for "<version id>.jar" on the class path, the way the official launcher lays it out.
  let cpJar = jar;
  if (v.id !== v.jarId && /forge/i.test(v.id)) {
    cpJar = path.join(versionDir(v.id), `${v.id}.jar`);
    if (!(await good(cpJar, { size: fs.statSync(jar).size }))) { fs.rmSync(cpJar, { force: true }); try { fs.linkSync(jar, cpJar); } catch { fs.copyFileSync(jar, cpJar); } }
  }
  return { v, natives, gameAssets, logArg, classpath: [...new Set(libs.filter((f) => f.cp).map((f) => f.dest)), cpJar] };
}

/* ---------------------------------- arguments ---------------------------------- */

function buildArgs(files, o) {
  const { v, natives, gameAssets, logArg, classpath } = files;
  const features = { has_custom_resolution: !o.fullscreen && !!o.width, has_quick_plays_support: false, is_demo_user: false, is_quick_play_multiplayer: !!o.server, is_quick_play_singleplayer: !!o.world, is_quick_play_realms: false };
  const vars = {
    auth_player_name: o.auth.name, auth_uuid: o.auth.uuid, auth_access_token: o.auth.accessToken, auth_session: `token:${o.auth.accessToken}:${o.auth.uuid}`, auth_xuid: o.auth.xuid, clientid: o.auth.clientId,
    user_type: 'msa', user_properties: '{}', version_name: v.id, version_type: v.type || 'release', game_directory: o.gameDir, assets_root: ASSETS, game_assets: gameAssets, assets_index_name: v.assetIndex.id,
    resolution_width: o.width, resolution_height: o.height, quickPlayMultiplayer: o.server, quickPlaySingleplayer: o.world, quickPlayPath: 'quickplay.json',
    natives_directory: natives, launcher_name: 'ClawdLauncher', launcher_version: require('../../package.json').version, classpath: classpath.join(path.delimiter), classpath_separator: path.delimiter, library_directory: LIBS,
  };
  const fill = (s) => s.replace(/\$\{(\w+)\}/g, (m, k) => (k in vars && vars[k] != null ? String(vars[k]) : m));
  const flat = (list) => list.flatMap((a) => (typeof a === 'string' ? [a] : allowed(a.rules, features) ? [].concat(a.value) : []));
  const legacyJvm = ['-Djava.library.path=${natives_directory}', '-Dminecraft.launcher.brand=${launcher_name}', '-Dminecraft.launcher.version=${launcher_version}', '-cp', '${classpath}'];
  if (OS_NAME === 'windows') legacyJvm.unshift('-XX:HeapDumpPath=MojangTricksIntelDriversForPerformance_javaw.exe_minecraft.exe.heapdump');
  const jvmSrc = v.arguments && v.arguments.jvm && v.arguments.jvm.length ? flat(v.arguments.jvm) : legacyJvm;
  const game = v.minecraftArguments ? v.minecraftArguments.split(' ') : flat(v.arguments.game);
  const jvm = [`-Xmx${o.memoryMB}M`, `-Xms${o.minMB}M`, ...(logArg ? [logArg] : []), ...jvmSrc.map(fill), ...(o.jvm || [])];
  const out = game.map(fill);
  const modern = !v.minecraftArguments;
  if (o.fullscreen) out.push('--fullscreen');
  else if (!modern && o.width) out.push('--width', String(o.width), '--height', String(o.height));
  if (o.server && !out.includes('--quickPlayMultiplayer')) { const [h, p] = splitHost(o.server); out.push('--server', h, '--port', p); } // before 1.20
  return [...jvm, v.mainClass, ...out];
}
function splitHost(a) { const m = /^(.*?)(?::(\d+))?$/.exec(a); return [m[1], m[2] || '25565']; }
const supportsWorldJoin = (v) => JSON.stringify((v.arguments || {}).game || []).includes('quickPlaySingleplayer');

function start(java, args, gameDir) {
  ensureDir(gameDir);
  let exe = java;
  if (process.platform === 'win32') {
    // javaw never opens a console. windowsHide must stay off for it: that flag also hides the game's own window.
    const w = java.replace(/java(\.exe)?$/i, 'javaw$1');
    if (w !== java && (!path.isAbsolute(w) || fs.existsSync(w))) exe = w;
  }
  return spawn(exe, args, { cwd: gameDir, windowsHide: false, stdio: ['ignore', 'pipe', 'pipe'] });
}

/** Mojang's log config prints XML events. Turn them back into readable lines; anything else passes through. */
function logReader(onLine) {
  let buf = '', ev = null, cdata = null;
  const line = (l) => {
    if (cdata) {
      const end = l.indexOf(']]>');
      if (end < 0) { emit(l); return; }
      if (l.slice(0, end)) emit(l.slice(0, end));
      cdata = null; return;
    }
    let m;
    if ((m = /<log4j:Event\b([^>]*)>/.exec(l))) { const at = (k) => (new RegExp(`${k}="([^"]*)"`).exec(m[1]) || [])[1] || ''; ev = { level: at('level'), thread: at('thread'), at: new Date(Number(at('timestamp')) || Date.now()) }; return; }
    if (/<\/log4j:Event>/.test(l)) { ev = null; return; }
    if ((m = /<log4j:(Message|Throwable)><!\[CDATA\[(.*)$/.exec(l))) {
      const end = m[2].indexOf(']]>'); const text = end < 0 ? m[2] : m[2].slice(0, end);
      if (end < 0) cdata = m[1];
      onLine(m[1] === 'Message' && ev ? `[${ev.at.toTimeString().slice(0, 8)}] [${ev.thread}/${ev.level}]: ${text}` : text);
      return;
    }
    if (l.trim()) onLine(l);
  };
  const emit = (l) => onLine(l);
  return (chunk) => { buf += chunk; const parts = buf.split(/\r?\n/); buf = parts.pop(); parts.forEach(line); };
}

/* ------------------------------ Forge and NeoForge ------------------------------ */

function runJava(java, args, cwd) {
  return new Promise((resolve, reject) => {
    const c = spawn(java, args, { cwd, windowsHide: true }); let out = '';
    const add = (d) => { out = (out + d).slice(-6000); };
    c.stdout.on('data', add); c.stderr.on('data', add);
    c.on('error', reject);
    c.on('close', (code) => (code === 0 ? resolve(out) : reject(new Error(`The installer step failed (exit ${code}).\n${out.trim().split('\n').slice(-6).join('\n')}`))));
  });
}

/** Install from a Forge/NeoForge installer jar, running its own processors. Returns the version id to launch. */
async function installForge(installerJar, { java, mcVersion, onProgress = () => {} }) {
  const zip = new AdmZip(installerJar);
  const text = (n) => { const e = zip.getEntry(n.replace(/^\//, '')); return e ? e.getData() : null; };
  const prof = JSON.parse(text('install_profile.json').toString('utf8'));
  if (prof.versionInfo) { // 1.12.1 and older
    const info = prof.versionInfo; info.id = info.id || prof.install.target;
    if (!info.inheritsFrom) info.inheritsFrom = mcVersion;
    const dest = within(LIBS, mavenPath(prof.install.path));
    ensureDir(path.dirname(dest)); fs.writeFileSync(dest, text(prof.install.filePath));
    for (const l of info.libraries) if (l.name === prof.install.path) l.downloads = { artifact: { path: mavenPath(l.name), url: '' } };
    writeJson(versionFile(info.id), info);
    return info.id;
  }
  const info = JSON.parse(text(prof.json || 'version.json').toString('utf8'));
  const marker = path.join(versionDir(info.id), '.installed');
  if (fs.existsSync(marker) && fs.existsSync(versionFile(info.id))) return info.id;

  for (const e of zip.getEntries()) if (!e.isDirectory && e.entryName.startsWith('maven/')) { const out = within(LIBS, e.entryName.slice(6)); ensureDir(path.dirname(out)); fs.writeFileSync(out, e.getData()); }
  const libs = [...(prof.libraries || []), ...info.libraries].flatMap(libraryFiles).map((f) => ({ ...f, dest: within(LIBS, f.path) })).filter((f) => f.url);
  await fetchAll([...new Map(libs.map((f) => [f.dest, f])).values()], { deep: true, label: 'Downloading loader files', onProgress });

  const mc = path.join(versionDir(mcVersion), `${mcVersion}.jar`);
  const cl = readJson(versionFile(mcVersion), {}).downloads.client;
  if (!(await good(mc, cl, true))) { onProgress('Downloading Minecraft', 0, 0); await download(cl.url, mc, { sha1: cl.sha1, size: cl.size }); }

  const tmp = fs.mkdtempSync(path.join(P.CACHE, 'forge-'));
  try {
    const art = (s) => within(LIBS, mavenPath(s.slice(1, -1)));
    const data = { SIDE: 'client', MINECRAFT_JAR: mc, MINECRAFT_VERSION: mcVersion, ROOT: P.ROOT, INSTALLER: installerJar, LIBRARY_DIR: LIBS };
    for (const [k, d] of Object.entries(prof.data || {})) {
      const s = d.client;
      if (s.startsWith('[')) data[k] = art(s);
      else if (s.startsWith("'")) data[k] = s.slice(1, -1);
      else { const out = within(tmp, s.replace(/^\//, '')); ensureDir(path.dirname(out)); fs.writeFileSync(out, text(s)); data[k] = out; }
    }
    const fill = (s) => (/^\[.*\]$/.test(s) ? art(s) : s.replace(/\{(\w+)\}/g, (m, k) => (k in data ? data[k] : m)).replace(/^'(.*)'$/, '$1'));
    const steps = (prof.processors || []).filter((p) => !p.sides || p.sides.includes('client'));
    let n = 0;
    for (const p of steps) {
      onProgress('Setting up the mod loader', n++, steps.length);
      const outs = Object.entries(p.outputs || {}).map(([f, h]) => [fill(f), fill(h)]);
      const ok = async () => { for (const [f, h] of outs) if (!fs.existsSync(f) || (await hashFile(f)) !== h) return false; return true; };
      if (outs.length && (await ok())) continue;
      const jar = within(LIBS, mavenPath(p.jar));
      const main = (/^Main-Class:\s*(\S+)/m.exec(new AdmZip(jar).readAsText('META-INF/MANIFEST.MF')) || [])[1];
      if (!main) throw new Error(`The installer step ${p.jar} has no main class.`);
      await runJava(java, ['-cp', [jar, ...(p.classpath || []).map((c) => within(LIBS, mavenPath(c)))].join(path.delimiter), main, ...(p.args || []).map(fill)], tmp);
      if (!(await ok())) throw new Error('The mod loader installer produced a damaged file. Try again.');
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  if (!info.inheritsFrom) info.inheritsFrom = mcVersion;
  writeJson(versionFile(info.id), info);
  fs.writeFileSync(marker, new Date().toISOString());
  return info.id;
}

module.exports = { allowed, mavenPath, resolveVersion, ensureFiles, buildArgs, supportsWorldJoin, start, logReader, installForge, versionDir };
