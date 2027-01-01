'use strict';
/* Core helpers: DOM builder, icons, state, API wrapper, toasts, modals, markdown, formatting. */
async function api(ch, ...a) {
  const r = await window.clawd.call(ch, ...a);
  if (r.ok) return r.data;
  throw Object.assign(new Error(r.error), { code: r.code, offline: r.offline });
}
const on = (ch, cb) => window.clawd.on(ch, cb);
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

// DOM helpers ignore null/false children (so conditional children never render the text "null").
for (const m of ['replaceChildren', 'append', 'prepend']) {
  const orig = Element.prototype[m];
  Element.prototype[m] = function (...kids) { return orig.apply(this, kids.flat(Infinity).filter((k) => k != null && k !== false)); };
}

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k === 'disabled' || k === 'hidden' || k === 'selected' || k === 'draggable') { if (v) el.setAttribute(k, k === 'draggable' ? 'true' : ''); }
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = (k) => {
    if (k == null || k === false) return;
    if (Array.isArray(k)) return k.forEach(add);
    el.append(k.nodeType ? k : document.createTextNode(String(k)));
  };
  kids.forEach(add);
  return el;
}

/* ------------------------------- icons ------------------------------- */
const ICONS = {
  chat: '<path d="M4 5h16v11H9l-5 4z"/>', send: '<path d="M4 12 20 4l-5 16-4-7z"/><path d="m11 13 9-9"/>', friends: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 5.3a3.5 3.5 0 0 1 0 6.4M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>',
  trophy: '<path d="M7 4h10v6a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3M12 15v4M8 20h8"/>', leaf: '<path d="M5 19c0-9 5-14 15-14 0 10-5 15-12 14-2-.3-3-2-3-4"/><path d="M5 20c2-5 5-8 9-10"/>', gem: '<path d="M7 4h10l4 6-9 10L3 10z"/><path d="M3 10h18M9.5 10 12 20l2.5-10L12 4z"/>', sliders: '<path d="M5 4v6M5 14v6M12 4v3M12 11v9M19 4v9M19 17v3"/><circle cx="5" cy="12" r="2"/><circle cx="12" cy="9" r="2"/><circle cx="19" cy="15" r="2"/>', down: '<path d="m6 9 6 6 6-6"/>', signout: '<path d="M14 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8"/><path d="M10 12h11m0 0-4-4m4 4-4 4"/>',
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5 10v9a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1v-9"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  library: '<path d="M4 7l8-4 8 4v10l-8 4-8-4z"/><path d="M4 7l8 4 8-4M12 11v10"/>',
  server: '<rect x="3" y="4" width="18" height="6" rx="2"/><rect x="3" y="14" width="18" height="6" rx="2"/><path d="M7 7h.01M7 17h.01"/>',
  gauge: '<path d="M4.5 17a8.5 8.5 0 1 1 15 0"/><path d="m12 13 4-4"/><circle cx="12" cy="13" r="1"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  download: '<path d="M12 4v11m0 0-4-4m4 4 4-4"/><path d="M4 19h16"/>',
  bell: '<path d="M6 9a6 6 0 1 1 12 0c0 6 2 7 2 7H4s2-1 2-7"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  play: '<path d="M7 4.5v15l13-7.5z"/>', stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.5-3.5L4 9"/><path d="M4 4v5h5"/><path d="M4 13a8 8 0 0 0 14.5 3.5L20 15"/><path d="M20 20v-5h-5"/>',
  back: '<path d="m15 5-7 7 7 7"/>', fwd: '<path d="m9 5 7 7-7 7"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
  more: '<circle cx="12" cy="5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="19" r="1.2"/>',
  edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/>', copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  ext: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>', image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>', upload: '<path d="M12 16V5m0 0-4 4m4-4 4 4"/><path d="M4 19h16"/>',
  alert: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17h.01"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>', grip: '<circle cx="9" cy="6" r="1"/><circle cx="15" cy="6" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="18" r="1"/><circle cx="15" cy="18" r="1"/>',
  bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>', min: '<path d="M5 12h14"/>', max: '<rect x="5" y="5" width="14" height="14" rx="1"/>', restore: '<rect x="4" y="8" width="12" height="12" rx="1"/><path d="M8 8V5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-3"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>', heart: '<path d="M12 20s-7-4.6-9-9.2A5 5 0 0 1 12 7a5 5 0 0 1 9 3.8C19 15.4 12 20 12 20z"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
};
function icon(name, cls = '') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', `i i-${name} ${cls}`); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name] || '';
  return s;
}
const iconBtn = (name, label, onclick, extra = '') => h('button', { class: 'icon-btn ' + extra, 'aria-label': label, title: label, onclick }, icon(name));

