'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const game = require('./game');
const P = require('./paths');
const store = require('./store');
const bus = require('./bus');
const instances = require('./instances');
const versions = require('./versions');
const java = require('./java');
const auth = require('./auth');
const perf = require('./performance');
const modrinth = require('./modrinth');
const discord = require('./discord');
const bridge = require('./bridge');
const clientmod = require('./clientmod');
const diagnostics = require('./diagnostics');
const { ensureDir } = require('./util');

const running = new Map(); // instanceId -> run
let hardwareInfo = null;
const setGpu = (gpu) => { hardwareInfo = perf.hardware(gpu); };
const hw = () => hardwareInfo || perf.hardware(null);

const status = (id, stage, message, extra = {}) => bus.emit('launch:status', { id, stage, message, ...extra });
const notify = (level, title, body) => bus.emit('notify', { level, title, body, at: Date.now() });

const STARTED_RE = /Sound engine started|OpenAL initialized|Backend library: LWJGL/i;

/** Install / refresh the performance mods chosen by the instance's preset. Non-fatal. */
async function ensurePerfMods(inst, settings, force = false) {
  if ((!settings.autoPerfMods && !force) || !inst.perfMods || inst.loader === 'vanilla') return;
  const preset = perf.PRESETS[inst.preset] || perf.PRESETS.balanced;
  if (inst.preset === 'custom') return;
  const wanted = preset.mods;
  // mods from a previous preset that this one does not use are taken out again
  const dropped = (inst.installedPerfMods || []).filter((t) => !t.dependency && !wanted.includes(t.slug));
  for (const d of dropped) { try { instances.removeContent(inst.id, 'mods', d.file); } catch {} }
  const tracked = (inst.installedPerfMods || []).filter((t) => !dropped.includes(t));
  if (dropped.length) instances.mutate(inst.id, (i) => { i.installedPerfMods = tracked; });
  const have = new Set(tracked.filter((t) => fs.existsSync(path.join(instances.contentDir(inst.id, 'mods'), t.file))).map((t) => t.slug));
  // mods the user installed themselves are left alone
  const mine = Object.values(instances.contentMap(inst.id)).map((x) => x.slug);
  const todo = wanted.filter((s) => !have.has(s) && !mine.includes(s));
  if (!todo.length) return;
  if (!force) status(inst.id, 'perfmods', 'Installing performance mods');
  const added = [...tracked];
  const missing = [];
  for (const slug of todo) {
    try {
      const r = await modrinth.install({ instanceId: inst.id, projectId: slug });
      for (const i of r.installed) added.push({ slug: i.slug, projectId: i.projectId, file: i.file, title: i.title, dependency: i.dependency, preset: inst.preset });
      for (const w of r.warnings) missing.push(w);
    } catch (e) {
      if (e.offline) break; // offline: skip quietly, game still starts
      missing.push(String(e.message || e));
    }
  }
  instances.mutate(inst.id, (i) => { i.installedPerfMods = added; });
  if (missing.length) notify('info', 'Some performance mods were skipped', missing.join('\n'));
}

function removePerfMods(id) {
  const inst = instances.get(id);
  let removed = 0;
  for (const m of inst.installedPerfMods || []) {
    try { instances.removeContent(id, 'mods', m.file); removed++; } catch {}
  }
  instances.mutate(id, (i) => { i.installedPerfMods = []; i.perfMods = false; });
  return { removed };
}

