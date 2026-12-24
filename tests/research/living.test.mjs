// A file that lives: a figure changes, the documents that say it are marked, and no other; updated only when asked, without
// losing what the user changed by hand.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { change, toMarkdown } from '../../server/files/change.mjs';
import { readSlides, readXlsx } from '../../server/files/preview.mjs';
import { makeFile } from '../../server/files/write.mjs';
import { setServerLang } from '../../server/i18n.mjs';
import { asMade, changed, COUNT, HAND, merged } from '../../server/research/facts.mjs';
import { bookOf, compared, like, recounted, reworded } from '../../server/research/living.mjs';
import { fileLines, paired, textLines, withEdits, withLines } from '../../server/research/units.mjs';
import { answers, boot, setDown } from './results.helpers.mjs';

afterEach(async () => {
  await setDown();
  vi.restoreAllMocks();
  setServerLang('fr');
});

const fact = (n, value, unit = '', over = {}) => ({
  n,
  key: '',
  value,
  unit,
  label: `Fait ${n}`,
  date: '',
  sources: [],
  passage: '',
  status: 'hypothesis',
  origin: 'plan',
  how: 'guess',
  why: '',
  from: [],
  version: 1,
  before: [],
  gone: false,
  at: 't0',
  ...over,
});
const sum = (n, key, value, unit, from, label) => fact(n, value, unit, { key: `plan:sum:${key}`, how: 'sum', from, label });
/** A small budget: rent 1,200 and wages 4,500 a month, 100 members at 30, and a deposit of the same amount as the opening. */
const FACTS = () => [
  fact(1, 30, '€', { label: 'Un abonnement coûte 30 €.', origin: 'report', status: 'checked', sources: [7], how: '' }),
  fact(2, 100, '', { label: 'Abonnement, quantité par mois' }),
  fact(3, 1200, '€ par mois', { label: 'Loyer du local' }),
  fact(4, 4500, '€ par mois', { label: 'Salaires' }),
  fact(5, 5000, '€', { label: 'Dépôt de garantie' }),
  fact(6, 5000, '€', { label: 'Publicité de lancement' }),
  sum(7, 'start', 10000, '€', [5, 6], 'Total des dépenses de départ'),
  sum(8, 'monthly', 5700, '€ par mois', [3, 4], 'Total des dépenses par mois'),
  sum(9, 'sales', 3000, '€ par mois', [1, 2], 'Total des ventes par mois'),
  sum(10, 'result', -2700, '€ par mois', [3, 4, 1, 2], 'Résultat par mois (ventes moins dépenses)'),
  sum(11, 'gap', 2700, '€ par mois', [3, 4, 1, 2], 'Ventes à ajouter chaque mois pour couvrir les dépenses'),
];
const moved = (patches, facts = FACTS()) => {
  const roots = new Map(
    Object.entries(patches).map(([n, p]) => [
      Number(n),
      changed(
        facts.find((f) => f.n === Number(n)),
        typeof p === 'object' ? p : { value: p },
        HAND,
        't1'
      ),
    ])
  );
  const sums = recounted(facts, roots);
  return { facts, to: new Map([...roots, ...sums.to]), lost: sums.lost };
};
const book = (patches, o) => {
  const { facts, to } = moved(patches);
  return bookOf(facts, to, o);
};
const revised = (text, patches, o = {}) => {
  const { edits, asks } = compared(textLines(text), null, book(patches, o), o);
  return {
    text: withLines(
      text,
      edits.map((e) => ({ at: e.cell.at, text: e.text }))
    ),
    edits,
    asks,
    reads: edits.flatMap((e) => e.reads),
  };
};

