'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const P = require('./paths');
const { readJson, writeJson, safeName, within, ensureDir, dirSize } = require('./util');
const options = require('./options');

const LOADERS = ['vanilla', 'fabric', 'quilt', 'forge', 'neoforge'];
const KINDS = { mods: 'mods', resourcepacks: 'resourcepacks', shaders: 'shaderpacks' };
const EDITABLE = ['name', 'icon', 'background', 'group', 'memoryMB', 'preset', 'javaPath', 'jvmArgs', 'resolution', 'perfMods', 'clawdMod', 'autoBackup', 'loaderVersion', 'notes'];

const dirOf = (id) => within(P.INSTANCES, id);
const gameDir = (id) => path.join(dirOf(id), 'minecraft');
const metaFile = (id) => path.join(dirOf(id), 'instance.json');
const contentFile = (id) => path.join(dirOf(id), 'content.json');

function slug(s) {
  return safeName(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'instance';
}

function get(id) {
  const inst = readJson(metaFile(id), null);
  if (!inst) throw new Error('Instance not found: ' + id);
  return inst;
}

function list() {
  if (!fs.existsSync(P.INSTANCES)) return [];
  const out = [];
  for (const e of fs.readdirSync(P.INSTANCES, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const inst = readJson(path.join(P.INSTANCES, e.name, 'instance.json'), null);
    if (inst) out.push(inst);
  }
  return out.sort((a, b) => (b.lastPlayed || b.created) - (a.lastPlayed || a.created));
}

function save(inst) {
  writeJson(metaFile(inst.id), inst);
  return inst;
}

function create({ name, mcVersion, loader = 'vanilla', loaderVersion = null, preset = 'balanced', group = null, icon = null }) {
  if (!name || !String(name).trim()) throw new Error('Give the instance a name');
  if (!mcVersion) throw new Error('Choose a Minecraft version');
  if (!LOADERS.includes(loader)) throw new Error('Unknown mod loader: ' + loader);
  const id = `${slug(name)}-${crypto.randomBytes(3).toString('hex')}`;
  const inst = {
    id, name: String(name).trim().slice(0, 60), mcVersion, loader, loaderVersion, created: Date.now(), lastPlayed: 0,
    playtimeMs: 0, sessions: 0, memoryMB: null, preset, javaPath: '', jvmArgs: '', resolution: { width: 1280, height: 720, fullscreen: false },
    perfMods: true, autoBackup: true, group, icon, background: null, installedPerfMods: [], runs: [], notes: '',
  };
  ensureDir(gameDir(id));
  return save(inst);
}

function update(id, patch) {
  const inst = get(id);
  for (const k of EDITABLE) if (k in patch) inst[k] = patch[k];
  return save(inst);
}

function mutate(id, fn) {
  const inst = get(id);
  fn(inst);
  return save(inst);
}

function remove(id) {
  fs.rmSync(dirOf(id), { recursive: true, force: true });
}

function copyDir(src, dst) {
  ensureDir(dst);
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function duplicate(id) {
  const src = get(id);
  const copy = create({ name: `${src.name} (copy)`, mcVersion: src.mcVersion, loader: src.loader, loaderVersion: src.loaderVersion, preset: src.preset, group: src.group, icon: src.icon });
  fs.rmSync(gameDir(copy.id), { recursive: true, force: true });
  copyDir(gameDir(id), gameDir(copy.id));
  if (fs.existsSync(contentFile(id))) fs.copyFileSync(contentFile(id), contentFile(copy.id));
  return mutate(copy.id, (c) => { Object.assign(c, { memoryMB: src.memoryMB, javaPath: src.javaPath, jvmArgs: src.jvmArgs, resolution: src.resolution, perfMods: src.perfMods, installedPerfMods: src.installedPerfMods }); });
}

/* --------------------------------- content --------------------------------- */

const modMetaCache = new Map();
function readModMeta(file) {
  let st;
  try { st = fs.statSync(file); } catch { return {}; }
  const key = `${file}|${st.mtimeMs}|${st.size}`;
  if (modMetaCache.has(key)) return modMetaCache.get(key);
  let meta = {};
  try {
    const AdmZip = require('adm-zip');
    const zip = new AdmZip(file);
    const text = (n) => { const e = zip.getEntry(n); return e ? e.getData().toString('utf8') : null; };
    let t;
    if ((t = text('fabric.mod.json'))) {
      const j = JSON.parse(t.replace(/^\uFEFF/, ''));
      meta = { loader: 'fabric', modId: j.id, name: j.name || j.id, version: j.version, description: j.description };
    } else if ((t = text('quilt.mod.json'))) {
      const j = JSON.parse(t);
      const q = j.quilt_loader || {};
      meta = { loader: 'quilt', modId: q.id, name: (q.metadata && q.metadata.name) || q.id, version: q.version };
    } else if ((t = text('META-INF/neoforge.mods.toml') || text('META-INF/mods.toml'))) {
      const neo = !!zip.getEntry('META-INF/neoforge.mods.toml');
      meta = {
        loader: neo ? 'neoforge' : 'forge',
        modId: (/modId\s*=\s*"([^"]+)"/.exec(t) || [])[1],
        name: (/displayName\s*=\s*"([^"]+)"/.exec(t) || [])[1],
        version: (/\nversion\s*=\s*"([^"]+)"/.exec(t) || [])[1],
      };
    } else if ((t = text('mcmod.info'))) {
      const j = JSON.parse(t);
      const m = (Array.isArray(j) ? j : j.modList || [])[0] || {};
      meta = { loader: 'forge', modId: m.modid, name: m.name, version: m.version };
    }
  } catch { meta = {}; }
  modMetaCache.set(key, meta);
  return meta;
}

