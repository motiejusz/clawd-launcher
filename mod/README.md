# Clawd Client

The in-game half of Clawd Launcher, for Minecraft 1.21.11 with Fabric or Quilt. Press **Right Shift** in game. Needs no Fabric API.

FPS, CPS, ping, coordinates, speed, keystrokes, armor, potion effects, server address, clock, world day, session time, memory, item physics, zoom (hold C), toggle sprint, no hurt shake, friends chat and message pop-ups. Everything on the HUD can be dragged, resized and switched off.

**Build it the usual way:** `gradle build` in this folder (Gradle 9, Java 21; it downloads Minecraft and Fabric). Versions in `build.gradle` may need a bump; see fabricmc.net/develop. Copy `build/libs/clawd-client-1.21.11-1.0.0.jar` to `src/main/mod/clawd-client-1.21.11.jar` in the launcher.

**Build it without downloads:** `python3 tools/build.py <yarn checkout, branch 1.21.11>`. It generates the shape of Minecraft's classes from the public Yarn mappings, compiles against them and refuses any class, method, field or hook that does not exist in 1.21.11. The jar shipped with the launcher was built this way.

**See it without Minecraft:** `tools/preview.sh <folder>` runs the real code against drawing stand-ins, clicks through the menu and saves pictures.

Every hook is guarded (`Safe.java`): a part that fails three times switches itself off. If the very first start with the mod crashes, the launcher removes it from that instance and says so.
