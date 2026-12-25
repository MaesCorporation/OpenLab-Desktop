// A gap with a real case, or a wish said in one sentence, once the person asked for it. The one who corrects reads this case,
// the part of the sheet that it speaks of and the files concerned; it never changes a case. Everything is then tried again,
// and what worked before must still work: otherwise the version before is put back, and it is said.
import { tr } from '../../../i18n.mjs';
import { askReal, LIMITS, PERSON, realText } from './real.mjs';
import { fold } from '../../text.mjs';
import { agrees } from './cases.mjs';
import { namesOf } from './forms.mjs';
import { by, cleanAppSheet, MOST, patched, settleJudges, tablesText } from './sheet.mjs';

/** How many times a gap is corrected before the version in use is kept as it is. */
export const TURNS = 3;

const DEAD = /annul|refus|termin|rendu|archiv|cancel|reject|closed|returned/;
/** Every strict rule that the fields of a table make possible, the usual ones first. */
function possible(t, sheet, question = '') {
  const of = (...types) => t.fields.filter((f) => types.includes(f.type));
  const pair = (l) => (l.length < 2 ? null : /\b(?:fin|end|retour|return)\b/.test(fold(l[0].label)) && !/\b(?:fin|end|retour|return)\b/.test(fold(l[1].label)) ? [l[1], l[0]] : [l[0], l[1]]);
  const [days, hours] = [pair(of('date')), pair(of('time'))];
  const at = (i) => (days && hours ? [days[i].key, hours[i].key] : (days || hours)?.[i].key);
  const out = [];
  const add = (label, form) => out.push({ table: t.key, label: label.slice(0, 70), ...form });
  if (days || hours) {
    const label = tr('La fin vient après le début', 'The end comes after the start');
    for (const same of [false, true]) add(label, { kind: 'order', first: at(0), next: at(1), same });
    if (days && hours) for (const same of [true, false]) add(label, { kind: 'order', first: days[0].key, next: days[1].key, same });
  }
  for (const f of of('money', 'number')) {
    add(tr(`« ${f.label} » jamais en dessous de zéro`, `“${f.label}” never below zero`), { kind: 'refuse', when: [`${f.key} <= 0`] });
    add(tr(`« ${f.label} » jamais en dessous de zéro`, `“${f.label}” never below zero`), { kind: 'refuse', when: [`${f.key} < 0`] });
  }
  const links = of('link').filter((f) => f.to !== t.key).sort((a, b) => Number(PERSON.test(fold(a.label))) - Number(PERSON.test(fold(b.label))));
  const state = t.fields.find((f) => f.type === 'choice' && f.choices.some((x) => DEAD.test(fold(x))));
  const day = t.fields.find((f) => f.type === 'date')?.key;
  // “A month” in the request, or in the name of the limit: it starts again each month.
  const monthly = day && /mensuel|par mois|mois|monthly|month/.test(fold(`${question} ${sheet.tables.flatMap((x) => x.fields.map((f) => f.label)).join(' ')}`)) ? [day, ''] : [''];
  const live = state ? [[state.choices.filter((x) => DEAD.test(fold(x))).map((x) => `${state.key} != ${x}`)].flat(), []] : [[]];
  for (const l of links) {
    const label = tr(`${l.label} : une seule fois à la fois`, `${l.label}: one at a time`);
    if (days || hours) for (const when of live) for (const [from, to] of [[at(0), at(1)], ...(days && hours ? [[days[0].key, days[1].key]] : [])]) add(label, { kind: 'apart', same: [l.key], from, to, when });
    const parent = sheet.tables.find((x) => x.key === l.to);
    for (const max of parent.fields.filter((f) => ['money', 'number'].includes(f.type)))
      for (const mine of [...of('money'), ...of('number')].filter((f) => f.type === max.type).map((f) => f.key).concat(max.type === 'number' ? [1] : []))
        for (const month of monthly) for (const when of live) add(tr(`« ${max.label} » à ne pas dépasser`, `“${max.label}” not to be exceeded`), { kind: 'most', same: [l.key], of: mine, max: `${l.key}.${max.key}`, ...(month ? { month } : {}), when });
  }
  return out;
}
/**
 * Before any model: is there a strict rule that settles this case, and goes against no other one? The cases themselves say it.
 * A rule that refuses what is ordinary goes, and what it alone protected from is protected again.
 * @returns {object|null} the sheet
 */
