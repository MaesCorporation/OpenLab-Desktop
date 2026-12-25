// The library of sources: a page or a document read by a study is kept once, and offered to the next one before the web.
// The code alone decides what is private, how long a text stays valid and whether it speaks of a question.
//
// Kept: public web pages that were read, and the documents the user gave to a study. Never the passages of a project's
// documents (the project offers them itself), nor what comes from a folder, an MCP server, Zotero or Paperless of the
// user: their source reads them again, and nothing of them is copied here.
import crypto from 'node:crypto';
import { tr } from '../i18n.mjs';
import { cosineSimilarity } from '../rag/vectorStore.mjs';
import { isPrivateHostUrl } from '../security/netguard.mjs';
import { cardOf, cardText, piecesOf } from './cards.mjs';
import { fail, iso, LEVELS, text } from './common.mjs';
import { projectOfStudy } from './filing.mjs';
import { dateOf, kindOf, rank, wordsOf } from './rank.mjs';
import { addressKey } from './sources/index.mjs';

/** How long a text is offered again, in days. A document the user gave does not grow old by itself. */
export const VALID_DAYS = { document: Infinity, reference: 730, official: 180, other: 30, news: 7, price: 7 };
const MOST_SHOWN = 500;
const MOST_DOCUMENTS = 3;
/** Cosine from which a text is close enough in meaning, with a local embedding model. */
const CLOSE = 0.6;
const NEWS = /\/(?:actu|actus|actualite|actualites|news|blog|presse|press)(?:[/-]|$)/i;
const PRICES = /(?<!\p{L})(?:prix|tarifs?|price|prices|pricing|devis|promos?|boutique|shop|acheter)(?!\p{L})/iu;
const MONEY = /\d\s?(?:€|\$|£|EUR\b|USD\b)|[€$£]\s?\d/g;
const PRESS =
  /(?:^|\.)(?:lemonde|lefigaro|liberation|lesechos|latribune|francetvinfo|20minutes|ouest-france|leparisien|lavoixdunord|reuters|apnews|bbc|theguardian|nytimes)\.(?:fr|com|co\.uk)$/;
/** An address that carries its own right of access is not a public page. */
const SECRET = /[?&](?:token|key|apikey|api_key|sig|signature|auth|password|pwd|session)=|\/\/[^/]*@/i;

const flat = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const hostOf = (url) => {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
};

export function classOf({ kind, url = '', title = '', content = '', base = '', doi = '' }) {
  if (kind === 'document') return 'document';
  const site = kindOf(url);
  if (doi || site === 'study' || site === 'reference') return 'reference';
  if (['guardian', 'hackernews'].includes(base) || NEWS.test(url) || PRESS.test(hostOf(url))) return 'news';
  if (PRICES.test(`${title} ${url}`) || (content.slice(0, 6000).match(MONEY) || []).length >= 5) return 'price';
  return site === 'official' ? 'official' : 'other';
}

export const expired = (item, now = Date.now()) => now - Date.parse(item.read_at) > VALID_DAYS[classOf(item)] * 86_400_000;

/** Said simply on the screen. '' for a document of the user. */
export function reliabilityOf(item) {
  if (item.kind === 'document') return '';
  if (kindOf(item.url) === 'official') return 'official';
  if (item.doi || kindOf(item.url) === 'study') return 'scientific';
  const c = classOf(item);
  return c === 'news' ? 'press' : c === 'price' ? 'commercial' : 'unknown';
}

/** The names a question holds: places, brands, people. A page of another place does not speak of the question. */
const namesIn = (question) => [...question.matchAll(/(?<![.?!:]\s*|^\s*)(?<![\p{L}])\p{Lu}[\p{L}-]{2,}/gu)].map((m) => flat(m[0]));

/** The words of a question that tell its subject. */
const termsOf = (question) => [...new Set(wordsOf(question))].filter((w) => w.length > 2 && !/^\d+$/.test(w)).slice(0, 24);

/**
 * Does this text speak of the question? Most of its words are there, two of them in one passage, and one of its names.
 */
