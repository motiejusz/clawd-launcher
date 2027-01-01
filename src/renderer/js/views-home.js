'use strict';
/* Home dashboard + shared instance widgets (play, launch status, new-instance dialog). */

/** An instance picture is the player's own image (data URL) or Clawd on a coloured tile: "clawd:<picture>:<colour>". */
const TILES = ['#F6DDB8', '#A9C29A', '#9CC3D5', '#BBAFD8', '#EBB9B3', '#F3D37E', '#9FD3C4', '#4A444D'];
function instTile(inst) {
  if (/^data:image\//.test(inst.icon || '')) return null;
  const m = /^clawd:(clawd|explorer):(\d)$/.exec(inst.icon || '');
  const n = [...String(inst.id)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  return m ? { who: m[1], c: Number(m[2]) % TILES.length } : { who: n % 3 ? 'clawd' : 'explorer', c: (n >>> 3) % TILES.length };
}
const tileImg = (x) => h('img', { class: 'logo' + (x.who === 'explorer' ? ' smooth' : ''), src: CLAWDS[x.who], alt: '' });
function instIcon(inst, cls = 'inst-icon') {
  const x = instTile(inst);
  return x ? h('div', { class: cls, style: { background: TILES[x.c] } }, tileImg(x)) : h('div', { class: cls }, h('img', { src: inst.icon, alt: '' }));
}

async function playInstance(id, opts) {
  if (isRunning(id)) return;
  if (!activeAccount() || activeAccount().needsSignIn) {
    if (await signInDialog()) playInstance(id, opts);
    return;
  }
  S.homeInstance = id; // Home follows what you are playing
  S.launch[id] = { stage: 'preparing', message: t('Getting ready') };
  rerenderLaunch();
  try { await api('game:launch', id, opts || {}); } catch (e) { delete S.launch[id]; rerenderLaunch(); fail(e); }
}

function launchStatusEl(id) {
  const st = S.launch[id];
  if (!st || st.stage === 'running' || st.stage === 'closed') return null;
  const pct = st.total ? Math.min(100, Math.round((st.current / st.total) * 100)) : null;
  const txt = t(st.message || '') + (st.total ? `  ${st.current} / ${st.total}` : '');
  return h('div', { class: 'launch-status', 'data-launch': id }, h('div', { class: 'row small muted' }, h('span', { class: 'grow' }, txt)), bar('launch' + id, pct));
}
function rerenderLaunch() {
  $$('[data-launch-slot]').forEach((slot) => { const id = slot.dataset.launchSlot; const now = $('.launch-status', slot), next = launchStatusEl(id); if (now && next) { $('.grow', now).textContent = $('.grow', next).textContent; $('.bar', now).replaceWith($('.bar', next)); } else slot.replaceChildren(next); });
  updateRunPill();
  document.documentElement.classList.toggle('launching', Object.values(S.launch).some((x) => !['running', 'closed', 'crashed', 'error'].includes(x.stage)));
  $$('[data-play]').forEach((b) => refreshPlayBtn(b));
}
function refreshPlayBtn(b) {
  const id = b.dataset.play; const running = isRunning(id); const busy = !!S.launch[id] && !running && !['closed', 'crashed', 'running', 'error'].includes(S.launch[id].stage);
  b.classList.toggle('stop', running); b.disabled = busy;
  b.replaceChildren(icon(running ? 'stop' : 'play'), document.createTextNode(running ? t('Stop') : busy ? t('Starting…') : t('Play')));
}

function playButton(id, cls = 'play-btn') {
  const b = h('button', { class: cls, 'data-play': id, onclick: () => (isRunning(id) ? api('game:stop', id) : playInstance(id)) });
  refreshPlayBtn(b);
  return b;
}

/** Next to Play, only while there is a newer Clawd. Pressing it updates and restarts. */
function updateSlot() { const el = h('div', { class: 'update-slot' }); drawUpdate(el); return el; }
function drawUpdate(el = $('.update-slot')) {
  if (!el) return;
  const u = S.update || { state: 'none' }; if (u.state === 'none') return el.replaceChildren();
  const busy = u.state !== 'available';
  let b = el.firstChild; if (!b) { b = h('button', { class: 'update-btn', onclick: () => guard(() => api('update:install')) }, h('i'), h('span', { role: 'status' })); el.append(b); }
  b.disabled = busy; b.title = u.version ? `Clawd Launcher ${u.version}` : ''; b.firstChild.style.transform = `scaleX(${busy ? u.percent / 100 : 0})`;
  b.lastChild.replaceChildren(icon('download'), u.state === 'restarting' ? t('Restarting…') : busy ? `${t('Updating')} ${u.percent}%` : t('New Version Available'));
}

/* ------------------------------ new instance ------------------------------ */
async function newInstanceDialog(preset = {}) {
  let mc;
  try { mc = await api('mc:versions'); } catch (e) { toast(t('Could not load Minecraft versions. Check your connection.'), 'error'); return; }
  const st = { name: '', version: preset.mcVersion || mc.latest.release, loader: preset.loader || 'fabric', loaderVersion: '', snapshots: false, preset: S.settings.defaultPreset };
  const name = h('input', { class: 'input', placeholder: t('My survival world'), maxlength: 60, oninput: (e) => (st.name = e.target.value) });
  const verSel = h('select', { class: 'select', onchange: (e) => { st.version = e.target.value; loadLoaders(); } });
  const loaderSeg = h('div', { class: 'seg' });
  const lvSel = h('select', { class: 'select', onchange: (e) => (st.loaderVersion = e.target.value) });
  const note = h('div', { class: 'hint' });
  const fillVersions = () => {
    const list = mc.versions.filter((v) => st.snapshots || v.type === 'release');
    verSel.replaceChildren(...list.map((v) => h('option', { value: v.id, selected: v.id === st.version }, v.id + (v.id === mc.latest.release ? ' (latest)' : ''))));
    if (!list.find((v) => v.id === st.version)) st.version = list[0].id;
    verSel.value = st.version;
  };
  const drawLoaders = () => loaderSeg.replaceChildren(...['vanilla', 'fabric', 'quilt', 'forge', 'neoforge'].map((l) => h('button', { class: st.loader === l ? 'on' : '', onclick: () => { st.loader = l; drawLoaders(); loadLoaders(); } }, LOADER_NAMES[l])));
  async function loadLoaders() {
    lvSel.replaceChildren(h('option', {}, t('Latest stable')));
    st.loaderVersion = '';
    lvSel.disabled = st.loader === 'vanilla';
    note.textContent = st.loader === 'forge' || st.loader === 'neoforge' ? t('Forge and NeoForge run their installer the first time you play. This can take a few minutes.') : '';
    if (st.loader === 'vanilla') return;
    try {
      const list = await api('loader:versions', st.loader, st.version);
      if (!list.length) { lvSel.replaceChildren(h('option', { value: '' }, t('No build for this Minecraft version'))); return; }
      lvSel.replaceChildren(h('option', { value: '' }, t('Latest stable')), ...list.map((l) => h('option', { value: l.version }, l.version + (l.stable ? '' : ' (beta)'))));
    } catch { lvSel.replaceChildren(h('option', { value: '' }, t('Offline: will use latest stable'))); }
  }
  fillVersions(); drawLoaders(); loadLoaders();
  const presetSel = h('select', { class: 'select', onchange: (e) => (st.preset = e.target.value) }, ...Object.keys(PRESET_INFO).map((k) => h('option', { value: k, selected: k === st.preset }, t(PRESET_INFO[k].name))));
  modal({
    title: t('New instance'),
    body: [
      h('div', { class: 'field' }, h('label', {}, t('Name')), name),
      h('div', { class: 'field' }, h('label', {}, t('Minecraft version')), verSel, h('label', { class: 'row small muted', style: { marginTop: '4px' } }, h('input', { type: 'checkbox', class: 'cb', onchange: (e) => { st.snapshots = e.target.checked; fillVersions(); loadLoaders(); } }), t('Show snapshots and betas'))),
      h('div', { class: 'field' }, h('label', {}, t('Mod loader')), loaderSeg),
      h('div', { class: 'field' }, h('label', {}, t('Loader version')), lvSel, note),
      h('div', { class: 'field' }, h('label', {}, t('Performance preset')), presetSel),
    ],
    actions: [{ label: t('Cancel') }, { label: t('Create'), kind: 'primary', onclick: async (close) => {
      if (!st.name.trim()) { name.focus(); toast(t('Give the instance a name.'), 'error'); return false; }
      const inst = await api('inst:create', { name: st.name, mcVersion: st.version, loader: st.loader, loaderVersion: st.loaderVersion || null, preset: st.preset });
      await refreshInstances(); close(); toast(`${inst.name} ${t('created')}`, 'ok'); go('instance', { id: inst.id });
    } }],
  });
  setTimeout(() => name.focus(), 30);
}

const PRESET_INFO = {
  maximum_fps: { icon: 'bolt', name: 'Maximum FPS', desc: 'Every safe optimization: all performance mods, short GC pauses, low render distance.' },
  competitive: { icon: 'trophy', name: 'Competitive', desc: 'Smooth, steady frame times: fixed heap and tight garbage collection, no visual popping.' },
  balanced: { icon: 'gauge', name: 'Balanced', desc: 'Good speed with normal visuals. The default for most PCs.' },
  quality: { icon: 'gem', name: 'Quality', desc: 'Higher render distance and more memory; keeps the core speed mods.' },
  low_end: { icon: 'leaf', name: 'Low-End PC', desc: 'Small memory footprint, low draw distance and the lightest garbage collector.' },
  custom: { icon: 'sliders', name: 'Custom', desc: 'Clawd changes nothing. Your own RAM, JVM arguments and mods.' },
};

/* -------------------------------- sign-in -------------------------------- */
const AUTH_STEPS = { microsoft: 'Checking with Microsoft…', xbox: 'Connecting to Xbox Live…', minecraft: 'Connecting to Minecraft…', profile: 'Loading your player profile…' };
/** Links a Microsoft account. Resolves true once an account is signed in, false if the player closes the dialog. */
function signInDialog() {
  if (S.signIn) return S.signIn;
  let m, run = 0, timer = null, ok = false;
  const body = h('div', { class: 'signin' });
  const show = (...kids) => { clearInterval(timer); body.replaceChildren(...kids); };
  const offStep = on('auth:step', (s) => { const el = $('.signin-status', body); if (el) el.replaceChildren(h('span', { class: 'pulse' }), t(AUTH_STEPS[s] || '')); });
  const waiting = (text) => h('div', { class: 'signin-status muted', role: 'status' }, h('span', { class: 'pulse' }), text);
  const alt = (label, fn) => h('button', { class: 'btn ghost sm', onclick: fn }, label);
  const success = (r) => { ok = true; S.accounts = r; toast(`${t('Signed in as')} ${r.account.name}`, 'ok'); m.close(); render(); };
  const problem = (e, retry) => show(mascot(96, 'explorer'), h('h3', {}, t('Sign-in did not finish')), h('p', { class: 'muted' }, t(e.message)), h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: retry }, t('Try again')), retry === useCode ? alt(t('Use a sign-in window'), useWindow) : alt(t('Use my browser'), useCode)));

  async function useCode() {
    const mine = ++run;
    show(mascot(96), waiting(t('Getting a sign-in code…')));
    try {
      const c = await api('acct:startCode');
      if (mine !== run) return;
      const left = h('span', { class: 'small faint' });
      const tick = () => { const s = Math.max(0, Math.round((c.expiresAt - Date.now()) / 1000)); left.textContent = `${t('Code is valid for')} ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
      show(mascot(96), h('p', { class: 'muted' }, t('Approve the sign-in on Microsoft\'s page. If it asks for a code, paste this one.')),
        h('button', { class: 'code', title: t('Copy code'), onclick: () => navigator.clipboard.writeText(c.userCode).then(() => toast(t('Copied'), 'ok')) }, c.userCode),
        h('button', { class: 'btn primary lg', onclick: async () => { try { await navigator.clipboard.writeText(c.userCode); } catch {} api('app:openExternal', c.url); } }, icon('ext'), t('Copy code and open Microsoft')),
        waiting(t('Waiting for you to approve…')), left, alt(t('Use a sign-in window instead'), useWindow));
      tick(); timer = setInterval(tick, 1000);
      const r = await api('acct:waitCode', c.attempt);
      if (mine === run) success(r);
    } catch (e) { if (mine === run && e.code !== 'CANCELLED') problem(e, useCode); }
  }
  async function useWindow() {
    const mine = ++run;
    show(mascot(96), h('p', { class: 'muted' }, t('Finish signing in in the Microsoft window.')), waiting(t('Waiting for the sign-in window…')), alt(t('Use my browser instead'), useCode));
    try { const r = await api('acct:window'); if (mine === run) success(r); } catch (e) { if (mine !== run) return; if (e.code === 'CANCELLED') useCode(); else problem(e, useWindow); }
  }
  S.signIn = new Promise((resolve) => { m = modal({ title: t('Sign in with Microsoft'), body, onClose: () => { run++; clearInterval(timer); offStep(); S.signIn = null; if (!ok) api('acct:cancel'); resolve(ok); } }); });
  useCode();
  return S.signIn;
}

/* -------------------------------- home view -------------------------------- */
async function viewHome(root) {
  const acct = activeAccount();
  const sel = () => instById(S.homeInstance) || S.instances[0] || null;
  if (!S.homeInstance && S.instances[0]) S.homeInstance = S.instances[0].id;
  const wd = S.settings.widgets;

  const totalMs = S.instances.reduce((a, i) => a + (i.playtimeMs || 0), 0);
  const sessions = S.instances.reduce((a, i) => a + (i.sessions || 0), 0);
  const most = [...S.instances].sort((a, b) => (b.playtimeMs || 0) - (a.playtimeMs || 0))[0];

  /* hero */
  const hero = h('section', { class: 'hero' });
  const inst = sel();
  if (inst) {
    const instSel = h('select', { class: 'select', 'aria-label': t('Instance'), onchange: (e) => { S.homeInstance = e.target.value; render(); } }, ...S.instances.map((i) => h('option', { value: i.id, selected: i.id === inst.id }, `${i.name}  -  ${instLabel(i)}`)));
    hero.append(
      h('div', {},
        h('h1', {}, acct ? `${t('Welcome back')}, ${acct.name}` : t('Welcome to Clawd')),
        h('p', { class: 'muted' }, t('More frames. Less friction.')),
        h('div', { class: 'play-row' }, playButton(inst.id), updateSlot(), h('div', { class: 'hero-sel' }, h('span', { class: 'label' }, t('Instance')), instSel)),
        h('div', { 'data-launch-slot': inst.id }, launchStatusEl(inst.id))),
      heroClawd());
  } else {
    hero.append(
      h('div', {}, h('h1', {}, acct ? `${t('Welcome back')}, ${acct.name}` : t('Welcome to Clawd')), h('p', { class: 'muted' }, t('Create your first instance to start playing. Clawd installs Java, the game and performance mods for you.')),
        h('div', { class: 'play-row' }, h('button', { class: 'play-btn', onclick: () => newInstanceDialog() }, icon('plus', 'line'), t('New instance')), updateSlot(), !acct && h('button', { class: 'btn lg', onclick: () => signInDialog() }, t('Sign in with Microsoft')))),
      heroClawd());
  }
  root.append(h('div', { class: 'home-main' }, hero));

  const main = $('.home-main', root);
  /* stats */
  if (wd.stats) main.append(h('div', { class: 'section-head' }, h('h2', {}, t('Playtime'))), h('div', { class: 'stat-grid' },
    h('div', { class: 'stat' }, h('b', { 'data-count': totalMs, 'data-fmt': 'dur' }, fmtDur(totalMs)), h('span', {}, t('Total playtime'))),
    h('div', { class: 'stat' }, h('b', { 'data-count': sessions }, String(sessions)), h('span', {}, t('Sessions'))),
    h('div', { class: 'stat' }, h('b', { class: 'ellipsis' }, most && most.playtimeMs ? most.name : '-'), h('span', {}, t('Most played'))),
    h('div', { class: 'stat' }, h('b', { 'data-count': S.instances.length }, String(S.instances.length)), h('span', {}, t('Instances')))));

  /* jump in + library */
  const recent = S.instances.filter((i) => i.lastPlayed).slice(0, 4);
  if (recent.length) main.append(h('div', { class: 'section-head' }, h('h2', {}, t('Jump in'))), h('div', { class: 'jump' }, recent.map((i) => h('div', { class: 'jump-item' }, instIcon(i), h('div', { class: 'grow' }, h('b', { class: 'ellipsis', style: { display: 'block' } }, i.name), h('span', { class: 'muted small' }, `${instLabel(i)} - ${ago(i.lastPlayed)}`), h('div', { 'data-launch-slot': i.id }, launchStatusEl(i.id))), playButton(i.id, 'btn primary sm')))));
  main.append(h('div', { class: 'section-head' }, h('h2', { class: 'grow' }, t('Library')),
    h('button', { class: 'btn ghost sm', onclick: customizeDialog }, icon('settings'), t('Customize')),
    h('button', { class: 'btn sm', onclick: importInstance }, icon('upload'), t('Import')),
    h('button', { class: 'btn sm', onclick: () => newInstanceDialog() }, icon('plus'), t('New instance'))));
  main.append(S.instances.length ? h('div', { class: 'inst-grid' }, S.instances.map(instanceCard)) : emptyInstances());

  /* side column */
  const side = h('aside', { class: 'home-side' });
  side.append(accountBox());
  if (wd.servers) side.append(serversWidget());
  if (wd.news) side.append(newsWidget());
  root.append(side);
}

const importInstance = () => guard(async () => { const i = await api('inst:import'); if (i) { await refreshInstances(); toast(`${i.name} ${t('imported')}`, 'ok'); render(); } });
function emptyInstances() {
  return emptyState('explorer', t('No instances yet'), t('An instance is a separate copy of Minecraft with its own mods, worlds and settings.'), h('button', { class: 'btn primary', onclick: () => newInstanceDialog() }, icon('plus'), t('Create your first instance')), h('button', { class: 'btn', onclick: importInstance }, icon('upload'), t('Import')));
}

function instanceCard(i) {
  const card = h('div', { class: 'inst-card', tabindex: 0, role: 'button', onclick: () => go('instance', { id: i.id }), onkeydown: (e) => { if (e.key === 'Enter') go('instance', { id: i.id }); }, oncontextmenu: (e) => { e.preventDefault(); instanceMenu(e.clientX, e.clientY, i); } },
    instIcon(i), h('div', {}, h('b', { class: 'ellipsis', style: { display: 'block' } }, i.name), h('span', { class: 'muted small' }, instLabel(i))),
    h('button', { class: 'play-mini', 'aria-label': t('Play'), onclick: (e) => { e.stopPropagation(); playInstance(i.id); } }, icon('play')));
  return card;
}
function instanceMenu(x, y, i) {
  contextMenu(x, y, [
    { label: t('Play'), icon: 'play', onclick: () => playInstance(i.id) },
    { label: t('Open'), icon: 'box', onclick: () => go('instance', { id: i.id }) },
    { label: t('Open folder'), icon: 'folder', onclick: () => api('inst:openFolder', i.id) },
    { label: t('Duplicate'), icon: 'copy', onclick: () => guard(async () => { await api('inst:duplicate', i.id); await refreshInstances(); render(); }) },
    { label: t('Export'), icon: 'upload', onclick: () => guard(async () => { const p = await api('inst:export', i.id); if (p) toast(t('Exported'), 'ok'); }) },
    { label: t('Delete'), icon: 'trash', onclick: () => deleteInstance(i) },
  ]);
}
async function deleteInstance(i) {
  if (!(await confirmBox(`${t('Delete')} ${i.name}?`, t('Its mods, worlds and settings are removed. World backups stay in the backups folder.'), t('Delete')))) return;
  await guard(async () => { await api('inst:remove', i.id); await refreshInstances(); if (S.view.name === 'instance') go('home'); else render(); });
}

/** "Playing as": the current player, a list to switch, and the skin in 3D. */
function accountBox() {
  const a = activeAccount();
  const box = h('div', { class: 'col' }, h('h3', {}, t('Playing as')));
  if (!a) {
    box.append(h('div', { class: 'skin-box' }, mascot(104), h('p', { class: 'muted small', style: { textAlign: 'center' } }, t('Sign in to play online and see your skin here.')), h('button', { class: 'btn primary', onclick: () => signInDialog() }, t('Sign in with Microsoft'))));
    return box;
  }
  const drop = h('div', { class: 'acct-drop' + (S.acctOpen ? ' open' : '') });
  drop.append(h('button', { class: 'acct-head', 'aria-expanded': String(!!S.acctOpen), onclick: (e) => { S.acctOpen = drop.classList.toggle('open'); e.currentTarget.setAttribute('aria-expanded', String(S.acctOpen)); } }, playerHead(a, 40), h('span', { class: 'grow' }, h('b', { class: 'ellipsis' }, a.name), h('span', { class: 'small muted' }, a.needsSignIn ? t('Sign in again') : t('Minecraft account'))), icon('down')),
    h('div', { class: 'acct-fold' }, h('div', { class: 'acct-list' }, S.accounts.accounts.map((x) => accountRow(x)), addAccountRow(), h('button', { class: 'btn ghost sm', onclick: () => go('settings', { section: 'accounts' }) }, t('Manage accounts')))));
  box.append(drop, a.needsSignIn && h('button', { class: 'btn primary', onclick: () => signInDialog() }, t('Sign in again')), skinStage(a, 250));
  return box;
}
function accountRow(a) {
  const use = () => { if (a.needsSignIn) return signInDialog(); if (!a.active) guard(async () => { S.accounts = await api('acct:active', a.id); render(); }); };
  return h('div', { class: 'acct-row' + (a.active ? ' on' : '') },
    h('button', { class: 'acct-pick', role: 'radio', 'aria-checked': String(a.active), 'aria-label': a.name, onclick: use }, h('i', { class: 'radio' }), playerHead(a, 34), h('span', { class: 'grow' }, h('b', { class: 'ellipsis' }, a.name), a.needsSignIn && h('span', { class: 'small', style: { color: 'var(--warn)' } }, t('Sign in again')))),
    iconBtn('signout', t('Sign out'), async () => { if (await confirmBox(`${t('Sign out')} ${a.name}?`, t('The saved sign-in is deleted from this computer. You can sign in again at any time.'), t('Sign out'))) guard(async () => { S.accounts = await api('acct:remove', a.id); render(); }); }));
}
const addAccountRow = () => h('button', { class: 'acct-add', onclick: () => signInDialog() }, h('span', { class: 'acct-plus' }, icon('plus')), t('Add account'));

function serversWidget() {
  const box = h('div', { class: 'col' }, h('div', { class: 'row' }, h('h3', { class: 'grow' }, t('Recent servers')), h('button', { class: 'btn ghost sm', onclick: () => go('servers') }, t('All'))));
  const list = (S.settings.recentServers || []).slice(0, 3);
  if (!list.length) { box.append(h('p', { class: 'muted small' }, t('Servers you join from Clawd show up here.'))); return box; }
  for (const addr of list) {
    const row = h('div', { class: 'srv-row' }, h('div', { class: 'srv-icon' }, icon('server')), h('div', { class: 'grow' }, h('b', { class: 'ellipsis', style: { display: 'block' } }, addr), h('span', { class: 'small muted' }, t('Checking…'))));
    box.append(row);
    api('srv:ping', addr).then((r) => { $('span', row).textContent = r.online ? `${r.players.online}/${r.players.max}  -  ${r.latency ?? '?'} ms` : t('Offline'); if (r.icon) $('.srv-icon', row).replaceChildren(h('img', { src: r.icon, class: 'srv-icon', alt: '' })); }).catch(() => ($('span', row).textContent = t('Offline')));
  }
  return box;
}

function newsWidget() {
  const box = h('div', { class: 'col' }, h('h3', {}, t('Minecraft news')));
  const holder = h('div', { class: 'col' }, h('p', { class: 'muted small' }, t('Loading…')));
  box.append(holder);
  api('news:get').then((list) => {
    holder.replaceChildren(...list.slice(0, 4).map((n) => h('a', { class: 'news-card', href: n.url }, n.image ? h('img', { src: n.image, alt: '', loading: 'lazy' }) : null, h('div', {}, h('b', {}, n.title), h('span', { class: 'muted small' }, `${n.type === 'snapshot' ? t('Snapshot') : t('Release')} ${n.version}`)))));
    if (!list.length) holder.replaceChildren(h('p', { class: 'muted small' }, t('No news right now.')));
  }).catch(() => holder.replaceChildren(h('p', { class: 'muted small' }, t('News is unavailable offline.'))));
  return box;
}

function customizeDialog() {
  const w = { ...S.settings.widgets };
  const row = (key, label) => h('div', { class: 'setting' }, h('div', { class: 'grow' }, label), toggle(w[key], (v) => { w[key] = v; }));
  modal({ title: t('Customize dashboard'), body: [row('stats', t('Playtime statistics')), row('servers', t('Recent servers')), row('news', t('Minecraft news')), h('div', { class: 'setting' }, h('div', { class: 'grow' }, h('div', {}, t('Background image')), h('div', { class: 'desc' }, t('Shown behind the whole launcher.'))), h('div', { class: 'row' }, h('button', { class: 'btn sm', onclick: () => guard(async () => { if (await api('settings:pickBackground')) { await applySettings(); } }) }, t('Choose…')), S.settings.background && h('button', { class: 'btn sm ghost', onclick: () => guard(async () => { await api('settings:clearBackground'); await applySettings(); }) }, t('Remove'))))],
    actions: [{ label: t('Cancel') }, { label: t('Save'), kind: 'primary', onclick: async (close) => { S.settings = await api('settings:set', { widgets: w }); close(); render(); } }] });
}

function toggle(value, onchange) {
  const input = h('input', { type: 'checkbox', checked: !!value, onchange: (e) => onchange(e.target.checked) });
  return h('label', { class: 'toggle' }, input, h('i'));
}
