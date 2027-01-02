// A page that asks for a file that is not there is not finished. What only looks like a missing file is left alone.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { missingFiles, missingText } from '../../server/code/links.mjs';
import { inTheirLanguage } from '../../server/harness/language.mjs';
import { tempDir } from '../security/helpers.mjs';

const folder = (files) => {
  const dir = tempDir();
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
};
const asks = (files) => missingFiles(folder(files)).map((m) => m.asks);

describe('files that a page asks for', () => {
  it('a script, an import, a style, a page, an import of an import', () => {
    const dir = folder({ 'index.html': '<script type="module">import R from \'./app.js\';</script>', 'logic.js': 'export default 1;' });
    expect(missingText(missingFiles(dir))).toMatch(/`index\.html` uses `\.\/app\.js`/);
    expect(asks({ 'index.html': '<link rel="stylesheet" href="style.css"><script src="js/a.js?v=2"></script><a href="contact.html#ici">x</a>', 'js/a.js': "import { b } from './b.js';\nexport { c } from '../c.mjs';" }).sort()).toEqual(['../c.mjs', './b.js', 'contact.html#ici', 'style.css']);
  });
  it('nothing about what is there, elsewhere, a comment, a template, or older than the work', () => {
    expect(asks({ 'index.html': '<a href="mes%20photos.html">x</a><a href="#a">x</a><a href="mailto:a@b.fr">x</a><a href="tel:02">x</a><img src="data:image/png;base64,AA"><script src="https://x.fr/a.js"></script><script src="//x.fr/a.js"></script><a href="/admin">x</a><!-- <img src="old.png"> --><a href="../dehors.html">x</a>', 'mes photos.html': '' })).toEqual([]);
    expect(asks({ 'index.html': '<script>list.innerHTML = `<img src="${photo}"><a href="${url}">x</a>`; // <img src="vieux.png">\nimport("vue");</script>' })).toEqual([]);
    expect(asks({ 'templates/a.html': '{% load static %}<img src="absent.png">', 'node_modules/x/index.html': '<img src="absent.png">' })).toEqual([]);
    expect(asks({ 'index.html': '<p>x</p><!-- jamais fermé <img src="vieux.png">\n<img src="autre.png">' })).toEqual([]);
    const dir = folder({ 'index.html': '<img src="absent.png">' });
    expect(missingFiles(dir, Date.now() + 5000)).toEqual([]);
    expect(missingFiles(path.join(dir, 'parti'))).toEqual([]);
    expect(missingText([])).toBe('');
  });
});

it('last words in English to a request in French: asked again; not when they are in French, short, or asked for in English', () => {
  const asked = 'Crée le site d’une boulangerie de quartier, avec les produits et les horaires.';
  const english = 'The website is ready. I have created a page that is responsive and includes the products with your prices.';
  expect(inTheirLanguage(asked, english)).toMatch(/in French/);
  expect(inTheirLanguage(asked, 'Le site est prêt : la page `index.html` a les produits, the menu et les horaires.')).toBe('');
  expect(inTheirLanguage(asked, `${english} It has opening hours and contact information.\n\nJ’ai créé le site, avec les produits.`)).toMatch(/in French/);
  expect(inTheirLanguage(asked, 'OK, done.')).toBe('');
  expect(inTheirLanguage(`${asked} Réponds en anglais.`, english)).toBe('');
  expect(inTheirLanguage('Fix the bug in the parser, and say what it was.', english)).toBe('');
});
