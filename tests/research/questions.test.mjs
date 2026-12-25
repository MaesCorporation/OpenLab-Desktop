// The questions asked before the work: useful, answered in one click or in one's own words, never what is already said.
import { expect, it } from 'vitest';
import { cleanPrecise, readQuestions } from '../../server/research/advice.mjs';
import { preciseOf } from '../../src/components/studies/Advice.tsx';

const said = (questions) => JSON.stringify({ specialists: [], questions });
it('keeps three at most, with answers to tick or in one’s own words; drops what the subject already says', () => {
  const list = readQuestions(
    said([
      { q: 'Qui réserve les salles ?', answers: ['Les membres', 'Le bureau seul'] },
      { q: 'Qu’est-ce qui ne doit jamais arriver ?', answers: [] },
      { q: 'Pour quelle structure ?', answers: ['association', 'entreprise'] },
      { q: 'Une seule réponse ?', answers: ['Oui'] },
      { q: 'Combien de salles ?', answers: ['Une', 'Plusieurs'] },
      { q: 'Quel pays ?', answers: ['France', 'Belgique'] },
    ]),
    'Gérer les réservations de salles d’une association'
  );
  expect(list.map((x) => x.q)).toEqual(['Qui réserve les salles ?', 'Qu’est-ce qui ne doit jamais arriver ?', 'Combien de salles ?']);
  expect(list[1].answers).toEqual([]);
});
it('an answer guides the work; without one, the likeliest is a hypothesis, and a free question left aside says nothing', () => {
  const questions = [
    { q: 'Qui réserve ?', answers: ['Les membres', 'Le bureau'] },
    { q: 'Combien ?', answers: ['Une', 'Plusieurs'] },
    { q: 'Jamais ?', answers: [] },
  ];
  expect(preciseOf(questions, { 'Qui réserve ?': ['Le bureau', 'et le gardien'] })).toEqual([
    { q: 'Qui réserve ?', a: 'Le bureau, et le gardien', assumed: false },
    { q: 'Combien ?', a: 'Une', assumed: true },
  ]);
  expect(cleanPrecise(preciseOf(questions, { 'Jamais ?': ['Deux en même temps'] }))).toContainEqual({ q: 'Jamais ?', a: 'Deux en même temps', assumed: false });
});
