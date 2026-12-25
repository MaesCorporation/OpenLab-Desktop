// What the files of this folder share. A name that starts with « _ » is not a source.

/** Without accents nor capitals, to compare words. */
export const flat = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[’`]/g, "'");

const EMPTY = new Set(
  (
    'a au aux avec ce ces cette comment d dans de des du elle en est et etre eux il ils je l la le les leur leurs lui ma mais me meme mes mon ne nos notre nous on ont ou où par pas plus pour pourquoi qu quand que quel quelle quelles quels qui quoi s sa sans se ses si son sont sur ta te tes ton tu un une vos votre vous y ' +
    'about all an and are as at be by can do does for from has have how in into is it its of on or our should that the their them there these they this to was we what when where which who why will with you your'
  ).split(' ')
);

/** The words that carry the meaning, each once, in order. */
export const words = (s) => [...new Set(flat(s).match(/[\p{L}\p{N}]+/gu) || [])].filter((w) => (w.length > 2 || /^\d+$/.test(w)) && !EMPTY.has(w));

/** Words of a question that say nothing of its subject. */
const WEAK = new Set(
  'combien effet effets impact impacts selon entre faire fait peut faut existe chiffre chiffres recente recent actuel actuelle effect effects many much between make made there latest current'.split(
    ' '
  )
);
const strong = (s) => {
  const all = words(s);
  const kept = all.filter((w) => !WEAK.has(w));
  return kept.length ? kept : all;
};

/** The `n` longest words of a question, as they were written: what is asked again when the whole question gives nothing. */
export const fewer = (s, n = 3) => {
  const kept = new Set([...strong(s)].sort((a, b) => b.length - a.length).slice(0, n));
  return [...new Set(String(s ?? '').match(/[\p{L}\p{M}\p{N}]+/gu) || [])].filter((w) => kept.has(flat(w))).join(' ');
};

/** For the engines whose query has signs of its own (Solr, Lucene): words only. */
export const plainQuery = (s) =>
  String(s ?? '')
    .replace(/[^\p{L}\p{N}'’.-]+/gu, ' ')
    .replace(/(^|\s)[-.'’]+|[-.'’]+(?=\s|$)/g, '$1')
    .replace(/\b(AND|OR|NOT)\b/g, (w) => w.toLowerCase())
    .replace(/\s+/g, ' ')
    .trim();

const ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  eacute: 'é',
  egrave: 'è',
  agrave: 'à',
  ccedil: 'ç',
  rsquo: '’',
  laquo: '«',
  raquo: '»',
  hellip: '…',
  euro: '€',
};
const point = (n) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' ');
export const decode = (s) =>
  String(s ?? '').replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) =>
    hex ? point(parseInt(hex, 16)) : dec ? point(Number(dec)) : (ENTITIES[name] ?? all)
  );

/** The words of a piece of HTML or XML, on one line by paragraph. */
export const plain = (s) =>
  decode(
    decode(String(s ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1'))
      .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<\/(p|div|li|tr|h\d|title|sec)>|<br\s*\/?>/gi, '\n')
      .replace(/<[^<>]*>/g, ' ')
  )
    .replace(/[ \t\r\f\v\u00a0]+/g, ' ')
    .replace(/ *\n\s*/g, '\n')
    .trim();

/** What is inside each `tag` of an XML text (whatever its prefix), with its attributes. */
export const tags = (xml, tag) =>
  [...String(xml ?? '').matchAll(new RegExp(`<(?:[\\w-]+:)?${tag}(\\s[^>]*)?(?:/>|>([\\s\\S]*?)</(?:[\\w-]+:)?${tag}\\s*>)`, 'gi'))].map((m) => ({
    attr: m[1] || '',
    in: m[2] || '',
  }));
export const tag = (xml, name) => plain(tags(xml, name)[0]?.in);
export const attr = (s, name) => decode(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i').exec(s)?.[1] || '');

/** A date as OpenLab keeps it: 2024, 2024-05 or 2024-05-31. '' when it is not one. */
export const day = (v) => {
  if (Array.isArray(v))
    return day(
      v
        .filter(Boolean)
        .map((x) => String(x).padStart(2, '0'))
        .join('-')
    );
  const s = String(v ?? '').trim();
  const found = /^(\d{4})(?:-?(\d{2})(?:-?(\d{2}))?)?(?!\d)/.exec(s);
  if (found) return [found[1], found[2], found[3]].filter(Boolean).join('-');
  const t = Date.parse(s);
  return Number.isFinite(t) && /[a-z]{3}/i.test(s) ? new Date(t).toISOString().slice(0, 10) : '';
};

/** « 10.1234/abc », from a DOI or its address. '' when there is none. */
/** The DOI of an address of doi.org itself; '' for any other site, even one that names it. */
export const doiAt = (url) => {
  try {
    return /^(?:[a-z0-9-]+\.)?doi\.org$/i.test(new URL(String(url)).hostname) ? doiOf(url) : '';
  } catch {
    return '';
  }
};
export const doiOf = (v) =>
  /\b10\.\d{4,9}\/[^\s"<>?#]+/i
    .exec(decodeURIComponentSafe(v))?.[0]
    .replace(/[.,;)]+$/, '')
    .toLowerCase() || '';
const decodeURIComponentSafe = (v) => {
  try {
    return decodeURIComponent(String(v ?? ''));
  } catch {
    return String(v ?? '');
  }
};

/** Two addresses of the same page give the same key: www, http or https, marks of a campaign, last slash. */
export const addressKey = (url) => {
  try {
    const u = new URL(url);
    const names = Array.from(u.searchParams.keys()); // a copy: some are taken out on the way
    for (const k of names) if (/^(utm_|fbclid|gclid|mc_|xtor)/i.test(k)) u.searchParams.delete(k);
    u.searchParams.sort();
    const query = u.searchParams.toString();
    // What follows « #/ » or « #! » is the page itself on some sites.
    return `${u.hostname.replace(/^www\./, '')}${u.port ? `:${u.port}` : ''}${u.pathname.replace(/\/+$/, '')}${query ? `?${query}` : ''}${/^#[/!]/.test(u.hash) ? u.hash : ''}`;
  } catch {
    return '';
  }
};

