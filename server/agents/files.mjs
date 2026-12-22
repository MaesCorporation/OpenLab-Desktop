// The Markdown of an agent, and the fields it stands for. AGENT.md: who it is and what it does. SOUL.md: how it speaks.
// TOOLS.md: notes on its tools. TESTS.md: questions with the answers expected. Its specialists have their own.
//
// Read and written part by part: a part whose field did not change keeps the words, the order and the comments of its
// user. Nothing here can give a permission: a line about one is a sentence like any other.
import { visible } from '../workspace/markdown.mjs';
import { tr } from '../i18n.mjs';
import { cleanOptions, languageName, languageOf } from './options.mjs';

const nl = (t) =>
  String(t ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n');
const flat = (t) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
const shown = (raw) => visible(raw).trim();
const bullets = (raw) =>
  shown(raw)
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-*+]|\d{1,3}[.)])\s+/, '').trim())
    .filter(Boolean);

/** How a kind of part is read and written. `read` can add to `problems` a line it does not understand. */
const words = { empty: '', read: (raw) => shown(raw), write: (v) => v };
const list = { empty: [], read: bullets, write: (v) => v.map((x) => `- ${x}`).join('\n') };
const language = { empty: '', read: (raw) => languageOf(shown(raw).replace(/^[-*]\s+/, '')), write: languageName };
const variables = {
  empty: [],
  read: (raw, problems) =>
    bullets(raw).flatMap((l) => {
      const m = /^([\p{L}\p{N}_-]{1,40})\s*[:=]\s*(.*)$/u.exec(l);
      if (!m)
        problems.push(
          tr(
            `Ligne non comprise dans « Variables » : ${l.slice(0, 80)}. Écrivez « - nom : valeur ».`,
            `Line not understood in “Variables”: ${l.slice(0, 80)}. Write “- name: value”.`
          )
        );
      return m ? [{ name: m[1], value: m[2].trim() }] : [];
    }),
  write: (v) => v.map((x) => `- ${x.name}${tr(' :', ':')} ${x.value}`.trimEnd()).join('\n'),
};
const ASK = ['Demande', 'Request'];
const ANSWER = ['Réponse', 'Answer'];
const examples = {
  empty: [],
  inner: [...ASK, ...ANSWER],
  read(raw, problems) {
    const out = [];
    for (const p of pieces(shown(raw), 3, this.inner)) {
      if (!p.title) {
        if (p.raw.trim())
          problems.push(tr('Un exemple s’écrit avec « ### Demande » puis « ### Réponse ».', 'An example is written with “### Request” then “### Answer”.'));
      } else if (ASK.map(flat).includes(flat(p.title))) out.push({ ask: unguard(p.raw.trim()), answer: '' });
      else if (out.length) out.at(-1).answer = unguard(p.raw.trim());
    }
    return out.filter((e) => e.ask && e.answer);
  },
  write(v) {
    return v.map((e) => `### ${tr(...ASK)}\n\n${guard(e.ask, 3, this.inner)}\n\n### ${tr(...ANSWER)}\n\n${guard(e.answer, 3, this.inner)}`).join('\n\n');
  },
};

const HOW = {
  contains: ['contient', 'contains'],
  absent: ['ne contient pas', 'does not contain'],
  equals: ['est exactement', 'is exactly'],
  number: ['donne le nombre', 'gives the number'],
};

