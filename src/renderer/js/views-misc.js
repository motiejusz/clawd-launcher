'use strict';
/* Servers, Performance dashboard, Settings (accounts, appearance, behavior, Java, downloads, Discord). */

/* -------------------------------- servers -------------------------------- */
function latencyBars(ms) {
  const lvl = ms == null ? 0 : ms < 80 ? 4 : ms < 150 ? 3 : ms < 300 ? 2 : 1;
  return h('span', { class: 'lat ' + (lvl <= 1 ? 'bad' : lvl === 2 ? 'mid' : '') }, [1, 2, 3, 4].map((n) => h('i', { class: n <= lvl ? 'on' : '', style: { height: 3 + n * 2.5 + 'px' } })));
}

async function viewServers(root) {
  const wrap = h('div', { class: 'view-pad' });
  root.append(wrap);
  const list = await api('srv:list');
  const joinSel = h('select', { class: 'select', style: { width: '260px' }, 'aria-label': t('Play with instance'), onchange: (e) => (S.joinInstance = e.target.value) }, ...S.instances.map((i) => h('option', { value: i.id, selected: (S.joinInstance || S.instances[0].id) === i.id }, `${i.name} (${instLabel(i)})`)));
  wrap.append(h('div', { class: 'row' }, h('h1', { class: 'grow' }, t('Servers')), S.instances.length ? joinSel : null, h('button', { class: 'btn primary', onclick: addServerDialog }, icon('plus'), t('Add server'))));
  wrap.append(h('p', { class: 'muted', style: { margin: '6px 0 18px' } }, t('Check your servers and join with one click. Clawd starts the instance and connects straight away.')));
  if (!list.length) { wrap.append(emptyState('explorer', t('No servers yet'), t('Add a server address to see its status.'), h('button', { class: 'btn primary', onclick: addServerDialog }, t('Add server')))); return; }
  const col = h('div', { class: 'col' }); wrap.append(col);
  for (const s of list) {
    const status = h('div', { class: 'small muted' }, t('Checking…'));
    const icon_ = h('div', { class: 'srv-icon' }, icon('server'));
    const lat = h('span');
    const join = h('button', { class: 'btn primary', disabled: true, onclick: () => { if (!S.instances.length) return toast(t('Create an instance first.'), 'error'); playInstance(S.joinInstance || S.instances[0].id, { server: s.address }); } }, icon('play'), t('Join'));
    col.append(h('div', { class: 'srv-row' }, icon_, h('div', { class: 'grow' }, h('div', { class: 'row' }, h('b', {}, s.name), h('span', { class: 'muted small' }, s.address)), status), lat, join, iconBtn('trash', t('Remove'), () => guard(async () => { await api('srv:remove', s.id); render(); }))));
    api('srv:ping', s.address).then((r) => {
      if (r.online) { status.replaceChildren(h('div', {}, r.motd.split('\n')[0] || ''), h('div', {}, `${r.players.online}/${r.players.max} ${t('players')}  -  ${r.version || ''}`)); lat.replaceChildren(latencyBars(r.latency), h('span', { class: 'small muted' }, ` ${r.latency ?? '?'} ms`)); if (r.icon) icon_.replaceChildren(h('img', { src: r.icon, class: 'srv-icon', alt: '' })); }
      else { status.textContent = `${t('Offline')}${r.error ? ' (' + r.error + ')' : ''}`; lat.replaceChildren(latencyBars(null)); }
      join.disabled = false;
    }).catch(() => { status.textContent = t('Offline'); join.disabled = false; });
  }
}
function addServerDialog() {
  const st = { name: '', address: '' };
  modal({ title: t('Add server'), body: [h('div', { class: 'field' }, h('label', {}, t('Name')), h('input', { class: 'input', placeholder: 'My server', oninput: (e) => (st.name = e.target.value) })), h('div', { class: 'field' }, h('label', {}, t('Address')), h('input', { class: 'input', placeholder: 'play.example.com or host:25565', oninput: (e) => (st.address = e.target.value) }))],
    actions: [{ label: t('Cancel') }, { label: t('Add'), kind: 'primary', onclick: async (close) => { if (!st.address.trim()) { toast(t('Enter a server address.'), 'error'); return false; } await api('srv:add', st); close(); render(); } }] });
}