async function launch(instanceId, opts = {}) {
  if (running.has(instanceId)) throw new Error('This instance is already running');
  const settings = store.get();
  const inst = instances.get(instanceId);
  const emit = (stage, msg, extra) => status(instanceId, stage, msg, extra);
  const run = { id: instanceId, startedAt: Date.now(), child: null, stage: 'preparing', log: [], samples: [], startupMs: null };
  running.set(instanceId, run);
  bus.emit('running', listRunning());

  try {
    emit('preparing', 'Getting ready');

    // 1. account
    let account;
    try { account = await auth.launchAuth(opts.accountId); } catch (e) {
      if (e.code === 'NO_ACCOUNT') throw new Error('Sign in with a Microsoft account first (Settings, Accounts).');
      if (e.code === 'SESSION_EXPIRED') throw new Error(`The sign-in for ${e.account} ended. Sign in again in Settings, Accounts.`);
      throw e;
    }
    if (account.offline) notify('info', 'Playing offline', 'No connection to Microsoft. Singleplayer works; online servers need a connection.');

    // 2. Java
    emit('java', 'Checking Java');
    const major = await versions.javaMajorFor(inst.mcVersion);
    const jv = await java.resolve({ major, customPath: inst.javaPath || settings.javaPath, auto: settings.autoJava });

    // 3. loader and game files
    const onProgress = (label, current, total) => emit('downloading', label, { current, total });
    emit('loader', 'Preparing game files');
    const { versionId, loaderVersion } = await versions.installLoader(inst, { java: jv.path, onProgress });
    if (loaderVersion && !inst.loaderVersion) instances.mutate(instanceId, (i) => { i.loaderVersion = loaderVersion; });
    const gameDir = instances.gameDir(instanceId);
    ensureDir(gameDir);
    const files = await game.ensureFiles(versionId, gameDir, { onProgress });

    // 4. performance
    await ensurePerfMods(instances.get(instanceId), settings);
    const fresh = instances.get(instanceId);
    let withMod = false;
    try { withMod = settings.clawdMod && clientmod.prepare(fresh); if (!settings.clawdMod) clientmod.prepare({ ...fresh, clawdMod: false }); } catch (e) { notify('warn', 'The in-game Clawd menu could not be added', String(e.message || e)); }
    run.withMod = withMod;
    const plan = perf.launchPlan(fresh, settings, hw());
    for (const issue of instances.diagnoseMods(instanceId)) if (issue.level === 'error') notify('warn', 'Mod problem detected', issue.message);

    // 5. safety backups
    if (settings.autoBackupWorlds && fresh.autoBackup) { emit('backup', 'Backing up worlds'); try { instances.backupAllWorlds(instanceId, 'auto'); } catch (e) { notify('warn', 'A world could not be backed up', String(e.message || e)); } }
    if (run.cancelled) throw Object.assign(new Error('Cancelled'), { cancelled: true });

    // 6. start
    const res = fresh.resolution || {};
    let world = opts.world;
    if (world && !game.supportsWorldJoin(files.v)) { world = null; notify('info', 'Opening the main menu', 'Minecraft can jump straight into a world from version 1.20 on.'); }
    const args = game.buildArgs(files, { auth: account, gameDir, memoryMB: plan.memoryMB, minMB: plan.minMB, jvm: plan.jvm, fullscreen: !!res.fullscreen, width: res.width || 1280, height: res.height || 720, server: opts.server, world });

    if (withMod) { run.ticket = await bridge.ticket(instanceId); args.unshift(`-Dclawd.bridge=${run.ticket.value}`, `-Dclawd.lang=${settings.language}`, `-Dclawd.colors=${(settings.gameColors || []).map((c) => c.slice(1)).join(',')}`); }

    const logFile = path.join(instances.dirOf(instanceId), 'launcher-output.log');
    fs.writeFileSync(logFile, `# Clawd Launcher ${new Date().toISOString()}\n# ${jv.path}\n# ${versionId} preset=${plan.presetId} memory=${plan.memoryMB}M\n`);
    // Normally the sound engine line marks a finished start. With sound off it never appears, so a minute of running counts too (but is not benchmarked).
    const started = (measured) => { if (run.playing) return; run.playing = true; if (withMod && !fresh.clawdOk) instances.mutate(instanceId, (i) => { i.clawdOk = true; }); if (measured) run.startupMs = Date.now() - run.spawnedAt; emit('running', 'Playing', { startupMs: run.startupMs }); };
    const pending = [];
    let flush = null;
    const reader = game.logReader((line) => {
      fs.appendFile(logFile, line + '\n', () => {});
      run.log.push(line); if (run.log.length > 600) run.log.shift();
      pending.push(line);
      if (STARTED_RE.test(line)) started(true);
      let m;
      if (bridge.linked(instanceId)) { /* the mod reports the server itself */ } else if ((m = /Connecting to (\S+?), (\d+)/.exec(line))) discord.setState({ activity: 'multiplayer', server: m[1].replace(/\.$/, '') });
      else if (/Starting integrated minecraft server/i.test(line)) discord.setState({ activity: 'singleplayer', server: null });
      else if (/Stopping singleplayer server|Disconnected from|Stopping server|Disconnecting from server/i.test(line)) discord.setState({ activity: 'menu', server: null });
      if (!flush) flush = setTimeout(() => { flush = null; bus.emit('launch:log', { id: instanceId, lines: pending.splice(0) }); }, 250);
    });

    emit('starting', 'Starting Minecraft');
    run.spawnedAt = Date.now();
    const child = game.start(jv.path, args, gameDir);
    await new Promise((resolve, reject) => { child.once('spawn', resolve); child.once('error', (e) => reject(new Error(`Minecraft could not be started: ${e.message}`))); });
    run.child = child;
    run.pid = child.pid;
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', reader); child.stderr.on('data', reader);
    bus.emit('running', listRunning());

    discord.setState({ mode: 'playing', instance: fresh.name, mcVersion: fresh.mcVersion, loader: fresh.loader, startedAt: run.spawnedAt, activity: 'menu', server: null });
    if (opts.server) store.set({ recentServers: [opts.server, ...store.get().recentServers.filter((s) => s !== opts.server)].slice(0, 6) });
    behaviourOnLaunch(settings);
    sampleLoop(run, plan, child);
    run.startTimer = setTimeout(() => started(false), 60000);
    child.on('close', (code, signal) => finish(instanceId, run, plan, code, signal));
    return { pid: child.pid, plan };
  } catch (e) {
    running.delete(instanceId);
    bus.emit('running', listRunning());
    emit(e.cancelled ? 'closed' : 'error', String(e.message || e));
    discord.reset();
    if (e.cancelled) return { cancelled: true };
    throw e;
  }
}

