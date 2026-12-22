// What a program left in its folder: the files that are new or changed since the look before.
import fs from 'node:fs';
import path from 'node:path';

/** @returns {Map<string, {file:string, mark:string}>} name inside the folder → where it is, and what tells a change */
export function filesIn(dir, prefix = '', out = new Map()) {
  if (!dir || out.size > 2000) return out;
  let list = [];
  try {
    list = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of list) {
    if (e.name.startsWith('.') || (!prefix && e.name === 'uv') || e.name === 'node_modules') continue;
    const file = path.join(dir, e.name);
    if (e.isDirectory()) filesIn(file, `${prefix}${e.name}/`, out);
    else if (e.isFile()) {
      const s = fs.statSync(file);
      out.set(prefix + e.name, { file, mark: `${s.size}:${s.mtimeMs}` });
    }
  }
  return out;
}

/** @param {Map} before what filesIn() gave earlier for the same folder */
export const freshIn = (dir, before) => [...filesIn(dir)].filter(([name, f]) => before.get(name)?.mark !== f.mark).map(([name, f]) => ({ name, file: f.file }));
