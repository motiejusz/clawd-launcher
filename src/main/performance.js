'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const instances = require('./instances');
const options = require('./options');
const P = require('./paths');
const { readJson, writeJson } = require('./util');

const GB = 1024 ** 3;

/* Curated Aikar-style G1 flags: well-tested on client + server, cut GC stutter. */
const G1_BASE = [
  '-XX:+UseG1GC', '-XX:+ParallelRefProcEnabled', '-XX:+UnlockExperimentalVMOptions', '-XX:+DisableExplicitGC',
  '-XX:G1NewSizePercent=30', '-XX:G1MaxNewSizePercent=40', '-XX:G1HeapRegionSize=8M', '-XX:G1ReservePercent=20',
  '-XX:G1HeapWastePercent=5', '-XX:G1MixedGCCountTarget=4', '-XX:InitiatingHeapOccupancyPercent=15',
  '-XX:G1MixedGCLiveThresholdPercent=90', '-XX:G1RSetUpdatingPauseTimePercent=5', '-XX:SurvivorRatio=32',
  '-XX:+PerfDisableSharedMem', '-XX:MaxTenuringThreshold=1',
];

const PRESETS = {
  maximum_fps: {
    id: 'maximum_fps',
    jvm: (hw) => [...G1_BASE, '-XX:MaxGCPauseMillis=30', '-XX:+UseStringDeduplication'],
    mods: ['sodium', 'lithium', 'ferrite-core', 'immediatelyfast', 'entityculling', 'modernfix', 'krypton'],
    video: { renderDistance: 10, simulationDistance: 8, particles: 2, maxFps: 260, enableVsync: 'false', entityShadows: 'false', biomeBlendRadius: 1, entityDistanceScaling: '0.75', mipmapLevels: 2, graphicsMode: 0, fancyGraphics: 'false' },
    ram: { frac: 0.4, min: 3, max: 6 },
  },
  competitive: {
    id: 'competitive',
    jvm: () => [...G1_BASE, '-XX:MaxGCPauseMillis=20', '-XX:+AlwaysPreTouch'],
    mods: ['sodium', 'lithium', 'immediatelyfast', 'modernfix', 'krypton'],
    video: { renderDistance: 12, simulationDistance: 8, particles: 2, maxFps: 260, enableVsync: 'false', entityShadows: 'false', biomeBlendRadius: 0, mipmapLevels: 0, graphicsMode: 0, fancyGraphics: 'false' },
    ram: { frac: 0.35, min: 3, max: 5, fixed: true },
  },
  balanced: {
    id: 'balanced',
    jvm: () => [...G1_BASE, '-XX:MaxGCPauseMillis=50'],
    mods: ['sodium', 'lithium', 'ferrite-core', 'immediatelyfast', 'modernfix'],
    video: { renderDistance: 12, simulationDistance: 10, maxFps: 144, enableVsync: 'false' },
    ram: { frac: 0.4, min: 3, max: 6 },
  },
  quality: {
    id: 'quality',
    jvm: () => ['-XX:+UseG1GC', '-XX:+ParallelRefProcEnabled', '-XX:MaxGCPauseMillis=80', '-XX:+UnlockExperimentalVMOptions', '-XX:+DisableExplicitGC', '-XX:G1HeapRegionSize=16M'],
    mods: ['sodium', 'lithium', 'ferrite-core', 'immediatelyfast'],
    video: { renderDistance: 20, simulationDistance: 12, maxFps: 120, graphicsMode: 1, fancyGraphics: 'true', mipmapLevels: 4, biomeBlendRadius: 5 },
    ram: { frac: 0.5, min: 4, max: 10 },
  },
  low_end: {
    id: 'low_end',
    jvm: (hw) => (hw.cores <= 2
      ? ['-XX:+UseSerialGC', '-XX:+DisableExplicitGC', '-Xss1M']
      : ['-XX:+UseG1GC', '-XX:MaxGCPauseMillis=100', '-XX:ParallelGCThreads=2', '-XX:ConcGCThreads=1', '-XX:+DisableExplicitGC']),
    mods: ['sodium', 'lithium', 'ferrite-core', 'modernfix', 'entityculling', 'dynamic-fps'],
    video: { renderDistance: 6, simulationDistance: 5, particles: 2, maxFps: 60, enableVsync: 'true', entityShadows: 'false', biomeBlendRadius: 0, entityDistanceScaling: '0.5', mipmapLevels: 0, graphicsMode: 0, fancyGraphics: 'false' },
    ram: { frac: 0.3, min: 1.5, max: 3 },
  },
  custom: { id: 'custom', jvm: () => [], mods: [], video: null, ram: null },
};

const PERF_MODS = {
  sodium: 'Sodium', lithium: 'Lithium', 'ferrite-core': 'FerriteCore', immediatelyfast: 'ImmediatelyFast',
  entityculling: 'Entity Culling', modernfix: 'ModernFix', krypton: 'Krypton', 'dynamic-fps': 'Dynamic FPS',
};

