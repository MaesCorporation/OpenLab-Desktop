// Plugins (extension API v2): third-party code that can add tools for the model,
// buttons, and a panel — without being trusted.
//
// Security model (see docs/plugins.md and SECURITY_MODEL.md, P1–P8):
// - A plugin declares in manifest.json everything it wants: the network hosts it
//   talks to, the tools it adds, the UI places it uses, whether it stores data.
//   The user sees this list before installing, and again if an update asks more.
// - Its code never runs in Node or in the app window. It runs in a sandboxed
//   iframe (opaque origin, `sandbox allow-scripts`) whose CSP only allows the
//   declared hosts in connect-src: Chromium enforces the network permission.
// - It reaches OpenLab only through postMessage (see src/plugins/host.tsx), and
//   every tool it adds goes through the normal approval policy.
// - Installed files are pinned: a GitHub install records the commit SHA and the
//   SHA-256 of every file; files are re-checked before being served.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

import { tr } from '../i18n.mjs';
export const PLUGIN_API_VERSION = 2;
const ID = /^[a-z0-9][a-z0-9-]{1,40}$/;
const TOOL_NAME = /^[a-z][a-z0-9_]{0,40}$/;
const FILE = /^(?:[a-zA-Z0-9_-]+\/){0,3}[a-zA-Z0-9_.-]+\.(js|css|json|png|svg|md)$/;
const HOST = /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?:\.(?!-)[a-z0-9-]{1,63})+$/;
const MAX_FILE = 1_000_000;
const MAX_TOTAL = 5_000_000;
const MAX_FILES = 20;
const MAX_STORAGE = 256 * 1024;
const UI_PLACES = ['composer', 'panel'];
const META = '.openlab-plugin.json';

const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/**
 * Validates manifest.json. Returns a clean copy; throws with every problem found.
 * Unknown keys are dropped, so nothing undeclared can ever be relied on.
 */
export function validateManifest(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw fail('manifest.json : objet JSON attendu.');
  const m = {
    id: str(raw.id, 41),
    name: str(raw.name, 60),
    version: str(raw.version, 30),
    apiVersion: raw.apiVersion,
    description: str(raw.description, 500),
    author: str(raw.author, 80),
    homepage: /^https:\/\/[^\s"'<>]{1,200}$/.test(raw.homepage || '') ? raw.homepage : '',
    main: str(raw.main, 120) || 'plugin.js',
    files: [],
    permissions: { network: [], storage: false, ui: [] },
    tools: [],
    commands: [],
    panel: null,
  };
  if (!ID.test(m.id)) errors.push('id : lettres minuscules, chiffres et tirets (2 à 41 caractères).');
  if (!m.name) errors.push('name manquant.');
  if (!/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]{1,20})?$/.test(m.version)) errors.push('version : format x.y.z attendu.');
  if (m.apiVersion !== PLUGIN_API_VERSION) errors.push(`apiVersion : ${PLUGIN_API_VERSION} attendu (cette version d’OpenLab).`);
  if (!FILE.test(m.main) || !m.main.endsWith('.js')) errors.push('main : un fichier .js du plugin.');

  const files = Array.isArray(raw.files) ? raw.files : [];
  for (const f of files.slice(0, MAX_FILES)) {
    if (typeof f === 'string' && FILE.test(f) && !f.split('/').includes('..')) m.files.push(f);
    else errors.push(`files : chemin refusé « ${String(f).slice(0, 60)} ».`);
  }
  if (files.length > MAX_FILES) errors.push(`files : ${MAX_FILES} fichiers au plus.`);
  if (!m.files.includes(m.main)) m.files.unshift(m.main);

  const p = raw.permissions && typeof raw.permissions === 'object' ? raw.permissions : {};
  for (const h of Array.isArray(p.network) ? p.network.slice(0, 10) : []) {
    const host = String(h).toLowerCase();
    if (HOST.test(host) && !/^(localhost|.*\.local|.*\.internal|.*\.localhost)$/.test(host)) m.permissions.network.push(host);
    else errors.push(`permissions.network : hôte refusé « ${String(h).slice(0, 60)} » (nom de domaine public, sans schéma ni joker).`);
  }
  m.permissions.storage = p.storage === true;
  for (const u of Array.isArray(p.ui) ? p.ui : []) {
    if (UI_PLACES.includes(u)) m.permissions.ui.push(u);
    else errors.push(`permissions.ui : « ${String(u).slice(0, 30)} » inconnu (${UI_PLACES.join(', ')}).`);
  }

  for (const t of Array.isArray(raw.tools) ? raw.tools.slice(0, 20) : []) {
    const name = str(t?.name, 41);
    const schema = t?.inputSchema && typeof t.inputSchema === 'object' ? t.inputSchema : { type: 'object', properties: {} };
    if (!TOOL_NAME.test(name)) errors.push(`tools : nom « ${name} » invalide.`);
    else if (JSON.stringify(schema).length > 8000) errors.push(`tools.${name} : inputSchema trop grand.`);
    else m.tools.push({ name, description: str(t.description, 500), inputSchema: schema, readOnly: t.readOnly === true });
  }
  for (const c of Array.isArray(raw.commands) ? raw.commands.slice(0, 10) : []) {
    const id = str(c?.id, 41);
    if (!TOOL_NAME.test(id) || !str(c.title, 40)) errors.push('commands : { id, title } attendus.');
    else m.commands.push({ id, title: str(c.title, 40) });
  }
  if (m.commands.length && !m.permissions.ui.includes('composer')) errors.push('commands : la permission ui « composer » est requise.');
  if (raw.panel) {
    if (!m.permissions.ui.includes('panel')) errors.push('panel : la permission ui « panel » est requise.');
    else m.panel = { title: str(raw.panel.title, 40) || m.name };
  }
  if (errors.length) throw fail(`Manifeste invalide :\n- ${errors.join('\n- ')}`);
  return m;
}