/** What each file is made of: a title, a body, then parts in this order. */
export const FORMS = {
  AGENT: {
    file: 'AGENT.md',
    head: 'name',
    body: 'mission',
    hint: () => tr('Sa mission : ce qu’il doit faire, et ce qu’il ne doit pas faire.', 'Its mission: what it must do, and what it must not do.'),
    parts: [
      ['system', ['Consigne système', 'System instructions'], words],
      ['format', ['Format de réponse', 'Answer format'], words],
      ['variables', ['Variables', 'Variables'], variables],
      ['never', ['Règles à ne jamais enfreindre', 'Rules never to break'], list],
      ['examples', ['Exemples de bonnes réponses', 'Examples of good answers'], examples],
      ['watch', ['Consigne de veille', 'What to watch'], words],
      ['model_note', ['Note sur le modèle', 'Note on the model'], words],
    ],
  },
  SOUL: {
    file: 'SOUL.md',
    title: ['Personnalité', 'Personality'],
    body: 'personality',
    hint: () => tr('Son caractère, sa façon de répondre.', 'Its character, its way of answering.'),
    parts: [
      ['tone', ['Ton', 'Tone'], words],
      ['language', ['Langue', 'Language'], language],
      ['limits', ['Limites de comportement', 'Limits of behaviour'], list],
    ],
  },
  TOOLS: {
    file: 'TOOLS.md',
    title: ['Outils', 'Tools'],
    body: 'tool_notes',
    hint: () =>
      tr(
        'Comment il doit se servir de ses outils : chemins utiles, habitudes, avertissements. Ce texte ne donne aucune autorisation : elles se règlent dans OpenLab.',
        'How it should use its tools: useful paths, habits, warnings. This text gives no permission: those are set in OpenLab.'
      ),
    parts: [],
  },
  TESTS: { file: 'TESTS.md', title: ['Scénarios de test', 'Test scenarios'], scenarios: true, parts: [] },
  HELPER: {
    file: 'AGENT.md',
    head: 'name',
    body: 'mission',
    hint: () => tr('Ce que ce spécialiste doit faire.', 'What this specialist must do.'),
    parts: [
      ['does', ['En bref', 'In short'], words],
      ['when', ['Quand l’appeler', 'When to call it'], words],
    ],
  },
  HELPER_SOUL: {
    file: 'SOUL.md',
    title: ['Personnalité', 'Personality'],
    body: 'personality',
    hint: () => tr('Sa façon de répondre.', 'Its way of answering.'),
    parts: [],
  },
};

