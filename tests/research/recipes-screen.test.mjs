// The screens of the recipes, drawn without a browser: what is asked, what can be changed, and what is said.
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Build } from '../../src/components/studies/Build.tsx';
import { outlineReady, RecipePicker } from '../../src/components/studies/Recipe.tsx';
import { cleanSheet } from '../../server/research/build/sheet.mjs';
import { recipesShown } from '../../server/research/recipes/index.mjs';

const recipes = recipesShown();
const picker = (props) =>
  renderToStaticMarkup(
    React.createElement(RecipePicker, { recipes, choice: null, doubt: [], question: 'q', documents: [], model: '', onChange: () => {}, ...props })
  );
const wordsOf = (html) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ');

describe('the launch screen', () => {
  it('keeps the usual report first, and lists every recipe', () => {
    const html = picker({});
    expect(html).toMatch(/<option value="" selected="">(?:Rapport d’étude|Study report)/);
    // The site has its place once a study is finished: before, it is asked for under the name of the prototype.
    for (const r of recipes) expect(html.includes(`value="${r.id}"`)).toBe(!r.later);
    expect(html).not.toContain('recipe-doubt');
  });
  it('asks one question when there is a doubt', () => {
    const html = picker({ doubt: ['prototype-app'] });
    expect(html).toContain('recipe-doubt');
    expect(html).toContain(recipes.find((r) => r.id === 'prototype-app').name);
  });
  it('shows an outline from six to fifteen parts, with a name for each control', () => {
    const outline = Array.from({ length: 6 }, (_, i) => ({ title: `P${i}`, asks: ['a', 'b'] }));
    const choice = { id: 'detailed-report', answers: {}, outline };
    const html = picker({ choice });
    expect((html.match(/<li /g) || []).length).toBe(6);
    for (const b of html.match(/<button[^>]*class="[^"]*w-7[^>]*>/g)) expect(b).toMatch(/aria-label="[^"]+"/);
    const detailed = recipes.find((r) => r.id === 'detailed-report');
    expect(outlineReady(detailed, choice)).toBe(true);
    expect(outlineReady(detailed, { ...choice, outline: outline.slice(1) })).toBe(false);
    expect(outlineReady(undefined, null)).toBe(true);
  });
});

describe('the study', () => {
  const sheet = cleanSheet(
    { screens: [{ title: 'Outils', kind: 'list', why: 'chercher', cites: [1] }], choices: [{ what: 'Peu d’écrans', why: 'simple', cites: [] }] },
    'Un prototype',
    1
  );
  const draw = (study) =>
    renderToStaticMarkup(
      React.createElement(Build, {
        study: { id: 's', status: 'paused', awaiting: '', sources: [{ n: 1, title: 'Enquête' }], report: {}, ...study },
        busy: false,
        onStudy: () => {},
      })
    );
  it('shows nothing for a study without a recipe', () => {
    expect(draw({})).toBe('');
  });
  it('shows the sheet to validate, with the source of each choice, and the limits', () => {
    const html = draw({ awaiting: 'sheet', report: { build: { sheet } } });
    expect(html).toContain('sheet-validate');
    expect(wordsOf(html)).toContain('[1] Enquête');
    expect(wordsOf(html)).toMatch(/sans source|without a source/);
    expect(wordsOf(html)).toMatch(/ni garantie de sécurité|no guarantee of security/);
    for (const i of html.match(/<(?:input|select)[^>]*>/g).slice(2)) expect(i).toMatch(/aria-label="[^"]+"/);
  });
});