/** Human list of what a plugin may do, shown before installing. */
export function describePermissions(m) {
  const out = [];
  if (m.permissions.network.length)
    out.push({ kind: 'network', text: tr(`Communiquer avec : ${m.permissions.network.join(', ')}`, `Talk to: ${m.permissions.network.join(', ')}`) });
  else out.push({ kind: 'offline', text: tr('Aucun accès à Internet', 'No Internet access') });
  for (const t of m.tools)
    out.push({
      kind: 'tool',
      text: tr(
        `Outil pour le modèle « ${t.name} »${t.readOnly ? ' (lecture seule déclarée)' : ''}`,
        `Tool for the model “${t.name}”${t.readOnly ? ' (declared read-only)' : ''}`
      ),
    });
  if (m.permissions.ui.includes('composer')) out.push({ kind: 'ui', text: tr('Boutons dans la zone de saisie', 'Buttons in the message box') });
  if (m.permissions.ui.includes('panel')) out.push({ kind: 'ui', text: tr('Un panneau dans la barre latérale', 'A panel in the sidebar') });
  if (m.permissions.storage) out.push({ kind: 'storage', text: tr('Conserver ses propres données (256 Ko max)', 'Keep its own data (256 KB max)') });
  return out;
}

/** Did an update ask for more than what was granted? */
export function permissionsGrew(oldM, newM) {
  const more = (a, b) => b.some((x) => !a.includes(x));
  return (
    more(oldM.permissions.network, newM.permissions.network) ||
    more(oldM.permissions.ui, newM.permissions.ui) ||
    (!oldM.permissions.storage && newM.permissions.storage) ||
    more(
      oldM.tools.map((t) => t.name),
      newM.tools.map((t) => t.name)
    ) ||
    newM.tools.some((t) => !t.readOnly && oldM.tools.find((o) => o.name === t.name)?.readOnly)
  );
}

