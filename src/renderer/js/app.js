'use strict';
/* App shell: routing, rail, title bar, drawers, events, theme, startup. */

/* ---------------------------------- routing ---------------------------------- */
function go(name, params = {}, push = true) {
  if (S.onLeave) { S.onLeave(); S.onLeave = null; }
  S.view = { name, params };
  if (push) { S.hist = S.hist.slice(0, S.histIdx + 1); S.hist.push(S.view); S.histIdx = S.hist.length - 1; }
  render(true);
}
function navHistory(d) {
  const i = S.histIdx + d;
  if (i < 0 || i >= S.hist.length) return;
  if (S.onLeave) { S.onLeave(); S.onLeave = null; }
  S.histIdx = i; S.view = S.hist[i]; render(true);
}

let renderSeq = 0, lastTab = '';
let shownSeq = 0, toTop = false;
async function render(resetScroll) {
  const seq = ++renderSeq;
  const view = $('#view');
  if (resetScroll) toTop = true;
  if (S.onLeave && !resetScroll) { S.onLeave(); S.onLeave = null; }
  S.liveLog = null;
  const root = h('div', { class: S.view.name === 'home' ? 'home' : '' });
  try {
    const { name, params } = S.view;
    const fn = { home: viewHome, browse: viewBrowse, library: viewLibrary, instance: viewInstance, servers: viewServers, performance: viewPerformance, settings: viewSettings, friends: viewFriends }[name] || viewHome;
    await fn(root, params || {});
  } catch (e) {
    root.replaceChildren(h('div', { class: 'view-pad' }, h('div', { class: 'empty' }, h('h3', {}, t('Something went wrong')), h('p', {}, String((e && e.message) || e)), h('button', { class: 'btn', onclick: () => render() }, t('Try again')))));
  }
  if (seq !== renderSeq) return; // a newer render started
  const tab = [S.view.name, IT.tab, IT.kind, SET.section, B.type].join();
  if (resetScroll) root.classList.add('enter'); else if (tab !== lastTab) root.classList.add('enter-tab');
  lastTab = tab;
  const swap = () => {
    if (seq < shownSeq) return; shownSeq = seq; // a transition can start late: never put an older page over a newer one
    const top = toTop ? 0 : view.scrollTop; toTop = false; view.replaceChildren(root); view.scrollTop = top; view.classList.toggle('fixed', S.view.name === 'friends' && !!$('.fr-page', root)); if (resetScroll) countUp(root); restSkin(); drawRail(); drawTitle();
    drawUpdate(); if (S.view.name === 'friends') settleFriends(); // news that came while this page was still off screen
  };
  if (resetScroll) await pageChange(swap); else swap();
}

const NAV = [['home', 'home', 'Home'], ['browse', 'compass', 'Browse'], ['library', 'library', 'Library'], ['friends', 'friends', 'Friends'], ['servers', 'server', 'Servers'], ['performance', 'gauge', 'Performance']];
function drawRail() {
  const rail = $('#rail');
  const cur = S.view.name;
  const btn = (key, ic, label, extra) => h('button', { class: 'rail-btn' + (cur === key && !extra ? ' active' : ''), 'data-nav': key, 'aria-label': t(label), 'aria-current': cur === key ? 'page' : null, onclick: () => go(key) }, icon(ic), h('span', { class: 'tip' }, t(label)));
  const recent = [...S.instances].sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0)).slice(0, 3);
  const a = activeAccount();
  rail.replaceChildren(
    ...NAV.map(([k, ic, l]) => btn(k, ic, l)),
    recent.length ? h('div', { class: 'rail-sep' }) : null,
    ...recent.map((i) => h('button', { class: 'rail-btn', 'aria-label': i.name, onclick: () => go('instance', { id: i.id }), style: cur === 'instance' && S.view.params.id === i.id ? { background: 'var(--accent-lo)' } : null }, instIcon(i, 'rail-inst'), h('span', { class: 'tip' }, i.name))),
    h('button', { class: 'rail-btn', 'aria-label': t('New instance'), onclick: () => newInstanceDialog() }, icon('plus'), h('span', { class: 'tip' }, t('New instance'))),
    h('div', { style: { flex: 1 } }),
    h('button', { class: 'rail-btn' + (cur === 'settings' ? ' active' : ''), 'aria-label': t('Settings'), onclick: () => go('settings') }, icon('settings'), h('span', { class: 'tip' }, t('Settings'))),
    h('button', { class: 'rail-btn', 'aria-label': a ? a.name : t('Sign in'), onclick: () => (a ? go('settings', { section: 'accounts' }) : signInDialog()) }, a ? playerHead(a, 32) : icon('user'), h('span', { class: 'tip' }, a ? a.name : t('Sign in'))));
  drawFriendBadge();
}
function drawTitle() {
  const { name, params } = S.view;
  $('#page-title').textContent = name === 'instance' ? (instById(params.id) || {}).name || '' : t({ home: 'Home', browse: 'Browse', library: 'Library', friends: 'Friends', servers: 'Servers', performance: 'Performance', settings: 'Settings' }[name] || '');
  $('#nav-back').disabled = S.histIdx <= 0; $('#nav-fwd').disabled = S.histIdx >= S.hist.length - 1;
}

