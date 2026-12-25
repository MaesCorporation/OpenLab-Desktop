// A project in steps: each one starts from checked facts, on a click only; a figure that is corrected marks what says it.
import { afterEach, expect, it, vi } from 'vitest';
import { answers, boot, setDown } from './results.helpers.mjs';

afterEach(async () => {
  await setDown();
  vi.restoreAllMocks();
});

it('a study, then a business plan, then slides: one step at a time; a corrected figure is told on both', async () => {
  const srv = await boot((a, r, n, res) => answers(a, r, n, res));
  // An unknown step is not kept, and the order is the one of the application.
  const id = await srv.begin({ use: { web: true, check: true, path: ['slides', 'nothing', 'business-plan'] } });
  const home = await srv.reach(id);
  expect(home.path.steps.map((x) => [x.recipe, x.state])).toEqual([['report', 'done'], ['business-plan', 'waiting'], ['slides', 'waiting']]);
  expect(home.path.next).toBe('business-plan');
  // Nothing starts by itself.
  expect(srv.research.list()).toHaveLength(1);
  expect(srv.research.list()[0].gives).toContain('path');

  const plan = (await srv.make(id, 'business-plan', {})).study;
  expect((await srv.get(id)).path.next).toBe('');
  const made = await srv.reach(plan.id);
  expect(made.path).toMatchObject({ next: 'slides', steps: [{ id }, { id: plan.id, state: 'done' }, { state: 'waiting' }] });
  // From the facts, not from the whole text of the study.
  const asked = srv.seen.find((x) => /business plan court/.test(x.a));
  expect(asked.all).toMatch(/F\d+ = /);
  const deck = (await srv.make(id, 'slides', {})).study;
  const last = await srv.reach(deck.id);
  expect(last.path.next).toBe('');
  expect(last.path.steps.every((x) => x.state === 'done')).toBe(true);

  const files = async () => srv.research.made.last(`study:${plan.id}`).map((f) => [f.name, f.size]);
  const before = await files();
  const said = (await srv.facts(plan.id)).map((f) => f.n);
  const shared = (await srv.facts(deck.id)).filter((f) => said.includes(f.n) && typeof f.value === 'number');
  let marked = [];
  for (const f of shared) {
    await srv.api('POST', `/api/research/${id}/fact`, { n: f.n, value: f.value + 7, why: 'Vérifié sur place' });
    marked = (await srv.get(id)).path.steps.filter((x) => x.due).map((x) => x.recipe);
    if (marked.length === 2) break;
  }
  expect(marked).toEqual(['business-plan', 'slides']);
  // Told, never written again in silence.
  expect(await files()).toEqual(before);
}, 90_000);

it('one writer: one call for the whole report, cut in its parts, then checked like any other', async () => {
  const whole = '## En bref\nValenciennes compte des habitants [S1].\n\n## Ce qui est établi\nUn abonnement a un prix [S2].\n\n## Estimations et avis\nLe marché semble porteur.\n\n## Ce qu’on ne sait pas\nLe loyer exact.';
  const srv = await boot((a, r, n, res) => (/Écris le rapport entier/.test(a) ? whole : answers(a, r, n, res)));
  const s = await srv.reach(await srv.begin({ use: { web: true, check: true, solo: true } }));
  expect(srv.seen.filter((x) => /Écris le rapport entier/.test(x.a))).toHaveLength(1);
  expect(srv.seen.some((x) => /Écris (?:la partie )?« /.test(x.a))).toBe(false);
  expect(s.report.sections.every((x) => x.state === 'done' && x.body)).toBe(true);
  expect(srv.seen.some((x) => /Compare chaque phrase/.test(x.a))).toBe(true);
}, 40_000);

it('one writer: what a source does not say is marked where it stands, never moved nor taken out', async () => {
  const lines = ['Valenciennes compte des habitants [S1].', 'La ville a trois piscines [S1].', 'Le prix baisse chaque année [S2].'];
  const whole = `## En bref\n${lines[0]}\n\n## Ce qui est établi\n${lines.join(' ')}\n\n## Estimations et avis\nLe marché semble porteur.\n\n## Ce qu’on ne sait pas\nLe loyer exact.`;
  const srv = await boot((a, r, n, res) => (/Écris le rapport entier/.test(a) ? whole : answers(a, r, n, res)));
  const id = await srv.begin({ use: { web: true, check: true, solo: true } });
  await srv.reach(id);
  // The verdicts of a careful reader, whatever the fake one said.
  const row = srv.research._row(id);
  const checks = row.report.checks.map((c) => (c.text.includes('piscines') ? { ...c, verdict: 'unverified', why: 'absent' } : c.text.includes('baisse') ? { ...c, verdict: 'contradicted', why: '' } : c));
  srv.research._set(id, { report_json: JSON.stringify({ ...row.report, checks }) });
  const s = await srv.get(id);
  const facts = s.report.sections.find((x) => x.key === 'facts').body;
  expect(facts).toMatch(/trois piscines \[S1\] \*\(non vérifié\)\*\.[^]*baisse chaque année \[S2\] \*\(contredit par sa source\)\*\./);
  // Once each in the document, with one mark only.
  expect(s.markdown.match(/trois piscines/g)).toHaveLength(1);
  expect(s.markdown.split('\n').filter((l) => l.includes('(non vérifié)')).join(' | ').match(/\*\(non vérifié\)\*/g), s.markdown).toHaveLength(1);
  expect(s.markdown).not.toMatch(/Retiré du rapport|Non confirmé par la source/);
  // The page at the end names them, the contradicted one first, with where to look.
  const told = s.bilan.unproved;
  expect(told[0]).toMatch(/^2 phrases sur \d+ à vérifier/);
  expect(told.findIndex((x) => /^Contredite par sa source : « Le prix baisse[^»]*» \[S2\]$/.test(x))).toBeGreaterThan(0);
  expect(told.findIndex((x) => /^Non retrouvée dans sa source : « La ville a trois piscines[^»]*» \[S1\]$/.test(x))).toBeGreaterThan(told.findIndex((x) => x.startsWith('Contredite')));
  expect(s.bilan.text).toContain('trois piscines');
}, 40_000);

it('a judge that was chosen only judges: no other member, no other step, and only it is asked about the sentences', async () => {
  const whole = '## En bref\nValenciennes compte des habitants [S1].\n\n## Ce qui est établi\nUn abonnement a un prix [S2].\n\n## Estimations et avis\nLe marché semble porteur.\n\n## Ce qu’on ne sait pas\nLe loyer exact.';
  const srv = await boot((a, r, n, res) => (/Écris le rapport entier/.test(a) ? whole : answers(a, r, n, res)));
  const plain = await srv.get(await srv.begin({ use: { web: true, check: true, solo: true } }));
  const s = await srv.reach(await srv.begin({ use: { web: true, check: true, solo: true, judge: 'fake:arbiter' } }));
  expect(s.team.map((m) => m.role)).not.toContain('checker');
  expect(s.steps.map((x) => [x.kind, x.member])).toEqual(plain.steps.map((x) => [x.kind, x.member]));
  const by = (re) => new Set(srv.seen.filter((x) => re.test(x.a)).map((x) => x.model));
  expect(by(/Compare chaque phrase/)).toContain('arbiter');
  expect(by(/Écris le rapport entier/)).not.toContain('arbiter');
}, 60_000);
