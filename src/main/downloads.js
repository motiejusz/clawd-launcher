'use strict';
// Download / task manager: every long-running job registers here so the UI can show it.
const bus = require('./bus');

let seq = 0;
const tasks = new Map();
let timer = null;

function emitSoon() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    bus.emit('downloads', list());
  }, 120);
}

function create(label, kind = 'download') {
  const t = { id: ++seq, label, kind, received: 0, total: 0, state: 'running', error: null, started: Date.now(), finished: 0 };
  tasks.set(t.id, t);
  emitSoon();
  return {
    id: t.id,
    label(l) { t.label = l; emitSoon(); },
    progress(received, total) { t.received = received; t.total = total || t.total; emitSoon(); },
    done() { t.state = 'done'; t.finished = Date.now(); if (t.total) t.received = t.total; emitSoon(); },
    fail(err) { t.state = 'error'; t.error = String((err && err.message) || err); t.finished = Date.now(); emitSoon(); },
  };
}

function list() {
  return [...tasks.values()].slice(-60).reverse();
}

function clearFinished() {
  for (const [id, t] of tasks) if (t.state !== 'running') tasks.delete(id);
  emitSoon();
}

module.exports = { create, list, clearFinished };
