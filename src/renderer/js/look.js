'use strict';
/* Colours and scenery. A theme is four colours; everything else is mixed from them in styles.css.
   Every instance has its own piece of blocky land, drawn here from its id, and lit by the clock on the wall. */

const THEMES = {
  dark: { name: 'Clawd', c: ['#FE8455', '#1A181B', '#252227', '#F7F1E8'] },
  light: { name: 'Daylight', c: ['#E8632F', '#DDE7EA', '#FFFFFF', '#23262B'] },
  nether: { name: 'Nether', c: ['#FF5A36', '#1D0D0E', '#2E1516', '#FBE6DA'] },
  warped: { name: 'Warped', c: ['#2FD3B0', '#0C1D20', '#143032', '#E1F6F0'] },
  cherry: { name: 'Cherry', c: ['#E86A9C', '#FBE7EE', '#FFFDFD', '#3B2430'] },
  lapis: { name: 'Lapis', c: ['#6FA0FF', '#10162E', '#1B2447', '#E9EEFF'] },
  emerald: { name: 'Emerald', c: ['#41D46B', '#101A13', '#1B2A1F', '#EAF6EC'] },
  amethyst: { name: 'Amethyst', c: ['#B78CFF', '#17122A', '#241C40', '#F1EBFF'] },
  gold: { name: 'Gold', c: ['#FFC93C', '#1B1710', '#2A2419', '#FBF3DD'] },
  snow: { name: 'Snow', c: ['#2F83C6', '#E7EEF4', '#FFFFFF', '#1D2A36'] },
  sandstone: { name: 'Sandstone', c: ['#B5612A', '#E7D9B4', '#F8F0D8', '#3A2A18'] },
  deepslate: { name: 'Deepslate', c: ['#E4E6EA', '#15171A', '#24272C', '#F2F4F7'] },
};
const COLOR_NAMES = ['Accent', 'Background', 'Panels', 'Text'];
const isHex = (x) => /^#[0-9a-f]{6}$/i.test(x);
const rgb = (x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16));
const hex = (a) => '#' + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();
const blend = (a, b, k) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * k)); };
const lum = (x) => { const [r, g, b] = rgb(x).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** Push a colour toward black or white until it can be read on the given backgrounds. Any choice of colours stays usable. */
function readable(c, on, want) {
  const worst = (x) => Math.min(...on.map((b) => contrast(x, b))); if (worst(c) >= want) return c;
  const end = worst('#FFFFFF') > worst('#000000') ? '#FFFFFF' : '#000000';
  for (let k = 0.1; k < 1; k += 0.1) { const x = blend(c, end, k); if (worst(x) >= want) return x; } return end;
}
const nightNow = () => matchMedia('(prefers-color-scheme: dark)').matches;
/** The four colours in use. "system" follows Windows; "custom" is the player's own. */
function themeColors(s = S.settings) {
  if (s.theme === 'custom' && Array.isArray(s.colors) && s.colors.length === 4 && s.colors.every(isHex)) return s.colors;
  return (THEMES[s.theme === 'system' ? (nightNow() ? 'dark' : 'light') : s.theme] || THEMES.dark).c;
}
function paintTheme([accent, bg, panel, text]) {
  const root = document.documentElement; const v = (k, x) => root.style.setProperty(k, x);
  text = readable(text, [bg, panel], 7);
  root.dataset.theme = lum(bg) < 0.2 ? 'dark' : 'light';
  v('--accent', accent); v('--bg', bg); v('--panel', panel); v('--text', text);
  v('--muted', readable(blend(panel, text, 0.66), [bg, panel], 4.5)); v('--faint', readable(blend(panel, text, 0.48), [bg, panel], 3.1));
  v('--accent-ink', contrast(accent, '#1A1517') > 4.2 ? '#1A1517' : '#FFFFFF'); v('--accent-text', readable(accent, [bg, panel], 4.5));
}
const themeCode = (c) => 'CLAWD-' + c.map((x) => x.slice(1).toUpperCase()).join('-');
const readThemeCode = (s) => { const m = /CLAWD-([0-9a-f]{6})-([0-9a-f]{6})-([0-9a-f]{6})-([0-9a-f]{6})/i.exec(String(s)); return m ? m.slice(1).map((x) => '#' + x.toUpperCase()) : null; };
/** A random theme that still looks like somebody picked it: one hue for the room, a far one for the accent. */
function randomTheme() {
  const hsl = (hh, s, l) => { const f = (n) => { const k = (n + hh / 30) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); }; return hex([f(0), f(8), f(4)]); };
  const r = (a, b) => a + Math.random() * (b - a); const room = r(0, 360), acc = (room + r(110, 250)) % 360;
  return Math.random() < 0.75 ? [hsl(acc, r(0.7, 0.95), r(0.6, 0.7)), hsl(room, r(0.15, 0.45), 0.09), hsl(room, r(0.15, 0.4), 0.16), hsl(room, 0.3, 0.94)] : [hsl(acc, r(0.6, 0.85), r(0.4, 0.5)), hsl(room, r(0.25, 0.5), 0.9), hsl(room, 0.4, 0.98), hsl(room, 0.3, 0.14)];
}

