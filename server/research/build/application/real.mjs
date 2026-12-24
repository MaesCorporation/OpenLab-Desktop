// Real cases: what the application must accept and what it must refuse, written from the request and the fields alone, by someone
// who is never shown the rules. An example made from a rule can only say that the rule is followed, never that it is the right
// one: “the start comes after the end” had its examples, and they all passed. A case that disagrees with the sheet, or with the
// application, is shown to the person. Nothing is corrected because of it, and the application is not complete.
import { tr } from '../../../i18n.mjs';
import { say } from '../json.mjs';
import { agrees, caseWords, cleanCase, DAY, NOW } from './cases.mjs';
import { namesOf } from './forms.mjs';

export const MOST_REAL = 8;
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
 * A rule that refuses something ordinary is wrong: it is not counted among those that protect from the rest.
 */
export function realOf(given, sheet) {
  const names = namesOf(sheet.tables, sheet.computed);
  const all = list(given)
    .map((x) => {
      const clean = cleanReal(x, names);
      // It could be written before the person changed the fields.
      return clean || (x?.words && say(x.said, 160) ? { said: say(x.said, 160), refused: Boolean(x.refused), cannot: tr('les champs ont changé depuis', 'the fields have changed since') } : null);
    })
    .filter(Boolean)
    .slice(0, MOST_REAL);
  const rules = (c) => sheet.rules.filter((r) => r.table === c.table);
  const stops = (r, c) => r.form && !agrees('rules', r, names, { record: c.record, others: c.others, refused: false });
  const wrong = new Set(all.filter((c) => !c.cannot && !c.refused).flatMap((c) => rules(c).filter((r) => stops(r, c))));
  return all.map((c) => {
    if (c.cannot) return { ...c, gap: tr(`la fiche ne permet pas de le dire : ${c.cannot}`, `the sheet has no way to say it: ${c.cannot}`) };
    const by = rules(c).find((r) => stops(r, c) && (!c.refused || !wrong.has(r)));
    const never = beyond(names.tableOf(c.table), c.record);
    const gap = c.refused
      ? !by && !never && rules(c).every((r) => r.form) && tr('rien sur la fiche ne le refuse', 'nothing on the sheet refuses it')
      : by
        ? tr(`« ${by.label} » le refuse`, `“${by.label}” refuses it`)
        : never && tr('un champ le refuse', 'a field refuses it');
    return { ...c, words: caseWords('rules', asPart(c), names, c), ...(gap ? { gap } : {}) };
  });
}

/** For a person: “Booking a free room: to be accepted. On the sheet: …”. */
export const realText = (c) =>
  `${c.said}${tr(' : ', ': ')}${c.refused ? tr('à refuser', 'to be refused') : tr('à accepter', 'to be accepted')}${c.gap ? tr(`. Écart : ${c.gap}`, `. Gap: ${c.gap}`) : ''}`;

/** What is wrong once the application was tried. `real`: undefined for a sheet made before the cases existed. @returns {string[]} */
export function realMissing(sheet, played) {
  if (!sheet.real) return [];
  if (!sheet.real.length) return [tr('aucun cas réel n’a pu être écrit : essayez vous-même ce qu’elle doit accepter et refuser', 'no real case could be written: try by yourself what it must accept and refuse')];
  return sheet.real.flatMap((c) => {
    const p = played?.find((x) => x.said === c.said);
    if (p?.ok) return [];
    const why = c.gap || p?.why || tr('n’a pas pu être joué', 'could not be played');
    return [tr(`cas réel « ${c.said} » (${c.refused ? 'à refuser' : 'à accepter'}) : ${why}`, `real case “${c.said}” (${c.refused ? 'to be refused' : 'to be accepted'}): ${why}`)];
  });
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
    .slice(0, MOST_REAL);
  if (!cases.length) return [];
  const shown = cases.map((c, i) => `${i + 1}. ${c.cannot ? c.said : caseWords('rules', asPart(c), names, c).replace(/ → [^→]*$/, '')}`);
  const second = await reader.json(
    `${known}\n\n${tr(
      `Pour chaque situation, dis ce qu’une bonne application de ce métier doit faire quand on enregistre cette ligne, d’après la demande et le bon sens : true si elle doit la refuser, false si elle doit l’accepter, null si on ne peut pas en être sûr. Compare les dates et les heures une par une.\n${shown.join('\n')}\nRéponds seulement en JSON :`,
      `For each situation, say what a good application of this trade must do when this line is saved, from the request and common sense: true if it must refuse it, false if it must accept it, null if one cannot be sure. Compare the dates and the times one by one.\n${shown.join('\n')}\nAnswer only in JSON:`
    )} {"refused":[true,false]}`,
    (v) => (Array.isArray(v?.refused) ? v.refused : null),
    { ...o, maxTokens: 800 }
  );
  const kept = cases.filter((c, i) => second?.[i] === c.refused);
  if (writer !== ctx || reader !== ctx)
    reader.say?.(tr(`J’ai relu les cas réels à part : ${kept.length} gardé(s) sur ${cases.length}.`, `I read the real cases again apart: ${kept.length} of ${cases.length} kept.`));
  return kept;
}
