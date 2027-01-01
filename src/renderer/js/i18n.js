'use strict';
/* i18n: English strings are the keys. Add a language by adding a dictionary here; missing strings fall back to English. */
const LANGS = {
  en: { name: 'English', dict: {} },
  lt: {
    name: 'Lietuvių',
    dict: {
      'Home': 'Pradžia', 'Browse': 'Naršyti', 'Library': 'Biblioteka', 'Servers': 'Serveriai', 'Performance': 'Našumas', 'Settings': 'Nustatymai', 'Downloads': 'Atsisiuntimai', 'Notifications': 'Pranešimai',
      'Play': 'Žaisti', 'Stop': 'Sustabdyti', 'Close': 'Uždaryti', 'Cancel': 'Atšaukti', 'Save': 'Išsaugoti', 'Create': 'Sukurti', 'Delete': 'Ištrinti', 'Remove': 'Pašalinti', 'Install': 'Įdiegti', 'Installed': 'Įdiegta', 'Update': 'Atnaujinti', 'Search': 'Ieškoti',
      'New instance': 'Naujas egzempliorius', 'Instances': 'Egzemplioriai', 'Welcome back': 'Sveikas sugrįžęs', 'Playing as': 'Žaidžiate kaip', 'Sign in with Microsoft': 'Prisijungti su Microsoft', 'Add account': 'Pridėti paskyrą',
      'Mods': 'Modifikacijos', 'Resource packs': 'Tekstūrų paketai', 'Shaders': 'Šešėliai', 'Modpacks': 'Modpack\'ai', 'Data packs': 'Duomenų paketai', 'Worlds': 'Pasauliai', 'Screenshots': 'Ekrano nuotraukos', 'Logs': 'Žurnalai',
      'Total playtime': 'Bendras žaidimo laikas', 'Sessions': 'Sesijos', 'Recent servers': 'Paskutiniai serveriai', 'Minecraft news': 'Minecraft naujienos', 'Quick actions': 'Greiti veiksmai',
      'Theme': 'Tema', 'Dark': 'Tamsi', 'Light': 'Šviesi', 'System': 'Sistemos', 'Language': 'Kalba', 'Accent color': 'Akcento spalva', 'Appearance': 'Išvaizda', 'Accounts': 'Paskyros',
      'Never': 'Niekada', 'just now': 'ką tik', 'Offline': 'Neprisijungta', 'Name': 'Pavadinimas', 'Version': 'Versija', 'Loader': 'Modifikacijų įkroviklis',
      'Maximum FPS': 'Maksimalus FPS', 'Competitive': 'Varžybinis', 'Balanced': 'Subalansuotas', 'Quality': 'Kokybė', 'Low-End PC': 'Silpnas kompiuteris', 'Custom': 'Pasirinktinis',
      'Memory': 'Atmintis', 'Startup time': 'Paleidimo laikas', 'Check for updates': 'Tikrinti atnaujinimus', 'Open folder': 'Atidaryti aplanką', 'Add server': 'Pridėti serverį', 'Join': 'Prisijungti',
      'Launch behavior': 'Paleidimo elgsena', 'Minimize launcher': 'Suskleisti paleidyklę', 'Keep open': 'Palikti atvirą', 'Hide to tray': 'Slėpti į dėklą', 'Reset settings': 'Atstatyti nustatymus',
      'More frames. Less friction.': 'Daugiau kadrų. Mažiau vargo.', 'Enable all': 'Įjungti visus', 'Disable all': 'Išjungti visus', 'Powered by Modrinth': 'Veikia su Modrinth',
      'Getting ready': 'Ruošiamasi', 'Checking Java': 'Tikrinama Java', 'Starting Minecraft': 'Paleidžiamas Minecraft', 'Playing': 'Žaidžiama',
    },
  },
};

let LANG = 'en';
function t(s) { const d = LANGS[LANG] && LANGS[LANG].dict; return (d && d[s]) || s; }
function setLang(code) { LANG = LANGS[code] ? code : 'en'; document.documentElement.lang = LANG; }