/** A line of a field that looks like one of our own headings is written with a backslash, so that it stays a line. */
function guard(text, level, titles) {
  const known = titles.map(flat);
  return String(text)
    .split('\n')
    .map((l) => {
      const m = /^(\\*)(#{1,6})\s+(.+?)\s*#*$/.exec(l);
      return m && m[2].length === level && known.includes(flat(m[3])) ? `\\${l}` : l;
    })
    .join('\n');
}
const unguard = (text) => text.replace(/^\\(\\*#{1,6}\s)/gm, '$1');

/** Cuts a text at the headings we know, outside code and comments. The first piece has no title. */
function pieces(text, level, titles) {
  const known = titles.map(flat);
  const out = [{ title: '', line: '', raw: '' }];
  let fence = false;
  let comment = false;
  for (const l of nl(text).split('\n')) {
    const m = !fence && !comment && new RegExp(`^#{${level}}\\s+(.+?)\\s*#*$`).exec(l);
    if (m && known.includes(flat(visible(m[1])))) {
      out.push({ title: visible(m[1]).trim(), line: l, raw: '' });
      continue;
    }
    if (!comment && /^\s*(```|~~~)/.test(l)) fence = !fence;
    if (!fence) {
      const open = l.lastIndexOf('<!--');
      const close = l.lastIndexOf('-->');
      if (comment ? close >= 0 : open >= 0 && close < open) comment = !comment;
    }
    out.at(-1).raw += `${l}\n`;
  }
  return out;
}

const titlesOf = (form) => form.parts.flatMap(([, names]) => names);
const partOf = (form, title) => form.parts.find(([, names]) => names.map(flat).includes(flat(title)));
/** The first line that is a title, and what is under it. */
function headOf(raw) {
  const m = /^((?:\s*<!--(?:(?!-->)[\s\S])*-->)*\s*)#[ \t]+(.+?)[ \t]*(?:\n|$)/.exec(raw);
  return m ? { before: m[1], title: visible(m[2]).trim(), body: raw.slice(m[0].length) } : { before: '', title: '', body: raw };
}

/** A title that only counts, and says nothing: « Scénario 2 ». */
const COUNTED = /^(sc[ée]narios?|questions?|tests?|cas|cases?)?\s*\d*\s*[.:]?$/i;
function readScenarios(body, problems) {
  const out = [];
  const [before, ...rest] = shown(body).split(/^##\s+(.*)$/m);
  const chunks = [['', before]];
  for (let i = 0; i < rest.length; i += 2) chunks.push([rest[i].trim(), rest[i + 1]]);
  for (const [title, chunk] of chunks) {
    const lines = chunk.trim().split('\n');
    if (!chunk.trim() && COUNTED.test(title)) continue;
    const last = lines
      .at(-1)
      .replace(/^\s*[-*]\s+/, '')
      .replace(/^(la réponse|elle|the answer|it)\s+/i, '');
    const found = Object.entries(HOW)
      .flatMap(([check, names]) => names.map((n) => ({ check, n })))
      .sort((a, b) => b.n.length - a.n.length)
      .find(({ n }) => flat(last).startsWith(flat(n)) && /^\s*:/.test(last.slice(n.length)));
    const asked = unguard((found ? lines.slice(0, -1) : lines).join('\n').trim());
    // The question is the title, or what is under a title that only counts or names it.
    const question = asked || (COUNTED.test(title) ? '' : title);
    if (!question) continue;
    if (!found)
      problems.push(
        tr(
          `Réponse attendue manquante pour « ${question.slice(0, 60)} ». Écrivez par exemple « - contient : Paris ».`,
          `Expected answer missing for “${question.slice(0, 60)}”. Write for example “- contains: Paris”.`
        )
      );
    out.push({
      question,
      check: found?.check || 'contains',
      expected: found
        ? last
            .slice(found.n.length)
            .replace(/^\s*:\s*/, '')
            .trim()
        : '',
    });
  }
  return out;
}
/** One short line reads as a title; a longer question goes under a counted one. */
const asTitle = (q) => q === q.trim() && q.length <= 160 && !/[\n\\<]|^#|#$/.test(q) && !COUNTED.test(q);
const writeScenarios = (cases) =>
  cases
    .map(
      (c, i) =>
        `${asTitle(c.question) ? `## ${c.question}` : `## ${tr('Scénario', 'Scenario')} ${i + 1}\n\n${c.question.replace(/^(\\*##\s)/gm, '\\$1')}`}\n\n- ${tr(...HOW[c.check])}${tr(' :', ':')} ${c.expected}`
    )
    .join('\n\n');

/**
 * The fields a file stands for. What is missing is empty: a part taken out of the file is taken out of the agent.
 * @returns {{fields:object, given:string[], problems:string[]}} `given`: the parts that are really there
 */
export function readDoc(kind, text) {
  const form = FORMS[kind];
  const problems = [];
  const fields = {};
  const [first, ...rest] = pieces(text, 2, titlesOf(form));
  const head = headOf(first.raw);
  if (form.head) fields[form.head] = head.title.replace(/\s+/g, ' ').slice(0, 80);
  if (form.scenarios) return { fields: { scenarios: readScenarios(head.body, problems) }, given: ['scenarios'], problems };
  fields[form.body] = unguard(shown(head.body));
  const given = [];
  for (const [key, , how] of form.parts) fields[key] = how.empty;
  for (const p of rest) {
    const [key, , how] = partOf(form, p.title);
    if (given.includes(key)) {
      problems.push(
        tr(`La partie « ${p.title} » est écrite deux fois : seule la première compte.`, `The part “${p.title}” is written twice: only the first one counts.`)
      );
      continue;
    }
    given.push(key);
    const v = how.read(p.raw, problems);
    fields[key] = typeof v === 'string' ? unguard(v) : v;
  }
  return { fields: tidy(kind, fields), given, problems };
}

const MAX = { mission: 4000, personality: 4000, system: 8000, tool_notes: 4000, does: 160, when: 300 };
/** The same limits as the form: what the file says and what the field shows are then the same. */
function tidy(kind, fields) {
  const o = cleanOptions(fields);
  return Object.fromEntries(
    Object.entries(fields).map(([k, v]) => [
      k,
      k in o
        ? o[k]
        : String(v ?? '')
            .trim()
            .slice(0, kind.startsWith('HELPER') && k === 'mission' ? 2000 : MAX[k] || 80)
            .trim(),
    ])
  );
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The fields of this file, in an agent (or in one of its specialists). */
export function fieldsOf(kind, from) {
  const form = FORMS[kind];
  const o = from.options || {};
  const keys = form.scenarios ? ['scenarios'] : [form.head, form.body, ...form.parts.map(([k]) => k)].filter(Boolean);
  return tidy(
    kind,
    Object.fromEntries(keys.map((k) => [k, from[k] ?? o[k] ?? form.parts.find((p) => p[0] === k)?.[2].empty ?? (k === 'scenarios' ? [] : '')]))
  );
}

/** The text of a file for these fields. `current`: what is there now, kept wherever it already says the same. */
export function writeDoc(kind, wanted, current = '') {
  const form = FORMS[kind];
  const body = nl(current);
  if (body.trim() && same(readDoc(kind, body).fields, wanted)) return body;
  const title = form.head ? wanted[form.head] : tr(...form.title);
  if (form.scenarios) return `# ${title}\n${wanted.scenarios.length ? `\n${writeScenarios(wanted.scenarios)}\n` : ''}`;
  const [first, ...rest] = pieces(body, 2, titlesOf(form));
  const head = headOf(first.raw);
  const before = body.trim() ? readDoc(kind, body).fields : null;
  const text = wanted[form.body];
  const out = [];
  const keepTitle = head.title && (!form.head || head.title === title);
  const keepBody = before && before[form.body] === text && (text || head.body.includes('<!--'));
  out.push(
    `${head.before}# ${keepTitle ? head.title : title}\n\n${keepBody ? head.body.trim() : text ? guard(text, 2, titlesOf(form)) : `<!-- ${form.hint()} -->`}`.trim()
  );
  const done = new Set();
  const render = (key, names, how, line = `## ${tr(...names)}`) => {
    const v = how.write(wanted[key]);
    out.push(`${line}\n\n${typeof wanted[key] === 'string' ? guard(v, 2, titlesOf(form)) : v}`);
  };
  for (const p of rest) {
    const [key, names, how] = partOf(form, p.title);
    if (done.has(key)) continue;
    done.add(key);
    if (same(before[key], wanted[key])) out.push(`${p.line}\n\n${p.raw.trim()}`.trim());
    else if (!same(wanted[key], how.empty)) render(key, names, how, p.line);
  }
  for (const [key, names, how] of form.parts) if (!done.has(key) && !same(wanted[key], how.empty)) render(key, names, how);
  return `${out.join('\n\n')}\n`;
}

/** Every file of an agent: where it is, what it is made of, and where its fields are. */
export function docsOf(a) {
  const base = `agents/${a.id || '…'}`;
  return [
    ...['AGENT', 'SOUL', 'TOOLS', 'TESTS'].map((kind) => ({ key: kind, kind, path: `${base}/${kind}.md`, helper: '' })),
    ...(a.helpers || []).flatMap((h) => [
      { key: `${h.id}/AGENT`, kind: 'HELPER', path: `${base}/${h.id}/AGENT.md`, helper: h.id },
      { key: `${h.id}/SOUL`, kind: 'HELPER_SOUL', path: `${base}/${h.id}/SOUL.md`, helper: h.id },
    ]),
  ];
}
export const holderOf = (a, doc) => (doc.helper ? a.helpers.find((h) => h.id === doc.helper) : a);

/** The agent with these fields instead of its own. Never touches what it may do. */
export function withFields(a, doc, fields) {
  if (doc.helper)
    return {
      ...a,
      helpers: a.helpers.map((h) => (h.id === doc.helper ? { ...h, ...fields, name: fields.name || h.name, mission: fields.mission || h.mission } : h)),
    };
  const own = {};
  const options = { ...(a.options || cleanOptions()) };
  for (const [k, v] of Object.entries(fields)) {
    if (k in options) options[k] = v;
    else if (k !== 'name' || v) own[k] = v;
  }
  return { ...a, ...own, options };
}
