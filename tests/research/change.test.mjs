// A change asked on a finished report: the part it names is written again, and the code holds all the others still.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { write } from '../../server/research/write.mjs';
import { boot, setDown } from './results.helpers.mjs';

afterEach(async () => {
  await setDown();
  vi.restoreAllMocks();
});

const FACT = 'Valenciennes compte 43 000 habitants en 2024 [S1].';
const PRICE = 'L’abonnement mensuel à une salle de sport coûte 24,99 € en moyenne [S2].';
const isChange = (a) => /La partie telle qu’elle est/.test(a);
const reply = (change) => (a) => {
  if (isChange(a)) return change;
  if (/Écris « En bref »/.test(a)) return `${FACT} ${PRICE}`;
  if (/Écris la partie « Ce qui est établi »/.test(a)) return `- ${FACT}\n- ${PRICE}`;
  return undefined;
};
const reports = (s) => s.events.filter((e) => e.kind === 'report').length;
const others = (s) => s.report.sections.filter((x) => x.key !== 'brief').map((x) => [x.key, x.body]);
/** The page without this part. */
const without = (s, title) =>
  s.markdown
    .split(/\n(?=## )/)
    .filter((x) => !x.startsWith(`## ${title}`))
    .join('\n');

async function changed(change) {
  const { api, study, reach, seen } = await boot(reply(change));
  const before = await study();
  const from = seen.length;
  await api('POST', `/api/research/${before.id}/say`, { text: 'Raccourcis la partie En bref.' });
  const after = await reach(before.id, (s) => s.status === 'done' && reports(s) === 2);
  return { before, after, asked: seen.slice(from).map((x) => x.a) };
}

describe('a change asked on a finished report', () => {
  it('writes the part it names, and nothing else, even when the model goes on with another part', async () => {
    const { before, after, asked } = await changed(`${FACT}\n\n## Ce qui est établi\n\nTout est remplacé.`);
    expect(after.report.sections.find((x) => x.key === 'brief').body).toBe(FACT);
    expect(others(after)).toEqual(others(before));
    expect(without(after, 'En bref')).toBe(without(before, 'En bref'));
    expect(after.markdown).not.toContain('Tout est remplacé');
    expect(asked.filter(isChange)).toHaveLength(1);
    expect(asked.some((a) => /Écris (?:la partie|«)|recherches web courtes/.test(a))).toBe(false);
    expect(after.events.some((e) => e.body.includes('Le reste du rapport n’a pas bougé'))).toBe(true);
  }, 40_000);

  it('leaves the part as it was when the model fails', async () => {
    const { before, after } = await changed({ status: 400, body: '{"error":{"message":"non"}}' });
    expect(after.report.sections.map((x) => x.body)).toEqual(before.report.sections.map((x) => x.body));
    expect(after.events.some((e) => e.body.includes('« En bref » n’a pas été changée'))).toBe(true);
  }, 40_000);

  it('knows a change from a question, by the words', () => {
    const sections = [
      { key: 'brief', title: 'En bref', body: 'Les prix montent depuis un an [S1].' },
      { key: 'by-x', title: 'Droit et démarches', body: 'Une déclaration en mairie suffit [S2].' },
      { key: 'changes', title: 'Ce qui a changé', body: 'Rien.', code: true },
    ];
    const aimed = (said, s = {}) => write._aimed({ use: {}, report: { sections }, ...s }, said).map((x) => x.key);
    expect(aimed('Réécris le résumé plus simplement')).toEqual(['brief']);
    expect(aimed('Peux-tu corriger la partie Droit et démarches ?')).toEqual(['by-x']);
    expect(aimed('Enlève « Une déclaration en mairie suffit »')).toEqual(['by-x']);
    expect(aimed('Pourquoi le résumé change-t-il ?')).toEqual([]);
    expect(aimed('Le résumé parle-t-il du changement climatique ?')).toEqual([]);
    expect(aimed('Corrige ce qui a changé')).toEqual([]);
    expect(aimed('Raccourcis le résumé', { from_id: 'x' })).toEqual([]);
  });
});