/* ------------------------------- performance ------------------------------- */
/** New samples slide in from the right. */
function sparkline(canvas, values, max, color) {
  cancelAnimationFrame(canvas._raf);
  const t0 = performance.now(); const len = motionOn() && values.length > 1 ? 600 : 0;
  const tick = (now) => { const k = len ? Math.min(1, (now - t0) / len) : 1; drawSpark(canvas, values, max, color, 1 - (1 - (1 - k) ** 3)); if (k < 1 && canvas.isConnected) canvas._raf = requestAnimationFrame(tick); };
  tick(t0);
}
function drawSpark(canvas, values, max, color, late) {
  const dpr = devicePixelRatio || 1; const w = canvas.clientWidth || 300; const hh = canvas.clientHeight || 64;
  canvas.width = w * dpr; canvas.height = hh * dpr;
  const c = canvas.getContext('2d'); c.scale(dpr, dpr); c.clearRect(0, 0, w, hh);
  c.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--line'); c.lineWidth = 1; c.beginPath(); for (const y of [0.25, 0.5, 0.75]) { c.moveTo(0, hh * y); c.lineTo(w, hh * y); } c.stroke();
  if (values.length < 2) return;
  const step = w / 59; const pts = values.map((v, i) => [w - (values.length - 1 - i - late) * step, hh - Math.min(1, v / max) * (hh - 4) - 2]);
  c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.strokeStyle = color; c.lineWidth = 2; c.lineJoin = 'round'; c.stroke();
  c.lineTo(pts[pts.length - 1][0], hh); c.lineTo(pts[0][0], hh); c.closePath(); c.fillStyle = color + '22'; c.fill();
}

