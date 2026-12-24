// The proof of an application whose inside nobody knows. Its map says where things are; OpenLab writes there, with values it
// chose, and looks at what is really kept, refused, worked out and found again after a restart. Half of the examples are never
// shown to the model: when one of them fails, only its line of the sheet is named.
import crypto from 'node:crypto';
import { tr } from '../../../i18n.mjs';
import { agrees, casesOf, dated } from './cases.mjs';
import { namesOf } from './forms.mjs';
import { sameAs, visitor } from './map.mjs';
import { playReal } from './real.mjs';
import { none } from './template/server/forms.mjs';

export const allCases = ({ kind, part }, names) => (part.form ? casesOf(kind, part, names) : part.judges?.list) || [];
/** Those a model may read; the others are kept by OpenLab. */
export const shownCases = (cases) => cases.slice(0, Math.max(2, Math.ceil(cases.length / 2)));
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const PLAIN = { values: {}, times: 1 };

/** @returns {Promise<{steps:{said:string, ok:boolean, why?:string}[], untried:string[]}>} */
export async function proveFree({ apps, name, sheet, parts, map, signal }) {
  const names = namesOf(sheet.tables, sheet.computed);
  const steps = [];
  const untried = [];
  let lived = [];
  const mark = crypto.randomBytes(5).toString('hex');
  let many = 0;
  /** What OpenLab wrote is not given away in a reason. */
  const hide = (s) => String(s).replace(new RegExp(`\\S*${mark}\\S*`, 'g'), '…').slice(0, 500);
  const step = async (said, work) => {
    signal?.throwIfAborted();
    let why = '';
    try {
      why = (await work()) || '';
    } catch (err) {
      signal?.throwIfAborted();
      why = String(err.message);
    }
    steps.push({ said, ok: !why, ...(why ? { why: hide(why) } : {}) });
    return !why;
  };
  const answer = (r) => `${r.status} ${(r.text || '').replace(/<style[^]*?<\/style>|<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 160)}`;

  let server = null;
  let data = '';
  let who = null;
  const secret = crypto.randomUUID();
  const start = async (fresh = true) => {
    await server?.stop();
    server = null;
    if (fresh) data = apps.trial(name);
    // Always ten in the morning: “now” is then the same as in the examples.
    server = await apps.serve(name, { data, signal, clock: '10:00' });
    who = visitor(server.url, map);
    if (sheet.roles.length && !(await who.account(fresh ? 'first' : 'enter', 'Essai', secret))) throw new Error(tr('impossible d’entrer avec un compte', 'cannot come in with an account'));
  };
  let made = [];
  const clear = async () => {
    let left = false;
    for (const [key, id] of made.reverse()) {
      await who.remove(names.tableOf(key), id);
      left ||= (await who.lines(names.tableOf(key))).ids?.includes(id) ?? true;
    }
    made = [];
    if (left) await start();
  };
  const filler = (f, n) =>
    f.type === 'choice'
      ? f.choices[n % f.choices.length]
      : ['number', 'money'].includes(f.type)
        ? Math.min(f.max ?? Infinity, Math.max(f.min ?? 1, 1 + (n % 4)))
        : f.type === 'date'
          ? [0, -30, 30, 7][n % 4]
          : f.type === 'time'
            ? ['09:00', '00:10', '23:00'][n % 3]
            : f.type === 'yesno'
              ? n % 2 === 1
              : `Essai ${mark} ${++many}`;

  /**
   * The lines of an example, with all that the sheet needs. null: the sheet itself leaves no way to write them.
   * `refused`: some rule of the sheet says no to the last one, whether it is the one that is tried or another.
   */
  const whole = ({ kind, part }, c, n) => {
    const rows = [];
    let next = 1000;
    const fill = (t, row) => {
      const out = { id: row.id ?? next++ };
      for (const f of t.fields) {
        if (!none(row[f.key])) out[f.key] = row[f.key];
        else if (!f.required) out[f.key] = f.type === 'yesno' ? false : null;
        else if (f.key in row && f.type !== 'yesno') return null;
        else if (f.type !== 'link') out[f.key] = filler(f, n);
        else {
          const to = names.tableOf(f.to);
          const parent = to === t ? null : fill(to, {});
          if (!parent) return null;
          rows.push({ t: to, row: parent });
          out[f.key] = parent.id;
        }
      }
      return out;
    };
    const given = Object.entries(c.others || {}).flatMap(([k, l]) => l.map((row) => ({ t: names.tableOf(k), row })));
    const own = part.table && names.tableOf(part.table);
    const before = kind === 'rules' && !none(c.record.id) && given.some((x) => x.t === own && x.row.id === c.record.id);
    for (const x of given) {
      const row = fill(x.t, x.row);
      if (!row) return null;
      rows.push({ t: x.t, row });
    }
    let me = null;
    if (c.record) {
      const saved = before && rows.find((x) => x.t === own && x.row.id === c.record.id).row;
      me = saved ? { ...saved, ...c.record } : fill(own, c.record);
      if (!me || own.fields.some((f) => f.required && none(me[f.key]) && f.type !== 'yesno')) return null;
      if (kind !== 'rules') rows.push({ t: own, row: me });
    }
    const list = sheet.order.flatMap((k) => rows.filter((x) => x.t.key === k));
    const no = (t, row, others) => sheet.rules.some((r) => r.form && r.table === t.key && !(row === me && r.label === part.label) && !agrees('rules', r, names, { record: row, others, refused: false }));
    const world = (l) => l.reduce((o, x) => ((o[x.t.key] ??= []).push(x.row), o), {});
    if (list.some((x, i) => no(x.t, { ...x.row, id: null }, world(list.slice(0, i))))) return null;
    return { rows: list, me, own, before, refused: kind === 'rules' && (c.refused || no(own, before ? me : { ...me, id: null }, world(list))) };
  };
  const real = (t, row, ids) => {
    const [x] = dated([{ record: Object.fromEntries(t.fields.map((f) => [f.key, row[f.key]])), others: {} }], 'rules', { table: t.key }, names, today());
    return Object.fromEntries(t.fields.map((f) => [f.key, f.type === 'link' && !none(row[f.key]) ? ids[`${f.to}:${row[f.key]}`] : x.record[f.key]]));
  };
  const reads = async (t, id, row) => {
    const got = await who.read(t, id);
    const wrong = got ? t.fields.find((f) => !sameAs(f, map.tables[t.key].fields[f.key], got[map.tables[t.key].fields[f.key].name], row[f.key])) : null;
    return !got ? tr(`${t.many} : la ligne écrite ne se relit pas`, `${t.many}: the line written cannot be read again`) : wrong ? tr(`${t.many} : « ${wrong.label} » n’est pas ce qui a été écrit`, `${t.many}: “${wrong.label}” is not what was written`) : '';
  };

  /** One example, really lived. @returns {Promise<string|null>} null: the sheet leaves no way to write it */
  const live = async (one, c) => {
    const { kind, part } = one;
    let w = null;
    for (let n = 0; n < 12 && !w; n++) w = whole(one, c, n);
    if (!w) return null;
    const ids = {};
    for (const { t, row } of w.rows) {
      const r = await who.create(t, real(t, row, ids));
      if (!r.id) return r.broken || tr(`« ${t.one} » ordinaire refusé avant l’essai (${answer(r)})`, `ordinary “${t.one}” refused before the trial (${answer(r)})`);
      made.push([t.key, r.id]);
      ids[`${t.key}:${row.id}`] = r.id;
    }
    const id = w.me && ids[`${w.own.key}:${w.me.id}`];
    if (kind === 'rules') {
      const sent = real(w.own, w.me, ids);
      let r = null;
      let kept = false;
      if (w.before) {
        r = await who.change(w.own, id, sent);
        kept = !(await reads(w.own, id, sent));
      } else {
        r = await who.create(w.own, sent);
        if (r.broken) return r.broken;
        kept = Boolean(r.id);
        if (kept) made.push([w.own.key, r.id]);
      }
      if (kept === !w.refused) return '';
      return w.refused ? tr('accepté, alors que c’est refusé sur la fiche', 'accepted, and it is refused on the sheet') : tr(`refusé, alors que c’est accepté sur la fiche (${answer(r)})`, `refused, and it is accepted on the sheet (${answer(r)})`);
    }
    const [x] = dated([c], kind, part, names, today());
    const differs = (want, got) => tr(`attendu ${JSON.stringify(want)}, obtenu ${JSON.stringify(got ?? null)}`, `expected ${JSON.stringify(want)}, got ${JSON.stringify(got ?? null)}`);
    if (kind === 'indicators') {
      const got = await who.figure(part);
      return sameAs({ type: part.type }, PLAIN, got, x.expected) ? '' : differs(x.expected, got);
    }
    if (kind === 'computed') {
      const got = await who.value(part, w.own, id);
      return sameAs({ type: part.type }, { ...PLAIN, values: map.values[`${part.table}.${part.key}`].values }, got, x.expected) ? '' : differs(x.expected, got);
    }
    const was = real(w.own, w.me, ids);
    const r = await who.act(part, id, x.value);
    if (!x.expected) return (await reads(w.own, id, was)) ? tr('le bouton change la ligne, alors qu’il n’est pas possible ici', 'the button changes the line, and it is not possible here') : '';
    const now = await who.read(w.own, id);
    for (const [k, v] of Object.entries(x.expected)) {
      const f = names.find(w.own, k);
      const [first, field] = k.split('.');
      const t = field ? names.tableOf(w.own.fields.find((y) => y.key === first).to) : w.own;
      const m = map.tables[t.key].fields[field || first];
      const got = (field ? await who.read(t, was[first]) : now)?.[m.name];
      if (!sameAs(f.field, m, got, v)) {
        // Another rule of the sheet may say no to what the button writes: OpenLab knows it, and it is then right.
        const next = { ...w.me, ...Object.fromEntries(Object.entries(c.expected).filter(([y]) => !y.includes('.'))) };
        const world = w.rows.filter((y) => y.row !== w.me).reduce((o, y) => ((o[y.t.key] ??= []).push(y.row), o), {});
        if (r.status >= 400 && sheet.rules.some((y) => y.form && y.table === part.table && !agrees('rules', y, names, { record: next, others: { ...world, [part.table]: [...(world[part.table] || []), w.me] }, refused: false }))) return '';
        return `« ${f.label} » : ${differs(v, got)} (${answer(r)})`;
      }
    }
    return '';
  };

  try {
    if (!(await step(tr('démarrer, et répondre', 'start, and answer'), () => start()))) return { steps, untried: parts.map((p) => p.part.label), real: lived };
    if (sheet.roles.length)
      await step(tr('les droits de chacun', 'the rights of each one'), async () => {
        const main = names.tableOf(sheet.main);
        if ((await visitor(server.url, map).lines(main)).ids) return tr('une personne sans compte lit les données', 'a person without an account reads the data');
        const role = sheet.roles.find((r) => r.can === 'read');
        if (!role) return '';
        await who.account('add', 'Lecture', secret, role.key);
        const guest = visitor(server.url, map);
        if (!(await guest.account('enter', 'Lecture', secret)) || !(await guest.lines(main)).ids) return tr('le second compte n’entre pas', 'the second account does not come in');
        const w = whole({ kind: 'computed', part: { table: main.key } }, { record: {}, others: {} }, 0);
        const ids = {};
        for (const { t, row } of w?.rows || []) {
          const r = await (row === w.me ? guest : who).create(t, real(t, row, ids));
          if (row === w.me) return r.id ? tr('un compte en lecture seule peut écrire', 'a read-only account can write') : '';
          ids[`${t.key}:${row.id}`] = r.id;
          made.push([t.key, r.id]);
        }
        return '';
      });
    const kept = [];
    for (const t of sheet.tables)
      await step(tr(`${t.many} : écrire, relire, changer, refuser une saisie vide, supprimer`, `${t.many}: write, read again, change, refuse an empty entry, delete`), async () => {
        let w = null;
        for (let n = 0; n < 12 && !w; n++) w = whole({ kind: 'computed', part: { table: t.key } }, { record: Object.fromEntries(t.fields.filter((f) => ['text', 'long'].includes(f.type)).map((f) => [f.key, filler(f, 0)])), others: {} }, n);
        if (!w) return tr('les règles de la fiche refusent toute ligne ordinaire', 'the rules of the sheet refuse every ordinary line');
        const ids = {};
        let sent = null;
        for (const x of w.rows) {
          sent = real(x.t, x.row, ids);
          const r = await who.create(x.t, sent);
          if (!r.id) return r.broken || tr(`« ${x.t.one} » n’est pas gardé (${answer(r)})`, `“${x.t.one}” is not kept (${answer(r)})`);
          ids[`${x.t.key}:${x.row.id}`] = r.id;
          made.push([x.t.key, r.id]);
        }
        const id = ids[`${t.key}:${w.me.id}`];
        const why = await reads(t, id, sent);
        if (why) return why;
        const f = t.fields.find((x) => x.type === 'text');
        if (f) {
          sent = { ...sent, [f.key]: `Changé ${mark}` };
          await who.change(t, id, sent);
          if (await reads(t, id, sent)) return tr('le changement n’est pas gardé', 'the change is not kept');
        }
        if (t.fields.some((x) => x.required && x.type !== 'yesno') && (await who.create(t, Object.fromEntries(t.fields.map((x) => [x.key, null])))).id) return tr('une saisie vide est acceptée', 'an empty entry is accepted');
        await who.remove(t, id);
        if ((await who.lines(t)).ids?.includes(id)) return tr('la ligne supprimée est toujours là', 'the deleted line is still there');
        return '';
      });
    await clear();
    for (const one of parts) {
      const cases = allCases(one, names);
      const open = shownCases(cases).length;
      let tried = 0;
      let failed = '';
      for (const [i, c] of cases.entries()) {
        let got = '';
        try {
          got = await live(one, c);
        } catch (err) {
          signal?.throwIfAborted();
          got = err.message;
        }
        await clear();
        if (got === null) continue;
        tried++;
        if (got) {
          failed = i < open ? `${got}. ${JSON.stringify(dated([c], one.kind, one.part, names, today())[0]).slice(0, 400)}` : tr('un exemple gardé par OpenLab échoue : la phrase de la fiche n’est pas suivie jusqu’au bout, vérifiez ses limites', 'an example kept by OpenLab fails: the sentence of the sheet is not followed to the end, check its limits');
          break;
        }
      }
      if (tried) await step(`« ${one.part.label} »`, () => failed);
      else untried.push(one.part.label);
    }
    lived = await playReal(
      sheet,
      async (c, turn) => {
        let w = null;
        for (let n = turn * 4; n < turn * 4 + 4 && !w; n++) w = whole({ kind: 'rules', part: { table: c.table, label: '' } }, c, n);
        if (!w) return null;
        const ids = {};
        for (const { t, row } of w.rows) {
          const r = await who.create(t, real(t, row, ids));
          if (!r.id) return null;
          made.push([t.key, r.id]);
          ids[`${t.key}:${row.id}`] = r.id;
        }
        const r = await who.create(w.own, real(w.own, w.me, ids));
        if (r.broken) return null;
        if (r.id) made.push([w.own.key, r.id]);
        return !r.id;
      },
      clear
    );
    await step(tr('arrêter, relancer, et retrouver les données de chaque liste', 'stop, start again, and find the data of each list'), async () => {
      const ids = {};
      for (const key of sheet.order) {
        const t = names.tableOf(key);
        let w = null;
        for (let n = 0; n < 12 && !w; n++) w = whole({ kind: 'computed', part: { table: key } }, { record: {}, others: {} }, n);
        for (const x of w?.rows || []) {
          // The numbers of one line are not those of the next one.
          const local = `${key}/`;
          const sent = real(x.t, x.row, Object.fromEntries(Object.entries(ids).filter(([k]) => k.startsWith(local)).map(([k, v]) => [k.slice(local.length), v])));
          const r = await who.create(x.t, sent);
          if (!r.id) continue;
          ids[`${local}${x.t.key}:${x.row.id}`] = r.id;
          kept.push([x.t, r.id, sent]);
        }
        if (!kept.some(([y]) => y === t)) return tr(`rien n’a pu être écrit dans « ${t.many} »`, `nothing could be written in “${t.many}”`);
      }
      await start(false);
      for (const [t, id, sent] of kept) if (await reads(t, id, sent)) return tr(`données perdues dans « ${t.many} »`, `data lost in “${t.many}”`);
      return '';
    });
  } finally {
    await server?.stop().catch(() => {});
  }
  return { steps, untried, real: lived };
}
