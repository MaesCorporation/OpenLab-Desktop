// A gap with a real case: nothing is corrected without a click; corrected, everything is played again; what worked is never lost.
import { afterEach, expect, it, vi } from 'vitest';
import { applicationAnswers, LOANS, LOANS_BUSINESS, REAL, without } from './application.helpers.mjs';
import { answers, boot, setDown } from './results.helpers.mjs';

afterEach(async () => {
  await setDown();
  vi.restoreAllMocks();
});
const [WEEK, EARLY] = REAL.map((c) => c.said);
const order = (first, next) => ({ table: 'prets', label: 'Dates dans l’ordre', kind: 'order', first, next, same: true });
/** The sheet says it the wrong way round: a loan must come back before it goes out. */
const INVERTED = { ...LOANS_BUSINESS, rules: [order('retour_prevu', 'sortie')] };

/** `fixes`: what the developer answers, one after the other, when it is asked to change the sheet. */
const start = async (fixes = []) => {
  const box = without();
  const app = applicationAnswers();
  const left = [...fixes];
  const srv = await boot(
    (a, r, n, res) => {
      if (/Dis ce qui la rend vraiment utile/.test(a)) return JSON.stringify(INVERTED);
      if (/Donne seulement ce qui doit changer dans cette fiche/.test(a)) return JSON.stringify(left.shift() || {});
      return app(a) ?? answers(a, r, n, res);
    },
    { applicationOptions: box.options }
  );
  const id = await srv.begin({ question: 'Une application pour suivre les prêts de matériel d’une association', results: [{ id: 'application-complete' }] });
  await srv.reach(id, (s) => s.awaiting === 'sheet');
  const act = (what, more = {}) => srv.api('POST', `/api/research/${id}/application`, { do: what, ...more });
  const agree = async () => {
    expect((await srv.api('POST', `/api/research/${id}/sheet`, { network: true })).error).toBeUndefined();
    return srv.reach(id);
  };
  const gapOf = (s, said) => s.report.build.sheet.real.find((c) => c.said === said).gap;
  const asked = () => srv.seen.filter((x) => /Donne seulement ce qui doit changer/.test(x.a));
  return { ...srv, id, act, agree, gapOf, asked };
};
const RIGHT = { gone: ['Dates dans l’ordre'], rules: [{ ...order('sortie', 'retour_prevu'), label: 'Retour après sortie' }] };

it('a rule the wrong way round: shown, corrected on a click, and everything is played again', async () => {
  const srv = await start([RIGHT]);
  const made = await srv.agree();
  expect(srv.gapOf(made, WEEK)).toMatch(/Dates dans l’ordre/);
  expect(made.application).toMatchObject({ complete: false, version: 1 });
  // Nothing is corrected by itself.
  expect(srv.asked()).toHaveLength(0);
  expect((await srv.act('mend', { said: WEEK })).error).toBeUndefined();
  const s = await srv.reach(srv.id);
  const [task] = srv.asked().map((x) => x.a);
  // Only this case, and the part of the sheet it speaks of.
  expect(task).toContain(WEEK);
  expect(task).not.toContain(EARLY);
  expect(s.report.build.sheet.real.every((c) => !c.gap)).toBe(true);
  expect(s.report.build.app.real.every((c) => c.ok)).toBe(true);
  expect(s.report.build.sheet.real.map((c) => c.said).sort()).toEqual([WEEK, EARLY].sort());
  expect(s.report.build.mended.at(-1)).toMatchObject({ said: WEEK, ok: true });
  expect(s.report.build).toMatchObject({ want: null, guard: null });
  expect(s.application.version).toBe(2);
}, 90_000);

it('three tries that do not hold: the version before is put back, and it is said', async () => {
  // Nothing that can be used, three times.
  const srv = await start([{}, { rules: [{ label: 'x' }] }, {}, RIGHT]);
  const made = await srv.agree();
  const files = srv.research.apps.list(made.report.build.app.name).map((f) => [f, srv.research.apps.read(made.report.build.app.name, f)]);
  await srv.act('mend', { said: WEEK });
  const s = await srv.reach(srv.id);
  expect(srv.asked()).toHaveLength(3);
  expect(s.report.build.sheet).toEqual(made.report.build.sheet);
  expect(s.application).toMatchObject({ complete: false, version: 1 });
  expect(s.report.build.mended.at(-1)).toMatchObject({ said: WEEK, ok: false });
  expect(s.events.some((e) => /La version d’avant est gardée/.test(e.body))).toBe(true);
  expect(srv.research.apps.list(made.report.build.app.name).map((f) => [f, srv.research.apps.read(made.report.build.app.name, f)])).toEqual(files);
}, 90_000);

it('“it is meant”: the case is accepted by the person, no model is asked, and nothing is built', async () => {
  const srv = await start();
  const made = await srv.agree();
  const before = srv.seen.length;
  expect(made.application.missing.filter((m) => m.includes('cas réel'))).toHaveLength(made.report.build.sheet.real.filter((c) => c.gap).length);
  for (const c of made.report.build.sheet.real.filter((x) => x.gap)) expect((await srv.act('meant', { said: c.said })).error).toBeUndefined();
  const { study: s } = await srv.api('GET', `/api/research/${srv.id}`);
  expect(srv.seen).toHaveLength(before);
  expect(s.application.missing.filter((m) => m.includes('cas réel'))).toEqual([]);
  expect(s.application.version).toBe(1);
  expect(s.report.sections.find((x) => x.key === 'sheet').body).toMatch(/C’est voulu : accepté par vous/);
}, 60_000);

it('on the sheet, before anything is built: the same two answers', async () => {
  const srv = await start([RIGHT]);
  expect((await srv.act('mend', { said: WEEK })).error).toBeUndefined();
  const s = await srv.reach(srv.id, (x) => x.awaiting === 'sheet' && !x.report.build.want && x.report.build.changed?.length > 0);
  expect(s.report.build.sheet.real.every((c) => !c.gap)).toBe(true);
  expect(s.report.build.changed.join(' ')).toMatch(/Ajouté : « Retour après sortie »[^]*Retiré : « Dates dans l’ordre »/);
  expect(s.report.build.app).toBeUndefined();
}, 30_000);

it('a change asked for in one sentence: shown first, then built, and what was typed before is still there', async () => {
  const NOTE = { fields: [{ table: 'prêts', label: 'Caution', type: 'money' }] };
  const srv = await start([RIGHT, NOTE]);
  await srv.agree();
  await srv.act('mend', { said: WEEK });
  const one = await srv.reach(srv.id);
  const { url } = await srv.research.apps.serve(one.report.build.app.name, {});
  const post = (at, body) =>
    fetch(`${url}api/records/${at}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  await post('materiels', { nom: 'Perceuse de Camille' });
  await srv.research.apps.close?.();
  expect((await srv.act('ask', { text: 'ajoute la caution demandée' })).error).toBeUndefined();
  const shown = await srv.reach(srv.id, (x) => x.awaiting === 'sheet');
  expect(shown.report.build.changed).toEqual(['Ajouté : champ « Caution » (prêts)']);
  expect(shown.report.build.guard).toBeTruthy();
  const s = await srv.agree();
  expect(s.application.version).toBe(3);
  expect(s.report.build.app.real.filter((c) => !c.ok)).toEqual([]);
  const again = await srv.research.apps.serve(s.report.build.app.name, {});
  const kept = await fetch(`${again.url}api/records/materiels`).then((r) => r.json());
  expect(JSON.stringify(kept)).toContain('Perceuse de Camille');
  await again.stop();
}, 90_000);
