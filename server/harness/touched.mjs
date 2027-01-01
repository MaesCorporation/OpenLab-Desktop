// "It is done", and nothing was: the worst answer, because nobody looks (AgentChaos, arXiv 2608.06790, calls it a silent
// failure). Seen with a small model: a command that changed nothing, then "I have added the function". The folder knows.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { walk } from '../code/tools.mjs';

const MAX_FILES = 3000;
const MAX_SIZE = 300_000;

/** Each file by its content, or by its size and date when it is big. null: too many files to know. */
export function folderNow(root) {
  const seen = new Map();
  for (const f of fs.existsSync(root) ? walk(root) : []) {
    if (seen.size >= MAX_FILES) return null;
    try {
      const at = path.join(root, f);
      const s = fs.statSync(at);
      seen.set(f, s.size > MAX_SIZE ? `${s.size} ${s.mtimeMs}` : crypto.createHash('sha1').update(fs.readFileSync(at)).digest('hex'));
    } catch {
      // gone meanwhile
    }
  }
  return seen;
}

/** @returns {boolean|null} null: not known */
export function folderChanged(before, root) {
  const now = before && folderNow(root);
  if (!now) return null;
  return now.size !== before.size || [...now].some(([f, v]) => before.get(f) !== v);
}

/** A request that leaves something in the folder when it is done. Looking, running or explaining does not. */
const LEAVES = /\b(?:corrig|cré|cree|ajout|modifi|chang|écri[st]|ecri[st]|supprim|renomm|remplac|mets|mett|répar|traduis|convert|fix|add|create|write|remove|rename|replace|implement|update|refactor)[\wéèê]*/i;
const ONLY_ASKS = /^(?:comment|pourquoi|c['’]est quoi|qu|que|explique|how|why|what|explain|who|when)\b|\bsans rien (?:changer|modifier)\b|\bne (?:change|modifie|touche|corrige)[\wz]* (?:rien|pas)\b/i;
export const leavesFiles = (asked) => LEAVES.test(asked) && !ONLY_ASKS.test(String(asked).trim());
