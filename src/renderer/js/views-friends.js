'use strict';
/* Friends: who is online, requests, and chat. The same conversations are available in game with Right Shift. */
const F = { open: null, draft: {}, msgs: [], me: null, typing: {}, more: true };
const friendById = (id) => (S.friends.friends || []).find((f) => f.id === id);
const friendStatus = (f) => (!f.online ? (f.seen ? `${t('Last seen')} ${ago(f.seen)}` : t('Offline')) : (f.status && f.status.server) || t((f.status && f.status.text) || 'Online'));
const friendsUnread = () => (S.friends.friends || []).reduce((a, f) => a + f.unread, 0) + (S.friends.requests || []).length;

function friendHead(f, size) {
  const c = h('canvas', { class: 'head', width: 8, height: 8, style: { width: size + 'px', height: size + 'px' } });
  const key = 'friend:' + f.id; if (!textures.has(key)) { const p = api('fr:head', f.id); p.catch(() => textures.delete(key)); textures.set(key, p); }
  textures.get(key).then(loadImg).then((i) => { const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(i, 8, 8, 8, 8, 0, 0, 8, 8); g.drawImage(i, 40, 8, 8, 8, 0, 0, 8, 8); }).catch(() => c.replaceWith(h('span', { class: 'head head-none', style: { width: size + 'px', height: size + 'px' } }, f.name[0])));
  return h('span', { class: 'fr-head' }, c, f.online != null && h('i', { class: 'fr-dot' + (f.online ? ' on' : '') }));
}

async function viewFriends(root, params = {}) {
  S.friends = await api('fr:get');
  if (params.open) { F.open = params.open; delete params.open; }
  const st = S.friends.state;
  if (['off', 'setup', 'signin'].includes(st)) { root.append(h('div', { class: 'view-pad' }, h('h1', { style: { marginBottom: '18px' } }, t('Friends')), friendsGate(st))); return; }
  if (F.open && !friendById(F.open)) F.open = null;
  const page = h('div', { class: 'fr-page' }, h('aside', { class: 'fr-side' }), h('section', { class: 'fr-chat' }));
  root.append(page);
  drawFriendList($('.fr-side', page)); await openChat(F.open, $('.fr-chat', page));
}

function friendsGate(st) {
  if (st === 'off') return emptyState('clawd', t('Friends are turned off'), t('Turn them on to see who is playing and chat, here and in game.'), h('button', { class: 'btn primary', onclick: () => save({ friends: { enabled: true } }, render) }, t('Turn on')));
  if (st === 'signin') return emptyState('clawd', t('Sign in to use Friends'), t('Your friends see your Minecraft name and skin.'), h('button', { class: 'btn primary', onclick: () => signInDialog() }, t('Sign in with Microsoft')));
  const input = h('input', { class: 'input', placeholder: 'wss://friends.example.com', style: { width: '300px' } });
  const use = () => { const v = input.value.trim(); if (!/^wss?:\/\/[^\s/]+/.test(v)) { toast(t('An address starts with wss://'), 'error'); input.focus(); return; } guard(async () => { await save({ friends: { server: v } }); setTimeout(render, 600); }); };
  input.onkeydown = (e) => { if (e.key === 'Enter') use(); };
  return h('div', { class: 'empty panel' }, mascot(104, 'explorer'), h('h3', {}, t('Friends need a server')), h('p', {}, S.friends.problem ? t(S.friends.problem) : t('Everyone connects to one small server that keeps friend lists and messages.')),
    h('div', { class: 'fr-gate' }, h('section', {}, h('b', {}, t('Somebody sent you an address')), input, h('button', { class: 'btn primary', onclick: use }, t('Connect'))),
      h('section', {}, h('b', {}, t('Start your own')), h('p', { class: 'small' }, t('Runs on this PC while Clawd is open. People on your network can join. For everyone else, put the server folder on a host.')), h('button', { class: 'btn', onclick: () => guard(async () => { await save({ friends: { host: true } }); setTimeout(render, 900); }) }, t('Host on this PC')))));
}

