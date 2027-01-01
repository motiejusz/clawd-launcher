'use strict';
// Local stand-ins for every online service, strict enough to catch protocol mistakes:
// Mojang, Fabric, Forge, NeoForge, Modrinth, Microsoft/Xbox/Minecraft sign-in and the Discord client.
const http = require('http');
const net = require('net');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const AdmZip = require('adm-zip');
const sha = (b, a = 'sha1') => crypto.createHash(a).update(b).digest('hex');
const zip = (o) => { const z = new AdmZip(); for (const [k, v] of Object.entries(o)) z.addFile(k, Buffer.isBuffer(v) ? v : Buffer.from(v)); return z.toBuffer(); };
const modJar = (id, v) => zip({ 'fabric.mod.json': JSON.stringify({ schemaVersion: 1, id, version: v, name: id }) });
const FX = path.join(__dirname, 'fixtures');

function compile() {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'clawd-fx-'));
  execFileSync('javac', ['--release', '8', '-Xlint:-options', '-d', out, ...fs.readdirSync(FX).filter((f) => f.endsWith('.java')).map((f) => path.join(FX, f))], { stdio: 'pipe' });
  const cls = (...names) => Object.fromEntries(names.map((n) => [n + '.class', fs.readFileSync(path.join(out, n + '.class'))]));
  const r = { client: zip(cls('net/minecraft/client/main/Main')), lib: zip(cls('demo/Library')), loader: zip(cls('demo/Loader')), proc: zip({ 'META-INF/MANIFEST.MF': 'Manifest-Version: 1.0\r\nMain-Class: demo.Processor\r\n', ...cls('demo/Processor') }) };
  fs.rmSync(out, { recursive: true, force: true });
  return r;
}

const MODS = [
  ['sodium', 'Sodium', 'The fastest and most compatible rendering optimization mod for Minecraft.', 'jellysquid3', 98000000, 120000, ['optimization']],
  ['lithium', 'Lithium', 'Improves game performance without changing game mechanics.', 'jellysquid3', 72000000, 90000, ['optimization']],
  ['ferrite-core', 'FerriteCore', 'Memory usage optimizations.', 'malte0811', 51000000, 40000, ['optimization']],
  ['iris', 'Iris Shaders', 'A modern shaders mod compatible with existing shader packs.', 'coderbot', 60000000, 70000, ['decoration']],
  ['fabric-api', 'Fabric API', 'Lightweight and modular API providing common hooks.', 'modmuss50', 150000000, 110000, ['library']],
  ['modernfix', 'ModernFix', 'All-in-one performance mod: faster launch, less RAM.', 'embeddedt', 30000000, 30000, ['optimization']],
  ['immediatelyfast', 'ImmediatelyFast', 'Speeds up immediate mode rendering.', 'RK_01', 20000000, 9000, ['optimization']],
  ['entityculling', 'Entity Culling', 'Skips rendering things you cannot see.', 'tr7zw', 30000000, 9000, ['optimization']],
  ['krypton', 'Krypton', 'Optimizes the networking stack.', 'astei', 10000000, 9000, ['optimization']],
  ['dynamic-fps', 'Dynamic FPS', 'Uses fewer resources in the background.', 'juliand665', 10000000, 9000, ['optimization']],
  ['soft-pack', 'Soft Pack', 'A calm 16x resource pack.', 'someone', 100000, 900, ['16x'], 'resourcepack'],
  ['glow-shader', 'Glow Shader', 'Light and quick shader.', 'someone', 100000, 900, ['fantasy'], 'shader'],
].map(([slug, title, description, author, downloads, follows, cats, type = 'mod']) => ({ slug, title, description, author, downloads, follows, cats, type }));

