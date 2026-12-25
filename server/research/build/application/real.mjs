// Real cases: what the application must accept and what it must refuse, written from the request and the fields alone, by someone
// who is never shown the rules. An example made from a rule can only say that the rule is followed, never that it is the right
// one: “the start comes after the end” had its examples, and they all passed. A case that disagrees with the sheet, or with the
// application, is shown to the person. Nothing is corrected because of it, and the application is not complete.
import { tr } from '../../../i18n.mjs';
import { say } from '../json.mjs';
import { agrees, caseWords, cleanCase, DAY, dated, NOW } from './cases.mjs';
import { fold } from '../../text.mjs';
import { namesOf } from './forms.mjs';

export const MOST_REAL = 10;
const list = (v) => (Array.isArray(v) ? v : []);
const none = (v) => v === null || v === undefined || v === '';
const asPart = (c) => ({ table: c.table, label: '' });

/** One case, checked against the tables. What the fields cannot say is kept: it is what the sheet lacks. @returns {object|null} */
function cleanReal(x, names) {
  const said = say(x?.said, 160);
  if (!said) return null;
  const cannot = say(x.cannot, 160);
  if (cannot) return { said, refused: Boolean(x.refused), cannot };
  const table = names.tableNamed(x.table);
  const c = table && x.record && typeof x.record === 'object' && cleanCase('rules', { table: table.key, label: '' }, names, x);
  if (!c) return null;
  delete c.record.id;
  const lines = [[table, c.record], ...Object.entries(c.others).flatMap(([k, l]) => l.map((r) => [names.tableOf(k), r]))];
  // A cell left empty that must be filled is another matter: every form is already tried that way.
  if (lines.some(([t, r]) => t.fields.some((f) => f.required && f.type !== 'yesno' && f.key in r && none(r[f.key])))) return null;
  // A link to a line that the case does not hold cannot be written.
  const there = (to, id) => c.others[to]?.some((r) => r.id === id);
  if (lines.some(([t, r]) => t.fields.some((f) => f.type === 'link' && !none(r[f.key]) && !there(f.to, r[f.key])))) return null;
  return { said, table: table.key, ...c };
}

/** Outside what a field itself allows: refused without any rule. */
const beyond = (t, r) => t.fields.some((f) => typeof r[f.key] === 'number' && ['number', 'money'].includes(f.type) && (r[f.key] < (f.min ?? -Infinity) || r[f.key] > (f.max ?? Infinity)));

/**
 * The cases of a sheet, each with its words and, when the code can already tell, what the sheet would do otherwise (`gap`).
 * A rule that refuses everything ordinary is wrong: it is not counted among those that protect from the rest.
 */
export function realOf(given, sheet) {
  const names = namesOf(sheet.tables, sheet.computed);
  const all = list(given)
    .map((x) => {
      const clean = cleanReal(x, names);
      // It could be written before the person changed the fields.
      if (clean && x.meant) return { ...clean, meant: true };
      return clean || (x?.words && say(x.said, 160) ? { said: say(x.said, 160), refused: Boolean(x.refused), cannot: tr('les champs ont changé depuis', 'the fields have changed since') } : null);
    })
    .filter(Boolean)
    .slice(0, MOST_REAL);
  const rules = (c) => sheet.rules.filter((r) => r.table === c.table);
  const stops = (r, c) => r.form && !agrees('rules', r, names, { record: c.record, others: c.others, refused: false });
  const plain = all.filter((c) => !c.cannot && !c.refused);
  const wrong = new Set(
    sheet.rules.filter((r) => {
      const mine = plain.filter((c) => c.table === r.table);
      return mine.length > 0 && mine.every((c) => stops(r, c));
    })
  );
  return all.map((c) => {
    if (c.cannot) return { ...c, gap: tr(`la fiche ne permet pas de le dire : ${c.cannot}`, `the sheet has no way to say it: ${c.cannot}`) };
    const by = rules(c).find((r) => stops(r, c) && (!c.refused || !wrong.has(r)));
    const never = beyond(names.tableOf(c.table), c.record);
    const only = c.refused && !by && rules(c).find((r) => stops(r, c));
    const gap = c.refused
      ? !by &&
        !never &&
        rules(c).every((r) => r.form) &&
        (only ? tr(`seule « ${only.label} » le refuse, et elle refuse aussi les cas ordinaires`, `only “${only.label}” refuses it, and it refuses the ordinary cases too`) : tr('rien sur la fiche ne le refuse', 'nothing on the sheet refuses it'))
      : by
        ? tr(`« ${by.label} » le refuse`, `“${by.label}” refuses it`)
        : never && tr('un champ le refuse', 'a field refuses it');
    return { ...c, words: caseWords('rules', asPart(c), names, c), ...(gap ? { gap } : {}) };
  });
}

