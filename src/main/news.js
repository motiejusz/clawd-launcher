'use strict';
const EP = require('./endpoints');
const { fetchJson } = require('./util');

let cache = { at: 0, data: null };

async function minecraftNews(limit = 8) {
  if (cache.data && Date.now() - cache.at < 15 * 60 * 1000) return cache.data;
  const j = await fetchJson(EP.MOJANG_NEWS);
  const abs = (u) => (u ? (u.startsWith('http') ? u : EP.MOJANG_CONTENT + u) : null);
  const data = (j.entries || []).slice(0, limit).map((e) => ({
    title: e.title, version: e.version, type: e.type, image: abs(e.image && e.image.url), text: e.shortText || '',
    url: `https://www.minecraft.net/en-us/article/minecraft-${String(e.type).toLowerCase() === 'snapshot' ? 'snapshot-' : 'java-edition-'}${String(e.version).replace(/\./g, '-').replace(/\s+/g, '-')}`,
  }));
  cache = { at: Date.now(), data };
  return data;
}

module.exports = { minecraftNews };
