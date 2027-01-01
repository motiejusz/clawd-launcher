'use strict';
const fs = require('fs');
const path = require('path');
const P = require('./paths');
const EP = require('./endpoints');
const { fetchJson, fetchRaw, download, readJson, writeJson, ensureDir } = require('./util');
const downloads = require('./downloads');

const manifestCache = path.join(P.CACHE, 'version_manifest.json');

/** Mojang manifest, with an offline fallback to the last cached copy. */
async function manifest() {
  try {
    const m = await fetchJson(EP.MOJANG_MANIFEST);
    writeJson(manifestCache, m);
    return m;
  } catch (e) {
    const cached = readJson(manifestCache, null);
    if (cached) return { ...cached, offline: true };
    throw e;
  }
}

async function listMinecraft() {
  const m = await manifest();
  return {
    offline: !!m.offline,
    latest: m.latest,
    versions: m.versions.map((v) => ({ id: v.id, type: v.type, releaseTime: v.releaseTime })),
  };
}

/** Vanilla version JSON (cached on disk in the shared root). */
async function versionJson(id) {
  const local = path.join(P.ROOT, 'versions', id, `${id}.json`);
  const cached = readJson(local, null);
  if (cached) return cached;
  const m = await manifest();
  const entry = m.versions.find((v) => v.id === id);
  if (!entry) throw new Error(`Unknown Minecraft version ${id}`);
  const json = await fetchJson(entry.url);
  writeJson(local, json);
  return json;
}

/** Java major version the game needs (Mojang says so in javaVersion; pre-1.17 = Java 8). */
async function javaMajorFor(mcVersion) {
  try {
    const j = await versionJson(mcVersion);
    return (j.javaVersion && j.javaVersion.majorVersion) || 8;
  } catch {
    // Offline and never downloaded: fall back to known breakpoints.
    const parts = mcVersion.split('.').map(Number);
    if (parts[0] > 1) return 25;
    const minor = parts[1] || 0;
    if (minor >= 21) return 21;
    if (minor === 20 && (parts[2] || 0) >= 5) return 21;
    if (minor >= 18) return 17;
    if (minor === 17) return 17;
    return 8;
  }
}

/* ---------------------------- loader version lists ---------------------------- */

async function fabricLoaders(mc) {
  const list = await fetchJson(`${EP.FABRIC_META}/versions/loader/${encodeURIComponent(mc)}`);
  return list.map((x) => ({ version: x.loader.version, stable: !!x.loader.stable }));
}
async function quiltLoaders(mc) {
  const list = await fetchJson(`${EP.QUILT_META}/versions/loader/${encodeURIComponent(mc)}`);
  return list.map((x) => ({ version: x.loader.version, stable: !/-(beta|alpha|pre|rc)/i.test(x.loader.version) }));
}
async function forgeVersions(mc) {
  const promos = (await fetchJson(EP.FORGE_PROMOS)).promos || {};
  const out = [];
  if (promos[`${mc}-recommended`]) out.push({ version: promos[`${mc}-recommended`], stable: true });
  if (promos[`${mc}-latest`] && promos[`${mc}-latest`] !== promos[`${mc}-recommended`]) out.push({ version: promos[`${mc}-latest`], stable: false });
  return out;
}

/** NeoForge version -> Minecraft version. 20.4.x => 1.20.4, 21.1.x => 1.21.1, 21.0.x => 1.21. */
function neoforgeMc(v) {
  const m = /^(\d+)\.(\d+)\./.exec(v);
  if (!m) return null;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  if (major >= 26) { const p = Number((/^\d+\.\d+\.(\d+)/.exec(v) || [])[1] || 0); return `${major}.${minor}${p ? '.' + p : ''}`; } // 26.1.2.x => 26.1.2
  return `1.${major}${minor ? '.' + minor : ''}`;
}
async function neoforgeVersions(mc) {
  const data = await fetchJson(EP.NEOFORGE_VERSIONS);
  return (data.versions || [])
    .filter((v) => neoforgeMc(v) === mc)
    .reverse()
    .map((v) => ({ version: v, stable: !/-(beta|alpha)/i.test(v) }));
}

async function loaderVersions(loader, mc) {
  if (loader === 'fabric') return fabricLoaders(mc);
  if (loader === 'quilt') return quiltLoaders(mc);
  if (loader === 'forge') return forgeVersions(mc);
  if (loader === 'neoforge') return neoforgeVersions(mc);
  return [];
}

/* ------------------------------- installation ------------------------------- */

/** Newest stable loader build for a Minecraft version, used when the instance does not pin one. */
async function pickLoader(loader, mc) {
  const list = await loaderVersions(loader, mc);
  const pick = list.find((x) => x.stable) || list[0];
  if (!pick) throw new Error(`There is no ${loader} build for Minecraft ${mc} yet.`);
  return pick.version;
}

/** Make sure the loader is installed. Returns { versionId, loaderVersion }; versionId is what gets launched. */
async function installLoader(inst, { java, onProgress } = {}) {
  const { loader, mcVersion } = inst;
  await versionJson(mcVersion);
  if (loader === 'vanilla') return { versionId: mcVersion };
  const loaderVersion = inst.loaderVersion || (await pickLoader(loader, mcVersion));

  if (loader === 'fabric' || loader === 'quilt') {
    const base = loader === 'fabric' ? EP.FABRIC_META : EP.QUILT_META;
    const id = `${loader}-loader-${loaderVersion}-${mcVersion}`;
    const file = path.join(P.ROOT, 'versions', id, `${id}.json`);
    if (!fs.existsSync(file)) {
      const json = await fetchJson(`${base}/versions/loader/${encodeURIComponent(mcVersion)}/${encodeURIComponent(loaderVersion)}/profile/json`);
      writeJson(file, { ...json, id, inheritsFrom: mcVersion });
    }
    return { versionId: id, loaderVersion };
  }

  const file = loader === 'forge' ? `forge-${mcVersion}-${loaderVersion}-installer.jar` : `neoforge-${loaderVersion}-installer.jar`;
  const url = loader === 'forge' ? `${EP.FORGE_MAVEN}/net/minecraftforge/forge/${mcVersion}-${loaderVersion}/${file}` : `${EP.NEOFORGE_MAVEN}/net/neoforged/neoforge/${loaderVersion}/${file}`;
  const dest = path.join(P.ROOT, 'installers', file);
  if (!fs.existsSync(dest)) {
    const t = downloads.create(`${loader === 'forge' ? 'Forge' : 'NeoForge'} ${loaderVersion}`);
    try {
      ensureDir(path.dirname(dest));
      let sha1; try { const r = await fetchRaw(url + '.sha1'); if (r.ok) sha1 = ((await r.text()).match(/[0-9a-f]{40}/i) || [])[0]; } catch {}
      await download(url, dest, { sha1, onProgress: (r, tot) => t.progress(r, tot) });
      t.done();
    } catch (e) { t.fail(e); throw e; }
  }
  return { versionId: await require('./game').installForge(dest, { java, mcVersion, onProgress }), loaderVersion };
}

module.exports = { listMinecraft, versionJson, javaMajorFor, loaderVersions, installLoader, neoforgeMc };
