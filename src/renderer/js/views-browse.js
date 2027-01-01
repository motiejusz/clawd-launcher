'use strict';
/* Browse: Modrinth search, project details, one-click install with dependency + compatibility handling. */

const B = S.browse = { type: 'mod', query: '', sort: 'relevance', categories: [], target: '', mcVersion: '', loader: '', hits: [], total: 0, favorites: false, cats: {}, mcList: null };
const TYPE_TABS = [['mod', 'Mods'], ['resourcepack', 'Resource packs'], ['shader', 'Shaders'], ['modpack', 'Modpacks'], ['datapack', 'Data packs']];
const SORTS = [['relevance', 'Relevance'], ['downloads', 'Downloads'], ['follows', 'Follows'], ['newest', 'Newest'], ['updated', 'Recently updated']];
const poweredBy = () => h('span', { class: 'powered' }, icon('bolt'), t('Powered by Modrinth'));

function effectiveFilter() {
  const inst = B.target ? instById(B.target) : null;
  return { mcVersion: inst ? inst.mcVersion : B.mcVersion, loader: inst && inst.loader !== 'vanilla' ? inst.loader : B.loader };
}

async function viewBrowse(root, params = {}) {
  if (params.type) { B.type = params.type; B.categories = []; delete params.type; } // starting points, not locks
  if (params.target !== undefined) { B.target = params.target; delete params.target; }
  const wrap = h('div', { class: 'view-pad' });
  root.append(wrap);

  const results = h('div', { class: 'col' });
  const foot = h('div', { class: 'row', style: { justifyContent: 'center', padding: '14px' } });
  const count = h('span', { class: 'muted small' });

  let seq = 0; // a newer search always wins over one still on its way
  async function load(reset) {
    const mine = ++seq;
    if (reset) { B.hits = []; results.replaceChildren(...Array.from({ length: 6 }, () => h('div', { class: 'skel' }, h('i'), h('div', {}, h('b'), h('b'), h('b'))))); } foot.replaceChildren(h('span', { class: 'muted' }, t('Loading…')));
    try {
      if (B.favorites) {
        const fav = (S.settings.favorites || []).filter((f) => f.type === B.type && (!B.query || f.title.toLowerCase().includes(B.query.toLowerCase())));
        B.hits = fav.map((f) => ({ ...f, description: '', downloads: 0, follows: 0, categories: [], author: '' })); B.total = fav.length; results.replaceChildren(...B.hits.map(hitCard)); foot.replaceChildren();
        count.textContent = `${t('Results')}: ${fav.length}`; if (!fav.length) results.append(h('div', { class: 'empty' }, mascot(120, 'detective'), h('h3', {}, t('No favorites yet')), h('p', {}, t('Tap the star on any project to keep it here.')))); return;
      }
      const f = effectiveFilter();
      const r = await api('mr:search', { type: B.type, query: B.query, mcVersion: f.mcVersion || undefined, loader: f.loader || undefined, categories: B.categories, sort: B.sort, offset: B.hits.length, limit: 20 });
      if (mine !== seq) return;
      if (!B.hits.length) results.replaceChildren();
      B.hits.push(...r.hits); B.total = r.total;
      results.append(...r.hits.map(hitCard));
      count.textContent = `${t('Results')}: ${fmtNum(r.total)}`;
      foot.replaceChildren(B.hits.length < B.total ? h('button', { class: 'btn', onclick: () => load(false) }, t('Load more')) : null);
      if (!B.hits.length) { results.replaceChildren(h('div', { class: 'empty' }, mascot(120, 'detective'), h('h3', {}, t('Nothing found')), h('p', {}, t('Try a different search, or clear the version and loader filters.')))); }
    } catch (e) {
      if (mine !== seq) return;
      results.replaceChildren(h('div', { class: 'empty' }, mascot(120, 'detective'), h('h3', {}, e.offline ? t('You are offline') : t('Modrinth could not be reached')), h('p', {}, e.offline ? t('Connect to the internet to browse. Installed content still works.') : String(e.message)), h('button', { class: 'btn', onclick: () => load(true) }, t('Try again'))));
      foot.replaceChildren();
    }
  }
  const reload = debounce(() => load(true), 300);

  /* header */
  const searchInput = h('input', { class: 'input', type: 'search', placeholder: `${t('Search')} ${t(TYPE_TABS.find((x) => x[0] === B.type)[1]).toLowerCase()}…`, value: B.query, oninput: (e) => { B.query = e.target.value; reload(); } });
  wrap.append(h('div', { class: 'browse-head' },
    h('div', { class: 'seg' }, TYPE_TABS.map(([k, l]) => h('button', { class: B.type === k ? 'on' : '', onclick: () => { B.type = k; B.categories = []; render(); } }, t(l)))),
    h('div', { class: 'grow' }), poweredBy()));
  wrap.append(h('div', { class: 'row', style: { marginTop: '16px' } }, h('div', { class: 'search grow' }, icon('search'), searchInput), h('select', { class: 'select', style: { width: '190px' }, 'aria-label': t('Sort'), onchange: (e) => { B.sort = e.target.value; load(true); } }, SORTS.map(([k, l]) => h('option', { value: k, selected: B.sort === k }, `${t('Sort')}: ${t(l)}`))), h('button', { class: 'btn' + (B.favorites ? ' primary' : ''), onclick: () => { B.favorites = !B.favorites; render(); } }, icon('star'), t('Favorites'))));

  /* filters */
  const side = h('div', { class: 'filter-col' });
  const targetSel = h('select', { class: 'select', onchange: (e) => { B.target = e.target.value; render(); } }, h('option', { value: '' }, t('Any instance')), ...S.instances.map((i) => h('option', { value: i.id, selected: B.target === i.id }, `${i.name} (${instLabel(i)})`)));
  side.append(h('div', { class: 'field' }, h('label', {}, t('Install into')), targetSel, h('span', { class: 'hint' }, B.target ? t('Results are limited to what works in this instance.') : t('Choose an instance to see only compatible results.'))));
  if (!B.target) {
    const mcSel = h('select', { class: 'select', onchange: (e) => { B.mcVersion = e.target.value; load(true); } }, h('option', { value: '' }, t('Any version')));
    side.append(h('div', { class: 'field' }, h('label', {}, t('Minecraft version')), mcSel));
    (B.mcList ? Promise.resolve(B.mcList) : api('mc:versions').then((r) => (B.mcList = r.versions.filter((v) => v.type === 'release')))).then((list) => mcSel.append(...list.map((v) => h('option', { value: v.id, selected: B.mcVersion === v.id }, v.id)))).catch(() => {});
    if (B.type === 'mod' || B.type === 'modpack') side.append(h('div', { class: 'field' }, h('label', {}, t('Loader')), h('select', { class: 'select', onchange: (e) => { B.loader = e.target.value; load(true); } }, h('option', { value: '' }, t('Any loader')), ['fabric', 'quilt', 'forge', 'neoforge'].map((l) => h('option', { value: l, selected: B.loader === l }, LOADER_NAMES[l])))));
  }
  const catBox = h('div', { class: 'row wrap', style: { gap: '6px' } });
  side.append(h('div', { class: 'field' }, h('label', {}, t('Categories')), catBox));
  const drawCats = (list) => catBox.replaceChildren(...list.map((c) => h('button', { class: 'chip' + (B.categories.includes(c.name) ? ' on' : ''), onclick: () => { B.categories = B.categories.includes(c.name) ? B.categories.filter((x) => x !== c.name) : [...B.categories, c.name]; drawCats(list); load(true); } }, c.name.replace(/-/g, ' '))));
  (B.cats[B.type] ? Promise.resolve(B.cats[B.type]) : api('mr:categories', B.type).then((l) => (B.cats[B.type] = l))).then(drawCats).catch(() => catBox.append(h('span', { class: 'hint' }, t('Categories load when online.'))));
  side.append(count);

  wrap.append(h('div', { class: 'filters' }, side, h('div', { class: 'col' }, results, foot)));
  load(true);
}

