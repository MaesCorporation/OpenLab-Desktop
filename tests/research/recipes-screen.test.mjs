// The screens of the recipes, drawn without a browser: what is asked, what can be changed, and what is said.
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Build } from '../../src/components/studies/Build.tsx';
import { Outcomes } from '../../src/components/studies/Outcomes.tsx';
import { outlineReady, TickList, useTicks, Wanted } from '../../src/components/studies/Recipe.tsx';
import { cleanSheet } from '../../server/research/build/sheet.mjs';
import { RECIPES, recipesShown } from '../../server/research/recipes/index.mjs';

const recipes = recipesShown();
/** Drawn with the choice of a user who has touched nothing, unless `first` says which form the report has. */
const draw = (what, first = '', list = recipes) => {
  const Drawn = () => {
    const ticks = useTicks(first);
    return what === 'list'
      ? React.createElement(TickList, { recipes: list, ticks })
      : React.createElement(Wanted, { recipes: list, ticks: { ...ticks, ...what }, question: 'q', documents: [], model: '', onBack: () => {} });
  };
  return renderToStaticMarkup(React.createElement(Drawn));
};
const boxes = (html) => [...html.matchAll(/data-tick="([^"]+)"/g)].map((m) => m[1]);
const wordsOf = (html) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ');

describe('the results to tick', () => {
  it('are all at the same level, the usual report first and ticked, none of them blocked', () => {
    const html = draw('list');
    expect(boxes(html).slice(0, 3)).toEqual(['report', 'comparison', 'business-plan']);
    for (const r of recipes) expect(boxes(html).includes(r.id)).toBe(r.id !== 'detailed-report');
    expect((html.match(/checked=""/g) || []).length).toBe(1);
    expect(html).not.toContain('disabled=""');
    expect(html).not.toContain('recipe-doubt');
    expect(wordsOf(html)).toMatch(/Comprendre\s+Décider\s+Construire|Understand\s+Decide\s+Build/);
  });
  it('the complete application has its box as soon as its recipe exists, and none before', () => {
    const without = recipes.filter((r) => r.id !== 'application-complete');
    expect(boxes(draw('list', '', without))).not.toContain('application-complete');
    const fake = { ...RECIPES.find((r) => r.id === 'project'), id: 'application-complete', name: ['Application complète', 'Complete application'] };
    const list = recipesShown([...RECIPES.filter((r) => r.id !== fake.id), fake]);
    const all = boxes(draw('list', '', list));
    expect(all[all.indexOf('prototype-app') + 1]).toBe('application-complete');
  });
});

describe('the launch screen', () => {
  it('says what will be received with its limits, and asks the same question once', () => {
    const html = draw({ ids: ['report', 'business-plan', 'financial-model', 'prototype-app'] });
    for (const id of ['report', 'business-plan', 'financial-model', 'prototype-app']) expect(html).toContain(`data-wanted="${id}"`);
    expect((html.match(/recipe-ask-known/g) || []).length).toBe(1);
    expect(wordsOf(html)).toMatch(/ni garantie de sécurité|no guarantee of security/);
  });
  it('shows an outline from six to fifteen parts, with a name for each control', () => {
    const outline = Array.from({ length: 6 }, (_, i) => ({ title: `P${i}`, asks: ['a', 'b'] }));
    const choice = { id: 'detailed-report', answers: {}, outline };
    const html = draw({ form: choice });
    const shown = html.slice(html.indexOf('data-testid="outline"'));
    expect((shown.match(/<li /g) || []).length).toBe(6);
    for (const b of shown.match(/<button[^>]*class="[^"]*w-7[^>]*>/g)) expect(b).toMatch(/aria-label="[^"]+"/);
    const detailed = recipes.find((r) => r.id === 'detailed-report');
    expect(outlineReady(detailed, choice)).toBe(true);
    expect(outlineReady(detailed, { ...choice, outline: outline.slice(1) })).toBe(false);
    expect(outlineReady(undefined, null)).toBe(true);
  });
});

describe('the results of a study', () => {
  const one = (more) => ({ id: 'x', name: 'X', state: 'done', why: '', progress: [], doing: '', files: [], page: null, study: 'b', due: false, ...more });
  const show = (outcomes) => renderToStaticMarkup(React.createElement(Outcomes, { study: { id: 'a', outcomes }, onOpen: () => {} }));
  it('nothing for a study of before', () => expect(show(null)).toBe(''));
  it('each one says where it stands; a failed one says why, and what is ready can be opened', () => {
    const html = show([
      one({ id: 'slides', name: 'Présentation', state: 'failed', why: 'Le modèle n’a écrit aucune diapositive.' }),
      one({ id: 'business-plan', name: 'Business plan', files: [{ id: 'f', name: 'business-plan.docx', size: 10, version: 1 }] }),
      one({ id: 'prototype-app', name: 'Prototype', state: 'sheet' }),
      one({ id: 'application-complete', name: 'Application', state: 'running', doing: 'build', progress: ['12 fichiers créés', '8 tests sur 8'] }),
    ]);
    expect(wordsOf(html)).toMatch(/1 sur 4|1 of 4/);
    expect(html).toContain('data-result="slides" data-state="failed"');
    for (const w of ['aucune diapositive', 'business-plan.docx', '12 fichiers créés', '8 tests sur 8']) expect(html).toContain(w);
    expect(html).toContain('outcome-sheet');
  });
});

describe('the study', () => {
  const sheet = cleanSheet(
    { screens: [{ title: 'Outils', kind: 'list', why: 'chercher', cites: [1] }], choices: [{ what: 'Peu d’écrans', why: 'simple', cites: [] }] },
    'Un prototype',
    1
  );
  const build = (study) =>
    renderToStaticMarkup(
      React.createElement(Build, {
        study: { id: 's', status: 'paused', awaiting: '', sources: [{ n: 1, title: 'Enquête' }], report: {}, ...study },
        busy: false,
        onStudy: () => {},
      })
    );
  it('shows nothing for a study without a recipe', () => {
    expect(build({})).toBe('');
  });
  it('shows the sheet to validate, with the source of each choice, and the limits', () => {
    const html = build({ awaiting: 'sheet', report: { build: { sheet } } });
    expect(html).toContain('sheet-validate');
    expect(wordsOf(html)).toContain('[1] Enquête');
    expect(wordsOf(html)).toMatch(/sans source|without a source/);
    expect(wordsOf(html)).toMatch(/ni garantie de sécurité|no guarantee of security/);
    for (const i of html.match(/<(?:input|select)[^>]*>/g).slice(2)) expect(i).toMatch(/aria-label="[^"]+"/);
  });
});