function hardware(gpu) {
  const cpus = os.cpus() || [];
  return {
    cpu: (cpus[0] && cpus[0].model.trim()) || 'Unknown CPU',
    cores: cpus.length || 1,
    totalRamMB: Math.round(os.totalmem() / 1024 / 1024),
    freeRamMB: Math.round(os.freemem() / 1024 / 1024),
    platform: `${process.platform} ${process.arch}`,
    gpu: gpu || null,
  };
}

/** Choose a heap size in MB from total RAM, the preset and whether the instance is modded. */
function recommendMemoryMB(presetId, { modded = false, totalRamMB = Math.round(os.totalmem() / 1024 / 1024) } = {}) {
  const preset = PRESETS[presetId] || PRESETS.balanced;
  const r = preset.ram || PRESETS.balanced.ram;
  const totalGB = totalRamMB / 1024;
  let gb = Math.min(r.max, Math.max(r.min, totalGB * r.frac)) + (modded ? 1 : 0);
  gb = Math.min(gb, Math.max(1.5, totalGB - 3)); // always leave room for the OS
  gb = Math.max(1.5, gb);
  return Math.round((gb * 1024) / 256) * 256;
}

function launchPlan(inst, settings, hw) {
  const presetId = inst.preset || settings.defaultPreset || 'balanced';
  const preset = PRESETS[presetId] || PRESETS.balanced;
  const memoryMB = inst.memoryMB || recommendMemoryMB(presetId, { modded: inst.loader !== 'vanilla', totalRamMB: hw.totalRamMB });
  const fixed = preset.ram && preset.ram.fixed;
  const jvm = [...preset.jvm(hw)];
  const extra = (inst.jvmArgs || '').trim();
  if (extra) jvm.push(...extra.split(/\s+/));
  return { presetId, memoryMB, minMB: fixed ? memoryMB : Math.min(1024, memoryMB), jvm };
}

/* ----------------------- options.txt tweaks (reversible) ----------------------- */

const backupFile = (id) => path.join(instances.dirOf(id), 'options-backup.json');

function applyVideo(id, presetId) {
  const preset = PRESETS[presetId];
  if (!preset || !preset.video) return { changed: 0 };
  const file = path.join(instances.gameDir(id), 'options.txt');
  const opt = options.read(file);
  const backup = readJson(backupFile(id), null) || { original: {}, missing: [] };
  let changed = 0;
  for (const [k, v] of Object.entries(preset.video)) {
    // Only touch keys that exist (or are safe to create) and remember the original exactly once.
    if (!(k in backup.original) && !backup.missing.includes(k)) {
      if (opt.has(k)) backup.original[k] = opt.get(k); else backup.missing.push(k);
    }
    if (!opt.has(k) && ['graphicsMode', 'fancyGraphics', 'simulationDistance', 'entityDistanceScaling'].includes(k) && !fs.existsSync(file)) continue;
    opt.set(k, String(v));
    changed++;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  options.write(file, opt);
  writeJson(backupFile(id), backup);
  return { changed };
}

function revertVideo(id) {
  const backup = readJson(backupFile(id), null);
  if (!backup) return { restored: 0 };
  const file = path.join(instances.gameDir(id), 'options.txt');
  const opt = options.read(file);
  let restored = 0;
  for (const [k, v] of Object.entries(backup.original)) { opt.set(k, v); restored++; }
  for (const k of backup.missing) if (opt.has(k)) { opt.delete(k); restored++; }
  options.write(file, opt);
  fs.rmSync(backupFile(id), { force: true });
  return { restored };
}

function hasVideoBackup(id) { return fs.existsSync(backupFile(id)); }

/* --------------------------------- benchmarks --------------------------------- */

function recordRun(id, run) {
  instances.mutate(id, (i) => { i.runs = [...(i.runs || []), run].slice(-40); });
}

function benchmarks() {
  const byPreset = {};
  for (const inst of instances.list()) {
    for (const r of inst.runs || []) {
      if (!r.startupMs) continue;
      const k = r.preset;
      byPreset[k] = byPreset[k] || { preset: k, runs: 0, startupMs: 0, peakRamMB: 0, ramRuns: 0, cpuAvg: 0, cpuRuns: 0, fps: 0, fpsRuns: 0 };
      const b = byPreset[k];
      b.runs++; b.startupMs += r.startupMs;
      if (r.peakRamMB) { b.peakRamMB += r.peakRamMB; b.ramRuns++; }
      if (r.avgFps) { b.fps += r.avgFps; b.fpsRuns++; }
      if (r.avgCpu != null) { b.cpuAvg += r.avgCpu; b.cpuRuns++; }
    }
  }
  return Object.values(byPreset).map((b) => ({ preset: b.preset, runs: b.runs, avgStartupMs: Math.round(b.startupMs / b.runs), avgPeakRamMB: b.ramRuns ? Math.round(b.peakRamMB / b.ramRuns) : null, avgFps: b.fpsRuns ? Math.round(b.fps / b.fpsRuns) : null, avgCpu: b.cpuRuns ? Math.round(b.cpuAvg / b.cpuRuns) : null }));
}

module.exports = { PRESETS, PERF_MODS, hardware, recommendMemoryMB, launchPlan, applyVideo, revertVideo, hasVideoBackup, recordRun, benchmarks };