function behaviourOnLaunch(settings) {
  if (settings.onLaunch === 'minimize') bus.emit('window', 'minimize');
  else if (settings.onLaunch === 'close') bus.emit('window', 'hide');
}

function sampleLoop(run, plan, child) {
  let pidusage;
  try { pidusage = require('pidusage'); } catch { return; }
  const cores = Math.max(1, os.cpus().length);
  run.timer = setInterval(async () => {
    try {
      const s = await pidusage(child.pid);
      const sample = { cpu: Math.min(100, Math.round(s.cpu / cores)), memMB: Math.round(s.memory / 1048576), t: Date.now() };
      run.samples.push(sample);
      if (run.samples.length > 3000) run.samples.shift();
      bus.emit('monitor:game', { id: run.id, ...sample, heapMB: plan.memoryMB });
    } catch {}
  }, 2000);
}

const avg = (l) => (l && l.length ? Math.round(l.reduce((a, b) => a + b, 0) / l.length) : null);
bus.on('game:fps', ({ id, fps, low }) => { const r = running.get(id); if (!r || !fps) return; (r.fps = r.fps || []).push(fps); if (low) (r.lows = r.lows || []).push(low); bus.emit('monitor:fps', { id, fps, low }); });
bus.on('game:server', ({ server }) => discord.setState(server === 'singleplayer' ? { activity: 'singleplayer', server: null } : server ? { activity: 'multiplayer', server } : { activity: 'menu', server: null }));

function finish(id, run, plan, code, signal) {
  const settings = store.get();
  if (run.timer) clearInterval(run.timer);
  clearTimeout(run.startTimer);
  if (run.ticket) run.ticket.end();
  running.delete(id);
  const durMs = Date.now() - run.spawnedAt;
  const inst = (() => { try { return instances.get(id); } catch { return null; } })();
  const crashed = !run.stopped && code !== 0 && !(signal === 'SIGTERM');
  if (inst) {
    const samples = run.samples.filter((s) => s.t - run.spawnedAt > 20000); // ignore load spike for the averages
    const use = samples.length ? samples : run.samples;
    perf.recordRun(id, {
      at: Date.now(), preset: plan.presetId, memoryMB: plan.memoryMB, startupMs: run.startupMs, playMs: durMs, exitCode: code,
      peakRamMB: run.samples.reduce((m, s) => Math.max(m, s.memMB), 0) || null,
      avgFps: avg(run.fps), lowFps: avg(run.lows),
      avgCpu: use.length ? Math.round(use.reduce((a, s) => a + s.cpu, 0) / use.length) : null,
    });
    instances.mutate(id, (i) => { i.playtimeMs = (i.playtimeMs || 0) + (run.playing ? durMs : 0); i.sessions = (i.sessions || 0) + (run.playing ? 1 : 0); i.lastPlayed = Date.now(); });
  }
  let problems = [];
  if (crashed) {
    let text = run.log.slice(-400).join('\n') + `\nExit code ${code}`;
    try { const c = instances.logs(id).find((l) => l.kind === 'crash'); if (c && Date.now() - c.modified < 60000) text += '\n' + fs.readFileSync(c.path, 'utf8').slice(0, 60000); } catch {}
    problems = diagnostics.diagnose(text);
    // The in-game menu must never stand between a player and the game: if it is to blame, or the very first start with it fails, it goes.
    if (run.withMod && inst && (clientmod.blamed(text) || (!run.playing && !inst.clawdOk))) { instances.mutate(id, (i) => { i.clawdMod = false; }); notify('warn', 'In-game Clawd menu switched off', `It may have stopped ${inst.name} from starting. Press Play again; you can turn it back on in the instance settings.`); }
    notify('error', `${inst ? inst.name : 'Minecraft'} closed unexpectedly`, problems[0] ? problems[0].title : `Exit code ${code}`);
  }
  bus.emit('launch:status', { id, stage: crashed ? 'crashed' : 'closed', message: crashed ? 'Minecraft crashed' : 'Closed', code, problems });
  bus.emit('running', listRunning());
  discord.reset();
  bus.emit('stats-changed');
  if (!running.size && settings.reopenOnExit) bus.emit('window', 'show');
}

function stop(id) {
  const r = running.get(id);
  if (!r) return;
  if (r.child) { r.stopped = true; r.child.kill(); } else r.cancelled = true; // still preparing: stop before the game opens
}

function listRunning() {
  return [...running.values()].map((r) => ({ id: r.id, startedAt: r.startedAt, stage: r.stage, mod: !!r.withMod, startupMs: r.startupMs, pid: r.pid || null }));
}
function logOf(id) { const r = running.get(id); return r ? r.log.slice(-300) : []; }

module.exports = { launch, stop, listRunning, logOf, ensurePerfMods, removePerfMods, setGpu, hw };
