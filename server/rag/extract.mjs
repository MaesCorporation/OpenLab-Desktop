// Text extraction for project documents (PDF, DOCX, text formats).
import mammoth from 'mammoth';

export const MAX_DOC_BYTES = 20 * 1024 * 1024;
export const MAX_TEXT_CHARS = 2_000_000;

const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|ya?ml|xml|html?|css|js|jsx|ts|tsx|py|rb|go|rs|java|c|cpp|h|cs|php|sh|sql|ini|toml|log)$/i;

export function detectKind(filename = '', mimeType = '') {
  const f = filename.toLowerCase();
  if (f.endsWith('.pdf') || mimeType === 'application/pdf') return 'pdf';
  if (f.endsWith('.docx') || mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
  if (TEXT_EXT.test(f) || mimeType.startsWith('text/') || mimeType === 'application/json') return 'text';
  return 'unknown';
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

/**
 * @param {{filename:string, mimeType?:string, content?:string, dataBase64?:string}} doc
 * @returns {Promise<{text:string, kind:string, pages?:number}>}
 */
export async function extractDocumentText({ filename, mimeType = '', content, dataBase64 }) {
  const kind = detectKind(filename, mimeType);
  if (typeof content === 'string' && !dataBase64) {
    return { text: content.slice(0, MAX_TEXT_CHARS), kind: kind === 'unknown' ? 'text' : kind };
  }
  if (typeof dataBase64 !== 'string' || !dataBase64) throw httpError(400, 'Document vide.');
  const buf = Buffer.from(dataBase64, 'base64');
  if (buf.length > MAX_DOC_BYTES) throw httpError(413, `Document trop volumineux (max ${MAX_DOC_BYTES / 1024 / 1024} Mo).`);

  if (kind === 'pdf') {
    const { getDocumentProxy, extractText } = await import('unpdf');
    let pdf;
    try {
      pdf = await getDocumentProxy(new Uint8Array(buf));
    } catch (err) {
      throw httpError(422, `PDF illisible (${err.message}).`);
    }
    const { text, totalPages } = await extractText(pdf, { mergePages: true });
    const clean = String(text || '').replace(/[ \t]+\n/g, '\n').trim();
    if (!clean) throw httpError(422, 'Ce PDF ne contient pas de texte extractible (document scanné ?). Un OCR serait nécessaire.');
    return { text: clean.slice(0, MAX_TEXT_CHARS), kind, pages: totalPages };
  }
  if (kind === 'docx') {
    try {
      const { value } = await mammoth.extractRawText({ buffer: buf });
      return { text: String(value || '').trim().slice(0, MAX_TEXT_CHARS), kind };
    } catch (err) {
      throw httpError(422, `DOCX illisible (${err.message}).`);
    }
  }
  if (kind === 'text') return { text: buf.toString('utf-8').slice(0, MAX_TEXT_CHARS), kind };
  throw httpError(415, 'Format non pris en charge. Formats acceptés : PDF, DOCX, TXT, MD, CSV, JSON et fichiers texte/code.');
}