function contentDir(id, kind) {
  if (!KINDS[kind]) throw new Error('Unknown content type: ' + kind);
  return path.join(gameDir(id), KINDS[kind]);
}

function contentMap(id) { return readJson(contentFile(id), {}); }
function rememberContent(id, file, info) {
  const m = contentMap(id);
  m[file] = info;
  writeJson(contentFile(id), m);
}
function forgetContent(id, file) {
  const m = contentMap(id);
  delete m[file];
  writeJson(contentFile(id), m);
}

function listContent(id, kind) {
  const dir = contentDir(id, kind);
  if (!fs.existsSync(dir)) return [];
  const known = contentMap(id);
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const disabled = e.name.endsWith('.disabled');
    const base = disabled ? e.name.slice(0, -9) : e.name;
    if (e.isDirectory() && kind !== 'resourcepacks' && kind !== 'shaders') continue;
    if (!e.isDirectory() && kind === 'mods' && !/\.jar$/i.test(base)) continue;
    if (!e.isDirectory() && kind !== 'mods' && !/\.zip$/i.test(base)) continue;
    const full = path.join(dir, e.name);
    const st = fs.statSync(full);
    const item = { file: e.name, base, enabled: !disabled, size: e.isDirectory() ? dirSize(full) : st.size, modified: st.mtimeMs, isDir: e.isDirectory() };
    const k = known[base];
    if (k) Object.assign(item, { title: k.title, icon: k.icon, projectId: k.projectId, slug: k.slug, versionId: k.versionId, versionNumber: k.versionNumber, source: 'modrinth' });
    if (kind === 'mods' && !e.isDirectory()) {
      const m = readModMeta(full);
      Object.assign(item, { modId: m.modId, modLoader: m.loader, version: m.version, title: item.title || m.name, description: m.description });
    }
    out.push(item);
  }
  return out.sort((a, b) => (a.title || a.base).toLowerCase().localeCompare((b.title || b.base).toLowerCase()));
}

/** Duplicate mod ids, wrong-loader mods and known conflicting mods. */
function diagnoseMods(id) {
  const inst = get(id);
  const mods = listContent(id, 'mods').filter((m) => m.enabled);
  const issues = [];
  const byId = new Map();
  for (const m of mods) {
    if (!m.modId) continue;
    if (!byId.has(m.modId)) byId.set(m.modId, []);
    byId.get(m.modId).push(m);
  }
  for (const [modId, arr] of byId) if (arr.length > 1) issues.push({ level: 'error', type: 'duplicate', files: arr.map((a) => a.base), message: `Duplicate mod "${modId}" in ${arr.map((a) => a.base).join(', ')}` });
  const compat = { fabric: ['fabric', 'quilt'], quilt: ['quilt', 'fabric'], forge: ['forge'], neoforge: ['neoforge', 'forge'] }[inst.loader];
  if (inst.loader === 'vanilla' && mods.length) issues.push({ level: 'warn', type: 'loader', files: [], message: 'This is a Vanilla instance, but the mods folder contains mods' });
  if (compat) {
    for (const m of mods) if (m.modLoader && !compat.includes(m.modLoader)) issues.push({ level: 'error', type: 'incompatible', files: [m.base], message: `${m.base} is a ${m.modLoader} mod but this instance uses ${inst.loader}` });
  }
  const ids = new Set(mods.map((m) => m.modId));
  const conflicts = [['sodium', 'optifine'], ['sodium', 'rubidium'], ['sodium', 'embeddium'], ['lithium', 'canary'], ['ferritecore', 'memoryleakfix_dup']];
  for (const [a, b] of conflicts) if (ids.has(a) && ids.has(b)) issues.push({ level: 'error', type: 'conflict', files: [], message: `${a} and ${b} are known to conflict` });
  return issues;
}

