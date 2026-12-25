// The team of an application: who writes its examples, who looks for what breaks it, and that an opinion alone changes nothing.
import { afterEach, expect, it, vi } from 'vitest';
import { applicationAnswers, COMPUTED, FILES, LOANS, RULE, without } from './application.helpers.mjs';
import { answers, boot, setDown } from './results.helpers.mjs';

afterEach(async () => {
  await setDown();
  vi.restoreAllMocks();
});
const [RULE_FILE, COMPUTED_FILE] = Object.keys(FILES);
/** Counts a loan that came back as late: its own case does not see it. */
const BLIND = COMPUTED.replace("record.suivi === 'Sorti' && ", '');
const BREAKS = { record: { suivi: 'Rendu', retour_prevu: '2026-06-10' }, expected: 0 };
const FOUR = ['designer', 'developer', 'checker', 'critic'].map((role) => ({ role, model: `fake:${role}` }));

const start = async ({ change, checked = 0, team = FOUR, hunt = true, more = () => undefined } = {}) => {
  const box = without();
  const app = applicationAnswers(change);
  const reply = (a, r, n, res) => {
    const given = more(a, r);
    if (given !== undefined) return given;
    if (/Donne 3 petits exemples/.test(a)) return JSON.stringify({ examples: /« Jours de retard »/.test(a) ? [{ record: { suivi: 'Sorti', retour_prevu: '2026-06-10' }, expected: 5 }] : [] });
    if (/Pour chaque situation, donne le résultat/.test(a)) return JSON.stringify({ results: [/"Rendu"\}?.*$/.test(a.split('\n').at(-1)) ? checked : 5] });
    if (/Cherche le cas qui le casse/.test(a)) return JSON.stringify({ example: /« Jours de retard »/.test(a) ? BREAKS : null });
    return app(a) ?? answers(a, r, n, res);
  };
  const srv = await boot(reply, { applicationOptions: { ...box.options, hunt } });
  const id = await srv.begin({ question: 'Une application pour suivre les prêts de matériel d’une association', results: [{ id: 'application-complete' }], team: [{ role: 'researcher' }, { role: 'writer' }, ...team] });
  const waiting = await srv.reach(id, (s) => s.awaiting === 'sheet');
  const agree = async (body = {}) => {
    const r = await srv.api('POST', `/api/research/${id}/sheet`, body);
    expect(r.error).toBeUndefined();
    return srv.reach(id);
  };
  const by = (re) => [...new Set(srv.seen.filter((x) => re.test(x.a)).map((x) => x.model))];
  const asked = (file) => srv.seen.filter((x) => x.a.includes(`Écris le fichier ${file}`));
  const code = (s, file) => srv.research.apps.read(s.report.build.app.name, file);
  return { ...srv, id, waiting, agree, by, asked, code };
};

it('each member does its own work with its own model; a case confirmed apart is corrected once, and said not to be validated', async () => {
  const srv = await start({ change: (file, a, n) => (file === COMPUTED_FILE && n === 1 ? BLIND : undefined) });
  const s = await srv.agree();
  expect(srv.by(/fiche de construction d’une vraie application|Dis ce qui la rend vraiment utile/)).toEqual(['designer']);
  expect(srv.by(/Écris le fichier business/)).toEqual(['developer']);
  expect(srv.by(/Donne 3 petits exemples/)).toEqual(['checker']);
  expect(srv.by(/Cherche le cas qui le casse/)).toEqual(['critic']);
  // The examples of the sheet are read again by the critic, those of the critic by the checker, who never sees the program.
  const second = srv.seen.filter((x) => /Pour chaque situation, donne le résultat/.test(x.a));
  expect(second.map((x) => x.model)).toEqual(['critic', 'checker']);
  expect(second[1].a).not.toMatch(/export const/);

  expect(srv.asked(COMPUTED_FILE)).toHaveLength(2);
  expect(srv.asked(COMPUTED_FILE)[1].a).toMatch(/attendu 0, obtenu 5/);
  expect(srv.code(s, COMPUTED_FILE)).toBe(`${COMPUTED}\n`);
  expect(s.report.build.app).toMatchObject({ tests: { failed: 0 }, added: { [COMPUTED_FILE]: { fixed: true } } });
  expect(srv.code(s, 'LIMITS.md') + srv.code(s, 'TESTS.md')).toMatch(/« Jours de retard » : exemple ajouté par l’équipe, non validé par vous/);
  // The journal names who did what.
  const said = (role, re) => s.events.some((e) => e.author === (s.team.find((m) => m.role === role).key) && re.test(e.body));
  expect(said('checker', /J’ai écrit 1 exemple/)).toBe(true);
  expect(said('developer', /ce cas casse mon programme/)).toBe(true);
  expect(said('critic', /1 cas à risque proposé\(s\), 1 confirmé/)).toBe(true);
}, 60_000);