/* ---- left: add, requests, friends ---- */
function drawFriendList(side = $('.fr-side')) {
  if (!side) return;
  const s = S.friends; const old = $('.fr-add input', side);
  const add = async (input) => { const name = input.value.trim(); if (!name) return input.focus(); await guard(async () => { await api('fr:do', 'add', { name }); input.value = ''; toast(`${t('Request sent to')} ${name}`, 'ok'); }); };
  const box = old ? old.closest('.fr-add') : (() => { const i = h('input', { class: 'input', placeholder: t('Add a friend by name'), maxlength: 16, 'aria-label': t('Add a friend by name'), onkeydown: (e) => { if (e.key === 'Enter') add(i); } }); return h('div', { class: 'fr-add' }, i, h('button', { class: 'btn primary', 'aria-label': t('Send request'), title: t('Send request'), onclick: () => add(i) }, icon('plus'))); })();
  const act = (what, id) => guard(() => api('fr:do', what, { id }));
  const group = (title, rows) => (rows.length ? h('div', { class: 'fr-group' }, h('div', { class: 'label' }, title), rows) : null);
  const row = (f) => h('button', { class: 'fr-row' + (F.open === f.id ? ' on' : ''), 'data-id': f.id, onclick: () => { F.open = f.id; drawFriendList(); openChat(f.id); } }, friendHead(f, 36), h('span', { class: 'grow' }, h('b', { class: 'ellipsis' }, f.name), h('span', { class: 'small muted ellipsis' }, friendStatus(f))), f.unread ? h('span', { class: 'fr-count' }, f.unread > 9 ? '9+' : f.unread) : null);
  const byName = (a, b) => a.name.localeCompare(b.name); const on = s.friends.filter((f) => f.online).sort(byName); const off = s.friends.filter((f) => !f.online).sort((a, b) => b.seen - a.seen);
  const parts = [h('div', { class: 'row' }, h('h1', { class: 'grow' }, t('Friends')), iconBtn('settings', t('Friends settings'), friendsSettings)), box,
    s.state !== 'online' ? h('div', { class: 'fr-state small muted' }, h('span', { class: 'pulse' }), s.problem ? t(s.problem) : t('Connecting…'), s.problem && h('button', { class: 'btn sm', onclick: () => api('fr:retry') }, t('Try again'))) : null,
    group(t('Requests'), s.requests.map((r) => h('div', { class: 'fr-row fr-req' }, friendHead({ ...r, online: null }, 36), h('b', { class: 'grow ellipsis' }, r.name), h('button', { class: 'icon-btn ok', 'aria-label': `${t('Accept')} ${r.name}`, title: t('Accept'), onclick: () => act('accept', r.id) }, icon('check')), h('button', { class: 'icon-btn', 'aria-label': `${t('Decline')} ${r.name}`, title: t('Decline'), onclick: () => act('decline', r.id) }, icon('x'))))),
    group(`${t('Online')} (${on.length})`, on.map(row)), group(`${t('Offline')} (${off.length})`, off.map(row)),
    group(t('Waiting for an answer'), s.sent.map((r) => h('div', { class: 'fr-row' }, friendHead({ ...r, online: null }, 28), h('span', { class: 'grow ellipsis muted' }, r.name), iconBtn('x', t('Cancel request'), () => act('cancel', r.id))))),
    s.state === 'online' && !s.friends.length && !s.requests.length ? h('p', { class: 'muted small', style: { padding: '4px 2px' } }, t('Friends need Clawd too, and have to open this page once before you can find them.')) : null];
  const focus = document.activeElement === old; side.replaceChildren(...parts); if (focus) $('.fr-add input', side).focus();
}

