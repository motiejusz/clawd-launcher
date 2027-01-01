'use strict';
// Prints the version to release: the one asked for, or one step after the newest release. Updates only reach people if it is higher.
const parse = (s) => { const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(s).trim()); return m && m.slice(1).map(Number); };
const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
function next(asked, tags, own, onlyIfRaised) {
  const newest = tags.map(parse).filter(Boolean).sort(cmp).pop();
  if (asked) { const a = parse(asked); if (!a) throw new Error(`"${asked}" is not a version. Write it like 1.5.0`); if (newest && cmp(a, newest) <= 0) throw new Error(`${a.join('.')} must be higher than the newest release, ${newest.join('.')}`); return a.join('.'); }
  const mine = parse(own); if (!newest || cmp(mine, newest) > 0) return mine.join('.');
  if (onlyIfRaised) return ''; // a push that did not raise the version
  return [newest[0], newest[1], newest[2] + 1].join('.');
}
module.exports = { next };
if (require.main === module) { try { console.log(next((process.env.VERSION || '').trim(), (process.env.LATEST || '').split(/\s+/), require('../package.json').version, !!process.env.ONLY_IF_RAISED)); } catch (e) { console.error(e.message); process.exit(1); } }