function updateRunPill() {
  const pill = $('#run-pill');
  const r = S.running.find((x) => !S.launch[x.id] || S.launch[x.id].stage === 'running');
  if (!r) { const starting = Object.entries(S.launch).find(([, v]) => !['closed', 'crashed', 'error', 'running'].includes(v.stage)); if (!starting) { pill.hidden = true; return; } pill.hidden = false; pill.className = 'pill live'; pill.replaceChildren(h('span', { class: 'pulse' }), `${(instById(starting[0]) || {}).name || ''}: ${t(starting[1].message || 'Starting')}`); pill.onclick = () => go('instance', { id: starting[0] }); return; }
  const inst = instById(r.id);
  pill.hidden = false; pill.className = 'pill live'; pill.style.cursor = 'pointer';
  pill.replaceChildren(h('span', { class: 'pulse' }), `${t('Playing')} ${inst ? inst.name : 'Minecraft'}${S.running.length > 1 ? ` +${S.running.length - 1}` : ''}`);
  pill.onclick = () => go('instance', { id: r.id });
}

/* ---------------------------------- drawers ---------------------------------- */
let drawerKind = null;
function toggleDrawer(kind) {
  const d = $('#drawer');
  if (drawerKind === kind) return closeDrawer();
  drawerKind = kind; d.hidden = false; d.classList.remove('out'); drawDrawer();
}
function closeDrawer() { const d = $('#drawer'); drawerKind = null; d.classList.add('out'); setTimeout(() => { if (!drawerKind) d.hidden = true; }, motionOn() ? 170 : 0); }
function drawDrawer() {
  const d = $('#drawer');
  if (!drawerKind) return;
  if (drawerKind === 'downloads') {
    const list = S.downloads;
    d.replaceChildren(h('div', { class: 'drawer-head' }, h('h3', { class: 'grow' }, t('Downloads')), h('button', { class: 'btn sm ghost', onclick: () => api('dl:clear') }, t('Clear finished')), iconBtn('x', t('Close'), () => toggleDrawer('downloads'))),
      h('div', { class: 'drawer-body' }, list.length ? list.map((x) => h('div', { class: 'dl-item' }, h('div', { class: 'row' }, h('b', { class: 'grow ellipsis' }, x.label), x.state === 'done' ? h('span', { class: 'badge ok' }, t('Done')) : x.state === 'error' ? h('span', { class: 'badge bad' }, t('Failed')) : h('span', { class: 'small muted' }, x.total ? `${fmtBytes(x.received)} / ${fmtBytes(x.total)}` : '')), x.state === 'running' ? bar('dl' + x.id, x.total ? (x.received / x.total) * 100 : null) : null, x.error ? h('div', { class: 'small', style: { color: 'var(--bad)' } }, x.error) : null)) : h('div', { class: 'empty' }, mascot(96), h('p', {}, t('Nothing downloading.')))));
  } else {
    d.replaceChildren(h('div', { class: 'drawer-head' }, h('h3', { class: 'grow' }, t('Notifications')), h('button', { class: 'btn sm ghost', onclick: async () => { await api('app:clearNotifications'); S.notifications = []; $('#nt-dot').hidden = true; drawDrawer(); } }, t('Clear')), iconBtn('x', t('Close'), () => toggleDrawer('notifications'))),
      h('div', { class: 'drawer-body' }, S.notifications.length ? S.notifications.map((n) => h('div', { class: 'dl-item' }, h('b', {}, t(n.title)), n.body && h('div', { class: 'small muted', style: { whiteSpace: 'pre-wrap' } }, t(n.body)), h('div', { class: 'small faint' }, ago(n.at)))) : h('div', { class: 'empty' }, mascot(96), h('p', {}, t('You are all caught up.')))));
  }
}