export function solved(given, c, question = '') {
  // To ask for its correction is to say that it is not meant.
  const sheet = { ...given, real: given.real.map((x) => (x.said === c.said ? { ...x, meant: undefined } : x)) };
  const t = sheet.tables.find((x) => x.key === c.table);
  if (!t) return null;
  const read = (rules) => cleanAppSheet({ ...structuredClone(sheet), rules }, question, 0, sheet, { proposed: true });
  const names = (s) => s.real.filter((x) => !x.gap || x.meant).map((x) => x.said);
  const fine = names(sheet);
  const every = possible(t, sheet, question);
  const stops = (rule, x) => rule.form && rule.table === x.table && !agrees('rules', rule, namesOf(sheet.tables, sheet.computed), { record: x.record, others: x.others, refused: false });
  const cases = sheet.real.filter((x) => !x.cannot && !x.meant && x.table === c.table);
  let rules = structuredClone(sheet.rules);
  // One that refuses everything ordinary goes too: beside the right one, nothing would be accepted any more.
  const ordinary = cases.filter((x) => !x.refused);
  const gone = rules.filter((r) => (!c.refused && stops(r, c)) || (r.table === c.table && ordinary.length > 1 && ordinary.every((x) => stops(r, x))));
  rules = rules.filter((r) => !gone.includes(r));
  const open = [...(c.refused ? [c] : []), ...cases.filter((x) => x.refused && x !== c && gone.some((r) => stops(r, x)) && !rules.some((r) => stops(r, x)))];
  let now = read(rules);
  // The rule that goes was there for a reason: the same kind of rule, the right way round, takes its place.
  for (const old of gone) {
    const twin = every
      .filter((x) => x.kind === old.form.kind)
      .map((x) => read([...now.rules, x]))
      .find((next) => names(next).length > names(now).length && names(now).every((y) => names(next).includes(y)));
    if (twin) now = twin;
  }
  for (const x of open) {
    if (!now.real.find((y) => y.said === x.said)?.gap) continue;
    for (const rule of every) {
      if (now.rules.length >= MOST.rules) break;
      const next = read([...now.rules.filter((r) => r.label !== rule.label), rule]);
      if (next.rules.length <= now.rules.length && !next.rules.some((r) => r.label === rule.label)) continue;
      const kept = names(next);
      if (kept.includes(x.said) && names(now).every((y) => kept.includes(y))) {
        now = next;
        break;
      }
    }
  }
  const end = names(now);
  return end.includes(c.said) && fine.every((x) => end.includes(x)) ? now : null;
}

const OVER = /limite|plafond|budget|depass|solde|exceed|limit|over/;
/**
 * A limit that no field can hold for this line: what is spent gets a link to what limits it, made when it is not there. The
 * case is said again with the new field, the same amount against the same limit: the code does it, never the one who corrects.
 * @returns {object|null}
 */
export function limited(sheet, c, question = '') {
  const t = sheet.tables.find((x) => x.key === c.table);
  if (!t || !c.refused || !OVER.test(fold(c.said))) return null;
  const mine = t.fields.find((f) => f.type === 'money') || t.fields.find((f) => f.type === 'number');
  const holds = (x) => x.fields.find((f) => f.type === mine?.type && (LIMITS.test(fold(f.label)) || LIMITS.test(fold(x.many))));
  if (!mine || t.fields.some((f) => f.type === 'link' && holds(sheet.tables.find((x) => x.key === f.to)))) return null;
  const there = sheet.tables.find((x) => x.key !== t.key && holds(x));
  if (!there && sheet.tables.length >= MOST.tables) return null;
  const kind = t.fields.find((f) => ['text', 'choice'].includes(f.type) && /categorie|poste|rubrique|category/.test(fold(f.label)));
  const [one, manyOf, limit] = there ? [there.one, there.many, holds(there).label] : [tr('catégorie', 'category'), tr('catégories', 'categories'), tr('Limite', 'Limit')];
  const link = { label: one.replace(/^./u, (x) => x.toUpperCase()), type: 'link', to: manyOf, required: true };
  const tables = structuredClone(sheet.tables).map((x) => (x.key !== t.key ? x : { ...x, fields: [...x.fields.filter((f) => there || f.key !== kind?.key), link] }));
  if (!there) tables.unshift({ name: manyOf, one, fields: [{ label: tr('Nom', 'Name'), type: 'text', required: true }, { label: limit, type: mine.type, required: true, min: 0 }] });
  const empty = cleanAppSheet({ ...structuredClone(sheet), tables, real: [] }, question, 0, sheet, { proposed: true });
  const now = empty.tables.find((x) => x.key === t.key);
  const to = now?.fields.find((f) => f.type === 'link' && f.label === link.label);
  const parent = to && empty.tables.find((x) => x.key === to.to);
  const cap = parent?.fields.find((f) => f.label === limit);
  if (!cap) return null;
  const again = (x) => {
    if (x.table !== t.key || x.cannot) return x;
    const known = (r) => Object.fromEntries(Object.entries(r).filter(([k]) => k === 'id' || now.fields.some((f) => f.key === k)));
    const amount = Number(x.record[mine.key]) || 0;
    const given = x.others[parent.key]?.[0];
    const max = given?.[cap.key] ?? (x.said === c.said ? Math.max(1, Math.floor(amount / 2)) : 1_000_000);
    const row = { ...(given || Object.fromEntries(parent.fields.filter((f) => f.required && f.type === 'text').map((f) => [f.key, `${f.label} A`]))), id: given?.id ?? 1, [cap.key]: max };
    return { ...x, record: { ...known(x.record), [to.key]: row.id }, others: { ...x.others, [parent.key]: [row, ...(x.others[parent.key] || []).slice(1)], ...(x.others[t.key] ? { [t.key]: x.others[t.key].map((r) => ({ ...known(r), [to.key]: row.id })) } : {}) } };
  };
  const next = cleanAppSheet({ ...empty, real: sheet.real.map(again) }, question, 0, empty, { proposed: true });
  return next.real.some((x) => x.said === c.said && !x.cannot) ? solved(next, next.real.find((x) => x.said === c.said), question) : null;
}