function toggleContent(id, kind, file, enabled) {
  const dir = contentDir(id, kind);
  const from = within(dir, file);
  const base = file.replace(/\.disabled$/, '');
  const to = within(dir, enabled ? base : base + '.disabled');
  if (from !== to && fs.existsSync(from)) fs.renameSync(from, to);
  return to;
}

function removeContent(id, kind, file) {
  const full = within(contentDir(id, kind), file);
  fs.rmSync(full, { recursive: true, force: true });
  forgetContent(id, file.replace(/\.disabled$/, ''));
}

function addFileToContent(id, kind, srcPath) {
  const dir = contentDir(id, kind);
  ensureDir(dir);
  const name = safeName(path.basename(srcPath));
  const ok = kind === 'mods' ? /\.jar$/i.test(name) : /\.zip$/i.test(name);
  if (!ok) throw new Error(kind === 'mods' ? 'Mods must be .jar files' : 'Packs must be .zip files');
  fs.copyFileSync(srcPath, path.join(dir, name));
  return name;
}

/* --------------------------- resource pack ordering --------------------------- */

function resourcePackOrder(id) {
  const opt = options.read(path.join(gameDir(id), 'options.txt'));
  let active = [];
  try { active = JSON.parse(opt.get('resourcePacks') || '[]'); } catch {}
  const installed = listContent(id, 'resourcepacks').filter((p) => p.enabled).map((p) => `file/${p.base}`);
  const known = new Set(active);
  const inactive = installed.filter((p) => !known.has(p));
  return { active: active.filter((p) => p === 'vanilla' || installed.includes(p) || p.startsWith('mod_') || !p.startsWith('file/')), inactive };
}

function setResourcePackOrder(id, active) {
  const file = path.join(gameDir(id), 'options.txt');
  const opt = options.read(file);
  opt.set('resourcePacks', JSON.stringify(active));
  options.write(file, opt);
}

/* ---------------------------------- worlds ---------------------------------- */

function worlds(id) {
  const dir = path.join(gameDir(id), 'saves');
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const full = path.join(dir, e.name);
    if (!fs.existsSync(path.join(full, 'level.dat'))) continue;
    let icon = null;
    try { icon = 'data:image/png;base64,' + fs.readFileSync(path.join(full, 'icon.png')).toString('base64'); } catch {}
    out.push({ name: e.name, modified: fs.statSync(path.join(full, 'level.dat')).mtimeMs, size: dirSize(full), icon });
  }
  return out.sort((a, b) => b.modified - a.modified);
}

function backupWorld(id, world, reason = 'manual') {
  const AdmZip = require('adm-zip');
  const src = within(path.join(gameDir(id), 'saves'), world);
  if (!fs.existsSync(src)) throw new Error('World not found');
  const zip = new AdmZip();
  zip.addLocalFolder(src, world);
  const dir = path.join(P.BACKUPS, id);
  ensureDir(dir);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const out = path.join(dir, `${safeName(world)}_${reason}_${stamp}.zip`);
  zip.writeZip(out);
  return out;
}

function backupAllWorlds(id, reason = 'auto') {
  const done = [];
  const existing = listBackups(id);
  for (const w of worlds(id)) {
    // Skip worlds that have not changed since their newest backup.
    const last = existing.find((b) => b.file.startsWith(safeName(w.name) + '_'));
    if (last && last.created >= w.modified) continue;
    try { done.push(backupWorld(id, w.name, reason)); } catch {}
  }
  pruneBackups(id, 10);
  return done;
}

function pruneBackups(id, keep) {
  const dir = path.join(P.BACKUPS, id);
  if (!fs.existsSync(dir)) return;
  const files = fs.readdirSync(dir).map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
  for (const x of files.slice(keep * Math.max(1, worlds(id).length))) fs.rmSync(path.join(dir, x.f), { force: true });
}

function listBackups(id) {
  const dir = path.join(P.BACKUPS, id);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.zip')).map((f) => {
    const st = fs.statSync(path.join(dir, f));
    return { file: f, size: st.size, created: st.mtimeMs };
  }).sort((a, b) => b.created - a.created);
}

function restoreBackup(id, file) {
  const AdmZip = require('adm-zip');
  const zipPath = within(path.join(P.BACKUPS, id), file);
  new AdmZip(zipPath).extractAllTo(path.join(gameDir(id), 'saves'), true);
}