/** "owner/repo", "owner/repo/sub/dir@ref", "https://github.com/owner/repo/tree/ref/sub" */
export function parseGitHubSource(input) {
  const s = String(input || '').trim();
  let m = s.match(/^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/tree\/([\w./-]+?))?\/?$/);
  if (m) {
    const [ref, ...sub] = (m[3] || '').split('/');
    return { owner: m[1], repo: m[2], ref: ref || 'HEAD', dir: sub.join('/') };
  }
  m = s.match(/^([\w.-]+)\/([\w.-]+)((?:\/[\w.-]+){0,4})(?:@([\w./-]{1,100}))?$/);
  if (m) return { owner: m[1], repo: m[2], dir: (m[3] || '').replace(/^\//, ''), ref: m[4] || 'HEAD' };
  throw fail('Source GitHub : « propriétaire/dépôt », « propriétaire/dépôt/dossier@branche » ou une URL github.com.');
}

export class PluginStore {
  /**
   * @param {string} dataDir
   * @param {{ fetchImpl?: typeof fetch, safeMode?: boolean }} [opts]
   */
  constructor(dataDir, { fetchImpl = fetch, safeMode = false } = {}) {
    this.dir = path.join(dataDir, 'plugins');
    this.dataDir = path.join(dataDir, 'plugins-data');
    this.fetch = fetchImpl;
    this.safeMode = safeMode;
    this.previews = new Map(); // token -> { manifest, files: Map<name, Buffer>, source, expires }
    fs.mkdirSync(this.dir, { recursive: true });
  }

  _readMeta(id) {
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(this.dir, id, META), 'utf-8'));
      return { ...meta, manifest: validateManifest(meta.manifest) };
    } catch {
      return null;
    }
  }

  /** Installed plugins (broken ones are listed with their error, never loaded). */
  list() {
    if (!fs.existsSync(this.dir)) return [];
    return fs
      .readdirSync(this.dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && ID.test(d.name))
      .map((d) => {
        const meta = this._readMeta(d.name);
        if (!meta)
          return { id: d.name, broken: true, enabled: false, error: tr('Plugin illisible ou manifeste invalide.', 'Unreadable plugin or invalid manifest.') };
        const integrity = this._checkIntegrity(d.name, meta);
        return {
          id: d.name,
          manifest: meta.manifest,
          permissions: describePermissions(meta.manifest),
          enabled: Boolean(meta.enabled) && integrity.ok && !this.safeMode,
          source: meta.source,
          installedAt: meta.installedAt,
          broken: !integrity.ok,
          error: integrity.ok ? '' : integrity.error,
        };
      });
  }

  enabled() {
    return this.list().filter((p) => p.enabled);
  }

  _checkIntegrity(id, meta) {
    for (const [file, hash] of Object.entries(meta.hashes || {})) {
      const full = path.join(this.dir, id, file);
      try {
        if (sha256(fs.readFileSync(full)) !== hash)
          return {
            ok: false,
            error: tr(`Fichier modifié depuis l’installation : ${file}. Réinstallez le plugin.`, `File changed since install: ${file}. Reinstall the plugin.`),
          };
      } catch {
        return { ok: false, error: tr(`Fichier manquant : ${file}.`, `Missing file: ${file}.`) };
      }
    }
    return { ok: true };
  }

  /**
   * A first plugin that works, written in a new folder: its author changes it, then installs it like any other.
   * @returns {{path:string}} where it was written. Nothing that exists is ever replaced.
   */
  create(parent, name) {
    const title = String(name || '').trim().slice(0, 60);
    const id =
      title
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || '';
    if (!ID.test(id)) throw fail(tr('Donnez-lui un nom avec au moins deux lettres.', 'Give it a name of at least two letters.'));
    const base = path.resolve(String(parent || ''));
    if (!parent || !path.isAbsolute(String(parent)) || !fs.existsSync(base) || !fs.statSync(base).isDirectory()) throw fail(tr('Ce dossier est introuvable.', 'This folder cannot be found.'));
    const dir = path.join(base, id);
    if (fs.existsSync(dir)) throw fail(tr(`Il y a déjà « ${id} » dans ce dossier : choisissez un autre nom.`, `There is already “${id}” in this folder: choose another name.`));
    const manifest = {
      id,
      name: title,
      version: '1.0.0',
      apiVersion: PLUGIN_API_VERSION,
      description: tr('Un bouton qui insère un texte dans votre message.', 'A button that inserts a text in your message.'),
      author: '',
      main: 'plugin.js',
      files: ['plugin.js'],
      permissions: { network: [], storage: false, ui: ['composer'] },
      tools: [],
      commands: [{ id: 'insert', title }],
    };
    validateManifest(manifest);
    const code = [
      `// ${tr('Un plugin d’OpenLab. Il tourne dans un cadre isolé et ne parle à OpenLab que par l’objet « openlab ».', 'A plugin of OpenLab. It runs in an isolated frame and only talks to OpenLab through the “openlab” object.')}`,
      '/* global openlab */',
      '',
      `// ${tr('Appelé quand on clique sur son bouton, dans la zone de message. Changez le texte ci-dessous.', 'Called when its button is pressed, in the message box. Change the text below.')}`,
      "openlab.onCommand('insert', () => {",
      `  openlab.insertText(${JSON.stringify(tr('Bien à vous,', 'Best regards,'))});`,
      '});',
      '',
    ].join('\n');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    fs.writeFileSync(path.join(dir, 'plugin.js'), code);
    return { path: dir };
  }

  /** Reads a plugin source (local folder or GitHub) and keeps it for confirmation. */
  async preview(source) {
    let files;
    let origin;
    if (source?.type === 'folder') {
      const dir = path.resolve(String(source.path || ''));
      if (!fs.existsSync(path.join(dir, 'manifest.json'))) throw fail('Aucun manifest.json dans ce dossier.');
      const manifest = validateManifest(JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf-8')));
      files = new Map();
      for (const f of manifest.files) {
        const full = path.resolve(dir, f);
        if (!full.startsWith(dir + path.sep)) throw fail(`Chemin hors du plugin : ${f}`);
        let buf;
        try {
          // O_NOFOLLOW where available: a symbolic link is refused at open time, not checked before.
          const fd = fs.openSync(full, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
          try {
            const st = fs.fstatSync(fd);
            if (!st.isFile() || st.size > MAX_FILE) throw new Error(tr('refusé', 'refused'));
            buf = fs.readFileSync(fd);
          } finally {
            fs.closeSync(fd);
          }
        } catch {
          throw fail(`Fichier manquant, trop gros ou lien symbolique : ${f}`);
        }
        // Whatever links there are, the file actually read must live inside the plugin folder.
        if (!fs.realpathSync(full).startsWith(fs.realpathSync(dir) + path.sep)) throw fail(`Chemin hors du plugin : ${f}`);
        files.set(f, buf);
      }
      origin = { type: 'folder', path: dir };
      return this._keepPreview(manifest, files, origin);
    }
    if (source?.type === 'github') {
      const gh = parseGitHubSource(source.repo);
      // Pin the commit: what the user reviews is exactly what gets installed.
      const shaRes = await this.fetch(`https://api.github.com/repos/${gh.owner}/${gh.repo}/commits/${encodeURIComponent(gh.ref)}`, {
        headers: { Accept: 'application/vnd.github.sha', 'User-Agent': 'OpenLab' },
        signal: AbortSignal.timeout(15000),
      });
      if (!shaRes.ok) throw fail(`Dépôt ou branche introuvable (${shaRes.status}). Les dépôts privés ne sont pas pris en charge.`);
      const sha = (await shaRes.text()).trim();
      if (!/^[0-9a-f]{40}$/.test(sha)) throw fail('Réponse GitHub inattendue.');
      const raw = (f) => `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/${sha}/${gh.dir ? gh.dir + '/' : ''}${f}`;
      const get = async (f) => {
        const r = await this.fetch(raw(f), { signal: AbortSignal.timeout(15000) });
        if (!r.ok) throw fail(`Fichier introuvable dans le dépôt : ${f} (${r.status}).`);
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length > MAX_FILE) throw fail(`Fichier trop gros : ${f}`);
        return buf;
      };
      const manifest = validateManifest(JSON.parse((await get('manifest.json')).toString('utf-8')));
      files = new Map();
      for (const f of manifest.files) files.set(f, await get(f));
      origin = { type: 'github', repo: `${gh.owner}/${gh.repo}`, dir: gh.dir, ref: gh.ref, sha };
      return this._keepPreview(manifest, files, origin);
    }
    throw fail('Source inconnue : dossier local ou GitHub.');
  }

  _keepPreview(manifest, files, source) {
    let total = 0;
    for (const [f, buf] of files) {
      if (buf.length > MAX_FILE) throw fail(`Fichier trop gros : ${f}`);
      total += buf.length;
    }
    if (total > MAX_TOTAL) throw fail('Plugin trop gros (5 Mo max).');
    const token = crypto.randomBytes(16).toString('hex');
    for (const [k, v] of this.previews) if (v.expires < Date.now()) this.previews.delete(k);
    this.previews.set(token, { manifest, files, source, expires: Date.now() + 10 * 60_000 });
    const installed = this._readMeta(manifest.id);
    return {
      token,
      manifest,
      permissions: describePermissions(manifest),
      files: [...files].map(([name, buf]) => ({ name, size: buf.length, sha256: sha256(buf) })),
      source,
      update: installed ? { from: installed.manifest.version, morePermissions: permissionsGrew(installed.manifest, manifest) } : null,
    };
  }

  /** Installs what was previewed. Updates keep the data; new plugins start disabled. */
  install(token) {
    const p = this.previews.get(String(token || ''));
    if (!p || p.expires < Date.now()) throw fail('Aperçu expiré : vérifiez le plugin à nouveau.');
    this.previews.delete(token);
    const { manifest, files, source } = p;
    const target = path.join(this.dir, manifest.id);
    const previous = this._readMeta(manifest.id);
    const tmp = path.join(this.dir, `.tmp-${manifest.id}-${Date.now()}`);
    fs.mkdirSync(tmp, { recursive: true });
    const hashes = {};
    for (const [f, buf] of files) {
      const full = path.join(tmp, f);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, buf);
      hashes[f] = sha256(buf);
    }
    // An update that asks for more stays disabled until the user enables it again.
    const enabled = previous ? previous.enabled && !permissionsGrew(previous.manifest, manifest) : false;
    const meta = { manifest, source, hashes, enabled, installedAt: new Date().toISOString() };
    fs.writeFileSync(path.join(tmp, META), JSON.stringify(meta, null, 2));
    fs.rmSync(target, { recursive: true, force: true });
    fs.renameSync(tmp, target);
    return this.list().find((x) => x.id === manifest.id);
  }

  setEnabled(id, enabled) {
    if (!ID.test(String(id))) throw fail('Plugin inconnu.', 404);
    const meta = this._readMeta(id);
    if (!meta) throw fail('Plugin inconnu.', 404);
    meta.enabled = Boolean(enabled);
    fs.writeFileSync(path.join(this.dir, id, META), JSON.stringify(meta, null, 2));
    return this.list().find((x) => x.id === id);
  }

  remove(id) {
    if (!ID.test(String(id)) || !fs.existsSync(path.join(this.dir, id))) throw fail('Plugin inconnu.', 404);
    fs.rmSync(path.join(this.dir, id), { recursive: true, force: true });
    fs.rmSync(path.join(this.dataDir, `${id}.json`), { force: true });
  }

  /** Bytes of a file of an enabled, intact plugin, or null. */
  readFile(id, file) {
    const p = this.enabled().find((x) => x.id === id);
    if (!p || !FILE.test(file) || !p.manifest.files.includes(file)) return null;
    const buf = fs.readFileSync(path.join(this.dir, id, file));
    const meta = this._readMeta(id);
    return meta?.hashes?.[file] === sha256(buf) ? buf : null;
  }

  getStorage(id) {
    const p = this.enabled().find((x) => x.id === id);
    if (!p?.manifest.permissions.storage) throw fail('Ce plugin n’a pas la permission de stocker des données.', 403);
    try {
      return JSON.parse(fs.readFileSync(path.join(this.dataDir, `${id}.json`), 'utf-8'));
    } catch {
      return {};
    }
  }

  setStorage(id, data) {
    const p = this.enabled().find((x) => x.id === id);
    if (!p?.manifest.permissions.storage) throw fail('Ce plugin n’a pas la permission de stocker des données.', 403);
    const json = JSON.stringify(data && typeof data === 'object' && !Array.isArray(data) ? data : {});
    if (json.length > MAX_STORAGE) throw fail('Données du plugin trop grosses (256 Ko max).', 413);
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.writeFileSync(path.join(this.dataDir, `${id}.json`), json);
  }

  /** Tools offered to the model: plugin__<id>__<tool>. */
  tools() {
    return this.enabled().flatMap((p) =>
      p.manifest.tools.map((t) => ({
        name: `plugin__${p.id}__${t.name}`,
        source: `plugin:${p.id}`,
        description: `[Plugin ${p.manifest.name}] ${t.description}`.slice(0, 600),
        inputSchema: t.inputSchema,
        // "Read-only" is the plugin's own claim: it skips approval only when the plugin
        // has no network access, so it cannot send what the model gives it anywhere.
        annotations: { readOnlyHint: t.readOnly && p.manifest.permissions.network.length === 0 },
      }))
    );
  }
}