describe('the totals', () => {
  it('that depend on a figure are worked out again, and no other', () => {
    const { to, lost } = moved({ 3: 1500 });
    expect([...to].map(([n, f]) => [n, f.value])).toEqual([
      [3, 1500],
      [8, 6000],
      [10, -3000],
      [11, 3000],
    ]);
    expect(lost).toEqual([]);
    expect(moved({ 2: 200 }).to.get(10).value).toBe(300);
    // Nothing to add any more, and it is said so.
    expect(moved({ 2: 200 }).to.get(11).value).toBe(0);
  });
  it('that do not come from their own lines are said to be lost, never guessed', () => {
    const facts = FACTS();
    facts.find((f) => f.n === 8).value = 9999;
    const { to, lost } = moved({ 3: 1500 }, facts);
    expect([...to.keys()]).toEqual([3]);
    expect(lost.map((f) => f.n)).toEqual([8, 10, 11]);
  });
});

describe('a figure in a text', () => {
  it('takes the new value and keeps the way it was written', () => {
    expect(like('1 200 €', 1500, '€')).toBe('1 500 €');
    expect(like('-6 303,15 € par mois', -6603.15, '€ par mois')).toBe('-6 603,15 € par mois');
    expect(like('$1,200 per month', 1500.5, '$ per month')).toBe('$1,500.50 per month');
    expect(like('976.85', 1076.85, '', true)).toBe('1076.85');
  });
  it('changes where the fact is said, and nowhere else', () => {
    const out = revised('Le loyer est de 1 200 € par mois (hypothèse). La publicité coûte 5 000 € (hypothèse).\n\nUne machine à 1 200 € par an.', { 3: 1500 });
    expect(out.text).toBe('Le loyer est de 1 500 € par mois (hypothèse). La publicité coûte 5 000 € (hypothèse).\n\nUne machine à 1 200 € par an.');
    // Two facts have the same amount: the words say which one.
    const twin = revised('La publicité de lancement coûte 5 000 €. Le dépôt de garantie est de 5 000 €.', { 5: 7000 });
    expect(twin.text).toBe('La publicité de lancement coûte 5 000 €. Le dépôt de garantie est de 7 000 €.');
  });
  it('is asked to the user when nothing says which fact it is', () => {
    const out = revised('Il faut aussi 5 000 € (hypothèse).', { 5: 7000 });
    expect(out.text).toBe('Il faut aussi 5 000 € (hypothèse).');
    expect(out.asks.length + out.edits.length).toBeLessThanOrEqual(1);
    const known = revised('Dépôt de garantie ou publicité de lancement : 5 000 €.', { 5: 7000 });
    expect(known.text).toContain('5 000 €');
    expect(known.asks).toMatchObject([{ why: 'doubt', now: 'Dépôt de garantie ou publicité de lancement : 7 000 €.' }]);
  });
  it('in a budget, the price, its amount and the total follow; the other lines do not', () => {
    const md = [
      '| Ligne | Prix | Quantité | Montant | État | Source |',
      '| --- | --- | --- | --- | --- | --- |',
      '| Abonnement | 30 € | 100 | 3 000 € | hypothèse | [S7] |',
      '| Loyer du local | 1 200 € | 1 | 1 200 € | hypothèse |  |',
      '| Dépôt de garantie | 5 000 € | 1 | 5 000 € | hypothèse |  |',
      '| **Total des dépenses par mois** |  |  | **5 700 €** | hypothèse |  |',
    ].join('\n');
    expect(revised(md, { 3: 1500 }).text).toBe(md.replace('| 1 200 € | 1 | 1 200 € |', '| 1 500 € | 1 | 1 500 € |').replace('5 700', '6 000'));
    expect(revised(md, { 1: 35 }).text).toContain('| Abonnement | 35 € | 100 | 3 500 € | hypothèse |');
    expect(revised(md, { 2: 120 }).text).toContain('| Abonnement | 30 € | 120 | 3 600 € | hypothèse | [S7] |');
  });
  it('a value the user gives is not lent to the source of the old one', () => {
    const out = revised('Un abonnement coûte 30 € [S7] ici.', { 1: { value: 35, status: 'unverified', sources: [] } }, { style: 'S' });
    expect(out.text).toBe('Un abonnement coûte 35 € (non vérifié) ici.');
    const sourced = revised('Le loyer est de 1 200 € par mois (hypothèse).', { 3: { value: 1500, status: 'checked', sources: [9] } }, { style: 'S' });
    expect(sourced.text).toBe('Le loyer est de 1 500 € par mois [S9].');
  });
  it('a rounded figure stays on the same side of the exact one', () => {
    const facts = FACTS();
    for (const [n, value] of [
      [4, 4512.34],
      [8, 5712.34],
      [10, -2712.34],
      [11, 2712.34],
    ])
      facts.find((f) => f.n === n).value = value;
    const { to } = moved({ 3: 1380 }, facts);
    const [e] = compared(textLines('Il faut plus de 2 700 € de ventes par mois.'), null, bookOf(facts, to)).edits;
    expect(e.text).toBe('Il faut plus de 2 800 € de ventes par mois.');
  });
  it('a model is only asked when a sign, an order or a comparison no longer holds', () => {
    expect(revised('Le loyer est de 1 200 € par mois (hypothèse).', { 3: 1500 }).reads).toEqual([]);
    const flip = revised('Le résultat est une perte de 2 700 € par mois (hypothèse).\n\nLe projet est déficitaire.\n\nLe quartier est calme.', { 2: 200 });
    expect(flip.reads.map((r) => r.old)).toEqual(['Le résultat est une perte de 2 700 € par mois.', 'Le projet est déficitaire.']);
    expect(revised('Le loyer (1 200 € par mois) passe après les salaires (4 500 € par mois).', { 3: 5000 }).reads).toHaveLength(1);
  });
  it('the words of a model are taken without a new figure, and keep the source and the doubt', () => {
    const piece = 'Une perte de 300 € par mois (hypothèse) est prévue [S7].';
    expect(reworded(piece, 'Un gain de 300 € par mois est prévu.')).toBe('Un gain de 300 € par mois (hypothèse) est prévu [S7].');
    expect(reworded(piece, 'Un gain de 400 € par mois est prévu.')).toBeNull();
    expect(reworded(piece, 'Un gain de {{fait:F3}}.')).toBeNull();
    expect(reworded('Un risque financier élevé**', 'Un risque financier faible')).toBe('Un risque financier faible**');
  });
});

