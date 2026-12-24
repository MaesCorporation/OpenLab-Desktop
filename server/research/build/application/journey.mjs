// The trial of an application in a real window: somebody opens it, writes, is refused, finds, changes, deletes, comes back after
// a restart. Then every button is pressed (server/artifact/probe.mjs, the same as for a prototype), and pictures are taken.
import crypto from 'node:crypto';
import { probeScript } from '../../../artifact/probe.mjs';
import { tr } from '../../../i18n.mjs';
import { cleanTrial, trialProblems } from '../app.mjs';

export const SIZES = { computer: [1280, 800], phone: [390, 844] };
const MAX_ROWS = 3;

/** Runs in the page: nothing of this file is there, only what is written in this function. */
function hand() {
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const wait = async (what, find, ms = 8000) => {
    for (const end = Date.now() + ms; Date.now() < end; await pause(40)) {
      const v = find();
      if (v) return v;
    }
    const said = [...document.querySelectorAll('.wrong, .trouble, .said')].map((x) => x.innerText.trim()).filter(Boolean).join(' ');
    throw new Error(`${what}${said ? `: ${said}` : ''}`);
  };
  const at = (sel) => document.querySelector(sel);
  const go = async (to) => {
    window.location.hash = `/${to}`;
    await pause(80);
  };
  const set = (el, v) => {
    const proto = { TEXTAREA: HTMLTextAreaElement, SELECT: HTMLSelectElement }[el.tagName] || HTMLInputElement;
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, String(v));
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  };
  const press = async (sel) => (await wait(sel, () => at(sel) && !at(sel).disabled && at(sel))).click();
  const call = (path, method, body) =>
    fetch(`/api/${path}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) }).then((r) => r.json());
  const refusedNow = () => [...document.querySelectorAll('form .wrong')].map((x) => x.innerText.trim()).filter(Boolean);
  window.trialHand = {
    call,
    ready: () => wait('first screen', () => at('[data-screen]') && !at('main > .quiet[role=status]')),
    enter: async (name, password) => {
      set(await wait('#who', () => at('#who')), name);
      set(at('#password'), password);
      await press('[data-do=enter]');
      await wait('signed in', () => at('header nav'));
    },
    /** Sent empty: said beside each field that needs something, and nothing is written. @returns {Promise<number>} */
    empty: async (key) => {
      await go('');
      await go(`${key}/new`);
      await press('[data-do=save]');
      await pause(200);
      return window.location.hash.startsWith(`#/${key}/new`) ? refusedNow().length : 0;
    },
    /** Written in the form, as a person does. @returns {Promise<{id?:number, refused?:string}>} */
    add: async (key, values) => {
      await go('');
      await go(`${key}/new`);
      await wait('form', () => at('[data-do=save]'));
      for (const [k, v] of Object.entries(values)) {
        const el = await wait(k, () => at(`#f-${k}`));
        if (el.type === 'checkbox') {
          if (el.checked !== Boolean(v)) el.click();
        } else if (v !== null) set(el, v);
      }
      await press('[data-do=save]');
      const end = await wait('saved', () => (/^#\/[^/]+\/\d+$/.test(window.location.hash) ? window.location.hash : refusedNow().length && !at('[data-do=save]').disabled && 'refused'));
      return end === 'refused' ? { refused: refusedNow().join(' ') } : { id: Number(end.split('/')[2]) };
    },
    change: async (key, id, field, v) => {
      await go(`${key}/${id}`);
      await press('[data-do=change]');
      set(await wait(field, () => at(`#f-${field}`)?.value !== undefined && at('[data-do=save]') && at(`#f-${field}`)), v);
      await press('[data-do=save]');
      await wait('saved', () => window.location.hash === `#/${key}/${id}`);
      await wait('shown', () => at('main').innerText.includes(v));
    },
    /** @returns {Promise<number>} how many lines the search shows */
    find: async (key, words) => {
      await go('');
      await go(key);
      set(await wait('search', () => at('[data-do=search]')), words);
      await pause(500);
      await wait('answer', () => at('[data-total]') || at('.empty'));
      return Number(at('[data-total]')?.dataset.total || 0);
    },
    remove: async (key, id) => {
      await go(`${key}/${id}`);
      await press('[data-do=remove]');
      await press('dialog button.danger');
      await wait('deleted', () => window.location.hash === `#/${key}`);
      return !(await call(`records/${key}/${id}`, 'GET')).record;
    },
    look: async (to) => {
      await go(to);
      await wait('screen', () => at('[data-screen]') && ![...document.querySelectorAll('main [role=status]')].some((x) => x.innerText.endsWith('…')));
      await pause(250);
      window.scrollTo(0, 0);
      return Math.max(0, document.documentElement.scrollWidth - window.innerWidth);
    },
  };
}
/** Presses every button of the page, and gives back what it saw. */
const pressAll = `new Promise((resolve) => { const on = (e) => { if (e.data?.type !== 'tried') return; window.removeEventListener('message', on); resolve(e.data.report); }; window.addEventListener('message', on); window.postMessage({ type: 'openlab:try', id: 't', most: 160 }, '*'); })`;
const call = (name, ...args) => `window.trialHand.${name}(${args.map((a) => JSON.stringify(a)).join(', ').replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, ' ')})`;

