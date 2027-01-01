'use strict';
// A real update against a local feed: button appears next to Play, a damaged download is refused, a good one is installed and started.
// Linux: xvfb-run -a node scripts/test-update.js   (needs Playwright)
const { _electron: electron } = require('playwright'); const http = require('http'); const fs = require('fs'); const os = require('os'); const path = require('path'); const crypto = require('crypto'); const assert = require('assert');
const { next } = require('./next-version'); const ROOT = path.join(__dirname, '..');
(async () => {
  const tags = ['v1.4.0', 'v1.10.2', 'v1.9.9', 'junk']; assert.equal(next('', tags, '1.4.0'), '1.10.3'); assert.equal(next('', [''], '1.4.0'), '1.4.0'); assert.equal(next('2.0.0', tags, '1.4.0'), '2.0.0'); assert.throws(() => next('1.4.0', tags, '1.4.0'), /higher/); assert.throws(() => next('new', tags, '1.4.0'), /not a version/); console.log('  ok   picks the next version');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'clawd-update-')); const installed = path.join(tmp, 'Clawd.AppImage'); const marker = path.join(tmp, 'started'); fs.writeFileSync(installed, 'old version');
  const next1 = Buffer.concat([Buffer.from(`#!/bin/sh\necho new > '${marker}'\nexit 0\n#`), crypto.randomBytes(6e6)]); let version = require('../package.json').version, damaged = true, hits = 0;
  const srv = http.createServer((q, r) => { if (/\.yml/.test(q.url)) { hits++; return r.end(`version: ${version}\nfiles:\n  - url: Clawd.AppImage\n    sha512: ${crypto.createHash('sha512').update(next1).digest('base64')}\n    size: ${next1.length}\npath: Clawd.AppImage\nsha512: ${crypto.createHash('sha512').update(next1).digest('base64')}\nreleaseDate: '2027-01-01T00:00:00.000Z'\n`); }
    if (!/AppImage$/.test(q.url)) { r.statusCode = 404; return r.end(); } const b = Buffer.from(next1); if (damaged) b[b.length - 5] ^= 1; r.setHeader('Content-Length', b.length); let i = 0; const go = () => { if (i >= b.length) return r.end(); r.write(b.subarray(i, i += 6e5)); setTimeout(go, 120); }; go(); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const app = await electron.launch({ executablePath: require('electron'), args: ['.', '--no-sandbox', '--disable-gpu'], cwd: ROOT, env: { ...process.env, CLAWD_HOME: path.join(tmp, 'home'), XDG_CACHE_HOME: path.join(tmp, 'cache'), APPIMAGE: installed, CLAWD_UPDATE_URL: `http://127.0.0.1:${srv.address().port}/` } });
  const page = await app.firstWindow(); await page.setViewportSize({ width: 1360, height: 860 }); await page.waitForSelector('#splash', { state: 'detached' }); const shot = (n) => process.env.SHOTS && page.screenshot({ path: path.join(process.env.SHOTS, n + '.png') });
  for (let i = 0; i < 100 && !hits; i++) await page.waitForTimeout(100); await page.waitForTimeout(500); assert(hits); assert.equal(await page.locator('.update-btn').count(), 0); console.log('  ok   no button while this is the newest version');
  version = '99.0.0'; await page.evaluate(() => api('update:check')); const b = page.locator('.play-row .update-btn:has-text("New Version Available")'); await b.waitFor(); await page.waitForTimeout(400); await shot('50-update'); console.log('  ok   a release makes the button appear next to the main button');
  await page.evaluate(() => go('library')); await page.waitForSelector('.update-btn', { state: 'detached' }); await page.evaluate(() => go('home')); await b.waitFor(); await b.click(); await page.waitForSelector('.update-btn:has-text("Updating")'); await page.waitForTimeout(700); await shot('51-updating');
  await page.waitForSelector('.toast.error'); await b.waitFor(); assert.equal(fs.readFileSync(installed, 'utf8'), 'old version'); console.log('  ok   a damaged download is refused, and the button can be pressed again');
  damaged = false; const closed = new Promise((r) => app.process().once('exit', r)); await b.click(); await Promise.race([closed, new Promise((_, n) => setTimeout(() => n(new Error('did not restart')), 30000))]);
  for (let i = 0; i < 100 && !fs.existsSync(marker); i++) await new Promise((r) => setTimeout(r, 100)); assert(fs.existsSync(marker), 'new version was not started'); console.log('  ok   one press: downloaded, verified, replaced, old version closed, new version started');
  srv.close(); process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