async function viewPerformance(root) {
  const hw = S.info.hardware; const wrap = h('div', { class: 'view-pad' }); root.append(wrap);
  wrap.append(h('h1', {}, t('Performance')), h('p', { class: 'muted', style: { margin: '6px 0 0' } }, t('Every optimization here is real, measurable and reversible. Clawd never edits system settings.')));
  wrap.append(h('div', { class: 'section-head' }, h('h2', {}, t('Your PC'))), h('div', { class: 'panel' }, h('dl', { class: 'kv' }, h('dt', {}, 'CPU'), h('dd', {}, `${hw.cpu} (${hw.cores} ${t('threads')})`), h('dt', {}, 'GPU'), h('dd', {}, hw.gpu || t('Not detected')), h('dt', {}, 'RAM'), h('dd', {}, `${(hw.totalRamMB / 1024).toFixed(1)} GB`), h('dt', {}, t('System')), h('dd', {}, hw.platform))));

  /* live monitor */
  const cpuC = h('canvas', { class: 'spark' }), ramC = h('canvas', { class: 'spark' }), gcpuC = h('canvas', { class: 'spark' }), gramC = h('canvas', { class: 'spark' });
  const cpuB = h('b', {}, '-'), ramB = h('b', {}, '-'), gcpuB = h('b', {}, '-'), gramB = h('b', {}, '-');
  const fpsB = h('b', {}, '-'), fpsC = h('canvas', { class: 'spark' }), fpsH = [];
  const gameCard = h('div', { class: 'mon-grid', style: { marginTop: '12px' } });
  const cpuH = [], ramH = [], gcpuH = [], gramH = [];
  const push = (arr, v) => { arr.push(v); if (arr.length > 60) arr.shift(); };
  wrap.append(h('div', { class: 'section-head' }, h('h2', {}, t('Live monitor'))), h('div', { class: 'mon-grid' },
    h('div', { class: 'mon' }, h('div', { class: 'row small muted' }, t('System CPU')), cpuB, cpuC), h('div', { class: 'mon' }, h('div', { class: 'row small muted' }, t('System memory')), ramB, ramC)), gameCard);
  const drawGame = () => {
    const running = S.running[0];
    if (!running) { gameCard.replaceChildren(h('p', { class: 'muted small' }, t('Start an instance to see its CPU and memory here.'))); return false; }
    if (!gameCard.querySelector('canvas')) gameCard.replaceChildren(h('div', { class: 'mon' }, h('div', { class: 'small muted' }, `${(instById(running.id) || {}).name || 'Minecraft'}: ${t('CPU')}`), gcpuB, gcpuC), h('div', { class: 'mon' }, h('div', { class: 'small muted' }, `${(instById(running.id) || {}).name || 'Minecraft'}: ${t('memory')}`), gramB, gramC), running.mod && h('div', { class: 'mon' }, h('div', { class: 'small muted' }, `${(instById(running.id) || {}).name || 'Minecraft'}: FPS`), fpsB, fpsC));
    return true;
  };
  drawGame();
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#FE8455';
  const offSys = on('monitor:system', (s) => { push(cpuH, s.cpu); push(ramH, s.ramUsedMB); cpuB.textContent = s.cpu + '%'; ramB.textContent = `${(s.ramUsedMB / 1024).toFixed(1)} / ${(s.ramTotalMB / 1024).toFixed(0)} GB`; sparkline(cpuC, cpuH, 100, accent); sparkline(ramC, ramH, s.ramTotalMB, '#6FCF97'); });
  const offGame = on('monitor:game', (g) => { if (!drawGame()) return; push(gcpuH, g.cpu); push(gramH, g.memMB); gcpuB.textContent = g.cpu + '%'; gramB.textContent = `${fmtBytes(g.memMB * 1048576)} / ${(g.heapMB / 1024).toFixed(1)} GB ${t('heap')}`; sparkline(gcpuC, gcpuH, 100, accent); sparkline(gramC, gramH, g.heapMB * 1.3, '#6FCF97'); });
  const offFps = on('monitor:fps', (f) => { if (!drawGame()) return; push(fpsH, f.fps); fpsB.textContent = f.fps + (f.low ? `  (${t('1% low')} ${f.low})` : ''); sparkline(fpsC, fpsH, Math.max(60, ...fpsH) * 1.15, '#5BC0EB'); });
  S.onLeave = () => { offSys(); offGame(); offFps(); api('perf:unsubscribe'); };
  api('perf:subscribe');
  wrap.append(h('p', { class: 'hint', style: { marginTop: '8px' } }, t('Startup time, memory and CPU are measured for every instance. Frame rate comes from Clawd Settings inside the game, so it appears on Minecraft 1.21.11 with Fabric or Quilt.')));

  /* presets */
  wrap.append(h('div', { class: 'section-head' }, h('h2', {}, t('Presets and recommended memory'))), h('div', { class: 'preset-grid' }, Object.entries(PRESET_INFO).map(([k, p]) => h('div', { class: 'preset', style: { cursor: 'default' } }, h('span', { class: 'preset-icon' }, icon(p.icon)), h('b', {}, t(p.name)), h('span', { class: 'small muted' }, t(p.desc)), k !== 'custom' ? h('span', { class: 'badge accent', style: { alignSelf: 'flex-start', marginTop: '6px' } }, `${t('Suggested')}: ...`) : null))));
  Promise.all(Object.keys(PRESET_INFO).filter((k) => k !== 'custom').map((k) => api('perf:recommend', k, true))).then((vals) => { $$('.preset .badge.accent', wrap).forEach((b, i) => (b.textContent = `${t('Suggested')}: ${(vals[i] / 1024).toFixed(1)} GB`)); });

  /* benchmarks */
  const bench = await api('perf:benchmarks');
  wrap.append(h('div', { class: 'section-head' }, h('h2', {}, t('Preset comparison'))));
  wrap.append(bench.length ? h('div', { class: 'panel' }, h('table', { class: 'table' }, h('thead', {}, h('tr', {}, [t('Preset'), t('Launches'), t('Avg startup'), t('Avg peak RAM'), t('Avg CPU'), t('Avg FPS')].map((c) => h('th', {}, c)))), h('tbody', {}, bench.sort((a, b) => a.avgStartupMs - b.avgStartupMs).map((b) => h('tr', {}, h('td', {}, t((PRESET_INFO[b.preset] || { name: b.preset }).name)), h('td', {}, String(b.runs)), h('td', {}, fmtSecs(b.avgStartupMs)), h('td', {}, b.avgPeakRamMB ? fmtBytes(b.avgPeakRamMB * 1048576) : '-'), h('td', {}, b.avgCpu != null ? b.avgCpu + '%' : '-'), h('td', {}, b.avgFps || '-')))))) : emptyState('clawd', t('No launches measured yet'), t('Play with different presets and Clawd compares startup time, memory and CPU here.')));

  /* instances */
  if (S.instances.length) wrap.append(h('div', { class: 'section-head' }, h('h2', {}, t('Instances'))), h('div', { class: 'col' }, S.instances.map((i) => h('div', { class: 'jump-item' }, instIcon(i), h('div', { class: 'grow' }, h('b', {}, i.name), h('div', { class: 'small muted' }, `${t(PRESET_INFO[i.preset || 'balanced'].name)}  -  ${i.memoryMB ? (i.memoryMB / 1024).toFixed(1) + ' GB' : t('auto memory')}  -  ${(i.installedPerfMods || []).length} ${t('performance mods')}`)), h('button', { class: 'btn sm', onclick: () => go('instance', { id: i.id, tab: 'performance' }) }, t('Tune'))))));
}

