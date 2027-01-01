'use strict';
// Read / write Minecraft's options.txt while keeping every line we do not touch.
const fs = require('fs');

function read(file) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch {}
  const lines = text.split(/\r?\n/).filter((l) => l.length);
  const map = new Map();
  for (const l of lines) {
    const i = l.indexOf(':');
    if (i > 0) map.set(l.slice(0, i), l.slice(i + 1));
  }
  return map;
}

function write(file, map) {
  const out = [];
  for (const [k, v] of map) out.push(`${k}:${v}`);
  fs.writeFileSync(file, out.join('\n') + '\n');
}

module.exports = { read, write };
