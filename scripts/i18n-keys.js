'use strict';
// Lists interface strings that have no translation yet: node scripts/i18n-keys.js [lang]
const fs = require('fs'); const path = require('path'); const vm = require('vm');
const dir = path.join(__dirname, '..', 'src', 'renderer', 'js');
const keys = new Set();
for (const f of fs.readdirSync(dir).filter((x) => /^(core|app|look|views-).*js$/.test(x))) {
  const s = fs.readFileSync(path.join(dir, f), 'utf8');
  for (const m of s.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*\)/g)) keys.add(m[1].replace(/\\'/g, "'"));
  for (const m of s.matchAll(/(?:name|desc): '([A-Z](?:[^'\\]|\\.)*)'/g)) keys.add(m[1].replace(/\\'/g, "'"));
}
// strings that reach t() through variables, and messages from the main process
const extra = fs.readFileSync(path.join(__dirname, 'i18n-extra.txt'), 'utf8').split('\n').filter(Boolean);
for (const k of extra) keys.add(k);
const ctx = { document: { documentElement: {} } }; vm.createContext(ctx);
for (const f of ['i18n.js', 'i18n-lt.js']) { const p = path.join(dir, f); if (fs.existsSync(p)) vm.runInContext(fs.readFileSync(p, 'utf8').replace(/^const LANGS/m, 'var LANGS'), ctx); }
const lang = process.argv[2] || 'lt'; const dict = ctx.LANGS[lang].dict;
const missing = [...keys].filter((k) => !(k in dict));
if (process.argv[3] === '-q') process.exit(missing.length ? (console.log(`${missing.length} untranslated (${lang}): ${missing.slice(0, 5).join(' | ')}`), 1) : (console.log(`${keys.size} strings translated (${lang})`), 0));
console.log(missing.join('\n')); console.error(`${missing.length} of ${keys.size} missing`);