export function speaksOfIt(item, question) {
  const terms = termsOf(question);
  if (!terms.length) return false;
  const whole = `${item.title}\n${item.content.slice(0, 20_000)}`;
  const there = new Set(wordsOf(whole));
  const hits = terms.filter((t) => there.has(t)).length;
  if (hits < Math.min(terms.length, 2) || hits / terms.length < 0.5) return false;
  const names = namesIn(question);
  if (names.length && !names.some((n) => flat(whole).includes(n))) return false;
  const two = Math.min(terms.length, 2);
  return [item.title, ...piecesOf(item.content.slice(0, 20_000)).map((p) => p.text)].some((p) => {
    const words = new Set(wordsOf(p));
    return terms.filter((t) => words.has(t)).length >= two;
  });
}

/** Public: anyone can read it at its address. Private: the user gave it. null: not kept. */
function scopeOf(source, userBases) {
  if (source.kind === 'document') return source.found_by === 'user' ? 'private' : null;
  const { url = '', base = '' } = source;
  if (!/^https?:\/\//i.test(url) || SECRET.test(url) || isPrivateHostUrl(url) || userBases(base)) return null;
  return source.extent === 'summary' ? null : 'public';
}

const COLUMNS = 'id, private, kind, title, url, doi, base, published, read_at, extent, content, card, collection, tags, kept, shared';

/** Methods of Research (research.mjs). */
export const sourceLibrary = {
  libraryOptions() {
    return { offer: true, meaning: false, ...(this.store.getSetting('researchLibrary', {}) || {}) };
  },

  /** A base that reads what belongs to the user: what it gives is never copied into the library. */
  _userBase: (base) => base.startsWith('own-') || base === 'zotero' || base === 'paperless',

  /** Keeps what a study read. Called when it ends or stops: calling it again changes nothing. */
  _libraryKeep(id) {
    const s = this._row(id);
    const rows = this.sql.prepare('SELECT * FROM research_sources WHERE study_id = ? ORDER BY n').all(id);
    let kept = 0;
    this.store.tx(() => {
      for (const x of rows) {
        // Taken out of the library by the user: this study does not put it back.
        if (x.library_id === -1 || !x.content) continue;
        if (x.library_id) {
          if (this.sql.prepare('SELECT 1 FROM library_sources WHERE id = ?').get(x.library_id)) this._libraryUse(x.library_id, s, x, 0);
          continue;
        }
        const scope = scopeOf(x, this._userBase);
        if (!scope) continue;
        const own = scope === 'private' ? 1 : 0;
        const hash = crypto.createHash('sha256').update(x.content.replace(/\s+/g, ' ').trim()).digest('hex');
        const key = own ? `sha:${hash}` : x.doi ? `doi:${x.doi.toLowerCase()}` : addressKey(x.url) || x.url;
        const same = this.sql
          .prepare('SELECT * FROM library_sources WHERE private = ? AND (key = ? OR hash = ?) ORDER BY key = ? DESC LIMIT 1')
          .get(own, key, hash, key);
        const read = x.read_at || x.at;
        const card = cardText({ ...cardOf({ ...x, n: 0 }, x.title), title: '', url: '' }).replace(/^\[S0\] *(?:— )?/, '');
        let item = same?.id;
        if (!same) {
          item = Number(
            this.sql
              .prepare(
                `INSERT INTO library_sources (private, key, hash, kind, title, url, doi, base, published, read_at, extent, content, card, at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              )
              .run(own, key, hash, x.kind, x.title, x.url, x.doi, x.base, x.published || (own ? '' : dateOf(x)), read, x.extent, x.content, card, iso())
              .lastInsertRowid
          );
          kept++;
        } else if (read > same.read_at)
          // Read again since: the new text and its new date.
          this.sql
            .prepare("UPDATE library_sources SET hash = ?, title = ?, read_at = ?, extent = ?, content = ?, card = ?, vector = '' WHERE id = ?")
            .run(hash, x.title, read, x.extent, x.content, card, item);
        this._libraryUse(item, s, x, own);
      }
    });
    return kept;
  },

  _libraryUse(item, s, source, given) {
    this.sql
      .prepare(
        `INSERT INTO library_uses (source_id, study_id, title, doc_title, given, at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(source_id, study_id) DO UPDATE SET title = excluded.title, given = MAX(given, excluded.given)`
      )
      .run(item, s.id, s.title, source.title, given, iso());
  },

  /** Old studies feed the library when the user asks for it, one at a time so that the application stays usable. */
  async libraryFeed() {
    let kept = 0;
    for (const { id } of this.sql.prepare("SELECT id FROM research WHERE status != 'running' ORDER BY updated_at").all()) {
      kept += this._libraryKeep(id);
      await new Promise((r) => setImmediate(r));
    }
    return kept;
  },

  /** Before a study is deleted: what only it used goes with it, unless the user kept it. */
  _libraryForget(s) {
    const project = projectOfStudy(this.sql, s.id);
    this.sql.prepare('UPDATE library_uses SET gone = 1, project_id = ? WHERE study_id = ?').run(project, s.id);
    this.sql
      .prepare(
        `DELETE FROM library_sources WHERE kept = 0 AND id IN (SELECT source_id FROM library_uses WHERE study_id = ?)
         AND NOT EXISTS (SELECT 1 FROM library_uses u WHERE u.source_id = library_sources.id AND u.gone = 0)`
      )
      .run(s.id);
    this.sql.prepare('DELETE FROM library_uses WHERE source_id NOT IN (SELECT id FROM library_sources)').run();
  },

  /**
   * The title under which a private document may be read by this study: it was given to a study of the same project, or the
   * user offered it to all. null: it may not. Moving or deleting a study is taken into account, the project being read now.
   */
  _libraryTitle(item, s) {
    if (item.shared) return item.title;
    if (!s.project_id || !s.use.project) return null;
    const given = this.sql.prepare('SELECT study_id, doc_title, gone, project_id FROM library_uses WHERE source_id = ? AND given = 1').all(item.id);
    const here = given.find((u) => (u.gone ? u.project_id : projectOfStudy(this.sql, u.study_id)) === s.project_id);
    return here ? here.doc_title : null;
  },

  /** Texts close in meaning, with the local embedding model of the projects and only with it. @returns Map(id, cosine) */
  async _libraryClose(items, question) {
    const none = new Map();
    const url = this.rag?._ollamaUrl?.();
    // Never a server elsewhere: a private text would leave the computer.
    if (!this.libraryOptions().meaning || !url || !isPrivateHostUrl(url) || !items.length) return none;
    const model = this.rag.settings().ollamaModel;
    const missing = items.filter((x) => !x.vector || x.vector_model !== model).slice(0, 32);
    const made = await this.rag._ollamaEmbed([question.slice(0, 2000), ...missing.map((x) => `${x.title}\n${x.content.slice(0, 1500)}`)]);
    if (!made) return none;
    missing.forEach((x, i) => {
      x.vector = JSON.stringify(made[i + 1].map((v) => Number(v.toFixed(5))));
      x.vector_model = model;
      this.sql.prepare('UPDATE library_sources SET vector = ?, vector_model = ? WHERE id = ?').run(x.vector, model, x.id);
    });
    return new Map(items.filter((x) => x.vector && x.vector_model === model).map((x) => [x.id, cosineSimilarity(made[0], JSON.parse(x.vector))]));
  },

  /**
   * What the library has on this question and this study may read, the best first, added to its sources.
   * A study made to see what changed reads everything anew, and so does one that reads only the documents it was given.
   * @returns {Promise<{n:number, isNew:boolean, url:string, kind:string}[]>}
   */
  async _fromLibrary(id, subject, member) {
    const s = this._row(id);
    if (s.parent_id || !(s.use.web || s.use.bases?.length) || !this.libraryOptions().offer) return [];
    const question = `${s.question}\n${s.title}`;
    const terms = termsOf(question);
    if (!terms.length) return [];
    const have = this.sql.prepare('SELECT library_id, kind, content FROM research_sources WHERE study_id = ?').all(id);
    const taken = new Set(have.map((x) => x.library_id).filter((x) => x > 0));
    // At least one page of the web is still read: what is new is not missed.
    let pages = LEVELS[s.level].pages - 1 - have.filter((x) => x.kind === 'web' && x.content).length;
    let documents = MOST_DOCUMENTS - have.filter((x) => x.kind === 'document' && x.library_id > 0).length;
    if (pages <= 0 && documents <= 0) return [];
    const match = terms.map((t) => `"${t.replace(/"/g, '')}"*`).join(' OR ');
    const byWords = this.sql
      .prepare(
        `SELECT s.*, 1 AS words FROM library_fts f JOIN library_sources s ON s.id = f.rowid WHERE library_fts MATCH ? ORDER BY bm25(library_fts, 4, 1) LIMIT 60`
      )
      .all(match);
    const meaning = this.libraryOptions().meaning;
    const others = meaning ? this.sql.prepare('SELECT * FROM library_sources ORDER BY read_at DESC LIMIT 200').all() : [];
    const seen = new Set(byWords.map((x) => x.id));
    const may = [...byWords, ...others.filter((x) => !seen.has(x.id))]
      .filter((x) => !taken.has(x.id) && !expired(x))
      // Private first of all: a text this study may not read is not even compared with its question.
      .flatMap((x) => {
        const title = x.private ? this._libraryTitle(x, s) : x.title;
        return title === null ? [] : [{ ...x, title }];
      });
    const close = await this._libraryClose(may, question);
    const names = namesIn(question);
    const fit = may.filter(
      (x) =>
        speaksOfIt(x, s.question) ||
        ((close.get(x.id) || 0) >= CLOSE && (!names.length || names.some((n) => flat(`${x.title} ${x.content.slice(0, 20_000)}`).includes(n))))
    );
    const out = [];
    for (const x of rank(
      fit.map((item) => ({ ...item, prior: close.get(item.id) || 0 })),
      `${subject}\n${s.question}`
    )) {
      if (x.kind === 'document' ? documents <= 0 : pages <= 0) continue;
      const added = this._source(id, { kind: x.kind, title: x.title, url: x.url, content: x.content, base: x.base, date: x.published, doi: x.doi }, member);
      // Already a source of this study: it keeps what it has.
      if (!added.isNew) continue;
      if (x.kind === 'document') documents--;
      else pages--;
      // The day it was really read, not today.
      this.sql
        .prepare('UPDATE research_sources SET library_id = ?, read_at = ?, extent = ? WHERE study_id = ? AND n = ?')
        .run(x.id, x.read_at, x.extent, id, added.n);
      out.push({ ...added, url: x.url, kind: x.kind, read_at: x.read_at, content: x.content, full: true, has: true });
    }
    if (out.length) {
      const days = [...new Set(out.map((x) => x.read_at.slice(0, 10)))].sort();
      this._event(id, 'status', {
        author: 'orchestrator',
        body: tr(
          `${out.length} source(s) reprise(s) de votre bibliothèque, lue(s) le ${days.join(', ')} : elles ne sont pas relues.`,
          `${out.length} source(s) taken from your library, read on ${days.join(', ')}: they are not read again.`
        ),
      });
    }
    return out;
  },

  // --- The screen ---------------------------------------------------------------------------------------------

  library({ q = '' } = {}) {
    const terms = (String(q).match(/[\p{L}\p{N}]+/gu) || []).slice(0, 12);
    const rows = terms.length
      ? this.sql
          .prepare(
            `SELECT ${COLUMNS.replace(/\w+/g, 's.$&')} FROM library_fts f JOIN library_sources s ON s.id = f.rowid
             WHERE library_fts MATCH ? ORDER BY bm25(library_fts, 4, 1) LIMIT ${MOST_SHOWN}`
          )
          .all(terms.map((t) => `"${t}"*`).join(' AND '))
      : this.sql.prepare(`SELECT ${COLUMNS} FROM library_sources ORDER BY read_at DESC, id DESC LIMIT ${MOST_SHOWN}`).all();
    const uses = this.sql.prepare('SELECT study_id, title, gone FROM library_uses WHERE source_id = ? ORDER BY at');
    const options = this.libraryOptions();
    return {
      offer: options.offer,
      meaning: options.meaning,
      meaningReady: Boolean(this.rag?.settings?.().embeddings === 'ollama' && isPrivateHostUrl(this.rag._ollamaUrl() || 'http://none.invalid')),
      total: this.sql.prepare('SELECT COUNT(*) AS n FROM library_sources').get().n,
      collections: this.sql
        .prepare("SELECT DISTINCT collection FROM library_sources WHERE collection != '' ORDER BY collection")
        .all()
        .map((x) => x.collection),
      items: rows.map(({ content, private: own, kept, shared, ...x }) => ({
        ...x,
        base: x.base && x.base !== 'web' ? this.bases.nameOf(x.base) : '',
        card: x.card.slice(0, 700),
        private: Boolean(own),
        kept: Boolean(kept),
        shared: Boolean(shared),
        valid: !expired({ ...x, content }),
        reliability: reliabilityOf({ ...x, content }),
        doaj: x.base === 'doaj',
        uses: uses.all(x.id).map((u) => ({ id: u.gone ? '' : u.study_id, title: u.title })),
      })),
    };
  },

  librarySettings({ offer, meaning } = {}) {
    const next = this.libraryOptions();
    if (typeof offer === 'boolean') next.offer = offer;
    if (typeof meaning === 'boolean') next.meaning = meaning;
    this.store.setSetting('researchLibrary', next);
  },

  _libraryItem(id) {
    const x = this.sql.prepare('SELECT * FROM library_sources WHERE id = ?').get(Number(id) || 0);
    if (!x) throw fail(tr('Source introuvable.', 'Source not found.'), 404);
    return x;
  },

  librarySave(id, { collection, tags, kept, shared } = {}) {
    const x = this._libraryItem(id);
    const patch = {};
    if (typeof collection === 'string') patch.collection = text(collection, 60);
    if (typeof tags === 'string') patch.tags = [...new Set(tags.split(',').map((t) => text(t, 30)))].filter(Boolean).slice(0, 12).join(', ');
    if (typeof kept === 'boolean') patch.kept = kept ? 1 : 0;
    // A consent of the user, for a private document only.
    if (typeof shared === 'boolean' && x.private) patch.shared = shared ? 1 : 0;
    const cols = Object.keys(patch);
    if (cols.length) this.sql.prepare(`UPDATE library_sources SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).run(...Object.values(patch), x.id);
  },

  /** Out of the library. The studies that used it keep their own copy: their reports still open. */
  libraryRemove(id) {
    const x = this._libraryItem(id);
    this.store.tx(() => {
      this.sql
        .prepare(
          `UPDATE research_sources SET library_id = -1 WHERE library_id = ? OR (study_id IN (SELECT study_id FROM library_uses WHERE source_id = ?)
           AND (url = ? AND url != '' OR url = '' AND content = ?))`
        )
        .run(x.id, x.id, x.url, x.content);
      this.sql.prepare('DELETE FROM library_uses WHERE source_id = ?').run(x.id);
      this.sql.prepare('DELETE FROM library_sources WHERE id = ?').run(x.id);
    });
  },
};

/** `/api/research/library` and `/api/research/library/<id>`. */
export async function libraryRoutes(research, { method, id, body }) {
  if (method === 'GET' && !id) return research.library();
  if (method === 'DELETE' && id) return (research.libraryRemove(id), research.library());
  if (method !== 'POST') return null;
  const p = await body();
  if (id) return (research.librarySave(id, p), research.library({ q: p.q }));
  research.librarySettings(p);
  const added = p.feed ? await research.libraryFeed() : undefined;
  return { ...research.library({ q: p.q }), ...(added === undefined ? {} : { added }) };
}
