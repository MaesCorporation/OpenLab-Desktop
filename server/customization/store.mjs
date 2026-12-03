// Customization layers, all in the data folder (userData/openlab/):
//
//   defaults (index.css) → theme.json → layout.json → user.css → extensions/<id>/manifest.json
//
// Everything here is DATA, never code: tokens are CSS custom properties with
// validated values, user.css is plain CSS injected as text, extensions are
// declarative manifests (tokens, CSS, prompt shortcuts). Nothing is executed.
// Every write first saves a restore point; `--safe-mode` ignores all layers.
import fs from 'node:fs';
import path from 'node:path';
import { writeFileAtomic, writeJsonAtomic } from '../storage/backups.mjs';

import { tr } from '../i18n.mjs';
export const EXTENSION_API_VERSION = 1;
const MAX_CSS = 256 * 1024;
const MAX_JSON = 64 * 1024;
const MAX_RESTORE_POINTS = 20;
const TOKEN_NAME = /^--[a-z][a-z0-9-]{0,48}$/;
// Colours, lengths, numbers, font stacks. No url(), no expressions, no ; { } < >.
const TOKEN_VALUE = /^[a-zA-Z0-9#(),.%\s/'"+-]{1,120}$/;
const EXT_ID = /^[a-z0-9][a-z0-9-]{1,40}$/;
export const SLOT_IDS = [
  'sidebar.header',
  'sidebar.nav',
  'sidebar.sections',
  'sidebar.footer',
  'chat.header',
  'chat.message.footer',
  'chat.composer.toolbar',
  'artifact.renderers',
  'settings.tabs',
  'views',
  'commands',
  'shortcuts',
];

const FILES = { theme: 'theme.json', layout: 'layout.json', userCss: 'user.css' };

function readCapped(file, max) {
  // Check and read the same open file, so it cannot be swapped in between.
  const fd = fs.openSync(file, 'r');
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) throw new Error(tr('pas un fichier', 'not a file'));
    if (st.size > max) throw new Error(`fichier trop gros (${st.size} octets, max ${max})`);
    return fs.readFileSync(fd, 'utf-8');
  } finally {
    fs.closeSync(fd);
  }
}