/** For a person: “Booking a free room: to be accepted. On the sheet: …”. */
export const realText = (c) =>
  `${c.said}${tr(' : ', ': ')}${c.refused ? tr('à refuser', 'to be refused') : tr('à accepter', 'to be accepted')}${c.meant ? tr('. C’est voulu : accepté par vous', '. It is meant: accepted by you') : c.gap ? tr(`. Écart : ${c.gap}`, `. Gap: ${c.gap}`) : ''}`;

/** The cases that did not go as they must, and that the person has not accepted. @returns {{said:string, refused:boolean, why:string}[]} */
export const gapsOf = (sheet, played) =>
  (sheet.real || []).flatMap((c) => {
    const p = played?.find((x) => x.said === c.said);
    return c.meant || p?.ok ? [] : [{ said: c.said, refused: c.refused, why: c.gap || p?.why || tr('n’a pas pu être joué', 'could not be played') }];
  });

/** What is wrong once the application was tried. `real`: undefined for a sheet made before the cases existed. @returns {string[]} */
export function realMissing(sheet, played) {
  if (!sheet.real) return [];
  if (!sheet.real.length) return [tr('aucun cas réel n’a pu être écrit : essayez vous-même ce qu’elle doit accepter et refuser', 'no real case could be written: try by yourself what it must accept and refuse')];
  // Cases of one kind only prove little: an application that accepts everything would pass them.
  const lacks = [true, false].filter((no) => !sheet.real.some((c) => c.refused === no));
  const thin = lacks.map((no) =>
    no
      ? tr('aucun cas à refuser n’a mis les modèles d’accord : essayez vous-même ce qu’elle doit interdire', 'no case to refuse was agreed on by the models: try by yourself what it must forbid')
      : tr('aucun cas à accepter n’a mis les modèles d’accord : essayez vous-même une saisie ordinaire', 'no case to accept was agreed on by the models: try an ordinary entry by yourself')
  );
  const wrong = gapsOf(sheet, played).flatMap((c) => {
    const { why } = c;
    return [tr(`cas réel « ${c.said} » (${c.refused ? 'à refuser' : 'à accepter'}) : ${why}`, `real case “${c.said}” (${c.refused ? 'to be refused' : 'to be accepted'}): ${why}`)];
  });
  return [...wrong, ...thin];
}

/** Plays every case. `live` gives true (refused), false (accepted) or null (could not be set up). */
export async function playReal(sheet, live, after) {
  const out = [];
  for (const c of sheet.real || []) {
    let got = null;
    if (!c.cannot)
      for (let n = 0; n < 3 && got !== false; n++) {
        // A trial that breaks says nothing of the case: it was not played.
        const r = await live(c, n).catch(() => null);
        await after();
        got = r ?? got;
      }
    const why =
      got === null
        ? tr('n’a pas pu être joué', 'could not be played')
        : got === c.refused
          ? ''
          : got
            ? tr('l’application le refuse', 'the application refuses it')
            : tr('l’application l’accepte', 'the application accepts it');
    out.push({ said: c.said, ok: !why && !c.gap, ...(why || c.gap ? { why: why || c.gap } : {}) });
  }
  return out;
}

