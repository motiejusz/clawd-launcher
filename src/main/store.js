'use strict';
const P = require('./paths');
const { readJson, writeJson } = require('./util');
const config = require('./config');

const DEFAULTS = {
  v: 3,
  language: 'en',
  theme: 'dark', // a name from THEMES in renderer/js/look.js, or system, or custom
  colors: null, // the player's own four colours: accent, background, panels, text
  windowBg: null, gameColors: null, // the colours in use, for the window frame and the menu in the game
  hotbar: [], // instance ids in the player's order
  homePicture: 'land', // land | shot
  autoUpdate: true,
  logo: 'clawd',
  background: null, // filename inside BACKGROUNDS
  startupAnimation: true,
  motion: true,
  sounds: false,
  onLaunch: 'minimize', // keep | minimize | close
  reopenOnExit: true,
  downloadLimitKBps: 0,
  autoJava: true,
  javaPath: '',
  defaultPreset: 'balanced',
  autoPerfMods: true,
  autoBackupWorlds: true,
  activeAccount: null,
  msClientId: '',
  favorites: [],
  recentServers: [],
  servers: [],
  notifications: [],
  widgets: { shots: true, servers: true, news: true, stats: true },
  discord: {
    enabled: true,
    clientId: config.discordAppId,
    showVersion: true,
    showInstance: false,
    showServer: true,
    showTime: true,
    customStatus: '', // empty: config.madeBy
    buttons: true,
    websiteUrl: '',
    discordUrl: '',
  },
  friends: { enabled: true, server: '', host: false, showServer: true },
  clawdMod: true,
};

function deepMerge(base, extra) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  for (const [k, v] of Object.entries(extra || {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' ? deepMerge(base[k], v) : v;
  }
  return out;
}

let cache = null;
/** Settings saved by an older version. */
function migrate(c, was) {
  if (was < 2) Object.assign(c.discord, { clientId: c.discord.clientId || config.discordAppId, showServer: true });
  if (was < 3) {
    if (['Made by Martinez', config.madeBy].includes(c.discord.customStatus)) c.discord.customStatus = '';
    c.discord.showInstance = false;
    if (/^#[0-9a-f]{6}$/i.test(c.accent || '') && !['#FE8455', '#F27A4B'].includes(c.accent.toUpperCase())) { const light = c.theme === 'light'; c.colors = [c.accent.toUpperCase(), ...(light ? ['#DDE7EA', '#FFFFFF', '#23262B'] : ['#1A181B', '#252227', '#F7F1E8'])]; c.theme = 'custom'; }
    delete c.accent;
  }
  c.v = DEFAULTS.v; return c;
}
function get() {
  if (!cache) { const saved = readJson(P.SETTINGS, null); cache = deepMerge(DEFAULTS, saved || {}); if (saved && (saved.v || 1) < DEFAULTS.v) migrate(cache, saved.v || 1); }
  return cache;
}
function set(patch) {
  cache = deepMerge(get(), patch);
  writeJson(P.SETTINGS, cache);
  return cache;
}
function replaceKey(key, value) {
  cache = { ...get(), [key]: value };
  writeJson(P.SETTINGS, cache);
  return cache;
}
function reset() {
  const { activeAccount, favorites, servers, recentServers } = get(); // these are the player's data, not preferences
  cache = deepMerge(DEFAULTS, { activeAccount, favorites, servers, recentServers });
  writeJson(P.SETTINGS, cache);
  return cache;
}

module.exports = { DEFAULTS, get, set, replaceKey, reset };