function hitCard(p) {
  const fav = (S.settings.favorites || []).some((f) => f.id === p.id);
  const open = () => projectDialog(p);
  const card = h('div', { class: 'hit', role: 'button', tabindex: 0, onclick: open, onkeydown: (e) => { if (e.key === 'Enter') open(); } },
    p.icon ? h('img', { src: p.icon, alt: '', loading: 'lazy' }) : h('div', { class: 'ph' }, (p.title || '?')[0]),
    h('div', { style: { minWidth: 0 } }, h('div', { class: 'row' }, h('h3', {}, p.title), p.author && h('span', { class: 'muted small' }, `${t('by')} ${p.author}`)), h('p', { class: 'desc' }, p.description),
      h('div', { class: 'meta' }, h('span', {}, `${fmtNum(p.downloads)} ${t('downloads')}`), h('span', {}, `${fmtNum(p.follows)} ${t('follows')}`), ...(p.categories || []).slice(0, 3).map((c) => h('span', { class: 'badge' }, c)))),
    h('div', { class: 'side' }, h('button', { class: 'icon-btn', 'aria-label': t('Favorite'), title: t('Favorite'), onclick: async (e) => { e.stopPropagation(); const b = e.currentTarget; paintFav(b, await toggleFav(p)); } }, icon('star')), h('button', { class: 'btn primary sm', onclick: (e) => { e.stopPropagation(); quickInstall(p); } }, p.type === 'modpack' ? t('Install pack') : t('Install'))));
  paintFav($('.icon-btn', card), fav);
  return card;
}

