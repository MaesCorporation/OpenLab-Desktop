import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../i18n.mjs';

/** Resolve symlinks when the path exists; otherwise resolve the closest existing parent. */
export function realResolve(p) {
  let abs = path.resolve(p);
  const tail = [];
  while (!fs.existsSync(abs)) {
    const parent = path.dirname(abs);
    if (parent === abs) break;
    tail.unshift(path.basename(abs));
    abs = parent;
  }
  let real = abs;
  try {
    real = fs.realpathSync.native(abs);
  } catch {
    // keep abs
  }
  return path.join(real, ...tail);
}

/** True when `child` is `root` itself or strictly inside it (no prefix confusion, symlink-aware). */
export function isPathInside(root, child) {
  if (!root || !child) return false;
  const r = realResolve(root);
  const c = realResolve(child);
  const rel = path.relative(r, c);
  if (rel === '') return true;
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** Resolve `relativePath` against `root`, refusing anything that escapes it. */
export function resolveInside(root, relativePath) {
  if (!root) throw new Error(tr('Aucun dossier de travail sélectionné.', 'No working folder selected.'));
  if (typeof relativePath !== 'string' || relativePath.includes('\0')) throw new Error('Chemin invalide.');
  const target = path.resolve(root, relativePath);
  if (!isPathInside(root, target)) throw new Error(tr('Accès refusé : chemin hors du dossier autorisé.', 'Access denied: path outside the allowed folder.'));
  return target;
}

/** True when `target` lies inside at least one of `roots`. */
export function isAllowedByRoots(roots, target) {
  return Array.isArray(roots) && roots.some((r) => r && isPathInside(r, target));
}
