// The same proof for every application, whoever wrote it: OpenLab speaks to its real server, in the box, with its own examples.
// What the application says of itself, or what its own tests say, counts for nothing here.
import crypto from 'node:crypto';
import { tr } from '../../../i18n.mjs';
import { casesOf, dated } from './cases.mjs';
import { namesOf } from './forms.mjs';
import { playReal } from './real.mjs';

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const near = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 0.01 : typeof b === 'string' && typeof a === 'string' ? a.replace(/\s+/g, '') === b.replace(/\s+/g, '') : (a ?? null) === (b ?? null) || (b === false && !a));

/** One person who asks the server. */
function visitor(url) {
  let cookie = '';
  return async (method, at, body) => {
    const r = await fetch(`${url}api/${at}`, { method, headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: r.status, json: await r.json().catch(() => ({})) };
  };
}

/** @returns {Promise<{steps:{said:string, ok:boolean, why?:string}[], untried:string[]}>} */
const later = (v) =>
  typeof v === 'number' ? v + 1 : /^\d{4}-\d\d-\d\d$/.test(v) ? new Date(Date.parse(v) + 86_400_000).toISOString().slice(0, 10) : /^\d\d:\d\d$/.test(v) ? `${String(Math.min(23, Number(v.slice(0, 2)) + 1)).padStart(2, '0')}:59` : v;
/** The values chosen by OpenLab itself follow the order the sheet asks for: a right refusal is not a fault of the application. */
export function inOrder(body, row, rules, table) {
  const forms = (rules || []).filter((r) => r.table === table && r.form?.kind === 'order').map((r) => r.form);
  for (let n = 0; n < forms.length; n++)
    for (const f of forms) {
      if (f.nextTime) {
        // The same day is enough, as long as the hour comes after; what the case gives itself is left alone.
        const [a, b, h1, h2] = [body[f.first], body[f.next], body[f.firstTime], body[f.nextTime]];
        if ([a, b, h1, h2].some((v) => typeof v !== 'string') || `${b}T${h2}` > `${a}T${h1}`) continue;
        if (row[f.next] === undefined) body[f.next] = later(a);
        else if (row[f.nextTime] === undefined && b === a) body[f.nextTime] = later(h1);
        continue;
      }
      if (row[f.next] !== undefined || typeof body[f.first] !== typeof body[f.next] || body[f.first] === undefined) continue;
      if (body[f.next] <= body[f.first]) body[f.next] = later(body[f.first]);
    }
}

export async function prove({ apps, name, sheet, parts, signal, onStep = () => {} }) {
  const names = namesOf(sheet.tables, sheet.computed);
  const steps = [];
  const untried = [];
  let real = [];
  const step = async (said, work) => {
    signal?.throwIfAborted();
    let why = '';
    try {
      why = (await work()) || '';
    } catch (err) {
      signal?.throwIfAborted();
      why = String(err.message).slice(0, 300);
    }
    const one = { said, ok: !why, ...(why ? { why } : {}) };
    steps.push(one);
    onStep(one);
    return one.ok;
  };
  let data = apps.trial(name);
  let server = null;
  let ask = null;
  const password = crypto.randomUUID();
  const enter = async (fresh) => {
    ask = visitor(server.url);
    if (!sheet.roles.length) return;
    const r = await ask('POST', fresh ? 'first' : 'sign-in', { name: 'Essai', password });
    if (r.status !== 200) throw new Error(tr(`impossible d’entrer (${r.status})`, `cannot come in (${r.status})`));
  };
  const start = async (fresh = true) => {
    if (fresh) data = apps.trial(name);
    server = await apps.serve(name, { data, signal });
    await enter(fresh);
  };
  const filler = (f, n) =>
    f.type === 'choice' ? f.choices[n % f.choices.length] : f.type === 'number' || f.type === 'money' ? Math.min(f.max ?? Infinity, Math.max(f.min ?? 1, 1)) : f.type === 'date' ? new Date(Date.parse(today()) + [0, -30, 30][n % 3] * 86_400_000).toISOString().slice(0, 10) : f.type === 'time' ? ['09:00', '00:10', '23:00'][n % 3] : f.type === 'yesno' ? false : `Essai ${n + 1}`;
  let made = [];
  /** A line, with what it cannot do without. @returns {Promise<{id?:number, status:number, json:object, hard?:boolean}>} */
  const add = async (key, row, n = 0) => {
    const t = names.tableOf(key);
    const body = {};
    for (const f of t.fields) {
      if (row[f.key] !== undefined && row[f.key] !== null) body[f.key] = row[f.key];
      else if (f.required && f.key in row) return { status: 0, json: {} };
      else if (f.required) body[f.key] = f.type === 'link' ? (await add(f.to, {}, n)).id : filler(f, n);
    }
    inOrder(body, row, sheet.rules, key);
    const r = await ask('POST', `records/${key}`, body);
    const id = r.json.record?.id;
    if (id) made.push([key, id]);
    return { ...r, id, body };
  };
  const clear = async () => {
    let left = false;
    for (const [key, id] of made.reverse()) left = (await ask('DELETE', `records/${key}/${id}`)).status !== 200 || left;
    made = [];
    if (!left) return;
    await server.stop();
    await start();
  };

  /** One example, really lived. @returns {Promise<string|null>} '' as expected, a reason, or null when it could not be set up */
  const live = async ({ kind, part }, c, n) => {
    const ids = {};
    const own = part.table;
    const link = (key, row) => Object.fromEntries(Object.entries(row).filter(([k]) => k !== 'id').map(([k, v]) => [k, names.tableOf(key).fields.find((f) => f.key === k)?.type === 'link' && v !== null ? (ids[`${names.tableOf(key).fields.find((f) => f.key === k).to}:${v}`] ?? undefined) : v]));
    const before = kind === 'rules' && c.record.id !== undefined && c.record.id !== null && (c.others[own] || []).some((r) => r.id === c.record.id);
    const rows = Object.entries(c.others).flatMap(([key, l]) => l.map((row) => ({ key, row })));
    if (kind === 'computed' || kind === 'actions') rows.push({ key: own, row: c.record, me: true });
    let me = null;
    for (const key of sheet.order)
      for (const x of rows.filter((r) => r.key === key)) {
        const r = await add(key, link(key, x.row), n);
        if (!r.id) return null;
        ids[`${key}:${x.row.id}`] = r.id;
        if (x.me) me = r.id;
      }
    if (kind === 'rules') {
      const label = part.label;
      const sent = link(own, c.record);
      const at = before && ids[`${own}:${c.record.id}`];
      const r = before ? await ask('PUT', `records/${own}/${at}`, { ...Object.fromEntries(names.tableOf(own).fields.map((f) => [f.key, null])), ...(await ask('GET', `records/${own}/${at}`)).json.record, ...Object.fromEntries(Object.entries(sent).filter(([, v]) => v !== undefined)) }) : await add(own, sent, n);
      if (!r.status) return null;
      const said = [r.json.rules || []].flat().includes(label);
      if (c.refused) return said && r.status === 422 ? '' : r.status === 422 && r.json.rules?.length ? null : r.status === 422 && !r.json.rules && !r.json.fields ? tr('refusé sans dire par quelle règle', 'refused without saying by which rule') : r.status === 422 ? null : tr('accepté, alors que c’est refusé sur la fiche', 'accepted, and it is refused on the sheet');
      return r.status < 300 ? '' : said ? tr('refusé, alors que c’est accepté sur la fiche', 'refused, and it is accepted on the sheet') : null;
    }
    if (kind === 'indicators') {
      const r = await ask('GET', 'home');
      const got = r.json.figures?.find((x) => x.label === part.label);
      return !got ? tr('ce chiffre manque à l’accueil', 'this figure is missing on the first screen') : near(got.value, c.expected) ? '' : tr(`attendu ${c.expected}, obtenu ${got.value}`, `expected ${c.expected}, got ${got.value}`);
    }
    const { record } = (await ask('GET', `records/${own}/${me}`)).json;
    if (kind === 'computed') return near(record?._computed?.[part.key], c.expected) ? '' : tr(`attendu ${JSON.stringify(c.expected)}, obtenu ${JSON.stringify(record?._computed?.[part.key] ?? null)}`, `expected ${JSON.stringify(c.expected)}, got ${JSON.stringify(record?._computed?.[part.key] ?? null)}`);
    const offered = (record?._actions || []).some((x) => x.key === part.key);
    if (!c.expected) return offered ? tr('le bouton est proposé, alors qu’il ne doit pas l’être', 'the button is offered, and it must not be') : '';
    if (!offered) return tr('le bouton n’est pas proposé', 'the button is not offered');
    const r = await ask('POST', `records/${own}/${me}/actions/${part.key}`, c.value === undefined ? {} : { value: c.value });
    if (r.status !== 200) return r.json.rules?.length ? null : tr(`le bouton échoue (${r.status})`, `the button fails (${r.status})`);
    const now = (await ask('GET', `records/${own}/${me}`)).json.record;
    for (const [k, v] of Object.entries(c.expected)) {
      const [first, field] = k.split('.');
      const got = field ? (await ask('GET', `records/${names.tableOf(own).fields.find((f) => f.key === first).to}/${now[first]}`)).json.record?.[field] : now[k];
      if (!near(got, v)) return tr(`« ${k} » : attendu ${JSON.stringify(v)}, obtenu ${JSON.stringify(got ?? null)}`, `“${k}”: expected ${JSON.stringify(v)}, got ${JSON.stringify(got ?? null)}`);
    }
    return '';
  };

  try {
    if (!(await step(tr('démarrer, et répondre', 'start, and answer'), () => start()))) return { steps, untried, real };
    if (sheet.roles.length)
      await step(tr('les droits de chacun', 'the rights of each one'), async () => {
        if ((await visitor(server.url)('GET', `records/${sheet.main}`)).status !== 401) return tr('une personne sans compte lit les données', 'a person without an account reads the data');
        const reads = sheet.roles.find((r) => r.can === 'read');
        if (!reads) return '';
        await ask('POST', 'people', { name: 'Lecture', password, role: reads.key });
        const guest = visitor(server.url);
        if ((await guest('POST', 'sign-in', { name: 'Lecture', password })).status !== 200) return tr('le second compte n’entre pas', 'the second account does not come in');
        return (await guest('POST', `records/${sheet.main}`, {})).status === 403 ? '' : tr('un compte en lecture seule peut écrire', 'a read-only account can write');
      });
    await step(tr('écrire, lire, changer, refuser une saisie vide, supprimer', 'write, read, change, refuse an empty entry, delete'), async () => {
      for (const t of sheet.tables) {
        let r = null;
        for (let n = 0; n < 3 && !r?.id; n++) r = await add(t.key, {}, n);
        if (!r.id) return `${t.many}: ${r.status} ${JSON.stringify(r.json).slice(0, 200)}`;
        const read = await ask('GET', `records/${t.key}/${r.id}`);
        if (!Object.entries(r.body).every(([k, v]) => near(read.json.record?.[k], v))) return tr(`${t.many} : ce qui est lu n’est pas ce qui a été écrit`, `${t.many}: what is read is not what was written`);
        if (!((await ask('GET', `records/${t.key}`)).json.total >= 1)) return tr(`${t.many} : la liste est vide`, `${t.many}: the list is empty`);
        const words = t.fields.find((f) => f.type === 'text');
        if (words) {
          await ask('PUT', `records/${t.key}/${r.id}`, { ...r.body, [words.key]: 'Changé' });
          if ((await ask('GET', `records/${t.key}/${r.id}`)).json.record?.[words.key] !== 'Changé') return tr(`${t.many} : le changement n’est pas gardé`, `${t.many}: the change is not kept`);
        }
        if (t.fields.some((f) => f.required) && (await ask('POST', `records/${t.key}`, {})).status !== 422) return tr(`${t.many} : une saisie vide n’est pas refusée`, `${t.many}: an empty entry is not refused`);
      }
      await clear();
      return '';
    });
    for (const one of parts) {
      const { kind, part } = one;
      const cases = part.form ? casesOf(kind, part, names) : part.judges?.list;
      let tried = 0;
      let failed = '';
      for (const c of cases && !JSON.stringify(part.form || '').includes('now') ? dated(cases, kind, part, names, today()) : []) {
        let got = null;
        for (let n = 0; n < 3 && got === null; n++) {
          got = await live(one, c, n);
          await clear();
        }
        if (got === null) continue;
        tried++;
        if (got) {
          failed = `${got}. ${JSON.stringify(c).slice(0, 400)}`;
          break;
        }
      }
      if (failed) await step(`« ${part.label} »`, () => failed);
      else if (tried) await step(`« ${part.label} »`, () => '');
      else untried.push(part.label);
    }
    real = await playReal(
      sheet,
      async (c, n) => {
        const [x] = dated([c], 'rules', { table: c.table }, names, today());
        const ids = {};
        const link = (key, row) =>
          Object.fromEntries(Object.entries(row).filter(([k]) => k !== 'id').map(([k, v]) => [k, names.tableOf(key).fields.find((f) => f.key === k)?.type === 'link' && v !== null ? ids[`${names.tableOf(key).fields.find((f) => f.key === k).to}:${v}`] : v]));
        for (const key of sheet.order)
          for (const row of x.others[key] || []) {
            const r = await add(key, link(key, row), n);
            if (!r.id) return null;
            ids[`${key}:${row.id}`] = r.id;
          }
        const r = await add(c.table, link(c.table, x.record), n);
        return r.id ? false : r.status === 422 ? true : null;
      },
      clear
    );
    await step(tr('arrêter, relancer, et retrouver les données', 'stop, start again, and find the data'), async () => {
      const key = sheet.order[0];
      let r = null;
      for (let n = 0; n < 3 && !r?.id; n++) r = await add(key, {}, n);
      if (!r.id) return tr('rien n’a pu être écrit', 'nothing could be written');
      await server.stop();
      await start(false);
      return near((await ask('GET', `records/${key}/${r.id}`)).json.record?.id, r.id) ? '' : tr('données perdues', 'data lost');
    });
  } finally {
    await server?.stop().catch(() => {});
  }
  return { steps, untried, real };
}
