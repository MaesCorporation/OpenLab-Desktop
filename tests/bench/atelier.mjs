// The Workshop against one model alone, on six requests, with cases of acceptance that no model ever sees.
//
//   node tests/bench/atelier.mjs --url http://127.0.0.1:11434 --model <developer> [--second <checker and critic>] --out <folder>
//        [--passes 2] [--only salles,budget] [--manager] [--doubts]
//
// For each request, the real functions of the application write the sheet. “Alone” is this sheet as it comes. “Workshop” is the
// same one after each gap with a real case was corrected, as if the person pressed “Correct” every time: both start from the same
// sheet, so the difference comes from the correction only. --manager adds the product manager, --doubts applies the remarks of the
// contradictor too. The hidden cases are played on the rules of the sheet, that the code of the application carries out word for
// word; a rule in free text cannot be played here, and is counted. No application is built: tests/bench/PARCOURS.md does it.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { agrees } from '../../server/research/build/application/cases.mjs';
import { namesOf } from '../../server/research/build/application/forms.mjs';
import { mendSheet, TURNS, wished } from '../../server/research/build/application/mend.mjs';
import { askAppSheet } from '../../server/research/build/application/sheet.mjs';

const { values: o } = parseArgs({
  options: {
    url: { type: 'string' },
    model: { type: 'string' },
    second: { type: 'string', default: '' },
    out: { type: 'string' },
    passes: { type: 'string', default: '2' },
    only: { type: 'string', default: '' },
    manager: { type: 'boolean', default: false },
    doubts: { type: 'boolean', default: false },
  },
});
const flat = (s) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

// --- The hidden cases: said with the kind of fields they need, found by their type and their name ---------------------------
const span = (say, a, b, more = {}) => ({ say, span: [a, b], ...more });
const OVERLAP = (thing) => [
  span(`${thing} : cas ordinaire`, 1, 3, { ok: true }),
  span(`${thing} : la fin avant le début`, 3, 1, { ok: false }),
  span(`${thing} : deux fois en même temps`, 2, 4, { before: [{ span: [1, 3] }], ok: false }),
  span(`${thing} : deux choses différentes en même temps`, 2, 4, { before: [{ span: [1, 3], other: true }], ok: true }),
  span(`${thing} : bien après`, 7, 9, { before: [{ span: [1, 3] }], ok: true }),
];
const REQUESTS = {
  salles: {
    ask: 'Gérer les réservations de salles d’une association, sans jamais donner une salle deux fois en même temps',
    main: /reserv/,
    cases: OVERLAP('réservation'),
  },
  budget: {
    ask: 'Suivre mes dépenses par catégorie, avec une limite par catégorie à ne pas dépasser',
    main: /depense|transaction|achat/,
    cases: [
      { say: 'dépense sous la limite', amount: 40, limit: 100, ok: true },
      { say: 'dépense au-dessus de la limite', amount: 140, limit: 100, ok: false },
      { say: 'deux dépenses qui dépassent ensemble', amount: 60, limit: 100, before: [{ amount: 60 }], ok: false },
      { say: 'deux petites dépenses le même jour', amount: 20, limit: 100, before: [{ amount: 20 }], ok: true },
    ],
  },
  prets: {
    ask: 'Gérer les prêts du matériel d’un club : un objet ne peut pas être prêté à deux personnes en même temps',
    main: /pret|emprunt/,
    cases: OVERLAP('prêt'),
  },
  cours: {
    ask: 'Gérer les inscriptions aux cours d’une salle de sport, avec un nombre de places limité par cours',
    main: /inscription|reserv/,
    cases: [
      { say: 'il reste des places', limit: 2, before: [{ who: 'a' }], who: 'b', ok: true },
      { say: 'le cours est plein', limit: 2, before: [{ who: 'a' }, { who: 'b' }], who: 'c', ok: false },
      { say: 'un autre cours est plein', limit: 1, before: [{ who: 'a', other: true }], who: 'b', ok: true },
    ],
  },
  conges: {
    ask: 'Suivre les congés d’une petite équipe : la même personne ne peut pas avoir deux congés en même temps',
    main: /conge|absence/,
    cases: OVERLAP('congé'),
  },
  location: {
    ask: 'Louer des vélos à la journée : un vélo n’est jamais loué deux fois en même temps, et le retour vient après le départ',
    main: /location|reserv/,
    cases: OVERLAP('location'),
  },
};
const LIVE = /confirm|valid|en cours|reserv|actif|active|sorti|accept|approuv|pris|loue|inscrit/;
const LIMIT = /limite|plafond|budget|maxi|places|capacite|montant|quota/;

