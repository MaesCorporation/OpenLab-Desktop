// Where the words of a need lead: the person sees the choice, and can change it.
import { expect, it } from 'vitest';
import { entryFor, entryOf, resultsFor } from '../../src/components/studies/entries.ts';

it('the need, in the words of the person, points to an entry', () => {
  const to = (id, list) => list.forEach((x) => expect([x, entryFor(x)]).toEqual([x, id]));
  to('atelier', [
    'Gérer les réservations de salles d’une association',
    'Suivre mes dépenses avec un budget',
    'Une appli pour mes plantes',
    'Je voudrais un site vitrine pour mon salon',
    'Manage the room bookings of a club',
    'Je veux suivre ma santé',
  ]);
  to('deep', [
    'Que dois-je respecter pour vendre un jouet en ligne ?',
    'Un business plan pour une boulangerie',
    'Quel logiciel choisir pour ma compta ?',
    'Rapport sur les applications de santé',
    'Histoire du pain',
  ]);
});

it('an entry keeps its own kinds of results, and has a usual one', () => {
  const known = ['application-complete', 'prototype-app', 'site'];
  expect(resultsFor('atelier', ['business-plan'], 'suivre mes dépenses', known)).toEqual(['application-complete']);
  expect(resultsFor('atelier', [], 'un site pour mon salon', known)).toEqual(['site']);
  expect(resultsFor('atelier', [], 'une appli', ['prototype-app'])).toEqual(['prototype-app']);
  expect(resultsFor('deep', ['business-plan', 'application-complete'], '', known)).toEqual(['business-plan']);
  expect(resultsFor('deep', [], '', known)).toEqual(['report']);
  expect([entryOf(['application-complete', 'slides']), entryOf(['slides']), entryOf()]).toEqual(['atelier', 'deep', 'deep']);
});
