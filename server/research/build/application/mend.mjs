// A gap with a real case, or a wish said in one sentence, once the person asked for it. The one who corrects reads this case,
// the part of the sheet that it speaks of and the files concerned; it never changes a case. Everything is then tried again,
// and what worked before must still work: otherwise the version before is put back, and it is said.
import { tr } from '../../../i18n.mjs';
import { askReal, realText } from './real.mjs';
import { by, patched, settleJudges, tablesText } from './sheet.mjs';

/** How many times a gap is corrected before the version in use is kept as it is. */
export const TURNS = 3;

/** One try on the sheet. @returns {Promise<{sheet?:object, why?:string}>} */
export async function mendSheet(ctx, sheet, c, before = '') {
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
