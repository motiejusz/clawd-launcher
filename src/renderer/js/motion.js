'use strict';
/* Movement: page entrances, sliding markers, theme reveal, number count-up, Clawd, and the 3D skin.
   Everything respects Settings > Appearance > Animations and the system's reduced-motion setting. */
const motionOn = () => document.documentElement.dataset.motion !== 'off' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
/** A real spring (slight overshoot, settles by itself), sampled once into a CSS curve. motion.css uses it as --spring. */
const SPRING = (() => { const z = 0.78, w = 15, wd = w * Math.sqrt(1 - z * z); return `linear(${Array.from({ length: 31 }, (_, i) => { const x = (i / 30) * 0.62; return i === 30 ? 1 : (1 - Math.exp(-z * w * x) * (Math.cos(wd * x) + ((z * w) / wd) * Math.sin(wd * x))).toFixed(4); }).join(', ')})`; })();
document.documentElement.style.setProperty('--spring', SPRING);

/* ---- changing pages: the old one fades while the new one arrives, and the picture you clicked travels along ---- */
let clickedIcon = null, pageTurn = 0;
addEventListener('click', (e) => { const c = e.target.closest && e.target.closest('.inst-card, .jump-item, .rail-btn'); clickedIcon = c && c.querySelector('.inst-icon, .rail-inst'); }, true);
async function pageChange(swap) {
  const root = document.documentElement;
  if (!S.booted || !motionOn() || !document.startViewTransition || document.hidden) return swap();
  const turn = ++pageTurn; const from = S.view.name === 'instance' && clickedIcon && clickedIcon.isConnected ? clickedIcon : null; let to = null;
  root.dataset.vt = 'page'; if (from) from.style.viewTransitionName = 'picture';
  const vt = document.startViewTransition(() => { if (from) from.style.viewTransitionName = ''; swap(); if (from && (to = $('.inst-head .inst-icon'))) to.style.viewTransitionName = 'picture'; });
  vt.ready.catch(() => {}); vt.finished.catch(() => {}).then(() => { if (to) to.style.viewTransitionName = ''; if (turn === pageTurn) delete root.dataset.vt; });
  clickedIcon = null;
  await vt.updateCallbackDone.catch(() => {});
}

/* ---- progress bars remember where they were, so a redraw continues the movement instead of jumping ---- */
const barAt = new Map();
function bar(key, pct) {
  if (pct == null) { barAt.delete(key); return h('div', { class: 'bar indet' }, h('i')); }
  pct = Math.max(0, Math.min(100, pct)); const last = barAt.get(key) ?? 0; barAt.set(key, pct); if (barAt.size > 60) barAt.delete(barAt.keys().next().value);
  const i = h('i', { style: { transform: `translateX(${(last > pct ? 0 : last) - 100}%)` } });
  requestAnimationFrame(() => requestAnimationFrame(() => { i.style.transform = `translateX(${pct - 100}%)`; }));
  return h('div', { class: 'bar', role: 'progressbar', 'aria-valuenow': Math.round(pct) }, i);
}

/** Play the closing animation, then remove. */
function leave(el) {
  if (!motionOn()) return el.remove();
  el.classList.add('out');
  setTimeout(() => el.remove(), 190);
}

