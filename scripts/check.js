'use strict';
// npm run check: syntax-check every source file, then run the backend tests against mock servers.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []));
const files = [path.join(__dirname, '..', 'server', 'server.js'), ...walk(path.join(__dirname, '..', 'src')), ...walk(__dirname)];
for (const f of files) execFileSync(process.execPath, ['--check', f], { stdio: 'inherit' });
console.log(`${files.length} files OK`);
execFileSync(process.execPath, [path.join(__dirname, 'i18n-keys.js'), 'lt', '-q'], { stdio: 'inherit' });
execFileSync(process.execPath, [path.join(__dirname, 'test-backend.js')], { stdio: 'inherit' });
let jdk = true; try { execFileSync('javac', ['-version'], { stdio: 'ignore' }); } catch { jdk = false; }
if (jdk) { execFileSync(process.execPath, [path.join(__dirname, 'test-game.js')], { stdio: 'inherit' }); execFileSync(process.execPath, ['--no-warnings', path.join(__dirname, 'test-friends.js')], { stdio: 'inherit' }); }
else console.log('Skipped the sign-in and launch tests: they need a JDK 21 (javac).');