async function toggleFav(p) {
  const list = S.settings.favorites || [];
  const next = list.some((f) => f.id === p.id) ? list.filter((f) => f.id !== p.id) : [...list, { id: p.id, slug: p.slug, title: p.title, icon: p.icon, type: p.type }];
  S.settings = await api('settings:set', { favorites: next });
  return next.length > list.length;
}
const paintFav = (btn, on) => { btn.classList.toggle('fav', on); btn.setAttribute('aria-pressed', String(on)); };

/** Install straight from the list: uses the chosen instance, or asks for one. */
async function quickInstall(p) {
  if (p.type === 'modpack') return installModpack(p);
  if (B.target) return installInto(B.target, p);
  projectDialog(p);
}

async function installModpack(p) {
  toast(`${t('Installing')} ${p.title}…`, 'info');
  await guard(async () => { const inst = await api('mr:installModpack', { projectId: p.id }); await refreshInstances(); toast(`${inst.name} ${t('is ready')}`, 'ok'); go('instance', { id: inst.id }); });
}

async function installInto(instanceId, p, versionId, world) {
  await guard(async () => {
    const c = await api('mr:compat', instanceId, p.id);
    if (!c.ok && !versionId) { toast(c.reason, 'error', p.title); return; }
    if (c.type === 'datapack' && !world) { pickWorld(instanceId, (w) => installInto(instanceId, p, versionId, w)); return; }
    const r = await api('mr:install', { instanceId, projectId: p.id, versionId, world });
    const main = r.installed.find((x) => !x.dependency);
    const deps = r.installed.filter((x) => x.dependency).map((x) => x.title);
    toast(`${main ? main.title + ' ' + main.version : p.title} ${t('installed')}${deps.length ? ` + ${deps.length} ${t('required')}: ${deps.join(', ')}` : ''}`, 'ok');
    r.warnings.forEach((w) => toast(w, 'info'));
    if (S.view.name === 'instance' && S.view.params.id === instanceId) render();
  });
}

async function pickWorld(instanceId, cb) {
  const worlds = await api('inst:worlds', instanceId);
  if (!worlds.length) { toast(t('This instance has no worlds yet. Create a world in Minecraft first.'), 'info'); return; }
  let chosen = worlds[0].name;
  modal({ title: t('Install into which world?'), body: h('select', { class: 'select', onchange: (e) => (chosen = e.target.value) }, worlds.map((w) => h('option', { value: w.name }, w.name))), actions: [{ label: t('Cancel') }, { label: t('Install'), kind: 'primary', onclick: (c) => { c(); cb(chosen); } }] });
}

