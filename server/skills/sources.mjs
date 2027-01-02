// Where a skill comes from: ClawHub, GitHub, a folder or a zip file. Everything is read into memory,
// checked, and shown before anything is written. Nothing is ever run here.
//
//   ClawHub  public reading, no account (docs.openclaw.ai/clawhub/http-api, checked 2026-12):
//            GET /api/v1/skills/{slug}, /scan, /download. A slug can belong to several authors: 409 with the list.
//   Hugging Face  a Space (a small application) whose own instructions Discover turns into a SKILL.md, one file, no script.
//   GitHub   the commit is fixed first (api.github.com), then its files are read at that commit.
import fs from 'node:fs';
import path from 'node:path';
import { parseGitHubSource } from '../plugins/store.mjs';
import { tr } from '../i18n.mjs';

export const LIMITS = { files: 300, file: 2 * 1024 * 1024, total: 15 * 1024 * 1024, zip: 20 * 1024 * 1024 };
const CLAWHUB = 'https://clawhub.ai';
const HUB = 'https://huggingface.co';
const DISCOVER = 'https://huggingface-hf-discover.hf.space';
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const mo = (n) => Math.round(n / 1024 / 1024);

// --- Names ----------------------------------------------------------------------------------

/** Not part of a skill: history, caches, and what systems leave behind. */
const IGNORED = /(^|\/)(\.git|\.svn|\.hg|node_modules|__pycache__|__MACOSX|\.DS_Store|Thumbs\.db|\.clawhub|\.clawdhub)(\/|$)/;
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

/**
 * The name of a file inside the skill, or an error. Refuses what could be written anywhere else:
 * absolute paths, "..", drives, streams, and the names Windows keeps for itself.
 */
