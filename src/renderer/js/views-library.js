'use strict';
/* Library (all instances) and the instance page: content, worlds, screenshots, logs, performance, settings. */

const L = { q: '', sort: 'last', loader: '' };

function viewLibrary(root) {
  const wrap = h('div', { class: 'view-pad' });
  const grid = h('div');
  const draw = () => {
    let list = [...S.instances];
    if (L.q) list = list.filter((i) => i.name.toLowerCase().includes(L.q.toLowerCase()));
    if (L.loader) list = list.filter((i) => i.loader === L.loader);
    list.sort((a, b) => (L.sort === 'name' ? a.name.localeCompare(b.name) : L.sort === 'created' ? b.created - a.created : L.sort === 'playtime' ? (b.playtimeMs || 0) - (a.playtimeMs || 0) : (b.lastPlayed || b.created) - (a.lastPlayed || a.created)));
    grid.replaceChildren(list.length ? h('div', { class: 'inst-grid' }, list.map(instanceCard)) : S.instances.length ? h('div', { class: 'empty' }, h('h3', {}, t('No instances match')), h('button', { class: 'btn', onclick: () => { L.q = ''; L.loader = ''; render(); } }, t('Clear filters'))) : emptyInstances());
  };
  wrap.append(h('div', { class: 'row' }, h('h1', { class: 'grow' }, t('Library')), h('button', { class: 'btn', onclick: importInstance }, icon('upload'), t('Import')), h('button', { class: 'btn primary', onclick: () => newInstanceDialog() }, icon('plus'), t('New instance'))));
  wrap.append(h('div', { class: 'row wrap', style: { margin: '18px 0' } },
    h('div', { class: 'search grow' }, icon('search'), h('input', { class: 'input', placeholder: `${t('Search')} ${S.instances.length} ${t('instances')}…`, value: L.q, oninput: (e) => { L.q = e.target.value; draw(); } })),
    h('select', { class: 'select', style: { width: '180px' }, onchange: (e) => { L.sort = e.target.value; draw(); } }, [['last', 'Last played'], ['name', 'Name'], ['created', 'Newest'], ['playtime', 'Most played']].map(([k, l]) => h('option', { value: k, selected: L.sort === k }, t(l)))),
    h('select', { class: 'select', style: { width: '160px' }, onchange: (e) => { L.loader = e.target.value; draw(); } }, h('option', { value: '' }, t('All loaders')), Object.entries(LOADER_NAMES).map(([k, v]) => h('option', { value: k, selected: L.loader === k }, v)))));
  wrap.append(grid); root.append(wrap); draw();
}

/* -------------------------------- instance page -------------------------------- */
const IT = { tab: 'content', kind: 'mods', q: '', sel: new Set(), updates: null };

async function viewInstance(root, params) {
  const inst = instById(params.id);
  if (!inst) { root.append(h('div', { class: 'view-pad' }, h('div', { class: 'empty' }, h('h3', {}, t('Instance not found')), h('button', { class: 'btn', onclick: () => go('library') }, t('Back to library'))))); return; }
  if (IT.id !== inst.id) { IT.id = inst.id; IT.sel = new Set(); IT.updates = null; IT.tab = params.tab || 'content'; IT.kind = 'mods'; IT.q = ''; }
  if (params.tab) { IT.tab = params.tab; delete params.tab; } // a starting point, not a lock
  const wrap = h('div', { class: 'view-pad' });
  root.append(wrap);
  const running = isRunning(inst.id);
  wrap.append(h('div', { class: 'inst-head' }, instIcon(inst),
    h('div', { class: 'grow' }, h('h1', {}, inst.name), h('div', { class: 'row wrap small muted', style: { marginTop: '6px' } }, h('span', { class: 'badge accent' }, LOADER_NAMES[inst.loader]), h('span', { class: 'badge' }, inst.mcVersion), h('span', {}, `${fmtDur(inst.playtimeMs)} ${t('played')}`), h('span', {}, `${t('Last played')}: ${ago(inst.lastPlayed)}`), h('span', { class: 'badge' }, t(PRESET_INFO[inst.preset || 'balanced'].name))), h('div', { 'data-launch-slot': inst.id }, launchStatusEl(inst.id))),
    h('div', { class: 'row' }, playButton(inst.id, 'btn primary lg'), h('button', { class: 'icon-btn', 'aria-label': t('More'), onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); instanceMenu(r.left - 150, r.bottom + 4, inst); } }, icon('more')))));
  const tabs = [['content', 'Content'], ['worlds', 'Worlds'], ['screenshots', 'Screenshots'], ['logs', 'Logs'], ['performance', 'Performance'], ['settings', 'Settings']];
  wrap.append(h('div', { class: 'tabs', role: 'tablist' }, tabs.map(([k, l]) => h('button', { class: 'tab' + (IT.tab === k ? ' on' : ''), role: 'tab', onclick: () => { IT.tab = k; render(); } }, t(l)))));
  const body = h('div'); wrap.append(body);
  await ({ content: tabContent, worlds: tabWorlds, screenshots: tabShots, logs: tabLogs, performance: tabPerf, settings: tabSettings }[IT.tab])(body, inst);
}

