'use strict';
// Minecraft Server List Ping (handshake + status + ping). No dependencies.
const net = require('net');
const dns = require('dns').promises;

const varint = (n) => {
  const out = [];
  do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; out.push(b); } while (n);
  return Buffer.from(out);
};
const str = (s) => { const b = Buffer.from(s, 'utf8'); return Buffer.concat([varint(b.length), b]); };
const packet = (id, body = Buffer.alloc(0)) => { const p = Buffer.concat([varint(id), body]); return Buffer.concat([varint(p.length), p]); };

function readVarint(buf, off = 0) {
  let n = 0, shift = 0, pos = off;
  for (;;) {
    if (pos >= buf.length) return null;
    const b = buf[pos++];
    n |= (b & 0x7f) << shift;
    if (!(b & 0x80)) return { value: n, size: pos - off };
    shift += 7;
    if (shift > 35) throw new Error('VarInt too big');
  }
}

function flatten(desc) {
  if (!desc) return '';
  if (typeof desc === 'string') return desc.replace(/§./g, '');
  let t = (desc.text || '').replace(/§./g, '');
  if (Array.isArray(desc.extra)) t += desc.extra.map(flatten).join('');
  return t;
}

async function resolveTarget(host, port) {
  if (port === 25565 && !net.isIP(host)) {
    try {
      const srv = await dns.resolveSrv(`_minecraft._tcp.${host}`);
      if (srv && srv[0]) return { host: srv[0].name, port: srv[0].port };
    } catch {}
  }
  return { host, port };
}

function parseAddress(addr) {
  const m = /^\[?([^\]]+?)\]?(?::(\d+))?$/.exec(String(addr).trim());
  if (!m) throw new Error('Invalid server address');
  return { host: m[1], port: m[2] ? Number(m[2]) : 25565 };
}

async function ping(address, timeout = 5000) {
  const { host: h0, port: p0 } = parseAddress(address);
  const { host, port } = await resolveTarget(h0, p0);
  return new Promise((resolve) => {
    const sock = net.connect({ host, port });
    let buf = Buffer.alloc(0);
    let status = null;
    let sentAt = 0;
    let done = false;
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); sock.destroy(); resolve(r); };
    const timer = setTimeout(() => finish({ online: false, error: 'Timed out' }), timeout);

    sock.on('connect', () => {
      const hs = Buffer.concat([varint(-1 >>> 0), str(h0), Buffer.from([(p0 >> 8) & 0xff, p0 & 0xff]), varint(1)]);
      sock.write(packet(0x00, hs));
      sock.write(packet(0x00));
    });
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const len = readVarint(buf);
        if (!len || buf.length < len.size + len.value) return;
        const body = buf.subarray(len.size, len.size + len.value);
        buf = buf.subarray(len.size + len.value);
        const id = readVarint(body);
        if (id.value === 0x00 && !status) {
          const sl = readVarint(body, id.size);
          const json = JSON.parse(body.subarray(id.size + sl.size, id.size + sl.size + sl.value).toString('utf8'));
          status = json;
          sentAt = Date.now();
          const payload = Buffer.alloc(8);
          payload.writeBigInt64BE(BigInt(sentAt));
          sock.write(packet(0x01, payload));
        } else if (id.value === 0x01 && status) {
          return finish(build(status, Date.now() - sentAt));
        }
      }
    });
    sock.on('error', (e) => finish({ online: false, error: e.code || e.message }));
    sock.on('close', () => { if (status) finish(build(status, null)); else finish({ online: false, error: 'Closed' }); });
  });
}

function build(s, latency) {
  return {
    online: true,
    latency,
    motd: flatten(s.description),
    version: s.version && s.version.name,
    players: { online: s.players ? s.players.online : 0, max: s.players ? s.players.max : 0, sample: ((s.players && s.players.sample) || []).map((p) => p.name) },
    icon: s.favicon || null,
  };
}

module.exports = { ping, parseAddress };
