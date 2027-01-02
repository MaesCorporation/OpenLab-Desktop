// "It is done", and nothing was: the worst answer, because nobody looks (AgentChaos, arXiv 2608.06790, calls it a silent
// failure). Seen with a small model: a command that changed nothing, then "I have added the function". The folder knows.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { walk } from '../code/tools.mjs';

const MAX_FILES = 10_000;
const MAX_SIZE = 300_000;
const MAX_READ = 20_000_000; // in all: the program does nothing else meanwhile

/**
 * Each file by its content, or by its size and date when it is big or when enough was read: a command that writes a file again
 * as it was has changed nothing. null: too many files to know.
 * @param {Map<string,string>} [before] looked at in the same way, to compare
 */
export function folderNow(root, before) {
  const seen = new Map();
  let read = 0;
  for (const f of fs.existsSync(root) ? walk(root) : []) {
    if (seen.size >= MAX_FILES) return null;
    let fd;
    try {
      fd = fs.openSync(path.join(root, f), 'r');
      const s = fs.fstatSync(fd);
      const byDate = before?.has(f) ? before.get(f).startsWith('date ') : s.size > MAX_SIZE || read + s.size > MAX_READ;
      if (!byDate) read += s.size;
      seen.set(f, byDate || s.size > MAX_SIZE ? `date ${s.size} ${s.mtimeMs}` : crypto.createHash('sha1').update(fs.readFileSync(fd)).digest('hex'));
    } catch {
      // gone meanwhile
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  }
  return seen;
}

/** @returns {boolean|null} null: not known */
export function folderChanged(before, root) {
  const now = before && folderNow(root, before);
  if (!now) return null;
  return now.size !== before.size || [...now].some(([f, v]) => before.get(f) !== v);
}

/** A request that leaves something in the folder when it is done. Looking, running or explaining does not. */
const LEAVES = /\b(?:corrig|cré|cree|ajout|modifi|chang|écri[st]|ecri[st]|supprim|renomm|remplac|mets|mett|répar|traduis|convert|fix|add|create|write|remove|rename|replace|implement|update|refactor)[\wéèê]*/i;
const ONLY_ASKS = /^(?:comment|pourquoi|c['’]est quoi|qu|que|explique|how|why|what|explain|who|when)\b|\bsans rien (?:changer|modifier)\b|\bne (?:change|modifie|touche|corrige)[\wz]* (?:rien|pas)\b/i;
export const leavesFiles = (asked) => LEAVES.test(asked) && !ONLY_ASKS.test(String(asked).trim());