/* -------------------------------- settings -------------------------------- */
const SET = { section: 'accounts' };

async function viewSettings(root, params = {}) {
  if (params.section) { SET.section = params.section; delete params.section; } // a starting point, not a lock: later renders keep the tab you chose
  const wrap = h('div', { class: 'view-pad' }); root.append(wrap);
  const sections = [['accounts', 'Accounts'], ['appearance', 'Appearance'], ['launcher', 'Launcher'], ['java', 'Java'], ['downloads', 'Downloads'], ['discord', 'Discord'], ['about', 'Data and about']];
  wrap.append(h('h1', { style: { marginBottom: '16px' } }, t('Settings')), h('div', { class: 'tabs' }, sections.map(([k, l]) => h('button', { class: 'tab' + (SET.section === k ? ' on' : ''), onclick: () => { SET.section = k; render(); } }, t(l)))));
  const body = h('div'); wrap.append(body);
  await ({ accounts: setAccounts, appearance: setAppearance, launcher: setLauncher, java: setJava, downloads: setDownloads, discord: setDiscord, about: setAbout }[SET.section])(body);
}
const save = async (patch, after) => { S.settings = await api('settings:set', patch); await applySettings(); if (after) after(); };
const sRow = (label, desc, ctl, wide) => h('div', { class: 'setting' }, h('div', { class: 'grow' }, h('div', {}, label), desc && h('div', { class: 'desc' }, desc)), h('div', { class: 'ctl', style: wide ? { width: wide } : null }, ctl));

async function setAccounts(body) {
  await refreshAccounts();
  body.append(h('p', { class: 'muted', style: { marginBottom: '18px', maxWidth: '80ch' } }, t('You sign in on Microsoft\'s own page. Clawd never sees your password; it keeps an encrypted token and renews it for you, so you stay signed in.')));
  if (!S.accounts.secureStorage) body.append(h('div', { class: 'problem warn', style: { marginBottom: '14px' } }, icon('alert'), h('div', {}, t('Secure credential storage is not available on this system, so sign-ins are not remembered after you close Clawd. On Linux, install and unlock a keyring such as gnome-keyring or KWallet.'))));
  if (S.accounts.unreadable) body.append(h('div', { class: 'problem warn', style: { marginBottom: '14px' } }, icon('alert'), h('div', {}, t('Saved sign-ins could not be opened, which happens after moving to another computer or user account. Sign in again.'))));
  const a = activeAccount();
  if (!a) body.append(emptyState('clawd', t('No accounts yet'), t('Add the Microsoft account that owns Minecraft: Java Edition.'), h('button', { class: 'btn primary lg', onclick: () => signInDialog() }, icon('user'), t('Sign in with Microsoft'))));
  else {
    const change = (fn) => guard(async () => { const r = await fn(); if (r) { S.accounts = r; render(); } return r; });
    const slim = S.skinModel ? S.skinModel === 'slim' : a.skinVariant === 'SLIM';
    body.append(h('div', { class: 'acct-page' },
      h('div', { class: 'acct-stage' }, skinStage(a, 400), h('h2', {}, a.name), h('span', { class: 'small muted' }, t('Drag to turn, click to wave'))),
      h('div', { class: 'col', style: { gap: '24px', minWidth: 0 } },
        h('section', {}, h('h3', {}, t('Accounts')), h('div', { class: 'acct-list', role: 'radiogroup', 'aria-label': t('Accounts') }, S.accounts.accounts.map(accountRow), addAccountRow())),
        h('section', {}, h('h3', {}, t('Skin')), h('div', { class: 'row wrap' },
          h('div', { class: 'seg' }, [['classic', 'Wide arms'], ['slim', 'Slim arms']].map(([k, l]) => h('button', { class: (k === 'slim') === slim ? 'on' : '', onclick: () => { S.skinModel = k; render(); } }, t(l)))),
          h('button', { class: 'btn', onclick: async () => { if (await change(() => api('acct:uploadSkin', a.id, slim ? 'slim' : 'classic'))) { S.skinModel = null; toast(t('Skin updated'), 'ok'); } } }, icon('upload'), t('Upload skin')),
          iconBtn('refresh', t('Refresh'), () => change(() => api('acct:refresh', a.id))))),
        a.capes.length ? h('section', {}, h('h3', {}, t('Cape')), h('div', { class: 'capes' },
          h('button', { class: 'cape' + (a.capes.some((c) => c.active) ? '' : ' on'), onclick: () => change(() => api('acct:cape', a.id, null)) }, h('span', { class: 'cape-none' }, icon('x')), t('None')),
          a.capes.map((c) => h('button', { class: 'cape' + (c.active ? ' on' : ''), onclick: () => change(() => api('acct:cape', a.id, c.id)) }, capeThumb(c.url), c.alias)))) : null)));
  }
  body.append(h('details', { class: 'advanced' }, h('summary', {}, t('Advanced')), h('div', { class: 'panel' }, sRow(t('Custom application ID'), t('Only for your own Azure application that Mojang has approved for Minecraft. Leave empty to use the standard sign-in.'), h('input', { class: 'input', value: S.settings.msClientId || '', placeholder: '00000000-0000-0000-0000-000000000000', onchange: (e) => { const v = e.target.value.trim(); if (v && !/^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v)) { toast(t('That is not a valid application ID.'), 'error'); e.target.value = S.settings.msClientId || ''; return; } save({ msClientId: v }); } }), '340px'))));
}

