'use strict';
// Puts the Clawd Client mod (HUD, item physics, friends in game) into instances it is made for, and takes it out again.
const fs = require('fs');
const path = require('path');
const instances = require('./instances');

const MC = '1.21.11';
const FILE = 'clawd-client.jar';
const SOURCE = path.join(__dirname, 'mod', `clawd-client-${MC}.jar`);
const fits = (inst) => inst.mcVersion === MC && (inst.loader === 'fabric' || inst.loader === 'quilt');

/** Returns true when the mod will be loaded on this launch. */
function prepare(inst) {
  const dir = instances.contentDir(inst.id, 'mods'); const file = path.join(dir, FILE);
  if (!fits(inst) || inst.clawdMod === false) { fs.rmSync(file, { force: true }); return false; }
  if (fs.existsSync(file + '.disabled')) return false; // switched off in the Content tab
  const jar = fs.readFileSync(SOURCE); let same = false; try { same = fs.readFileSync(file).equals(jar); } catch {}
  if (!same) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, jar); }
  return true;
}
/** Was it us? Looks at the crash itself, not at the list of installed mods that every report contains. */
function blamed(text) { const head = text.split(/-- (?:System Details|Affected level|Mod )/)[0]; return /\bgg\.clawd\.client\.|clawd\.mixins\.json/.test(head); }
module.exports = { MC, fits, prepare, blamed };
