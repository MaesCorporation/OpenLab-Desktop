// The little pictures of the sites: asked to the sites themselves, wherever they keep them, and never given up for a cut network.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Favicons, iconsOf } from '../../server/connectors/favicons.mjs';
import { titlesOf } from '../../src/components/TraceBlock.tsx';
import { tempDir } from '../security/helpers.mjs';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(40)]);
const answer = (status, body = '', location = null) => ({ status, headers: { get: (k) => (k === 'location' ? location : null) }, bytes: async () => Buffer.from(body) });
const site = (pages) => {
  const asked = [];
  const request = async (url) => {
    asked.push(url);
    const r = pages[url];
    if (r === undefined) return answer(404);
    if (r instanceof Error) throw r;
    return r;
  };
  return { asked, request };
};

describe('the picture of a site', () => {
  it('at the usual place, or where the site sends, or where its page says', async () => {
    const pages = {
      'https://usual.fr/favicon.ico': answer(200, PNG),
      'https://sends.fr/favicon.ico': answer(307, '', '/static/icon.png'),
      'https://sends.fr/static/icon.png': answer(200, PNG),
      'https://says.fr/': answer(302, '', 'https://www.says.fr/home'),
      'https://www.says.fr/home': answer(200, '<head><link rel="icon" type="image/svg+xml" href="/a.svg"><link href="img/b.png?v=1&amp;w=2" rel=\'shortcut icon\'></head>'),
      'https://www.says.fr/img/b.png?v=1&w=2': answer(200, PNG),
    };
    const { request, asked } = site(pages);
    const icons = new Favicons(tempDir(), { request });
    for (const h of ['usual.fr', 'sends.fr', 'says.fr']) expect((await icons.get(h))?.type, h).toBe('image/png');
    const before = asked.length;
    await icons.get('says.fr');
    expect(asked).toHaveLength(before); // kept
    expect(await icons.get('none.fr')).toBeNull();
    const after = asked.length;
    await icons.get('none.fr');
    expect(asked).toHaveLength(after); // it has none: left alone
  });
  it('a cut network says nothing of the site; a site without one is asked again after a week', async () => {
    const pages = { 'https://a.fr/favicon.ico': new Error('off'), 'https://a.fr/': new Error('off') };
    const { request } = site(pages);
    const dir = tempDir();
    const icons = new Favicons(dir, { request });
    expect(await icons.get('a.fr')).toBeNull();
    pages['https://a.fr/favicon.ico'] = answer(200, PNG);
    expect((await icons.get('a.fr'))?.type).toBe('image/png');
    expect(await icons.get('b.fr')).toBeNull();
    pages['https://b.fr/favicon.ico'] = answer(200, PNG);
    expect(await icons.get('b.fr')).toBeNull();
    for (const f of fs.readdirSync(path.join(dir, 'favicons'))) fs.utimesSync(path.join(dir, 'favicons', f), 1, 1);
    expect((await icons.get('b.fr'))?.type).toBe('image/png');
  });
  it('never on an unsafe address, never in circles, nothing when working offline', async () => {
    const pages = { 'https://loop.fr/favicon.ico': answer(302, '', '/favicon.ico'), 'https://http.fr/favicon.ico': answer(302, '', 'http://http.fr/i.ico') };
    const { request, asked } = site(pages);
    const icons = new Favicons(tempDir(), { request });
    expect(await icons.get('loop.fr')).toBeNull();
    expect(asked.filter((u) => u.includes('loop.fr/favicon')).length).toBeLessThan(6);
    expect(await icons.get('http.fr')).toBeNull();
    expect(asked.some((u) => u.startsWith('http:'))).toBe(false);
    const n = asked.length;
    expect(await icons.get('other.fr', { offline: true })).toBeNull();
    expect(await icons.get('../etc')).toBeNull();
    expect(asked).toHaveLength(n);
    expect(iconsOf(`<link ${'x '.repeat(50_000)}>${'<link '.repeat(20_000)}`, 'https://a.fr/')).toEqual([]);
    expect(iconsOf('<link rel="stylesheet" href="a.css"><link rel="icon" href="javascript:alert(1)">', 'https://a.fr/')).toEqual([]);
  });
  it('a page read after a search has the name the search gave it', () => {
    const tools = [{ id: '1', name: 'connector_web_search', args: {}, output: JSON.stringify({ results: [{ title: 'Tarte aux fruits', url: 'https://a.fr/tarte' }] }) }];
    expect(titlesOf(tools).get('https://a.fr/tarte')).toBe('Tarte aux fruits');
  });
});