/** A small launcher in the theme's colours. */
const themePic = ([a, bg, p, tx]) => h('span', { class: 'theme-pic', style: { background: bg } }, h('span', { style: { background: p } }), h('span', { class: 'tp' }, h('i', { style: { background: tx, width: '70%' } }), h('i', { style: { background: blend(p, tx, 0.45), width: '45%' } }), h('i', { style: { background: a } })));
async function setAppearance(body) {
  const s = S.settings; const now = [...themeColors(s)]; const own = (c) => { applySettings.look = null; return save({ theme: 'custom', colors: c }, render); };
  const themes = [...Object.entries(THEMES), ['system', { name: 'Like Windows', c: THEMES[nightNow() ? 'dark' : 'light'].c }]]; if (s.colors) themes.push(['custom', { name: 'Your own', c: s.colors }]);
  body.append(h('h2', {}, t('Theme')), h('div', { class: 'themes', role: 'radiogroup', 'aria-label': t('Theme'), style: { margin: '12px 0 30px' } }, themes.map(([k, x]) => h('button', { class: 'theme' + (s.theme === k ? ' on' : ''), role: 'radio', 'aria-checked': String(s.theme === k), 'data-theme-id': k, onclick: () => save({ theme: k }, render) }, themePic(x.c), h('b', {}, t(x.name))))));
  const wells = COLOR_NAMES.map((name, n) => {
    const live = (v) => { now[n] = v.toUpperCase(); text.value = now[n]; well.value = now[n]; paintTheme(now); };
    const well = h('input', { type: 'color', value: now[n], 'aria-label': t(name), oninput: (e) => live(e.target.value), onchange: () => own(now) });
    const text = h('input', { class: 'input', value: now[n], maxlength: 7, 'aria-label': `${t(name)} (hex)`, onchange: (e) => { const v = '#' + e.target.value.trim().replace(/^#/, ''); if (!isHex(v)) { e.target.value = now[n]; return toast(t('Write a colour like #FE8455.'), 'error'); } live(v); own(now); } });
    return h('div', { class: 'well' }, h('span', { class: 'label' }, t(name)), well, text);
  });
  body.append(h('div', { class: 'section-head' }, h('h2', { class: 'grow' }, t('Make your own')),
    h('button', { class: 'btn sm', onclick: () => own(randomTheme()) }, icon('refresh'), t('Surprise me')),
    h('button', { class: 'btn sm', onclick: () => navigator.clipboard.writeText(themeCode(now)).then(() => toast(t('Theme code copied. Send it to a friend.'), 'ok')) }, icon('copy'), t('Copy code')),
    h('button', { class: 'btn sm', onclick: pasteTheme }, icon('download'), t('Use a code'))),
  h('div', { class: 'panel', style: { marginBottom: '30px' } }, h('div', { class: 'wells' }, wells), h('p', { class: 'hint', style: { marginTop: '14px' } }, t('Text is made lighter or darker by itself when it would be hard to read. The menu in the game uses the same colours.'))));
  body.append(h('div', { class: 'panel' },
    sRow(t('Logo'), t('Shown in the title bar, at startup and on the taskbar.'), h('div', { class: 'picker' }, Object.keys(CLAWDS).map((id) => h('button', { class: 'pick' + ((s.logo || 'clawd') === id ? ' on' : ''), 'aria-label': id, 'aria-pressed': String((s.logo || 'clawd') === id), onclick: () => save({ logo: id }, render) }, h('img', { src: logoSrc(id), alt: '', class: smooth(id).trim() })))), '390px'),
    sRow(t('Background image'), t('Behind the whole launcher, softened so text stays readable.'), h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: () => guard(async () => { if (await api('settings:pickBackground')) { await save({}, render); } }) }, t('Choose…')), s.background && h('button', { class: 'btn sm ghost', onclick: () => guard(async () => { await api('settings:clearBackground'); await save({}, render); }) }, t('Remove')))),
    sRow(t('Animations'), t('Moving Clawd, transitions and the 3D skin. They pause by themselves while you play.'), toggle(s.motion !== false, (v) => save({ motion: v }, render))),
    sRow(t('Animated startup screen'), null, toggle(s.startupAnimation, (v) => save({ startupAnimation: v }))),
    sRow(t('Sound effects'), t('Small sounds for play and completed installs.'), toggle(s.sounds, (v) => { save({ sounds: v }); if (v) blip(660); })),
    sRow(t('Language'), null, h('select', { class: 'select', onchange: (e) => save({ language: e.target.value }, render) }, Object.entries(LANGS).map(([k, l]) => h('option', { value: k, selected: s.language === k }, l.name))))));
}

function pasteTheme() {
  let v = ''; modal({ title: t('Use a theme code'), body: h('div', { class: 'field' }, h('label', {}, t('Theme code')), h('input', { class: 'input', placeholder: 'CLAWD-FE8455-1A181B-252227-F7F1E8', oninput: (e) => (v = e.target.value) })),
    actions: [{ label: t('Cancel') }, { label: t('Use it'), kind: 'primary', onclick: async (close) => { const c = readThemeCode(v); if (!c) { toast(t('That is not a theme code.'), 'error'); return false; } close(); await save({ theme: 'custom', colors: c }, render); } }] });
}

async function setLauncher(body) {
  const s = S.settings;
  body.append(h('div', { class: 'panel' },
    sRow(t('Update by itself'), t('New versions download quietly and install when you close Clawd. The button next to Play installs them right away.'), toggle(s.autoUpdate, (v) => save({ autoUpdate: v }))),
    sRow(t('When the game starts'), null, h('select', { class: 'select', onchange: (e) => save({ onLaunch: e.target.value }) }, [['keep', 'Keep launcher open'], ['minimize', 'Minimize launcher'], ['close', 'Hide to tray']].map(([k, l]) => h('option', { value: k, selected: s.onLaunch === k }, t(l))))),
    sRow(t('Reopen when the game closes'), null, toggle(s.reopenOnExit, (v) => save({ reopenOnExit: v }))),
    sRow(t('Default performance preset'), t('Used for new instances.'), h('select', { class: 'select', onchange: (e) => save({ defaultPreset: e.target.value }) }, Object.entries(PRESET_INFO).map(([k, p]) => h('option', { value: k, selected: s.defaultPreset === k }, t(p.name))))),
    sRow(t('Install performance mods automatically'), t('Sodium, Lithium, FerriteCore and friends, chosen by each instance\'s preset.'), toggle(s.autoPerfMods, (v) => save({ autoPerfMods: v }))),
    sRow(t('Clawd Settings in game'), t('HUD, item physics, zoom and friends chat with Right Shift. Added to instances on Minecraft 1.21.11 with Fabric or Quilt.'), toggle(s.clawdMod, (v) => save({ clawdMod: v }))),
    sRow(t('Back up worlds before launch'), null, toggle(s.autoBackupWorlds, (v) => save({ autoBackupWorlds: v })))));
  body.append(h('div', { class: 'section-head' }, h('h2', {}, t('Keyboard shortcuts'))), h('div', { class: 'panel' }, h('dl', { class: 'kv' }, [['1 … 9', 'Choose an instance on Home'], ['Enter', 'Play the chosen instance'], ['Ctrl/Cmd + 1 … 6', 'Home, Browse, Library, Friends, Servers, Performance'], ['Ctrl/Cmd + ,', 'Settings'], ['Ctrl/Cmd + N', 'New instance'], ['Ctrl/Cmd + K', 'Focus search'], ['Alt + ← / →', 'Back and forward'], ['Esc', 'Close dialog']].flatMap(([k, d]) => [h('dt', {}, h('kbd', {}, k)), h('dd', {}, t(d))]))));
}

async function setJava(body) {
  const s = S.settings; const list = h('div', { class: 'col' });
  body.append(h('div', { class: 'panel' },
    sRow(t('Manage Java automatically'), t('Clawd downloads the exact Java each Minecraft version needs (Eclipse Temurin) and keeps it separate from your system.'), toggle(s.autoJava, (v) => save({ autoJava: v }))),
    sRow(t('Custom Java for all instances'), t('Optional. Point to java or javaw. Instances can override this.'), h('input', { class: 'input', value: s.javaPath, placeholder: t('Automatic'), onchange: (e) => save({ javaPath: e.target.value.trim() }) }), '340px')));
  body.append(h('div', { class: 'section-head' }, h('h2', { class: 'grow' }, t('Detected runtimes')), ...[8, 17, 21, 25].map((m) => h('button', { class: 'btn sm', onclick: () => guard(async () => { toast(`${t('Installing Java')} ${m}…`, 'info'); await api('java:install', m); toast(`Java ${m} ${t('is ready')}`, 'ok'); render(); }) }, `${t('Install')} ${m}`))), list);
  const js = await api('java:list');
  list.replaceChildren(...(js.length ? js.map((j) => h('div', { class: 'jump-item' }, icon('cpu'), h('div', { class: 'grow' }, h('b', {}, `Java ${j.major}`), h('div', { class: 'small muted ellipsis' }, j.path)), h('span', { class: 'badge ' + (j.managed ? 'accent' : '') }, j.managed ? t('Managed by Clawd') : t('System')))) : [h('p', { class: 'muted' }, t('No Java found yet. It is installed automatically on first launch.'))]));
}

async function setDownloads(body) {
  const s = S.settings; const lbl = h('b', {}, s.downloadLimitKBps ? `${(s.downloadLimitKBps / 1024).toFixed(1)} MB/s` : t('Unlimited'));
  body.append(h('div', { class: 'panel' }, sRow(t('Download speed limit'), t('Applies to game files, Java, mods and modpacks.'), h('div', { class: 'row', style: { width: '100%' } }, h('input', { type: 'range', min: 0, max: 20480, step: 256, value: s.downloadLimitKBps, oninput: (e) => { lbl.textContent = +e.target.value ? `${(e.target.value / 1024).toFixed(1)} MB/s` : t('Unlimited'); }, onchange: (e) => save({ downloadLimitKBps: +e.target.value }) }), lbl), '380px')));
  body.append(h('p', { class: 'hint', style: { marginTop: '10px' } }, t('Game files, Java and mods are checked against their published checksum. A damaged file is rejected and downloaded again.')));
}

const discordText = (st) => (st.problem ? t(st.problem) : st.connected ? t('Connected to Discord.') : !st.enabled ? t('Off') : st.hasClientId ? t('Waiting for Discord to be running…') : t('Add an application ID below to turn this on.'));
/** What friends see, drawn from the same settings. */
function discordPreview(d) {
  return h('div', { class: 'dc', 'aria-label': t('Preview') }, h('img', { src: CLAWDS.clawd, alt: '' }), h('div', {}, h('b', {}, 'Clawd Launcher'), h('span', {}, d.showServer ? 'donutsmp.net' : 'Playing multiplayer'), h('span', {}, d.customStatus || S.info.madeBy), d.showTime && h('small', {}, '42:07')));
}
async function setDiscord(body) {
  const d = S.settings.discord; const st = await api('discord:status');
  const upd = (patch) => save({ discord: patch }, render);
  body.append(h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 360px', gap: '28px', alignItems: 'start' } },
    h('div', { class: 'panel' },
      sRow(t('Show Clawd on Discord'), h('span', { id: 'discord-state' }, discordText(st)), toggle(d.enabled, (v) => upd({ enabled: v }))),
      sRow(t('Show server address'), t('For example donutsmp.net. Home addresses and number addresses are never shown.'), toggle(d.showServer, (v) => upd({ showServer: v }))),
      sRow(t('Show elapsed time'), null, toggle(d.showTime, (v) => upd({ showTime: v })))),
    h('div', {}, h('span', { class: 'label', style: { display: 'block', marginBottom: '8px' } }, t('While you play')), discordPreview(d))));
  body.append(h('details', { class: 'advanced', open: S.dcOpen, ontoggle: (e) => (S.dcOpen = e.target.open) }, h('summary', {}, t('Advanced')), h('div', { class: 'panel' },
    sRow(t('Second line'), t('Shown under the server or "Idling".'), h('input', { class: 'input', value: d.customStatus, placeholder: S.info.madeBy, maxlength: 60, onchange: (e) => upd({ customStatus: e.target.value }) }), '300px'),
    sRow(t('Show Minecraft version'), t('When someone points at the logo.'), toggle(d.showVersion, (v) => upd({ showVersion: v }))),
    sRow(t('Show instance name'), t('When someone points at the logo.'), toggle(d.showInstance, (v) => upd({ showInstance: v }))),
    sRow(t('Show buttons'), t('Add up to two links to your presence.'), toggle(d.buttons, (v) => upd({ buttons: v }))),
    sRow(t('Website URL'), null, h('input', { class: 'input', value: d.websiteUrl, placeholder: 'https://', onchange: (e) => upd({ websiteUrl: e.target.value.trim() }) }), '300px'),
    sRow(t('Discord invite URL'), null, h('input', { class: 'input', value: d.discordUrl, placeholder: 'https://discord.gg/…', onchange: (e) => upd({ discordUrl: e.target.value.trim() }) }), '300px'),
    sRow(t('Discord application ID'), null, h('input', { class: 'input', value: d.clientId, placeholder: '123456789012345678', inputmode: 'numeric', onchange: (e) => upd({ clientId: e.target.value.replace(/\D/g, '') }) }), '300px'))));
}