async function projectDialog(summary) {
  const body = h('div', { class: 'col' }, h('p', { class: 'muted' }, t('Loading…')));
  const m = modal({ title: t(({ mod: 'Mod', resourcepack: 'Resource pack', shader: 'Shader', modpack: 'Modpack', datapack: 'Data pack' })[summary.type] || 'Project'), body, wide: true });
  let p;
  try { p = await api('mr:project', summary.slug || summary.id); } catch (e) { body.replaceChildren(h('p', { class: 'muted' }, e.offline ? t('You are offline.') : String(e.message))); return; }
  const type = p.isDatapack ? 'datapack' : p.type;
  const wantsLoader = type === 'mod';
  const best = S.instances.find((i) => !wantsLoader || (i.loader !== 'vanilla' && (p.loaders.length === 0 || p.loaders.includes(i.loader) || (i.loader === 'quilt' && p.loaders.includes('fabric')))));
  let target = B.target || (best || S.instances[0] || {}).id || '';
  let tab = 'desc';
  const content = h('div');
  const targetSel = h('select', { class: 'select', style: { width: '230px' }, onchange: (e) => { target = e.target.value; if (tab === 'versions') draw(); } }, ...S.instances.map((i) => h('option', { value: i.id, selected: i.id === target }, `${i.name} (${instLabel(i)})`)));
  const installBtn = h('button', { class: 'btn primary', onclick: () => (type === 'modpack' ? installModpack({ id: p.id, title: p.title }).then(m.close) : target ? installInto(target, p) : toast(t('Create an instance first.'), 'error')) }, icon('download'), type === 'modpack' ? t('Install modpack') : t('Install'));
  const fav = (S.settings.favorites || []).some((f) => f.id === p.id);
  const head = h('div', { class: 'row', style: { alignItems: 'flex-start', gap: '16px' } },
    p.icon ? h('img', { src: p.icon, alt: '', style: { width: '84px', height: '84px', borderRadius: '16px', objectFit: 'cover' } }) : null,
    h('div', { class: 'grow' }, h('h2', {}, p.title), h('p', { class: 'muted' }, p.description), h('div', { class: 'row wrap small muted', style: { marginTop: '8px' } }, h('span', {}, `${fmtNum(p.downloads)} ${t('downloads')}`), h('span', {}, `${fmtNum(p.follows)} ${t('follows')}`), p.authors[0] && h('span', {}, `${t('by')} ${p.authors[0].name}`), p.license && h('span', {}, p.license), ...p.categories.slice(0, 4).map((c) => h('span', { class: 'badge' }, c)))),
    h('div', { class: 'col', style: { alignItems: 'flex-end' } }, type !== 'modpack' && targetSel, h('div', { class: 'row' }, h('button', { class: 'icon-btn', 'aria-label': t('Favorite'), onclick: async (e) => { const b = e.currentTarget; paintFav(b, await toggleFav({ ...p, type: p.type })); } }, icon('star')), installBtn)));
  paintFav($('.icon-btn', head), fav);
  const tabs = h('div', { class: 'tabs' });
  const draw = async () => {
    tabs.replaceChildren(...[['desc', t('Description')], ['gallery', t('Gallery')], ['versions', t('Versions')]].map(([k, l]) => h('button', { class: 'tab' + (tab === k ? ' on' : ''), onclick: () => { tab = k; draw(); } }, l)));
    if (tab === 'desc') content.replaceChildren(h('div', { class: 'md', html: false }));
    if (tab === 'desc') { const d = $('.md', content); d.innerHTML = md(p.body || p.description); }
    else if (tab === 'gallery') content.replaceChildren(p.gallery.length ? h('div', { class: 'gallery' }, p.gallery.map((g) => h('img', { src: g.url, alt: g.title || '', loading: 'lazy' }))) : h('p', { class: 'muted' }, t('No screenshots.')));
    else {
      content.replaceChildren(h('p', { class: 'muted' }, t('Loading…')));
      try {
        const inst = instById(target);
        const vs = await api('mr:versions', p.id, { type, mcVersion: inst && type !== 'modpack' ? inst.mcVersion : undefined, loaders: inst && type === 'mod' ? (inst.loader === 'quilt' ? ['quilt', 'fabric'] : inst.loader === 'vanilla' ? undefined : [inst.loader]) : type === 'datapack' ? ['datapack'] : undefined });
        content.replaceChildren(h('table', { class: 'table' }, h('tbody', {}, ...(vs.slice(0, 40).map((v) => h('tr', {}, h('td', {}, h('b', {}, v.number), h('div', { class: 'small muted' }, v.name)), h('td', {}, h('span', { class: 'badge ' + (v.channel === 'release' ? 'ok' : v.channel === 'beta' ? 'warn' : 'bad') }, v.channel)), h('td', { class: 'small muted' }, `${v.gameVersions.slice(-3).join(', ')} - ${v.loaders.join(', ')}`), h('td', { class: 'small muted' }, new Date(v.published).toLocaleDateString()), h('td', {}, type === 'modpack' ? null : h('button', { class: 'btn sm', onclick: () => installInto(target, p, v.id) }, t('Install')))))))), !vs.length ? h('p', { class: 'muted' }, t('No versions match this instance.')) : null);
      } catch (e) { content.replaceChildren(h('p', { class: 'muted' }, String(e.message))); }
    }
  };
  body.replaceChildren(head, tabs, content, h('div', { class: 'row small' }, h('a', { href: p.links.page }, t('View on Modrinth')), p.links.source && h('a', { href: p.links.source }, t('Source')), p.links.issues && h('a', { href: p.links.issues }, t('Issues')), h('div', { class: 'grow' }), poweredBy()));
  draw();
}
