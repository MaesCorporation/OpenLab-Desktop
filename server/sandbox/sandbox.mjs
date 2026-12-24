// The boxes of OpenLab: one for each conversation, study or background run. Prepared, closed, run, corrected and run
// again in the same place, delivered, then destroyed. Everything that happened is written down, without any secret.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { genuine } from '../files/real.mjs';
import { HIDDEN, redactText } from '../proactive/policy.mjs';
import { which } from '../skills/packages.mjs';
import { tr } from '../i18n.mjs';
import { folderSize, forgetContainer, LIMITS, nodePath, runBoxed, tryBox } from './platform.mjs';
import { cleanHost, looksPrivate } from './proxy.mjs';
import { LIBRARIES, ownPython, pythonFor, selfSufficient } from './python.mjs';

export const SANDBOX_TOOL = 'sandbox_run';
/** Makes a file from a text, without running anything (server/files/write.mjs). */
export const FILE_TOOL = 'sandbox_file';
/** Where Python and JavaScript fetch their packages. Turned on by the user in the settings. */
export const REGISTRIES = ['pypi.org', 'files.pythonhosted.org', 'registry.npmjs.org'];
export const KEPT_DAYS = 7;
const MAX_CODE = 200_000;
const MAX_FILE = 100 * 1024 * 1024;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const iso = (d = Date.now()) => new Date(d).toISOString();

