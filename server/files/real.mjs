// A file is what its name says. Small models write a table as plain text and call it "budget.xlsx": Excel would refuse
// it. OpenLab makes the real one from the same content; what cannot be made so is not joined, and the model is told.
import fs from 'node:fs';
import { extOf } from './preview.mjs';
import { makeFile } from './write.mjs';

const starts =
  (...signs) =>
  (head) =>
    signs.some((s) => head.subarray(0, s.length).equals(Buffer.from(s, 'latin1')));
const ZIP = starts('PK\x03\x04', 'PK\x05\x06');
const OLD_OFFICE = starts('\xd0\xcf\x11\xe0');
const SIGNS = {
  ...Object.fromEntries(['xlsx', 'xlsm', 'docx', 'pptx', 'odt', 'ods', 'odp', 'epub', 'zip'].map((e) => [e, ZIP])),
  ...Object.fromEntries(['xls', 'doc', 'ppt'].map((e) => [e, OLD_OFFICE])),
  pdf: (head) => head.includes('%PDF-'),
  png: starts('\x89PNG'),
  jpg: starts('\xff\xd8\xff'),
  jpeg: starts('\xff\xd8\xff'),
  gif: starts('GIF8'),
  webp: (head) => starts('RIFF')(head) && head.includes('WEBP'),
};
export const isReal = (name, head) => SIGNS[extOf(name)]?.(head) ?? true;

/** The text in a file, or '' when it holds anything else. */
function plainText(data) {
  if (data.length > 1_000_000 || data.includes(0)) return '';
  const text = data.toString('utf8').replace(/^\ufeff/, '');
  return text.includes('\ufffd') || /^\s*<(?:!doctype|html|\?xml)/i.test(text) ? '' : text;
}

/** @returns {Promise<'real'|'remade'|'false'>} `remade`: the file on the disk is now what its name says */
export async function genuine(file, name) {
  const head = Buffer.alloc(1024);
  // The same open file from the look to the writing: what is written over is what was read.
  const fd = await fs.promises.open(file, 'r+').catch(() => fs.promises.open(file, 'r'));
  try {
    await fd.read(head, 0, 1024, 0);
    if (isReal(name, head)) return 'real';
    if (!['xlsx', 'docx', 'pdf'].includes(extOf(name))) return 'false';
    const { size } = await fd.stat();
    if (size > 1_000_000) return 'false';
    const all = Buffer.alloc(size);
    await fd.read(all, 0, size, 0);
    const text = plainText(all);
    if (!text.trim()) return 'false';
    const { data } = await makeFile(name, text);
    await fd.truncate(0);
    await fd.write(data, 0, data.length, 0);
    return 'remade';
  } catch {
    return 'false'; // a wrong formula, a placeholder: the model writes it again
  } finally {
    await fd.close();
  }
}
