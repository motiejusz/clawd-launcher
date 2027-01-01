'use strict';
const fs = require('fs');
const path = require('path');
const EP = require('./endpoints');
const P = require('./paths');
const { fetchJson, fetchRaw, download, hashFile, ensureDir, safeName, within, UA } = require('./util');
const downloads = require('./downloads');
const instances = require('./instances');

const api = (p) => `${EP.MODRINTH}${p}`;
const q = (obj) => Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => `${k}=${encodeURIComponent(typeof v === 'string' ? v : JSON.stringify(v))}`).join('&');

const TYPES = ['mod', 'resourcepack', 'shader', 'modpack', 'datapack'];
const KIND_OF = { mod: 'mods', resourcepack: 'resourcepacks', shader: 'shaders' };

function facets({ type, mcVersion, loader, categories = [] }) {
  const f = [];
  if (type === 'datapack') f.push(['project_type:mod'], ['categories:datapack']);
  else f.push([`project_type:${type}`]);
  if (mcVersion) f.push([`versions:${mcVersion}`]);
  if (loader && (type === 'mod' || type === 'modpack')) f.push([`categories:${loader}`]);
  for (const c of categories) f.push([`categories:${c}`]);
  return f;
}

function normHit(h) {
  return {
    id: h.project_id || h.id, slug: h.slug, title: h.title, description: h.description, icon: h.icon_url || null, author: h.author,
    downloads: h.downloads, follows: h.follows, categories: h.display_categories || h.categories || [], type: h.project_type,
    versions: h.versions || [], updated: h.date_modified, color: h.color, gallery: h.gallery || [],
  };
}

async function search({ type = 'mod', query = '', mcVersion, loader, categories = [], sort = 'relevance', offset = 0, limit = 20 }) {
  if (!TYPES.includes(type)) throw new Error('Unknown project type');
  const res = await fetchJson(api('/search?' + q({ query, facets: facets({ type, mcVersion, loader, categories }), index: sort, offset, limit })));
  return { hits: res.hits.map(normHit), total: res.total_hits };
}

async function categoriesFor(type) {
  const list = await fetchJson(api('/tag/category'));
  const pt = type === 'datapack' ? 'mod' : type;
  return list.filter((c) => c.project_type === pt).map((c) => ({ name: c.name, header: c.header, icon: c.icon }));
}

async function project(idOrSlug) {
  const [p, members] = await Promise.all([
    fetchJson(api(`/project/${encodeURIComponent(idOrSlug)}`)),
    fetchJson(api(`/project/${encodeURIComponent(idOrSlug)}/members`)).catch(() => []),
  ]);
  return {
    id: p.id, slug: p.slug, title: p.title, description: p.description, body: p.body || '', icon: p.icon_url, type: p.project_type,
    downloads: p.downloads, follows: p.followers, categories: p.categories || [], loaders: p.loaders || [], gameVersions: p.game_versions || [],
    gallery: (p.gallery || []).map((g) => ({ url: g.url, title: g.title, featured: g.featured })),
    clientSide: p.client_side, serverSide: p.server_side, license: p.license && (p.license.name || p.license.id),
    links: { source: p.source_url, issues: p.issues_url, wiki: p.wiki_url, discord: p.discord_url, page: `https://modrinth.com/${p.project_type}/${p.slug}` },
    updated: p.updated, isDatapack: (p.loaders || []).includes('datapack'),
    authors: members.map((m) => ({ name: m.user.username, avatar: m.user.avatar_url, role: m.role })),
  };
}

function loadersFor(inst, type) {
  if (type === 'mod') {
    if (inst.loader === 'quilt') return ['quilt', 'fabric'];
    if (inst.loader === 'vanilla') return null;
    return [inst.loader];
  }
  if (type === 'datapack') return ['datapack'];
  return null; // resource packs / shaders don't use mod loaders
}

async function versions(projectId, { type, mcVersion, loaders }) {
  const query = q({ loaders: loaders || undefined, game_versions: mcVersion ? [mcVersion] : undefined });
  const list = await fetchJson(api(`/project/${encodeURIComponent(projectId)}/version${query ? '?' + query : ''}`));
  return list.map((v) => ({
    id: v.id, projectId: v.project_id, name: v.name, number: v.version_number, channel: v.version_type, loaders: v.loaders, gameVersions: v.game_versions,
    published: v.date_published, downloads: v.downloads, changelog: v.changelog,
    files: v.files.map((f) => ({ url: f.url, filename: f.filename, primary: f.primary, size: f.size, sha1: f.hashes && f.hashes.sha1, sha512: f.hashes && f.hashes.sha512 })),
    dependencies: (v.dependencies || []).map((d) => ({ projectId: d.project_id, versionId: d.version_id, type: d.dependency_type })),
  }));
}