it('no two files of the studies give the same method: the last one would silently take the place of the other', async () => {
  const files = ['advice', 'build/build', 'calc', 'facts', 'filing', 'living', 'mine', 'prompt', 'review', 'search', 'team', 'verify', 'write'];
  const names = [];
  for (const f of files)
    for (const v of Object.values(await import(/* @vite-ignore */ new URL(`../../server/research/${f}.mjs`, import.meta.url).href)))
      if (v && Object.getPrototypeOf(v) === Object.prototype) names.push(...Object.keys(v).filter((k) => typeof v[k] === 'function'));
  expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
});

describe('a fact changed by hand', () => {
  it('stays when the study goes on, and keeps what the report said', () => {
    const [f] = merged([], [{ ...fact(0, 30, '€'), label: 'Un abonnement coûte 30 €.', origin: 'report', sources: [7] }], 't0');
    const mine = changed(f, { value: 35, label: 'Un abonnement coûte 35 €.' }, HAND, 't1');
    const next = merged([mine], [{ ...fact(0, 30, '€'), label: 'Un abonnement coûte 30 €.', origin: 'report', sources: [7] }], 't2');
    expect(next).toMatchObject([{ n: 1, value: 35, version: 2 }]);
    expect(asMade(mine)).toMatchObject({ value: 30, version: 1 });
    expect(asMade(changed(mine, { value: 40 }, COUNT, 't3'))).toMatchObject({ value: 30, version: 1 });
    expect(asMade(changed(mine, { value: 40 }, HAND, 't3'), 2)).toMatchObject({ value: 35, version: 2 });
  });
});