export function safeName(raw) {
  const name = String(raw).replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  const parts = name.split('/');
  // eslint-disable-next-line no-control-regex
  const bad = !name || name.length > 180 || name.startsWith('/') || /[\u0000-\u001f\u007f<>:"|?*]/.test(name) || parts.length > 10 || parts.some((p) => !p || p === '.' || p === '..' || RESERVED.test(p) || /[. ]$/.test(p));
  if (bad) throw fail(tr(`Chemin refusé : « ${String(raw).slice(0, 80)} » sort du dossier du skill, ou n’est pas un nom de fichier valide.`, `Refused path: “${String(raw).slice(0, 80)}” leaves the folder of the skill, or is not a valid file name.`));
  return name;
}

/** Files of a skill as they are read, within the limits. */
class Basket {
  constructor() {
    this.files = new Map();
    this.seen = new Set();
    this.total = 0;
  }
  /** Throws as soon as it is too much: an archive can announce little and hold a lot. */
  room(size) {
    if (size > LIMITS.file) throw fail(tr(`Fichier trop gros (${mo(LIMITS.file)} Mo au plus).`, `File too large (${mo(LIMITS.file)} MB at most).`));
    if (this.total + size > LIMITS.total) throw fail(tr(`Skill trop gros (${mo(LIMITS.total)} Mo au plus, une fois décompressé).`, `Skill too large (${mo(LIMITS.total)} MB at most, once unpacked).`));
  }
  add(name, buf) {
    const key = name.toLowerCase();
    if (this.seen.has(key)) throw fail(tr(`Deux fichiers portent le même nom : ${name}.`, `Two files have the same name: ${name}.`));
    if (this.files.size >= LIMITS.files) throw fail(tr(`Trop de fichiers (${LIMITS.files} au plus).`, `Too many files (${LIMITS.files} at most).`));
    this.room(buf.length);
    this.seen.add(key);
    this.files.set(name, buf);
    this.total += buf.length;
  }
}

const isSkillFile = (name) => /(^|\/)SKILL\.md$/i.test(name);
const dirOf = (name) => (name.includes('/') ? name.slice(0, name.lastIndexOf('/')) : '');

/**
 * The folder of the skill among these files.
 * @returns {string|{choices:string[]}} several skills: the user picks one
 */
function pickRoot(names, wanted) {
  const dirs = names.filter(isSkillFile).map(dirOf);
  if (wanted !== undefined && wanted !== '') {
    const dir = String(wanted).replace(/^\/+|\/+$/g, '');
    if (dirs.includes(dir)) return dir;
    const inside = dirs.filter((d) => d.startsWith(`${dir}/`));
    if (inside.length === 1) return inside[0];
    if (inside.length) return { choices: inside.sort().slice(0, 200) };
    throw fail(tr(`Pas de SKILL.md dans « ${dir} ».`, `No SKILL.md in “${dir}”.`), 404);
  }
  if (!dirs.length) throw fail(tr('Pas de SKILL.md ici : ce n’est pas un skill.', 'No SKILL.md here: this is not a skill.'), 404);
  if (dirs.includes('')) return '';
  return dirs.length === 1 ? dirs[0] : { choices: dirs.sort().slice(0, 200) };
}

/** Name inside the skill of a file of its source, or null when it is not part of it. */
function inside(name, root) {
  if (root && !name.startsWith(`${root}/`)) return null;
  const rel = root ? name.slice(root.length + 1) : name;
  return /^SKILL\.md$/i.test(rel) ? 'SKILL.md' : rel;
}

// --- Folder ----------------------------------------------------------------------------------

export function readFolder(dir) {
  const top = path.resolve(String(dir || ''));
  let real;
  try {
    real = fs.realpathSync(top);
  } catch {
    throw fail(tr('Dossier introuvable.', 'Folder not found.'), 404);
  }
  const basket = new Basket();
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(real, rel), { withFileTypes: true })) {
      const name = rel ? `${rel}/${e.name}` : e.name;
      if (IGNORED.test(name)) continue;
      if (e.isSymbolicLink()) throw fail(tr(`Lien refusé : « ${name} ». Un skill ne contient que de vrais fichiers.`, `Link refused: “${name}”. A skill only holds real files.`));
      if (e.isDirectory()) {
        safeName(name);
        walk(name);
        continue;
      }
      if (!e.isFile()) continue;
      const safe = safeName(name);
      // Opened without following a link, and measured once open: what is checked is what is read.
      const fd = fs.openSync(path.join(real, name), fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
      try {
        const st = fs.fstatSync(fd);
        if (!st.isFile()) continue;
        basket.room(st.size);
        basket.add(/^SKILL\.md$/i.test(safe) ? 'SKILL.md' : safe, fs.readFileSync(fd));
      } finally {
        fs.closeSync(fd);
      }
    }
  };
  if (!fs.readdirSync(real).some((n) => /^SKILL\.md$/i.test(n))) throw fail(tr('Pas de SKILL.md dans ce dossier.', 'No SKILL.md in this folder.'), 404);
  walk('');
  return { files: basket.files, origin: { type: 'folder', path: top } };
}

// --- Zip -------------------------------------------------------------------------------------

/** Content of one entry, stopped as soon as it goes over the limit. */
function unpack(entry, basket) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    const stream = entry.nodeStream('nodebuffer');
    stream.on('data', (c) => {
      size += c.length;
      try {
        basket.room(size);
        chunks.push(c);
      } catch (err) {
        stream.pause();
        stream.removeAllListeners('data');
        reject(err);
      }
    });
    stream.on('error', () => reject(fail(tr('Archive abîmée.', 'Damaged archive.'))));
    stream.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