/* ---- right: conversation ---- */
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
function bubble(m, prev, fresh) {
  const mine = m.from === F.me; const day = !prev || !sameDay(prev.at, m.at); const joined = !day && prev.from === m.from && m.at - prev.at < 180000;
  const time = new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return [day && h('div', { class: 'fr-day small faint' }, new Date(m.at).toLocaleDateString(LANG === 'lt' ? 'lt-LT' : undefined, { weekday: 'long', month: 'long', day: 'numeric' })), h('div', { class: 'fr-msg' + (mine ? ' me' : '') + (joined ? ' joined' : '') + (fresh ? ' fresh' : ''), title: time }, h('span', { class: 'fr-text' }, m.text), !joined && h('span', { class: 'fr-time' }, time))];
}
async function openChat(id, box = $('.fr-chat')) {
  if (!box) return;
  const f = id && friendById(id);
  if (!f) { box.replaceChildren(h('div', { class: 'empty', style: { margin: 'auto' } }, mascot(120, 'explorer'), h('h3', {}, S.friends.friends.length ? t('Choose a friend to chat') : t('Add your first friend')), h('p', {}, t('Messages also show up in game. Press Right Shift to answer without leaving.')))); return; }
  const list = h('div', { class: 'fr-list' }, h('div', { class: 'fr-top' }));
  const input = h('textarea', { class: 'input', rows: 1, maxlength: 500, placeholder: `${t('Message')} ${f.name}`, 'aria-label': `${t('Message')} ${f.name}`, oninput: () => { F.draft[id] = input.value; grow(); if (Date.now() - (F.typed || 0) > 2500 && input.value) { F.typed = Date.now(); api('fr:typing', id); } }, onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } } });
  const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(120, input.scrollHeight + 2) + 'px'; };
  const submit = async () => { const text = input.value.trim(); if (!text) return; input.value = ''; F.draft[id] = ''; grow(); try { await api('fr:say', id, text); } catch (e) { input.value = text; F.draft[id] = text; grow(); fail(e); } };
  input.value = F.draft[id] || '';
  box.replaceChildren(h('header', { class: 'fr-bar' }), list, h('div', { class: 'fr-typing small muted' }), h('div', { class: 'fr-compose' }, input, h('button', { class: 'btn primary', 'aria-label': t('Send'), title: t('Send'), onclick: submit }, icon('send'))));
  drawChatBar($('.fr-bar', box));
  try { const r = await api('fr:history', id); if (F.open !== id) return; F.me = r.me; F.msgs = r.messages; F.more = r.messages.length >= 50; } catch { F.msgs = []; F.more = false; }
  paintMessages(list); list.scrollTop = list.scrollHeight; input.focus(); grow();
  list.onscroll = async () => { if (list.scrollTop > 80 || !F.more || F.loading || !F.msgs.length) return; F.loading = true; const from = list.scrollHeight; const count = F.msgs.length; try { const r = await api('fr:history', id, F.msgs[0].n); if (F.open === id) { F.msgs = r.messages; F.more = r.messages.length - count >= 50; paintMessages(list); list.scrollTop = list.scrollHeight - from; } } catch {} F.loading = false; };
  if (!document.hidden) api('fr:read', id);
}
function paintMessages(list) { list.replaceChildren(F.msgs.length ? F.msgs.map((m, i) => bubble(m, F.msgs[i - 1])) : h('div', { class: 'fr-hello muted' }, t('Say hello!'))); }
function drawChatBar(bar = $('.fr-bar')) {
  const f = friendById(F.open); if (!bar || !f) return;
  const server = f.online && f.status && f.status.server;
  bar.replaceChildren(friendHead(f, 40), h('div', { class: 'grow' }, h('b', { class: 'ellipsis' }, f.name), h('span', { class: 'small muted ellipsis' }, friendStatus(f))),
    server && S.instances.length ? h('button', { class: 'btn', onclick: () => playInstance((S.instances.find((i) => i.id === S.homeInstance) || S.instances[0]).id, { server }) }, icon('play'), t('Join')) : null,
    iconBtn('more', t('More'), (e) => { const r = e.currentTarget.getBoundingClientRect(); contextMenu(r.right - 190, r.bottom + 6, [
      { label: t('Remove friend'), icon: 'x', onclick: async () => { if (await confirmBox(`${t('Remove')} ${f.name}?`, t('Your messages are deleted for both of you.'), t('Remove'))) guard(async () => { F.open = null; await api('fr:do', 'remove', { id: f.id }); render(); }); } },
      { label: t('Block'), icon: 'alert', onclick: async () => { if (await confirmBox(`${t('Block')} ${f.name}?`, t('They can no longer message you or send requests, and are not told. Your messages are deleted.'), t('Block'))) guard(async () => { F.open = null; await api('fr:do', 'block', { id: f.id }); render(); }); } }]); }));
}