/** A line of the examples as the form takes it, with the lines it is linked to. */
const formOf = (table, row, days) => Object.fromEntries(table.fields.filter((f) => f.type !== 'link').map((f) => [f.key, f.type === 'date' && typeof row[f.key] === 'number' ? days(row[f.key]) : row[f.key]]));
const dayIn = (n) => {
  const d = new Date(Date.now() + n * 86_400_000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
};

/**
 * @param {object} p
 * @param {import('./application.mjs').Applications} p.apps
 * @param {object} p.app       app.json
 * @param {object} p.examples  server/examples.json
 * @returns {Promise<null | {steps:{key:string, said:string, ok:boolean, why?:string}[], problems:string[], shots:{name:string, data:Buffer}[], buttons:number, screens:number}>} null: no window here
 */
export async function journey({ apps, name, app, examples, signal, onStep = () => {} }) {
  if (!apps.window) return null;
  const steps = [];
  const shots = [];
  const data = apps.trial(name);
  let server = await apps.serve(name, { data, signal });
  const { port } = server;
  let page = null;
  const step = async (key, said, work) => {
    signal?.throwIfAborted();
    const one = { key, said, ok: false };
    try {
      const why = await work();
      one.ok = !why;
      if (why) one.why = why;
    } catch (err) {
      signal?.throwIfAborted();
      one.why = String(err.message).replace(/^Error invoking remote method.*?: /, '').slice(0, 300);
    }
    steps.push(one);
    onStep(one);
    return one.ok;
  };
  const summary = (tried) => ({ steps, shots, buttons: tried.buttons, screens: tried.screens.length, problems: steps.filter((s) => !s.ok).map((s) => `${s.said}${tr(' : ', ': ')}${s.why}`) });
  const tableOf = (key) => app.tables.find((t) => t.key === key);
  const open = async () => {
    await page.run(`(${hand.toString()})(); true`);
    await page.run(call('ready'));
  };
  /** The line and those it needs, written one after the other. */
  const write = async (key, i, done = {}) => {
    const t = tableOf(key);
    const row = examples[key][i];
    const values = formOf(t, row, dayIn);
    for (const f of t.fields.filter((x) => x.type === 'link')) {
      const to = row[f.key];
      if (to === null || to === undefined || (f.to === key && to === i)) continue;
      const known = `${f.to}:${to}`;
      done[known] ??= (await write(f.to, to, done)).id;
      if (!done[known]) return { refused: `${f.label}` };
      values[f.key] = done[known];
    }
    return page.run(call('add', key, values));
  };
  /** The first line of a table that the application accepts. */
  const writeOne = async (key, from = 0) => {
    let last = '';
    for (let i = from; i < Math.min(examples[key].length, from + MAX_ROWS); i++) {
      const r = await write(key, i);
      if (r.id) return { ...r, row: i };
      last = r.refused;
    }
    throw new Error(tr(`aucun exemple ordinaire n’est accepté : ${last}`, `no ordinary example is accepted: ${last}`));
  };
  try {
    const there = await step('open', tr('ouvrir l’application', 'open the application'), async () => {
      page = await apps.page(server.url, { width: SIZES.computer[0], height: SIZES.computer[1] });
      await open();
    });
    // Nothing on the screen: there is nothing else to try.
    if (!there) return summary({ buttons: 0, screens: [] });
    if (app.roles.length)
      await step('enter', tr('créer le premier compte et entrer', 'create the first account and come in'), async () => {
        await page.run(call('enter', tr('Essai', 'Trial'), crypto.randomUUID()));
      });
    const main = tableOf(app.main);
    const named = tableOf(app.order.find((k) => tableOf(k).fields.some((f) => f.key === tableOf(k).title && f.type === 'text')) || app.main);
    const said = `${tr('Essai', 'Trial')} ${crypto.randomInt(10_000, 99_999)}`;
    let kept = null;
    let gone = null;
    await step('refuse', tr('un formulaire vide est refusé, avec la raison', 'an empty form is refused, with the reason'), async () => ((await page.run(call('empty', main.key))) ? '' : tr('accepté vide', 'accepted empty')));
    await step('create', tr(`créer (${main.one})`, `create (${main.one})`), async () => {
      gone = await writeOne(main.key);
    });
    const hasName = named.fields.find((f) => f.key === named.title).type === 'text';
    if (hasName) {
      await step('change', tr(`modifier (${named.one})`, `change (${named.one})`), async () => {
        kept = named === main ? await writeOne(named.key, (gone?.row ?? 0) + 1) : await writeOne(named.key);
        await page.run(call('change', named.key, kept.id, named.title, said));
      });
      await step('find', tr('la retrouver par la recherche', 'find it with the search'), async () => {
        const n = await page.run(call('find', named.key, said.toLowerCase()));
        return n === 1 ? '' : tr(`${n} ligne(s) au lieu d’une`, `${n} line(s) instead of one`);
      });
    }
    await step('delete', tr(`supprimer (${main.one})`, `delete (${main.one})`), async () => ((await page.run(call('remove', main.key, gone.id))) ? '' : tr('toujours là', 'still there')));
    await step('restart', tr('arrêter le serveur, le relancer, et retrouver ses données', 'stop the server, start it again, and find the data'), async () => {
      await server.stop();
      server = await apps.serve(name, { data, port, signal });
      await page.load();
      await open();
      const lost = await page.run(call('call', `records/${main.key}/${gone.id}`, 'GET'));
      if (lost.record) return tr('ce qui était supprimé est revenu', 'what was deleted came back');
      if (!hasName) return (await page.run(call('call', `records/${app.order[0]}`, 'GET'))).total > 0 || app.tables.length === 1 ? '' : tr('données perdues', 'data lost');
      return (await page.run(call('find', named.key, said))) === 1 ? '' : tr('données perdues', 'data lost');
    });

    // With its examples: what it looks like, then every button.
    const wide = [];
    await step('look', tr('regarder chaque écran, sur ordinateur et sur téléphone', 'look at each screen, on a computer and on a phone'), async () => {
      await page.run(call('call', 'examples', 'POST', {}));
      const first = (await page.run(call('call', `records/${main.key}`, 'GET'))).rows?.[0];
      const views = [
        ...app.screens.map((s) => [s.key, s.key, s.title]),
        ...(first ? [[`${main.key}-1`, `${main.key}/${first.id}`, `${main.one}`]] : []),
        [`${main.key}-new`, `${main.key}/new`, tr('formulaire', 'form')],
      ];
      for (const [how, [w, h]] of Object.entries(SIZES)) {
        await page.size(w, h);
        await page.load();
        await open();
        for (const [file, to, title] of views) {
          const by = await page.run(call('look', to));
          if (by > 1) wide.push(tr(`« ${title} » dépasse de ${by} pixels à ${w} de large`, `“${title}” is ${by} pixels too wide at ${w}`));
          shots.push({ name: `${file}-${how === 'phone' ? tr('telephone', 'phone') : tr('ordinateur', 'computer')}.png`, data: await page.shot() });
        }
      }
      return wide.join(' ; ');
    });
    let tried = { buttons: 0, screens: [] };
    await step('press', tr('presser chaque bouton, à la largeur d’un téléphone', 'press every button, at the width of a phone'), async () => {
      await page.size(...SIZES.phone);
      await page.run(call('look', ''));
      await page.run(`${probeScript} true`);
      tried = cleanTrial(await page.run(pressAll, 90_000));
      const { problems } = trialProblems(tried, { screens: app.screens });
      return problems.join(' ; ');
    });
    return summary(tried);
  } finally {
    await page?.close();
    await server.stop().catch(() => {});
  }
}