/* -------------------------------- settings apply -------------------------------- */
function inkFor(hex) { const n = parseInt(hex.slice(1), 16); const l = (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; return l > 0.45 ? '#1E1C1F' : '#FFFFFF'; }
async function applySettings() {
  const s = S.settings; const root = document.documentElement;
  const dark = s.theme === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches : s.theme === 'dark';
  root.dataset.motion = s.motion === false ? 'off' : 'on';
  const look = `${dark}${s.accent}`;
  const paint = () => { root.dataset.theme = dark ? 'dark' : 'light'; root.style.setProperty('--accent', s.accent); root.style.setProperty('--accent-ink', inkFor(s.accent)); };
  if (applySettings.look && applySettings.look !== look) await reveal(paint); else paint();
  applySettings.look = look;
  setLang(s.language);
  for (const im of $$('.brand-logo, .splash-logo')) { im.src = logoSrc(s.logo); im.classList.toggle('smooth', s.logo === 'explorer'); }
  const app = $('#app');
  if (s.background) { const url = await api('settings:background'); if (url) { app.style.setProperty('--bg-url', `url("${url}")`); app.classList.add('has-bg'); } } else { app.classList.remove('has-bg'); }
}

/* ------------------------------------ sound ------------------------------------ */
let actx = null;
window.blip = (freq = 520) => {
  if (!S.settings || !S.settings.sounds) return;
  try { actx = actx || new AudioContext(); const o = actx.createOscillator(); const g = actx.createGain(); o.type = 'square'; o.frequency.value = freq; g.gain.value = 0.04; o.connect(g); g.connect(actx.destination); o.start(); g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + 0.12); o.stop(actx.currentTime + 0.13); } catch {}
};

/* ------------------------------------- init ------------------------------------- */
function wireTitlebar() {
  $('#nav-back').append(icon('back')); $('#nav-fwd').append(icon('fwd'));
  $('#btn-downloads').prepend(icon('download')); $('#btn-notify').prepend(icon('bell'));
  $('#wc-min').append(icon('min')); $('#wc-max').append(icon('max')); $('#wc-close').append(icon('x'));
  $('#nav-back').onclick = () => navHistory(-1); $('#nav-fwd').onclick = () => navHistory(1);
  $('#btn-downloads').onclick = () => toggleDrawer('downloads'); $('#btn-notify').onclick = () => { toggleDrawer('notifications'); $('#nt-dot').hidden = true; };
  $('#wc-min').onclick = () => api('win:minimize'); $('#wc-max').onclick = () => api('win:maximize'); $('#wc-close').onclick = () => api('win:close');
  $('#titlebar').addEventListener('dblclick', (e) => { if (e.target.closest('button, .pill')) return; api('win:maximize'); });
}

