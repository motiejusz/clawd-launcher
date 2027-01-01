'use strict';
// System CPU/RAM sampling. Only runs while a view is subscribed, so idle cost is zero.
const os = require('os');

function snapshot() {
  return os.cpus().map((c) => c.times).reduce((a, t) => ({ idle: a.idle + t.idle, total: a.total + t.user + t.nice + t.sys + t.idle + t.irq }), { idle: 0, total: 0 });
}

let prev = snapshot();
let timer = null;
let subs = 0;

function sample() {
  const cur = snapshot();
  const idle = cur.idle - prev.idle;
  const total = cur.total - prev.total;
  prev = cur;
  const totalMB = os.totalmem() / 1048576;
  const freeMB = os.freemem() / 1048576;
  return { cpu: total > 0 ? Math.round((1 - idle / total) * 100) : 0, ramUsedMB: Math.round(totalMB - freeMB), ramTotalMB: Math.round(totalMB), at: Date.now() };
}

function subscribe(cb, ms = 2000) {
  subs++;
  if (!timer) { prev = snapshot(); timer = setInterval(() => cb(sample()), ms); }
  return () => { subs = Math.max(0, subs - 1); if (!subs && timer) { clearInterval(timer); timer = null; } };
}

module.exports = { sample, subscribe };
