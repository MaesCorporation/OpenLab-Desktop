// What a page asks for and is not there: a small model wrote `logic.js`, then a page that loads `app.js`, and said that
// everything worked. Aider and SWE-agent look at a file after each change of it, OpenCode too (its language servers). Here
// at the end only: a page is often written before the files it uses.
import fs from 'node:fs';
import path from 'node:path';

const MAX_FILES = 40;
const SKIP = /^(?:node_modules|dist|build|vendor|\..*)$/;
/** Filled later by a program, or somewhere else than in this folder. */
const NOT_A_FILE = /^(?:[a-z][a-z\d+.-]*:|\/|#|\?)|[{}<>$*`\s]|^$/i;
const PAGE = [/<(?:script|img|source|iframe|audio|video)\b[^>]*?\ssrc\s*=\s*["']([^"']*)["']/gi, /<(?:link|a)\b[^>]*?\shref\s*=\s*["']([^"']*)["']/gi];
const CODE = [/\b(?:import|export)\s[^'"`;()]*?\bfrom\s*["'](\.{1,2}\/[^"']+)["']/g, /\bimport\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g];
/** The text without its comments, one never closed included: it hides all that follows. Only read, never shown. */
const COMMENTS = /<!--[\s\S]*?(?:-->|(?![\s\S]))|\/\*[\s\S]*?\*\/|(?<=^|[\s;])\/\/.*$/m;
const without = (text) => text.split(COMMENTS).join(' ');

function pagesOf(root, since, dir = '', depth = 0, found = []) {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    if (found.length >= MAX_FILES) break;
    const p = path.join(dir, e.name);
    if (e.isDirectory() && depth < 2 && !SKIP.test(e.name)) pagesOf(root, since, p, depth + 1, found);
    else if (e.isFile() && /\.html?$/i.test(e.name) && fs.statSync(path.join(root, p)).mtimeMs >= since) found.push(p);
  }
  return found;
}

/**
 * The files that the pages written since `since` ask for, and that are not there.
 * @returns {{page:string, asks:string}[]}
 */
export function missingFiles(root, since = 0) {
  const missing = [];
  const seen = new Set();
  const look = (file, depth = 0) => {
    if (seen.has(file) || seen.size > MAX_FILES || fs.statSync(path.join(root, file)).size > 500_000) return;
    seen.add(file);
    const page = /\.html?$/i.test(file);
    const text = fs.readFileSync(path.join(root, file), 'utf-8');
    // A template: its addresses are made by the program that serves it.
    if (page && /\{[{%]/.test(text)) return;
    const body = without(text);
    for (const re of page ? [...PAGE, ...CODE] : CODE)
      for (const [, asked] of body.matchAll(re)) {
        if (NOT_A_FILE.test(asked)) continue;
        let name = asked.replace(/[?#].*$/, '');
        try {
          name = decodeURIComponent(name);
        } catch {
          // as it is
        }
        const at = path.join(path.dirname(file), name);
        // Out of the folder: never looked at.
        if (at.startsWith('..')) continue;
        if (!fs.existsSync(path.join(root, at))) missing.push({ page: file, asks: asked });
        else if (/\.m?js$/i.test(at) && depth < 3) look(at, depth + 1);
      }
  };
  try {
    for (const p of pagesOf(root, since)) look(p);
  } catch {
    // A folder that moved, a file that cannot be read: nothing to say about it.
  }
  return missing.filter((m, i) => missing.findIndex((o) => o.page === m.page && o.asks === m.asks) === i).slice(0, 5);
}

/** The same, said to the model once, before its last word. */
export const missingText = (list) => (list.length ? `Not finished: ${list.map((m) => `\`${m.page.split(path.sep).join('/')}\` uses \`${m.asks}\``).join(', ')}, and no such file is there. Look at the names of the files in the folder, correct it, then finish.` : '');
