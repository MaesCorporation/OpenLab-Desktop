// What a model can do in the folder the user opened: find, read, change, run. Every path stays inside the folder; what
// comes back is cut at the source; a change is told to the model in one line, and shown to the user line by line.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { cleanEnv, detectShell, killTree, runCommand, spawnShell } from '../harness/shell.mjs';
import { tr } from '../i18n.mjs';
import { isSecretFile } from '../security/auto.mjs';
import { resolveInside } from '../security/paths.mjs';
import { shortDiff } from './diff.mjs';
import { nearlyThere, overOwn } from './passage.mjs';
import { consoleText } from '../harness/console.mjs';
import { decodeText, encodeLike, sameEndings } from './textfile.mjs';
import { hideAll, secretsIn, stillHidden, unhide } from './secrets.mjs';
import { testsIn, withoutColours } from './testresult.mjs';

export const SKIPPED = new Set(['node_modules', '.git', 'dist', 'build', '.next', '__pycache__', 'release', '.venv', 'venv', 'target', '.cache', 'coverage']);
const MAX_READ = 24_000;
const MAX_FILE = 5_000_000;
const DEFAULT_LINES = 400;
/** A file this short is shown when a passage is not found in it. */
const MAX_SHOWN = 4000;

const str = (description) => ({ type: 'string', description });
const int = (description) => ({ type: 'integer', description });
const tool = (name, description, properties, required) => ({ name, source: 'code_mode', description, inputSchema: { type: 'object', properties, required } });

/** The same list, in the same order, for a whole session. `access`: 'read' leaves out what changes something. */
export function codeTools({ access = 'write' } = {}) {
  const at = str(tr('Chemin dans le dossier', 'Path in the folder'));
  const read = [
    tool('code_search', tr('Chercher une expression régulière dans les fichiers du dossier. À faire avant de lire des fichiers entiers.', 'Search a regular expression in the files of the folder. Do it before reading whole files.'), { pattern: str(tr('Expression régulière', 'Regular expression')), glob: str(tr('Seulement ces fichiers, ex. **/*.ts', 'Only these files, e.g. **/*.ts')), path: at }, ['pattern']),
    tool('code_list_files', tr('Lister les fichiers du dossier.', 'List the files of the folder.'), { glob: str(tr('Ex. src/**/*.tsx', 'E.g. src/**/*.tsx')), path: at }, []),
    tool('code_read_file', tr(`Lire un fichier, ${DEFAULT_LINES} lignes à la fois.`, `Read a file, ${DEFAULT_LINES} lines at a time.`), { path: at, offset: int(tr('Première ligne (1)', 'First line (1)')), limit: int(tr('Nombre de lignes', 'Number of lines')) }, ['path']),
    tool('code_output_read', tr('Relire une partie d’une longue sortie gardée.', 'Read a part of a long output that was kept.'), { id: str('id'), offset: int(tr('Première ligne', 'First line')), limit: int(tr('Nombre de lignes', 'Number of lines')) }, ['id']),
  ];
  if (access !== 'write') return read;
  return [
    ...read,
    tool('code_edit_file', tr('Remplacer un passage exact d’un fichier. `old` doit s’y trouver une seule fois, espaces compris.', 'Replace an exact passage of a file. `old` must be there exactly once, spaces included.'), { path: at, old: str(tr('Texte à remplacer', 'Text to replace')), new: str(tr('Nouveau texte', 'New text')), all: { type: 'boolean', description: tr('Toutes les occurrences', 'Every occurrence') } }, ['path', 'old', 'new']),
    tool('code_write_file', tr('Créer un fichier, ou le réécrire en entier.', 'Create a file, or write it again whole.'), { path: at, content: str(tr('Contenu entier', 'Whole content')) }, ['path', 'content']),
    tool('code_delete_file', tr('Supprimer un fichier.', 'Delete a file.'), { path: at }, ['path']),
    tool(
      'code_shell',
      tr(`Lancer une commande (${detectShell().name}) dans le dossier : tests, git, paquets… Un shell neuf à chaque fois. \`background\` pour un serveur.`, `Run a command (${detectShell().name}) in the folder: tests, git, packages… A new shell each time. \`background\` for a server.`),
      { command: str(tr('Commande', 'Command')), cwd: str(tr('Sous-dossier', 'Subfolder')), seconds: int(tr('Durée au plus (120 sans rien dire). Aucun maximum : 10800 pour 3 h', 'Time limit (120 when not said). No maximum: 10800 for 3 h')), background: { type: 'boolean', description: tr('Laisser tourner', 'Leave it running') } },
      ['command']
    ),
  ];
}