async function setAbout(body) {
  const info = S.info;
  body.append(h('div', { class: 'panel' }, h('div', { class: 'row', style: { gap: '18px' } }, mascot(96, S.settings.logo), h('div', { class: 'grow' }, h('h2', {}, 'Clawd Launcher'), h('p', { class: 'muted' }, `${t('Version')} ${info.version}  -  Electron ${info.electron}`), h('p', { class: 'muted small' }, t('More frames. Less friction.'))), info.canUpdate && h('button', { class: 'btn', onclick: () => guard(async () => { const r = await api('update:check'); if (r.state === 'none') toast(t('You are up to date'), 'ok'); else go('home'); }) }, icon('refresh'), t('Check for updates')))));
  body.append(h('div', { class: 'section-head' }, h('h2', {}, t('Data'))), h('div', { class: 'panel' },
    sRow(t('Launcher data folder'), info.base, h('button', { class: 'btn sm', onclick: () => api('app:openBase') }, icon('folder'), t('Open'))),
    sRow(t('Reset settings'), t('Restores all launcher settings to defaults. Instances, worlds and accounts are kept.'), h('button', { class: 'btn sm danger', onclick: async () => { if (await confirmBox(t('Reset all settings?'), t('Instances, worlds and accounts are not touched.'), t('Reset'))) guard(async () => { S.settings = await api('settings:reset'); await applySettings(); render(); toast(t('Settings reset'), 'ok'); }); } }, t('Reset')))));
  body.append(h('p', { class: 'hint', style: { marginTop: '16px' } }, t('Clawd Launcher is not an official Minecraft product and is not approved by or associated with Mojang or Microsoft. Mods and packs come from Modrinth and belong to their authors under their own licenses. Fonts: Onest and Jersey 15 (SIL OFL). Skin viewer: skinview3d (MIT).')));
}
