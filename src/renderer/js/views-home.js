'use strict';
/* Home dashboard + shared instance widgets (play, launch status, new-instance dialog). */

/** An instance picture is the player's own image (data URL) or Clawd in some land: "clawd:<picture>:<land>". Without a choice, both follow from the id. */
function instTile(inst) {
  if (/^data:image\//.test(inst.icon || '')) return null;
  return tileOf(inst);
}
function tileOf(inst) {
  const m = /^clawd:(clawd|explorer|detective):(\d)$/.exec(inst.icon || ''); const n = seedOf(inst.id);
  return m ? { who: m[1], c: Number(m[2]) % LANDS.length } : { who: Object.keys(CLAWDS)[n % 3], c: (n >>> 3) % LANDS.length };
}
const tileImg = (x) => h('img', { class: 'logo' + smooth(x.who), src: CLAWDS[x.who], alt: '' });
function instIcon(inst, cls = 'inst-icon') {
  const x = instTile(inst);
  return x ? h('div', { class: cls, style: { backgroundImage: `url(${landIcon(x.c, seedOf(inst.id))})` } }, tileImg(x)) : h('div', { class: cls }, h('img', { src: inst.icon, alt: '' }));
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
  const problem = (e, retry) => show(mascot(110, 'detective'), h('h3', {}, t('Sign-in did not finish')), h('p', { class: 'muted' }, t(e.message)), h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: retry }, t('Try again')), retry === useCode ? alt(t('Use a sign-in window'), useWindow) : alt(t('Use my browser'), useCode)));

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
/** Nine places like in the game: first the player's own order, then whatever was played last. */
function hotbar() {
  const own = (S.settings.hotbar || []).map(instById).filter(Boolean);
  const rest = S.instances.filter((i) => !own.includes(i)).sort((a, b) => (b.lastPlayed || b.created || 0) - (a.lastPlayed || a.created || 0));
  return [...own, ...rest].slice(0, 9);
}
const homeInstance = () => instById(S.homeInstance) || hotbar()[0] || null;
function pickSlot(n) {
  const i = hotbar()[n]; if (!i || i === homeInstance()) return; S.homeInstance = i.id; blip(440 + n * 40);
  const old = $('.hero'); if (old) { const now = heroScene(); now.classList.add('swapped'); old.replaceWith(now); $(`.slot:nth-of-type(${n + 1})`, now).classList.add('picked'); moveFrame(now); rerenderLaunch(); }
}
/** 1 to 9 and the arrows choose, Enter plays. */
function hotbarKey(e) {
  const list = hotbar(); const at = list.indexOf(homeInstance()); const k = e.key;
  if (/^[1-9]$/.test(k)) pickSlot(k - 1);
  else if (k === 'ArrowRight' && at < list.length - 1) pickSlot(at + 1); else if (k === 'ArrowLeft' && at > 0) pickSlot(at - 1);
  else if (k === 'Enter' && at >= 0 && (document.activeElement === document.body || document.activeElement.id === 'view') && !e.repeat) playInstance(list[at].id);
  else return; e.preventDefault();
}
let frameAt = 0;
/** The white frame slides to the chosen place. */
function moveFrame(root) {
  const f = $('.hotbar .frame', root); const s = $('.slot.sel', root); if (!f || !s) return; const x = s.offsetLeft - 4; f.style.transform = `translateX(${x}px)`;
  if (motionOn() && frameAt !== x) f.animate([{ transform: `translateX(${frameAt}px)` }, { transform: `translateX(${x}px)` }], { duration: 260, easing: SPRING }); frameAt = x;
}
function hotbarEl(sel) {
  const list = hotbar(); let dragged = -1; let wheelAt = 0;
  const slots = Array.from({ length: 9 }, (_, n) => {
    const i = list[n];
    if (!i) return h('button', { class: 'slot', 'aria-label': n === list.length ? t('New instance') : t('Empty'), tabindex: n === list.length ? 0 : -1, onclick: () => newInstanceDialog() }, n === list.length ? icon('plus') : null, n === list.length && h('span', { class: 'tip' }, t('New instance')));
    const b = h('button', { class: 'slot' + (i === sel ? ' sel' : ''), 'aria-label': i.name, 'aria-pressed': String(i === sel), draggable: true, onclick: () => pickSlot(n), ondblclick: () => playInstance(i.id), oncontextmenu: (e) => { e.preventDefault(); instanceMenu(e.clientX, e.clientY, i); } },
      instIcon(i), h('kbd', {}, String(n + 1)), isRunning(i.id) && h('span', { class: 'live' }), h('span', { class: 'tip' }, i.name, h('small', {}, instLabel(i))));
    b.addEventListener('dragstart', (e) => { dragged = n; e.dataTransfer.effectAllowed = 'move'; b.classList.add('drag'); }); b.addEventListener('dragend', () => b.classList.remove('drag'));
    b.addEventListener('dragover', (e) => { if (dragged >= 0) { e.preventDefault(); b.classList.add('over'); } }); b.addEventListener('dragleave', () => b.classList.remove('over'));
    b.addEventListener('drop', () => { if (dragged < 0 || dragged === n) return; const ids = list.map((x) => x.id); const [m] = ids.splice(dragged, 1); ids.splice(n, 0, m); save({ hotbar: ids }, render); });
    return b;
  });
  return h('div', { class: 'hotbar', role: 'group', 'aria-label': t('Instances'), onwheel: (e) => { e.preventDefault(); if (e.timeStamp - wheelAt < 70) return; wheelAt = e.timeStamp; const at = list.indexOf(sel); if (list.length) pickSlot((at + (e.deltaY > 0 ? 1 : -1) + list.length) % list.length); } }, slots, sel && h('span', { class: 'frame' }));
}
function heroScene() {
  const a = activeAccount(); const i = homeInstance(); const x = i ? tileOf(i) : { who: S.settings.logo, c: 1 }; const night = daylight(hourNow()) < 0.5 || LANDS[x.c].fixed;
  const el = h('section', { class: 'hero' + (night ? ' dark-sky' : '') + (LANDS[x.c].fixed ? ' no-sky' : '') }, sceneCanvas(x.c, seedOf(i ? i.id : 'clawd')), cloudRow(x.c + 3));
  if (i && S.settings.homePicture === 'shot') api('shots:recent', 1, i.id).then(async ([s]) => { const src = s && (await api('inst:picture', i.id, s.file)); if (!src) return; el.append(h('img', { class: 'hero-shot', src, alt: '' })); el.classList.add('shot', 'no-sky'); }).catch(() => {});
  const meta = i && [instLabel(i), i.playtimeMs >= 60000 && `${fmtDur(i.playtimeMs)} ${t('played')}`, i.lastPlayed && `${t('Last played')}: ${ago(i.lastPlayed)}`].filter(Boolean);
  el.append(h('div', { class: 'hero-text' }, h('h1', {}, i ? i.name : t('Welcome to Clawd')), h('p', { class: 'hero-sub' }, i ? meta.join(',  ') : t('Create your first instance to start playing. Clawd installs Java, the game and performance mods for you.')),
    h('div', { class: 'play-row' }, i ? playButton(i.id) : h('button', { class: 'play-btn', onclick: () => newInstanceDialog() }, icon('plus', 'line'), t('New instance')), updateSlot(),
      i && h('button', { class: 'btn lg square', 'aria-label': t('Open'), title: t('Mods, worlds and settings'), onclick: () => go('instance', { id: i.id }) }, icon('sliders')), !a && h('button', { class: 'btn lg', onclick: () => signInDialog() }, t('Sign in with Microsoft'))),
    i && h('div', { 'data-launch-slot': i.id }, launchStatusEl(i.id))),
  h('div', { class: 'hero-side' }, accountBox()),
  h('div', { class: 'hero-cast' }, heroClawd(x.who), a && skinStage(a, 270)), hotbarEl(i));
  return el;
}

