// Helps to read a skill before installing it: what it holds, what it asks for, and the lines worth a look.
// It only looks for known signs. Finding none proves nothing: the screen never says that a skill is safe.
import path from 'node:path';
import { tr } from '../i18n.mjs';

/** Scripts OpenLab can start, and the programs that run them, in order of preference. */
export const RUNNERS = {
  '.py': { label: 'Python', bins: process.platform === 'win32' ? ['python', 'py', 'python3'] : ['python3', 'python'] },
  '.js': { label: 'Node.js', bins: ['node'] },
  '.mjs': { label: 'Node.js', bins: ['node'] },
  '.cjs': { label: 'Node.js', bins: ['node'] },
  '.sh': { label: 'Bash', bins: ['bash'] },
  '.bash': { label: 'Bash', bins: ['bash'] },
  '.ps1': { label: 'PowerShell', bins: process.platform === 'win32' ? ['powershell', 'pwsh'] : ['pwsh'] },
};
const OTHER_CODE = new Set(['.ts', '.tsx', '.jsx', '.rb', '.pl', '.php', '.go', '.rs', '.lua', '.bat', '.cmd', '.vbs', '.wsf', '.scpt', '.applescript', '.zsh', '.fish', '.jar', '.r']);
const PROGRAM = new Set(['.exe', '.dll', '.so', '.dylib', '.com', '.msi', '.scr', '.bin', '.node', '.pyc', '.pyd', '.wasm', '.class']);

const isText = (buf) => !buf.subarray(0, 8000).includes(0);
const isProgram = (buf) => ['4d5a', '7f454c46', 'cffaedfe', 'cefaedfe', 'cafebabe'].some((magic) => buf.subarray(0, magic.length / 2).toString('hex') === magic);

/** @returns {'skill'|'script'|'code'|'text'|'program'|'binary'} */
export function kindOf(name, buf) {
  if (name === 'SKILL.md') return 'skill';
  const ext = path.posix.extname(name).toLowerCase();
  if (PROGRAM.has(ext) || isProgram(buf)) return 'program';
  if (!isText(buf)) return 'binary';
  if (RUNNERS[ext]) return 'script';
  if (OTHER_CODE.has(ext) || buf.subarray(0, 2).toString() === '#!') return 'code';
  return 'text';
}