function start({ old = true } = {}) {
  const java = compile();
  const blobs = {}; // path -> bytes
  const ms = { approved: false, declined: false, refresh: new Map(), calls: [], down: false, xerr: null, owned: true, entitled: false, mcTokens: new Map(), name: 'Rolandas', uuid: 'a'.repeat(32), n: 0, badGrant: false, rate: false, skinUploads: 0, cape: 'c1', expires: 86400 };
  const state = { ms, hits: {}, latestSodium: '1.0', corruptLib: false };
  return new Promise((resolve) => {
    let base = '';
    const file = (name, buf) => { blobs['/blob/' + name] = buf; return { url: `${base}/blob/${name}`, sha1: sha(buf), size: buf.length }; };
    const asset = Buffer.from('pling'), aHash = sha(asset);

    const srv = http.createServer((req, res) => {
      const u = new URL(req.url, base); const p = u.pathname; let raw = [];
      req.on('data', (d) => raw.push(d));
      req.on('end', () => {
        raw = Buffer.concat(raw); const body = raw.toString();
        state.hits[p] = (state.hits[p] || 0) + 1;
        const j = (o, code = 200, h = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', ...h }); res.end(JSON.stringify(o)); };
        const html = (s) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(s); };

        /* ---- Microsoft ---- */
        if (p.startsWith('/live/') || p.startsWith('/entra/') || p.startsWith('/xbl') || p.startsWith('/xsts') || p.startsWith('/mcs/')) {
          ms.calls.push(p);
          if (ms.down) return req.socket.destroy();
          const f = new URLSearchParams(body);
          const grant = (scope) => { const who = f.get('grant_type') === 'refresh_token' ? ms.refresh.get(f.get('refresh_token') + ':who') : { uuid: ms.uuid, name: ms.name }; const rt = 'rt' + ++ms.n; ms.refresh.set(rt, true); ms.refresh.set(rt + ':who', who); ms.users = ms.users || {}; ms.users['ms' + ms.n] = who; return j({ token_type: 'bearer', expires_in: 86400, scope, access_token: 'ms' + ms.n, refresh_token: rt }); };
          const LIVE = 'service::user.auth.xboxlive.com::MBI_SSL';
          if (p === '/live/oauth20_connect.srf') { if (f.get('scope') !== LIVE || f.get('client_id') !== '00000000402b5328' || f.get('response_type') !== 'device_code') return j({ error: 'invalid_scope', error_description: 'bad request' }, 400); return j({ user_code: 'ABCD-1234', device_code: 'dev1', verification_uri: 'https://www.microsoft.com/link', interval: 0.1, expires_in: ms.codeLife || 900 }, 200, { 'Set-Cookie': 'uaid=42; path=/' }); }
          if (p === '/entra/devicecode') { if (f.get('scope') !== 'XboxLive.signin offline_access') return j({ error: 'invalid_scope' }, 400); return j({ user_code: 'ENTR-0001', device_code: 'dev2', verification_uri: 'https://www.microsoft.com/link', interval: 0.1, expires_in: 900 }); }
          if (p === '/live/oauth20_authorize.srf') { if (u.searchParams.get('scope') !== LIVE) return html('bad scope'); const back = `${u.searchParams.get('redirect_uri')}?`; return html(`<title>Sign in</title><body style="font:16px sans-serif;padding:40px"><h2>Mock Microsoft</h2><p><a id="ok" href="${back}code=C0DE&state=${u.searchParams.get('state')}">Sign in</a></p><p><a id="no" href="${back}error=access_denied">Cancel</a></p>`); }
          if (p === '/live/oauth20_desktop.srf') return html('done');
          if (p === '/live/oauth20_token.srf' || p === '/entra/token') {
            const g = f.get('grant_type');
            if (g === 'authorization_code') return f.get('code') === 'C0DE' && f.get('redirect_uri') === `${base}/live/oauth20_desktop.srf` ? grant(LIVE) : j({ error: 'invalid_grant' }, 400);
            if (g === 'urn:ietf:params:oauth:grant-type:device_code') {
              if (p.startsWith('/live') && !/uaid=42/.test(req.headers.cookie || '')) return j({ error: 'invalid_request', error_description: 'cookie missing' }, 400);
              if (ms.declined) return j({ error: 'authorization_declined' }, 400);
              return ms.approved ? grant(LIVE) : j({ error: 'authorization_pending', error_description: 'waiting' }, 400);
            }
            if (g === 'refresh_token') { const rt = f.get('refresh_token'); if (ms.badGrant || !ms.refresh.get(rt)) return j({ error: 'invalid_grant', error_description: 'AADSTS70000: expired' }, 400); ms.refresh.set(rt, false); return grant(LIVE); } // rotation: each token works once
            return j({ error: 'unsupported_grant_type' }, 400);
          }
          if (p === '/xbl') { const t = JSON.parse(body).Properties.RpsTicket; if (!/^(t=|d=)ms\d+$/.test(t)) return j({}, 401); ms.ticket = t; return j({ Token: 'user:' + t.slice(2) }); }
          if (p === '/xsts') { const b = JSON.parse(body); if (ms.xerr) return j({ XErr: ms.xerr, Redirect: '' }, 401); if (b.RelyingParty !== 'rp://api.minecraftservices.com/' || !b.Properties.UserTokens[0].startsWith('user:')) return j({}, 400); return j({ Token: 'xsts:' + b.Properties.UserTokens[0].slice(5), DisplayClaims: { xui: [{ uhs: 'UHS' }] } }); }
          if (p === '/mcs/authentication/login_with_xbox') { if (ms.rate) return j({}, 429); if (ms.notApproved) return j({ errorMessage: 'Invalid app registration, see https://aka.ms/AppRegInfo' }, 403); const im = /^XBL3\.0 x=UHS;xsts:(ms\d+)$/.exec(JSON.parse(body).identityToken); if (!im) return j({}, 401); const tok = `h.${Buffer.from(JSON.stringify({ xuid: '2535', n: ++ms.n })).toString('base64url')}.s`; ms.mcTokens.set(tok, ms.users[im[1]]); return j({ username: 'x', access_token: tok, expires_in: ms.expires }); }
          const me = ms.mcTokens.get((req.headers.authorization || '').replace('Bearer ', '')); if (!me) return j({}, 401);
          const prof = { id: me.uuid, name: me.name, skins: [{ id: 's', state: 'ACTIVE', url: 'http://textures.minecraft.net/texture/x', variant: 'CLASSIC' }], capes: [{ id: 'c1', state: ms.cape === 'c1' ? 'ACTIVE' : 'INACTIVE', url: 'http://textures.minecraft.net/texture/c', alias: 'Migrator' }, { id: 'c2', state: ms.cape === 'c2' ? 'ACTIVE' : 'INACTIVE', url: 'http://textures.minecraft.net/texture/d', alias: 'Vanilla' }] };
          if (p === '/mcs/minecraft/profile') return ms.owned ? j(prof) : j({ error: 'NOT_FOUND' }, 404);
          if (p === '/mcs/entitlements/mcstore') return j({ items: ms.entitled ? [{ name: 'game_minecraft' }] : [] });
          if (p === '/mcs/minecraft/profile/skins') { if (!/name="variant"[\s\S]*slim|name="variant"[\s\S]*classic/.test(raw.toString('latin1'))) return j({}, 400); ms.skinUploads++; return j(prof); }
          if (p === '/mcs/minecraft/profile/capes/active') { ms.cape = req.method === 'DELETE' ? null : JSON.parse(body).capeId; return j(prof); }
          return j({}, 404);
        }

        /* ---- Mojang session service ---- */
        if (p === '/session/session/minecraft/join') { const b = JSON.parse(body); const who = ms.mcTokens.get(b.accessToken); if (!who || who.uuid !== b.selectedProfile) return j({ error: 'ForbiddenOperationException', errorMessage: 'Invalid token' }, 403); if (ms.noMultiplayer) return j({ error: 'InsufficientPrivilegesException' }, 403); (ms.joined = ms.joined || new Map()).set(b.serverId, who); res.writeHead(204); return res.end(); }
        if (p === '/session/session/minecraft/hasJoined') { const who = (ms.joined || new Map()).get(u.searchParams.get('serverId')); if (!who || who.name.toLowerCase() !== u.searchParams.get('username').toLowerCase()) { res.writeHead(204); return res.end(); } return j({ id: who.uuid, name: who.name, properties: [] }); }
        if (p.startsWith('/session/session/minecraft/profile/')) return j({ id: p.split('/').pop(), name: 'x', properties: [{ name: 'textures', value: Buffer.from(JSON.stringify({ textures: { SKIN: { url: 'http://textures.minecraft.net/texture/x' } } })).toString('base64') }] });
        if (p.startsWith('/textures/texture/')) { const n = p.split('/').pop(); res.setHeader('Content-Type', 'image/png'); return res.end(fs.readFileSync(path.join(FX, n === 'x' ? 'skin.png' : `cape-${n}.png`))); }

        /* ---- Mojang ---- */
        if (p === '/mojang/manifest') return j({ latest: { release: '1.21.11', snapshot: '26.1-snapshot-2' }, versions: ['26.1-snapshot-2', '1.21.11', '1.21.10', '1.21.4', '1.21.1', '1.20.6', '1.20.1', '1.19.4', '1.16.5', '1.12.2', '1.8.9'].map((id) => ({ id, type: id.includes('snap') ? 'snapshot' : 'release', url: `${base}/mojang/v/${id}.json`, releaseTime: '2025-01-01' })) });
        if (p.startsWith('/mojang/v/')) {
          const id = decodeURIComponent(p.slice(10, -5)); const legacy = id === '1.8.9';
          const common = { id, type: 'release', mainClass: 'net.minecraft.client.main.Main', javaVersion: { majorVersion: 21 }, assetIndex: { id: legacy ? '1.8' : '27', ...file('index.json', Buffer.from(JSON.stringify({ objects: { 'minecraft/sounds/pling.ogg': { hash: aHash, size: asset.length } } }))) }, downloads: { client: file('client.jar', java.client) }, logging: { client: { argument: '-Dlog4j.configurationFile=${path}', file: { id: 'client.xml', ...file('client.xml', Buffer.from('<Configuration/>')) }, type: 'log4j2-xml' } } };
          const l = file('demo-library-1.jar', java.lib); if (state.corruptLib) l.sha1 = '0'.repeat(40);
          const libs = [{ name: 'demo:library:1', downloads: { artifact: { path: 'demo/library/1/library-1.jar', ...l } } }, { name: 'demo:other-os:1', rules: [{ action: 'allow', os: { name: process.platform === 'darwin' ? 'windows' : 'osx' } }], downloads: { artifact: { path: 'demo/no/no.jar', url: `${base}/nope`, sha1: 'x', size: 1 } } }];
          if (legacy) { libs.push({ name: 'demo:native:1', natives: { linux: 'natives-linux', windows: 'natives-windows', osx: 'natives-osx' }, extract: { exclude: ['META-INF/'] }, downloads: { classifiers: Object.fromEntries(['linux', 'windows', 'osx'].map((o) => [`natives-${o}`, { path: `demo/native/1/native-1-natives-${o}.jar`, ...file('native.jar', zip({ 'liblwjgl.so': 'native!', 'META-INF/X': 'x' })) }])) } }); return j({ ...common, libraries: libs, minecraftArguments: '--username ${auth_player_name} --version ${version_name} --gameDir ${game_directory} --assetsDir ${assets_root} --assetIndex ${assets_index_name} --uuid ${auth_uuid} --accessToken ${auth_access_token} --userProperties ${user_properties} --userType ${user_type}' }); }
          return j({ ...common, libraries: libs, arguments: { jvm: [{ rules: [{ action: 'allow', os: { name: 'osx' } }], value: ['-XstartOnFirstThread'] }, '-Djava.library.path=${natives_directory}', '-Dminecraft.launcher.brand=${launcher_name}', '-cp', '${classpath}'], game: ['--username', '${auth_player_name}', '--version', '${version_name}', '--gameDir', '${game_directory}', '--assetsDir', '${assets_root}', '--assetIndex', '${assets_index_name}', '--uuid', '${auth_uuid}', '--accessToken', '${auth_access_token}', '--clientId', '${clientid}', '--xuid', '${auth_xuid}', '--versionType', '${version_type}', { rules: [{ action: 'allow', features: { is_demo_user: true } }], value: '--demo' }, { rules: [{ action: 'allow', features: { has_custom_resolution: true } }], value: ['--width', '${resolution_width}', '--height', '${resolution_height}'] }, { rules: [{ action: 'allow', features: { is_quick_play_singleplayer: true } }], value: ['--quickPlaySingleplayer', '${quickPlaySingleplayer}'] }, { rules: [{ action: 'allow', features: { is_quick_play_multiplayer: true } }], value: ['--quickPlayMultiplayer', '${quickPlayMultiplayer}'] }] } });
        }
        if (p === `/assets/${aHash.slice(0, 2)}/${aHash}`) return res.end(asset);
        if (p === '/mojang/news') return j({ version: 1, entries: [{ title: 'Minecraft Java Edition 1.21.11', type: 'release', version: '1.21.11', shortText: 'The final drop of the year.', image: { url: '' } }, { title: 'Snapshot 26.1-2', type: 'snapshot', version: '26.1-snapshot-2', shortText: 'Next preview.', image: { url: '' } }] });

        /* ---- loaders ---- */
        let m;
        if ((m = /^\/(fabric|quilt)\/versions\/loader\/([^/]+)(?:\/([^/]+)\/profile\/json)?$/.exec(p))) return m[3] ? j({ id: 'x', inheritsFrom: m[2], type: 'release', mainClass: 'demo.Loader', arguments: { game: [], jvm: ['-DFabricMcEmu= net.minecraft.client.main.Main '] }, libraries: [{ name: 'demo:loader:1', url: `${base}/maven/`, sha1: sha(java.loader), size: java.loader.length }] }) : j([{ loader: { version: '0.18.1', stable: true } }, { loader: { version: '0.18.0', stable: true } }]);
        if (p === '/maven/demo/loader/1/loader-1.jar') return res.end(java.loader);
        if (p === '/forge/promos') return j({ promos: { '1.20.1-recommended': '47.4.0', '1.20.1-latest': '47.4.10', '1.21.1-latest': '52.1.0' } });
        if (p === '/neoforge/versions') return j({ versions: ['20.4.1', '21.1.200', '21.1.201', '21.11.1-beta'] });
        if ((m = /\/((?:neo)?forge)-([^/]+)-installer\.jar(\.sha1)?$/.exec(p))) {
          const neo = m[1] === 'neoforge'; const mc = neo ? '1.21.1' : m[2].split('-')[0]; const id = neo ? `neoforge-${m[2]}` : `${mc}-forge-${m[2].split('-')[1]}`;
          if (!state.installers) state.installers = {};
          const jar = (state.installers[m[2]] = state.installers[m[2]] || zip({
            'install_profile.json': JSON.stringify({ spec: 1, json: '/version.json', minecraft: mc, data: { PATCHED: { client: '[demo:patched:1:client]', server: '' }, PATCHED_SHA: { client: `'${sha(java.client)}'`, server: '' }, BINPATCH: { client: '/data/client.lzma', server: '' } }, processors: [{ sides: ['server'], jar: 'demo:processor:1', classpath: [], args: ['fail'] }, { jar: 'demo:processor:1', classpath: ['demo:library:1'], args: ['--in', '{MINECRAFT_JAR}', '--out', '{PATCHED}', '--patch', '{BINPATCH}'], outputs: { '{PATCHED}': '{PATCHED_SHA}' } }], libraries: [{ name: 'demo:processor:1', downloads: { artifact: { path: 'demo/processor/1/processor-1.jar', ...file('processor.jar', java.proc) } } }, { name: 'demo:library:1', downloads: { artifact: { path: 'demo/library/1/library-1.jar', ...file('demo-library-1.jar', java.lib) } } }] }),
            'version.json': JSON.stringify({ id, inheritsFrom: mc, type: 'release', mainClass: 'demo.Loader', arguments: { game: ['--launchTarget', 'client'], jvm: ['-DignoreList=x,${version_name}.jar', '-DlibraryDirectory=${library_directory}', '-DmergeModules=a${classpath_separator}b'] }, libraries: [{ name: 'demo:loader:2', downloads: { artifact: { path: 'demo/loader/2/loader-2.jar', url: '', sha1: sha(java.loader), size: java.loader.length } } }] }),
            'data/client.lzma': 'PATCHDATA', 'maven/demo/loader/2/loader-2.jar': java.loader,
          }));
          return res.end(m[3] ? sha(jar) : jar);
        }

        /* ---- Modrinth ---- */
        const ext = (t) => (t === 'mod' ? 'jar' : 'zip');
        const sodiumVersions = state.latestSodium === '1.0' ? ['1.0'] : ['2.0', '1.0'];
        const bytes = (x, v) => { const k = `${x.slug}-${v}.${ext(x.type)}`; const b = blobs['/blob/' + k] || (x.type === 'mod' ? modJar(x.slug, v) : zip({ 'pack.mcmeta': '{"pack":{"pack_format":1,"description":"x"}}' })); return { k, ...file(k, b), sha512: sha(b, 'sha512') }; };
        const ver = (x, v) => { const b = bytes(x, v); return { id: `${x.slug}-v${v}`, project_id: x.slug + '-id', name: v, version_number: v, version_type: 'release', loaders: x.type === 'mod' ? ['fabric', 'quilt'] : x.type === 'shader' ? ['iris'] : ['minecraft'], game_versions: ['1.21.11', '1.21.4', '1.21.1', '1.20.1'], date_published: v === '2.0' ? '2026-02-01T00:00:00Z' : '2026-01-01T00:00:00Z', downloads: 1, files: [{ url: b.url, filename: b.k, primary: true, size: b.size, hashes: { sha1: b.sha1, sha512: b.sha512 } }], dependencies: x.slug === 'sodium' ? [{ project_id: 'fabric-api-id', dependency_type: 'required' }] : [] }; };
        const proj = (x) => ({ id: x.slug + '-id', slug: x.slug, title: x.title, description: x.description, body: `# ${x.title}\n\n${x.description} **Well tested.**\n\n- Works with Fabric\n- Open source\n\n> Requires a mod loader\n\nSee [the wiki](https://github.com/example/wiki).`, icon_url: '', project_type: x.type, downloads: x.downloads, followers: x.follows, categories: x.cats, loaders: x.type === 'mod' ? ['fabric', 'quilt'] : x.type === 'shader' ? ['iris'] : ['minecraft'], game_versions: ['1.21.11', '1.21.4'], gallery: [], license: { name: 'LGPL-3.0' }, source_url: 'https://github.com/example/src', updated: '2026-01-01' });
        const versionsOf = (x) => (x.slug === 'sodium' ? sodiumVersions : ['1.0']).map((v) => ver(x, v));
        if (p === '/modrinth/search') {
          const q = (u.searchParams.get('query') || '').toLowerCase(); const fac = u.searchParams.get('facets') || '';
          const type = (/project_type:(\w+)/.exec(fac) || [])[1]; const cat = MODS.map((x) => x.cats[0]).find((c) => fac.includes(`categories:${c}`));
          const list = MODS.filter((x) => (!type || x.type === type) && (!q || x.title.toLowerCase().includes(q)) && (!cat || x.cats.includes(cat)));
          return j({ total_hits: list.length, hits: list.slice(Number(u.searchParams.get('offset') || 0)).map((x) => ({ project_id: x.slug + '-id', slug: x.slug, title: x.title, description: x.description, icon_url: '', author: x.author, downloads: x.downloads, follows: x.follows, display_categories: x.cats, project_type: x.type, versions: ['1.21.11'] })) });
        }
        if (p === '/modrinth/tag/category') return j(['optimization', 'decoration', 'library', 'adventure', 'utility', 'technology', 'magic', 'worldgen'].map((name) => ({ name, project_type: 'mod', header: 'categories', icon: '' })));
        if (p === '/modrinth/projects') return j(JSON.parse(u.searchParams.get('ids')).map((id) => MODS.find((x) => x.slug + '-id' === id || x.slug === id)).filter(Boolean).map(proj));
        if (p === '/modrinth/version_files') return j(Object.fromEntries(JSON.parse(body).hashes.flatMap((h) => MODS.flatMap((x) => ['1.0', '2.0'].map((v) => ver(x, v))).filter((v) => v.files[0].hashes.sha1 === h).map((v) => [h, v]))));
        if (p === '/modrinth/version_files/update') return j(Object.fromEntries(JSON.parse(body).hashes.flatMap((h) => MODS.filter((x) => ['1.0', '2.0'].some((v) => ver(x, v).files[0].hashes.sha1 === h)).map((x) => [h, versionsOf(x)[0]]))));
        if ((m = /^\/modrinth\/version\/(.+)$/.exec(p))) { const v = MODS.flatMap(versionsOf).find((x) => x.id === m[1]); return v ? j(v) : j({}, 404); }
        if ((m = /^\/modrinth\/project\/([^/]+?)(\/version|\/members)?$/.exec(p))) {
          const x = MODS.find((y) => y.slug === m[1] || y.slug + '-id' === m[1]); if (!x) return j({}, 404);
          if (m[2] === '/members') return j([{ role: 'Owner', user: { username: x.author } }]);
          return j(m[2] ? versionsOf(x) : proj(x));
        }
        if (blobs[p]) { res.setHeader('Content-Length', blobs[p].length); return res.end(blobs[p]); }
        res.statusCode = 404; res.end('{}');
      });
    });
    srv.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${srv.address().port}`;
      const env = {
        CLAWD_MOJANG_MANIFEST: `${base}/mojang/manifest`, CLAWD_MOJANG_NEWS: `${base}/mojang/news`, CLAWD_MOJANG_ASSETS: `${base}/assets`, CLAWD_MOJANG_LIBRARIES: `${base}/maven/`, CLAWD_FABRIC_META: `${base}/fabric`, CLAWD_QUILT_META: `${base}/quilt`,
        CLAWD_FORGE_PROMOS: `${base}/forge/promos`, CLAWD_FORGE_MAVEN: `${base}/forgemaven`, CLAWD_NEOFORGE_VERSIONS: `${base}/neoforge/versions`, CLAWD_NEOFORGE_MAVEN: `${base}/neomaven`, CLAWD_MODRINTH: `${base}/modrinth`, CLAWD_ADOPTIUM: `${base}/adoptium`,
        CLAWD_LIVE: `${base}/live`, CLAWD_ENTRA: `${base}/entra`, CLAWD_XBL_USER: `${base}/xbl`, CLAWD_XSTS: `${base}/xsts`, CLAWD_MC_SERVICES: `${base}/mcs`, CLAWD_TEXTURES: `${base}/textures`, CLAWD_SESSION: `${base}/session`, CLAWD_TEST_KEYRING: '1',
      };
      resolve({ base, state, ms, env, close: () => { srv.closeAllConnections(); srv.close(); } });
    });
  });
}

/** A fake Discord client on the real IPC socket; records every presence it is given. */
function discord(dir) {
  const seen = []; const socks = new Set();
  const srv = net.createServer((s) => {
    socks.add(s); let buf = Buffer.alloc(0);
    const send = (op, o) => { const d = Buffer.from(JSON.stringify(o)); const hd = Buffer.alloc(8); hd.writeUInt32LE(op, 0); hd.writeUInt32LE(d.length, 4); s.write(Buffer.concat([hd, d])); };
    s.on('error', () => {});
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 8 && buf.length >= 8 + buf.readUInt32LE(4)) {
        const op = buf.readUInt32LE(0), n = buf.readUInt32LE(4); const o = JSON.parse(buf.subarray(8, 8 + n)); buf = buf.subarray(8 + n);
        if (op === 0) send(1, { cmd: 'DISPATCH', evt: 'READY', data: { v: 1, config: { cdn_host: 'cdn.discordapp.com', api_endpoint: '//discord.com/api', environment: 'production' }, user: { id: '1', username: 'tester' } } });
        else if (op === 1) { if (o.cmd === 'SET_ACTIVITY') seen.push(o.args.activity || null); send(1, { cmd: o.cmd, nonce: o.nonce, evt: null, data: o.args && o.args.activity ? o.args.activity : {} }); }
      }
    });
  });
  return new Promise((r) => srv.listen(path.join(dir, 'discord-ipc-0'), () => r({ seen, close: () => { for (const s of socks) s.destroy(); srv.close(); } })));
}
module.exports = { start, discord };
