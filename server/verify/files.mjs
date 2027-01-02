// A file that was made, opened again as its reader would: it opens, it holds something, and its tables hold together.
import path from 'node:path';
import { look, readCsv } from '../files/preview.mjs';
import { isReal } from '../files/real.mjs';
import { countIn } from '../files/size.mjs';
import { tr } from '../i18n.mjs';
import { extractDocumentText } from '../rag/extract.mjs';
import { strip } from './strip.mjs';

const ext = (n) => path.extname(n).slice(1).toLowerCase();
const ERRORS = /#(?:REF|DIV\/0|VALUE|NAME|N\/A|NUM|NULL)[!?]?/;

/**
 * @returns {Promise<{ok:boolean, what:string, why:string}|null>} null: a kind that is not opened here
 */
export async function checkFile(name, data) {
  const bad = (why, what = '') => ({ ok: false, what, why });
  const good = (what) => ({ ok: true, what, why: '' });
  const kind = ext(name);
  if (!data.length) return bad(tr('le fichier est vide', 'the file is empty'));
  if (!isReal(name, data.subarray(0, 512))) return bad(tr(`il ne s’ouvre pas : ce n’est pas un vrai .${kind}`, `it does not open: it is not a real .${kind}`));
  try {
    if (kind === 'json') {
      JSON.parse(data.toString('utf-8'));
      return good('JSON');
    }
    if (kind === 'csv' || kind === 'tsv') {
      const { rows } = readCsv(data.toString('utf-8'));
      const width = rows[0]?.length || 0;
      if (rows.length < 2) return bad(tr('aucune ligne sous les titres', 'no line under the titles'));
      const titles = rows[0].map((c) => String(c ?? '').trim());
      if (titles.some((t) => !t)) return bad(tr('une colonne n’a pas de titre', 'a column has no title'));
      if (new Set(titles.map((t) => t.toLowerCase())).size < titles.length) return bad(tr('deux colonnes ont le même titre', 'two columns have the same title'));
      const off = rows.findIndex((r) => r.length !== width);
      if (off > 0) return bad(tr(`la ligne ${off + 1} a ${rows[off].length} colonnes au lieu de ${width}`, `line ${off + 1} has ${rows[off].length} columns instead of ${width}`));
      return good(tr(`${rows.length - 1} lignes, ${width} colonnes`, `${rows.length - 1} lines, ${width} columns`));
    }
    if (['xlsx', 'xlsm', 'ods'].includes(kind)) {
      const read = await look(data, name);
      const sheets = read.sheets || [];
      const cells = sheets.flatMap((s) => s.rows.flat());
      if (!cells.some((c) => c !== null && String(c).trim())) return bad(tr('aucune cellule remplie', 'no filled cell'));
      const wrong = cells.find((c) => ERRORS.test(String(c ?? '')));
      if (wrong) return bad(tr(`une cellule affiche ${wrong}`, `a cell shows ${wrong}`));
      return good(tr(`${sheets.length} feuille${sheets.length > 1 ? 's' : ''}`, `${sheets.length} sheet${sheets.length === 1 ? '' : 's'}`));
    }
    if (kind === 'pptx') {
      const n = await countIn(name, data);
      return n ? good(tr(`${n} diapositive${n > 1 ? 's' : ''}`, `${n} slide${n === 1 ? '' : 's'}`)) : bad(tr('aucune diapositive', 'no slide'));
    }
    if (['docx', 'pdf'].includes(kind)) {
      const { text } = await extractDocumentText({ filename: name, dataBase64: data.toString('base64'), mimeType: '' });
      const n = text.split(/\s+/).filter(Boolean).length;
      return n > 2 ? good(tr(`${n} mots`, `${n} words`)) : bad(tr('aucun texte lisible', 'no readable text'));
    }
  } catch (err) {
    return bad(tr(`il ne s’ouvre pas (${String(err.message).slice(0, 120)})`, `it does not open (${String(err.message).slice(0, 120)})`));
  }
  return null;
}

/** The links of a page to files that are not there. @param {(p:string)=>boolean} there */
export function brokenLinks(html, there, from = '') {
  const out = [];
  for (const [, , url] of strip(html, /<!--[\s\S]*?-->/g).matchAll(/<(?:script|link|img|a|source|iframe|video|audio)\b[^>]*?\s(src|href)=["']([^"'#?]+)[^"']*["']/gi)) {
    if (/^(?:[a-z][\w+.-]*:|\/\/)/i.test(url) || /[{$<]/.test(url)) continue;
    const p = path.posix.normalize(url.startsWith('/') ? url.slice(1) : path.posix.join(path.posix.dirname(from), decodeURIComponent(url)));
    if (!there(p) && !there(path.posix.join(p, 'index.html'))) out.push(url);
  }
  return [...new Set(out)];
}