/** @returns {Promise<{files:Map<string, Buffer>}|{choices:string[]}>} */
export async function readZip(buffer, { dir } = {}) {
  if (buffer.length > LIMITS.zip) throw fail(tr(`Archive trop grosse (${mo(LIMITS.zip)} Mo au plus).`, `Archive too large (${mo(LIMITS.zip)} MB at most).`));
  const { default: JSZip } = await import('jszip');
  let zip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw fail(tr('Ce fichier n’est pas une archive zip lisible.', 'This file is not a readable zip archive.'));
  }
  const entries = new Map();
  for (const e of Object.values(zip.files)) {
    // JSZip tidies "../x" into "x": the name that counts is the one written in the archive.
    const raw = e.unsafeOriginalName || e.name;
    if (e.dir) {
      if (raw.replace(/\/+$/, '')) safeName(raw.replace(/\/+$/, ''));
      continue;
    }
    if (((e.unixPermissions || 0) & 0o170000) === 0o120000) throw fail(tr(`Lien refusé : « ${raw.slice(0, 80)} ». Un skill ne contient que de vrais fichiers.`, `Link refused: “${raw.slice(0, 80)}”. A skill only holds real files.`));
    const name = safeName(raw);
    if (!IGNORED.test(name)) entries.set(name, e);
  }
  if (entries.size > LIMITS.files * 4) throw fail(tr('Trop de fichiers dans cette archive.', 'Too many files in this archive.'));
  const root = pickRoot([...entries.keys()], dir);
  if (typeof root === 'object') return root;
  const basket = new Basket();
  for (const [name, e] of entries) {
    const rel = inside(name, root);
    if (rel) basket.add(rel, await unpack(e, basket));
  }
  return { files: basket.files };
}

// --- Network ---------------------------------------------------------------------------------