/** A name inside the folder of the box, or null. */
export function insideName(name) {
  const n = String(name || '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '');
  // eslint-disable-next-line no-control-regex
  return n && n.length < 200 && !path.posix.isAbsolute(n) && !/(^|\/)\.\.?(\/|$)|[\u0000-\u001f:*?"<>|]/.test(n) ? n : null;
}

/** Models write JavaScript in the old way (require) or the new one (import): both work. On the first line, so that the numbers in an error stay right. */
export const oldWords = (code) => {
  const uses = (w) => new RegExp(`(?<![\\w$.])${w}\\b`).test(code) && !new RegExp(`\\b(?:const|let|var|function)\\s+(?:\\{[^}]*\\b)?${w}\\b`).test(code);
  const add = [
    uses('require') && "const require = (await import('node:module')).createRequire(import.meta.url);",
    uses('__dirname') && 'const __dirname = process.cwd();',
    uses('module') && /\bmodule\.exports\b|\brequire\.main\b/.test(code) && 'const module = { exports: {} };',
  ].filter(Boolean);
  return add.length ? `${add.join(' ')} ` : '';
};

const PACKAGES = { docx: 'python-docx', PIL: 'pillow', yaml: 'pyyaml', cv2: 'opencv-python-headless', sklearn: 'scikit-learn', bs4: 'beautifulsoup4', fitz: 'pymupdf', pptx: 'python-pptx', dateutil: 'python-dateutil', odf: 'odfpy' };
/** A library is not there: how to get it, or how to do without. */
function missingLibrary(output, language, registries) {
  const name = language === 'python' ? /No module named ['"]([\w-]+)/.exec(output)?.[1] : /Cannot find (?:package|module) ['"](@?[\w-]+(?:\/[\w-]+)?)['"]/.exec(output)?.[1];
  if (!name) return '';
  const without = tr('Pour un Excel, un Word, un PDF ou un CSV, utilise sandbox_file : il n’a besoin de rien.', 'For an Excel, Word, PDF or CSV file, use sandbox_file: it needs nothing.') + (language !== 'python' && ownPython() ? ` ${tr('Ou écris-le en Python, qui a déjà', 'Or write it in Python, which already has')} ${LIBRARIES}.` : '');
  if (!registries) return `${tr(`« ${name} » n’est pas installé, et l’installation est désactivée ici.`, `“${name}” is not installed, and installing is off here.`)} ${without}`;
  const line = language === 'python' ? `import subprocess, sys; subprocess.check_call([sys.executable, '-m', 'pip', 'install', '${PACKAGES[name] || name}'])` : `(await import('node:child_process')).execSync('npm install ${name}', { stdio: 'inherit' });`;
  return `${tr(`« ${name} » n’est pas installé. Commence le programme par :`, `“${name}” is not installed. Begin the program with:`)} ${line} ${without}`;
}

const LANGUAGES = {
  python: { ext: 'py', label: 'Python', bins: ['python3', 'python'] },
  javascript: { ext: 'mjs', label: 'JavaScript', bins: [] }, // the engine of OpenLab itself: always there
  shell: process.platform === 'win32' ? { ext: 'ps1', label: 'PowerShell', bins: ['powershell'] } : { ext: 'sh', label: 'Shell', bins: ['bash', 'sh'] },
};

export const STOP_REASONS = () => ({
  time: tr('Arrêté : temps dépassé.', 'Stopped: too long.'),
  memory: tr('Arrêté : trop de mémoire demandée.', 'Stopped: too much memory asked for.'),
  processes: tr('Arrêté : trop de programmes lancés en même temps.', 'Stopped: too many programs started at once.'),
  disk: tr('Arrêté : trop de place prise sur le disque.', 'Stopped: too much disk space used.'),
  output: tr('Arrêté : beaucoup trop de texte affiché.', 'Stopped: far too much text printed.'),
  user: tr('Arrêté à votre demande.', 'Stopped at your request.'),
  closed: tr('OpenLab a été fermé pendant l’exécution. Rien n’a été relancé.', 'OpenLab was closed during the run. Nothing was started again.'),
});

/** Without what models put around a program out of habit, such as a terminal command: "python - <<'PY' … PY". */
export function programOnly(code, language) {
  let c = String(code || '');
  c = /^\s*```[^\n]*\n([\s\S]*?)\n?```\s*$/.exec(c)?.[1] ?? c;
  if (language === 'shell') return c;
  const here = /^\s*(?:python3?|node)\b[^\n]*<<-?\s*(['"]?)(\w+)\1[^\n]*\n([\s\S]*)$/.exec(c);
  if (here) c = here[3];
  // The end of such a command, alone on the last line: the program did its work, then failed on this word.
  const end = /(?:^|\n)[ \t]*(\w+)\s*$/.exec(c);
  return end && (end[1] === here?.[2] || /^(PY|PYTHON|PYEOF|EOF|EOS|JS|NODE)$/.test(end[1])) ? c.slice(0, end.index).trimEnd() : c;
}

export class Sandbox {
  /**
   * @param {object} p
   * @param {(owner:{conversationId?:string, studyId?:string}) => {name:string, data:Buffer|string}[]} [p.inputs]  files the user joined
   */
  constructor({ db, secrets = () => [], broadcast = () => {}, hosted = false, localOnly = () => false, inputs = () => [], probe = tryBox, lookup }) {
    Object.assign(this, { store: db, sql: db.db, secrets, broadcast, hosted, localOnly, inputs, probe, lookup });
    this.root = path.join(db.dataDir, 'sandbox');
    this.door = path.join(this.root, 'bin');
    this.live = new Map(); // run id -> { stop, output }
    this.agreed = new Map(); // box id -> hosts the user agreed to for this box
    this.queue = new Map(); // box id -> the run in progress: one at a time in a box
    this.sql.prepare("UPDATE sandbox_runs SET status = 'stopped', reason = 'closed', finished_at = ? WHERE status = 'running'").run(iso());
  }

  // --- What this computer can do, and what the user set ----------------------------------------------------

  /** Tried for real the first time, then remembered until OpenLab is closed or the user asks again. */
  check(again = false) {
    if (again) this.checked = null;
    return (this.checked ??= this.probe(this.root).then((r) => (this.state = { ...r, at: iso() })));
  }

  settings() {
    const s = this.store.getSetting('sandbox', {}) || {};
    const num = (v, d, min, max) => (Number(v) >= min && Number(v) <= max ? Math.round(Number(v)) : d);
    return {
      enabled: s.enabled !== false,
      registries: s.registries === true,
      hosts: [...new Set((Array.isArray(s.hosts) ? s.hosts : []).map(cleanHost).filter((h) => h && !looksPrivate(h)))].slice(0, 100),
      limits: {
        seconds: num(s.limits?.seconds, LIMITS.seconds, 5, 1800),
        memoryMb: num(s.limits?.memoryMb, LIMITS.memoryMb, 256, 16384),
        processes: num(s.limits?.processes, LIMITS.processes, 4, 256),
        cpu: num(s.limits?.cpu, LIMITS.cpu, 10, 100),
        diskMb: num(s.limits?.diskMb, LIMITS.diskMb, 50, 10240),
      },
    };
  }

  available() {
    return this.settings().enabled && !(this.hosted && this.state && !this.state.ok);
  }

  definitions() {
    const file = {
      name: FILE_TOOL,
      source: 'sandbox',
      description: tr(
        'Créer un fichier Excel, Word, PDF, CSV, Markdown ou texte à partir de son contenu, sans programme. C’est le plus sûr pour un tableau ou un document. Le fichier est joint tout seul à ta réponse : dis son nom, n’écris jamais de lien vers lui.',
        'Make an Excel, Word, PDF, CSV, Markdown or text file from its content, without a program. The safest way for a table or a document. The file is joined to your answer by itself: say its name, never write a link to it.'
      ),
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: tr('Nom avec sa fin : ventes.xlsx, rapport.docx, note.pdf, liste.csv…', 'Name with its ending: sales.xlsx, report.docx, note.pdf, list.csv…') },
          content: {
            type: 'string',
            description: tr(
              'Tout le contenu. Tableau : lignes de CSV, la première pour les titres ; une cellule peut être une formule simple comme =SUM(B2:B5) ; « # Nom » sur une ligne commence une nouvelle feuille. Document : Markdown (titres, listes, tableaux, gras).',
              'The whole content. Table: lines of CSV, the first one for the headings; a cell can be a simple formula such as =SUM(B2:B5); “# Name” on a line starts a new sheet. Document: Markdown (titles, lists, tables, bold).'
            ),
          },
        },
        required: ['name', 'content'],
      },
    };
    if (!this.available()) return [file];
    const pip = this.settings().registries;
    return [
      file,
      {
        name: SANDBOX_TOOL,
        source: 'sandbox',
        description: tr(
          `Écrire et exécuter un programme dans une boîte fermée : calculs, analyse de CSV ou d’Excel, graphiques, images, sites, tests. Pour un simple tableau ou document, prends plutôt sandbox_file. Le programme travaille dans son dossier courant ; les fichiers joints par l’utilisateur sont dans « entrees/ ». Les fichiers créés sont joints tout seuls à ta réponse, dans la discussion : dis leur nom, sans lien, sans parler d’un dossier ou d’une fenêtre où les chercher. Mets dans chacun tout ce qui est demandé (le total aussi), écrit dans la langue de l’utilisateur. La même boîte sert à toute la conversation : corrige et relance si besoin. ${pip ? 'pip et npm peuvent y installer des bibliothèques. Pas d’autre réseau' : 'Pas de réseau'}, sauf les hôtes demandés dans « hosts » et acceptés.${ownPython() ? ` Python a déjà : ${LIBRARIES}.` : ''} N’annonce un résultat qu’après l’avoir lu ici.`,
          `Write and run a program in a closed box: calculations, CSV or Excel analysis, charts, pictures, sites, tests. For a plain table or document, use sandbox_file instead. The program works in its current folder; the files the user joined are in “entrees/”. The files it makes are joined to your answer by themselves, in the conversation: say their names, with no link, and never mention a folder or a window where to find them. Put in each one all that was asked for (the total too), written in the language of the user. The same box serves the whole conversation: correct and run again if needed. ${pip ? 'pip and npm can install libraries in it. No other network' : 'No network'}, except the hosts asked for in “hosts” and agreed to.${ownPython() ? ` Python already has: ${LIBRARIES}.` : ''} Announce a result only after reading it here.`
        ),
        inputSchema: {
          type: 'object',
          properties: {
            language: {
              type: 'string',
              enum: Object.keys(LANGUAGES),
              description: tr(`« shell » : ${LANGUAGES.shell.label}`, `“shell”: ${LANGUAGES.shell.label}`),
            },
            code: { type: 'string', description: tr('Le programme entier', 'The whole program') },
            why: { type: 'string', description: tr('En une phrase simple, dans la langue de l’utilisateur, ce que fait ce programme', 'In one plain sentence, in the language of the user, what this program does') },
            hosts: {
              type: 'array',
              items: { type: 'string' },
              description: tr(
                'Hôtes à joindre, seulement s’il en faut. Aucun pour une bibliothèque déjà là (pour pip : pypi.org et files.pythonhosted.org)',
                'Hosts to reach, only when needed. None for a library that is already there (for pip: pypi.org and files.pythonhosted.org)'
              ),
            },
          },
          required: ['language', 'code'],
        },
      },
    ];
  }

  // --- Boxes -----------------------------------------------------------------------------------------------

  _dir(id) {
    return path.join(this.root, 'boxes', id);
  }
  box(owner) {
    const now = iso();
    const id = crypto.createHash('sha256').update(owner).digest('hex').slice(0, 20);
    this.sql
      .prepare('INSERT INTO sandbox_boxes (id, owner, created_at, used_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET used_at = excluded.used_at')
      .run(id, owner, now, now);
    fs.mkdirSync(path.join(this._dir(id), 'work'), { recursive: true });
    return id;
  }

  /** Every file of a box the user can see. Links are left out: they could lead elsewhere. */
  files(id, root = path.join(this._dir(id), 'work')) {
    const out = [];
    const walk = (rel) => {
      let entries = [];
      try {
        entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (out.length >= 300 || (!rel && (e.name.startsWith('.') || e.name === 'entrees')) || ['__pycache__', 'node_modules'].includes(e.name)) continue;
        const name = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) walk(name);
        else if (e.isFile()) {
          const st = fs.lstatSync(path.join(root, name));
          out.push({ name, size: st.size, at: st.mtimeMs });
        }
      }
    };
    walk('');
    return out;
  }

  /** Path of one file of a box, checked: never a link, never outside. */
  file(boxId, name) {
    const n = insideName(name);
    const root = path.join(this._dir(String(boxId).replace(/[^0-9a-f]/g, '')), 'work');
    const p = n && path.join(root, ...n.split('/'));
    let ok = false;
    try {
      ok = Boolean(p) && fs.lstatSync(p).isFile() && fs.realpathSync(p).startsWith(fs.realpathSync(root) + path.sep);
    } catch {
      // not there
    }
    if (!ok) throw fail(tr('Ce fichier n’est plus dans la boîte.', 'This file is no longer in the box.'), 404);
    if (fs.statSync(p).size > MAX_FILE) throw fail(tr('Ce fichier dépasse 100 Mo.', 'This file is over 100 MB.'), 413);
    return p;
  }

  /**
   * A file put in the box by the user, over the one that has this name: the next program finds the changed version.
   * @param {{make?:boolean}} [o] `make`: the box is made when there is none
   */
  put(owner, name, data, { make = false } = {}) {
    const n = insideName(name);
    if (!n || data.length > MAX_FILE) return false;
    if (!make && !this.sql.prepare('SELECT 1 FROM sandbox_boxes WHERE owner = ?').get(owner)) return false;
    const root = path.join(this._dir(this.box(owner)), 'work');
    const to = path.join(root, ...n.split('/'));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    // A program could have left a link there: what is written stays inside.
    if (!(fs.realpathSync(path.dirname(to)) + path.sep).startsWith(fs.realpathSync(root) + path.sep)) return false;
    fs.rmSync(to, { force: true });
    fs.writeFileSync(to, data, { flag: 'wx' });
    return true;
  }

  async _genuine(box, name) {
    try {
      return await genuine(this.file(box, name), name);
    } catch {
      return 'real'; // too large, or gone: said elsewhere
    }
  }

  /** Nothing stays: neither a program, nor a file, nor the container of Windows. The journal does. */
  async destroy(id) {
    for (const [runId, l] of this.live) {
      if (l.box !== id) continue;
      l.stop.abort();
      await l.done.catch(() => {});
      this.live.delete(runId);
    }
    this.agreed.delete(id);
    await fs.promises.rm(this._dir(id), { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    if (this.sql.prepare('DELETE FROM sandbox_boxes WHERE id = ?').run(id).changes) await forgetContainer(this.door, this._container(id));
    this.changed();
  }
  destroyOwner(owner) {
    const b = this.sql.prepare('SELECT id FROM sandbox_boxes WHERE owner = ?').get(owner);
    return b ? this.destroy(b.id) : Promise.resolve();
  }
  /** Boxes nobody used for a week, and folders left without a box. */
  async sweep(now = Date.now()) {
    for (const b of this.sql.prepare('SELECT id FROM sandbox_boxes WHERE used_at < ?').all(iso(now - KEPT_DAYS * 86_400_000))) await this.destroy(b.id);
    const known = new Set(
      this.sql
        .prepare('SELECT id FROM sandbox_boxes')
        .all()
        .map((b) => b.id)
    );
    const dir = path.join(this.root, 'boxes');
    if (fs.existsSync(dir))
      for (const d of fs.readdirSync(dir))
        if (!known.has(d)) await fs.promises.rm(path.join(dir, d), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  _container(id) {
    return `OpenLab.Box.${id}`;
  }

  // --- Consent ---------------------------------------------------------------------------------------------

  static owner({ conversationId, run }) {
    return run?.box || (conversationId ? `chat:${conversationId}` : `run:${run?.runId || 'none'}`);
  }

  /**
   * What the call will really do, before anybody is asked. In the box, a program is free; a new host, or no box at
   * all on this system, asks for this very call and leaves no lasting permission.
   */
  async prepare(args, where) {
    const s = this.settings();
    const lang = LANGUAGES[args?.language]
      ? args.language
      : /^(js|node|typescript)$/i.test(args?.language || '')
        ? 'javascript'
        : /^(bash|sh|powershell|ps1|cmd)$/i.test(args?.language || '')
          ? 'shell'
          : 'python';
    const code = programOnly(args?.code, lang);
    const asked = (Array.isArray(args?.hosts) ? args.hosts : typeof args?.hosts === 'string' ? args.hosts.split(/[\s,]+/) : []).slice(0, 20);
    // Models often ask for the site of the libraries out of habit: nobody is asked for nothing.
    const needless = lang === 'python' && selfSufficient(code) ? REGISTRIES : [];
    const hosts = [...new Set(asked.map(cleanHost).filter((h) => h && !needless.includes(h)))];
    const state = await this.check();
    const id = crypto.createHash('sha256').update(Sandbox.owner(where)).digest('hex').slice(0, 20);
    const known = new Set([...s.hosts, ...(s.registries ? REGISTRIES : []), ...(this.agreed.get(id) || [])]);
    const more = hosts.filter((h) => !known.has(h));
    const near = more.filter(looksPrivate);
    const parts = [
      !state.ok &&
        tr(
          `exécuter ce programme SANS bac à sable, avec vos droits sur cet ordinateur (${state.why || 'isolation indisponible'})`,
          `run this program WITHOUT a sandbox, with your rights on this computer (${state.why || 'no isolation available'})`
        ),
      more.length > near.length &&
        tr(
          `laisser cette boîte joindre ${more.filter((h) => !near.includes(h)).join(', ')}`,
          `let this box reach ${more.filter((h) => !near.includes(h)).join(', ')}`
        ),
      near.length &&
        tr(`laisser ce programme joindre votre réseau privé : ${near.join(', ')}`, `let this program reach your private network: ${near.join(', ')}`),
    ].filter(Boolean);
    return {
      language: lang,
      code: code.slice(0, MAX_CODE),
      ...(args?.why ? { why: String(args.why).slice(0, 300) } : {}),
      ...(hosts.length ? { hosts } : {}),
      _box: {
        isolation: state.ok ? state.kind : 'none',
        reach: this._reach(s, [...(this.agreed.get(id) || []), ...hosts]),
        more,
        limits: s.limits,
        folder: tr('un dossier vide, réservé à cette conversation', 'an empty folder, only for this conversation'),
      },
      ...(parts.length ? { _risk: { consent: 'ask', what: parts.join(tr(' et ', ' and ')) } } : {}),
    };
  }

  /** What a skill's script runs in, said before the question is asked. */
  async around(name) {
    const state = await this.check();
    const what = tr(
      `lancer un script du skill « ${name} » SANS bac à sable, avec vos droits sur cet ordinateur (${state.why || 'isolation indisponible'})`,
      `run a script of the skill “${name}” WITHOUT a sandbox, with your rights on this computer (${state.why || 'no isolation available'})`
    );
    return { _box: { isolation: state.ok ? state.kind : 'none' }, ...(state.ok ? {} : { _risk: { consent: 'ask', what } }) };
  }

  // --- Running ---------------------------------------------------------------------------------------------

  /** Hosts a program can reach. In local-only mode, the private ones the user agreed to, and nothing else. */
  _reach(s, agreed) {
    return this.localOnly() ? agreed.filter(looksPrivate) : [...new Set([...s.hosts, ...(s.registries ? REGISTRIES : []), ...agreed])];
  }

  changed(run) {
    this.broadcast({ type: 'sandbox_updated', ...(run ? { runId: run } : {}) });
  }
  _clean(t) {
    // What Python says of its own folder when a box hides the ones above it: nothing the program wrote.
    const own = String(t || '').replace(/^Failed to find real location of [^\r\n]*python\.exe\r?\n/m, '');
    return redactText(own, this.secrets());
  }

  /** @param {object} args what prepare() gave back, and the user agreed to when it asked */
  async run(args, { conversationId = '', run, agentId = '', author = '', model = '', signal } = {}) {
    if (!this.settings().enabled)
      throw fail(tr('Le bac à sable est désactivé dans Paramètres › Bac à sable.', 'The sandbox is turned off in Settings › Sandbox.'), 403);
    if (!String(args.code || '').trim()) throw fail(tr('Le programme est vide.', 'The program is empty.'));
    const state = await this.check();
    if (!state.ok && this.hosted)
      throw fail(
        tr(`Bac à sable indisponible sur ce serveur : rien n’est exécuté. ${state.why || ''}`, `No sandbox on this server: nothing is run. ${state.why || ''}`),
        403
      );
    if (!state.ok && args._risk?.consent !== 'ask')
      throw fail(tr('Sans bac à sable, chaque programme demande votre accord.', 'Without a sandbox, each program needs your agreement.'), 403);
    const owner = Sandbox.owner({ conversationId, run });
    const box = this.box(owner);
    const before = this.queue.get(box) || Promise.resolve();
    const mine = before.catch(() => {}).then(() => this._run(box, owner, args, state, { conversationId, run, agentId, author, model, signal }));
    this.queue.set(box, mine);
    try {
      return await mine;
    } finally {
      if (this.queue.get(box) === mine) this.queue.delete(box);
    }
  }

  async _run(box, owner, args, state, { conversationId, run, agentId, author, model, signal }) {
    const s = this.settings();
    const lang = LANGUAGES[args.language];
    const found = lang.bins.map(which).find(Boolean) || '';
    const program =
      args.language === 'javascript' ? nodePath() : args.language === 'python' ? await pythonFor(args.code, found, path.join(this._dir(box), 'work')) : found;
    if (!program)
      throw fail(
        tr(
          `${lang.label} n’est pas installé sur cet ordinateur. Écris le programme en JavaScript, toujours disponible.`,
          `${lang.label} is not installed on this computer. Write the program in JavaScript, always available.`
        ),
        409
      );
    const work = path.join(this._dir(box), 'work');
    this._bringInputs(work, { conversationId, owner });
    const count = this.sql.prepare('SELECT count(*) AS n FROM sandbox_runs WHERE box_id = ?').get(box).n + 1;
    const script = `programme-${count}.${lang.ext}`;
    // Windows PowerShell reads a file without a mark as the old encoding of the system.
    fs.writeFileSync(path.join(work, script), (lang.ext === 'ps1' ? '\ufeff' : lang.ext === 'mjs' ? oldWords(args.code) : '') + args.code);
    const agreed = args.hosts || [];
    const lasting = this.agreed.get(box) || new Set();
    // Private hosts are agreed to for this program only, the others for this box.
    for (const h of agreed) if (!looksPrivate(h)) lasting.add(h);
    this.agreed.set(box, lasting);
    const first = args.language === 'shell' && lang.ext === 'ps1' ? ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File'] : [];
    return this._launch({
      box,
      owner,
      folder: work,
      state,
      program,
      args: [...first, first.length ? path.join(fs.realpathSync.native(work), script) : script],
      allowed: () => this._reach(s, [...lasting, ...agreed]),
      hide: [script],
      signal,
      row: { conversationId, run, agentId, author, model, why: args.why, language: args.language, code: args.code },
    });
  }

  /**
   * The script of a skill, in its own folder: it reads its own files, reaches the hosts it declared, holds the keys
   * it was given, and nothing else.
   */
  async skill({ id, name, folder, reads, program, args, vars, hosts, script, code, signal, conversationId, agentId, runId }) {
    const state = await this.check();
    if (!state.ok && this.hosted)
      throw fail(tr('Bac à sable indisponible sur ce serveur : rien n’est exécuté.', 'No sandbox on this server: nothing is run.'), 403);
    const key = crypto.createHash('sha256').update(`skill:${folder}`).digest('hex').slice(0, 20);
    const s = this.settings();
    try {
      return await this._launch({
        box: key,
        owner: `skill:${id}`,
        folder,
        state,
        program,
        args,
        reads,
        vars,
        allowed: () => this._reach(s, hosts.map(cleanHost).filter(Boolean)),
        signal,
        row: { conversationId, run: { runId }, agentId, author: name, language: script, code },
      });
    } finally {
      if (state.ok) await forgetContainer(this.door, this._container(key));
    }
  }

  /** A program of OpenLab itself on a file of unknown origin: the same walls, no network, no box kept. */
  async tool({ name, folder, program, args, language, code, why, limits, signal, heard }) {
    const state = await this.check();
    if (!state.ok) throw fail(tr('Bac à sable indisponible.', 'No sandbox.'), 409);
    const box = crypto.createHash('sha256').update(`tool:${folder}`).digest('hex').slice(0, 20);
    try {
      return await this._launch({ box, owner: 'tool:openlab', folder, state, program, args, allowed: () => [], more: limits, signal, heard, row: { author: name, why, language, code } });
    } finally {
      await forgetContainer(this.door, this._container(box));
    }
  }

  /**
   * A step in the making of an application (server/research/build/application): install, build, test. In its own folder, with
   * these hosts only and only when they are given: the user agreed to them on its sheet. Never without the walls.
   */
  async project({ owner, name, folder, args, hosts = [], why, code, limits, signal, heard }) {
    if (!this.settings().enabled) throw fail(tr('Le bac à sable est désactivé dans Paramètres › Bac à sable.', 'The sandbox is turned off in Settings › Sandbox.'), 403);
    const state = await this.check();
    if (!state.ok) throw fail(tr(`Bac à sable indisponible. ${state.why || ''}`, `No sandbox. ${state.why || ''}`), 409);
    return this._launch({
      box: this.boxOf(folder),
      owner,
      folder,
      state,
      program: nodePath(),
      args,
      allowed: () => (this.localOnly() ? [] : hosts),
      more: limits,
      signal,
      heard,
      row: { author: name, why, language: 'javascript', code },
    });
  }
  /** The box of a folder that lives longer than a run. */
  boxOf(folder) {
    return crypto.createHash('sha256').update(`project:${folder}`).digest('hex').slice(0, 20);
  }

  async _launch({ box, owner, folder, state, program, args, reads, vars, allowed, hide = [], more, signal, heard: listener, row }) {
    const { conversationId = '', run, agentId = '', author = '', model = '', why = '', language, code } = row;
    const limits = { ...this.settings().limits, ...more };
    const id = crypto.randomUUID();
    const requests = [];
    const started = Date.now();
    this.sql
      .prepare(
        `INSERT INTO sandbox_runs (id, box_id, owner, conversation_id, agent_id, run_id, author, model, why, language, code, isolation, limits_json, hosts_json, status, started_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'running', ?)`
      )
      .run(
        id,
        box,
        owner,
        conversationId,
        agentId,
        run?.runId || '',
        author,
        model,
        this._clean(why),
        language,
        this._clean(code),
        state.ok ? state.kind : 'none',
        JSON.stringify(limits),
        JSON.stringify(allowed()),
        iso(started)
      );
    const stop = new AbortController();
    const live = { box, stop, output: '', done: null };
    this.live.set(id, live);
    this.changed(id);
    const old = new Map(this.files(box, folder).map((f) => [f.name, `${f.size}:${f.at}`]));
    // Shown while it runs: whole lines only, so that a secret is never cut in two.
    let held = '';
    let timer = null;
    const flush = () => {
      timer = null;
      this.broadcast({ type: 'sandbox_output', runId: id, output: live.output.slice(-8000) });
    };
    let out;
    let error = '';
    live.done = runBoxed({
      dir: this._dir(box),
      door: this.door,
      container: this._container(box),
      program,
      args,
      folder,
      reads,
      vars,
      limits,
      allowed,
      lookup: this.lookup,
      open: !state.ok,
      signal: signal ? AbortSignal.any([signal, stop.signal]) : stop.signal,
      onRequest: (r) => requests.length < 200 && requests.push({ ...r, at: iso() }),
      onOutput: (t) => {
        held += t;
        const cut = held.lastIndexOf('\n') + 1;
        if (!cut) return;
        live.output = (live.output + this._clean(held.slice(0, cut))).slice(-60_000);
        listener?.(held.slice(0, cut));
        held = held.slice(cut);
        timer ??= setTimeout(flush, 200);
      },
    });
    try {
      out = await live.done;
    } catch (err) {
      error = this._clean(err?.message) || tr('La boîte n’a pas pu démarrer.', 'The box could not start.');
    }
    clearTimeout(timer);
    this.live.delete(id);
    const fresh = this.files(box, folder)
      .filter((f) => !hide.includes(f.name) && old.get(f.name) !== `${f.size}:${f.at}`)
      .map(({ name, size }) => ({ name, size }));
    // Text under the name of an Excel, Word or PDF file: made for real, or not given.
    const [files, remade, untrue] = [[], [], []];
    for (const f of fresh) {
      const is = await this._genuine(box, f.name);
      if (is === 'false') untrue.push(f.name);
      else files.push(f);
      if (is === 'remade') {
        remade.push(f.name);
        f.size = fs.statSync(this.file(box, f.name)).size;
      }
    }
    if (out?.stopped === 'user' && stop.signal.reason === 'closed') out.stopped = 'closed';
    const status = error ? 'failed' : out.stopped ? 'stopped' : out.exitCode === 0 ? 'succeeded' : 'failed';
    const output = this._clean(out?.output || error).slice(0, 60_000);
    const heard = [...new Map(requests.map((r) => [`${r.host}:${r.port}:${r.ok}`, r])).values()];
    this.sql
      .prepare(
        'UPDATE sandbox_runs SET status = ?, reason = ?, exit_code = ?, ms = ?, peak_memory = ?, output = ?, files_json = ?, requests_json = ?, finished_at = ? WHERE id = ?'
      )
      .run(
        status,
        out?.stopped || (error ? 'isolation' : ''),
        out?.exitCode ?? null,
        Date.now() - started,
        out?.peakMemory || 0,
        output,
        JSON.stringify(files),
        JSON.stringify(requests),
        iso(),
        id
      );
    this.changed(id);
    const refused = heard.filter((r) => !r.ok).map((r) => r.host);
    const lib = status === 'failed' && missingLibrary(output, row?.language, this.settings().registries);
    return {
      run_id: id,
      status,
      ...(out?.stopped ? { stopped: out.stopped } : {}),
      ...(out ? { exit_code: out.exitCode } : {}),
      ...(out?.stopped
        ? { message: STOP_REASONS()[out.stopped] }
        : error
          ? { message: tr(`La boîte n’a pas pu s’ouvrir : ${error}`, `The box could not be opened: ${error}`) }
          : {}),
      output: output.length > 12_000 ? `${output.slice(0, 5000)}\n[…]\n${output.slice(-7000)}` : output,
      ...(files.length ? { files: files.slice(0, 50) } : {}),
      ...(remade.length
        ? { made_by_openlab: tr(`${remade.join(', ')} n’était que du texte : OpenLab en a fait un vrai fichier, avec le même contenu.`, `${remade.join(', ')} was only text: OpenLab made a real file of it, with the same content.`) }
        : {}),
      ...(untrue.length
        ? {
            not_real_files: tr(
              `${untrue.join(', ')} : ce n’est pas un vrai fichier de ce type, il n’est donc pas joint. Fais-le avec sandbox_file, ou avec la bibliothèque prévue pour lui.`,
              `${untrue.join(', ')}: not a real file of this type, so it is not joined. Make it with sandbox_file, or with the library meant for it.`
            ),
          }
        : {}),
      ...(lib ? { missing_library: lib } : {}),
      ...(refused.length
        ? {
            refused_hosts: refused,
            note: tr(
              'Hôtes non autorisés. Demande-les dans « hosts » si l’utilisateur en a besoin.',
              'Hosts not allowed. Ask for them in “hosts” if the user needs them.'
            ),
          }
        : {}),
    };
  }

  /** Copies of what the user joined, never the originals. */
  _bringInputs(work, where) {
    for (const f of this.inputs(where) || []) {
      const name = insideName(path.basename(String(f.name || '').replace(/[:*?"<>|\\/]/g, '_')));
      if (!name) continue;
      const to = path.join(work, 'entrees', name);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      try {
        fs.writeFileSync(to, f.data, { flag: 'wx' });
      } catch (err) {
        if (err.code !== 'EEXIST') throw err; // there since an earlier program, which may have changed it
      }
    }
  }

  /**
   * The same program once more, at the user's request, in the same box. What needed a yes needs it again: the
   * question is given back, and the program starts only when the window answers it.
   */
  async again(id, { agreed = false } = {}) {
    const r = this.sql.prepare('SELECT * FROM sandbox_runs WHERE id = ?').get(String(id));
    if (!r || !LANGUAGES[r.language]) throw fail(tr('Ce programme ne peut pas être relancé d’ici.', 'This program cannot be run again from here.'), 409);
    const where = { conversationId: r.conversation_id, run: { box: r.owner } };
    if (r.code.includes(HIDDEN))
      throw fail(
        tr(
          'Ce programme contenait un secret, qui n’a pas été gardé. Demandez au modèle de le relancer.',
          'This program held a secret, which was not kept. Ask the model to run it again.'
        ),
        409
      );
    const args = await this.prepare({ language: r.language, code: r.code, why: r.why }, where);
    if (args._risk && !agreed) return { ask: args._risk.what };
    return this.run(args, { ...where, agentId: r.agent_id, author: r.author, model: r.model });
  }

  /** OpenLab closes: every program stops with it. */
  async close() {
    const all = [...this.live.values()];
    for (const l of all) l.stop.abort('closed');
    // The try of the box too: its programs still hold files of the data folder.
    await Promise.allSettled([this.checked, ...all.map((l) => l.done)]);
  }

  stop(id) {
    const l = this.live.get(id);
    if (!l) throw fail(tr('Ce programme est déjà terminé.', 'This program is already over.'), 409);
    l.stop.abort();
  }

  // --- Journal ---------------------------------------------------------------------------------------------

  _public(r) {
    const { limits_json, hosts_json, requests_json, files_json, ...rest } = r;
    const live = this.live.get(r.id);
    const kept = Boolean(this.sql.prepare('SELECT 1 FROM sandbox_boxes WHERE id = ?').get(r.box_id));
    return {
      ...rest,
      limits: JSON.parse(limits_json),
      hosts: JSON.parse(hosts_json),
      requests: JSON.parse(requests_json),
      files: JSON.parse(files_json).map((f) => ({ ...f, there: kept })),
      ...(live ? { output: live.output, ms: Date.now() - Date.parse(r.started_at) } : {}),
      message: STOP_REASONS()[r.reason] || '',
    };
  }
  get(id) {
    const r = this.sql.prepare('SELECT * FROM sandbox_runs WHERE id = ?').get(String(id));
    if (!r) throw fail(tr('Exécution introuvable.', 'Run not found.'), 404);
    return this._public(r);
  }
  list({ owner = '', limit = 50 } = {}) {
    const rows = owner
      ? this.sql.prepare('SELECT * FROM sandbox_runs WHERE owner = ? ORDER BY started_at DESC LIMIT ?').all(owner, limit)
      : this.sql.prepare('SELECT * FROM sandbox_runs ORDER BY started_at DESC LIMIT ?').all(limit);
    return rows.map((r) => this._public(r));
  }
  boxes() {
    return this.sql
      .prepare('SELECT id, owner, created_at, used_at FROM sandbox_boxes ORDER BY used_at DESC')
      .all()
      .map((b) => ({ ...b, size: folderSize(this._dir(b.id)).bytes, files: this.files(b.id).length }));
  }
}
