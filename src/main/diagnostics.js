'use strict';
// Turns raw game output / crash reports into plain-language problems and concrete fixes.
const RULES = [
  { re: /java\.lang\.OutOfMemoryError|GC overhead limit exceeded/i, id: 'oom', severity: 'error', title: 'Minecraft ran out of memory', detail: 'The game needed more RAM than it was given.', fix: { kind: 'more_ram' } },
  { re: /Could not reserve enough space for (object heap|\d+KB object heap)|Invalid maximum heap size/i, id: 'heap', severity: 'error', title: 'Not enough free memory to start', detail: 'The requested RAM is more than your PC can give right now.', fix: { kind: 'less_ram' } },
  { re: /UnsupportedClassVersionError|class file version (\d+)|has been compiled by a more recent version of the Java Runtime/i, id: 'java', severity: 'error', title: 'Wrong Java version', detail: 'A mod or Minecraft needs a newer Java than the one used. Let Clawd manage Java automatically (Settings > Java).', fix: { kind: 'auto_java' } },
  { re: /Incompatible mod set|Mod '([^']+)'.*requires.*fabric-?api|requires (?:any version of )?\S*fabric-?api/is, id: 'fabric-api', severity: 'error', title: 'A mod is missing Fabric API or another dependency', detail: 'Install Fabric API from Browse, then try again.', fix: { kind: 'install_dependency', query: 'fabric-api' } },
  { re: /Mixin apply failed|MixinApplyError|Mixin transformation of .* failed|InvalidMixinException/i, id: 'mixin', severity: 'error', title: 'A mod conflicts with another mod or the game version', detail: 'A mod failed to patch Minecraft. Disable recently added mods, or update them.', fix: { kind: 'check_mods' } },
  { re: /NoSuchMethodError|NoSuchFieldError|NoClassDefFoundError|ClassNotFoundException/i, id: 'missing-class', severity: 'error', title: 'A mod is missing a library or is built for another version', detail: 'Usually a required dependency is missing or a mod does not match this Minecraft version.', fix: { kind: 'check_mods' } },
  { re: /Duplicate (?:mod|Mod)|Found duplicate mods|duplicate mod/i, id: 'dup', severity: 'error', title: 'The same mod is installed twice', detail: 'Remove one copy in the Content tab.', fix: { kind: 'check_mods' } },
  { re: /GLFW error 65542|WGL: The driver does not appear to support OpenGL|GLX: Failed to|OpenGL.*not supported|No OpenGL/i, id: 'gpu', severity: 'error', title: 'Graphics driver problem', detail: 'Update your GPU driver (NVIDIA / AMD / Intel) and make sure Minecraft uses your dedicated GPU.' },
  { re: /Exit code -1073740791|Exit code -805306369|exit code -1073740940/i, id: 'crash-code', severity: 'error', title: 'The game crashed hard (driver or overlay)', detail: 'Try turning off screen-recording/FPS overlays (Discord, Steam, NVIDIA, MSI Afterburner) and update your GPU driver.' },
  { re: /Connection timed out|UnknownHostException|Failed to download|Read timed out|No route to host/i, id: 'net', severity: 'warn', title: 'Network problem while downloading', detail: 'Check your connection and try again. Clawd re-downloads only what is missing.' },
  { re: /Invalid session|Bad login|401 Unauthorized|Failed to verify username/i, id: 'session', severity: 'warn', title: 'Your sign-in expired', detail: 'Open Accounts and sign in with Microsoft again.' },
  { re: /Could not find or load main class|Error: Unable to access jarfile|ZipException|invalid (?:LOC|CEN) header|zip END header not found|Invalid or corrupt jarfile/i, id: 'corrupt', severity: 'error', title: 'A game file is corrupted', detail: 'Use Instance settings > Repair installation to re-download the game files.', fix: { kind: 'repair' } },
];

function diagnose(text) {
  const out = [];
  const seen = new Set();
  for (const r of RULES) {
    const m = r.re.exec(text);
    if (m && !seen.has(r.id)) {
      seen.add(r.id);
      // Try to name the culprit mod for mixin / class problems.
      let culprit = null;
      if (r.id === 'mixin' || r.id === 'missing-class') {
        const c = /(?:mod|Mod)\s+['"]?([a-z0-9_\-]+)['"]?/.exec(text.slice(Math.max(0, m.index - 600), m.index + 600));
        if (c) culprit = c[1];
      }
      out.push({ id: r.id, severity: r.severity, title: r.title, detail: r.detail + (culprit ? ` (possible culprit: ${culprit})` : ''), fix: r.fix || null });
    }
  }
  return out;
}

module.exports = { diagnose };