/**
 * The entries of a list that speak of the question, the closest first. For the catalogues that have no search of their
 * own: OpenLab reads them once and looks in them here.
 */
export const closest = (list, q, textOf, limit) => {
  const wanted = strong(q);
  if (!wanted.length) return [];
  // « logements » finds « logement »: a word is known by its beginning.
  const roots = wanted.map((w) => (w.length > 5 ? w.slice(0, Math.max(5, w.length - 2)) : w));
  return list
    .map((x) => {
      const { title, more = '' } = textOf(x);
      const [a, b] = [words(title), words(more)];
      let score = 0;
      let hits = 0;
      for (const r of roots) {
        const inTitle = a.some((w) => w.startsWith(r));
        if (inTitle || b.some((w) => w.startsWith(r))) hits++;
        score += inTitle ? 3 : b.some((w) => w.startsWith(r)) ? 1 : 0;
      }
      return { x, hits, score: score - a.length / 50 };
    })
    .filter((r) => r.hits >= Math.min(2, roots.length))
    .sort((r, s) => s.score - r.score)
    .slice(0, limit)
    .map((r) => r.x);
};

export const number = (v, lang = 'fr') =>
  Number.isFinite(Number(v)) && v !== null && v !== ''
    ? Number(v)
        .toLocaleString(lang === 'en' ? 'en-US' : 'fr-FR', { maximumFractionDigits: 4 })
        .replace(/[\u202f\u00a0]/g, ' ')
    : String(v ?? '');
export const list = (v) => (Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v]);
/** « a : b » for each pair that has a value. */
export const lines = (pairs) =>
  pairs
    .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '')
    .map(([k, v]) => `${k} : ${v}`)
    .join('\n');