/* -------------------------------- Clawd -------------------------------- */
/** The only mascot, in three pictures: 'clawd' (coffee and laptop), 'explorer' (hat and map) and 'detective' (looking for something). */
const CLAWDS = { clawd: 'assets/logo.png', explorer: 'assets/explorer.png', detective: 'assets/detective.png' };
const smooth = (who) => (who === 'clawd' || !CLAWDS[who] ? '' : ' smooth'); // these two are drawn finer than one pixel per square
const logoSrc = (id = S.settings && S.settings.logo) => CLAWDS[id] || CLAWDS.clawd;
const mascot = (size = 96, who = 'clawd') => h('img', { class: 'clawd' + smooth(who), src: CLAWDS[who], width: size, height: size, alt: '' });
/** Empty state: Clawd, what this place is, and the way forward. */
const emptyState = (who, title, text, ...actions) => h('div', { class: 'empty panel' }, mascot(104, who), title && h('h3', {}, title), text && h('p', {}, text), actions.length ? h('div', { class: 'row' }, actions) : null);

/* ------------------------------- state ------------------------------- */
const S = {
  settings: null, accounts: { accounts: [], secureStorage: true }, instances: [], running: [], downloads: [], launch: {}, info: null,
  view: { name: 'home' }, hist: [], histIdx: -1, notifications: [], sys: null, game: {}, friends: { state: 'off', friends: [], requests: [], sent: [], blocked: [] },
};

const activeAccount = () => S.accounts.accounts.find((a) => a.active) || S.accounts.accounts[0] || null;
const instById = (id) => S.instances.find((i) => i.id === id);
const isRunning = (id) => S.running.some((r) => r.id === id);

async function refreshInstances() { S.instances = await api('inst:list'); }
async function refreshAccounts() { S.accounts = await api('acct:list'); }