/* ------------------------------- land ------------------------------- */
// sky top, sky low, far hills, near hills, top of the ground, ground, deeper ground, plant, trunk
const LANDS = [
  { name: 'Desert', c: ['#6FB3D9', '#F4DDAE', '#DDB777', '#D2A765', '#EBCB8B', '#D9B26B', '#B98D4E', 'cactus', '#4F8A45', '#3C6E36'] },
  { name: 'Plains', c: ['#5FA3E0', '#BFE0F2', '#7FA8A0', '#5E9450', '#74B84A', '#8A5F3D', '#6B4A30', 'oak', '#4C8A37', '#6A4A2E'] },
  { name: 'Beach', c: ['#4C9FDC', '#BDE8F0', '#5FA9C9', '#3F8FC0', '#EBD9A6', '#DCC48A', '#B99F6A', 'palm', '#3F9A55', '#8A6740'] },
  { name: 'The End', c: ['#120D1F', '#2C2145', '#3A2E58', '#C9C68C', '#E3E0A6', '#CFCB90', '#A9A56F', 'chorus', '#8F6BB0', '#6E4E8C'], fixed: true },
  { name: 'Cherry grove', c: ['#79B7EA', '#FBDCE7', '#B9A4C4', '#8DB86E', '#8CC25B', '#8A5F3D', '#6B4A30', 'cherry', '#F3A6C6', '#4A3036'] },
  { name: 'Savanna', c: ['#62ABDF', '#FBE3A6', '#C9B06A', '#B3A24A', '#C2B04C', '#94663E', '#73502F', 'acacia', '#7F9440', '#8C5A3A'] },
  { name: 'Snowy taiga', c: ['#7FA9CF', '#E3EEF5', '#AFC6D6', '#C9DBE6', '#F5FAFD', '#8C6A50', '#6A5140', 'spruce', '#3E6B55', '#4B382A'] },
  { name: 'Nether', c: ['#2A0B0C', '#6A1C17', '#4A1415', '#6B2422', '#8C322C', '#6E2523', '#4E1919', 'fungus', '#C23B2E', '#5A2A30'], fixed: true },
];
const seedOf = (s) => [...String(s)].reduce((a, c) => Math.imul(a ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
const rand = (seed) => () => { seed = (seed + 0x6D2B79F5) >>> 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
/** 0 at midnight to 1 at noon, with short dawns. */
const daylight = (hour) => Math.max(0, Math.min(1, (Math.cos(((hour - 13) / 12) * Math.PI) + 0.35) / 0.8));

/** Draws land into a small canvas; CSS scales it up with hard pixels. `ground` is how many pixels of soil are at the bottom. */
function drawLand(g, w, hh, land, seed, hour, ground = 20) {
  const L_ = LANDS[land]; const [sky, low, far, near, top, soil, deep, plant, leaf, wood] = L_.c; const r = rand(seed);
  const day = L_.fixed ? 1 : daylight(hour); const dusk = L_.fixed ? 0 : Math.max(0, 1 - Math.abs(day - 0.45) / 0.4);
  const lit = (c, depth = 1) => blend(blend(c, '#0B1230', (1 - day) * 0.62 * depth), '#FF8A4C', dusk * 0.16);
  const px = (x, y, a, b, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), a, b); };
  /* sky in flat bands */
  const horizon = hh - ground; const s1 = lit(sky, 1.25), s2 = blend(lit(low, 1.15), '#FF9A62', dusk * 0.5); const bands = 9;
  for (let i = 0; i < bands; i++) px(0, Math.floor((i * horizon) / bands), w, Math.ceil(horizon / bands) + 1, blend(s1, s2, (i / (bands - 1)) ** 1.3));
  if (day < 0.35 || L_.name === 'The End') for (let i = 0; i < w / 5; i++) px(r() * w, r() * horizon * 0.7, 1, 1, blend(s1, '#FFFFFF', 0.35 + r() * 0.55));
  /* square sun or moon */
  if (!L_.fixed) { const up = day > 0.12; const z = Math.max(8, Math.round(hh * 0.11)); const arc = up ? Math.max(0, Math.min(1, (hour - 5.5) / 15)) : ((hour + 24 - 20.5) % 24) / 9.5; const sx = w * (0.53 + 0.16 * arc) - z / 2; const sy = horizon * (0.62 - 0.52 * Math.sin(Math.PI * arc)); const core = up ? blend('#FFF6C9', '#FFB45E', dusk) : '#E8EDF7'; px(sx - 2, sy - 2, z + 4, z + 4, blend(blend(s1, s2, sy / horizon), core, 0.3)); px(sx, sy, z, z, core); if (!up) { px(sx + 2, sy + 2, 2, 2, '#C3CBDD'); px(sx + z - 4, sy + z - 5, 3, 2, '#C3CBDD'); } }
  /* hills in steps */
  const ridge = (base, amp, step, color) => { let y = base + (r() - 0.5) * amp; const a = [r() * 9, r() * 9, r() * 9]; for (let x = 0; x < w; x += step) { const n = Math.sin(x * 0.021 + a[0]) + Math.sin(x * 0.053 + a[1]) * 0.55 + Math.sin(x * 0.11 + a[2]) * 0.25; y = Math.round((base - n * amp) / step) * step; px(x, y, step, horizon - y + 2, color); px(x, y, step, 1, blend(color, '#FFFFFF', 0.14 * (0.3 + day))); } };
  ridge(horizon - hh * 0.2, hh * 0.1, 4, blend(lit(far), s2, 0.45)); ridge(horizon - hh * 0.09, hh * 0.045, 4, blend(lit(near), s2, 0.14));
  /* plants */
  const block = (x, y, a, b, c) => { px(x, y, a, b, lit(c)); px(x, y, a, 1, lit(blend(c, '#FFFFFF', 0.18))); px(x + a - 1, y + 1, 1, b - 1, lit(blend(c, '#000000', 0.16))); };
  const grow = (x, k) => { const b = horizon; const u = (n) => Math.round(n * k);
    if (plant === 'cactus') { block(x, b - u(15), u(4), u(15), leaf); if (r() > 0.4) { block(x - u(4), b - u(11), u(4), u(3), leaf); block(x - u(4), b - u(14), u(3), u(4), leaf); } return; }
    if (plant === 'chorus') { block(x, b - u(18), u(3), u(18), leaf); block(x + u(3), b - u(13), u(5), u(3), leaf); block(x + u(6), b - u(18), u(3), u(6), leaf); block(x - u(1), b - u(22), u(5), u(5), '#D9C2E8'); return; }
    if (plant === 'spruce') { block(x + u(7), b - u(6), u(3), u(6), wood); for (let i = 0; i < 4; i++) block(x + u(i * 2), b - u(10 + i * 6), u(17 - i * 4), u(6), leaf); px(x + u(6), b - u(29), u(5), 1, lit('#F5FAFD')); return; }
    if (plant === 'acacia') { block(x + u(9), b - u(13), u(3), u(13), wood); block(x + u(11), b - u(17), u(3), u(6), wood); block(x, b - u(21), u(24), u(5), leaf); block(x + u(5), b - u(25), u(13), u(4), leaf); return; }
    if (plant === 'palm') { block(x + u(8), b - u(20), u(3), u(20), wood); block(x, b - u(24), u(19), u(4), leaf); block(x - u(2), b - u(21), u(5), u(4), leaf); block(x + u(16), b - u(21), u(5), u(4), leaf); return; }
    block(x + u(8), b - u(11), u(4), u(11), wood); block(x, b - u(21), u(20), u(10), leaf); block(x + u(4), b - u(27), u(12), u(6), leaf); if (plant === 'fungus') for (let i = 0; i < 4; i++) px(x + u(2 + i * 5), b - u(18 - (i % 2) * 4), 2, 2, '#FFB347');
  };
  const free = Math.max(1, Math.round(w / 62)); for (let i = 0; i < free; i++) { const x = ((i + 0.15 + r() * 0.5) / free) * w; grow(Math.round(x), 0.8 + r() * 0.45); }
  /* soil, one 8 by 8 block at a time */
  for (let y = 0, row = 0; y < ground; y += 8, row++) for (let x = 0; x < w; x += 8) {
    const c = lit(row === 0 ? soil : blend(soil, deep, Math.min(1, row * 0.5))); px(x, horizon + y, 8, 8, c);
    for (let i = 0; i < 5; i++) px(x + Math.floor(r() * 8), horizon + y + Math.floor(r() * 8), 1 + (r() > 0.7), 1, blend(c, r() > 0.5 ? '#FFFFFF' : '#000000', 0.1));
    if (row === 0) { const tc = lit(top); px(x, horizon, 8, 3, tc); for (let i = 0; i < 8; i++) { const d = Math.floor(r() * 3); if (d) px(x + i, horizon + 3, 1, d, tc); } px(x, horizon, 8, 1, blend(tc, '#FFFFFF', 0.16)); }
  }
}
const hourNow = () => { const d = new Date(); return d.getHours() + d.getMinutes() / 60; };
/** Wide scenery behind Home, redrawn when the size or the hour changes. */
function sceneCanvas(land, seed) {
  const c = h('canvas', { class: 'scene-land', 'aria-hidden': 'true' }); let was = '';
  const draw = () => { const w = Math.ceil(c.clientWidth / 4), hh = Math.ceil(c.clientHeight / 4); const hr = Math.round(hourNow() * 4) / 4; const key = `${w}x${hh}@${hr}`; if (!w || key === was) return; was = key; c.width = w; c.height = hh; drawLand(c.getContext('2d'), w, hh, land, seed, hr, 24); };
  const ro = new ResizeObserver(draw); ro.observe(c); const timer = setInterval(() => { if (!c.isConnected && was) { ro.disconnect(); clearInterval(timer); } else draw(); }, 60e3);
  return c;
}
/** Two rows of square clouds that drift across. */
function cloudRow(seed) {
  const c = h('canvas', { class: 'scene-clouds', 'aria-hidden': 'true', width: 640, height: 30 }); const g = c.getContext('2d'); const r = rand(seed); g.fillStyle = '#FFFFFF';
  for (let half = 0; half < 2; half++) { const q = rand(seed); for (let i = 0; i < 5; i++) { const x = half * 320 + 10 + i * 62 + Math.floor(q() * 18), y = 4 + Math.floor(q() * 4) * 4, w = 16 + Math.floor(q() * 5) * 4; g.fillRect(x, y, w, 4); g.fillRect(x + 4, y - 4, Math.max(8, w - 12), 4); g.fillRect(x - 4, y + 4, w + 4, 4); } }
  return c;
}
/** Square land picture for an instance icon, kept once drawn. Icons are always at noon so they stay recognisable. */
const icons = new Map();
function landIcon(land, seed) {
  const key = land + ':' + (seed % 4096); if (!icons.has(key)) { const c = document.createElement('canvas'); c.width = c.height = 48; drawLand(c.getContext('2d'), 48, 48, land, seed % 4096, 13, 11); icons.set(key, c.toDataURL()); } return icons.get(key);
}
