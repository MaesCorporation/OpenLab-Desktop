// The SKILL.md of a skill, whatever it is: written here, part of OpenLab, or installed from elsewhere. Only what the
// user wrote is changed where it is. For anything else, the change goes to a copy of theirs, read before it is installed.
import { redactText } from '../proactive/policy.mjs';
import { tr } from '../i18n.mjs';
import { diffLines } from './diff.mjs';
import { parseSkill } from './format.mjs';
import { lookInto } from './packages.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const KEPT = 40;
const MAX = 200_000;
const inYaml = (s) =>
  JSON.stringify(
    String(s || '')
      .replace(/\s+/g, ' ')
      .trim()
  );

export class SkillText {
  constructor({ db, skills, secrets = () => [] }) {
    Object.assign(this, { sql: db.db, skills, secrets });
  }

  _need(id) {
    const s = this.skills.listSkills().find((x) => x.id === id);
    if (!s) throw fail(tr('Skill introuvable.', 'Skill not found.'), 404);
    return s;
  }

  _path = (id) => `skills/${id}/SKILL.md`;

  _text(s) {
    if (s.external) return this.skills.packages.content(s.id).files.find((f) => f.path === 'SKILL.md')?.content || '';
    return `---\nname: ${inYaml(s.name)}\ndescription: ${inYaml(s.description || s.name)}\n---\n\n${String(s.instructions || '').trim()}\n`;
  }

  _versions(id) {
    return this.sql.prepare('SELECT n, at, author FROM workspace_history WHERE path = ? ORDER BY n DESC').all(this._path(id));
  }

  _keep(id, content, author) {
    const last = this.sql.prepare('SELECT n, content FROM workspace_history WHERE path = ? ORDER BY n DESC LIMIT 1').get(this._path(id));
    if (last?.content === content) return;
    const n = (last?.n || 0) + 1;
    this.sql
      .prepare('INSERT INTO workspace_history (path, n, at, author, content) VALUES (?, ?, ?, ?, ?)')
      .run(this._path(id), n, new Date().toISOString(), author, content);
    this.sql.prepare('DELETE FROM workspace_history WHERE path = ? AND n <= ?').run(this._path(id), n - KEPT);
  }

  /** `own`: changed where it is. Otherwise a change makes a copy, and `why` says so. */
  open(id) {
    const s = this._need(id);
    const text = this._text(s);
    const own = !s.external && !s.is_builtin;
    const copy = s.external?.origin.type === 'copy';
    return {
      id,
      name: s.name,
      text,
      own,
      copy,
      why: own
        ? ''
        : copy
          ? tr(
              'Votre copie : chaque changement en fait une nouvelle version, relue avant d’être installée.',
              'Your copy: each change makes a new version of it, read again before it is installed.'
            )
          : s.is_builtin
            ? tr(
                'Ce skill fait partie d’OpenLab. Le modifier en fait une copie à vous.',
                'This skill is part of OpenLab. Changing it makes a copy of your own.'
              )
            : tr(
                'Ce skill vient d’ailleurs : il reste tel que vous l’avez lu. Le modifier en fait une copie locale, à vous.',
                'This skill comes from elsewhere: it stays as you read it. Changing it makes a local copy of your own.'
              ),
      versions: this._versions(id),
      about: this._about(s, text),
    };
  }

  _about(s, text) {
    if (s.external) return this.skills.packages.about(s.id);
    return {
      ...lookInto(new Map([['SKILL.md', Buffer.from(text)]]), parseSkill(text)),
      author: s.is_builtin ? 'OpenLab' : tr('vous', 'you'),
      origin: null,
      version: '',
      scan: null,
    };
  }

  version(id, n) {
    const now = this._text(this._need(id));
    const row = this.sql.prepare('SELECT * FROM workspace_history WHERE path = ? AND n = ?').get(this._path(id), Number(n));
    if (!row) throw fail(tr('Version introuvable.', 'Version not found.'), 404);
    return { n: row.n, at: row.at, author: row.author, content: row.content, lines: diffLines(row.content, now) };
  }

  /**
   * @returns {Promise<{id?:string, preview?:object}>} `preview`: to be read, then installed like any other
   */
  async save(id, text) {
    const s = this._need(id);
    const words = `${String(text ?? '')
      .replace(/\r\n?/g, '\n')
      .trim()}\n`;
    if (words.length > MAX) throw fail(tr('Ce texte est trop long.', 'This text is too long.'));
    if (redactText(words, this.secrets()) !== words)
      throw fail(
        tr(
          'Une ligne ressemble à un mot de passe ou à une clé. Retirez-la : ce fichier n’est pas chiffré.',
          'A line looks like a password or a key. Remove it: this file is not encrypted.'
        )
      );
    const read = parseSkill(words);
    if (s.external) return { preview: await this.skills.packages.preview({ type: 'copy', of: id, text: words }) };
    if (!read.body) throw fail(tr('Les instructions manquent, sous l’en-tête.', 'The instructions are missing, under the header.'));
    const before = this._text(s);
    // Part of OpenLab: the original stays, the change is a skill of the user's own.
    const target = s.is_builtin ? null : s;
    const name = s.is_builtin && read.name === s.name ? tr(`${s.name} (ma copie)`, `${s.name} (my copy)`) : read.name;
    const saved = this.skills.saveSkill({
      ...(target ? { id: target.id } : {}),
      name,
      description: read.description,
      instructions: read.body,
      triggers: s.triggers,
      connectors: s.connectors,
      enabled: target ? s.enabled : true,
    });
    this._keep(saved.id, before, 'app');
    this._keep(saved.id, this._text(saved), 'you');
    return { id: saved.id };
  }

  /** After the installation of a copy: what it said joins its versions. */
  installed(id) {
    const s = this.skills.listSkills().find((x) => x.id === id);
    if (s?.external?.origin.type !== 'copy') return;
    if (!this._versions(id).length) {
      const root = this.skills.listSkills().find((x) => x.id === s.external.origin.of);
      if (root) this._keep(id, this._text(root), 'app');
    }
    this._keep(id, this._text(s), 'you');
  }

  forget(id) {
    this.sql.prepare('DELETE FROM workspace_history WHERE path = ?').run(this._path(id));
  }
}