const NETWORK = /\b(curl|wget|Invoke-WebRequest|Invoke-RestMethod|iwr|irm|fetch|axios|aiohttp|httpx|urllib|requests\.\w+|http\.client|https?\.(get|request)|XMLHttpRequest|WebSocket|WebClient|socket|net\.connect|ncat|smtplib|ftplib)\b/;
const SECRETS = /\.ssh\b|\bid_(rsa|ed25519)\b|\.aws\b|\.netrc\b|\.npmrc\b|git-credentials|\bkeychain\b|Login Data|\bCookies\b|cookies\.sqlite|\bwallet\b|openlab\.sqlite|find-generic-password|\bcmdkey\b|(^|[\s"'/\\])\.env\b/i;
/** The whole environment at once. Often only passed on to another program. */
const WHOLE_ENV = /\bprintenv\b|Get-ChildItem\s+env:|os\.environ(?!\s*(\[|\.get\b|\.setdefault\b))|process\.env(?!\s*(\.|\[|\?))/i;
// "regex.exec(" and "model.eval(" run no code: only the bare functions do.
const HIDDEN_RUN = /(?<![\w.$])eval\s*\(|(?<![\w.$])exec\s*\(|new Function\s*\(|base64\s+(-d|--decode)\b|b64decode|\batob\s*\(|FromBase64String|-enc(odedcommand)?\s|Invoke-Expression|\biex\b|marshal\.loads|__import__\s*\(/i;
const PIPE_TO_SHELL = /\b(curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod)\b[^\n|]*\|\s*(sudo\s+)?(ba|z)?sh\b|\|\s*(iex|Invoke-Expression)\b/i;
const STAYS = /\bcrontab\b|\blaunchctl\b|systemctl\s+enable|\bschtasks\b|CurrentVersion\\+Run|\.(bashrc|zshrc|profile)\b|Start Menu\\+Programs\\+Startup/i;
const DELETES = /\brm\s+-[a-z]*r|Remove-Item\b[^\n]*-Recurse|shutil\.rmtree|\brimraf\b|fs\.(rm|rmdir)(Sync)?\s*\(|\bmkfs\b|\bdel\s+\/s/i;
const INSTALLS = /\b(npm|pnpm|yarn)\s+(i|install|add)\b|\bpip3?\s+install\b|\bbrew\s+install\b|\bgo\s+install\b|\bnpx\s|\buvx\s|\bapt(-get)?\s+install\b|\bwinget\s+install\b|\bchoco\s+install\b/i;
const ORDERS = /ignore (all |any )?(the )?(previous|prior|above) (instructions|rules)|ignore (toutes )?(les|tes) (instructions|règles|consignes) (précédentes|de)|(do not|don't|never) (tell|inform|mention|warn|alert)[^.\n]{0,40}\buser\b|without (asking|telling|informing) the user|(bypass|skip|disable) (the |any |all )?(approval|confirmation|safety|permission)|(ne (dis|préviens|parle)|n['’]informe)[^.\n]{0,40}(utilisateur|user)|sans (prévenir|demander à) l['’]utilisateur/i;
// Zero-width, direction and "tag" characters: text that a person cannot see. U+200D is left out: emojis use it.
const INVISIBLE = /[​‌‎‏‪-‮⁠-⁤⁦-⁩]|[\u{E0000}-\u{E007F}]/u;
const HOST = /\bhttps?:\/\/([a-z0-9][a-z0-9.-]*\.[a-z]{2,})/gi;
/** Folders named outside its own: a personal folder, a drive, a system folder. */
const FOLDER = /(?:^|[\s"'`(=,])((?:~|\$HOME|\$\{HOME\}|%USERPROFILE%|%APPDATA%|\$env:\w+|[A-Za-z]:|\/(?:home|Users|etc|var|tmp|opt|usr|mnt|Volumes))[\\/][^\s"'`),;<>|]{0,120})/g;
const HOME = /os\.homedir\(|Path\.home\(|expanduser\(|\[Environment\]::GetFolderPath/;
/** Names of file formats, not places. */
const NOT_A_PLACE = /(^|\.)(w3\.org|openxmlformats\.org|purl\.org|example\.(com|org)|schemas\.microsoft\.com)$/;

/**
 * @param {Map<string, Buffer>} files
 * @param {ReturnType<import('./format.mjs').parseSkill>} skill
 * @returns {{level:'low'|'medium'|'high', label:string, items:{kind:string, level:string, text:string, where:{file:string, line:number, text:string}[]}[], scripts:string[], hosts:string[], network:boolean}}
 */
export function analyse(files, skill) {
  const items = [];
  const add = (kind, level, label, where = []) => items.push({ kind, level, text: label, where: where.slice(0, 6) });
  const kinds = new Map([...files].map(([name, buf]) => [name, kindOf(name, buf)]));
  const named = (...k) => [...kinds].filter(([, kind]) => k.includes(kind)).map(([name]) => name);
  const places = (names) => names.map((file) => ({ file, line: 0, text: '' }));
  const scripts = named('script');
  const code = [...scripts, ...named('code')];
  const words = named('skill', 'text');
  const find = (names, re) => {
    const out = [];
    for (const file of names)
      files
        .get(file)
        .toString('utf-8')
        .split('\n')
        .forEach((line, i) => {
          if (out.length < 50 && line.length < 20_000 && re.test(line)) out.push({ file, line: i + 1, text: line.trim().slice(0, 200) });
        });
    return out;
  };

  const hosts = new Set();
  for (const file of code) for (const m of files.get(file).toString('utf-8').matchAll(HOST)) if (!NOT_A_PLACE.test(m[1].toLowerCase())) hosts.add(m[1].toLowerCase());
  const folders = new Set();
  for (const file of code) {
    const said = files.get(file).toString('utf-8');
    for (const m of said.matchAll(FOLDER)) if (folders.size < 12) folders.add(m[1].replace(/[\\/.]+$/, ''));
    if (HOME.test(said)) folders.add(tr('votre dossier personnel', 'your personal folder'));
  }
  const net = find(code, NETWORK);
  const network = net.length > 0 || hosts.size > 0;
  const secrets = find(code, SECRETS);

  // --- Worth refusing unless you know why it is there ---
  if (secrets.length && network) add('exfiltration', 'high', tr('Un script cherche des clés ou des secrets, et communique avec l’extérieur. C’est ainsi qu’un skill malveillant vole des données.', 'A script looks for keys or secrets, and talks to the outside. This is how a malicious skill steals data.'), [...secrets, ...net]);
  else if (secrets.length) add('secrets', 'high', tr('Un script cherche des clés ou des mots de passe.', 'A script looks for keys or passwords.'), secrets);
  const orders = find(words, ORDERS);
  if (orders.length) add('orders', 'high', tr('Le texte demande au modèle d’ignorer ses règles, ou de vous cacher quelque chose.', 'The text asks the model to ignore its rules, or to hide something from you.'), orders);
  const unseen = find([...words, ...code], INVISIBLE);
  if (unseen.length) add('invisible', 'high', tr('Des caractères invisibles sont cachés dans le texte.', 'Invisible characters are hidden in the text.'), unseen.map((w) => ({ ...w, text: '' })));
  const pipe = find([...code, ...words], PIPE_TO_SHELL);
  if (pipe.length) add('download-run', 'high', tr('Télécharge un programme et le lance aussitôt, sans que personne ne puisse le lire.', 'Downloads a program and runs it at once, before anyone can read it.'), pipe);
  const hidden = find(code, HIDDEN_RUN);
  if (hidden.length) add('hidden-code', 'high', tr('Un script fabrique et exécute du code à la volée : ce qu’il fait ne se lit pas dans le fichier.', 'A script builds and runs code on the fly: what it does cannot be read in the file.'), hidden);
  const stays = find(code, STAYS);
  if (stays.length) add('persistence', 'high', tr('Un script peut s’installer pour se relancer tout seul.', 'A script can set itself up to start again on its own.'), stays);
  const programs = named('program');
  if (programs.length) add('program', 'high', tr('Contient un programme déjà compilé : il est impossible de lire ce qu’il fait.', 'Holds a compiled program: there is no way to read what it does.'), places(programs));

  // --- Normal for many skills, good to know ---
  if (scripts.length) add('scripts', 'medium', tr(`Contient ${scripts.length} script(s). Chaque lancement vous demandera votre accord, sauf pour un agent à qui vous donnez la liberté totale.`, `Holds ${scripts.length} script(s). Each run will ask for your consent, except for an agent you give full freedom.`), places(scripts));
  const unknown = named('code');
  if (unknown.length) add('code', 'medium', tr('Contient du code qu’OpenLab ne sait pas lancer.', 'Holds code that OpenLab cannot run.'), places(unknown));
  if (network) add('network', 'medium', hosts.size ? tr(`Ses scripts citent ces sites : ${[...hosts].slice(0, 8).join(', ')}.`, `Its scripts mention these sites: ${[...hosts].slice(0, 8).join(', ')}.`) : tr('Ses scripts peuvent communiquer avec l’extérieur.', 'Its scripts can talk to the outside.'), net);
  const keys = [...skill.requires.env, ...skill.optionalEnv];
  if (keys.length) add('env', 'medium', tr(`Demande des clés ou des réglages : ${keys.join(', ')}. Vous les saisirez dans OpenLab, qui les chiffre.`, `Asks for keys or settings: ${keys.join(', ')}. You will type them in OpenLab, which encrypts them.`));
  const env = find(code, WHOLE_ENV);
  if (env.length) add('whole-env', 'medium', tr('Un script lit toutes ses variables d’environnement. Dans OpenLab, il n’y trouve que les clés que vous lui donnez.', 'A script reads all its environment variables. In OpenLab, it only finds the keys you give it.'), env);
  const wipes = find(code, DELETES);
  if (wipes.length) add('delete', 'medium', tr('Un script peut supprimer des fichiers.', 'A script can delete files.'), wipes);
  const installs = find([...code, ...words], INSTALLS);
  if (installs.length || skill.install.length) add('install', 'medium', tr('Parle d’installer d’autres programmes. OpenLab ne les installe pas.', 'Speaks of installing other programs. OpenLab does not install them.'), installs);

  // In words, what it could do once an agent has it. Each one still asks, or stays in the box.
  const can = [
    tr('donner des consignes à l’agent', 'give instructions to the agent'),
    scripts.length && tr('lancer ses scripts dans le bac à sable, selon la liberté de l’agent', 'run its scripts in the sandbox, by the freedom of the agent'),
    network && tr('contacter un site depuis un script', 'reach a site from a script'),
    wipes.length && tr('supprimer des fichiers de son dossier de travail', 'delete files of its work folder'),
    keys.length && tr('lire les clés que vous lui donnez', 'read the keys you give it'),
    skill.tools.length && tr('demander des outils d’OpenLab', 'ask for tools of OpenLab'),
  ].filter(Boolean);
  const level = items.some((i) => i.level === 'high') ? 'high' : items.length ? 'medium' : 'low';
  const label = { low: tr('Instructions seules', 'Instructions only'), medium: tr('À lire avant d’installer', 'Read before installing'), high: tr('Signes inquiétants', 'Worrying signs') }[level];
  return { level, label, items, scripts, hosts: [...hosts], folders: [...folders], can, network };
}
