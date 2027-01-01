'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');

const UA = `ClawdLauncher/${require('../../package.json').version}`;
const net = { limitKBps: 0, free: 0 };

function setSpeedLimit(kbps) { net.limitKBps = Math.max(0, Number(kbps) || 0); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ensureDir = (d) => fs.mkdirSync(d, { recursive: true });

async function fetchRaw(url, opts = {}, { retries = 2, timeout = 20000 } = {}) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeout);
    try {
      const res = await fetch(url, {
        redirect: 'follow',
        ...opts,
        headers: { 'User-Agent': UA, Accept: 'application/json', ...(opts.headers || {}) },
        signal: ctl.signal,
      });
      clearTimeout(t);
      if (res.status >= 500 && i < retries) { lastErr = new Error(`HTTP ${res.status}`); await sleep(400 * (i + 1)); continue; }
      return res;
    } catch (e) {
      clearTimeout(t);
      lastErr = e.name === 'AbortError' ? new Error('Request timed out') : e;
      if (i < retries) await sleep(400 * (i + 1));
    }
  }
  const err = new Error(`Network error: ${lastErr && (lastErr.cause?.code || lastErr.message)}`);
  err.offline = true;
  throw err;
}

async function fetchJson(url, opts = {}, ropts) {
  const res = await fetchRaw(url, opts, ropts);
  if (!res.ok) {
    res.body?.cancel().catch(() => {});
    const err = new Error(`${new URL(url).hostname} answered with an error (HTTP ${res.status}). Try again in a minute.`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

// One shared budget for all parallel downloads, so the limit is the total speed.
class Throttle extends Transform {
  _transform(chunk, _enc, cb) {
    const lim = net.limitKBps;
    if (!lim) return cb(null, chunk);
    const now = Date.now();
    net.free = Math.max(now, net.free) + (chunk.length / (lim * 1024)) * 1000;
    const wait = net.free - now;
    if (wait > 5) setTimeout(() => cb(null, chunk), wait); else cb(null, chunk);
  }
}

let seq = 0;
/** Download url -> dest, verifying any provided hash (sha1 / sha256 / sha512). */
async function download(url, dest, { sha1, sha256, sha512, size, onProgress, retries = 2 } = {}) {
  ensureDir(path.dirname(dest));
  const tmp = `${dest}.${process.pid}-${++seq}.part`;
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchRaw(url, { headers: { Accept: '*/*' } }, { retries: 1, timeout: 30000 });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      const total = Number(res.headers.get('content-length')) || size || 0;
      const hashers = [];
      if (sha1) hashers.push(['sha1', sha1, crypto.createHash('sha1')]);
      if (sha256) hashers.push(['sha256', sha256, crypto.createHash('sha256')]);
      if (sha512) hashers.push(['sha512', sha512, crypto.createHash('sha512')]);
      let received = 0;
      const src = Readable.fromWeb(res.body);
      let stall = null; // a connection that goes silent is retried instead of hanging forever
      const alive = () => { clearTimeout(stall); stall = setTimeout(() => src.destroy(new Error('Download stalled')), 45000); };
      alive();
      const counter = new Transform({
        transform(chunk, _e, cb) {
          alive();
          received += chunk.length;
          for (const h of hashers) h[2].update(chunk);
          if (onProgress) onProgress(received, total);
          cb(null, chunk);
        },
      });
      try { await pipeline(src, new Throttle(), counter, fs.createWriteStream(tmp)); } finally { clearTimeout(stall); }
      for (const [alg, expected, h] of hashers) {
        const got = h.digest('hex');
        if (got.toLowerCase() !== String(expected).toLowerCase()) {
          fs.rmSync(tmp, { force: true });
          throw new Error(`Checksum mismatch (${alg}) for ${path.basename(dest)}`);
        }
      }
      fs.renameSync(tmp, dest);
      return dest;
    } catch (e) {
      lastErr = e;
      fs.rmSync(tmp, { force: true });
      if (/Checksum mismatch/.test(e.message) && attempt >= 1) break;
      await sleep(500 * (attempt + 1));
    }
  }
  throw lastErr;
}

/** Run `fn` over `items`, at most `n` at a time. The first failure stops the rest. */
async function pool(items, n, fn) {
  let i = 0, failed = false;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length && !failed) { const it = items[i++]; try { await fn(it); } catch (e) { failed = true; throw e; } }
  }));
}

function hashFile(file, alg = 'sha1') {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash(alg);
    fs.createReadStream(file).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, data) {
  ensureDir(path.dirname(file));
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

function safeName(s) {
  return String(s).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '_').slice(0, 120) || 'file';
}

/** Guard against path traversal: resolve `rel` inside `base` or throw. */
function within(base, rel) {
  const full = path.resolve(base, rel);
  if (full !== path.resolve(base) && !full.startsWith(path.resolve(base) + path.sep)) throw new Error('Path escapes folder: ' + rel);
  return full;
}

function dirSize(dir) {
  let total = 0;
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      total += e.isDirectory() ? dirSize(p) : fs.statSync(p).size;
    }
  } catch {}
  return total;
}

module.exports = { UA, setSpeedLimit, sleep, ensureDir, fetchRaw, fetchJson, download, pool, hashFile, readJson, writeJson, safeName, within, dirSize };