async function ask(fetchImpl, url, { accept, what, timeoutMs = 20_000 } = {}) {
  let res;
  try {
    res = await fetchImpl(url, { headers: { 'User-Agent': 'OpenLab', ...(accept ? { Accept: accept } : {}) }, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw fail(tr(`${what} ne répond pas. Vérifiez votre connexion.`, `${what} does not answer. Check your connection.`), 502);
  }
  // Only the site that was asked: a redirection elsewhere is not followed blindly.
  if (res.url && new URL(res.url).hostname !== new URL(url).hostname) throw fail(tr(`${what} renvoie vers un autre site : refusé.`, `${what} redirects to another site: refused.`), 502);
  if (res.status === 429 || (res.status === 403 && res.headers?.get?.('x-ratelimit-remaining') === '0')) throw fail(tr(`${what} : trop de demandes pour l’instant. Réessayez plus tard.`, `${what}: too many requests for now. Try again later.`), 429);
  return res;
}

async function body(res, max) {
  if (Number(res.headers?.get?.('content-length')) > max) throw fail(tr('Téléchargement trop gros.', 'Download too large.'));
  if (!res.body?.getReader) {
    const all = Buffer.from(await res.arrayBuffer());
    if (all.length > max) throw fail(tr('Téléchargement trop gros.', 'Download too large.'));
    return all;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    if ((size += value.length) > max) {
      reader.cancel().catch(() => {});
      throw fail(tr('Téléchargement trop gros.', 'Download too large.'));
    }
    chunks.push(Buffer.from(value));
  }
}
const readJson = async (res, what) => {
  try {
    return JSON.parse((await body(res, 8 * 1024 * 1024)).toString('utf-8'));
  } catch {
    throw fail(tr(`Réponse illisible de ${what}.`, `Unreadable answer from ${what}.`), 502);
  }
};

// --- GitHub ----------------------------------------------------------------------------------

/** @param {{owner:string, repo:string, ref:string, dir?:string}} gh */
export async function readGitHub(fetchImpl, gh) {
  const repo = `${gh.owner}/${gh.repo}`;
  const api = `https://api.github.com/repos/${encodeURIComponent(gh.owner)}/${encodeURIComponent(gh.repo)}`;
  // Fixed first: what is read here is exactly what gets installed.
  const head = await ask(fetchImpl, `${api}/commits/${encodeURIComponent(gh.ref)}`, { accept: 'application/vnd.github.sha', what: 'GitHub' });
  if (!head.ok) throw fail(tr(`Dépôt ou version introuvable sur GitHub : ${repo}@${gh.ref}. Les dépôts privés ne sont pas pris en charge.`, `Repository or version not found on GitHub: ${repo}@${gh.ref}. Private repositories are not supported.`), 404);
  const sha = (await body(head, 1000)).toString('utf-8').trim();
  if (!/^[0-9a-f]{40}$/.test(sha)) throw fail(tr('Réponse inattendue de GitHub.', 'Unexpected answer from GitHub.'), 502);
  const listing = await ask(fetchImpl, `${api}/git/trees/${sha}?recursive=1`, { accept: 'application/vnd.github+json', what: 'GitHub' });
  if (!listing.ok) throw fail(tr('Liste des fichiers indisponible sur GitHub.', 'List of files not available on GitHub.'), 502);
  const { tree = [], truncated } = await readJson(listing, 'GitHub');
  const blobs = tree.filter((t) => t.type === 'blob' && !IGNORED.test(t.path));
  let root;
  try {
    root = pickRoot(blobs.map((t) => t.path), gh.dir);
  } catch (err) {
    if (truncated) throw fail(tr('Ce dépôt est trop grand pour être parcouru en entier : indiquez le dossier du skill.', 'This repository is too large to be read in full: give the folder of the skill.'));
    throw err;
  }
  if (typeof root === 'object') return { choices: root.choices.map((d) => ({ label: d, source: `${repo}/${d}${gh.ref === 'HEAD' ? '' : `@${gh.ref}`}`, dir: d })) };
  const wanted = [];
  for (const t of blobs) {
    const rel = inside(t.path, root);
    if (!rel) continue;
    if (t.mode === '120000') throw fail(tr(`Lien refusé : « ${rel} ». Un skill ne contient que de vrais fichiers.`, `Link refused: “${rel}”. A skill only holds real files.`));
    wanted.push({ path: t.path, name: safeName(rel), size: Number(t.size) || 0 });
  }
  if (wanted.length > LIMITS.files) throw fail(tr(`Trop de fichiers (${LIMITS.files} au plus).`, `Too many files (${LIMITS.files} at most).`));
  const basket = new Basket();
  if (wanted.reduce((n, w) => n + w.size, 0) > LIMITS.total) basket.room(LIMITS.total + 1);
  const got = new Array(wanted.length);
  let next = 0;
  const worker = async () => {
    while (next < wanted.length) {
      const i = next++;
      const url = `https://raw.githubusercontent.com/${repo}/${sha}/${wanted[i].path.split('/').map(encodeURIComponent).join('/')}`;
      const res = await ask(fetchImpl, url, { what: 'GitHub' });
      if (!res.ok) throw fail(tr(`Fichier introuvable sur GitHub : ${wanted[i].name}.`, `File not found on GitHub: ${wanted[i].name}.`), 502);
      got[i] = await body(res, LIMITS.file);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  wanted.forEach((w, i) => basket.add(w.name, got[i]));
  return { files: basket.files, origin: { type: 'github', repo, dir: root, ref: gh.ref, sha, url: `https://github.com/${repo}/tree/${sha}${root ? `/${root}` : ''}` } };
}

// --- ClawHub ---------------------------------------------------------------------------------

/** What the registry says of this version. Its opinion, not ours. */
function scanOf(json) {
  const s = json?.security;
  if (!s) return null;
  const status = ['clean', 'suspicious', 'malicious'].includes(s.status) ? s.status : 'unknown';
  return { by: 'ClawHub', status: s.hasScanResult === false ? 'unknown' : status, warnings: s.hasWarnings === true, summary: String(s.scanners?.llm?.summary || '').replace(/\s+/g, ' ').slice(0, 600), checkedAt: Number(s.checkedAt) ? new Date(Number(s.checkedAt)).toISOString() : '' };
}

/** @param {{slug:string, owner?:string, version?:string}} spec */
export async function readClawHub(fetchImpl, spec) {
  const what = 'ClawHub';
  const q = (more = {}) => {
    const p = new URLSearchParams({ ...(spec.owner ? { ownerHandle: spec.owner } : {}), ...more });
    return p.size ? `?${p}` : '';
  };
  const base = `${CLAWHUB}/api/v1/skills/${encodeURIComponent(spec.slug)}`;
  const res = await ask(fetchImpl, `${base}${q()}`, { what });
  if (res.status === 409) {
    const { matches = [] } = await readJson(res, what);
    if (!matches.length) throw fail(tr('Plusieurs skills portent ce nom. Précisez l’auteur : @auteur/nom.', 'Several skills have this name. Give the author: @author/name.'), 409);
    return { choices: matches.slice(0, 50).map((m) => ({ label: `@${m.ownerHandle}/${m.slug}`, source: `@${m.ownerHandle}/${m.slug}${spec.version ? `@${spec.version}` : ''}` })) };
  }
  if (res.status === 404) throw fail(tr(`Skill introuvable sur ClawHub : ${spec.slug}.`, `Skill not found on ClawHub: ${spec.slug}.`), 404);
  if (!res.ok) throw fail(`ClawHub : HTTP ${res.status}`, 502);
  const detail = await readJson(res, what);
  const refused = () => fail(tr('ClawHub a classé ce skill comme malveillant : OpenLab ne l’installe pas.', 'ClawHub marked this skill as malicious: OpenLab does not install it.'), 403);
  if (detail.moderation?.isMalwareBlocked) throw refused();
  const owner = spec.owner || detail.owner?.handle || '';
  const version = spec.version || detail.latestVersion?.version || '';
  const at = { ...(owner ? { ownerHandle: owner } : {}), ...(version ? { version } : {}) };
  const query = new URLSearchParams(at);
  const scan = scanOf(
    await ask(fetchImpl, `${base}/scan?${query}`, { what })
      .then((r) => (r.ok ? readJson(r, what) : null))
      .catch(() => null)
  );
  if (scan?.status === 'malicious') throw refused();
  const file = await ask(fetchImpl, `${CLAWHUB}/api/v1/download?${new URLSearchParams({ slug: spec.slug, ...at })}`, { what, timeoutMs: 60_000 });
  if (file.status === 403) throw refused();
  if (file.status === 404 || file.status === 410) throw fail(tr('Cette version n’est plus sur ClawHub.', 'This version is no longer on ClawHub.'), 404);
  if (!file.ok) throw fail(`ClawHub : HTTP ${file.status}`, 502);
  const data = await body(file, LIMITS.zip);
  const origin = { type: 'clawhub', owner, slug: spec.slug, version, url: owner ? `${CLAWHUB}/${owner}/skills/${spec.slug}` : `${CLAWHUB}/skills/${spec.slug}` };
  if (data.subarray(0, 2).toString() === 'PK') {
    const out = await readZip(data);
    if (out.choices) throw fail(tr('Cette archive contient plusieurs skills.', 'This archive holds several skills.'));
    return { files: out.files, origin, scan };
  }
  // Published from a repository: ClawHub says where, and the files are read there, at that commit.
  let hand = null;
  try {
    hand = JSON.parse(data.toString('utf-8'));
  } catch {
    // not a hand-over either
  }
  const [o, r] = String(hand?.repo || '').replace(/^https:\/\/github\.com\//, '').split('/');
  if (hand?.sourceRef !== 'public-github' || !/^[\w.-]+$/.test(o || '') || !/^[\w.-]+$/.test(r || '') || !/^[0-9a-f]{40}$/.test(hand.commit || '')) throw fail(tr('Réponse inattendue de ClawHub.', 'Unexpected answer from ClawHub.'), 502);
  const out = await readGitHub(fetchImpl, { owner: o, repo: r, ref: hand.commit, dir: String(hand.path || '').replace(/\/?SKILL\.md$/i, '') });
  if (out.choices) throw fail(tr('Ce dépôt contient plusieurs skills.', 'This repository holds several skills.'));
  return { files: out.files, origin: { ...origin, repo: `${o}/${r}`, sha: hand.commit }, scan };
}

// --- Hugging Face ----------------------------------------------------------------------------

/** @param {{owner:string, slug:string}} space */
export async function readSpace(fetchImpl, { owner, slug }) {
  const what = 'Hugging Face';
  if ([owner, slug].some((x) => /^\.*$/.test(x || ''))) throw fail(tr('Adresse de Space non valide.', 'Invalid Space address.'));
  const id = `${encodeURIComponent(owner)}/${encodeURIComponent(slug)}`;
  const res = await ask(fetchImpl, `${HUB}/api/spaces/${id}`, { what });
  if ([401, 403, 404].includes(res.status)) throw fail(tr(`Space introuvable ou privé sur Hugging Face : ${owner}/${slug}.`, `Space not found or private on Hugging Face: ${owner}/${slug}.`), 404);
  if (!res.ok) throw fail(`Hugging Face : HTTP ${res.status}`, 502);
  const space = await readJson(res, what);
  const file = await ask(fetchImpl, `${DISCOVER}/skills/huggingface/${id}/SKILL.md`, { what, timeoutMs: 30_000 });
  // Discover says 502 for a Space that gives no instructions: a game, a page…
  if (!file.ok) throw fail(tr('Ce Space ne donne pas de mode d’emploi pour une IA : il ne peut pas servir de skill.', 'This Space gives no instructions for an AI: it cannot be used as a skill.'), 404);
  return {
    files: new Map([['SKILL.md', await body(file, LIMITS.file)]]),
    origin: { type: 'huggingface', owner, slug, sha: /^[0-9a-f]{40}$/.test(space.sha || '') ? space.sha : '', url: `${HUB}/spaces/${id}` },
  };
}

// --- One field for everything ------------------------------------------------------------------

/** What the user typed: a ClawHub name or address, a GitHub one, a Space of Hugging Face, or a folder. */
export function parseSource(input) {
  const s = String(input || '').trim().replace(/^(openclaw|clawhub|clawdhub)\s+(skills?\s+)?install\s+/i, '');
  if (!s) throw fail(tr('Indiquez un skill.', 'Give a skill.'));
  let m = /^https:\/\/(?:www\.)?(?:clawhub\.ai|clawdhub\.com)\/([\w.-]+)\/(?:skills\/)?([\w.-]+)\/?(?:[?#].*)?$/i.exec(s);
  if (m && m[1] !== 'skills') return { type: 'clawhub', owner: m[1].toLowerCase(), slug: m[2] };
  if (m) return { type: 'clawhub', slug: m[2] };
  m = /^@([\w.-]+)\/([\w.-]+?)(?:@([\w.+-]+))?$/.exec(s);
  if (m) return { type: 'clawhub', owner: m[1].toLowerCase(), slug: m[2], version: m[3] };
  m = /^clawhub:(?:@?([\w.-]+)\/)?([\w.-]+?)(?:@([\w.+-]+))?$/i.exec(s);
  if (m) return { type: 'clawhub', owner: m[1]?.toLowerCase(), slug: m[2], version: m[3] };
  m = /^https:\/\/(?:huggingface\.co\/spaces|huggingface-hf-discover\.hf\.space\/skills\/huggingface)\/([\w.-]+)\/([\w.-]+)(?:\/.*)?$/i.exec(s);
  if (m) return { type: 'huggingface', owner: m[1], slug: m[2] };
  if (/^https:\/\/github\.com\//i.test(s)) {
    // "…/blob/main/skills/x/SKILL.md" is what people copy.
    return { type: 'github', ...parseGitHubSource(s.replace('/blob/', '/tree/').replace(/\/SKILL\.md$/i, '')) };
  }
  if (path.isAbsolute(s)) return { type: 'folder', path: s };
  if (/^[\w.-]+(@[\w.+-]+)?$/.test(s)) {
    const [slug, version] = s.split('@');
    return { type: 'clawhub', slug, version };
  }
  if (/^[\w.-]+\/[\w.-]+/.test(s)) return { type: 'github', ...parseGitHubSource(s) };
  throw fail(tr('Source non reconnue. Exemples : nom-du-skill, @auteur/nom, propriétaire/dépôt/dossier@version, ou une adresse clawhub.ai, github.com ou huggingface.co/spaces.', 'Source not recognised. Examples: skill-name, @author/name, owner/repo/folder@version, or a clawhub.ai, github.com or huggingface.co/spaces address.'));
}

/** Same skill, whatever its version: an installation from the same place is an update. */
export function originKey(o, name) {
  if (o.type === 'clawhub') return `clawhub:${o.owner}/${o.slug}`.toLowerCase();
  if (o.type === 'huggingface') return `huggingface:${o.owner}/${o.slug}`.toLowerCase();
  if (o.type === 'github') return `github:${o.repo}/${o.dir}`.toLowerCase();
  if (o.type === 'folder') return `folder:${o.path}`;
  if (o.type === 'copy') return `copy:${o.of}:${o.n}`;
  return `zip:${name}`;
}