function wireEvents() {
  on('downloads', (list) => { S.downloads = list; $('#dl-dot').hidden = !list.some((x) => x.state === 'running'); if (drawerKind === 'downloads') drawDrawer(); });
  on('running', (list) => { S.running = list; rerenderLaunch(); drawRail(); if (S.view.name === 'instance') render(); });
  on('launch:status', async (ev) => {
    const prev = S.launch[ev.id];
    if (ev.stage === 'closed' || ev.stage === 'crashed' || ev.stage === 'error') delete S.launch[ev.id]; else S.launch[ev.id] = ev;
    rerenderLaunch();
    if (ev.stage === 'running') { blip(740); if (S.view.name === 'home' || S.view.name === 'instance') render(); }
    if (ev.stage === 'crashed') { await refreshInstances(); crashDialog(ev.id, ev.problems || []); }
    if (ev.stage === 'closed') { await refreshInstances(); if (['home', 'instance', 'library', 'performance'].includes(S.view.name)) render(); }
  });
  on('launch:log', ({ id, lines }) => { if (S.liveLog && S.view.name === 'instance' && S.view.params.id === id) S.liveLog(lines); });
  on('notify', (n) => { S.notifications.unshift(n); $('#nt-dot').hidden = false; toast(t(n.body || ''), n.level === 'error' ? 'error' : 'info', t(n.title)); if (drawerKind === 'notifications') drawDrawer(); });
  on('accounts', (a) => { S.accounts = a; drawRail(); if (S.view.name === 'home' || (S.view.name === 'settings' && SET.section === 'accounts')) render(); });
  on('update', (u) => { S.update = u; drawUpdate(); });
  on('discord', (d) => { const el = $('#discord-state'); if (el) el.textContent = discordText(d); });
  wireFriends();
  on('window:state', ({ maximized }) => { const b = $('#wc-max'); b.replaceChildren(icon(maximized ? 'restore' : 'max')); });
  on('stats-changed', async () => { await refreshInstances(); });
}

function wireGlobal() {
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (a) { e.preventDefault(); const u = a.getAttribute('href'); if (/^https:\/\//i.test(u)) api('app:openExternal', u); return; }
    if (drawerKind && !e.target.closest('#drawer, #btn-downloads, #btn-notify')) closeDrawer();
  });
  document.addEventListener('dragover', (e) => e.preventDefault()); document.addEventListener('drop', (e) => e.preventDefault());
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey; const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (e.key === 'Escape' && drawerKind) closeDrawer();
    if (e.altKey && e.key === 'ArrowLeft') navHistory(-1); if (e.altKey && e.key === 'ArrowRight') navHistory(1);
    if (!mod) return;
    const map = { 1: 'home', 2: 'browse', 3: 'library', 4: 'friends', 5: 'servers', 6: 'performance', ',': 'settings' };
    if (map[e.key]) { e.preventDefault(); go(map[e.key]); }
    else if (e.key.toLowerCase() === 'n' && !typing) { e.preventDefault(); newInstanceDialog(); }
    else if (e.key.toLowerCase() === 'k') { e.preventDefault(); const i = $('#view input[type=search], #view .search input'); if (i) i.focus(); else go('browse'); }
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (S.settings.theme === 'system') applySettings(); });
}

async function init() {
  document.documentElement.classList.add(window.clawd.platform === 'darwin' ? 'mac' : 'not-mac');
  if (window.clawd.platform === 'darwin') document.body.classList.add('mac');
  wireTitlebar(); wireEvents(); wireGlobal();
  const splashStart = Date.now();
  try {
    [S.settings, S.info] = await Promise.all([api('settings:get'), api('app:info')]);
    document.body.classList.toggle('mac', window.clawd.platform === 'darwin');
    $('#app').classList.toggle('mac', window.clawd.platform === 'darwin');
    await applySettings();
    [S.accounts, S.instances, S.running, S.downloads, S.notifications, S.perf, S.friends, S.update] = await Promise.all([api('acct:list'), api('inst:list'), api('game:running'), api('dl:list'), api('app:notifications'), api('perf:info'), api('fr:get'), api('update:get')]);
    $('#nt-dot').hidden = !S.notifications.length;
    S.hist = [S.view]; S.histIdx = 0;
    await render(true);
    updateRunPill(); S.booted = true;
  } catch (e) {
    $('#view').replaceChildren(h('div', { class: 'view-pad' }, h('div', { class: 'empty' }, h('h3', {}, t('Clawd could not start')), h('p', {}, String(e.message || e)))));
  }
  const splash = $('#splash');
  const wait = S.settings && S.settings.startupAnimation === false ? 0 : Math.max(0, 1700 - (Date.now() - splashStart));
  setTimeout(() => { splash.classList.add('out'); setTimeout(() => splash.remove(), 450); }, wait);
  if (S.settings && !S.settings.startupAnimation) splash.remove();
}
document.addEventListener('DOMContentLoaded', init);