it('a case that the checker does not find again changes nothing', async () => {
  const srv = await start({ checked: 5, change: (file) => (file === COMPUTED_FILE ? BLIND : undefined) });
  const s = await srv.agree();
  expect(srv.asked(COMPUTED_FILE)).toHaveLength(1);
  expect(srv.code(s, COMPUTED_FILE)).toBe(`${BLIND}\n`);
  expect(s.report.build.app.added).toBeUndefined();
}, 60_000);

it('a correction that breaks an agreed example is put aside: the version before stays, and the case is said', async () => {
  const srv = await start({ change: (file, a, n) => (file === COMPUTED_FILE ? (n === 1 ? BLIND : COMPUTED.replace("=== 'Sorti'", "=== 'Perdu'")) : undefined) });
  const s = await srv.agree();
  expect(srv.asked(COMPUTED_FILE)).toHaveLength(2);
  expect(srv.code(s, COMPUTED_FILE)).toBe(`${BLIND}\n`);
  expect(s.report.build.app).toMatchObject({ tests: { failed: 0 }, added: { [COMPUTED_FILE]: { fixed: false } } });
  expect(s.report.sections.find((x) => x.key === 'result').body).toMatch(/cas trouvé par l’équipe, non validé par vous, que l’application ne suit pas/);
}, 60_000);

it('a file given up by the developer has one last try, by the critic', async () => {
  const srv = await start({ change: (file, a) => (file === RULE_FILE ? RULE.replace("'Le retour est avant la sortie.'", "''") : undefined), more: (a, r) => (r.model === 'critic' && a.includes(`Écris le fichier ${RULE_FILE}`) ? `\`\`\`js\n${RULE}\n\`\`\`` : undefined) });
  const s = await srv.agree();
  expect(srv.asked(RULE_FILE).map((x) => x.model)).toEqual(['developer', 'developer', 'developer', 'developer', 'critic']);
  expect(s.report.build.app).toMatchObject({ stopped: [], tests: { failed: 0 } });
  expect(s.events.some((e) => /Je l’écris moi-même, une seule fois/.test(e.body))).toBe(true);
}, 60_000);

it('without a checker nor a critic, nothing more is asked', async () => {
  const srv = await start({ team: FOUR.slice(0, 2), change: (file) => (file === COMPUTED_FILE ? BLIND : undefined) });
  await srv.agree();
  expect(srv.by(/Donne 3 petits exemples|Pour chaque situation/)).toEqual(['designer', 'developer']);
  expect(srv.by(/Cherche le cas qui le casse/)).toEqual([]);
}, 60_000);

it('what was supposed is shown; corrected by the person, the sheet follows it and is shown again', async () => {
  const srv = await start({
    more: (a) =>
      /fiche de construction d’une vraie application/.test(a)
        ? JSON.stringify({ ...LOANS, assumed: ['Un prêt est gratuit', 'b', 'c', 'd'] })
        : /La personne a corrigé/.test(a)
          ? JSON.stringify({ fields: [{ table: 'prets', label: 'Caution', type: 'money' }], gone: ['Prêts en retard'] })
          : undefined,
  });
  const { sheet } = srv.waiting.report.build;
  expect(sheet.assumed.map((x) => x.what)).toEqual(['Un prêt est gratuit', 'b', 'c']);
  await srv.api('POST', `/api/research/${srv.id}/sheet`, { sheet: { ...sheet, assumed: [{ what: 'Un prêt demande une caution', asked: 'Un prêt est gratuit' }] } });
  const s = await srv.reach(srv.id, (x) => x.awaiting === 'sheet' && !x.report.build.reread);
  const now = s.report.build.sheet;
  expect(now.assumed).toEqual([{ what: 'Un prêt demande une caution' }]);
  expect(now.tables.find((t) => t.key === 'prets').fields.at(-1)).toMatchObject({ label: 'Caution', type: 'money' });
  expect(now.indicators).toEqual([]);
  expect(now.rules).toHaveLength(1);
  expect((await srv.agree()).report.build.app.tests.failed).toBe(0);
}, 60_000);

it('the search for a case that breaks a file sleeps unless it is asked for', async () => {
  const srv = await start({ hunt: false });
  await srv.agree({ network: true });
  expect(srv.asked(COMPUTED_FILE)).toHaveLength(1);
  expect(srv.seen.some((x) => /Cherche le cas qui le casse/.test(x.a))).toBe(false);
}, 60_000);
