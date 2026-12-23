// Two things an agent could not do by itself: write to somebody the user knows, and put a file in an allowed folder.
// Both act: asked by default, done alone only when its user said so (freedom.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../i18n.mjs';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const MIME = { csv: 'text/csv', pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', txt: 'text/plain', md: 'text/markdown', json: 'application/json' };
const mimeOf = (name) => MIME[path.extname(name).slice(1).toLowerCase()] || 'application/octet-stream';

export const SEND_TOOL = 'channel_send';
export const WRITE_TOOL = 'connector_fs_write';

export class Hands {
  /**
   * @param {object} deps
   * @param {() => object} deps.gateway
   * @param {(where:object, name:string) => string} deps.boxFile path of a file of the box of this work
   * @param {(target:string) => void} deps.assertFolder throws outside the allowed folders
   */
  constructor({ gateway, boxFile, assertFolder, folders }) {
    Object.assign(this, { gateway, boxFile, assertFolder, folders });
  }

  /** The discussions already linked and allowed by the user: nobody else can be written to. */
  contacts() {
    const { channels, sessions } = this.gateway().status();
    const label = (id) => channels.find((c) => c.id === id)?.label || id;
    return sessions.filter((s) => s.allowed).map((s) => ({ id: s.id, name: `${label(s.channel)} · ${s.title || tr('discussion', 'discussion')}` }));
  }

  tools() {
    const to = this.contacts();
    const files = { type: 'array', items: { type: 'string' }, description: tr('Noms de fichiers créés dans la boîte, à joindre', 'Names of files made in the box, to attach') };
    return [
      ...(to.length
        ? [
            {
              name: SEND_TOOL,
              source: 'channels',
              description: tr(
                `Écrire à une personne ou à un groupe sur une messagerie reliée. Destinataires possibles : ${to.map((t) => `${t.id} (${t.name})`).join(', ')}.`,
                `Write to a person or a group on a linked channel. Possible recipients: ${to.map((t) => `${t.id} (${t.name})`).join(', ')}.`
              ),
              inputSchema: {
                type: 'object',
                properties: { to: { type: 'string', enum: to.map((t) => t.id) }, text: { type: 'string' }, files },
                required: ['to', 'text'],
              },
            },
          ]
        : []),
      ...(this.folders().length
        ? [
            {
              name: WRITE_TOOL,
              source: 'connector:filesystem',
              description: tr(
                'Enregistrer un fichier dans un dossier autorisé de l’ordinateur : un texte (content), ou un fichier créé dans la boîte (from_box). Un fichier existant n’est jamais écrasé : le nouveau prend un autre nom.',
                'Save a file in an allowed folder of the computer: a text (content), or a file made in the box (from_box). An existing file is never overwritten: the new one takes another name.'
              ),
              inputSchema: {
                type: 'object',
                properties: {
                  filePath: { type: 'string', description: tr(`Chemin complet. Dossiers autorisés : ${this.folders().join(' ; ')}`, `Full path. Allowed folders: ${this.folders().join(' ; ')}`) },
                  content: { type: 'string' },
                  from_box: { type: 'string', description: tr('Nom d’un fichier créé dans la boîte', 'Name of a file made in the box') },
                },
                required: ['filePath'],
              },
            },
          ]
        : []),
    ];
  }

  /** What the user reads before accepting: a name, never an id the model could dress up. */
  prepare(name, args) {
    const { _to, _risk, _box, ...asked } = args || {};
    if (name !== SEND_TOOL) return asked;
    const who = this.contacts().find((c) => c.id === asked.to);
    return { ...asked, ...(who ? { _to: who.name } : {}) };
  }

  async execute(name, args, where) {
    if (name === SEND_TOOL) {
      const who = this.contacts().find((c) => c.id === args.to);
      if (!who) throw fail(tr('Ce destinataire n’est pas relié à OpenLab, ou plus autorisé.', 'This recipient is not linked to OpenLab, or no longer allowed.'), 404);
      const files = (Array.isArray(args.files) ? args.files : []).slice(0, 5).map((f) => ({ name: path.basename(String(f)), mime: mimeOf(String(f)), data: fs.readFileSync(this.boxFile(where, String(f))) }));
      if (!String(args.text || '').trim() && !files.length) throw fail(tr('Le message est vide.', 'The message is empty.'));
      this.gateway().sendTo(args.to, String(args.text || '').slice(0, 20_000), files);
      return tr(`Message remis à ${who.name}${files.length ? `, avec ${files.map((f) => f.name).join(', ')}` : ''}.`, `Message handed to ${who.name}${files.length ? `, with ${files.map((f) => f.name).join(', ')}` : ''}.`);
    }
    const wanted = path.resolve(String(args.filePath || ''));
    this.assertFolder(String(args.filePath || ''));
    const data = args.from_box ? fs.readFileSync(this.boxFile(where, String(args.from_box))) : Buffer.from(String(args.content ?? ''));
    fs.mkdirSync(path.dirname(wanted), { recursive: true });
    const { dir, name: stem, ext } = path.parse(wanted);
    for (let i = 1; i < 1000; i++) {
      const target = i === 1 ? wanted : path.join(dir, `${stem} (${i})${ext}`);
      try {
        fs.writeFileSync(target, data, { flag: 'wx' });
        return tr(`Enregistré : ${target}`, `Saved: ${target}`);
      } catch (err) {
        if (err.code !== 'EEXIST') throw err;
      }
    }
    throw fail(tr('Trop de fichiers portent déjà ce nom.', 'Too many files already have this name.'));
  }
}
