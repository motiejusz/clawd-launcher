# Clawd Launcher

**More frames. Less friction.** A Minecraft: Java Edition launcher in the style of Modrinth App: instances, Modrinth browsing, Microsoft sign-in, and measurable, reversible performance tuning.

Built with Electron and plain JavaScript (no framework, no bundler).

## Run
```
npm install
npm start
```
Requires Node 22+. Data lives in `%APPDATA%/ClawdLauncher` (Windows), or the matching app-data folder on macOS and Linux. Set `CLAWD_HOME` to change it.

## Look
Everything is mixed from four colours: accent, background, panels, text (`src/renderer/js/look.js`, `THEMES`). Players can choose their own and share them as a code. The land behind each instance is drawn in the same file from the instance's id and lit by the clock. The menu in the game gets the same colours.

## Releasing an update
One-time setup: put this folder in a **public** GitHub repository (VS Code: Source Control, Publish to GitHub, public).

Every update after that: raise `version` in `package.json`, commit and push to `main`. Or on GitHub: **Actions > Release an update > Run workflow**; the version can stay empty there.

The workflow runs the tests, builds the Windows installer and publishes it as a release. Installed copies look every 20 minutes, and when the window gets focus, and show **New Version Available** next to Play. One press downloads, verifies, installs and restarts. With Settings > Launcher > Update by itself (on by default) the download happens in the background and installs when Clawd closes.

Share this link; it always gives the newest installer: `https://github.com/motiejusz/clawd-launcher/releases/latest/download/Clawd-Launcher-Setup.exe`. Only installers built by the workflow know where updates come from.

To build by hand: `npm run dist:win`, `dist:mac` or `dist:linux`. Those builds do not update themselves.

## Setup you need to do
- **Discord:** the application ID, the line "Made by Clawd Studio's" and the picture (`build/discord.png` of this repository) are in `src/main/config.js`. Nothing has to be uploaded to Discord.
- **Friends:** run the server in `server/` somewhere everybody can reach and put its address in `src/main/config.js`. See `server/README.md`. Without it, players can enter an address or host on their own PC for their network.
- **Microsoft sign-in:** works out of the box with Minecraft's own sign-in client ID, as many open-source launchers do. If you plan to publish the launcher, register your own Azure application, have Mojang approve it (aka.ms/mce-reviewappid) and enter its ID in Settings > Accounts > Advanced.
- **Linux:** needs an unlocked keyring (gnome-keyring or KWallet) to remember sign-ins. Otherwise you sign in again after each restart.

## How it is put together
- `src/main/microsoft.js`, `auth.js`: sign-in, encrypted storage, renewal, switching, sign-out.
- `src/main/game.js`, `versions.js`, `launch.js`: verified downloads, loaders, launch arguments, logs, crash handling.
- `src/main/discord.js`: Rich Presence over Discord's local socket.
- `src/renderer/`: the interface. `js/i18n-lt.js` is the Lithuanian translation.
- `src/renderer/js/motion.js`, `motion.css`: all animation, player heads and the 3D skin. One switch in Settings > Appearance turns it off, and it pauses while a game is running in front.

## Tests
- `npm run check`: syntax, translations, 22 backend tests, 26 sign-in, launch and Discord tests, and 15 friends tests (needs a JDK 21). Two of those run the real mod code and are skipped until `mod/tools/build.py` has been run once.
- `npm run test:ui`: starts the real app and clicks through it (needs Playwright; on Linux run it under `xvfb-run -a`).
- `npm run test:update`: a real update against a local server: button, damaged download, install, restart.

Both use local stand-ins for Mojang, Microsoft, Modrinth, Forge and Discord in `scripts/mock.js`, plus a small Java program in place of Minecraft. Real services, real Minecraft and Windows itself have not been tested.

Frame rate is reported by the in-game mod (`mod/`, Minecraft 1.21.11 with Fabric or Quilt). The mod is checked against the official mappings and against stand-ins, but has not yet run inside real Minecraft.

## Credits
Font: Onest (SIL OFL, `assets/fonts/OFL.txt`). 3D skin viewer: skinview3d (MIT, `src/renderer/vendor`). Mods and packs come from Modrinth and belong to their authors. Not affiliated with Mojang or Microsoft.