describe('the files, changed in place', () => {
  const DOC =
    '# Projet\n\nLe loyer est de **1 200 € par mois** (hypothèse), un poste suivi.\n\nLes salaires font 4 500 € par mois (hypothèse).\n\n| Ligne | Montant |\n| --- | --- |\n| Loyer du local | 1 200 € |\n| Salaires | 4 500 € |';
  const of = async (name, now, made = null) => compared(await fileLines(now, name), made && (await fileLines(made, name)), book({ 3: 1500 }));
  const written = (data, name, edits) =>
    withEdits(
      data,
      name,
      edits.map((e) => ({ at: e.cell.at, text: e.text, steps: e.steps }))
    );

  it('Word: what the user changed elsewhere stays, bold stays bold', async () => {
    const { data } = await makeFile('a.docx', DOC);
    const lines = await fileLines(data, 'a.docx');
    const pay = lines.find((l) => /salaires font/.test(l.cells[0].text)).cells[0].at.n;
    const mine = (
      await change(data, 'a.docx', [
        { op: 'words', n: pay, text: 'Les salaires font 4 500 € par mois, prime comprise.' },
        { op: 'add', after: pay, text: 'Une ligne à moi.' },
      ])
    ).data;
    const { edits, asks } = await of('a.docx', mine, data);
    expect(asks).toEqual([]);
    const md = await toMarkdown(await written(mine, 'a.docx', edits), 'a.docx');
    expect(md).toContain('Le loyer est de **1 500 € par mois** (hypothèse), un poste suivi.');
    for (const w of ['prime comprise', 'Une ligne à moi.', '| Loyer du local | 1 500 € |', '| Salaires | 4 500 € |']) expect(md).toContain(w);
  });
  it('Word: the same place changed by both is shown, with the two texts', async () => {
    const { data } = await makeFile('a.docx', DOC);
    const lines = await fileLines(data, 'a.docx');
    const rent = lines.find((l) => /loyer est/.test(l.cells[0].text)).cells[0].at.n;
    const words = (text) => change(data, 'a.docx', [{ op: 'words', n: rent, text }]).then((r) => r.data);
    // Other words around the old figure: theirs, with the new figure.
    const kept = await of('a.docx', await words('Le loyer négocié est de 1 200 € par mois.'), data);
    expect(kept.asks).toMatchObject([{ why: 'hand', mine: 'Le loyer négocié est de 1 200 € par mois.', now: 'Le loyer négocié est de 1 500 € par mois.' }]);
    // Another figure in the place of the old one.
    const other = await of('a.docx', await words('Le loyer est de 1 350 € par mois, un poste suivi.'), data);
    expect(other.asks).toMatchObject([
      { mine: 'Le loyer est de 1 350 € par mois, un poste suivi.', now: 'Le loyer est de 1 500 € par mois (hypothèse), un poste suivi.' },
    ]);
    expect(other.edits).toHaveLength(1);
    // The new value is already there: nothing to ask.
    expect((await of('a.docx', await words('Le loyer est de 1 500 € par mois.'), data)).asks).toEqual([]);
  });
  it('Excel: a line added by the user, a formula and another cell of the same line are kept', async () => {
    const { data } = await makeFile(
      'b.xlsx',
      '# Budget\n\n| Ligne | Prix (€) | Quantité | Montant (€) | Note |\n| --- | --- | --- | --- | --- |\n| Loyer du local | 1200 | 1 | 1200 | a |\n| Salaires | 4500 | 1 | 4500 | b |\n| Total des dépenses par mois |  |  | 5700 |  |'
    );
    const mine = (
      await change(data, 'b.xlsx', [
        { op: 'cell', sheet: 0, r: 1, c: 4, v: 'vu avec le bailleur' },
        { op: 'addRow', sheet: 0, at: 1 },
        { op: 'cell', sheet: 0, r: 1, c: 0, v: 'Ma ligne' },
        { op: 'cell', sheet: 0, r: 4, c: 3, v: '=D3+D4' },
      ])
    ).data;
    const { edits, asks } = await of('b.xlsx', mine, data);
    expect(asks).toEqual([]);
    const [{ rows }] = (await readXlsx(await written(mine, 'b.xlsx', edits))).sheets;
    const cells = rows.map((r) => r.map((c) => c?.value ?? c?.v ?? c));
    expect(cells[1][0]).toBe('Ma ligne');
    expect(cells[2]).toEqual(['Loyer du local', 1500, 1, 1500, 'vu avec le bailleur']);
    expect(cells[4][3]).toBe(6000);
  });
  it('PowerPoint: one line of a slide changes, the others and their order stay', async () => {
    const { data } = await makeFile(
      'c.pptx',
      '# Coûts\n- Loyer du local : 1 200 € par mois (hypothèse)\n- Salaires : 4 500 € par mois (hypothèse)\n\n# Suite\n- Signer'
    );
    const mine = (await change(data, 'c.pptx', [{ op: 'box', slide: 1, n: 1, text: 'Signer le bail' }])).data;
    const { edits, asks } = await of('c.pptx', mine, data);
    expect(asks).toEqual([]);
    const slides = JSON.stringify(await readSlides(await written(mine, 'c.pptx', edits)));
    for (const w of ['Loyer du local : 1 500 € par mois (hypothèse)', 'Salaires : 4 500 € par mois', 'Signer le bail']) expect(slides).toContain(w);
  });
  it('lines are followed when others are added, moved away or taken out', () => {
    const [a, b] = ['un titre\nle loyer vaut 12\nla fin', 'un ajout\nun titre\nle loyer vaut 15\nautre chose encore\nla fin'].map(textLines);
    const pairs = paired(a, b);
    expect(b.map((l) => pairs.get(l)?.cells[0].text)).toEqual([undefined, 'un titre', 'le loyer vaut 12', undefined, 'la fin']);
  });
});