/** One try on the sheet. @returns {Promise<{sheet?:object, why?:string}>} */
export async function mendSheet(ctx, sheet, c, before = '') {
  const found = !before && (solved(sheet, c, ctx.study.question) || limited(sheet, c, ctx.study.question));
  if (found) return { sheet: found };
  const task = [
    tr('Un cas réel ne se passe pas comme il faut :', 'A real case does not go as it must:'),
    `- ${realText(c)}${c.words ? `\n  ${c.words}` : ''}`,
    before && `${tr('Un premier essai n’a pas suffi :', 'A first try was not enough:')} ${before}`,
    tr(
      'La personne demande de corriger la fiche pour ce cas. Ce cas est juste : ne le discute pas. Change, ajoute ou retire seulement la règle en cause. Une limite écrite dans un champ demande une règle « most » : « of » est le champ additionné, « max » le champ de la limite.',
      'The person asks to correct the sheet for this case. This case is right: do not argue. Change, add or take out only the rule at fault. A limit written in a field needs a “most” rule: “of” is the field that is added up, “max” the field of the limit.'
    ),
  ]
    .filter(Boolean)
    .join('\n');
  const next = await patched(ctx, sheet, task, { kinds: ['rules'], table: c.table, all: true });
  if (!next) return { why: tr('aucune correction lisible', 'no readable correction') };
  await settleJudges(ctx, next);
  const now = next.real.find((x) => x.said === c.said);
  if (!now) return { why: tr('le cas a disparu de la fiche', 'the case is gone from the sheet') };
  if (now.gap) return { why: now.gap };
  const broken = next.real.find((x) => x.gap && !sheet.real.find((y) => y.said === x.said)?.gap);
  return broken ? { why: `${broken.said}${tr(' : ', ': ')}${broken.gap}` } : { sheet: next };
}

/** What two sheets do not have in common, said by the code. @returns {string[]} */
export function changesOf(before, now) {
  const lines = (s) => [
    ...s.tables.flatMap((t) => t.fields.map((f) => [`${t.many}/${f.label}`, tr(`champ « ${f.label} » (${t.many})`, `field “${f.label}” (${t.many})`), JSON.stringify([f.type, f.required, f.choices])])),
    ...['rules', 'computed', 'actions', 'indicators'].flatMap((k) => s[k].map((p) => [`${k}/${p.table}/${p.label}`, `« ${p.label} »${tr(' : ', ': ')}${p.how}`, p.how])),
  ];
  const [a, b] = [lines(before), lines(now)];
  return [
    ...b.filter(([k]) => !a.some(([x]) => x === k)).map(([, w]) => tr(`Ajouté : ${w}`, `Added: ${w}`)),
    ...b.filter(([k, , v]) => a.some(([x, , y]) => x === k && y !== v)).map(([, w]) => tr(`Changé : ${w}`, `Changed: ${w}`)),
    ...a.filter(([k]) => !b.some(([x]) => x === k)).map(([, w]) => tr(`Retiré : ${w}`, `Taken out: ${w}`)),
  ];
}

/** A wish in one sentence: what it changes on the sheet, and the cases that will tell. Shown before anything is built. */
export async function wished(ctx, sheet, text) {
  const next = await patched(
    ctx,
    sheet,
    `${tr('La personne se sert déjà de cette application et demande un changement :', 'The person already uses this application and asks for a change:')}\n« ${text} »\n${tr(
      'Ajoute ou change seulement ce que cette phrase demande : un champ s’il en manque un, puis la règle, le calcul ou le bouton. Ne retire rien qu’elle ne demande pas de retirer.',
      'Add or change only what this sentence asks for: a field when one is missing, then the rule, the computed value or the button. Take out nothing that it does not ask to take out.'
    )}`,
    { all: true }
  );
  const changed = next ? changesOf(sheet, next) : [];
  if (!changed.length)
    return {
      sheet,
      note: tr(
        `« ${text} » : rien n’a changé. Ces applications savent garder des informations, refuser, calculer et changer un état. Dites-le autrement, ou changez la fiche vous-même.`,
        `“${text}”: nothing changed. These applications can keep information, refuse, compute and change a state. Say it another way, or change the sheet yourself.`
      ),
    };
  await settleJudges(ctx, next);
  const asked = { ...ctx, study: { ...ctx.study, question: `${ctx.study.question}\n${tr('Demande ajoutée', 'Request added')}${tr(' : ', ': ')}${text}` } };
  const more = await askReal(asked, next, { writer: by(ctx, 'checker'), reader: by(ctx, 'critic'), tablesText: tablesText(next) });
  const old = next.real || [];
  return { sheet: { ...next, real: [...old, ...more.filter((c) => !old.some((x) => x.said === c.said))] }, changed };
}

