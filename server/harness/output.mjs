// What a tool brings back, cut at the source: the start and the end for the model, the whole on the disk, to be read
// again by parts. Kept with its conversation, and erased with it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../i18n.mjs';

export const LIMIT = 10_000;
const ID = /^[a-f0-9]{16}$/;
/** An image, a key or an archive written in letters: it says nothing to a model, and one letter can cost it one token. */
const ENCODED = /[A-Za-z0-9+/=_-]{60,}(?:\r?\n[A-Za-z0-9+/=_-]{60,})*/g;

export class Outputs {
  constructor(dataDir) {
    this.dir = path.join(dataDir, 'outputs');
  }
  _folder(owner) {
    return path.join(this.dir, crypto.createHash('sha256').update(String(owner)).digest('hex').slice(0, 24));
  }

  /** Short: as it is. Long: its two ends, and where the whole is. */
  bound(text, { owner = '', max = LIMIT } = {}) {
    const whole = String(text ?? '');
    const s = whole.replace(ENCODED, (m) => (m.length < 600 ? m : `${m.slice(0, 60)}[${tr(`… ${m.length} caractères encodés, illisibles`, `… ${m.length} encoded characters, not readable`)}]`));
    if (s.length <= max) return s;
    const half = Math.floor(max / 2);
    let more = '';
    if (owner) {
      const id = crypto.createHash('sha256').update(whole).digest('hex').slice(0, 16);
      const dir = this._folder(owner);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${id}.txt`), whole);
      more = tr(` Le texte entier est gardé : code_output_read { "id": "${id}", "offset": ligne, "limit": lignes }.`, ` The whole text is kept: code_output_read { "id": "${id}", "offset": line, "limit": lines }.`);
    }
    return `${s.slice(0, half)}\n[${tr(`${s.length - 2 * half} caractères coupés ici : demande moins de sortie (head, tail, grep).`, `${s.length - 2 * half} characters cut here: ask for less output (head, tail, grep).`)}${more}]\n${s.slice(-half)}`;
  }

  read(owner, id, { offset = 1, limit = 200 } = {}) {
    const file = ID.test(String(id)) ? path.join(this._folder(owner), `${id}.txt`) : '';
    if (!file || !fs.existsSync(file)) throw new Error(tr('Cette sortie n’existe plus.', 'This output no longer exists.'));
    const lines = fs.readFileSync(file, 'utf-8').split('\n');
    const from = Math.max(1, Math.floor(Number(offset) || 1));
    const part = lines.slice(from - 1, from - 1 + Math.min(1000, Math.max(1, Math.floor(Number(limit) || 200)))).join('\n');
    return { from, lines: lines.length, text: part.length > LIMIT ? `${part.slice(0, LIMIT)}…` : part };
  }

  forget(owner) {
    fs.rmSync(this._folder(owner), { recursive: true, force: true });
  }
}