describe('with a study and its results', () => {
  const rentOf = async (srv, id) => (await srv.facts(id)).find((f) => f.label === 'Loyer');
  const dueOf = async (srv, id) => (await srv.get(id)).report.living?.due;
  const edit = async (srv, id, name, ops) => {
    const f = srv.research.made.last(`study:${id}`).find((x) => x.name === name);
    return srv.api('POST', `/api/files/${f.id}/edit`, { ops });
  };
  async function ready() {
    const srv = await boot((a, r) => {
      if (/Des chiffres ont changé/.test(a)) return 'RIEN';
      // The slides speak of the subscription and of the machines, never of the rent.
      return answers(a, r);
    });
    const s = await srv.study();
    const plan = await srv.reach((await srv.make(s.id, 'business-plan')).study.id);
    const deck = await srv.reach((await srv.make(s.id, 'slides')).study.id);
    return { srv, s, plan, deck };
  }

  it('a price that changes marks the documents that say it, and no other; nothing changes before the user agrees', async () => {
    const { srv, s, plan, deck } = await ready();
    const told = vi.spyOn(srv.research, 'tell');
    const rent = await rentOf(srv, s.id);
    expect(rent.value).toBe(2000);
    expect((await srv.api('POST', `/api/research/${s.id}/fact`, { n: rent.n, value: '2 500' })).status_code).toBe(400);
    const versions = () => srv.research.made.last(`study:${plan.id}`).map((f) => [f.name, f.version]);
    const before = versions();
    const calls = srv.seen.length;
    const home = (await srv.api('POST', `/api/research/${plan.id}/fact`, { n: rent.n, value: '2 500', why: 'Devis du bailleur' })).study;
    expect(home.id).toBe(plan.id);
    const due = await dueOf(srv, plan.id);
    expect(due.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ n: rent.n, old: '2 000 € par mois', now: '2 500 € par mois', why: 'Donné par vous : Devis du bailleur' }),
      ])
    );
    expect(due.changes.filter((c) => c.sum).map((c) => c.now)).toEqual(expect.arrayContaining(['2 500 € par mois', '4 997 € par mois', '59 964 €']));
    expect(await dueOf(srv, deck.id)).toBeFalsy();
    expect(await dueOf(srv, s.id)).toBeFalsy();
    expect(versions()).toEqual(before);
    expect(srv.seen.length).toBe(calls);
    expect((await srv.get(s.id)).made_from.map((r) => [r.recipe, r.due])).toEqual([
      ['business-plan', true],
      ['slides', false],
    ]);
    expect(srv.research.list().find((x) => x.id === plan.id).due).toBe(true);
    // One notice for the change, not one for each result.
    expect(told.mock.calls.map(([x]) => x.about)).toEqual([`fact:${rent.n}:2`]);

    const { difference } = await srv.api('GET', `/api/research/${plan.id}/update`);
    expect(difference.files.map((f) => f.name).sort()).toEqual(['budget.xlsx', 'business-plan.docx']);
    expect(difference.files.flatMap((f) => f.places).some((p) => /Loyer/.test(p.where) && /2 000/.test(p.before) && /2 500/.test(p.after))).toBe(true);

    const now = (await srv.api('POST', `/api/research/${plan.id}/update`, {})).study;
    expect(now.report.living.due).toBeNull();
    expect(srv.seen.length).toBe(calls); // the code did it all
    const book = JSON.stringify(await readXlsx(srv.file(plan.id, 'budget.xlsx')));
    for (const w of ['2500', '4997', '59964']) expect(book).toContain(w);
    expect(book).not.toMatch(/\b(?:2000|5497|65964)\b/);
    const word = await toMarkdown(srv.file(plan.id, 'business-plan.docx'), 'a.docx');
    expect(word).toContain('| Loyer | 2 500 € | 1 | 2 500 € |');
    expect(now.markdown).toContain('59 964 €');
    expect(now.markdown).not.toContain('65 964 €');
    expect(now.report.build.sums).toMatchObject({ monthly: 2500, result: 4997 });
    expect(versions().sort()).toEqual(before.map(([n]) => [n, 2]).sort());
    // Changed again: it is asked again, from the value it now has.
    await srv.api('POST', `/api/research/${s.id}/fact`, { n: rent.n, value: 2600, why: 'Nouveau devis' });
    expect((await dueOf(srv, plan.id)).changes.find((c) => c.n === rent.n)).toMatchObject({ old: '2 500 € par mois', now: '2 600 € par mois' });
  }, 60_000);

  it('the subscription marks the study itself and both results', async () => {
    const { srv, s, plan, deck } = await ready();
    const price = (await srv.facts(s.id)).find((f) => f.value === 24.99);
    await srv.api('POST', `/api/research/${s.id}/fact`, { n: price.n, value: '29,99', why: 'https://exemple.test/tarif' });
    for (const id of [s.id, plan.id, deck.id])
      expect(
        (await dueOf(srv, id))?.changes.some((c) => c.n === price.n),
        id
      ).toBe(true);
    // The totals of the plan follow, in its own files.
    await srv.api('POST', `/api/research/${plan.id}/update`, {});
    expect(JSON.stringify(await readXlsx(srv.file(plan.id, 'budget.xlsx')))).toContain('8997');
    await srv.api('POST', `/api/research/${deck.id}/update`, {});
    expect(JSON.stringify(await readSlides(srv.file(deck.id, 'presentation.pptx')))).toContain('29,99 € (non vérifié)');
    const own = (await srv.api('POST', `/api/research/${s.id}/update`, {})).study;
    expect(own.markdown).toContain('29,99 € (non vérifié)');
    expect(own.markdown).not.toContain('24,99');
    expect(await toMarkdown(srv.file(s.id, 'rapport.docx'), 'a.docx')).toContain('29,99 € (non vérifié)');
    expect(srv.db.getArtifact(own.artifact_id).versions.at(-1).content).toContain('29,99');
    expect(await dueOf(srv, s.id)).toBeNull();
    // Read again later, the study does not take the old price back.
    expect((await srv.facts(s.id)).find((f) => f.n === price.n)).toMatchObject({ value: 29.99, status: 'unverified' });
  }, 60_000);

  it('the old value can be kept, and is not asked again for this version', async () => {
    const { srv, s, plan } = await ready();
    const rent = await rentOf(srv, s.id);
    await srv.api('POST', `/api/research/${s.id}/fact`, { n: rent.n, value: 2500, why: 'Devis' });
    await srv.api('POST', `/api/research/${plan.id}/keep-old`, {});
    expect(await dueOf(srv, plan.id)).toBeNull();
    await srv.research._follow(s.id);
    expect(await dueOf(srv, plan.id)).toBeNull();
    expect((await srv.api('GET', `/api/research/${plan.id}/update`)).difference.count).toBe(0);
    await srv.api('POST', `/api/research/${s.id}/fact`, { n: rent.n, value: 2600, why: 'Autre devis' });
    expect((await dueOf(srv, plan.id)).changes.find((c) => c.n === rent.n)).toMatchObject({ old: '2 000 € par mois', now: '2 600 € par mois' });
  }, 60_000);

  it('what the user changed by hand stays; the same place waits for a choice', async () => {
    const { srv, s, plan } = await ready();
    const lines = await fileLines(srv.file(plan.id, 'business-plan.docx'), 'a.docx');
    const at = (re) => lines.flatMap((l) => l.cells).find((c) => re.test(c.text)).at.n;
    const out = await edit(srv, plan.id, 'business-plan.docx', [
      { op: 'words', n: at(/^Voir les clubs/), text: 'Voir les clubs du quartier, dit ma sœur.' },
      { op: 'words', n: at(/^2 000 € par mois \(/), text: '2 100 € par mois, selon moi' },
    ]);
    expect(out.error).toBeUndefined();
    const rent = await rentOf(srv, s.id);
    await srv.api('POST', `/api/research/${s.id}/fact`, { n: rent.n, value: 2500, why: 'Devis' });
    const { difference } = await srv.api('GET', `/api/research/${plan.id}/update`);
    const asks = difference.files.flatMap((f) => f.asks);
    expect(asks).toMatchObject([{ why: 'hand', mine: '2 100 € par mois, selon moi', now: '2 500 € par mois (hypothèse)' }]);
    expect((await srv.api('POST', `/api/research/${plan.id}/update`, {})).status_code).toBe(409);
    await srv.api('POST', `/api/research/${plan.id}/update`, { choices: { [asks[0].id]: 'mine' } });
    const word = await toMarkdown(srv.file(plan.id, 'business-plan.docx'), 'a.docx');
    for (const w of ['dit ma sœur', '2 100 € par mois, selon moi', '| Loyer | 2 500 € | 1 | 2 500 € |']) expect(word).toContain(w);
    expect(srv.research.made.last(`study:${plan.id}`).find((f) => f.name === 'business-plan.docx')).toMatchObject({ version: 3, by_user: 0 });
  }, 60_000);

  it('a page the user changed keeps what they wrote', async () => {
    const { srv, s } = await ready();
    const site = await srv.reach((await srv.make(s.id, 'site')).study.id, (x) => x.awaiting === 'sheet');
    await srv.api('POST', `/api/research/${site.id}/sheet`, {});
    const end = await srv.reach(site.id);
    const id = end.report.build.artifact_id;
    const page = () => srv.db.getArtifact(id).versions.at(-1).content;
    srv.db.upsertArtifact({ ...srv.db.getArtifact(id), content: page().replace('"Le prix"', '"Le prix du club"') });
    const price = (await srv.facts(s.id)).find((f) => f.value === 24.99);
    await srv.api('POST', `/api/research/${s.id}/fact`, { n: price.n, value: '29,99', why: 'Affiche du club' });
    expect((await dueOf(srv, site.id)).files).toMatchObject([{ kind: 'page', count: 2 }]);
    await srv.api('POST', `/api/research/${site.id}/update`, {});
    expect(page()).toContain('"Le prix du club"');
    expect(page()).toContain('Un abonnement coûte 29,99 € (non vérifié) dans la ville.');
    expect(srv.db.getArtifact(id).versions).toHaveLength(3);
    expect((await srv.get(site.id)).report.build.version).toBe(3);
  }, 60_000);

  it('a found fact takes the place of a hypothesis, with its source', async () => {
    const { srv, s, deck } = await ready();
    const facts = await srv.facts(s.id);
    const machines = facts.find((f) => f.label === 'Machines');
    const price = facts.find((f) => f.value === 24.99);
    await srv.api('POST', `/api/research/${s.id}/fact`, { n: machines.n, by: price.n });
    expect((await srv.facts(s.id)).find((f) => f.n === machines.n)).toMatchObject({ value: 24.99, status: 'checked', sources: [2] });
    await srv.api('POST', `/api/research/${deck.id}/update`, {});
    expect(JSON.stringify(await readSlides(srv.file(deck.id, 'presentation.pptx')))).toContain('Départ de 24,99 € [2]');
    const total = (await srv.facts(s.id)).find((f) => f.how === 'sum');
    expect((await srv.api('POST', `/api/research/${s.id}/fact`, { n: total.n, value: 3, why: 'essai' })).status_code).toBe(400);
  }, 60_000);

  it('a loss that becomes a gain is read again by the model, with those sentences only', async () => {
    let wrong = false;
    const srv = await boot((a, r) => {
      if (/Des chiffres ont changé/.test(a)) {
        const line = wrong ? 'Une phrase qui n’y est pas : 3 €.' : /^Le projet .*$/m.exec(a)[0];
        return `<<<<<<< AVANT\n${line}\n=======\n${line.replace('perd', 'gagne').replace(' (hypothèse)', '')}\n>>>>>>> APRÈS`;
      }
      if (/lignes du budget/.test(a)) return answers(a, r).replace('"quantity":300', '"quantity":60');
      if (/business plan court/.test(a)) {
        const n = /F(\d+) = -[\d,  ]+€ par mois · Résultat par mois/.exec(r.messages.map((m) => String(m.content)).join('\n'))?.[1];
        return `## En résumé\nLe projet perd de l’argent : {{fait:F${n}}}.\n## Les risques\nLa ville est grande.`;
      }
      return answers(a, r);
    });
    const s = await srv.study();
    const plan = await srv.reach((await srv.make(s.id, 'business-plan')).study.id);
    expect(plan.markdown).toContain('perd de l’argent : -500,60 € par mois');
    const members = (await srv.facts(s.id)).find((f) => f.value === 60);
    await srv.api('POST', `/api/research/${s.id}/fact`, { n: members.n, value: 140, why: 'Inscriptions reçues' });
    const calls = srv.seen.length;
    const now = (await srv.api('POST', `/api/research/${plan.id}/update`, {})).study;
    const asked = srv.seen.slice(calls);
    expect(asked).toHaveLength(1);
    expect(asked[0].all).not.toMatch(/La ville est grande|font du sport/);
    expect(now.report.living.last).toMatchObject({ read: [], mended: ['Le projet gagne de l’argent : 1 498,60 € par mois (hypothèse).'] });
    for (const text of [now.markdown, await toMarkdown(srv.file(plan.id, 'business-plan.docx'), 'a.docx')])
      expect(text).toContain('Le projet gagne de l’argent : 1 498,60 € par mois (hypothèse).');
    // An answer that speaks of something else is refused: the figure is right, and the user is told to read the sentence.
    wrong = true;
    await srv.api('POST', `/api/research/${s.id}/fact`, { n: members.n, value: 50, why: 'Départs' });
    const last = (await srv.api('POST', `/api/research/${plan.id}/update`, {})).study;
    expect(last.report.living.last.read).toEqual(['Le projet gagne de l’argent : -750,50 € par mois.']);
    expect(last.markdown).toContain('gagne de l’argent : -750,50 € par mois (hypothèse).');
  }, 60_000);
});