/** What a hidden case becomes on this sheet; a string: what the sheet lacks to say it. */
function onSheet(c, request, sheet) {
  const count = (x, ...types) => x.fields.filter((f) => types.includes(f.type)).length;
  const fit = (x) =>
    c.span ? count(x, 'date') > 1 || count(x, 'time') > 1 : c.amount ? count(x, 'money', 'number') > 0 && count(x, 'link') > 0 : count(x, 'link') > 0;
  const named = sheet.tables.filter((x) => request.main.test(flat(x.many)));
  const main = sheet.tables.find((x) => x.key === sheet.main);
  const t = [...named, main, ...sheet.tables].find(fit) || named[0] || main;
  const links = t.fields.filter((f) => f.type === 'link');
  const others = {};
  const plain = (f, n) =>
    f.type === 'choice'
      ? f.choices.find((x) => LIVE.test(flat(x))) || f.choices[0]
      : ['number', 'money'].includes(f.type)
        ? Math.max(f.min ?? 1, 1)
        : f.type === 'date'
          ? 1
          : f.type === 'time'
            ? '09:00'
            : f.type === 'yesno'
              ? false
              : `${f.label} ${n}`;
  const row = (x, n) => Object.fromEntries(x.fields.filter((f) => f.type !== 'link').map((f) => [f.key, plain(f, n)]));
  const parent = (key, deep = 0) => {
    if (others[key] || deep > 3) return;
    const p = sheet.tables.find((x) => x.key === key);
    const up = p.fields.filter((f) => f.type === 'link' && f.to !== key);
    others[key] = [1, 2, 3].map((id) => ({ id, ...row(p, id), ...Object.fromEntries(up.map((f) => [f.key, 1])) }));
    for (const f of up) parent(f.to, deep + 1);
  };
  for (const f of links) parent(f.to);
  const base = { ...row(t, 1), ...Object.fromEntries(links.map((f) => [f.key, 1])) };
  // What is shared: the room, the bike, the course; what changes: the person.
  const person = links.find((f) => /membre|personne|client|adherent|emprunteur|demandeur|participant|association|employe|locataire/.test(flat(f.label)));
  const own = /conge/.test(flat(request.ask));
  const thing = own ? person || links[0] : links.find((f) => f !== person) || links[0];
  const free =
    !thing &&
    t.fields.find(
      (f) =>
        (own ? /personne|nom|employe|membre/ : /salle|objet|materiel|velo|cours|categorie|article/).test(flat(f.label)) && ['text', 'choice'].includes(f.type)
    );
  if (!thing && !free) return 'rien pour dire de quelle chose il s’agit';
  const days = t.fields.filter((f) => f.type === 'date');
  const hours = t.fields.filter((f) => f.type === 'time');
  const line = (x, n) => {
    const r = { ...base };
    for (const f of t.fields) if (f.type === 'text' && f !== free) r[f.key] = `${f.label} ${n}`;
    if (person && person !== thing) r[person.key] = x.who ? 'abc'.indexOf(x.who) + 1 : 1 + (n % 3);
    if (x.other) {
      if (thing) r[thing.key] = 2;
      else r[free.key] = free.type === 'choice' ? free.choices[1] : 'autre';
    }
    if (x.span) {
      const [a, b] = x.span;
      const pair = (l) => (/\bfin\b|retour|arrivee/.test(flat(l[0].label)) && !/\bfin\b|retour/.test(flat(l[1].label)) ? [l[1], l[0]] : [l[0], l[1]]);
      if (days.length > 1 && hours.length < 2) {
        const [from, to] = pair(days);
        for (const f of days.slice(2)) r[f.key] = null;
        [r[from.key], r[to.key]] = [a, b];
      } else if (hours.length > 1) {
        const [from, to] = pair(hours);
        [r[from.key], r[to.key]] = [`${10 + a}:00`, `${10 + b}:00`];
      } else return null;
    }
    if (x.amount) {
      const f = t.fields.find((y) => y.type === 'money') || t.fields.find((y) => y.type === 'number');
      if (!f) return null;
      r[f.key] = x.amount;
    }
    return r;
  };
  if (c.limit) {
    const p = thing && sheet.tables.find((x) => x.key === thing.to);
    const f = p?.fields.find((y) => ['money', 'number'].includes(y.type) && LIMIT.test(flat(y.label)));
    if (!f) return 'aucun champ pour la limite';
    for (const r of others[p.key]) r[f.key] = c.limit;
  }
  const record = line(c, 0);
  const before = (c.before || []).map((x, i) => line(x, i + 1));
  if (!record || before.some((x) => !x)) return 'rien pour dire le début et la fin, ou le montant';
  if (before.length) others[t.key] = before.map((x, i) => ({ id: i + 1, ...x }));
  return { t, record, others };
}
/** @returns {{say:string, right:boolean, why:string}[]} */
export function play(name, sheet) {
  const request = REQUESTS[name];
  const names = namesOf(sheet.tables, sheet.computed);
  return request.cases.map((c) => {
    const x = onSheet(c, request, sheet);
    if (typeof x === 'string') return { say: c.say, right: false, why: x };
    const rules = sheet.rules.filter((r) => r.table === x.t.key);
    const by = rules.find((r) => r.form && !agrees('rules', r, names, { record: x.record, others: x.others, refused: false }));
    const free = rules.filter((r) => !r.form).length;
    const right = c.ok ? !by : Boolean(by);
    return { say: c.say, right, why: right ? '' : by ? `refusé par « ${by.label} »` : `accepté${free ? `, ${free} règle(s) en texte non jouée(s)` : ''}` };
  });
}

