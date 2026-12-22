// The finer settings of an agent, those of the Advanced page. Each one has an effect in the code that runs it: nothing
// here is a wish written for the model alone, except what is said to be an instruction.
import { cleanHost } from '../sandbox/proxy.mjs';
import { tr } from '../i18n.mjs';

const text = (v, max) =>
  String(v ?? '')
    .trim()
    .slice(0, max);
const whole = (v, min, max) => (Number(v) > 0 ? Math.max(min, Math.min(max, Math.round(Number(v)))) : 0);
const orNull = (v, min, max) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(min, Math.min(max, Number(v))));
const oneLine = (v, max) => text(String(v ?? '').replace(/\s+/g, ' '), max);
const lines = (v, max, each) => [...new Set((Array.isArray(v) ? v : []).map((x) => oneLine(x, each)).filter(Boolean))].slice(0, max);

/** The languages an agent can be held to, in their own name: that is how a model knows them best. */
export const LANGUAGES = {
  fr: 'français',
  en: 'English',
  es: 'español',
  de: 'Deutsch',
  it: 'italiano',
  pt: 'português',
  nl: 'Nederlands',
  pl: 'polski',
  ar: 'العربية',
  zh: '中文',
  ja: '日本語',
};
/** "French", "français", "fr": the same language. Another one stays as it is written. */
export function languageOf(words) {
  const w = oneLine(words, 40);
  const key = w.toLowerCase();
  if (Object.hasOwn(LANGUAGES, key)) return key;
  const english = (code) => new Intl.DisplayNames(['en'], { type: 'language' }).of(code)?.toLowerCase();
  const french = (code) => new Intl.DisplayNames(['fr'], { type: 'language' }).of(code)?.toLowerCase();
  return (
    Object.keys(LANGUAGES).find((c) => [LANGUAGES[c].toLowerCase(), english(c), french(c)].includes(key)) || (/^[\p{L}\p{M} '’()-]{2,40}$/u.test(w) ? w : '')
  );
}
export const languageName = (l) => (Object.hasOwn(LANGUAGES, l || '') ? LANGUAGES[l] : l || '');
export const CHECKS = ['contains', 'absent', 'equals', 'number'];
export const AUTO = ['cost', 'speed', 'quality'];
const VARIABLE = /^[\p{L}\p{N}_-]{1,40}$/u;

export function knownZone(zone) {
  try {
    return new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    return '';
  }
}

/** Everything that comes from a form, a file or a model goes through here. A field that is not there keeps its usual value. */
export function cleanOptions(o) {
  const v = o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  const variables = [];
  for (const x of Array.isArray(v.variables) ? v.variables : []) {
    const name = text(x?.name, 40).replace(/\s+/g, '_');
    if (VARIABLE.test(name) && !variables.some((y) => y.name === name) && variables.length < 30) variables.push({ name, value: oneLine(x?.value, 1000) });
  }
  return {
    // Mission
    language: languageOf(v.language),
    tone: oneLine(v.tone, 200),
    /** What it does not do in the way it behaves; `never` below is about the work itself. */
    limits: lines(v.limits, 20, 300),
    format: text(v.format, 600),
    variables,
    examples: (Array.isArray(v.examples) ? v.examples : [])
      .map((e) => ({ ask: text(e?.ask, 1000), answer: text(e?.answer, 2000) }))
      .filter((e) => e.ask && e.answer)
      .slice(0, 5),
    never: lines(v.never, 20, 300),
    /** For its user: never sent to a model. */
    model_note: text(v.model_note, 2000),
    /** What it looks at when it works by itself, and what `{{watch}}` stands for in a task. */
    watch: text(v.watch, 2000),
    // Model
    temperature: orNull(v.temperature, 0, 2),
    max_tokens: whole(v.max_tokens, 64, 200_000),
    seed: v.seed === null || v.seed === undefined || v.seed === '' ? null : Math.round(orNull(v.seed, 0, 2_147_483_647) ?? 0),
    auto: AUTO.includes(v.auto) ? v.auto : '',
    // Limits
    month_cap_usd: Math.max(0, Math.min(100_000, Number(v.month_cap_usd) || 0)),
    alert_pct: [50, 80, 90].includes(Number(v.alert_pct)) ? Number(v.alert_pct) : 0,
    blocked_sites: [...new Set(lines(v.blocked_sites, 100, 200).map(cleanHost).filter(Boolean))],
    read_only: lines(v.read_only, 50, 500),
    confirm: v.confirm === true,
    // Tools
    tool_seconds: whole(v.tool_seconds, 5, 3600),
    tries: whole(v.tries, 1, 5) || 1,
    together: v.together === true,
    // Memory
    keep_days: whole(v.keep_days, 1, 3650),
    cite: v.cite === true,
    // When it works
    zone: v.zone ? knownZone(text(v.zone, 60)) : '',
    // Its specialists
    delegations: whole(v.delegations, 1, 20),
    // Its questions with the answers expected, before they are frozen
    scenarios: (Array.isArray(v.scenarios) ? v.scenarios : [])
      .slice(0, 30)
      .map((c) => ({ question: text(c?.question, 2000), check: CHECKS.includes(c?.check) ? c.check : 'contains', expected: oneLine(c?.expected, 500) }))
      .filter((c) => c.question),
  };
}

/** What a file that travels may carry: how it speaks and how it works, never a site, a folder or a value of yours. */
export function sharedOptions(o) {
  const { blocked_sites: _sites, read_only: _folders, zone: _zone, month_cap_usd: _cap, variables, ...rest } = cleanOptions(o);
  // The name of a variable is part of how it is made; what is in it is not.
  return { ...rest, variables: variables.map((x) => ({ name: x.name, value: '' })) };
}

/** An older version of the settings, without losing a limit there is now. */
export function tighter(old, now) {
  const a = cleanOptions(old);
  const b = cleanOptions(now);
  const caps = [a.month_cap_usd, b.month_cap_usd].filter((x) => x > 0);
  return cleanOptions({
    ...a,
    blocked_sites: [...a.blocked_sites, ...b.blocked_sites],
    read_only: [...a.read_only, ...b.read_only],
    confirm: a.confirm || b.confirm,
    month_cap_usd: caps.length ? Math.min(...caps) : 0,
  });
}

/** `{{name}}` becomes its value. A name nobody gave stays as it is written: it shows. */
export function fill(words, agent, now = new Date()) {
  const known = new Map((agent?.options?.variables || []).map((x) => [x.name.toLowerCase(), x.value]));
  return String(words ?? '').replace(/\{\{\s*([\p{L}\p{N}_-]{1,40})\s*\}\}/gu, (all, name) => {
    const key = name.toLowerCase();
    if (known.get(key)) return known.get(key);
    if ((key === 'veille' || key === 'watch') && agent?.options?.watch) return agent.options.watch;
    if (key === 'date')
      return now.toLocaleDateString(tr('fr-FR', 'en-GB'), { dateStyle: 'long', ...(agent?.options?.zone ? { timeZone: agent.options.zone } : {}) });
    return all;
  });
}

/** Part of its instructions: how it answers, and what it never does. `helper`: said to a specialist, without the examples. */
export function optionsGuide(options, { helper = false } = {}) {
  const o = options || cleanOptions();
  return [
    o.language &&
      tr(
        `Réponds toujours en ${languageName(o.language)}, quelle que soit la langue de la demande.`,
        `Always answer in ${languageName(o.language)}, whatever the language of the request.`
      ),
    !helper && o.tone && tr(`Ton de tes réponses : ${o.tone}.`, `Tone of your answers: ${o.tone}.`),
    !helper && o.format && `${tr('Format de tes réponses :', 'Format of your answers:')}\n${o.format}`,
    o.cite &&
      tr(
        'Cite ta source après chaque fait : l’adresse de la page, ou le nom du document. Un fait sans source, dis-le.',
        'Cite your source after each fact: the address of the page, or the name of the document. When a fact has no source, say so.'
      ),
    !helper &&
      o.examples.length > 0 &&
      `${tr('Exemples de bonnes réponses. Suis leur ton et leur forme, jamais leur contenu :', 'Examples of good answers. Follow their tone and shape, never their content:')}\n${o.examples
        .map((e) => `${tr('Demande :', 'Request:')} ${e.ask}\n${tr('Réponse :', 'Answer:')} ${e.answer}`)
        .join('\n\n')}`,
    !helper &&
      o.limits.length > 0 &&
      `${tr('Les limites de ton comportement :', 'The limits of your behaviour:')}\n${o.limits.map((r) => `- ${r}`).join('\n')}`,
    // Last: a small model holds best what it reads last.
    o.never.length > 0 && `${tr('Règles à ne jamais enfreindre :', 'Rules never to break:')}\n${o.never.map((r) => `- ${r}`).join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** What the call to the model takes from it. */
export const callOptions = (o) => ({
  ...(o?.temperature === null || o?.temperature === undefined ? {} : { temperature: o.temperature }),
  ...(o?.max_tokens ? { maxTokens: o.max_tokens } : {}),
  ...(o?.seed === null || o?.seed === undefined ? {} : { seed: o.seed }),
  toolLimits: { seconds: o?.tool_seconds || 0, tries: o?.tries || 1, together: Boolean(o?.together) },
});

const LINK = /https?:\/\/\S+|\[\d+\]/;

/**
 * Its user wants sources: the ones that were read are added when the answer gives none, and an answer without any says so.
 * @param {{search?:{sources:{url:string,title:string}[]}|null, documents?:{title:string}[]}} read
 * @returns {string} what to add, or ''
 */
export function missingSources(answer, { search = null, documents = [] } = {}) {
  const words = String(answer || '');
  if (words.trim().length < 80) return '';
  const pages = (search?.sources || []).filter((s) => s.url);
  const papers = [...new Set(documents.map((d) => d.title))];
  if (LINK.test(words) || papers.some((t) => words.includes(t))) return '';
  if (!pages.length && !papers.length)
    return `\n\n_${tr('Sans source : cette réponse vient de ce que le modèle sait déjà.', 'No source: this answer comes from what the model already knows.')}_`;
  const list = [...pages.slice(0, 8).map((s) => `- [${String(s.title || s.url).replace(/[[\]]/g, '')}](${s.url})`), ...papers.slice(0, 8).map((t) => `- ${t}`)];
  return `\n\n**${tr('Ce qu’il a lu', 'What it read')}**\n${list.join('\n')}`;
}