function pickVersion(list) {
  return list.find((v) => v.channel === 'release') || list.find((v) => v.channel === 'beta') || list[0] || null;
}

async function projectsByIds(ids) {
  if (!ids.length) return [];
  const out = [];
  for (let i = 0; i < ids.length; i += 100) out.push(...(await fetchJson(api('/projects?' + q({ ids: ids.slice(i, i + 100) })))));
  return out;
}

/** Can this project be used in this instance? Returns { ok, reason, version }. */
async function compatibility(instanceId, projectIdOrSlug) {
  const inst = instances.get(instanceId);
  const p = await project(projectIdOrSlug);
  const type = p.isDatapack ? 'datapack' : p.type;
  if (type === 'mod' && inst.loader === 'vanilla') {
    return { ok: false, reason: 'Vanilla instances cannot load mods. Create a Fabric, Quilt, Forge or NeoForge instance.', type, project: p };
  }
  const list = await versions(p.id, { type, mcVersion: inst.mcVersion, loaders: loadersFor(inst, type) });
  const v = pickVersion(list);
  if (!v) {
    const why = type === 'mod' && inst.loader === 'vanilla' ? 'Vanilla instances cannot load mods. Create a Fabric, Quilt, Forge or NeoForge instance.' : `No version for Minecraft ${inst.mcVersion}${type === 'mod' ? ' on ' + inst.loader : ''}`;
    return { ok: false, reason: why, type, project: p };
  }
  return { ok: true, version: v, type, project: p };
}

function primaryFile(v) {
  return v.files.find((f) => f.primary) || v.files[0];
}

function targetDir(inst, type, world) {
  if (type === 'datapack') {
    if (!world) throw new Error('Choose a world to install this data pack into');
    return within(path.join(instances.gameDir(inst.id), 'saves'), path.join(world, 'datapacks'));
  }
  return instances.contentDir(inst.id, KIND_OF[type]);
}

/** Install a project (and its required dependencies) into an instance. */
async function install({ instanceId, projectId, versionId, world }) {
  const inst = instances.get(instanceId);
  const results = { installed: [], skipped: [], warnings: [] };
  const seen = new Set();

  async function one(pid, vid, isDep) {
    if (seen.has(pid)) return;
    seen.add(pid);
    const p = await project(pid);
    const type = p.isDatapack ? 'datapack' : p.type;
    if (type === 'modpack') throw new Error('Modpacks create a new instance: use "Install modpack"');
    if (type === 'mod' && inst.loader === 'vanilla') throw new Error('Vanilla instances cannot load mods. Create a Fabric, Quilt, Forge or NeoForge instance.');
    let v;
    if (vid) {
      v = (await versions(p.id, { type, mcVersion: null, loaders: null })).find((x) => x.id === vid) || null;
    } else {
      v = pickVersion(await versions(p.id, { type, mcVersion: inst.mcVersion, loaders: loadersFor(inst, type) }));
    }
    if (!v) {
      const msg = `${p.title}: no compatible version for Minecraft ${inst.mcVersion}${type === 'mod' ? ' (' + inst.loader + ')' : ''}`;
      if (isDep) { results.warnings.push(msg); return; }
      throw new Error(msg);
    }
    const already = Object.entries(instances.contentMap(instanceId)).find(([, x]) => x.projectId === p.id);
    if (already && isDep) { results.skipped.push(p.title); return; }

    const f = primaryFile(v);
    const dir = targetDir(inst, type, world);
    const dest = within(dir, safeName(f.filename));
    const t = downloads.create(`${p.title} ${v.number}`);
    try {
      await download(f.url, dest, { sha1: f.sha1, sha512: f.sha512, size: f.size, onProgress: (r, tot) => t.progress(r, tot) });
      t.done();
    } catch (e) { t.fail(e); throw e; }
    if (type !== 'datapack') {
      if (already && already[0] !== safeName(f.filename)) instances.removeContent(instanceId, KIND_OF[type], already[0]);
      instances.rememberContent(instanceId, safeName(f.filename), { projectId: p.id, slug: p.slug, title: p.title, icon: p.icon, versionId: v.id, versionNumber: v.number });
    }
    results.installed.push({ projectId: p.id, slug: p.slug, title: p.title, version: v.number, file: safeName(f.filename), kind: KIND_OF[type] || null, dependency: !!isDep });

    for (const d of v.dependencies) {
      if (d.type === 'required' && d.projectId) await one(d.projectId, d.versionId, true);
      if (d.type === 'incompatible' && d.projectId) {
        const installedConflict = Object.values(instances.contentMap(instanceId)).find((x) => x.projectId === d.projectId);
        if (installedConflict) results.warnings.push(`${p.title} is incompatible with installed ${installedConflict.title}`);
      }
    }
  }
  await one(projectId, versionId, false);
  return results;
}