/** `**`, `*`, `?` and `{a,b}`, on a path written with slashes. */
export function globToRegExp(glob) {
  let out = '';
  const g = glob.replace(/^\.?\//, '');
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') {
      i += g[i + 2] === '/' ? 2 : 1;
      out += g[i] === '/' ? '(?:.*/)?' : '.*';
    } else if (c === '*') out += '[^/]*';
    else if (c === '?') out += '[^/]';
    else if (c === '{') out += '(?:';
    else if (c === '}') out += ')';
    else if (c === ',') out += '|';
    else out += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  // "*.ts" alone means anywhere, as people write it.
  return new RegExp(`^${g.includes('/') ? '' : '(?:.*/)?'}${out}$`, 'i');
}

let rg;
const ripgrep = () => (rg ??= spawnSync('rg', ['--version'], { windowsHide: true }).status === 0);

/** Files of the folder, the closest first, without what Git leaves out when it is there. */
export function* walk(root, dir = root, depth = 0) {
  if (!depth && fs.statSync(dir, { throwIfNoEntry: false })?.isFile()) {
    yield path.relative(root, dir).split(path.sep).join('/');
    return;
  }
  if (depth > 12) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
  } catch {
    return;
  }
  for (const e of entries) if (e.isFile()) yield path.relative(root, path.join(dir, e.name)).split(path.sep).join('/');
  for (const e of entries) if (e.isDirectory() && !SKIPPED.has(e.name)) yield* walk(root, path.join(dir, e.name), depth + 1);
}