// --- The models ---------------------------------------------------------------------------------------------------------------
function models(question) {
  const used = { calls: 0, in: 0, out: 0, ms: 0, silent: 0 };
  const member = (model) => ({
    model,
    say: () => {},
    tell: () => {},
    json: async (task, clean, { maxTokens = 2000 } = {}) => {
      for (let n = 0; n < 2; n++) {
        const at = Date.now();
        const r = await fetch(`${o.url}/api/chat`, {
          method: 'POST',
          body: JSON.stringify({
            model,
            stream: false,
            think: /gpt-oss/.test(model) ? 'low' : false,
            messages: [{ role: 'user', content: `# Sujet\n${question}\n\n# Ce qu’on te demande\n${task}` }],
            options: { temperature: 0.3, num_ctx: 16_384, num_predict: Math.max(2000, maxTokens * 2) },
          }),
          signal: AbortSignal.timeout(6 * 60_000),
        }).then((x) => x.json());
        used.calls++;
        used.in += r.prompt_eval_count || 0;
        used.out += r.eval_count || 0;
        used.ms += Date.now() - at;
        const said = String(r.message?.content || '');
        try {
          const v = clean(JSON.parse(said.slice(said.indexOf('{'), said.lastIndexOf('}') + 1)));
          if (v) return v;
        } catch {
          // Asked once more, as the application does.
        }
      }
      used.silent++;
      return null;
    },
  });
  return { used, member };
}

async function one(name) {
  const { used, member } = models(REQUESTS[name].ask);
  const [first, second] = [member(o.model), member(o.second || o.model)];
  const roles = { checker: second, critic: second, ...(o.manager ? { requirements: { ...first, role: 'pm' } } : {}) };
  const ctx = {
    ...first,
    study: { question: REQUESTS[name].ask, team: o.manager ? [{ role: 'requirements' }] : [], use: { readers: o.doubts } },
    build: {},
    answer: () => '',
    sources: () => [],
    keep: (x) => Object.assign(ctx.build, x),
    as: (role) => roles[role] || ctx,
  };
  const sheet = await askAppSheet(ctx);
  const alone = { cases: play(name, sheet), ...used };
  let now = sheet;
  const mended = [];
  for (const c of sheet.real || []) {
    const still = now.real.find((x) => x.said === c.said);
    if (!still?.gap || still.cannot) continue;
    let why = '';
    for (let n = 0; n < TURNS; n++) {
      const r = await mendSheet(ctx, now, still, why);
      why = r.why || '';
      if (!r.sheet) continue;
      now = r.sheet;
      break;
    }
    mended.push({ said: c.said, refused: c.refused, gap: still.gap, ok: !why, why });
  }
  if (o.doubts) for (const r of sheet.remarks || []) now = (await wished(ctx, now, r.what)).sheet;
  return {
    name,
    at: new Date().toISOString(),
    alone,
    workshop: { cases: play(name, now), ...used },
    mended,
    remarks: sheet.remarks || [],
    sheets: { alone: sheet, workshop: now },
  };
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  if (!o.url || !o.model || !o.out) {
    console.error('--url, --model and --out are needed: see the top of tests/bench/atelier.mjs');
    process.exit(1);
  }
  fs.mkdirSync(o.out, { recursive: true });
  const names = o.only ? o.only.split(',') : Object.keys(REQUESTS);
  const score = (x) => `${x.cases.filter((c) => c.right).length}/${x.cases.length}`;
  for (let pass = 1; pass <= Number(o.passes); pass++)
    for (const name of names) {
      const file = path.join(o.out, `${name}-${pass}.json`);
      if (fs.existsSync(file)) continue;
      const r = await one(name).catch((err) => ({ name, error: err.message }));
      if (!r.error) fs.writeFileSync(file, `${JSON.stringify(r, null, 1)}\n`);
      console.log(
        r.error
          ? `${name} ${pass} : ${r.error}`
          : `${name} ${pass} : seul ${score(r.alone)}, Atelier ${score(r.workshop)}, ${r.mended.filter((m) => m.ok).length}/${r.mended.length} écart(s) corrigé(s), ${Math.round(r.workshop.ms / 1000)} s`
      );
    }
  const all = fs
    .readdirSync(o.out)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(o.out, f), 'utf8')));
  const sum = (get) => all.reduce((n, r) => n + get(r), 0);
  for (const k of ['alone', 'workshop'])
    console.log(
      `| ${k} | ${sum((r) => r[k].cases.filter((c) => c.right).length)}/${sum((r) => r[k].cases.length)} | ${sum((r) => r[k].in + r[k].out)} tokens | ${sum((r) => r[k].calls)} appels | ${Math.round(sum((r) => r[k].ms) / 1000)} s |`
    );
}
