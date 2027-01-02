// Which folder a conversation may work in. The user opens it, for reading or for writing; some places are never opened.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isPathInside, realResolve } from '../security/paths.mjs';
import { tr } from '../i18n.mjs';

const same = (a, b) => (process.platform === 'linux' ? a === b : a.toLowerCase() === b.toLowerCase());

/** Why this folder is not opened, or ''. The whole disk, the system, the whole home, and what holds the keys. */
export function refusedFolder(folder, { home = os.homedir(), dataDir = '' } = {}) {
  if (typeof folder !== 'string' || !path.isAbsolute(folder) || folder.includes('\0')) return tr('Ce chemin n’est pas valable.', 'This path is not valid.');
  const real = realResolve(folder);
  if (same(real, path.parse(real).root)) return tr('Tout le disque : choisissez un dossier précis.', 'The whole disk: choose a precise folder.');
  if (same(real, realResolve(home)) || isPathInside(real, home)) return tr('Tout votre dossier personnel : choisissez un dossier précis.', 'Your whole home folder: choose a precise folder.');
  const env = process.env;
  const system =
    process.platform === 'win32'
      ? [env.SystemRoot || 'C:\\Windows', env.ProgramFiles, env['ProgramFiles(x86)'], env.ProgramData, env.APPDATA, env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Microsoft')]
      : ['/bin', '/sbin', '/usr', '/etc', '/boot', '/dev', '/proc', '/sys', '/lib', '/System', '/Library', '/Applications', '/private/etc', path.join(home, 'Library')];
  if (system.some((s) => s && fs.existsSync(s) && isPathInside(s, real))) return tr('Un dossier du système ne s’ouvre pas.', 'A folder of the system cannot be opened.');
  if (['.ssh', '.aws', '.gnupg', '.kube', '.docker', '.azure', '.config'].some((d) => isPathInside(path.join(home, d), real))) return tr('Ce dossier contient des clés.', 'This folder holds keys.');
  if (dataDir && (isPathInside(dataDir, real) || isPathInside(real, dataDir))) return tr('Ce dossier contient les données d’OpenLab.', 'This folder holds the data of OpenLab.');
  return '';
}

/** @returns {{path:string, access:'read'|'write'}|null} null: what was asked cannot be opened, or is not there */
export function cleanFolder(v, opts) {
  if (!v || typeof v.path !== 'string' || refusedFolder(v.path, opts)) return null;
  const stat = fs.statSync(v.path, { throwIfNoEntry: false });
  if (stat ? !stat.isDirectory() : !v.fresh) return null;
  return { path: path.resolve(v.path), access: v.access === 'read' ? 'read' : 'write', ...(v.fresh && !stat ? { fresh: true } : {}) };
}

const STOP = new Set('un une des le la les de du d l et a au aux en pour avec qui que dans sur mon ma mes ton ta tes son sa ses moi me cree creer fais faire construis construire code coder ecris ecrire realise a an the of for with to my me make build create write please app-qui'.split(' '));

/** A folder of its own for something new: named after the request, made when the first file is written. */
export function freshFolder(request, { base = path.join(os.homedir(), 'OpenLab') } = {}) {
  const words = String(request || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOP.has(w));
  const name = words.slice(0, 4).join('-').slice(0, 40) || 'projet';
  for (let i = 1; ; i++) {
    const dir = path.join(base, i > 1 ? `${name}-${i}` : name);
    if (!fs.existsSync(dir)) return { path: dir, access: 'write', fresh: true };
  }
}

/** A folder of this computer that the message names: « range C:\Photos », "in ~/projects/site". */
export function folderIn(text, { home = os.homedir() } = {}) {
  const found = String(text || '').match(/(?:[a-z]:\\|~[\\/]|\/(?=[\w.-]+\/))[^\s"'«»<>|?*,;]+(?: [^\s"'«»<>|?*,;]+)*/gi) || [];
  for (const raw of found) {
    // A name can hold spaces: the longest part that is a folder.
    for (let words = raw.split(' '); words.length; words = words.slice(0, -1)) {
      const p = path.resolve(words.join(' ').replace(/^~/, home).replace(/[.)\]]+$/, ''));
      if (fs.statSync(p, { throwIfNoEntry: false })?.isDirectory()) return p;
    }
  }
  return '';
}
