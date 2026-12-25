// Where the words of a need lead: the person sees the choice, and can change it.
import { expect, it } from 'vitest';
import { back, bestJudge, entryFor, entryOf, oneWriter, pathFor, resultsFor, spareModel, testable } from '../../src/components/studies/entries.ts';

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

it('the judge that is proposed: fewest false sentences accepted, whatever its size; one that answered badly is not', () => {
  const r = (false_accepted, refused, unjudged, ms) => ({ false_accepted, refused, unjudged, ms });
  const results = { big: r(2, 0, 0, 10), small: r(1, 5, 0, 90), mute: r(0, 0, 40, 5), twin: r(1, 5, 0, 50) };
  expect(bestJudge(results, ['big', 'small', 'mute'])).toBe('small');
  expect(bestJudge(results, ['small', 'twin'])).toBe('twin');
  expect(bestJudge(results, ['mute', 'unknown'])).toBe('');
  const m = (fullId, isLocal, verdict) => ({ fullId, isLocal, fit: verdict ? { verdict } : undefined });
  expect(testable([m('a', true, 'fits'), m('b', false), m('c', true, 'too-big'), m('nomic-embed', true, 'fits')]).map((x) => x.fullId)).toEqual(['a']);
});

it('one writer for the usual team and for specialists who search; whoever brings something else keeps its own part', () => {
  const team = (...more) => [{ role: 'researcher' }, { role: 'writer' }, ...more];
  const all = ['law', 'health'];
  expect(oneWriter(team(), false, all)).toBe(true);
  expect(oneWriter(team({ role: 'law' }, { role: 'health' }), true, all)).toBe(true);
  expect(oneWriter(team({ role: 'law' }), false, all)).toBe(false);
  for (const m of [{ role: 'analyst' }, { role: 'critic' }, { role: 'custom', spec_id: 's' }, { role: 'law', skills: ['a'] }, { role: 'law', mcp: { id: 'b', name: 'B' } }, { role: 'guest', agent_id: 'x' }])
    expect([m, oneWriter(team(m), true, all)]).toEqual([m, false]);
});