/* ---- sliding marker behind the active item of the rail, tabs and segmented switches ---- */
const markerMemory = new Map();
function placeMarkers() {
  for (const [boxSel, onSel] of [['#rail', '.rail-btn.active'], ['.tabs', '.tab.on'], ['.seg', 'button.on']]) {
    $$(boxSel).forEach((box, n) => {
      const on = box.querySelector(`:scope > ${onSel}`); let mk = box.querySelector(':scope > .mk');
      if (!on || !on.offsetWidth) { if (mk) mk.remove(); return; }
      const r = { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight };
      if (mk && JSON.stringify(mk._r) === JSON.stringify(r)) return;
      const key = box.id || (box.closest('#view') ? `${S.view.name}${boxSel}${n}` : null);
      const last = (mk && mk._r) || box._last || (key && markerMemory.get(key));
      if (!mk) { mk = h('span', { class: 'mk', 'aria-hidden': 'true' }); box.prepend(mk); }
      Object.assign(mk.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
      if (last && motionOn()) mk.animate([{ transform: `translate(${last.x - r.x}px, ${last.y - r.y}px) scale(${last.w / r.w}, ${last.h / r.h})` }, { transform: 'none' }], { duration: 460, easing: SPRING });
      mk._r = box._last = r; if (key) markerMemory.set(key, r);
    });
  }
}
new MutationObserver((list) => { if (list.some((m) => !(m.target.closest && m.target.closest('.logbox, .fr-list, .toast, .bar, .launch-status')))) placeMarkers(); }).observe(document.body, { childList: true, subtree: true });
addEventListener('resize', placeMarkers);
document.fonts.ready.then(placeMarkers);

/* ---- theme and accent changes open as a circle from where you clicked ---- */
let pointer = { x: innerWidth / 2, y: 0 };
addEventListener('pointerdown', (e) => { pointer = { x: e.clientX, y: e.clientY }; }, true);
async function reveal(paint) {
  if (!motionOn() || !document.startViewTransition || document.hidden) return paint();
  delete document.documentElement.dataset.vt; pageTurn++;
  const vt = document.startViewTransition(paint); vt.finished.catch(() => {});
  vt.ready.then(() => {
    const { x, y } = pointer; const R = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    document.documentElement.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${R}px at ${x}px ${y}px)`] }, { duration: 480, easing: 'ease-in-out', pseudoElement: '::view-transition-new(root)' });
  }).catch(() => {});
  await vt.updateCallbackDone.catch(() => {});
}

/* ---- numbers count up when a page opens ---- */
function countUp(root) {
  if (!motionOn()) return;
  for (const el of $$('[data-count]', root)) {
    const to = Number(el.dataset.count); if (!to) continue;
    const show = el.dataset.fmt === 'dur' ? fmtDur : (n) => String(Math.round(n)); const t0 = performance.now();
    const tick = (now) => { const k = Math.min(1, (now - t0) / 700); el.textContent = show(to * (1 - (1 - k) ** 3)); if (k < 1 && el.isConnected) requestAnimationFrame(tick); else el.textContent = show(to); };
    requestAnimationFrame(tick);
  }
}

/* ---- Clawd on Home: breathes, follows the pointer a little, hops when clicked ---- */
function heroClawd() {
  const img = h('img', { src: logoSrc(), alt: 'Clawd', class: S.settings.logo === 'explorer' ? 'smooth' : '' });
  const hop = () => { if (!motionOn()) return; blip(620); img.animate([{ transform: 'none' }, { transform: 'scale(1.1, .86)', offset: 0.15 }, { transform: 'translateY(-34px) scale(.95, 1.07) rotate(-5deg)', offset: 0.45 }, { transform: 'scale(1.09, .9)', offset: 0.78 }, { transform: 'none' }], { duration: 640, easing: 'ease-in-out' }); };
  const box = h('button', { class: 'mascot', 'aria-label': 'Clawd', onclick: hop }, h('span', { class: 'mascot-shadow' }), h('span', { class: 'mascot-lean' }, img), Array.from({ length: 6 }, (_, i) => h('i', { class: 'bit', style: { '--n': i } })));
  return box;
}
/** Clawd leans toward the pointer. One measurement per visit and one write per frame, easing until he is there. */
const lean = { x: 0, y: 0, tx: 0, ty: 0, on: false };
document.addEventListener('pointermove', (e) => {
  if (S.view.name !== 'home' || !motionOn()) return;
  lean.tx = (e.clientX / innerWidth - 0.55) * 2; lean.ty = (e.clientY / innerHeight - 0.25) * 2; if (!lean.on) { lean.on = true; requestAnimationFrame(leanStep); }
}, { passive: true });
function leanStep() {
  const m = $('.mascot-lean'); lean.x += (lean.tx - lean.x) * 0.09; lean.y += (lean.ty - lean.y) * 0.09;
  if (!m || Math.abs(lean.tx - lean.x) + Math.abs(lean.ty - lean.y) < 0.004) { lean.on = false; return; }
  m.style.transform = `translate3d(${(lean.x * 11).toFixed(2)}px, ${(lean.y * 7).toFixed(2)}px, 0) rotate(${(lean.x * 3.2).toFixed(2)}deg)`; requestAnimationFrame(leanStep);
}

/* ---- stop all movement while a game is running and this window is not in use ---- */
const setIdle = () => { const idle = document.hidden || (!document.hasFocus() && S.running.length > 0); document.documentElement.classList.toggle('idle', idle); if (skin3d) skin3d.viewer.renderPaused = idle || !skin3d.canvas.isConnected || !motionOn(); };
for (const ev of ['focus', 'blur']) addEventListener(ev, setIdle);
document.addEventListener('visibilitychange', setIdle);

/* ------------------------------- players ------------------------------- */
const textures = new Map();
/** Skin and cape pictures come through the main process, which also keeps them for offline use. */
const texture = (url) => { if (!textures.has(url)) { const p = api('acct:texture', url); p.catch(() => textures.delete(url)); textures.set(url, p); } return textures.get(url); };
const loadImg = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

function playerHead(a, size) {
  const c = h('canvas', { class: 'head', width: 8, height: 8, style: { width: size + 'px', height: size + 'px' } });
  const fallback = () => c.replaceWith(h('span', { class: 'head head-none', style: { width: size + 'px', height: size + 'px' } }, mascot(Math.round(size * 0.8))));
  if (!a.skinUrl) { queueMicrotask(fallback); return c; }
  texture(a.skinUrl).then(loadImg).then((i) => { const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(i, 8, 8, 8, 8, 0, 0, 8, 8); g.drawImage(i, 40, 8, 8, 8, 0, 0, 8, 8); }).catch(fallback);
  return c;
}
function capeThumb(url) {
  const c = h('canvas', { class: 'cape-img', width: 10, height: 16 });
  if (url) texture(url).then(loadImg).then((i) => { const k = i.width / 64; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.drawImage(i, k, k, 10 * k, 16 * k, 0, 0, 10, 16); }).catch(() => {});
  return c;
}

/** One 3D viewer for the whole app, moved to wherever a skin is shown. */
let skin3d = null, no3d = false, viewerReady = null;
/** The 3D code is big, so it loads on first use and only once the page has finished moving. */
function loadViewer() {
  if (!viewerReady) viewerReady = new Promise((ok) => { const s = document.createElement('script'); s.src = 'vendor/skinview3d.js'; s.onload = ok; s.onerror = () => { no3d = true; ok(); }; requestIdleCallback(() => document.head.append(s), { timeout: 900 }); });
  return viewerReady;
}
function getViewer() {
  if (skin3d || no3d) return skin3d;
  try {
    const canvas = h('canvas', { class: 'skin3d' });
    const viewer = new skinview3d.SkinViewer({ canvas, width: 240, height: 250, zoom: 0.82, fov: 40 });
    viewer.controls.enableZoom = false; viewer.controls.enablePan = false;
    viewer.animation = new skinview3d.IdleAnimation();
    viewer.playerWrapper.rotation.y = -0.35;
    skin3d = { canvas, viewer, shown: '' };
    let down = null;
    canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    canvas.addEventListener('pointerup', (e) => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) wave(); });
  } catch { no3d = true; } // no graphics acceleration: a flat picture is used instead
  return skin3d;
}
let waveTimer = null;
function wave() { if (!skin3d || !motionOn()) return; skin3d.viewer.animation = new skinview3d.WaveAnimation(); clearTimeout(waveTimer); waveTimer = setTimeout(() => { skin3d.viewer.animation = new skinview3d.IdleAnimation(); }, 2200); }
function turn() {
  const w = skin3d.viewer.playerWrapper.rotation; const t0 = performance.now(); if (!motionOn()) { w.y = -0.35; return; }
  const tick = (now) => { const k = Math.min(1, (now - t0) / 900); w.y = -0.35 - Math.PI * 2 * (1 - k) ** 3; if (k < 1) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}
function skinStage(a, height) {
  const stage = h('div', { class: 'stage', style: { height: height + 'px' } });
  const flat = () => stage.replaceChildren(mascot(Math.min(160, height * 0.6)));
  if (!a.skinUrl) { flat(); return stage; }
  if (!skin3d && !no3d) { loadViewer().then(() => new Promise((r) => requestIdleCallback(r, { timeout: 600 }))).then(() => { if (!stage.isConnected && !document.contains(stage)) return; getViewer(); fillStage(stage, a, height, flat); }); return stage; }
  fillStage(stage, a, height, flat); return stage;
}
function fillStage(stage, a, height, flat) {
  const v = skin3d;
  if (!v) { texture(a.skinUrl).then(loadImg).then((i) => stage.replaceChildren(flatSkin(i, a.skinVariant === 'SLIM', height * 0.8))).catch(flat); return; }
  const cape = (a.capes.find((c) => c.active) || {}).url || ''; const key = [a.id, a.skinUrl, a.skinVariant, cape].join();
  const show = () => {
    stage.append(v.canvas);
    v.viewer.setSize(Math.round(height * 0.95), height); v.viewer.adjustCameraDistance(); v.viewer.controls.reset(); v.viewer.resetCameraPose();
    setIdle(); if (!motionOn()) requestAnimationFrame(() => v.viewer.render());
  };
  if (v.shown === key) { show(); return; }
  Promise.all([texture(a.skinUrl).then(loadImg), cape ? texture(cape).then(loadImg).catch(() => null) : null]).then(([s, c]) => {
    v.viewer.loadSkin(s, { model: a.skinVariant === 'SLIM' ? 'slim' : 'default' }); if (c) v.viewer.loadCape(c); else v.viewer.loadCape(null);
    v.shown = key; show(); turn(); wave();
  }).catch(flat);
}
/** After a page change: do not keep drawing a skin nobody sees. */
function restSkin() { if (skin3d) setIdle(); }
function flatSkin(img, slim, height) {
  const c = h('canvas', { width: 16, height: 32, class: 'flat-skin', style: { height: height + 'px' } }); const g = c.getContext('2d'); g.imageSmoothingEnabled = false; const arm = slim ? 3 : 4;
  const part = (sx, sy, sw, sh, dx, dy) => g.drawImage(img, sx, sy, sw, sh, dx, dy, sw, sh);
  part(8, 8, 8, 8, 4, 0); part(20, 20, 8, 12, 4, 8); part(44, 20, arm, 12, 4 - arm, 8); part(36, 52, arm, 12, 12, 8); part(4, 20, 4, 12, 4, 20); part(20, 52, 4, 12, 8, 20); part(40, 8, 8, 8, 4, 0); part(20, 36, 8, 12, 4, 8);
  return c;
}