/** Who asks, rather than what is asked for. */
export const PERSON = /membre|personne|client|adherent|emprunteur|demandeur|participant|employe|locataire|patient|member|person|customer|user/;
const STARTS = /\b(?:debut|start|begin|depart|sortie|pret|emprunt|loan|departure)/;
const ENDS = /\b(?:fin|end|retour|return)\b/;
export const LIMITS = /budget|plafond|limit|maxi?\b|maximum|stock|capacit|dispon|availab|restant|remaining|quantit|places|seats/;
/**
 * Situations that the fields alone make possible, whatever the rules say: an end before its start, two lines that cross on the
 * same thing, one just after the other, an amount over the one it depends on. A small model does not think of them by itself;
 * it can say what must happen. `sure`: what no trade does otherwise (a start named so comes before its end), said by the code.
 */
export function situations(sheet) {
  const out = [];
  const tableOf = (key) => sheet.tables.find((t) => t.key === key);
  const plain = (f) =>
    f.type === 'choice' ? f.choices[0] : ['number', 'money'].includes(f.type) ? Math.min(f.max ?? 1, Math.max(f.min ?? 1, 1)) : f.type === 'date' ? 1 : f.type === 'time' ? '09:00' : f.type === 'yesno' ? false : `${f.label} A`;
  const row = (t, more = {}) => ({ ...Object.fromEntries(t.fields.filter((f) => f.type !== 'link' && (f.required || f.type === 'choice')).map((f) => [f.key, plain(f)])), ...more });
  for (const t of sheet.tables) {
    // The thing first, the person after: a room is what cannot be given twice.
    const links = t.fields.filter((f) => f.type === 'link' && f.to !== t.key).sort((a, b) => Number(PERSON.test(fold(a.label))) - Number(PERSON.test(fold(b.label))));
    // What it depends on, and what that depends on in its turn.
    const others = {};
    const parent = (key, deep = 0) => {
      if (others[key] || deep > 3) return;
      const p = tableOf(key);
      const up = p.fields.filter((f) => f.type === 'link' && f.to !== key);
      const one = { ...row(p), ...Object.fromEntries(up.map((f) => [f.key, 1])) };
      // Two of them: the same room asked for by two people is not the same as one person asking twice.
      others[key] = [{ id: 1, ...one }, { id: 2, ...one, ...Object.fromEntries(Object.entries(one).filter(([, v]) => typeof v === 'string' && v.endsWith(' A')).map(([k, v]) => [k, v.replace(/A$/, 'B')])) }];
      for (const f of up) parent(f.to, deep + 1);
    };
    for (const f of links) parent(f.to);
    const base = row(t, Object.fromEntries(links.map((f) => [f.key, 1])));
    const add = (said, more, before = [], sure = undefined) =>
      out.push({ ...(sure === undefined ? {} : { sure }),  said: `${t.one}${tr(' : ', ': ')}${said}`.slice(0, 160), table: t.key, record: { ...base, ...more }, others: { ...structuredClone(others), ...(before.length ? { [t.key]: before.map((b, i) => ({ id: i + 1, ...base, ...b })) } : {}) } });
    const pair = (type) => {
      const [a, b] = t.fields.filter((f) => f.type === type);
      if (!b) return a ? [a] : [];
      return ENDS.test(fold(a.label)) && STARTS.test(fold(b.label)) ? [b, a] : [a, b];
    };
    const named = ([a, b]) => STARTS.test(fold(a.label)) && ENDS.test(fold(b.label));
    const [days, hours] = [pair('date'), pair('time')];
    const two = hours.length === 2 ? hours : days.length === 2 ? days : null;
    if (two) {
      const [from, to] = two;
      const at = two === hours ? (n) => `${String(10 + n).padStart(2, '0')}:00` : (n) => 1 + n;
      // The same day everywhere: only the hours tell the lines apart.
      const day = two === hours ? Object.fromEntries(days.map((f) => [f.key, 1])) : {};
      const span = (a, b) => ({ ...day, [from.key]: at(a), [to.key]: at(b) });
      const q = (f) => tr(`« ${f.label} »`, `“${f.label}”`);
      add(tr(`${q(to)} après ${q(from)}`, `${q(to)} after ${q(from)}`), span(0, 2), [], named(two) ? false : undefined);
      add(tr(`${q(to)} avant ${q(from)}`, `${q(to)} before ${q(from)}`), span(2, 0), [], named(two) ? true : undefined);
      if (two === hours && days.length === 2) add(tr(`${q(days[1])} avant ${q(days[0])}`, `${q(days[1])} before ${q(days[0])}`), { ...span(0, 2), [days[0].key]: 3, [days[1].key]: 1 }, [], named(days) ? true : undefined);
      for (const [n, l] of links.slice(0, 2).entries()) {
        const on = l.label.toLowerCase();
        // Everything else differs: only this one is shared.
        const apart = Object.fromEntries(links.filter((x) => x !== l).map((x) => [x.key, 2]));
        add(tr(`même ${on}, en partie au même moment qu’une autre`, `same ${on}, partly at the same time as another one`), { ...span(1, 3), ...apart }, [span(0, 2)]);
        if (n === 0) add(tr(`même ${on}, bien après une autre`, `same ${on}, well after another one`), span(5, 7), [span(0, 2)]);
      }
    }
    // An amount beside the one of what it depends on: a budget, a stock, a number of places.
    const mine = t.fields.find((f) => f.type === 'money') || t.fields.find((f) => f.type === 'number');
    // Below zero: a refund for some trades, a mistake for most. Somebody has to say it.
    const paid = t.fields.find((f) => f.type === 'money' && !(f.min >= 0));
    if (paid) out.push({ said: `${t.one}${tr(' : ', ': ')}${tr(`« ${paid.label} » en dessous de zéro`, `“${paid.label}” below zero`)}`.slice(0, 160), table: t.key, record: { ...base, [paid.key]: -20 }, others: structuredClone(others) });
    for (const l of links) {
      const p = tableOf(l.to);
      const limit = mine && p.fields.find((f) => f.type === mine.type && LIMITS.test(fold(f.label)));
      if (!limit) continue;
      const cap = { ...others, [p.key]: others[p.key].map((x) => ({ ...x, [limit.key]: 100 })) };
      const words = [mine.label, `${limit.label} (${p.one})`];
      out.push({ sure: false, said: `${t.one}${tr(' : ', ': ')}${tr(`« ${words[0]} » en dessous de « ${words[1]} »`, `“${words[0]}” under “${words[1]}”`)}`.slice(0, 160), table: t.key, record: { ...base, [mine.key]: 40 }, others: structuredClone(cap) });
      out.push({ said: `${t.one}${tr(' : ', ': ')}${tr(`« ${words[0]} » au-dessus de « ${words[1]} »`, `“${words[0]}” over “${words[1]}”`)}`.slice(0, 160), table: t.key, record: { ...base, [mine.key]: 140 }, others: structuredClone(cap) });
      // Each one fits, the two together do not: a limit is a sum.
      out.push({ said: `${t.one}${tr(' : ', ': ')}${tr(`deux fois, et ensemble au-dessus de « ${words[1]} »`, `twice, and together over “${words[1]}”`)}`.slice(0, 160), table: t.key, record: { ...base, [mine.key]: 60 }, others: { ...structuredClone(cap), [t.key]: [{ id: 1, ...base, [mine.key]: 60 }] } });
      break;
    }
  }
  return out;
}

