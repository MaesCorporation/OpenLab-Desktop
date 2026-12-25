// The product manager, the contradictor and the beginner: one pass each, what they say is shown, and nothing is changed by it.
import { afterEach, expect, it, vi } from 'vitest';
import { applicationAnswers, LOANS, without } from './application.helpers.mjs';
import { answers, boot, setDown } from './results.helpers.mjs';

afterEach(async () => {
  await setDown();
  vi.restoreAllMocks();
});
const NEED = 'Vous prêtez du matériel et voulez savoir qui l’a.';
const start = async (use = {}, team = []) => {
  const box = without();
  const app = applicationAnswers();
  const srv = await boot(
    (a, r, n, res) => {
      if (/fiche de construction d’une vraie application/.test(a)) return JSON.stringify({ ...LOANS, need: /« need »/.test(a) ? NEED : undefined });
      if (/Et si cette fiche était fausse/.test(a)) return JSON.stringify({ remarks: [{ where: 'Prêts', what: 'Rien n’empêche de prêter deux fois la même chose.' }] });
      if (/Tu ouvres cette application pour la première fois/.test(a)) return JSON.stringify({ remarks: [{ where: 'Accueil', what: 'Je ne sais pas ce que veut dire « Suivi ».' }] });
      return app(a) ?? answers(a, r, n, res);
    },
    { applicationOptions: box.options }
  );
  const id = await srv.begin({ question: 'Une application pour suivre les prêts de matériel d’une association', results: [{ id: 'application-complete' }], use, ...(team.length ? { team: team.map((role) => ({ role })) } : {}) });
  const s = await srv.reach(id, (x) => x.awaiting === 'sheet');
  return { ...srv, id, sheet: s.report.build.sheet, s };
};

it('the need is said again and the doubts are on the sheet before anything is built; the beginner reads the screens once', async () => {
  const srv = await start({ readers: true }, ['researcher', 'requirements', 'writer']);
  expect(srv.sheet).toMatchObject({ need: NEED, remarks: [{ what: 'Rien n’empêche de prêter deux fois la même chose.' }] });
  // The sheet is the work of the product manager: no step that says it again.
  expect(srv.s.steps.filter((x) => x.kind === 'work')).toEqual([]);
  // The doubts come after the cases, that never see the rules.
  const cases = srv.seen.find((x) => /cas réels, comme une personne du métier/.test(x.a));
  expect(cases.a).not.toMatch(/Rien n’empêche|Retour après sortie/);
  await srv.api('POST', `/api/research/${srv.id}/sheet`, { network: true });
  const s = await srv.reach(srv.id);
  expect(s.application.beginner).toEqual([{ where: 'Accueil', what: 'Je ne sais pas ce que veut dire « Suivi ».' }]);
  for (const re of [/Et si cette fiche était fausse/, /Tu ouvres cette application pour la première fois/]) expect(srv.seen.filter((x) => re.test(x.a))).toHaveLength(1);
  expect(s.application.version).toBe(1);
  // One page, by the code: what is done, what is missing, what is not proved, what it cost, and where the tokens went.
  expect(s.bilan.done.join(' ')).toMatch(/version 1.*4 cas réels sur 4/);
  expect(s.bilan.unproved.join(' ')).toMatch(/Aucune vraie personne/);
  expect(s.bilan.cost.join(' ')).toMatch(/Durée.*Tokens.*Modèle/);
  expect(s.bilan.text).toMatch(/^# Bilan[^]*## Ce qui manque[^]*## Ce qui n’est pas prouvé/);
  expect(s.spending.reduce((n, x) => n + x.calls, 0)).toBe(s.measure.calls);
  expect(s.spending.map((x) => `${x.who}|${x.step}`)).toEqual(expect.arrayContaining(['Product Manager|sheet', 'Rédacteur|build']));
}, 60_000);

it('without them, nothing more is asked', async () => {
  const srv = await start({}, ['researcher', 'writer']);
  expect(srv.sheet.need).toBeUndefined();
  expect(srv.sheet.remarks).toBeUndefined();
  expect(srv.seen.some((x) => /Et si cette fiche était fausse/.test(x.a))).toBe(false);
}, 30_000);