/**
 * Tool calls are answered by the plugin's sandboxed frame, which lives in the
 * desktop window: the server asks the app sockets and waits for the answer.
 */
export class PluginBridge {
  constructor(sendToApp) {
    this.sendToApp = sendToApp; // (payload) => number of app sockets reached
    this.pending = new Map();
  }

  call(pluginId, tool, args, timeoutMs = 60_000) {
    const callId = crypto.randomUUID();
    const reached = this.sendToApp({ type: 'plugin_call', callId, pluginId, tool, args });
    if (!reached)
      return Promise.reject(
        new Error(
          tr(
            'Les outils de plugin ont besoin de la fenêtre OpenLab (ouverte ou dans la barre des tâches).',
            'Plugin tools need the OpenLab window (open or in the taskbar).'
          )
        )
      );
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(callId);
        reject(new Error(tr(`Le plugin « ${pluginId} » n’a pas répondu à temps.`, `The plugin “${pluginId}” did not answer in time.`)));
      }, timeoutMs);
      this.pending.set(callId, { pluginId, resolve, reject, timer });
    });
  }

  resolve(callId, { ok, result, error }) {
    const p = this.pending.get(String(callId));
    if (!p) return false;
    clearTimeout(p.timer);
    this.pending.delete(callId);
    if (ok) {
      const text = typeof result === 'string' ? result : JSON.stringify(result ?? null);
      p.resolve(text.length > 20000 ? text.slice(0, 20000) + '…' : text);
    } else p.reject(new Error(String(error || 'Erreur du plugin').slice(0, 500)));
    return true;
  }
}