function friendsSettings() {
  const f = S.settings.friends; const address = h('input', { class: 'input', value: f.server, placeholder: 'wss://', 'aria-label': t('Server address') });
  modal({ title: t('Friends settings'), body: [
    sRow(t('Use Friends'), null, toggle(f.enabled, (v) => save({ friends: { enabled: v } }, () => setTimeout(render, 100)))),
    sRow(t('Show friends which server I am on'), t('Home addresses are never shown.'), toggle(f.showServer, (v) => save({ friends: { showServer: v } }))),
    f.host ? sRow(t('Hosted on this PC'), `${t('Others on your network connect to')} ${S.friends.hosting}`, h('button', { class: 'btn sm', onclick: (e) => { e.currentTarget.closest('.scrim').remove(); save({ friends: { host: false } }, () => setTimeout(render, 300)); } }, t('Stop'))) : !S.friends.builtIn && sRow(t('Friends server'), null, address, '260px'),
    S.friends.blocked.length ? h('div', { class: 'field' }, h('label', {}, t('Blocked')), S.friends.blocked.map((b) => h('div', { class: 'row' }, h('span', { class: 'grow' }, b.name), h('button', { class: 'btn sm', onclick: (e) => { const r = e.currentTarget.parentElement; guard(async () => { await api('fr:do', 'unblock', { id: b.id }); r.remove(); }); } }, t('Unblock'))))) : null],
    actions: [{ label: t('Done'), kind: 'primary', onclick: async (close) => { const v = address.value.trim(); if (!f.host && !S.friends.builtIn && v !== f.server) { if (v && !/^wss?:\/\/[^\s/]+/.test(v)) { toast(t('An address starts with wss://'), 'error'); return false; } await save({ friends: { server: v } }); setTimeout(render, 600); } close(); } }] });
}

/* ---- live updates: touch only what changed ---- */
function wireFriends() {
  on('friends', (s) => {
    const was = S.friends ? S.friends.state : ''; S.friends = s; drawFriendBadge();
    if (S.view.name !== 'friends') return;
    const gate = (x) => ['off', 'setup', 'signin'].includes(x);
    if (gate(was) !== gate(s.state) || (was !== s.state && s.state === 'online') || (F.open && !friendById(F.open))) return render();
    drawFriendList(); drawChatBar();
  });
  on('friends:message', (m) => {
    const open = S.view.name === 'friends' && F.open === m.with; const list = open && $('.fr-list');
    if (open) { if (F.msgs.some((x) => x.n === m.n)) return; F.msgs.push({ n: m.n, from: m.mine ? F.me : m.with, at: m.at, text: m.text }); }
    if (list) {
      const hello = $('.fr-hello', list); if (hello) hello.remove(); const near = list.scrollHeight - list.scrollTop - list.clientHeight < 160;
      list.append(bubble(F.msgs[F.msgs.length - 1], F.msgs[F.msgs.length - 2], true)); if (near || m.mine) list.scrollTo({ top: list.scrollHeight, behavior: motionOn() ? 'smooth' : 'auto' });
      delete F.typing[m.with]; showTyping(); if (!m.mine && document.hasFocus()) { api('fr:read', m.with); blip(700); }
    } else if (!open && !m.mine) { const el = toast(m.text.slice(0, 140), 'msg', m.name); el.onclick = () => { leave(el); go('friends', { open: m.with }); }; blip(700); }
  });
  on('friends:event', (e) => {
    if (e.kind === 'request') toast(t('wants to be your friend'), 'info', e.name).onclick = () => go('friends');
    if (e.kind === 'open') go('friends', e.id ? { open: e.id } : {});
    if (e.kind === 'typing') { F.typing[e.id] = Date.now(); showTyping(); setTimeout(showTyping, 3600); }
  });
  addEventListener('focus', () => { if (S.view.name === 'friends' && F.open) api('fr:read', F.open); });
}
/** The page is built off screen and shown when the transition starts. Draw again what may have changed in between. */
function settleFriends() {
  drawFriendList(); drawChatBar(); showTyping(); const list = $('.fr-list'); if (!list || !F.open) return;
  if (list.querySelectorAll('.fr-msg').length !== F.msgs.length) { paintMessages(list); list.scrollTop = list.scrollHeight; }
  const f = friendById(F.open); if (f && f.unread && !document.hidden) api('fr:read', F.open);
}
function showTyping() { const el = $('.fr-typing'); if (!el) return; const yes = F.open && Date.now() - (F.typing[F.open] || 0) < 3500; el.replaceChildren(yes ? [h('span', { class: 'fr-dots' }, h('i'), h('i'), h('i')), `${(friendById(F.open) || {}).name} ${t('is writing')}`] : null); }
function drawFriendBadge() { const b = $('#rail [data-nav=friends]'); if (!b) return; const n = friendsUnread(); let d = $('.fr-count', b); if (!n) { if (d) d.remove(); return; } if (!d) { d = h('span', { class: 'fr-count' }); b.append(d); } d.textContent = n > 9 ? '9+' : n; }
