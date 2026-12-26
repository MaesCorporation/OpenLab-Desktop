// Where the words of a need lead: the person sees the choice, and can change it.
import { expect, it } from 'vitest';
import { back, entryFor, entryOf, onlyCoder, pathFor, resultsFor, spareModel, weakest } from '../../src/components/studies/entries.ts';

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
  expect([entryOf(['application-complete', 'slides']), entryOf(['slides']), entryOf(), entryOf(['path'])]).toEqual(['atelier', 'deep', 'deep', 'project']);
});

it('back on the first screen, the entry follows the words again, unless the person chose it', () => {
  expect(back({ need: 'une appli', entry: 'atelier', own: false })).toEqual({ id: '', need: 'une appli' });
  expect(back({ need: 'une appli', entry: 'deep', own: true })).toEqual({ id: '', need: 'une appli', entry: 'deep' });
});

it('without its default model, a study takes one that is there and free, never a paid one', () => {
  const local = (fullId, verdict, sizeBytes) => ({ fullId, isLocal: true, fit: { verdict }, sizeBytes, priceIn: 0, priceOut: 0 });
  const paid = { fullId: 'cloud:big', isLocal: false, hasKey: true, priceIn: 3, priceOut: 9 };
  const free = { fullId: 'cloud:free', isLocal: false, hasKey: true, priceIn: 0, priceOut: 0 };
  expect(spareModel([paid, free, local('a:small', 'fits', 2), local('a:good', 'fits', 6), local('a:huge', 'too-big', 40), local('a:part', 'partial', 9), local('a:nomic-embed', 'fits', 8)])).toBe('a:good');
  expect(spareModel([paid, free])).toBe('cloud:free');
  expect(spareModel([paid])).toBe('');
  expect(spareModel([])).toBe('');
});

it('after “Back”, a question goes to Deep Search again, whatever the entry was before', () => {
  const at = back({ need: 'Gérer les réservations', entry: 'atelier', own: false });
  // What the first screen then does with new words: the choice of the person, else their words.
  const shown = (need, own = at.entry || '') => own || entryFor(need);
  expect(shown('Gérer les réservations')).toBe('atelier');
  expect(shown('Que dois-je respecter pour vendre un jouet en ligne ?')).toBe('deep');
});

it('the only agent that codes is suggested; none or several, nothing is guessed', () => {
  const a = (id, name, mission = '', status) => ({ id, name, mission, status });
  expect(onlyCoder([a('1', 'dev'), a('2', 'Jardinier', 'Connaître les devis et la décoration')])).toBe('1');
  expect(onlyCoder([a('1', 'Léo', 'Développeur web'), a('2', 'dev', '', 'archived')])).toBe('1');
  expect(onlyCoder([a('1', 'dev'), a('2', 'codeur')])).toBe('');
  expect(onlyCoder([a('2', 'Jardinier', 'Suivre mes devoirs')])).toBe('');
});

it('who writes or codes with the smallest model of the team: seen', () => {
  const models = [{ fullId: 'a', isLocal: true, sizeBytes: 5 }, { fullId: 'b', isLocal: true, sizeBytes: 9 }, { fullId: 'c', isLocal: false }];
  expect(weakest('a', ['b', 'b'], models)).toBe(true);
  expect(weakest('b', ['a'], models)).toBe(false);
  expect(weakest('a', ['a'], models)).toBe(false);
  // Online, nobody can compare.
  expect(weakest('c', ['a', 'b'], models)).toBe(false);
});
