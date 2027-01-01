'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const P = require('./paths');
const EP = require('./endpoints');
const { fetchJson, download, ensureDir } = require('./util');
const downloads = require('./downloads');

const IS_WIN = process.platform === 'win32';
const adoptiumOs = () => ({ win32: 'windows', darwin: 'mac', linux: 'linux' }[process.platform]);
const adoptiumArch = () => ({ x64: 'x64', arm64: 'aarch64', ia32: 'x32' }[process.arch] || 'x64');

/** Find bin/java(.exe) below dir (depth-limited; handles macOS Contents/Home). */
function findJavaBin(dir, depth = 0) {
  if (depth > 4 || !fs.existsSync(dir)) return null;
  const exe = path.join(dir, 'bin', IS_WIN ? 'java.exe' : 'java');
  if (fs.existsSync(exe)) return exe;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      const r = findJavaBin(path.join(dir, e.name), depth + 1);
      if (r) return r;
    }
  }
  return null;
}

function probe(javaPath) {
  return new Promise((resolve) => {
    execFile(javaPath, ['-version'], { timeout: 8000, windowsHide: true }, (err, stdout, stderr) => {
      if (err) return resolve(null);
      const text = `${stdout}\n${stderr}`;
      const m = /version "(\d+)(?:\.(\d+))?[^"]*"/.exec(text);
      if (!m) return resolve(null);
      const major = m[1] === '1' ? Number(m[2]) : Number(m[1]);
      resolve({ path: javaPath, major, text: text.split('\n')[0].trim() });
    });
  });
}

/** Java runtimes Clawd installed itself. */
function managed() {
  const out = [];
  if (!fs.existsSync(P.JAVA)) return out;
  for (const e of fs.readdirSync(P.JAVA, { withFileTypes: true })) {
    if (!e.isDirectory() || !/^\d+$/.test(e.name)) continue;
    const bin = findJavaBin(path.join(P.JAVA, e.name));
    if (bin) out.push({ major: Number(e.name), path: bin, managed: true });
  }
  return out;
}

async function systemJavas() {
  const cands = new Set(['java']);
  if (process.env.JAVA_HOME) cands.add(path.join(process.env.JAVA_HOME, 'bin', IS_WIN ? 'java.exe' : 'java'));
  const found = [];
  for (const c of cands) {
    const r = await probe(c);
    if (r) found.push({ ...r, managed: false });
  }
  return found;
}

async function listAll() {
  const sys = await systemJavas();
  return [...managed(), ...sys];
}

/** Adoptium download of a JRE into <JAVA>/<major>. Returns path to the java executable. */
async function install(major) {
  const existing = managed().find((j) => j.major === major);
  if (existing) return existing.path;

  const t = downloads.create(`Java ${major} runtime`, 'java');
  const tmpDir = path.join(P.CACHE, `java-${major}-${Date.now()}`);
  try {
    const find = async (arch) => { const a = await fetchJson(`${EP.ADOPTIUM}/assets/latest/${major}/hotspot?architecture=${arch}&image_type=jre&os=${adoptiumOs()}&vendor=eclipse`); return a && a[0] && a[0].binary && a[0].binary.package; };
    let pkg = await find(adoptiumArch());
    if (!pkg && process.arch === 'arm64' && process.platform !== 'linux') pkg = await find('x64'); // Java 8 has no ARM build; Windows and macOS translate it
    if (!pkg || !pkg.link) throw new Error(`No Java ${major} runtime available for this platform`);
    ensureDir(tmpDir);
    const archive = path.join(tmpDir, pkg.name || (IS_WIN ? 'jre.zip' : 'jre.tar.gz'));
    await download(pkg.link, archive, { sha256: pkg.checksum, size: pkg.size, onProgress: (r, tot) => t.progress(r, tot) });

    t.label(`Extracting Java ${major}`);
    const extractTo = path.join(tmpDir, 'out');
    ensureDir(extractTo);
    if (/\.zip$/i.test(archive)) {
      const AdmZip = require('adm-zip');
      new AdmZip(archive).extractAllTo(extractTo, true);
    } else {
      await require('tar').x({ file: archive, cwd: extractTo });
    }
    const finalDir = path.join(P.JAVA, String(major));
    fs.rmSync(finalDir, { recursive: true, force: true });
    ensureDir(P.JAVA);
    fs.renameSync(extractTo, finalDir);
    const bin = findJavaBin(finalDir);
    if (!bin) throw new Error('Java was extracted but no executable was found');
    if (!IS_WIN) fs.chmodSync(bin, 0o755);
    t.done();
    return bin;
  } catch (e) {
    t.fail(e);
    throw e;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

/** Pick a Java for the needed major version: custom path > managed > system (if new enough) > download. */
async function resolve({ major, customPath, auto = true }) {
  if (customPath) {
    const r = await probe(customPath);
    if (!r) throw new Error(`Configured Java could not be started: ${customPath}`);
    return { path: customPath, major: r.major, source: 'custom' };
  }
  const m = managed().find((j) => j.major === major);
  if (m) return { path: m.path, major, source: 'managed' };
  const sys = await systemJavas();
  const exact = sys.find((j) => j.major === major);
  if (exact) return { path: exact.path, major, source: 'system' };
  const newer = major > 8 ? sys.find((j) => j.major > major) : null;
  if (!auto) { if (newer) return { path: newer.path, major: newer.major, source: 'system' }; throw new Error(`Java ${major} is needed, but automatic Java is turned off in Settings.`); }
  try { return { path: await install(major), major, source: 'downloaded' }; } catch (e) {
    if (newer) return { path: newer.path, major: newer.major, source: 'system' };
    throw e;
  }
}

module.exports = { listAll, managed, install, resolve, probe, findJavaBin, cpuCount: () => os.cpus().length };
