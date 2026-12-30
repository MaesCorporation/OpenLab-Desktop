// The passwords and keys written in the files of a folder: known here so that they never go out in a call, nor come back
// in what a tool shows (a `grep` finds them as well as a `cat`).
import fs from 'node:fs';
import path from 'node:path';
import { isSecretFile } from '../security/auto.mjs';
import { walk } from './tools.mjs';

const SECRET_NAME = /key|token|secret|pass(word|wd|phrase)?$|pwd|credential|auth|private|dsn|_url$|webhook/i;
/** A word anyone could write is not a secret; a long mix of letters and digits is one, whatever its name. */
const looksRandom = (v) => v.length >= 20 && /\d/.test(v) && /[a-z]/i.test(v) && !/[\s/\\]/.test(v);

export function secretsIn(root) {
  const found = new Set();
  let files = 0;
  for (const f of walk(root)) {
    if (f.split('/').length > 4 || !isSecretFile(f)) continue;
    if (++files > 30) break;
    let text;
    try {
      const fd = fs.openSync(path.join(root, f), 'r');
      try {
        if (fs.fstatSync(fd).size > 200_000) continue;
        text = fs.readFileSync(fd, 'utf-8');
      } finally {
        fs.closeSync(fd);
      }
    } catch {
      continue;
    }
    for (const [, name, raw] of text.matchAll(/^\s*(?:export\s+)?["']?([\w.-]+)["']?\s*[=:]\s*(.+?),?\s*$/gm)) {
      const v = raw.replace(/^(["'])(.*)\1$/, '$2').trim();
      // Of an address, only its password: the rest is in the code too.
      const inUrl = /\/\/[^/:@\s]*:([^@\s]+)@/.exec(v)?.[1];
      if (inUrl) found.add(inUrl);
      else if (v.length >= 8 && !/^https?:\/\/[^@]*$/.test(v) && (SECRET_NAME.test(name) || looksRandom(v))) found.add(v);
    }
    for (const [key] of text.matchAll(/-----BEGIN[\s\S]*?-----END[^\n]*/g)) found.add(key);
  }
  return [...found];
}

export const hide = (text, secrets) => secrets.reduce((t, s) => (t.includes(s) ? t.split(s).join('••••') : t), String(text));

/** The same in all that a tool gives back. */
export function hideAll(value, secrets) {
  if (!secrets.length) return value;
  if (typeof value === 'string') return hide(value, secrets);
  if (Array.isArray(value)) return value.map((v) => hideAll(v, secrets));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, hideAll(v, secrets)]));
  return value;
}