/** What worked in the version before and no longer does. @returns {string[]} */
export function worse(before, now) {
  const lost = (list, was, name) => (list || []).filter((x) => !x.ok && x.skip === undefined && (was || []).some((y) => y.ok && y[name] === x[name])).map((x) => `${x[name]}${tr(' : ', ': ')}${x.why || ''}`);
  return [
    ...lost(now.tests?.list, before.tests?.list, 'test'),
    ...lost(now.proof?.steps, before.proof?.steps, 'said'),
    ...lost(now.real, before.real, 'said'),
    ...(now.trial?.problems || []).filter((p) => !(before.trial?.problems || []).includes(p) && before.trial),
    ...(before.built && !now.built ? [now.network || tr('les écrans ne se construisent plus', 'the screens are no longer built')] : []),
    ...(now.stopped || []).filter((s) => !(before.stopped || []).some((x) => x.what === s.what)).map((s) => `${s.what}${tr(' : ', ': ')}${s.why}`),
    ...(now.stuck && !before.stuck ? [now.stuck] : []),
    ...(now.upgrade ? [now.upgrade] : []),
  ];
}

const over = (missing) =>
  Object.assign(new Error(tr(`Application incomplète : ${missing[0]}`, `Incomplete application: ${missing[0]}`).replace(/([^.!?…])$/, '$1.')), { final: true });

/**
 * Makes the application again, never at the price of the one that is in use.
 * @param {(ctx:object, apps:object) => Promise<void>} make
 * @param {(apps:object, name:string) => Promise<void>} hand  gives the kept version again
 */
export async function remake(ctx, apps, make, hand) {
  const { want, guard } = ctx.build;
  const { sheet: before, app } = guard;
  const c = want?.said && before.real?.find((x) => x.said === want.said);
  const run = () =>
    make(ctx, apps).catch((err) => {
      if (!err.final) throw err;
    });
  const told = (patch) => ctx.keep({ want: null, guard: null, mended: [...(ctx.build.mended || []), { ...(c ? { said: c.said } : {}), ...patch }].slice(-20) });
  apps.aside(app.name);
  let why = '';
  for (let turn = 1; turn <= (c ? TURNS : 1); turn++) {
    ctx.signal.throwIfAborted();
    if (c) {
      ctx.tell(tr(`Correction ${turn} sur ${TURNS} : ${c.said}`, `Correction ${turn} of ${TURNS}: ${c.said}`), 'check');
      if (c.gap) {
        const r = await mendSheet(ctx, before, c, why);
        if (!r.sheet) {
          why = r.why;
          continue;
        }
        ctx.keep({ sheet: r.sheet });
      }
    }
    await run();
    const now = ctx.build.app;
    const lost = worse(app, now);
    const solved = !c || now.real?.find((x) => x.said === c.said)?.ok;
    if (solved && !lost.length) {
      const changed = changesOf(before, ctx.build.sheet);
      told({ ok: true, changed });
      ctx.tell(
        c
          ? tr(`Corrigé, et tout a été rejoué : ${c.said}. ${changed.join(' ; ')}`, `Corrected, and everything was played again: ${c.said}. ${changed.join('; ')}`)
          : tr('La nouvelle version est prête : tout ce qui marchait marche encore.', 'The new version is ready: all that worked still works.'),
        'check'
      );
      if (now.missing?.length) throw over(now.missing);
      return;
    }
    why = lost.length ? tr(`quelque chose qui marchait ne marche plus : ${lost[0].slice(0, 300)}`, `something that worked no longer does: ${lost[0].slice(0, 300)}`) : now.real?.find((x) => x.said === c.said)?.why || now.missing?.[0] || '';
    apps.back(app.name);
    ctx.keep({ sheet: before, app });
  }
  told({ ok: false, why });
  await hand(apps, app.name);
  ctx.tell(tr(`La version d’avant est gardée. ${why}`, `The version before is kept. ${why}`), 'error');
  if (app.missing?.length) throw over(app.missing);
}