/* ---- content ---- */
async function tabContent(body, inst) {
  const kindNames = { mods: 'Mods', resourcepacks: 'Resource packs', shaders: 'Shaders' };
  const list = h('div', { class: 'col', style: { gap: '4px' } });
  const banner = h('div', { class: 'col' });
  let items = [];
  const updFor = (it) => (IT.updates || []).find((u) => u.kind === IT.kind && u.file === it.file);

  async function load() {
    items = await api('inst:content', inst.id, IT.kind);
    draw();
    if (IT.kind === 'mods') { const issues = await api('inst:diagnose', inst.id); banner.replaceChildren(...issues.map((i) => h('div', { class: 'problem' + (i.level === 'warn' ? ' warn' : '') }, icon('alert'), h('div', {}, i.message)))); } else banner.replaceChildren();
  }
  function draw() {
    const q = IT.q.toLowerCase();
    const shown = items.filter((i) => !q || (i.title || i.base).toLowerCase().includes(q) || i.base.toLowerCase().includes(q));
    bulk.hidden = !IT.sel.size; $('.sel-count', bulk).textContent = `${IT.sel.size} ${t('selected')}`;
    list.replaceChildren(...shown.map((it) => {
      const u = updFor(it);
      return h('div', { class: 'content-row' + (it.enabled ? '' : ' off') },
        h('input', { type: 'checkbox', class: 'cb', checked: IT.sel.has(it.file), 'aria-label': t('Select'), onchange: (e) => { e.target.checked ? IT.sel.add(it.file) : IT.sel.delete(it.file); draw(); } }),
        it.icon ? h('img', { src: it.icon, alt: '', loading: 'lazy' }) : h('div', { class: 'ph' }, (it.title || it.base)[0].toUpperCase()),
        h('div', { style: { minWidth: 0 } }, h('b', { class: 'ellipsis', style: { display: 'block' } }, it.title || it.base), h('span', { class: 'small muted ellipsis', style: { display: 'block' } }, `${it.base}  -  ${fmtBytes(it.size)}`)),
        h('div', { class: 'row small' }, it.versionNumber || it.version ? h('span', { class: 'badge' }, it.versionNumber || it.version) : null, u ? h('button', { class: 'btn sm primary', onclick: () => applyUpdates([u]) }, `${t('Update')} → ${u.latest}`) : null),
        h('div', { class: 'row' }, toggle(it.enabled, async (v) => { await guard(async () => { await api('inst:toggle', inst.id, IT.kind, [it.file], v); IT.sel.delete(it.file); await load(); }); }), iconBtn('trash', t('Remove'), async () => { if (await confirmBox(`${t('Remove')} ${it.title || it.base}?`, t('A backup of your mods and configs is saved first.'), t('Remove'))) guard(async () => { await api('inst:removeContent', inst.id, IT.kind, [it.file]); IT.sel.delete(it.file); await load(); }); })));
    }), !shown.length ? h('div', { class: 'empty' }, mascot(96), h('h3', {}, items.length ? t('Nothing matches your search') : { mods: t('No mods yet'), resourcepacks: t('No resource packs yet'), shaders: t('No shaders yet') }[IT.kind]), !items.length && h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => go('browse', { type: { mods: 'mod', resourcepacks: 'resourcepack', shaders: 'shader' }[IT.kind], target: inst.id }) }, icon('compass'), t('Browse Modrinth')), h('button', { class: 'btn', onclick: addFiles }, icon('upload'), t('Add files')))) : null);
  }
  async function addFiles() { await guard(async () => { const r = await api('inst:pickFiles', inst.id, IT.kind); if (r.length) { toast(`${r.length} ${t('added')}`, 'ok'); await load(); } }); }
  async function check() {
    toast(t('Checking for updates…'), 'info');
    await guard(async () => { IT.updates = await api('mr:checkUpdates', inst.id); toast(IT.updates.length ? `${t('Updates available')}: ${IT.updates.length}` : t('Everything is up to date'), IT.updates.length ? 'info' : 'ok'); await load(); renderUpdBtn(); });
  }
  async function applyUpdates(us) { await guard(async () => { toast(t('Updating…'), 'info'); await api('mr:applyUpdates', inst.id, us); IT.updates = IT.updates.filter((x) => !us.includes(x)); toast(t('Updated'), 'ok'); await load(); renderUpdBtn(); }); }
  const updBtn = h('span');
  const renderUpdBtn = () => updBtn.replaceChildren(IT.updates && IT.updates.length ? h('button', { class: 'btn primary', onclick: () => applyUpdates(IT.updates) }, icon('download'), `${t('Update all')} (${IT.updates.length})`) : null);

  const bulk = h('div', { class: 'row panel tight', hidden: true }, h('b', { class: 'sel-count' }),
    h('button', { class: 'btn sm', onclick: () => guard(async () => { await api('inst:toggle', inst.id, IT.kind, [...IT.sel], true); IT.sel.clear(); await load(); }) }, t('Enable')),
    h('button', { class: 'btn sm', onclick: () => guard(async () => { await api('inst:toggle', inst.id, IT.kind, [...IT.sel], false); IT.sel.clear(); await load(); }) }, t('Disable')),
    h('button', { class: 'btn sm danger', onclick: async () => { if (await confirmBox(`${t('Remove')} ${IT.sel.size}?`, t('A backup of your mods and configs is saved first.'), t('Remove'))) guard(async () => { await api('inst:removeContent', inst.id, IT.kind, [...IT.sel]); IT.sel.clear(); await load(); }); } }, t('Remove')),
    h('button', { class: 'btn sm ghost', onclick: () => { IT.sel.clear(); draw(); } }, t('Clear')));

  body.append(h('div', { class: 'row wrap', style: { marginBottom: '14px' } },
    h('div', { class: 'seg' }, Object.entries(kindNames).map(([k, l]) => h('button', { class: IT.kind === k ? 'on' : '', onclick: () => { IT.kind = k; IT.sel.clear(); render(); } }, t(l)))),
    h('div', { class: 'search grow' }, icon('search'), h('input', { class: 'input', placeholder: t('Search installed'), value: IT.q, oninput: (e) => { IT.q = e.target.value; draw(); } })),
    updBtn, h('button', { class: 'btn', onclick: check }, icon('refresh'), t('Check for updates')),
    h('button', { class: 'btn', onclick: addFiles }, icon('upload'), t('Add files')),
    h('button', { class: 'btn', onclick: () => go('browse', { type: { mods: 'mod', resourcepacks: 'resourcepack', shaders: 'shader' }[IT.kind], target: inst.id }) }, icon('compass'), t('Browse')),
    iconBtn('folder', t('Open folder'), () => api('inst:openFolder', inst.id, { mods: 'mods', resourcepacks: 'resourcepacks', shaders: 'shaderpacks' }[IT.kind]))));
  const drop = h('div', { class: 'drop', style: { marginBottom: '14px' } }, icon('upload'), ` ${t('Drop .jar or .zip files here to install them')}`);
  const over = (on) => drop.classList.toggle('over', on);
  body.ondragover = (e) => { e.preventDefault(); over(true); };
  body.ondragleave = (e) => { if (e.target === body || e.target === drop) over(false); };
  body.ondrop = async (e) => {
    e.preventDefault(); over(false);
    const paths = [...e.dataTransfer.files].map((f) => window.clawd.pathForFile(f)).filter(Boolean);
    const jars = paths.filter((p) => /\.jar$/i.test(p)); const zips = paths.filter((p) => /\.zip$/i.test(p));
    await guard(async () => { let n = 0; if (jars.length) n += (await api('inst:addFiles', inst.id, 'mods', jars)).length; if (zips.length) n += (await api('inst:addFiles', inst.id, IT.kind === 'mods' ? 'resourcepacks' : IT.kind, zips)).length; if (n) { toast(`${n} ${t('added')}`, 'ok'); await load(); } });
  };
  body.append(drop, bulk, banner);
  if (IT.kind === 'resourcepacks') body.append(await packOrderPanel(inst));
  body.append(list);
  renderUpdBtn();
  await load();
}