/** CSP of a plugin frame: its own files, and only the hosts it declared. */
export function pluginFrameCsp(origin, manifest, nonce) {
  const own = `${origin}/plugin-files/${manifest.id}/`;
  const net = manifest.permissions.network.map((h) => `https://${h}`).join(' ');
  return [
    "default-src 'none'",
    `script-src 'nonce-${nonce}' ${own}`,
    `style-src 'unsafe-inline' ${own}`,
    `img-src data: blob: ${own}`,
    'font-src data:',
    `connect-src ${net || "'none'"}`,
    "frame-src 'none'",
    "worker-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    'sandbox allow-scripts',
  ].join('; ');
}

/** The frame document: the SDK (window.openlab) then the plugin's main file. */
export function pluginFrameHtml(origin, manifest, nonce, view) {
  const sdk = `(function(){
  var handlers={tools:{},commands:{}},seq=0,waiting={};
  function send(m){parent.postMessage(Object.assign({source:'openlab-plugin'},m),'*');}
  function ask(type,data){return new Promise(function(res,rej){var id=++seq;waiting[id]={res:res,rej:rej};send({type:type,reqId:id,data:data});});}
  window.addEventListener('message',function(e){
    if(e.source!==parent)return;var d=e.data||{};
    if(d.type==='reply'&&waiting[d.reqId]){var w=waiting[d.reqId];delete waiting[d.reqId];d.ok?w.res(d.data):w.rej(new Error(d.error||'Erreur'));return;}
    if(d.type==='tool'){var h=handlers.tools[d.tool];
      Promise.resolve().then(function(){if(!h)throw new Error('Outil non enregistré : '+d.tool);return h(d.args||{});})
      .then(function(r){send({type:'tool_result',callId:d.callId,ok:true,result:r});},function(err){send({type:'tool_result',callId:d.callId,ok:false,error:String(err&&err.message||err)});});}
    if(d.type==='command'){var c=handlers.commands[d.id];if(c)Promise.resolve().then(function(){return c();}).catch(function(err){send({type:'notify',data:{text:String(err&&err.message||err)}});});}
  });
  window.openlab={
    apiVersion:${PLUGIN_API_VERSION},view:${JSON.stringify(view)},plugin:${JSON.stringify({ id: manifest.id, name: manifest.name, version: manifest.version })},
    registerTool:function(name,fn){handlers.tools[name]=fn;},
    onCommand:function(id,fn){handlers.commands[id]=fn;},
    insertText:function(text){send({type:'insertText',data:{text:String(text).slice(0,20000)}});},
    notify:function(text){send({type:'notify',data:{text:String(text).slice(0,300)}});},
    storage:{get:function(){return ask('storage_get');},set:function(data){return ask('storage_set',data);}}
  };
  window.addEventListener('load',function(){send({type:'ready',view:${JSON.stringify(view)}});});
})();`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light dark">
<style>html,body{margin:0;font:14px system-ui,sans-serif;background:transparent;color:CanvasText}</style>
<script nonce="${nonce}">${sdk}</script></head><body>
<script src="${origin}/plugin-files/${manifest.id}/${manifest.main}"></script>
</body></html>`;
}