/* ------------------------------ update detection ------------------------------ */

async function hashesFor(instanceId, kind) {
  const dir = instances.contentDir(instanceId, kind);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory() || !/\.(jar|zip)(\.disabled)?$/i.test(e.name)) continue;
    out.push({ kind, file: e.name, sha1: await hashFile(path.join(dir, e.name), 'sha1') });
  }
  return out;
}

async function checkUpdates(instanceId) {
  const inst = instances.get(instanceId);
  const items = [];
  for (const kind of ['mods', 'resourcepacks', 'shaders']) items.push(...(await hashesFor(instanceId, kind)));
  if (!items.length) return [];
  const hashes = items.map((i) => i.sha1);
  const body = (extra) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hashes, algorithm: 'sha1', ...extra }) });
  const current = await fetchJson(api('/version_files'), body({}));
  const out = [];
  const byType = { mods: loadersFor(inst, 'mod'), resourcepacks: null, shaders: null };
  const groups = new Map();
  for (const it of items) {
    const k = it.kind;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(it);
  }
  const projectIds = new Set();
  for (const [kind, arr] of groups) {
    const hs = arr.map((i) => i.sha1).filter((h) => current[h]);
    if (!hs.length) continue;
    const latest = await fetchJson(api('/version_files/update'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hashes: hs, algorithm: 'sha1', loaders: byType[kind] || undefined, game_versions: [inst.mcVersion] }) });
    for (const it of arr) {
      const cur = current[it.sha1];
      if (!cur) continue;
      projectIds.add(cur.project_id);
      const lat = latest[it.sha1];
      it.projectId = cur.project_id;
      it.currentVersion = cur.version_number;
      if (lat && lat.id !== cur.id && new Date(lat.date_published) > new Date(cur.date_published)) {
        const f = lat.files.find((x) => x.primary) || lat.files[0];
        out.push({ kind, file: it.file, projectId: cur.project_id, current: cur.version_number, latest: lat.version_number, latestId: lat.id, url: f.url, filename: f.filename, sha1: f.hashes.sha1, sha512: f.hashes.sha512, size: f.size });
      }
    }
  }
  // remember titles + icons for everything Modrinth recognised
  try {
    const projs = await projectsByIds([...projectIds]);
    const map = new Map(projs.map((p) => [p.id, p]));
    for (const it of items) {
      const p = map.get(it.projectId);
      if (!p) continue;
      instances.rememberContent(instanceId, it.file.replace(/\.disabled$/, ''), { projectId: p.id, slug: p.slug, title: p.title, icon: p.icon_url, versionId: current[it.sha1].id, versionNumber: current[it.sha1].version_number });
    }
    for (const u of out) { const p = map.get(u.projectId); if (p) u.title = p.title; }
  } catch {}
  return out;
}

function snapshotContent(instanceId, label) {
  const AdmZip = require('adm-zip');
  const g = instances.gameDir(instanceId);
  const zip = new AdmZip();
  let any = false;
  for (const d of ['mods', 'config', 'resourcepacks', 'shaderpacks']) if (fs.existsSync(path.join(g, d))) { zip.addLocalFolder(path.join(g, d), d); any = true; }
  if (!any) return null;
  const dir = path.join(P.BACKUPS, instanceId, 'content');
  ensureDir(dir);
  const out = path.join(dir, `${safeName(label)}_${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.zip`);
  zip.writeZip(out);
  const all = fs.readdirSync(dir).map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
  for (const x of all.slice(5)) fs.rmSync(path.join(dir, x.f), { force: true });
  return out;
}

