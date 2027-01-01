'use strict';
const P = require('./paths');
const { readJson, writeJson } = require('./util');
const config = require('./config');

const DEFAULTS = {
  v: 2,
  language: 'en',
  theme: 'dark', // dark | light | system
  accent: '#FE8455',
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
  widgets: { servers: true, news: true, stats: true },
  discord: {
    enabled: true,
    clientId: config.discordAppId,
    showVersion: true,
    showInstance: true,
    showServer: true,
    showTime: true,
    customStatus: config.madeBy,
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
function get() {
  if (!cache) { cache = deepMerge(DEFAULTS, readJson(P.SETTINGS, {})); if ((readJson(P.SETTINGS, { v: 2 }).v || 1) < 2) { cache.v = 2; Object.assign(cache.discord, { clientId: cache.discord.clientId || config.discordAppId, showServer: true, customStatus: cache.discord.customStatus || config.madeBy }); } if (cache.accent === '#F27A4B') cache.accent = DEFAULTS.accent; }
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
