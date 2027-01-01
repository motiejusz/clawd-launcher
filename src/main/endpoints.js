'use strict';
// All remote endpoints in one place. Env overrides exist for the test suite only and are ignored in installed builds.
let packaged = false;
try { packaged = !!require('electron').app.isPackaged; } catch {}
const e = packaged ? {} : process.env;
module.exports = {
  MOJANG_MANIFEST: e.CLAWD_MOJANG_MANIFEST || 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json',
  MOJANG_NEWS: e.CLAWD_MOJANG_NEWS || 'https://launchercontent.mojang.com/v2/javaPatchNotes.json',
  MOJANG_CONTENT: e.CLAWD_MOJANG_CONTENT || 'https://launchercontent.mojang.com',
  MOJANG_ASSETS: e.CLAWD_MOJANG_ASSETS || 'https://resources.download.minecraft.net',
  MOJANG_LIBRARIES: e.CLAWD_MOJANG_LIBRARIES || 'https://libraries.minecraft.net/',
  FABRIC_META: e.CLAWD_FABRIC_META || 'https://meta.fabricmc.net/v2',
  QUILT_META: e.CLAWD_QUILT_META || 'https://meta.quiltmc.org/v3',
  FORGE_PROMOS: e.CLAWD_FORGE_PROMOS || 'https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json',
  FORGE_MAVEN: e.CLAWD_FORGE_MAVEN || 'https://maven.minecraftforge.net',
  NEOFORGE_VERSIONS: e.CLAWD_NEOFORGE_VERSIONS || 'https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge',
  NEOFORGE_MAVEN: e.CLAWD_NEOFORGE_MAVEN || 'https://maven.neoforged.net/releases',
  MODRINTH: e.CLAWD_MODRINTH || 'https://api.modrinth.com/v2',
  ADOPTIUM: e.CLAWD_ADOPTIUM || 'https://api.adoptium.net/v3',
  // Microsoft account chain
  LIVE: e.CLAWD_LIVE || 'https://login.live.com',
  ENTRA: e.CLAWD_ENTRA || 'https://login.microsoftonline.com/consumers/oauth2/v2.0',
  XBL_USER: e.CLAWD_XBL_USER || 'https://user.auth.xboxlive.com/user/authenticate',
  XSTS: e.CLAWD_XSTS || 'https://xsts.auth.xboxlive.com/xsts/authorize',
  SESSION: e.CLAWD_SESSION || 'https://sessionserver.mojang.com',
  TEXTURES: e.CLAWD_TEXTURES || 'https://textures.minecraft.net',
  MC_SERVICES: e.CLAWD_MC_SERVICES || 'https://api.minecraftservices.com',
};
