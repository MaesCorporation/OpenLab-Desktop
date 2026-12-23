// How a local MCP server runs in a closed box: what it needs to start, and what its user gave it. It never gets the
// rights of the user on this computer unless they agreed to that very command.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { tr } from '../i18n.mjs';
import { nodePath } from '../sandbox/platform.mjs';
import { cleanHost } from '../sandbox/proxy.mjs';
import { which } from '../skills/packages.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const real = (p) => {
  try {
    return fs.realpathSync.native(p);
  } catch {
    return '';
  }
};
const within = (dir, p) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep);

/** What the user agreed to when they let this server out: this command, with these words. Another one is asked again. */
export const commandHash = (s) => crypto.createHash('sha256').update(JSON.stringify([s.command, s.args])).digest('hex');

export const readBox = (json) => {
  let v = {};
  try {
    v = JSON.parse(json || '{}') || {};
  } catch {
    // the walls stay closed
  }
  return {
    hosts: Array.isArray(v.hosts) ? v.hosts.map(cleanHost).filter(Boolean) : [],
    folders: Array.isArray(v.folders) ? v.folders.filter((f) => typeof f?.path === 'string').map((f) => ({ path: f.path, write: f.write === true })) : [],
    outside: typeof v.outside === 'string' ? v.outside : '',
  };
};

/** A folder the user may open to a server: never a whole disk, the whole home, nor the data of OpenLab. */
export function checkFolder(given, dataDir) {
  const p = path.isAbsolute(String(given || '')) ? real(given) : '';
  if (!p || !fs.statSync(p).isDirectory()) throw fail(tr(`Dossier introuvable : ${given}`, `Folder not found: ${given}`));
  if (within(p, real(os.homedir())) || p === path.parse(p).root)
    throw fail(tr('Ce dossier contient tous vos fichiers personnels. Choisissez un dossier plus précis.', 'This folder holds all your personal files. Choose a more precise one.'));
  const data = real(dataDir);
  if (within(p, data) || within(data, p)) throw fail(tr('Ce dossier contient les données d’OpenLab : il reste fermé.', 'This folder holds the data of OpenLab: it stays closed.'));
  return p;
}

/** Folders named by the command itself, that the box does not open yet: offered to the user, never opened alone. */
export function wantedFolders(server, box) {
  const out = new Set();
  for (const a of server.args || []) {
    if (!path.isAbsolute(a)) continue;
    const p = real(a);
    if (!p) continue;
    const dir = fs.statSync(p).isDirectory() ? p : path.dirname(p);
    if (!box.folders.some((f) => within(real(f.path) || f.path, dir))) out.add(dir);
  }
  return [...out].slice(0, 5);
}

const npmFolder = (npx) => {
  const at = real(npx) || npx;
  // Windows: next to the command. Elsewhere: the command is a link into the package itself.
  return [path.join(path.dirname(at), 'node_modules', 'npm'), path.dirname(path.dirname(at))].find((d) => fs.existsSync(path.join(d, 'bin', 'npx-cli.js'))) || '';
};
/** The Python of the user; the one of the Microsoft Store is only a link that opens the shop. */
const python = () => {
  const found = which('python3') || which('python');
  return found && !/WindowsApps/i.test(found) ? real(found) : '';
};

/**
 * What to run in the box for this command.
 * @returns {{program:string, args:string[], runtimes:string[], vars:object, hosts:string[]}}
 */
export function plan({ command, args = [] }, work) {
  const name = path
    .basename(command)
    .replace(/\.(cmd|exe|bat)$/i, '')
    .toLowerCase();
  const plain = !/[\\/]/.test(command);
  const none = { args, runtimes: [], vars: {}, hosts: [] };
  if (['docker', 'podman'].includes(name))
    throw fail(
      tr(
        'Ce serveur démarre un conteneur : il ne peut pas tourner dans la boîte fermée. Vous pouvez l’autoriser à en sortir, dans « Ce qu’il peut atteindre ».',
        'This server starts a container: it cannot run in the closed box. You can let it out, in “What it can reach”.'
      )
    );
  if (plain && name === 'node') return { ...none, program: nodePath() };
  if (plain && ['npx', 'npm'].includes(name)) {
    const npm = npmFolder(which(name) || '');
    if (!npm) throw fail(tr('npx est introuvable. Installez Node.js (https://nodejs.org).', 'npx was not found. Install Node.js (https://nodejs.org).'));
    return {
      program: nodePath(),
      args: [path.join(npm, 'bin', `${name}-cli.js`), ...args],
      runtimes: [npm],
      vars: { npm_config_prefer_offline: 'true', npm_config_yes: 'true' },
      hosts: ['registry.npmjs.org'],
    };
  }
  const program = plain ? which(command) : fs.existsSync(command) ? command : '';
  if (!program)
    throw fail(
      tr(`Commande « ${command} » introuvable sur cet ordinateur.`, `Command “${command}” was not found on this computer.`) +
        (/^uvx?$/.test(name) ? tr(' Installez uv (https://docs.astral.sh/uv/).', ' Install uv (https://docs.astral.sh/uv/).') : '')
    );
  if (/^(uvx?|pipx)$/.test(name)) {
    const py = python();
    return {
      ...none,
      program,
      runtimes: py ? [process.platform !== 'win32' && path.basename(path.dirname(py)) === 'bin' ? path.dirname(path.dirname(py)) : path.dirname(py)] : [],
      // A short path: Windows refuses to load a library whose path is too long.
      vars: { UV_CACHE_DIR: path.join(work, 'uv'), UV_LINK_MODE: 'copy', ...(py ? { UV_PYTHON: py, UV_PYTHON_DOWNLOADS: 'never' } : {}) },
      hosts: ['pypi.org', 'files.pythonhosted.org'],
    };
  }
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(program))
    return { ...none, program: path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe'), args: ['/d', '/c', program, ...args] };
  return { ...none, program };
}

/** Outside the box, the server still does not inherit what OpenLab was started with: no key, no token. */
export const plainEnv = (env = process.env) =>
  Object.fromEntries(Object.entries(env).filter(([k]) => !/^(OPENLAB|ELECTRON|NODE_OPTIONS$)|KEY|TOKEN|SECRET|PASSW|CREDENTIAL|AUTH/i.test(k)));