/* ------------------------------ formatting ------------------------------ */
const fmtBytes = (n) => { if (!n && n !== 0) return ''; const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; } return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${u[i]}`; };
const fmtNum = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'K' : String(n || 0));
const fmtDur = (ms) => { const m = Math.floor((ms || 0) / 60000); if (m < 1) return '0 min'; const hh = Math.floor(m / 60); return hh ? `${hh} h ${m % 60} min` : `${m} min`; };
const fmtSecs = (ms) => (ms == null ? '-' : (ms / 1000).toFixed(1) + ' s');
function ago(ts) {
  if (!ts) return t('Never');
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return t('just now');
  const [n, unit] = s < 3600 ? [s / 60, 'min'] : s < 86400 ? [s / 3600, 'h'] : [s / 86400, 'd'];
  return t('{n} ago').replace('{n}', `${Math.floor(n)} ${unit}`);
}
const debounce = (fn, ms = 250) => { let id; return (...a) => { clearTimeout(id); id = setTimeout(() => fn(...a), ms); }; };
const LOADER_NAMES = { vanilla: 'Vanilla', fabric: 'Fabric', quilt: 'Quilt', forge: 'Forge', neoforge: 'NeoForge' };
const instLabel = (i) => `${LOADER_NAMES[i.loader]} ${i.mcVersion}`;

/* ------------------------------ toasts / modal ------------------------------ */
function toast(msg, kind = 'info', title = '') {
  const el = h('div', { class: 'toast ' + kind, role: 'status' }, icon(kind === 'error' ? 'alert' : kind === 'ok' ? 'check' : kind === 'msg' ? 'chat' : 'info'), h('div', {}, title && h('b', {}, title), h('span', {}, msg)));
  $('#toast-layer').append(el);
  if (kind === 'ok' && window.blip) window.blip(520);
  setTimeout(() => leave(el), kind === 'error' ? 9000 : kind === 'msg' ? 6500 : 4500);
  return el;
}
const fail = (e) => { if (e && ['NO_ACCOUNT', 'CANCELLED'].includes(e.code)) return; toast(t(String((e && e.message) || e)), 'error'); };
async function guard(fn) { try { return await fn(); } catch (e) { fail(e); } }

function modal({ title, body, actions = [], wide = false, onClose }) {
  const layer = $('#modal-layer');
  let closed = false;
  const close = () => { if (closed) return; closed = true; document.removeEventListener('keydown', esc); leave(scrim); if (onClose) onClose(); };
  const esc = (e) => { if (e.key === 'Escape') close(); };
  const foot = h('div', { class: 'modal-foot' });
  const box = h('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-label': title }, h('div', { class: 'modal-head' }, h('h2', { class: 'grow' }, title), iconBtn('x', t('Close'), close)), h('div', { class: 'modal-body' }, body), actions.length ? foot : null);
  const scrim = h('div', { class: 'scrim', onmousedown: (e) => { if (e.target === scrim) close(); } }, box);
  for (const a of actions) foot.append(h('button', { class: 'btn ' + (a.kind || ''), onclick: async (e) => { const btn = e.currentTarget; if (!a.onclick) return close(); btn.disabled = true; try { if ((await a.onclick(close)) === false) btn.disabled = false; } catch (err) { fail(err); btn.disabled = false; } } }, a.label));
  layer.append(scrim);
  document.addEventListener('keydown', esc);
  const first = $('input, select', box); if (first) first.focus();
  return { close, box };
}
const confirmBox = (title, text, label, kind = 'danger') => new Promise((res) => {
  let done = false;
  modal({ title, body: h('p', { class: 'muted' }, text), onClose: () => { if (!done) res(false); }, actions: [{ label: t('Cancel'), onclick: (c) => { done = true; res(false); c(); } }, { label, kind: 'primary', onclick: (c) => { done = true; res(true); c(); } }] });
});

function contextMenu(x, y, items) {
  $$('.ctx').forEach((e) => e.remove());
  const m = h('div', { class: 'ctx' }, items.map((it) => h('button', { onclick: () => { m.remove(); it.onclick(); } }, it.icon && icon(it.icon), it.label)));
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 8) + 'px'; m.style.top = Math.min(y, innerHeight - r.height - 8) + 'px';
  const kill = (e) => { if (m.contains(e.target)) return; m.remove(); document.removeEventListener('mousedown', kill, true); };
  setTimeout(() => document.addEventListener('mousedown', kill, true));
}

/* ------------------------------- markdown ------------------------------- */
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const safeUrl = (u) => (/^https:\/\//i.test(u) ? u : '#');
function md(src) {
  let s = String(src || '').replace(/\r/g, '');
  s = s.replace(/<img[^>]*?src=["'](https:[^"']+)["'][^>]*>/gi, '\n![]($1)\n').replace(/<a[^>]*?href=["'](https:[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)').replace(/<br\s*\/?>/gi, '\n').replace(/<\/?(p|div|center|details|summary|span|b|strong|i|em|u)[^>]*>/gi, ' ').replace(/<!--[\s\S]*?-->/g, '').replace(/<(?!https?:)[^>]+>/g, '');
  const blocks = [];
  s = s.replace(/```[^\n]*\n([\s\S]*?)```/g, (_, c) => { blocks.push(`<pre><code>${esc(c)}</code></pre>`); return `\u0000${blocks.length - 1}\u0000`; });
  const inline = (t0) => esc(t0).replace(/!\[([^\]]*)\]\((https:[^)\s]+)[^)]*\)/g, (_, a, u) => `<img src="${safeUrl(u.replace(/&amp;/g, '&'))}" alt="${a}" loading="lazy">`).replace(/\[([^\]]+)\]\((https:[^)\s]+)[^)]*\)/g, (_, a, u) => `<a href="${safeUrl(u.replace(/&amp;/g, '&'))}">${a}</a>`).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<i>$2</i>').replace(/(^|\s)(https:\/\/[^\s<]+)/g, '$1<a href="$2">$2</a>');
  const out = []; let list = null;
  const endList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const line of s.split('\n')) {
    let m;
    if ((m = /^(#{1,3})\s+(.*)$/.exec(line))) { endList(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); }
    else if ((m = /^\s*[-*+]\s+(.*)$/.exec(line))) { if (list !== 'ul') { endList(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); }
    else if ((m = /^\s*\d+\.\s+(.*)$/.exec(line))) { if (list !== 'ol') { endList(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); }
    else if ((m = /^>\s?(.*)$/.exec(line))) { endList(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); }
    else if (/^\s*$/.test(line)) endList();
    else if (/^\u0000\d+\u0000$/.test(line.trim())) { endList(); out.push(line.trim()); }
    else { endList(); out.push(`<p>${inline(line)}</p>`); }
  }
  endList();
  return out.join('\n').replace(/\u0000(\d+)\u0000/g, (_, i) => blocks[i]);
}

window.addEventListener('unhandledrejection', (e) => { e.preventDefault(); fail(e.reason); });