async function packOrderPanel(inst) {
  const { active, inactive } = await api('inst:packOrder', inst.id);
  if (!active.length && !inactive.length) return h('div');
  let order = [...active];
  const box = h('div', { class: 'panel', style: { marginBottom: '14px' } });
  const name = (p) => (p === 'vanilla' ? 'Default (vanilla)' : p.replace(/^file\//, ''));
  const draw = () => {
    let dragIdx = null;
    box.replaceChildren(h('div', { class: 'row', style: { marginBottom: '8px' } }, h('h3', { class: 'grow' }, t('Load order')), h('span', { class: 'hint' }, t('Top wins. Drag to reorder, then save.')), h('button', { class: 'btn sm primary', onclick: () => guard(async () => { await api('inst:setPackOrder', inst.id, order); toast(t('Order saved'), 'ok'); }) }, t('Save order'))),
      h('div', { class: 'pack-list' }, order.map((p, idx) => h('div', { class: 'pack-item', draggable: true,
        ondragstart: (e) => { dragIdx = idx; e.dataTransfer.effectAllowed = 'move'; e.currentTarget.classList.add('drag'); },
        ondragend: (e) => e.currentTarget.classList.remove('drag'),
        ondragover: (e) => { e.preventDefault(); e.currentTarget.classList.add('over'); }, ondragleave: (e) => e.currentTarget.classList.remove('over'),
        ondrop: (e) => { e.preventDefault(); if (dragIdx == null || dragIdx === idx) return; const [m] = order.splice(dragIdx, 1); order.splice(idx, 0, m); draw(); } },
        icon('grip'), h('span', { class: 'grow' }, name(p)), p !== 'vanilla' && iconBtn('x', t('Deactivate'), () => { order = order.filter((x) => x !== p); draw(); })))),
      inactive.length ? h('div', { class: 'row wrap', style: { marginTop: '10px' } }, h('span', { class: 'hint' }, t('Not active:')), inactive.filter((p) => !order.includes(p)).map((p) => h('button', { class: 'chip', onclick: () => { order.unshift(p); draw(); } }, `+ ${name(p)}`))) : null);
  };
  draw();
  return box;
}

/* ---- worlds ---- */
async function tabWorlds(body, inst) {
  const worlds = await api('inst:worlds', inst.id);
  const backups = await api('inst:backups', inst.id);
  body.append(h('div', { class: 'row', style: { marginBottom: '14px' } }, h('h2', { class: 'grow' }, t('Worlds')), h('button', { class: 'btn', onclick: () => guard(async () => { await api('inst:openFolder', inst.id, 'saves'); }) }, icon('folder'), t('Open folder'))));
  if (!worlds.length) body.append(h('div', { class: 'empty' }, mascot(96, 'explorer'), h('h3', {}, t('No worlds yet')), h('p', {}, t('Worlds you create in Minecraft appear here, with automatic backups.'))));
  body.append(h('div', { class: 'col' }, worlds.map((w) => h('div', { class: 'jump-item' }, w.icon ? h('img', { src: w.icon, style: { width: '44px', height: '44px', borderRadius: '8px', imageRendering: 'pixelated' }, alt: '' }) : h('div', { class: 'inst-icon', style: { width: '44px', fontSize: '18px' } }, w.name[0]), h('div', { class: 'grow' }, h('b', {}, w.name), h('div', { class: 'small muted' }, `${fmtBytes(w.size)} - ${ago(w.modified)}`)),
    h('button', { class: 'btn sm primary', onclick: () => playInstance(inst.id, { world: w.name }) }, icon('play'), t('Play')),
    h('button', { class: 'btn sm', onclick: () => guard(async () => { await api('inst:backupWorld', inst.id, w.name); toast(t('Backup created'), 'ok'); render(); }) }, t('Back up')),
    iconBtn('trash', t('Delete'), async () => { if (await confirmBox(`${t('Delete')} ${w.name}?`, t('A backup is saved first.'), t('Delete'))) guard(async () => { await api('inst:deleteWorld', inst.id, w.name); render(); }); })))));
  body.append(h('div', { class: 'section-head' }, h('h2', {}, t('Backups'))), backups.length ? h('div', { class: 'col' }, backups.slice(0, 15).map((b) => h('div', { class: 'jump-item' }, icon('file'), h('div', { class: 'grow' }, h('b', { class: 'ellipsis', style: { display: 'block' } }, b.file), h('span', { class: 'small muted' }, `${fmtBytes(b.size)} - ${ago(b.created)}`)), h('button', { class: 'btn sm', onclick: async () => { if (await confirmBox(t('Restore this backup?'), t('The world is restored next to your current one and replaces files with the same name.'), t('Restore'), 'primary')) guard(async () => { await api('inst:restoreBackup', inst.id, b.file); toast(t('Restored'), 'ok'); render(); }); } }, t('Restore'))))) : h('p', { class: 'muted' }, t('No backups yet. Clawd backs worlds up before each launch when they changed.')));
}

/* ---- screenshots ---- */
async function tabShots(body, inst) {
  const shots = await api('inst:screenshots', inst.id);
  body.append(h('div', { class: 'row', style: { marginBottom: '14px' } }, h('h2', { class: 'grow' }, t('Screenshots')), h('button', { class: 'btn', onclick: () => api('inst:openFolder', inst.id, 'screenshots') }, icon('folder'), t('Open folder'))));
  if (!shots.length) { body.append(h('div', { class: 'empty' }, mascot(96, 'explorer'), h('h3', {}, t('No screenshots yet')), h('p', {}, t('Press F2 in game to take one.')))); return; }
  const grid = h('div', { class: 'shots' });
  body.append(grid);
  for (const s of shots.slice(0, 120)) {
    const img = h('img', { alt: s.file, loading: 'lazy' });
    grid.append(h('button', { title: s.file, onclick: () => api('inst:openScreenshot', inst.id, s.file) }, img));
    api('inst:thumb', inst.id, s.file).then((u) => { if (u) img.src = u; });
  }
}

/* ---- logs ---- */
async function tabLogs(body, inst) {
  const logs = await api('inst:logs', inst.id);
  const running = isRunning(inst.id);
  const sel = h('select', { class: 'select', style: { width: '320px' } }, running ? h('option', { value: '__live' }, t('Live output')) : null, ...logs.map((l) => h('option', { value: l.name }, `${l.kind === 'crash' ? '⚠ ' : ''}${l.name}  (${ago(l.modified)})`)));
  const box = h('pre', { class: 'logbox' });
  const probs = h('div', { class: 'col', style: { marginBottom: '12px' } });
  async function show() {
    probs.replaceChildren();
    if (sel.value === '__live') { box.textContent = (await api('game:log', inst.id)).join('\n'); S.liveLog = (lines) => { box.append(document.createTextNode(lines.join('\n') + '\n')); box.scrollTop = box.scrollHeight; }; box.scrollTop = box.scrollHeight; return; }
    S.liveLog = null;
    if (!sel.value) { box.textContent = t('No logs yet. Launch the instance once.'); return; }
    const r = await api('inst:readLog', inst.id, sel.value);
    box.textContent = r.text; box.scrollTop = box.scrollHeight;
    probs.replaceChildren(...r.problems.map((p) => problemCard(inst, p)));
  }
  sel.onchange = () => guard(show);
  body.append(h('div', { class: 'row', style: { marginBottom: '12px' } }, sel, h('button', { class: 'btn', onclick: () => navigator.clipboard.writeText(box.textContent).then(() => toast(t('Copied'), 'ok')) }, icon('copy'), t('Copy')), h('button', { class: 'btn', onclick: () => api('inst:openFolder', inst.id, 'logs') }, icon('folder'), t('Open folder'))), probs, box);
  await show();
}

function problemCard(inst, p) {
  const fixLabel = { more_ram: 'Give it more memory', less_ram: 'Use less memory', auto_java: 'Use automatic Java', check_mods: 'Review mods', repair: 'Repair installation', install_dependency: 'Find it on Modrinth' }[p.fix && p.fix.kind];
  return h('div', { class: 'problem' + (p.severity === 'warn' ? ' warn' : '') }, icon('alert'), h('div', { class: 'grow' }, h('b', {}, t(p.title)), h('div', { class: 'small muted' }, t(p.detail))), p.fix && fixLabel ? h('button', { class: 'btn sm', onclick: () => applyFix(inst, p.fix) }, t(fixLabel)) : null);
}
async function applyFix(inst, fix) {
  await guard(async () => {
    const total = S.info.hardware.totalRamMB;
    if (fix.kind === 'more_ram') { const cur = inst.memoryMB || (await api('perf:recommend', inst.preset, inst.loader !== 'vanilla')); const next = Math.min(cur + 2048, Math.max(2048, total - 3072)); await api('inst:update', inst.id, { memoryMB: next }); toast(`${t('Memory set to')} ${(next / 1024).toFixed(1)} GB`, 'ok'); }
    else if (fix.kind === 'less_ram') { const cur = inst.memoryMB || (await api('perf:recommend', inst.preset, inst.loader !== 'vanilla')); const next = Math.max(1536, Math.round(cur / 2 / 256) * 256); await api('inst:update', inst.id, { memoryMB: next }); toast(`${t('Memory set to')} ${(next / 1024).toFixed(1)} GB`, 'ok'); }
    else if (fix.kind === 'auto_java') { await api('inst:update', inst.id, { javaPath: '' }); S.settings = await api('settings:set', { autoJava: true, javaPath: '' }); toast(t('Automatic Java is on'), 'ok'); }
    else if (fix.kind === 'repair') { toast(t('Checking every game file…'), 'info'); await api('inst:repair', inst.id); toast(t('Repaired. All game files are intact.'), 'ok'); }
    else if (fix.kind === 'check_mods') { IT.tab = 'content'; IT.kind = 'mods'; go('instance', { id: inst.id, tab: 'content' }); }
    else if (fix.kind === 'install_dependency') { B.query = fix.query; B.target = inst.id; B.type = 'mod'; go('browse'); }
    await refreshInstances();
  });
}

function crashDialog(id, problems) {
  const inst = instById(id); if (!inst) return;
  modal({ title: `${inst.name} ${t('crashed')}`, body: [h('div', { class: 'row', style: { gap: '16px' } }, mascot(84, 'detective'), h('p', { class: 'muted grow' }, problems.length ? t('Clawd found likely causes:') : t('Clawd could not pinpoint the cause. The log has the details.'))), ...problems.map((p) => problemCard(inst, p))], actions: [{ label: t('Close') }, { label: t('Open logs'), kind: 'primary', onclick: (c) => { c(); go('instance', { id, tab: 'logs' }); } }] });
}

/* ---- performance (per instance) ---- */
async function tabPerf(body, inst) {
  const rec = await api('perf:recommend', inst.preset, inst.loader !== 'vanilla');
  const hasBackup = await api('perf:hasBackup', inst.id);
  const total = S.info.hardware.totalRamMB;
  const auto = !inst.memoryMB;
  let mem = inst.memoryMB || rec;
  const memLabel = h('b', {});
  const memInput = h('input', { type: 'range', min: 1024, max: Math.max(2048, total - 2048), step: 256, value: mem, disabled: auto, oninput: (e) => { mem = +e.target.value; memLabel.textContent = `${(mem / 1024).toFixed(1)} GB`; }, onchange: () => guard(async () => { await api('inst:update', inst.id, { memoryMB: mem }); await refreshInstances(); }) });
  memLabel.textContent = `${(mem / 1024).toFixed(1)} GB`;
  const presetGrid = h('div', { class: 'preset-grid' }, Object.entries(PRESET_INFO).map(([k, p]) => h('button', { class: 'preset' + ((inst.preset || 'balanced') === k ? ' on' : ''), onclick: () => guard(async () => { await api('inst:update', inst.id, { preset: k }); await refreshInstances(); render(); }) }, h('span', { class: 'preset-icon' }, icon(p.icon)), h('b', {}, t(p.name)), h('span', { class: 'small muted' }, t(p.desc)))));
  body.append(h('div', { class: 'section-head' }, h('h2', {}, t('Preset'))), presetGrid);
  body.append(h('div', { class: 'section-head' }, h('h2', {}, t('Memory'))), h('div', { class: 'panel' },
    h('div', { class: 'setting' }, h('div', { class: 'grow' }, h('div', {}, t('Choose automatically')), h('div', { class: 'desc' }, t('Clawd picks {a} for this preset on your {b} PC and leaves room for your system.').replace('{a}', `${(rec / 1024).toFixed(1)} GB`).replace('{b}', `${(total / 1024).toFixed(0)} GB`))), toggle(auto, (v) => guard(async () => { await api('inst:update', inst.id, { memoryMB: v ? null : rec }); await refreshInstances(); render(); }))),
    h('div', { class: 'setting' }, h('div', { class: 'grow' }, h('div', {}, t('Memory for Minecraft')), memInput), memLabel),
    h('div', { class: 'setting' }, h('div', { class: 'grow' }, h('div', {}, t('Extra JVM arguments')), h('div', { class: 'desc' }, t('Added after the preset arguments.'))), h('div', { class: 'ctl', style: { width: '340px' } }, h('input', { class: 'input', value: inst.jvmArgs || '', placeholder: '-Dexample=1', onchange: (e) => guard(async () => { await api('inst:update', inst.id, { jvmArgs: e.target.value }); await refreshInstances(); }) })))));
  /* performance mods */
  const tracked = inst.installedPerfMods || [];
  body.append(h('div', { class: 'section-head' }, h('h2', { class: 'grow' }, t('Performance mods')), h('span', { class: 'muted small' }, inst.loader === 'vanilla' ? t('Vanilla has no mod loader. Choose Fabric or Quilt for performance mods.') : '')));
  const preset = S.perf.presets.find((p) => p.id === (inst.preset || 'balanced'));
  body.append(h('div', { class: 'panel' },
    h('div', { class: 'setting' }, h('div', { class: 'grow' }, h('div', {}, t('Install performance mods automatically')), h('div', { class: 'desc' }, t('Clawd installs the mods chosen by the preset before launch. It never touches mods you installed yourself, and every mod can be removed with one click.'))), toggle(inst.perfMods, (v) => guard(async () => { await api('inst:update', inst.id, { perfMods: v }); await refreshInstances(); render(); }))),
    preset && preset.mods.length && inst.loader !== 'vanilla' ? h('div', { class: 'row wrap', style: { padding: '8px 0' } }, preset.mods.map((s) => h('span', { class: 'badge ' + (tracked.some((x) => x.slug === s) ? 'ok' : '') }, (S.perf.perfMods[s] || s) + (tracked.some((x) => x.slug === s) ? ' ✓' : '')))) : null,
    h('div', { class: 'row' }, h('button', { class: 'btn', disabled: inst.loader === 'vanilla', onclick: () => guard(async () => { toast(t('Installing performance mods…'), 'info'); await api('perf:ensureMods', inst.id); await refreshInstances(); toast(t('Done'), 'ok'); render(); }) }, icon('download'), t('Install now')), h('button', { class: 'btn danger', disabled: !tracked.length, onclick: () => guard(async () => { const r = await api('perf:removeMods', inst.id); await refreshInstances(); toast(`${r.removed} ${t('mods removed')}`, 'ok'); render(); }) }, icon('trash'), t('Remove all Clawd-installed mods')))));
  /* video options */
  body.append(h('div', { class: 'section-head' }, h('h2', {}, t('Video settings'))), h('div', { class: 'panel' },
    h('div', { class: 'setting' }, h('div', { class: 'grow' }, h('div', {}, `${t('Apply')} ${t(PRESET_INFO[inst.preset || 'balanced'].name)} ${t('video options')}`), h('div', { class: 'desc' }, t('Sets render distance, FPS cap, particles and similar options in options.txt. Your original values are saved so you can undo this.'))), h('div', { class: 'row' }, h('button', { class: 'btn', disabled: !(preset && preset.video), onclick: () => guard(async () => { const r = await api('perf:applyVideo', inst.id, inst.preset || 'balanced'); toast(`${r.changed} ${t('options changed')}`, 'ok'); render(); }) }, t('Apply')), h('button', { class: 'btn', disabled: !hasBackup, onclick: () => guard(async () => { await api('perf:revertVideo', inst.id); toast(t('Original video settings restored'), 'ok'); render(); }) }, t('Undo'))))));
  const runs = (inst.runs || []).slice(-6).reverse();
  if (runs.length) body.append(h('div', { class: 'section-head' }, h('h2', {}, t('Recent launches'))), h('table', { class: 'table' }, h('thead', {}, h('tr', {}, ['Preset', 'Startup', 'Peak RAM', 'Avg CPU', 'Avg FPS', 'When'].map((c) => h('th', {}, t(c))))), h('tbody', {}, runs.map((r) => h('tr', {}, h('td', {}, t(PRESET_INFO[r.preset] ? PRESET_INFO[r.preset].name : r.preset)), h('td', {}, fmtSecs(r.startupMs)), h('td', {}, r.peakRamMB ? fmtBytes(r.peakRamMB * 1048576) : '-'), h('td', {}, r.avgCpu != null ? r.avgCpu + '%' : '-'), h('td', {}, r.avgFps || '-'), h('td', {}, ago(r.at)))))));
}

/* ---- settings (per instance) ---- */
async function tabSettings(body, inst) {
  const res = inst.resolution || { width: 1280, height: 720, fullscreen: false };
  const save = (patch) => guard(async () => { await api('inst:update', inst.id, patch); await refreshInstances(); });
  body.append(h('div', { class: 'panel' },
    h('div', { class: 'setting' }, h('div', { class: 'grow' }, t('Name')), h('div', { class: 'ctl' }, h('input', { class: 'input', value: inst.name, maxlength: 60, onchange: (e) => { if (e.target.value.trim()) save({ name: e.target.value.trim() }).then(() => render()); } }))),
    h('div', { class: 'setting' }, h('div', { class: 'grow' }, t('Icon')), h('div', { class: 'ctl', style: { width: '480px' } }, (() => {
      const x = instTile(inst); const cur = x || { who: 'clawd', c: 0 }; const set = (who, c) => save({ icon: `clawd:${who}:${c}` }).then(() => render());
      return h('div', { class: 'col', style: { alignItems: 'flex-end' } },
        h('div', { class: 'picker' }, Object.keys(CLAWDS).map((who) => h('button', { class: 'pick' + (x && x.who === who ? ' on' : ''), 'aria-label': who, 'aria-pressed': String(!!x && x.who === who), onclick: () => set(who, cur.c) }, h('img', { src: CLAWDS[who], alt: '', class: smooth(who).trim() }))),
          h('button', { class: 'pick' + (x ? '' : ' on'), 'aria-label': t('Your own picture'), title: t('Your own picture'), onclick: () => guard(async () => { if (await api('inst:pickIcon', inst.id)) { await refreshInstances(); render(); } }) }, x ? icon('image') : h('img', { class: 'smooth', src: inst.icon, alt: '' }))),
        h('div', { class: 'lands' }, LANDS.map((l, n) => h('button', { class: 'land' + (x && x.c === n ? ' on' : ''), 'aria-label': t(l.name), title: t(l.name), 'aria-pressed': String(!!x && x.c === n), style: { backgroundImage: `url(${landIcon(n, seedOf(inst.id))})` }, onclick: () => set(cur.who, n) }))));
    })())),
    h('div', { class: 'setting' }, h('div', { class: 'grow' }, t('Game version'), h('div', { class: 'desc' }, `${LOADER_NAMES[inst.loader]} ${inst.loaderVersion || ''} - Minecraft ${inst.mcVersion}`)), h('div', { class: 'ctl' })),
    (() => { const fits = inst.mcVersion === '1.21.11' && ['fabric', 'quilt'].includes(inst.loader); return h('div', { class: 'setting' }, h('div', { class: 'grow' }, t('Clawd Settings in game'), h('div', { class: 'desc' }, fits ? t('Press Right Shift while playing for the HUD, item physics, zoom and friends.') : t('Works on Minecraft 1.21.11 with Fabric or Quilt.'))), fits ? toggle(inst.clawdMod !== false, (v) => save({ clawdMod: v })) : h('span', { class: 'small faint' }, t('Not available'))); })(),
    h('div', { class: 'setting' }, h('div', { class: 'grow' }, t('Window size')), h('div', { class: 'ctl row' }, h('input', { class: 'input', type: 'number', value: res.width, min: 400, style: { width: '90px' }, onchange: (e) => save({ resolution: { ...res, width: +e.target.value } }) }), '×', h('input', { class: 'input', type: 'number', value: res.height, min: 300, style: { width: '90px' }, onchange: (e) => save({ resolution: { ...res, height: +e.target.value } }) }))),
    h('div', { class: 'setting' }, h('div', { class: 'grow' }, t('Start in fullscreen')), toggle(res.fullscreen, (v) => save({ resolution: { ...res, fullscreen: v } }))),
    h('div', { class: 'setting' }, h('div', { class: 'grow' }, t('Java executable'), h('div', { class: 'desc' }, t('Leave empty to let Clawd install and use the right Java.'))), h('div', { class: 'ctl', style: { width: '340px' } }, h('input', { class: 'input', value: inst.javaPath || '', placeholder: t('Automatic'), onchange: (e) => save({ javaPath: e.target.value.trim() }) }))),
    h('div', { class: 'setting' }, h('div', { class: 'grow' }, t('Back up worlds before launch'), h('div', { class: 'desc' }, t('Only when a world changed since its last backup. Keeps the newest 10.'))), toggle(inst.autoBackup, (v) => save({ autoBackup: v })))));
  body.append(h('div', { class: 'section-head' }, h('h2', {}, t('Maintenance'))), h('div', { class: 'row wrap' },
    h('button', { class: 'btn', onclick: () => guard(async () => { toast(t('Checking every game file…'), 'info'); await api('inst:repair', inst.id); toast(t('Repaired. All game files are intact.'), 'ok'); }) }, icon('refresh'), t('Repair installation')),
    h('button', { class: 'btn', onclick: () => api('inst:openFolder', inst.id) }, icon('folder'), t('Open folder')),
    h('button', { class: 'btn', onclick: () => guard(async () => { const p = await api('inst:export', inst.id); if (p) toast(t('Exported. Share the .clawdpack file with friends.'), 'ok'); }) }, icon('upload'), t('Export to share')),
    h('button', { class: 'btn', onclick: () => guard(async () => { await api('inst:duplicate', inst.id); await refreshInstances(); toast(t('Duplicated'), 'ok'); }) }, icon('copy'), t('Duplicate')),
    h('button', { class: 'btn danger', onclick: () => deleteInstance(inst) }, icon('trash'), t('Delete instance'))));
}
