// What the sources of the user may reach on this computer: a folder among those they allowed, and the read-only tools of
// the MCP servers they set up. Nothing here writes, and nothing goes around the rules of the connectors.
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../../i18n.mjs';
import { fail } from '../common.mjs';

const READABLE = /\.(txt|md|markdown|csv|tsv|json|html?|xml|pdf|docx?|odt|rtf|xlsx?|ods|pptx?|odp)$/i;
const MOST_FILES = 400;
const MOST_ENTRIES = 5000;
const MOST_BYTES = 10 * 1024 * 1024;
const WORDS = 60_000;

/** @param {{allowed:(target:string) => void, extract:(d:{filename:string, data:Buffer}) => Promise<{text:string}>}} deps `allowed` throws outside of the folders the user allowed */
export function userFolders({ allowed, extract }) {
  /** What was read, until the file changes. */
  const known = new Map();
  const check = (folder) => {
    if (!path.isAbsolute(folder) || !fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory())
      throw fail(tr('Dossier introuvable : donnez son chemin complet.', 'Folder not found: give its full path.'));
    try {
      allowed(folder);
    } catch (err) {
      throw fail(err.message, 403);
    }
  };
  return {
    check,
    /** @returns {Promise<{name:string, text:string, cut:boolean, date:string}[]>} */
    async read(folder, signal) {
      check(folder); // the user may have taken it back since
      const files = [];
      const left = [folder];
      for (let seen = 0; left.length && files.length < MOST_FILES && seen < MOST_ENTRIES;) {
        signal?.throwIfAborted();
        const dir = left.shift();
        for (const e of await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])) {
          if (++seen > MOST_ENTRIES) break;
          // A link could lead out of the folder: it is not followed. Hidden folders are not documents.
          if (e.isSymbolicLink() || /^[.~$]|^node_modules$/.test(e.name)) continue;
          const at = path.join(dir, e.name);
          if (e.isDirectory()) left.push(at);
          else if (e.isFile() && READABLE.test(e.name) && files.length < MOST_FILES) files.push(at);
        }
      }
      const out = [];
      for (const at of files) {
        signal?.throwIfAborted();
        let file = null;
        try {
          allowed(at);
          // Opened once: what is measured is what is read.
          file = await fs.promises.open(at);
          const { mtimeMs, size } = await file.stat();
          if (size > MOST_BYTES) continue;
          let doc = known.get(at);
          if (doc?.mtimeMs !== mtimeMs) {
            const { text = '' } = await extract({ filename: path.basename(at), data: await file.readFile() });
            doc = { mtimeMs, text: text.slice(0, WORDS), cut: text.length > WORDS };
            if (known.size >= MOST_FILES) known.delete(known.keys().next().value);
            known.set(at, doc);
          }
          if (doc.text.trim())
            out.push({
              name: path.relative(folder, at).split(path.sep).join('/'),
              text: doc.text,
              cut: doc.cut,
              date: new Date(mtimeMs).toISOString().slice(0, 10),
            });
        } catch {
          // Protected, damaged or gone meanwhile: the other files are read.
        } finally {
          await file?.close();
        }
      }
      return out;
    },
  };
}

/** The field that takes the words of a search: the only text it asks for, or the one named like it. */
const fieldOf = (schema = {}) => {
  const props = Object.entries(schema.properties || {}).filter(([, p]) => p?.type === 'string' && !p.enum);
  const needed = schema.required || [];
  const field = (props.find(([k]) => /^(q|query|search|search_?(query|text|terms?)|question|keywords?|text|terms?)$/i.test(k)) ||
    (props.length === 1 ? props[0] : []))[0];
  return field && needed.every((k) => k === field) ? field : '';
};

/** Only the tools that say themselves that they read and change nothing, and that take a question. */
export function userTools({ list, call }) {
  return {
    tools: () =>
      list()
        .filter((t) => t.annotations?.readOnlyHint === true && t.annotations?.destructiveHint !== true)
        .map((t) => ({
          name: t.name,
          field: fieldOf(t.inputSchema),
          label: `${/^\[MCP:(.+?)\]/.exec(t.description)?.[1] || 'MCP'} · ${t.annotations.title || t.rawName}`,
        }))
        .filter((t) => t.field),
    call,
  };
}
