// What the user joined to a conversation or a study, copied into its box: the originals are never touched.
import fs from 'node:fs';
import path from 'node:path';

const MAX = 100 * 1024 * 1024;
/** Their text was read when they were joined, and only that text was kept. */
const READ_AS_TEXT = /\.(pdf|docx?|xlsx?|xlsm|pptx?|odt|ods|odp|rtf|epub)$/i;
const textName = (name) => (READ_AS_TEXT.test(name) ? `${name}.txt` : name);

export function boxInputs({ db, originals }, { conversationId, owner }) {
  if (owner?.startsWith('study:')) {
    const id = owner.slice(6);
    const files = db.db.prepare('SELECT name, content FROM research_files WHERE study_id = ?').all(id);
    const docs = db.db.prepare("SELECT title, content FROM research_sources WHERE study_id = ? AND kind != 'web' AND content != ''").all(id);
    return [
      ...files.map((f) => ({ name: f.name, data: f.content })),
      ...docs.map((d) => ({ name: path.extname(d.title) ? textName(d.title) : `${d.title}.txt`, data: d.content })),
    ];
  }
  if (!conversationId) return [];
  const out = [];
  for (const m of db.getConversation(conversationId)?.messages || [])
    for (const a of m.attachments || []) {
      if (a.id && originals.has(a.id)) {
        const file = path.join(originals.dir, a.id);
        const fd = fs.openSync(file, 'r');
        try {
          if (fs.fstatSync(fd).size <= MAX) out.push({ name: a.name, data: fs.readFileSync(fd) });
        } finally {
          fs.closeSync(fd);
        }
      } else if (a.dataUrl) out.push({ name: a.name, data: Buffer.from(a.dataUrl.split(',')[1] || '', 'base64') });
      else if (a.textContent) out.push({ name: textName(a.name), data: a.textContent });
    }
  return out;
}