/** Keeps only valid `--token: value` pairs. Returns [clean, rejectedNames]. */
export function sanitizeTokens(obj) {
  const clean = {};
  const rejected = [];
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return [clean, rejected];
  for (const [k, v] of Object.entries(obj).slice(0, 200)) {
    const value = typeof v === 'number' ? String(v) : v;
    if (TOKEN_NAME.test(k) && typeof value === 'string' && TOKEN_VALUE.test(value) && !/url\s*\(|image-set|\bsrc\s*\(|expression|javascript:/i.test(value))
      clean[k] = value.trim();
    else rejected.push(k);
  }
  return [clean, rejected];
}

/** theme.json: { "dark": {...tokens}, "light": {...tokens}, "all": {...tokens} } */
export function sanitizeTheme(raw) {
  const out = { dark: {}, light: {}, all: {} };
  const rejected = [];
  if (raw && typeof raw === 'object') {
    for (const mode of ['dark', 'light', 'all']) {
      const [clean, bad] = sanitizeTokens(raw[mode]);
      out[mode] = clean;
      rejected.push(...bad.map((b) => `${mode}.${b}`));
    }
  }
  return { theme: out, rejected };
}

/** user.css and extension CSS: text only; network loads and imports are removed. */
export function sanitizeCss(css) {
  const cleaned = String(css || '')
    .slice(0, MAX_CSS)
    // CSS escapes (\75rl, @\69mport…) would hide the keywords below: drop every backslash first.
    .replace(/\\/g, '')
    .replace(/@import[^;]*;?/gi, '/* import retiré */')
    .replace(/url\s*\(\s*(?!['"]?data:image\/)[^)]*\)/gi, 'none /* url retiré */')
    .replace(/expression\s*\(/gi, '/* expression retiré */(');
  return removeCalls(cleaned, /(?:-webkit-)?image-set\s*\(|\bsrc\s*\(/gi);
}

/** Replaces each call matched by `re` (up to its balanced closing parenthesis) with `none`. */
function removeCalls(css, re) {
  let out = '';
  let last = 0;
  for (const m of css.matchAll(re)) {
    if (m.index < last) continue;
    let depth = 1;
    let i = m.index + m[0].length;
    while (i < css.length && depth > 0) {
      if (css[i] === '(') depth++;
      else if (css[i] === ')') depth--;
      i++;
    }
    out += css.slice(last, m.index) + 'none /* chargement retiré */';
    last = i;
  }
  return out + css.slice(last);
}

/** layout.json: { hidden: ["slot:contribution-id"], disabledExtensions: ["id"] } */
export function sanitizeLayout(raw) {
  const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.length <= 80).slice(0, 200) : []);
  return { hidden: list(raw?.hidden), disabledExtensions: list(raw?.disabledExtensions).filter((x) => EXT_ID.test(x)) };
}

function readJsonFile(file) {
  if (!fs.existsSync(file)) return null;
  return JSON.parse(readCapped(file, MAX_JSON));
}

function loadExtension(dir, id, errors) {
  try {
    if (!EXT_ID.test(id)) throw new Error('identifiant invalide (a-z, 0-9, tirets)');
    const real = fs.realpathSync(dir);
    const manifest = readJsonFile(path.join(real, 'manifest.json'));
    if (!manifest) throw new Error('manifest.json manquant');
    if (manifest.id !== id) throw new Error(tr('le champ "id" doit être le nom du dossier', 'the "id" field must be the folder name'));
    if (manifest.apiVersion !== EXTENSION_API_VERSION)
      throw new Error(`apiVersion ${manifest.apiVersion} non prise en charge (attendu ${EXTENSION_API_VERSION})`);
    const c = manifest.contributes || {};
    const { theme } = sanitizeTheme(c.tokens || {});
    let css = '';
    if (typeof c.css === 'string') {
      const file = path.resolve(real, c.css);
      if (!file.startsWith(real + path.sep)) throw new Error(tr('chemin CSS hors du dossier de l’extension', 'CSS path outside the extension folder'));
      const realFile = fs.realpathSync(file);
      if (!realFile.startsWith(real + path.sep)) throw new Error(tr('lien CSS hors du dossier de l’extension', 'CSS link outside the extension folder'));
      css = sanitizeCss(readCapped(realFile, MAX_CSS));
    }
    const prompts = (Array.isArray(c.prompts) ? c.prompts : [])
      .filter((p) => p && typeof p.title === 'string' && typeof p.text === 'string')
      .slice(0, 20)
      .map((p, i) => ({ id: `${id}:${i}`, title: p.title.slice(0, 60), text: p.text.slice(0, 4000) }));
    return {
      id,
      name: String(manifest.name || id).slice(0, 80),
      version: String(manifest.version || '0.0.0').slice(0, 20),
      description: String(manifest.description || '').slice(0, 300),
      tokens: theme,
      css,
      prompts,
    };
  } catch (e) {
    errors.push({ source: `extensions/${id}`, message: e.message });
    return null;
  }
}

/** Everything the UI needs. In safe mode: nothing but the flag. */
export function loadCustomization(dataDir, { safeMode = false } = {}) {
  const base = {
    safeMode,
    apiVersion: EXTENSION_API_VERSION,
    slots: SLOT_IDS,
    theme: { dark: {}, light: {}, all: {} },
    layout: sanitizeLayout(null),
    userCss: '',
    extensions: [],
    errors: [],
  };
  if (safeMode) return base;
  const errors = base.errors;
  try {
    const { theme, rejected } = sanitizeTheme(readJsonFile(path.join(dataDir, FILES.theme)));
    base.theme = theme;
    if (rejected.length)
      errors.push({
        source: FILES.theme,
        message: tr(`jetons ignorés : ${rejected.slice(0, 10).join(', ')}`, `ignored tokens: ${rejected.slice(0, 10).join(', ')}`),
      });
  } catch (e) {
    errors.push({ source: FILES.theme, message: e.message });
  }
  try {
    base.layout = sanitizeLayout(readJsonFile(path.join(dataDir, FILES.layout)));
  } catch (e) {
    errors.push({ source: FILES.layout, message: e.message });
  }
  try {
    const f = path.join(dataDir, FILES.userCss);
    if (fs.existsSync(f)) base.userCss = sanitizeCss(readCapped(f, MAX_CSS));
  } catch (e) {
    errors.push({ source: FILES.userCss, message: e.message });
  }
  const extDir = path.join(dataDir, 'extensions');
  if (fs.existsSync(extDir)) {
    for (const ent of fs.readdirSync(extDir, { withFileTypes: true }).slice(0, 50)) {
      if (!ent.isDirectory()) continue;
      const ext = loadExtension(path.join(extDir, ent.name), ent.name, errors);
      if (ext) base.extensions.push({ ...ext, enabled: !base.layout.disabledExtensions.includes(ext.id) });
    }
  }
  return base;
}

// --- Writes, restore points, profiles -------------------------------------

const restoreRoot = (dataDir) => path.join(dataDir, 'restore-points');

/** Snapshot of theme.json / layout.json / user.css before a change. */
export function createRestorePoint(dataDir, reason = 'manual') {
  const name = `${new Date().toISOString().replace(/[:.]/g, '-')}_${
    String(reason)
      .replace(/[^a-z0-9-]/gi, '')
      .slice(0, 24) || 'change'
  }`;
  const dir = path.join(restoreRoot(dataDir), name);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of Object.values(FILES)) {
    const src = path.join(dataDir, f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dir, f));
  }
  const all = listRestorePoints(dataDir);
  for (const old of all.slice(MAX_RESTORE_POINTS)) fs.rmSync(path.join(restoreRoot(dataDir), old.name), { recursive: true, force: true });
  return name;
}

export function listRestorePoints(dataDir) {
  const root = restoreRoot(dataDir);
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => ({ name: d.name, files: fs.readdirSync(path.join(root, d.name)) }))
    .sort((a, b) => (a.name < b.name ? 1 : -1));
}

export function restoreRestorePoint(dataDir, name) {
  if (typeof name !== 'string' || !/^[0-9TZ_a-zA-Z-]{1,80}$/.test(name))
    throw Object.assign(new Error(tr('Point de restauration invalide.', 'Invalid restore point.')), { status: 400 });
  const dir = path.join(restoreRoot(dataDir), name);
  if (!fs.existsSync(dir)) throw Object.assign(new Error(tr('Point de restauration introuvable.', 'Restore point not found.')), { status: 404 });
  createRestorePoint(dataDir, 'before-restore');
  for (const f of Object.values(FILES)) {
    const saved = path.join(dir, f);
    const target = path.join(dataDir, f);
    if (fs.existsSync(saved)) writeFileAtomic(target, fs.readFileSync(saved));
    else fs.rmSync(target, { force: true });
  }
}

/**
 * Applies a change to one or more layers (validated first, restore point
 * before writing). `null` removes a layer (back to defaults).
 */
export function writeCustomization(dataDir, { theme, layout, userCss } = {}, reason = 'change') {
  const touched = [theme, layout, userCss].some((v) => v !== undefined);
  if (!touched) throw Object.assign(new Error(tr('Rien à modifier.', 'Nothing to change.')), { status: 400 });
  const point = createRestorePoint(dataDir, reason);
  if (theme !== undefined) {
    if (theme === null) fs.rmSync(path.join(dataDir, FILES.theme), { force: true });
    else writeJsonAtomic(path.join(dataDir, FILES.theme), sanitizeTheme(theme).theme);
  }
  if (layout !== undefined) {
    if (layout === null) fs.rmSync(path.join(dataDir, FILES.layout), { force: true });
    else writeJsonAtomic(path.join(dataDir, FILES.layout), sanitizeLayout(layout));
  }
  if (userCss !== undefined) {
    if (userCss === null || userCss === '') fs.rmSync(path.join(dataDir, FILES.userCss), { force: true });
    else {
      if (typeof userCss !== 'string' || userCss.length > MAX_CSS)
        throw Object.assign(new Error(tr('user.css invalide ou trop gros.', 'user.css invalid or too large.')), { status: 400 });
      writeFileAtomic(path.join(dataDir, FILES.userCss), sanitizeCss(userCss));
    }
  }
  return point;
}

/** .olprofile = the three layers in one JSON file (no secrets, no conversations). */
export function exportProfile(dataDir, appVersion = '') {
  const c = loadCustomization(dataDir);
  return { format: 'olprofile', version: 1, app: appVersion, exportedAt: new Date().toISOString(), theme: c.theme, layout: c.layout, userCss: c.userCss };
}

export function importProfile(dataDir, profile) {
  if (!profile || profile.format !== 'olprofile' || profile.version !== 1)
    throw Object.assign(new Error(tr('Fichier de profil non reconnu (.olprofile v1 attendu).', 'Profile file not recognized (.olprofile v1 expected).')), {
      status: 400,
    });
  return writeCustomization(
    dataDir,
    { theme: profile.theme || null, layout: profile.layout || null, userCss: typeof profile.userCss === 'string' ? profile.userCss : null },
    'import'
  );
}

/** Hot reload: calls onChange (debounced) when a layer or an extension changes. */
export function watchCustomization(dataDir, onChange) {
  let timer = null;
  const fire = () => {
    clearTimeout(timer);
    timer = setTimeout(onChange, 300);
  };
  const watchers = [];
  const names = new Set(Object.values(FILES));
  try {
    watchers.push(fs.watch(dataDir, (_e, f) => f && names.has(String(f)) && fire()));
  } catch {
    // watching unsupported: changes apply on next launch / reload
  }
  const extDir = path.join(dataDir, 'extensions');
  try {
    fs.mkdirSync(extDir, { recursive: true });
    watchers.push(fs.watch(extDir, { recursive: true }, fire));
  } catch {
    // recursive watch unsupported on this platform/Node: ignore
  }
  return () => {
    clearTimeout(timer);
    for (const w of watchers) w.close();
  };
}

/** Parses the model's answer for "Personnaliser avec l'IA". */
export function parseAiProposal(text) {
  const m = String(text || '').match(/```(?:json)?\s*([\s\S]*?)```/) || [null, text];
  let raw;
  try {
    raw = JSON.parse(m[1]);
  } catch {
    const s = String(text).indexOf('{');
    const e = String(text).lastIndexOf('}');
    if (s < 0 || e <= s)
      throw Object.assign(new Error(tr('Le modèle n’a pas renvoyé de JSON exploitable.', 'The model did not return usable JSON.')), { status: 422 });
    raw = JSON.parse(String(text).slice(s, e + 1));
  }
  const { theme, rejected } = sanitizeTheme(raw.theme || raw);
  const userCss = typeof raw.userCss === 'string' ? sanitizeCss(raw.userCss) : undefined;
  return { theme, userCss, rejected, summary: typeof raw.summary === 'string' ? raw.summary.slice(0, 400) : '' };
}

export const AI_CUSTOMIZE_SYSTEM = `Tu modifies l'apparence de l'application OpenLab. Réponds UNIQUEMENT par un bloc \`\`\`json contenant :
{"summary":"une phrase","theme":{"dark":{...},"light":{...}},"userCss":"(optionnel)"}
Jetons disponibles (valeurs CSS de couleur, oklch() conseillé) : --bg-main, --bg-sidebar, --bg-elevated, --bg-surface, --bg-surface-hover, --border-subtle, --border-strong, --text-primary, --text-secondary, --text-muted, --accent, --accent-hover, --accent-fg, --danger, --success, --warning, --info, --font-sans.
Garde un contraste lisible (WCAG AA). userCss peut cibler les sélecteurs [data-ol-slot="sidebar.nav"], [data-ol-slot="chat.composer.toolbar"] etc. Pas d'url(), pas d'@import.`;