const CROSSES = /chevauch|en meme temps|au meme moment|deja (?:occupe|reserve|prise?|loue|prete)|overlap|same time|already (?:booked|taken|occupied|reserved)/;
/**
 * A case written by a model whose words say that two lines cross, while its dates and hours say that they do not, is wrong by
 * itself: the code sees it, no opinion is needed.
 */
function honest(c, sheet) {
  if (!c.refused || c.cannot || !CROSSES.test(fold(c.said))) return true;
  const t = sheet.tables.find((x) => x.key === c.table);
  const [days, hours] = ['date', 'time'].map((k) => t.fields.filter((f) => f.type === k).slice(0, 2).map((f) => f.key));
  if (days.length + hours.length < 2 || (days.length < 2 && hours.length < 2)) return true;
  const span = (r) => {
    const at = (i) => `${String(1000 + (r[days[Math.min(i, days.length - 1)]] ?? 0))} ${hours.length > 1 ? (r[hours[i]] ?? '') : ''}`;
    return [at(0), at(1)];
  };
  const [a, b] = span(c.record);
  return (c.others[c.table] || []).some((r) => {
    const [x, y] = span(r);
    return hours.length > 1 ? a < y && x < b : a <= y && x <= b;
  });
}

/** The request and the fields, never the rules. */
const ground = (ctx, tablesText) =>
  [
    `${tr('Demande de la personne', 'Request of the person')}${tr(' : ', ': ')}${ctx.study.question}`,
    ctx.answer?.('must') && tr(`Indispensable : ${ctx.answer('must')}`, `Must have: ${ctx.answer('must')}`),
    `${tr('Tables et champs de l’application', 'Tables and fields of the application')}${tr(' :', ':')}\n${tablesText}`,
    tr(`Nous sommes le ${DAY}, il est ${NOW}.`, `Today is ${DAY}, the time is ${NOW}.`),
  ]
    .filter(Boolean)
    .join('\n\n');