const isBinary = (buf) => buf.subarray(0, 8000).includes(0);
function readText(file, shown) {
  // Weighed and read through the same handle: what is measured is what is read, even if the name changes hands meanwhile.
  let fd;
  try {
    fd = fs.openSync(file, 'r');
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') throw new Error(tr(`Fichier introuvable : ${shown}`, `File not found: ${shown}`), { cause: e });
    // Windows does not open a folder.
    if (e.code !== 'EISDIR' && !fs.statSync(file, { throwIfNoEntry: false })?.isDirectory()) throw e;
  }
  try {
    return readOpen(fd, shown);
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
function readOpen(fd, shown) {
  const stat = fd === undefined ? null : fs.fstatSync(fd);
  if (!stat || stat.isDirectory()) throw new Error(tr(`${shown} est un dossier : utilise code_list_files.`, `${shown} is a folder: use code_list_files.`));
  if (stat.size > MAX_FILE) throw new Error(tr(`${shown} est trop gros (${Math.round(stat.size / 1e6)} Mo) : cherche dedans au lieu de l’ouvrir en entier.`, `${shown} is too big (${Math.round(stat.size / 1e6)} MB): search in it instead of opening it whole.`));
  const buf = fs.readFileSync(fd);
  if (isBinary(buf)) throw new Error(tr(`${shown} n’est pas un texte.`, `${shown} is not a text.`));
  return decodeText(buf);
}

/** A name with accents can be written in two ways that look the same: a Mac makes one, a model writes the other. */
function asWritten(target) {
  if (!/[^\0-\x7f]/.test(target) || fs.existsSync(target)) return target;
  const wanted = path.basename(target).normalize('NFC');
  const dir = path.dirname(target);
  const same = fs.existsSync(dir) && fs.readdirSync(dir).find((n) => n.normalize('NFC') === wanted);
  return same ? path.join(dir, same) : target;
}

/** Written back as it was, but for what changes. @returns {string} the text the file holds now */
function writeBack(target, before, after, shown, whole = false) {
  const text = whole ? after : sameEndings(before, after);
  fs.writeFileSync(target, encodeLike(fs.readFileSync(target), text, { shown, whole }));
  return text;
}

/** The names of the variables, never what they hold. */
const withoutValues = (text) => text.replace(/^(\s*(?:export\s+)?[\w.-]+\s*[=:]\s*).+$/gm, '$1••••').replace(/-----BEGIN[\s\S]*?-----END[^\n]*/g, '••••');

/** An expression read as ripgrep does, which few computers have: letters with accents are letters, and `(?i)` is known. */
function asRipgrep(pattern) {
  const flags = pattern.startsWith('(?i)') ? 'i' : '';
  const plain = flags ? pattern.slice(4) : pattern;
  const L = '\\p{L}\\p{N}_';
  let inside = false;
  const wide = plain.replace(/\[:(\w+):\]|\\(.)|[[\]]/gs, (m, named, escaped) => {
    if (named) return { alpha: '\\p{L}', digit: '\\d', alnum: '\\p{L}\\p{N}', space: '\\s', upper: '\\p{Lu}', lower: '\\p{Ll}' }[named] || m;
    if (m === '[') inside = true;
    if (m === ']') inside = false;
    if (escaped === 'w') return inside ? L : `[${L}]`;
    if (escaped === 'W' && !inside) return `[^${L}]`;
    if (escaped === 'b' && !inside) return `(?:(?<![${L}])(?=[${L}])|(?<=[${L}])(?![${L}]))`;
    return m;
  });
  try {
    return new RegExp(wide, `${flags}u`);
  } catch {
    return new RegExp(plain, flags);
  }
}

const SEARCH_MS = 10_000;
const FIND = new vm.Script(`{
  const re = new RegExp(source, flags);
  const out = [];
  for (const [i, l] of text.split('\\n').entries()) if (re.test(l) && out.push([i + 1, l.slice(0, 300)]) >= 50) break;
  JSON.stringify(out);
}`);

export class CodeTools {
  /** @param {{outputs:import('../harness/output.mjs').Outputs}} deps */
  constructor({ outputs }) {
    this.outputs = outputs;
    /** Programs left running, by conversation. */
    this.background = new Map();
    /** What each file it changed held before, by conversation: see `overOwn`. */
    this.versions = new Map();
  }

  /**
   * @param {{root:string, access?:'read'|'write', owner:string, signal?:AbortSignal, onOutput?:(text:string)=>void}} ctx
   *   `root`: the folder the user opened for this conversation. Agreement was asked before (security/policy.mjs).
   */
  async execute(name, args, ctx) {
    const hide = (v) => (ctx.root ? hideAll(v, this.secrets(ctx.root, name === 'code_shell')) : v);
    try {
      return hide(await this._execute(name, args, ctx));
    } catch (e) {
      // What went wrong can quote a file.
      e.message = hide(e.message);
      throw e;
    }
  }

  /** Read again after a command, which may have written one. */
  secrets(root, again = false) {
    this.known ||= new Map();
    const kept = this.known.get(root);
    if (kept && !again && Date.now() - kept.at < 60_000) return kept.list;
    const list = secretsIn(root);
    this.known.set(root, { at: Date.now(), list });
    return list;
  }

  /** What a model wants written, with the real values where it was shown dots. Refused when one is not known. */
  real(text, before, ctx, shown) {
    if (!text.includes('••••')) return text;
    const secrets = this.secrets(ctx.root);
    const known = unhide(text, before, secrets, isSecretFile(shown) ? withoutValues : (l) => l);
    const line = secrets.length || isSecretFile(shown) ? stillHidden(known, before) : '';
    if (line)
      throw new Error(
        tr(
          `Rien n’a été écrit : dans « ${line.slice(0, 80)} », •••• cache une vraie valeur, qu’OpenLab ne te montre pas. Ne change pas cette ligne, ou lis la valeur depuis l’environnement.`,
          `Nothing was written: in "${line.slice(0, 80)}", •••• hides a real value, that OpenLab does not show you. Leave this line as it is, or read the value from the environment.`
        )
      );
    return known;
  }

  async _execute(name, args, ctx) {
    const { root, access = 'write', owner } = ctx;
    if (!root) throw new Error(tr('Aucun dossier n’est ouvert pour cette discussion. Demande à l’utilisateur d’en choisir un.', 'No folder is open for this conversation. Ask the user to choose one.'));
    if (access !== 'write' && !/^code_(search|list_files|read_file|output_read)$/.test(name)) throw new Error(tr('Ce dossier est ouvert en lecture seule.', 'This folder is open for reading only.'));
    const shown = String(args.path || args.relativePath || '.').replace(/\\/g, '/');
    if (name === 'code_output_read') return this.outputs.read(owner, args.id, args);
    if (name === 'code_shell') {
      fs.mkdirSync(root, { recursive: true });
      this.real(String(args.command || ''), '', ctx, '');
      return this.shell(args, ctx);
    }
    const target = asWritten(resolveInside(root, shown));
    if (name === 'code_search') {
      if (!String(args.pattern || '').trim()) throw new Error(tr('Il manque `pattern` : l’expression à chercher.', '`pattern` is missing: the expression to look for.'));
      return this.search(args, root, target, owner);
    }
    if (name === 'code_list_files') {
      const match = args.glob ? globToRegExp(args.glob) : null;
      const files = [];
      let more = 0;
      for (const f of walk(root, target)) {
        if (match && !match.test(f)) continue;
        if (files.length < 300) files.push(f);
        else more++;
      }
      return `${files.join('\n') || tr('Aucun fichier.', 'No file.')}${more ? `\n[${tr(`${more} autres : précise avec glob ou path.`, `${more} others: narrow it with glob or path.`)}]` : ''}`;
    }
    if (name === 'code_read_file') return this.read(args, target, shown);

    fs.mkdirSync(root, { recursive: true });
    if (/(^|\/)\.git(\/|$)/.test(path.relative(root, target).split(path.sep).join('/'))) throw new Error(tr('Le dossier .git se change avec git, pas à la main.', 'The .git folder is changed with git, not by hand.'));
    if (name === 'code_delete_file') {
      const before = readText(target, shown);
      fs.rmSync(target);
      return this.changed('deleted', shown, before, '');
    }
    if (name === 'code_write_file') {
      let before = null;
      try {
        before = readText(target, shown);
      } catch (e) {
        if (e.cause?.code !== 'ENOENT') throw e;
      }
      const exists = before !== null;
      const content = this.real(String(args.content ?? args.newContent ?? ''), before ?? '', ctx, shown);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      if (exists) writeBack(target, before, content, shown, true);
      else fs.writeFileSync(target, content);
      return this.changed(exists ? 'changed' : 'created', shown, before ?? '', content, ctx, target);
    }
    if (name === 'code_edit_file') {
      let [old, next] = [String(args.old ?? ''), String(args.new ?? '')];
      // Nothing to replace, and no file or an empty one: it is being created. Refusing would make the model write it twice.
      if (!old && !fs.statSync(target, { throwIfNoEntry: false })?.size) return this._execute('code_write_file', { path: args.path || args.relativePath, content: next }, ctx);
      const before = readText(target, shown);
      old = unhide(old, before, old.includes('••••') ? this.secrets(root) : [], isSecretFile(shown) ? withoutValues : (l) => l);
      next = this.real(next, before, ctx, shown);
      if (!old && next.trim() && `\n${flatText(before)}\n`.includes(`\n${flatText(next).replace(/^\n+|\n+$/g, '')}\n`)) throw new Error(alreadyMade(shown));
      // Nothing to replace, in a file that has text: it is added at the end, as Aider does. Not when it says again what is
      // there: it is then the whole file, or a passage of it, and would be twice in it.
      if (!old && !/\.json$/i.test(shown) && addsOnly(before, next)) {
        const eol = before.includes('\r\n') ? '\r\n' : '\n';
        const end = next.replace(/\r\n/g, '\n').replace(/^\n+/, '').replace(/\n*$/, '\n').replace(/\n/g, eol);
        const added = writeBack(target, before, `${before}${before.endsWith('\n') ? '' : eol}${eol}${end}`, shown);
        return { ...this.changed('changed', shown, before, added, ctx, target), note: tr(`\`old\` était vide : ton texte est ajouté à la fin de ${shown}.`, `\`old\` was empty: your text is added at the end of ${shown}.`) };
      }
      let after;
      try {
        after = replaceExact(before, old, next, { all: Boolean(args.all), shown });
      } catch (e) {
        const mine = e.missing ? overOwn(this.versions.get(`${ctx.owner}\n${target}`), before, old, next) : null;
        if (mine === before) throw new Error(alreadyMade(shown), { cause: e });
        let made = mine ?? (e.missing ? nearlyThere(before, old, next) : null);
        if (made !== null) {
          made = writeBack(target, before, made, shown);
          const note =
            mine !== null
              ? tr('Ce passage était celui d’avant ta dernière modification : elle est remplacée par celle-ci.', 'This passage was the one before your last change: that change is replaced by this one.')
              : tr('Ton passage n’était pas exactement celui du fichier : seul ce qui change a été fait, les autres lignes sont gardées.', 'Your passage was not exactly the one of the file: only what changes was done, its other lines are kept.');
          return { ...this.changed('changed', shown, before, made, ctx, target), note };
        }
        // Often a file it has not read: given now, it is not asked for again.
        const near = before.length > MAX_SHOWN && e.missing ? nearest(before, old) : null;
        const [said, lines] =
          before.length <= MAX_SHOWN
            ? [tr('Le fichier :', 'The file:'), before]
            : near
              ? [tr(`Les lignes ${near.from} à ${near.to}, les plus proches :`, `Lines ${near.from} to ${near.to}, the closest:`), near.text]
              : [tr('Relis le fichier.', 'Read the file again.'), ''];
        if (lines || e.missing) e.message += `\n${said}${lines && `\n${isSecretFile(shown) ? withoutValues(lines) : lines}`}`;
        throw e;
      }
      after = writeBack(target, before, after, shown);
      return this.changed('changed', shown, before, after, ctx, target);
    }
    throw new Error(tr(`Outil inconnu : ${name}`, `Unknown tool: ${name}`));
  }

  /** One line for the model; the lines themselves for the person (`__view`, server/ai/router.mjs). */
  changed(status, file, before, after, { owner } = {}, target = '') {
    if (target && before) {
      const key = `${owner}\n${target}`;
      const known = this.versions.get(key);
      this.versions.delete(key);
      if (this.versions.size >= 100) this.versions.delete(this.versions.keys().next().value);
      this.versions.set(key, { now: after, past: [...(known?.now === before ? known.past : []), before].slice(-6) });
    }
    const diff = shortDiff(before, after);
    return { status, file, added: diff.added, removed: diff.removed, __view: { kind: 'diff', file, status, ...diff } };
  }

  read(args, target, shown) {
    let text = readText(target, shown);
    if (isSecretFile(shown)) text = `${tr('[Fichier de secrets : les valeurs sont cachées.]', '[File of secrets: the values are hidden.]')}\n${withoutValues(text)}`;
    const lines = text.split('\n');
    const from = Math.max(1, Math.floor(Number(args.offset) || 1));
    const count = Math.min(2000, Math.max(1, Math.floor(Number(args.limit) || DEFAULT_LINES)));
    let part = lines.slice(from - 1, from - 1 + count);
    let size = 0;
    const fits = part.findIndex((l) => (size += l.length + 1) > MAX_READ);
    if (fits > 0) part = part.slice(0, fits);
    const to = from - 1 + part.length;
    const body = part.join('\n').slice(0, MAX_READ);
    return to < lines.length || from > 1 ? `[${tr(`lignes ${from} à ${to} sur ${lines.length}`, `lines ${from} to ${to} of ${lines.length}`)}]\n${body}` : body;
  }

  search({ pattern, glob, plain = false }, root, target, owner) {
    let out;
    const where = path.relative(root, target) || '.';
    if (!fs.existsSync(target)) throw new Error(tr(`Introuvable : ${where}`, `Not found: ${where}`));
    /** `foo(bar`: not an expression, but what it looks for is clear. */
    const asItIs = (why) => {
      if (plain) throw new Error(why);
      return `[${tr('Ce n’est pas une expression valable : cherché tel quel.', 'This is not a valid expression: searched as it is.')}]\n${this.search({ pattern, glob, plain: true }, root, target, owner)}`;
    };
    if (ripgrep()) {
      const r = spawnSync('rg', [...(plain ? ['--fixed-strings'] : []), '--with-filename', '--line-number', '--no-heading', '--color=never', '--max-columns=300', '--max-count=50', '--sort=path', '--hidden', ...[...SKIPPED].flatMap((s) => ['--glob', `!${s}`]), ...(glob ? ['--glob', glob] : []), '-e', String(pattern), '--', where], { cwd: root, encoding: 'utf-8', maxBuffer: 20_000_000, windowsHide: true, env: cleanEnv() });
      if (r.status === 2 && !r.stdout) {
        if (/regex parse error/.test(r.stderr)) return asItIs(r.stderr.trim().slice(0, 500));
        throw new Error(r.stderr.trim().slice(0, 500));
      }
      out = r.stdout.replace(/^\.[\\/]/gm, '').replace(/\\/g, (m) => m);
    } else {
      let re;
      try {
        re = plain ? new RegExp(String(pattern).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) : asRipgrep(String(pattern));
      } catch (e) {
        return asItIs(e.message);
      }
      const match = glob ? globToRegExp(glob) : null;
      const found = [];
      // Some patterns ((a+)+$) take for ever on one line, and all of OpenLab with them, Stop too: only another context has a
      // limit of time. Ripgrep has not this defect.
      const box = vm.createContext({ source: re.source, flags: re.flags, text: '' });
      const until = Date.now() + SEARCH_MS;
      for (const f of walk(root, target)) {
        if (match && !match.test(f)) continue;
        let text;
        try {
          text = readText(path.join(root, f), f);
        } catch {
          continue;
        }
        let lines;
        try {
          box.text = text;
          lines = JSON.parse(FIND.runInContext(box, { timeout: Math.max(1, until - Date.now()) }));
        } catch (e) {
          if (e.code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw e;
          throw new Error(tr(`Recherche trop longue, arrêtée dans ${f} : écris une expression plus simple, ou précise \`path\` ou \`glob\`.`, `Search too long, stopped in ${f}: write a simpler expression, or narrow it with \`path\` or \`glob\`.`), { cause: e });
        }
        for (const [i, l] of lines) found.push(`${f}:${i}:${l}`);
        if (found.length > 5000) break;
      }
      out = found.join('\n');
    }
    // A line of a file of secrets is not given back.
    out = out
      .split('\n')
      .filter((l) => l && !isSecretFile(l.split(':')[0]))
      .join('\n');
    return out ? this.outputs.bound(out, { owner }) : tr('Rien trouvé.', 'Nothing found.');
  }

  async shell({ command, cwd, seconds, background }, { root, owner, signal, onOutput }) {
    const folder = cwd ? resolveInside(root, String(cwd)) : root;
    if (background) return this.start(command, folder, owner);
    const limit = Math.min(2_000_000, Math.max(1, Number(seconds) || 120));
    const r = await runCommand({ command, cwd: folder, timeoutMs: limit * 1000, signal, onData: onOutput });
    const output = this.outputs.bound(r.output.trimEnd(), { owner });
    return {
      exitCode: r.timedOut ? tr(`arrêtée après ${limit} s`, `stopped after ${limit} s`) : r.aborted ? tr('arrêtée', 'stopped') : r.code,
      output: output || tr('(rien affiché)', '(nothing printed)'),
      __view: { kind: 'shell', command, code: r.code, ms: r.ms, output: r.output.slice(-20_000), tests: testsIn(r.output) },
    };
  }

  /** A server: its first lines, then it goes on until the conversation is stopped or OpenLab is closed. */
  async start(command, folder, owner) {
    const proc = spawnShell(command, { cwd: folder });
    const job = { proc, command, output: '', url: '' };
    const list = this.background.get(owner) || [];
    this.background.set(owner, [...list, job]);
    const take = (text) => {
      job.output = (job.output + text).slice(-200_000);
      job.url ||= /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):\d+[^\s"']*/.exec(withoutColours(job.output))?.[0].replace('0.0.0.0', 'localhost') || '';
    };
    for (const s of [proc.stdout, proc.stderr]) {
      const read = consoleText();
      s.on('data', (c) => take(read.write(c)));
    }
    const gone = new Promise((r) => proc.on('exit', (code) => ((job.code = code ?? 1), this.background.set(owner, (this.background.get(owner) || []).filter((j) => j !== job)), r())));
    proc.on('error', (e) => take(e.message));
    for (let i = 0; i < 40 && !job.url && job.code === undefined; i++) await Promise.race([gone, new Promise((r) => setTimeout(r, 200))]);
    const running = job.code === undefined;
    return { status: running ? 'running' : 'ended', ...(running ? {} : { exitCode: job.code }), ...(job.url ? { url: job.url } : {}), output: this.outputs.bound(job.output.trimEnd(), { owner, max: 4000 }), __view: { kind: 'shell', command, code: running ? null : job.code, output: job.output.slice(-20_000), url: job.url } };
  }

  running(owner) {
    return (this.background.get(owner) || []).map(({ command, url, output }) => ({ command, url, output: output.slice(-4000) }));
  }

  stop(owner) {
    const list = owner ? this.background.get(owner) || [] : [...this.background.values()].flat();
    for (const j of list) killTree(j.proc);
    return list.length;
  }
}

const flatText = (t) => t.replace(/\r\n/g, '\n');
const alreadyMade = (shown) => tr(`Cette modification est déjà faite dans ${shown}. Passe à la suite, ou change autre chose.`, `This change is already made in ${shown}. Go on, or change something else.`);
/** Several lines, and not one of some length that the file already has. One alone may be a name: `old` empty, `new` the name of a file to give (Llama 3.2). */
function addsOnly(before, next) {
  const real = (t) => t.split('\n').map((l) => l.trim()).filter((l) => l.length > 5);
  const has = new Set(real(before));
  const lines = real(next);
  return next.split('\n').filter((l) => l.trim()).length > 1 && lines.length > 0 && !lines.some((l) => has.has(l));
}

/** Exact first. Then without the spaces at the ends of lines, which models lose: only when one place fits. */
export function replaceExact(text, old, next, { all = false, shown = '' } = {}) {
  // No tool is named: a small model has only `edit` and `shell`, and looked for the other one.
  if (!old) throw new Error(tr(`\`old\` est vide, et ${shown || 'ce fichier'} contient déjà du texte. Pour ajouter des lignes, mets dans \`old\` la ligne après laquelle elles vont, et dans \`new\` cette même ligne suivie des nouvelles.`, `\`old\` is empty, and ${shown || 'this file'} already has text. To add lines, put in \`old\` the line they come after, and in \`new\` that same line followed by the new ones.`));
  const crlf = text.includes('\r\n');
  const flat = (s) => s.replace(/\r\n/g, '\n');
  const back = (s) => (crlf ? s.replace(/\n/g, '\r\n') : s);
  const [t, o] = [flat(text), flat(old)];
  // Whole lines, but for the first or the last line ending, that models forget: two lines would be stuck together.
  const f = flat(next);
  const n = !f ? f : (o.startsWith('\n') && !f.startsWith('\n') ? '\n' : '') + f + (o.endsWith('\n') && !f.endsWith('\n') && !t.endsWith(o) ? '\n' : '');
  // Said to be done, it would be believed, and the same call would come again.
  if (o === n) throw new Error(tr(`Rien n’a changé dans ${shown} : \`old\` et \`new\` sont identiques. Ce qui doit changer est peut-être à un autre endroit.`, `Nothing changed in ${shown}: \`old\` and \`new\` are the same. What must change may be elsewhere.`));
  // One over the other too: `à\nà` is twice in three lines `à`, and the first one may not be the one that is meant.
  const at = t.indexOf(o);
  const times = at >= 0 && t.indexOf(o, at + 1) >= 0 ? Math.max(2, t.split(o).length - 1) : t.split(o).length - 1;
  if (times === 1 || (times > 1 && all)) return back(t.split(o).join(n));
  if (times > 1) throw new Error(tr(`Ce passage est ${times} fois dans ${shown}. Donne plus de lignes autour, ou \`all\`.`, `This passage is ${times} times in ${shown}. Give more lines around it, or \`all\`.`));
  const trimmed = (s) => s.split('\n').map((l) => l.trimEnd());
  const [lines, want] = [trimmed(t), trimmed(o.replace(/\n$/, ''))];
  const places = lines.flatMap((_, i) => (want.every((w, k) => lines[i + k] === w) ? [i] : []));
  if (places.length === 1) {
    const all = t.split('\n');
    all.splice(places[0], want.length, ...n.replace(/\n$/, '').split('\n'));
    return back(all.join('\n'));
  }
  const done = n.trim().length > 8 && t.includes(n.trim());
  throw Object.assign(
    new Error(
      `${tr(`Passage introuvable dans ${shown}.`, `Passage not found in ${shown}.`)}${done ? ` ${tr('Le nouveau texte y est déjà.', 'The new text is already there.')}` : ''}`
    ),
    { missing: true }
  );
}

/**
 * The lines of a file most like a passage it does not have, whatever their indentation. As Aider does
 * (find_similar_lines): told only to read again, a small model sends the same passage again.
 */
export function nearest(text, old) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const want = old.replace(/\r\n/g, '\n').trim().split('\n');
  // A bracket alone is everywhere.
  const known = new Set(want.map((l) => l.trim()).filter((l) => /\w.*\w/.test(l)));
  const words = (l) => new Set(l.match(/\w+/g));
  const longest = words([...known].sort((a, b) => b.length - a.length)[0] || '');
  const best = (score, least) => {
    let [at, most] = [-1, least];
    for (let i = 0; i < lines.length; i++) {
      const n = score(i);
      if (n > most) [at, most] = [i, n];
    }
    return at;
  };
  let at = best(
    (i) =>
      known.has(lines[i].trim())
        ? new Set(
            lines
              .slice(i, i + want.length)
              .map((l) => l.trim())
              .filter((l) => known.has(l))
          ).size
        : 0,
    0
  );
  if (at < 0) at = best((i) => [...words(lines[i])].filter((w) => longest.has(w)).length, longest.size / 2);
  if (at < 0) return null;
  const from = Math.max(0, at - 3);
  const to = Math.min(lines.length, at + Math.min(want.length, 50) + 3);
  return { from: from + 1, to, text: lines.slice(from, to).join('\n').slice(0, MAX_SHOWN) };
}