/* ------------------------- screenshots, logs, crashes ------------------------- */

function screenshots(id) {
  const dir = path.join(gameDir(id), 'screenshots');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => /\.(png|jpe?g)$/i.test(f)).map((f) => {
    const st = fs.statSync(path.join(dir, f));
    return { file: f, path: path.join(dir, f), modified: st.mtimeMs, size: st.size };
  }).sort((a, b) => b.modified - a.modified);
}

function logs(id) {
  const g = gameDir(id);
  const out = [];
  const latest = path.join(g, 'logs', 'latest.log');
  if (fs.existsSync(latest)) out.push({ kind: 'log', name: 'latest.log', path: latest, modified: fs.statSync(latest).mtimeMs });
  const out2 = path.join(dirOf(id), 'launcher-output.log');
  if (fs.existsSync(out2)) out.push({ kind: 'log', name: 'launcher-output.log', path: out2, modified: fs.statSync(out2).mtimeMs });
  const cdir = path.join(g, 'crash-reports');
  if (fs.existsSync(cdir)) for (const f of fs.readdirSync(cdir)) if (f.endsWith('.txt')) out.push({ kind: 'crash', name: f, path: path.join(cdir, f), modified: fs.statSync(path.join(cdir, f)).mtimeMs });
  return out.sort((a, b) => b.modified - a.modified);
}

function readLog(id, name) {
  const item = logs(id).find((l) => l.name === name);
  if (!item) throw new Error('Log not found');
  const buf = fs.readFileSync(item.path);
  const max = 400 * 1024;
  return buf.length > max ? '[…truncated…]\n' + buf.subarray(buf.length - max).toString('utf8') : buf.toString('utf8');
}

/* ----------------------------- import / export ----------------------------- */

function exportInstance(id, dest, { includeWorlds = false } = {}) {
  const AdmZip = require('adm-zip');
  const inst = get(id);
  const zip = new AdmZip();
  const safeMeta = { ...inst, runs: [], installedPerfMods: inst.installedPerfMods };
  zip.addFile('clawd-instance.json', Buffer.from(JSON.stringify(safeMeta, null, 2)));
  const g = gameDir(id);
  for (const d of ['mods', 'config', 'resourcepacks', 'shaderpacks', 'defaultconfigs', 'kubejs', 'scripts']) {
    if (fs.existsSync(path.join(g, d))) zip.addLocalFolder(path.join(g, d), `minecraft/${d}`);
  }
  if (includeWorlds && fs.existsSync(path.join(g, 'saves'))) zip.addLocalFolder(path.join(g, 'saves'), 'minecraft/saves');
  for (const f of ['options.txt']) if (fs.existsSync(path.join(g, f))) zip.addLocalFile(path.join(g, f), 'minecraft');
  if (fs.existsSync(contentFile(id))) zip.addLocalFile(contentFile(id), '', 'content.json');
  zip.writeZip(dest);
  return dest;
}

function importInstance(zipPath) {
  const AdmZip = require('adm-zip');
  const zip = new AdmZip(zipPath);
  const entry = zip.getEntry('clawd-instance.json');
  if (!entry) throw new Error('Not a Clawd instance export (clawd-instance.json missing)');
  const meta = JSON.parse(entry.getData().toString('utf8'));
  const inst = create({ name: meta.name, mcVersion: meta.mcVersion, loader: meta.loader, loaderVersion: meta.loaderVersion, preset: meta.preset, group: meta.group, icon: meta.icon });
  const base = dirOf(inst.id);
  for (const e of zip.getEntries()) {
    if (e.isDirectory || e.entryName === 'clawd-instance.json') continue;
    let rel = e.entryName;
    const target = rel === 'content.json' ? within(base, 'content.json') : within(base, rel); // zip-slip safe
    ensureDir(path.dirname(target));
    fs.writeFileSync(target, e.getData());
  }
  return mutate(inst.id, (c) => { Object.assign(c, { memoryMB: meta.memoryMB, jvmArgs: meta.jvmArgs, resolution: meta.resolution, perfMods: meta.perfMods, installedPerfMods: meta.installedPerfMods || [] }); });
}

module.exports = {
  LOADERS, KINDS, dirOf, gameDir, get, list, create, update, mutate, remove, duplicate, save,
  listContent, contentDir, contentMap, rememberContent, forgetContent, toggleContent, removeContent, addFileToContent, diagnoseMods,
  resourcePackOrder, setResourcePackOrder, worlds, backupWorld, backupAllWorlds, listBackups, restoreBackup,
  screenshots, logs, readLog, exportInstance, importInstance, readModMeta,
};
