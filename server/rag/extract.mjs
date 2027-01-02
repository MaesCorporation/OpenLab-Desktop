// The words of a file: for the documents of a project, the files joined to a message, and the search of the Library.
// Nothing in a file is run, and no link in it is followed.
import { toMarkdown } from '../files/change.mjs';
import { decode, extOf, look, SILENT } from '../files/preview.mjs';
import { tr } from '../i18n.mjs';

export const MAX_DOC_BYTES = 20 * 1024 * 1024;
export const MAX_TEXT_CHARS = 2_000_000;
const MAX_FORMULAS = 60;

const TEXT_EXT =
  /\.(txt|md|markdown|csv|tsv|json|jsonl|ya?ml|xml|html?|css|js|mjs|cjs|jsx|ts|tsx|py|rb|go|rs|java|c|cpp|h|cs|php|sh|ps1|sql|ini|toml|log|svg)$/i;
const OFFICE = {
  docx: 'docx',
  doc: 'document',
  odt: 'document',
  rtf: 'document',
  xlsx: 'table',
  xlsm: 'table',
  xls: 'table',
  ods: 'table',
  pptx: 'slides',
  ppt: 'slides',
  odp: 'slides',
  zip: 'archive',
  tar: 'archive',
  tgz: 'archive',
  gz: 'archive',
};

export function detectKind(filename = '', mimeType = '') {
  const f = filename.toLowerCase();
  if (f.endsWith('.pdf') || mimeType === 'application/pdf') return 'pdf';
  if (OFFICE[extOf(f)]) return OFFICE[extOf(f)];
  if (mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
  if (TEXT_EXT.test(f) || mimeType.startsWith('text/') || mimeType === 'application/json') return 'text';
  return 'unknown';
}

function httpError(status, message, more) {
  return Object.assign(new Error(message), { status, ...more });
}

/** One damaged page does not take the others away. */
async function pageByPage(pdf) {
  const text = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const items = await pdf.getPage(n).then((p) => p.getTextContent(), () => null).then((c) => c?.items || [], () => []);
    text.push(items.map((i) => `${i.str ?? ''}${i.hasEOL ? '\n' : ''}`).join(''));
  }
  if (!text.some((t) => t.trim())) throw httpError(422, tr('PDF illisible : il est abîmé.', 'Unreadable PDF: it is damaged.'));
  return { text, totalPages: pdf.numPages };
}

async function pdfText(buf) {
  const { getDocumentProxy, extractText } = await import('unpdf');
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(buf));
  } catch (err) {
    throw httpError(
      422,
      err.name === 'PasswordException'
        ? tr('Ce PDF est protégé par un mot de passe.', 'This PDF is protected by a password.')
        : tr(`PDF illisible (${err.message}).`, `Unreadable PDF (${err.message}).`)
    );
  }
  const { text, totalPages } = await extractText(pdf, { mergePages: false }).catch(() => pageByPage(pdf));
  const pages = text.map((t) =>
    String(t || '')
      .replace(/[ \t]+\n/g, '\n')
      .trim()
  );
  if (!pages.some(Boolean))
    throw httpError(
      422,
      tr(
        'Ce PDF est une image : aucun texte à lire (document scanné). Un modèle qui voit les images peut le lire page par page.',
        'This PDF is a picture: no text to read (scanned document). A model that sees pictures can read it page by page.'
      ),
      { code: 'scanned', pages: totalPages }
    );
  return { text: pages.join('\n\n'), pages: totalPages, empty: pages.filter((p) => !p).length };
}

/**
 * @param {{filename:string, mimeType?:string, content?:string, dataBase64?:string, data?:Buffer}} doc
 * @returns {Promise<{text:string, kind:string, pages?:number, note?:string}>} `note`: what could not be read, for the user
 */
export async function extractDocumentText({ filename, mimeType = '', content, dataBase64, data }) {
  const kind = detectKind(filename, mimeType);
  if (typeof content === 'string' && !dataBase64 && !data) {
    return { text: content.slice(0, MAX_TEXT_CHARS), kind: kind === 'unknown' ? 'text' : kind };
  }
  if (!data && (typeof dataBase64 !== 'string' || !dataBase64)) throw httpError(400, tr('Document vide.', 'Empty document.'));
  const buf = data || Buffer.from(dataBase64, 'base64');
  const mb = MAX_DOC_BYTES / 1024 / 1024;
  if (buf.length > MAX_DOC_BYTES) throw httpError(413, tr(`Document trop volumineux (max ${mb} Mo).`, `Document too large (${mb} MB at most).`));
  const cut = (text, more = {}) => ({ text: text.slice(0, MAX_TEXT_CHARS), kind, ...more });

  if (kind === 'pdf') {
    const { text, pages, empty } = await pdfText(buf);
    return cut(text, {
      pages,
      ...(empty ? { note: tr(`${empty} page(s) sans texte : sans doute des images.`, `${empty} page(s) without text: probably pictures.`) } : {}),
    });
  }
  if (kind === 'text' || kind === 'unknown') {
    const text = decode(buf);
    if (kind === 'text' || (text && !SILENT.test(extOf(filename)))) return cut(text);
    throw httpError(
      415,
      tr(
        'Format non pris en charge. Formats acceptés : PDF, Word, Excel, présentations, texte, code et archives ZIP.',
        'Format not supported. Accepted: PDF, Word, Excel, presentations, text, code and ZIP archives.'
      )
    );
  }
  if (kind === 'archive') {
    const list = await look(buf, filename);
    if (list.kind !== 'list') throw httpError(422, list.why || tr('Cette archive est abîmée.', 'This archive is damaged.'));
    return cut(
      [
        tr(`Archive de ${list.files.length} fichiers, non décompressée :`, `Archive of ${list.files.length} files, not unpacked:`),
        ...list.files.map((f) => `- ${f.name} (${tr(`${f.size} octets`, `${f.size} bytes`)})`),
        ...(list.cut ? ['…'] : []),
      ].join('\n')
    );
  }
  try {
    let text = await toMarkdown(buf, filename);
    if (kind === 'table') {
      // What a cell calculates is part of what the table says.
      const { sheets = [], macros } = await look(buf, filename);
      const formulas = sheets.flatMap((s) =>
        Object.entries(s.f || {}).map(([at, f]) => {
          const [r, c] = at.split(',').map(Number);
          return `${sheets.length > 1 ? `${s.name} ` : ''}${letters(c)}${r + 1} ${f}`;
        })
      );
      if (formulas.length)
        text += `\n\n${tr('Formules', 'Formulas')} :\n${formulas.slice(0, MAX_FORMULAS).join('\n')}${formulas.length > MAX_FORMULAS ? `\n… (${formulas.length})` : ''}`;
      const cuts = sheets.some((s) => s.cut);
      const note = [
        macros && tr('Les macros n’ont pas été exécutées.', 'The macros were not run.'),
        cuts && tr('Le tableau est trop grand : seul le début est lu.', 'The table is too large: only its beginning is read.'),
      ].filter(Boolean);
      return cut(text, note.length ? { note: note.join(' ') } : {});
    }
    return cut(text);
  } catch (err) {
    if (err.status) throw err;
    const type = extOf(filename).toUpperCase();
    throw httpError(422, tr(`Fichier ${type} illisible : il est abîmé ou protégé.`, `Unreadable ${type} file: it is damaged or protected.`));
  }
}
const letters = (n) => (n < 26 ? '' : letters(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));