/**
 * Written by one, then worked out again by another who is not told the results: only the cases both agree on are kept.
 * @param {{writer:object, reader:object, tablesText:string}} o  the same model for both when there is no team
 */
export async function askReal(ctx, sheet, { writer, reader, tablesText }) {
  const o = { sources: false, notes: false, figures: false, cite: false };
  const known = ground(ctx, tablesText);
  const given = await writer.json(
    `${known}\n\n${tr(
      `Écris 4 à ${MOST_REAL} cas réels, comme une personne du métier les vivrait en enregistrant une ligne : au moins 2 ordinaires que l’application doit accepter, et au moins 2 qu’elle doit refuser.
- Prends d’abord chaque interdit et chaque limite de la demande. Si les champs ont un début et une fin : un cas ordinaire (la fin après le début), et un cas où la fin est avant le début. Si une chose ne sert qu’à une personne à la fois : un cas où deux lignes se chevauchent en partie, et un cas juste après l’autre.
- Un cas doit être évident pour n’importe qui. Rien de douteux, et pas de champ vide.
- « record » : la ligne qu’on enregistre. « others » : les lignes déjà là, avec un « id », y compris celles vers lesquelles un lien pointe. Les noms des champs exactement comme ci-dessus ; dates AAAA-MM-JJ, heures HH:MM.
- Si la demande exige un refus que ces champs ne permettent pas de décrire (par exemple une limite, sans champ pour l’écrire), donne seulement « said », « refused » et « cannot » : ce qui manque.
Réponds seulement en JSON. Exemple de forme, pour un gîte :`,
      `Write 4 to ${MOST_REAL} real cases, as a person of the trade would live them when saving a line: at least 2 ordinary ones that the application must accept, and at least 2 that it must refuse.
- First take each ban and each limit of the request. If the fields have a start and an end: an ordinary case (the end after the start), and a case where the end is before the start. If a thing serves one person at a time: a case where two lines partly overlap, and a case just after the other.
- A case must be obvious to anyone. Nothing doubtful, and no empty field.
- “record”: the line being saved. “others”: the lines already there, with an “id”, including those a link points to. The names of the fields exactly as above; dates YYYY-MM-DD, times HH:MM.
- If the request demands a refusal that these fields cannot describe (for example a limit, without a field to write it), give only “said”, “refused” and “cannot”: what is missing.
Answer only in JSON. Example of the form, for an inn:`
    )}\n${JSON.stringify({
      cases: [
        {
          said: tr('Deux voyageurs dans la même chambre, une nuit en commun', 'Two guests in the same room, one night in common'),
          table: tr('reservations', 'bookings'),
          record: { [tr('chambre', 'room')]: 1, [tr('arrivee', 'arrival')]: '2026-06-17', [tr('depart', 'departure')]: '2026-06-20' },
          others: { [tr('chambres', 'rooms')]: [{ id: 1 }], [tr('reservations', 'bookings')]: [{ id: 1, [tr('chambre', 'room')]: 1, [tr('arrivee', 'arrival')]: '2026-06-15', [tr('depart', 'departure')]: '2026-06-18' }] },
          refused: true,
        },
      ],
    })}`,
    (v) => (list(v?.cases).length ? v.cases : null),
    { ...o, maxTokens: 3000 }
  );
  const names = namesOf(sheet.tables, sheet.computed);
  const cases = list(given)
    .map((x) => cleanReal(x, names))
    .filter(Boolean)
    .filter((c) => honest(c, sheet))
    .slice(0, MOST_REAL);
  /** What must happen, situation by situation, by someone who is given no result. */
  const judge = async (who, l, compared) => {
    if (!l.length) return [];
    const shown = l.map((c, i) => {
      if (c.cannot) return `${i + 1}. ${c.said}`;
      const [x] = dated([{ record: c.record, others: c.others }], 'rules', asPart(c), names);
      // What the code compared is said in words: a small model reads that far better than two dates.
      return `${i + 1}. ${i < compared ? `${c.said}. ` : ''}${JSON.stringify({ [tr('enregistrer dans', 'save in')]: c.table, [tr('ligne', 'line')]: x.record, [tr('déjà là', 'already there')]: x.others })}`;
    });
    const got = await who.json(
      `${known}\n\n${tr(
        `Pour chaque situation, dis ce qu’une bonne application de ce métier doit faire quand on enregistre cette ligne, d’après la demande et le bon sens. Beaucoup de ces lignes sont fausses exprès : cherche l’erreur de chacune (une fin avant son début, une chose prise deux fois au même moment, une limite dépassée). « pourquoi » : l’erreur en 10 mots au plus, ou « aucune ». « dit » : "refuser" si c’est une erreur évidente ou un interdit de la demande, "accepter" si aucune erreur, "pas sûr" si la demande ne permet pas de le dire. Ne tiens pas compte des noms inventés.\n${shown.join('\n')}\nRéponds seulement en JSON, une clé par numéro :`,
        `For each situation, say what a good application of this trade must do when this line is saved, from the request and common sense. Many of these lines are wrong on purpose: look for the mistake of each (an end before its start, a thing taken twice at the same time, a limit exceeded). “why”: the mistake in 10 words at most, or “none”. “says”: "refuse" if it is an obvious mistake or a ban of the request, "accept" if there is no mistake, "not sure" if the request does not allow to say. Do not mind invented names.\n${shown.join('\n')}\nAnswer only in JSON, one key for each number:`
      )} ${tr('{"1":{"pourquoi":"…","dit":"…"}}', '{"1":{"why":"…","says":"…"}}')}`,
      (v) => (v && typeof v === 'object' && Object.keys(v).some((k) => /^\d+$/.test(k)) ? v : null),
      { ...o, maxTokens: 2500 }
    );
    return l.map((_c, i) => {
      const x = got?.[i + 1];
      const said = String(x?.dit ?? x?.says ?? (typeof x === 'string' ? x : '')).trim();
      return /^refus/i.test(said) ? true : /^accept/i.test(said) ? false : null;
    });
  };
  const made = situations(sheet)
    .map((x) => {
      const c = cleanReal({ ...x, refused: Boolean(x.sure) }, names);
      return c && { c, sure: x.sure };
    })
    .filter(Boolean)
    .slice(0, 18);
  const sure = made.filter((x) => x.sure !== undefined).map((x) => x.c);
  const own = made.filter((x) => x.sure === undefined).map((x) => x.c);
  const all = [...own, ...cases];
  // One voice for each model of the team: a case is kept when nobody sees it otherwise. Who builds can only say no.
  const voices = [reader, writer, ctx].filter((x, i, l) => l.findIndex((y) => y.model === x.model) === i);
  const said = [];
  for (const x of voices) said.push(await judge(x, all, own.length));
  const agree = all.flatMap((c, i) => {
    const wanted = i < own.length ? said[0][i] : c.refused;
    return wanted !== null && said.every((v) => v[i] === wanted) ? [{ ...c, refused: wanted }] : [];
  });
  const kept = [...sure, ...agree];
  if (writer !== ctx || reader !== ctx)
    reader.say?.(tr(`J’ai relu les cas réels à part : ${kept.length} gardé(s) sur ${all.length + sure.length}.`, `I read the real cases again apart: ${kept.length} of ${all.length + sure.length} kept.`));
  // What must be refused first: that is where a wrong sheet shows. An ordinary case is always kept beside.
  const [no, yes] = [kept.filter((c) => c.refused), kept.filter((c) => !c.refused)];
  return [...no.slice(0, MOST_REAL - Math.min(4, yes.length)), ...yes].slice(0, MOST_REAL);
}