async function applyUpdates(instanceId, updates) {
  snapshotContent(instanceId, 'before-update');
  const done = [];
  for (const u of updates) {
    const dir = instances.contentDir(instanceId, u.kind);
    const wasDisabled = u.file.endsWith('.disabled');
    const newName = safeName(u.filename) + (wasDisabled ? '.disabled' : '');
    const t = downloads.create(`Update ${u.title || u.filename}`);
    try {
      await download(u.url, within(dir, newName), { sha1: u.sha1, sha512: u.sha512, size: u.size, onProgress: (r, tot) => t.progress(r, tot) });
      t.done();
    } catch (e) { t.fail(e); throw e; }
    if (newName !== u.file) fs.rmSync(within(dir, u.file), { force: true });
    const old = instances.contentMap(instanceId)[u.file.replace(/\.disabled$/, '')] || {};
    instances.forgetContent(instanceId, u.file.replace(/\.disabled$/, ''));
    instances.rememberContent(instanceId, safeName(u.filename), { ...old, projectId: u.projectId, versionId: u.latestId, versionNumber: u.latest, title: u.title || old.title });
    done.push(u.file);
  }
  return done;
}

/* ---------------------------------- modpacks ---------------------------------- */

const ALLOWED_PACK_HOSTS = ['cdn.modrinth.com', 'github.com', 'raw.githubusercontent.com', 'gitlab.com', 'edge.forgecdn.net'];

async function importMrpack(file, { name } = {}) {
  const AdmZip = require('adm-zip');
  const zip = new AdmZip(file);
  const idx = zip.getEntry('modrinth.index.json');
  if (!idx) throw new Error('Not a Modrinth modpack (modrinth.index.json missing)');
  const index = JSON.parse(idx.getData().toString('utf8'));
  const deps = index.dependencies || {};
  const mcVersion = deps.minecraft;
  if (!mcVersion) throw new Error('Modpack does not declare a Minecraft version');
  let loader = 'vanilla', loaderVersion = null;
  if (deps['fabric-loader']) { loader = 'fabric'; loaderVersion = deps['fabric-loader']; }
  else if (deps['quilt-loader']) { loader = 'quilt'; loaderVersion = deps['quilt-loader']; }
  else if (deps.neoforge) { loader = 'neoforge'; loaderVersion = deps.neoforge; }
  else if (deps.forge) { loader = 'forge'; loaderVersion = deps.forge; }
  const inst = instances.create({ name: name || index.name || 'Modpack', mcVersion, loader, loaderVersion, preset: 'balanced' });
  const g = instances.gameDir(inst.id);

  const t = downloads.create(`Modpack: ${inst.name}`);
  try {
    const files = (index.files || []).filter((f) => !(f.env && f.env.client === 'unsupported'));
    let done = 0;
    const queue = [...files];
    const worker = async () => {
      while (queue.length) {
        const f = queue.shift();
        const dest = within(g, f.path); // blocks "../" escapes
        const url = (f.downloads || [])[0];
        if (!url) throw new Error('No download URL for ' + f.path);
        const host = new URL(url).hostname;
        if (!ALLOWED_PACK_HOSTS.includes(host)) throw new Error(`Blocked download host ${host} for ${f.path}`);
        await download(url, dest, { sha1: f.hashes && f.hashes.sha1, sha512: f.hashes && f.hashes.sha512, size: f.fileSize });
        t.progress(++done, files.length);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    for (const prefix of ['overrides/', 'client-overrides/']) {
      for (const e of zip.getEntries()) {
        if (e.isDirectory || !e.entryName.startsWith(prefix)) continue;
        const target = within(g, e.entryName.slice(prefix.length));
        ensureDir(path.dirname(target));
        fs.writeFileSync(target, e.getData());
      }
    }
    t.done();
  } catch (e) {
    t.fail(e);
    instances.remove(inst.id);
    throw e;
  }
  return instances.get(inst.id);
}

async function installModpack({ projectId, versionId }) {
  const p = await project(projectId);
  const list = await versions(p.id, { type: 'modpack', mcVersion: null, loaders: null });
  const v = versionId ? list.find((x) => x.id === versionId) : pickVersion(list);
  if (!v) throw new Error('No version available for this modpack');
  const f = primaryFile(v);
  const tmp = path.join(P.CACHE, safeName(f.filename));
  const t = downloads.create(`Download ${p.title}`);
  try { await download(f.url, tmp, { sha1: f.sha1, sha512: f.sha512, size: f.size, onProgress: (r, tot) => t.progress(r, tot) }); t.done(); } catch (e) { t.fail(e); throw e; }
  try { return await importMrpack(tmp, { name: p.title }); } finally { fs.rmSync(tmp, { force: true }); }
}

module.exports = { search, categoriesFor, project, versions, compatibility, install, checkUpdates, applyUpdates, installModpack, importMrpack, snapshotContent, pickVersion, loadersFor, TYPES };