async function viewHome(root) {
  const wd = S.settings.widgets;
  root.append(heroScene());
  const left = h('div', { class: 'home-col' }), right = h('div', { class: 'home-col' }); const foot = h('div', { class: 'home-foot' });
  if (wd.shots !== false) left.append(shotsWidget());
  if (wd.servers) left.append(serversWidget());
  const friends = friendsWidget(); if (friends) right.append(friends);
  if (wd.news) right.append(newsWidget());
  const totalMs = S.instances.reduce((a, i) => a + (i.playtimeMs || 0), 0); const most = [...S.instances].sort((a, b) => (b.playtimeMs || 0) - (a.playtimeMs || 0))[0];
  foot.append(h('span', { class: 'grow' }, wd.stats && totalMs >= 60000 ? [t('You have played for'), ' ', h('b', {}, fmtDur(totalMs)), '. ', t('Most of it in'), ' ', h('b', {}, most.name), '.'] : t('Keys 1 to 9 or the mouse wheel choose an instance, Enter plays it.')), h('button', { class: 'btn ghost sm', onclick: customizeDialog }, icon('sliders'), t('Customize')));
  root.append(h('div', { class: 'home-main' }, left, right, foot));
}

/** Newest screenshots from every instance. */
function shotsWidget() {
  const box = h('section', {}, h('h2', {}, t('Latest screenshots'))); const grid = h('div', { class: 'polaroids' }); box.append(grid); box.hidden = true;
  api('shots:recent', 3).then(async (list) => {
    if (!list.length) return; if (list.length < 3) grid.classList.add(list.length === 1 ? 'one' : 'two');
    for (const s of list) { const b = h('button', { onclick: () => api('inst:openScreenshot', s.id, s.file) }, h('span', {}, `${(instById(s.id) || {}).name || ''}, ${ago(s.modified)}`)); grid.append(b); api('inst:picture', s.id, s.file).then((src) => src && b.prepend(h('img', { src, alt: '' }))).catch(() => {}); } box.hidden = false;
  }).catch(() => {});
  return box;
}
/** Friends who are online right now. Nothing to show means nothing is shown. */
function friendsWidget() {
  const list = (S.friends.friends || []).filter((f) => f.online); if (!list.length) return null;
  return h('section', {}, h('h2', {}, t('Friends online')), list.slice(0, 5).map((f) => h('button', { class: 'fr-row', onclick: () => go('friends', { open: f.id }) }, friendHead(f, 36), h('span', { class: 'grow' }, h('b', { class: 'ellipsis' }, f.name), h('span', { class: 'small muted ellipsis' }, friendStatus(f))))));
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

/** The current player and a list to switch, in the corner of the scene. */
function accountBox() {
  const a = activeAccount(); if (!a) return null;
  const drop = h('div', { class: 'acct-drop' + (S.acctOpen ? ' open' : '') });
  drop.append(h('button', { class: 'acct-head', 'aria-expanded': String(!!S.acctOpen), onclick: (e) => { S.acctOpen = drop.classList.toggle('open'); e.currentTarget.setAttribute('aria-expanded', String(S.acctOpen)); } }, playerHead(a, 36), h('span', { class: 'grow' }, h('b', { class: 'ellipsis' }, a.name), a.needsSignIn && h('span', { class: 'small', style: { color: 'var(--warn)' } }, t('Sign in again'))), icon('down')),
    h('div', { class: 'acct-fold' }, h('div', { class: 'acct-list' }, S.accounts.accounts.map((x) => accountRow(x)), addAccountRow(), h('button', { class: 'btn ghost sm', onclick: () => go('settings', { section: 'accounts' }) }, t('Skins and capes')))));
  return drop;
}
function accountRow(a) {
  const use = () => { if (a.needsSignIn) return signInDialog(); if (!a.active) guard(async () => { S.accounts = await api('acct:active', a.id); render(); }); };
  return h('div', { class: 'acct-row' + (a.active ? ' on' : '') },
    h('button', { class: 'acct-pick', role: 'radio', 'aria-checked': String(a.active), 'aria-label': a.name, onclick: use }, h('i', { class: 'radio' }), playerHead(a, 34), h('span', { class: 'grow' }, h('b', { class: 'ellipsis' }, a.name), a.needsSignIn && h('span', { class: 'small', style: { color: 'var(--warn)' } }, t('Sign in again')))),
    iconBtn('signout', t('Sign out'), async () => { if (await confirmBox(`${t('Sign out')} ${a.name}?`, t('The saved sign-in is deleted from this computer. You can sign in again at any time.'), t('Sign out'))) guard(async () => { S.accounts = await api('acct:remove', a.id); render(); }); }));
}
const addAccountRow = () => h('button', { class: 'acct-add', onclick: () => signInDialog() }, h('span', { class: 'acct-plus' }, icon('plus')), t('Add account'));

function serversWidget() {
  const box = h('section', {}, h('div', { class: 'row' }, h('h2', { class: 'grow' }, t('Your servers')), h('button', { class: 'btn ghost sm', onclick: () => go('servers') }, t('All'))));
  const list = [...new Set([...(S.settings.recentServers || []), ...(S.settings.servers || []).map((x) => x.address)])].slice(0, 4); const col = h('div', { class: 'col list' }); box.append(col);
  if (!list.length) { col.append(h('p', { class: 'muted' }, t('Servers you join from Clawd show up here.'))); return box; }
  for (const addr of list) {
    const join = h('button', { class: 'btn sm', onclick: () => { const i = homeInstance(); if (!i) return toast(t('Create an instance first.'), 'error'); playInstance(i.id, { server: addr }); } }, t('Join')); const lat = h('span', { class: 'small muted' });
    const info = h('span', { class: 'small muted' }, t('Checking…')); const row = h('div', { class: 'srv-row' }, h('div', { class: 'srv-icon' }, icon('server')), h('div', { class: 'grow' }, h('b', { class: 'ellipsis', style: { display: 'block' } }, addr), info), lat, join);
    col.append(row);
    api('srv:ping', addr).then((r) => { info.textContent = r.online ? `${fmtNum(r.players.online)} ${t('players')}` : t('Offline'); if (r.online) lat.replaceChildren(latencyBars(r.latency), ` ${r.latency ?? '?'} ms`); if (r.icon) $('.srv-icon', row).replaceChildren(h('img', { src: r.icon, class: 'srv-icon', alt: '' })); }).catch(() => (info.textContent = t('Offline')));
  }
  return box;
}

function newsWidget() {
  const holder = h('div', {}, h('p', { class: 'muted' }, t('Loading…')));
  api('news:get').then((list) => {
    holder.replaceChildren(...list.slice(0, 5).map((n) => h('a', { class: 'news-row', href: n.url }, h('b', {}, n.title), h('span', { class: 'muted small' }, n.type === 'snapshot' ? t('Snapshot') : t('Release')))));
    if (!list.length) holder.replaceChildren(h('p', { class: 'muted' }, t('No news right now.')));
  }).catch(() => holder.replaceChildren(h('p', { class: 'muted' }, t('News is unavailable offline.'))));
  return h('section', {}, h('h2', {}, t('Minecraft news')), holder);
}

function customizeDialog() {
  const w = { shots: true, ...S.settings.widgets }; let pic = S.settings.homePicture || 'land';
  const row = (key, label) => h('div', { class: 'setting' }, h('div', { class: 'grow' }, label), toggle(w[key], (v) => { w[key] = v; }));
  const seg = h('div', { class: 'seg' }); const draw = () => seg.replaceChildren(...[['land', 'Its own land'], ['shot', 'Newest screenshot']].map(([k, l]) => h('button', { class: pic === k ? 'on' : '', onclick: () => { pic = k; draw(); } }, t(l)))); draw();
  modal({ title: t('Customize Home'), body: [h('div', { class: 'setting' }, h('div', { class: 'grow' }, t('Behind the instance')), seg), row('shots', t('Latest screenshots')), row('servers', t('Your servers')), row('news', t('Minecraft news')), row('stats', t('Playtime')), h('p', { class: 'hint' }, t('Drag instances in the hotbar to change their order.'))],
    actions: [{ label: t('Cancel') }, { label: t('Save'), kind: 'primary', onclick: async (close) => { S.settings = await api('settings:set', { widgets: w, homePicture: pic }); close(); render(); } }] });
}

function toggle(value, onchange) {
  const input = h('input', { type: 'checkbox', checked: !!value, onchange: (e) => onchange(e.target.checked) });
  return h('label', { class: 'toggle' }, input, h('i'));
}
