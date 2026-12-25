// Catalogues: what is shown of ClawHub and of the official MCP registry, and what is left out.
import { describe, expect, it } from 'vitest';
import { searchMcp, searchSkills } from '../../server/catalog.mjs';

const answer = (body) => async (url) => ({ ok: true, status: 200, url, json: async () => body });

describe('catalogues', () => {
  it('a ClawHub skill becomes something the preview can read', async () => {
    const { items, next } = await searchSkills(answer({ results: [{ slug: 'gog', displayName: 'Gog', summary: 'Agenda et mails', ownerHandle: 'auteur', downloads: 12, official: true, canonicalUrl: '/auteur/skills/gog', native: { skill: { stats: { stars: 3 }, categories: ['productivity'], isSuspicious: true } } }, { displayName: 'sans slug' }] }), { q: 'agenda' });
    expect(items).toEqual([
      { ref: '@auteur/gog', source: 'clawhub', name: 'Gog', summary: 'Agenda et mails', owner: 'auteur', official: true, downloads: 12, stars: 3, updatedAt: '', topics: ['productivity'], doubt: true, url: 'https://clawhub.ai/auteur/skills/gog' },
    ]);
    expect(next).toBe('');
  });

  it('sorts by what the source gives: a figure it does not give goes last, never as a zero', async () => {
    const asked = [];
    const list = [
      { slug: 'a', displayName: 'A', downloads: 5, native: { skill: { stats: { stars: 9 } } } },
      { slug: 'b', displayName: 'B' },
      { slug: 'c', displayName: 'C', downloads: 50, native: { skill: { stats: { stars: 0 } } } },
    ];
    const web = async (url) => (asked.push(url), { ok: true, status: 200, json: async () => ({ results: list }) });
    expect((await searchSkills(web, { q: 'x', sort: 'downloads' })).items.map((i) => i.name)).toEqual(['C', 'A', 'B']);
    expect((await searchSkills(web, { q: 'x', sort: 'stars' })).items.map((i) => [i.name, i.stars])).toEqual([['A', 9], ['C', 0], ['B', null]]);
    // Nothing typed: the whole catalogue, page after page, in the order asked for.
    const all = await searchSkills(async (url) => (asked.push(url), { ok: true, status: 200, json: async () => ({ items: [{ slug: 'd', displayName: 'D', stats: { stars: 2, downloads: 7 }, updatedAt: 1792672926676 }], nextCursor: 'suite' }) }), { sort: 'stars' });
    expect(asked.at(-1)).toMatch(/\/api\/v1\/skills\?.*sort=stars/);
    expect(all).toMatchObject({ next: 'suite', items: [{ stars: 2, downloads: 7, updatedAt: new Date(1792672926676).toISOString() }] });
  });

  it('GitHub is another source of skills, read by the same preview', async () => {
    let asked = '';
    const { items } = await searchSkills(async (url) => ((asked = url), { ok: true, status: 200, json: async () => ({ items: [{ full_name: 'qui/quoi', name: 'quoi', description: 'Fait', owner: { login: 'qui' }, stargazers_count: 4, pushed_at: '2026-12-01T00:00:00Z', topics: ['pdf'], html_url: 'https://github.com/qui/quoi' }] }) }), { q: 'pdf', source: 'github', sort: 'stars' });
    expect(asked).toMatch(/^https:\/\/api\.github\.com\/search\/repositories\?q=pdf\+SKILL\.md.*sort=stars/);
    expect(items).toMatchObject([{ ref: 'qui/quoi', source: 'github', stars: 4, downloads: null, official: false }]);
    await expect(searchSkills(async () => ({ ok: false, status: 403 }), { q: 'pdf', source: 'github' })).rejects.toThrow(/GitHub demande d’attendre/);
  });

  it('keeps only latest active MCP servers that run without a typed command', async () => {
    const active = { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true } };
    const servers = [
      { server: { name: 'io.ex/notes', description: 'Notes', version: '1.0.0', remotes: [{ type: 'streamable-http', url: 'https://mcp.ex/notes', headers: [{ name: 'Authorization', isRequired: true, isSecret: true }] }] }, _meta: active },
      { server: { name: 'io.ex/fichiers', version: '2.0.0', packages: [{ registryType: 'npm', identifier: '@ex/fichiers', version: '2.0.0', environmentVariables: [{ name: 'DOSSIER', isRequired: false }] }] }, _meta: active },
      { server: { name: 'io.ex/vieux', remotes: [{ type: 'sse', url: 'https://ex/vieux' }] }, _meta: { 'io.modelcontextprotocol.registry/official': { status: 'deprecated', isLatest: true } } },
      { server: { name: 'io.ex/python', packages: [{ registryType: 'pypi', identifier: 'x' }] }, _meta: active },
      { server: { name: 'io.ex/http', remotes: [{ type: 'streamable-http', url: 'http://ex/clair' }] }, _meta: active },
      { server: { name: 'io.ex/modele', remotes: [{ type: 'streamable-http', url: 'https://{tenant}.ex/mcp' }] }, _meta: active },
    ];
    const web = async (url) => (url.startsWith('https://api.npmjs.org/') ? { ok: true, status: 200, json: async () => ({ downloads: 321 }) } : { ok: true, status: 200, json: async () => ({ servers, metadata: { nextCursor: 'suite' } }) });
    const { items, next } = await searchMcp(web, { q: 'notes' });
    expect(next).toBe('suite');
    expect(items.map((m) => m.id)).toEqual(['io.ex/notes', 'io.ex/fichiers']);
    expect(items[0]).toMatchObject({ name: 'notes', kind: 'remote', transport: 'http', url: 'https://mcp.ex/notes', fields: [{ name: 'Authorization', required: true, secret: true }], downloads: null });
    expect(items[1]).toMatchObject({ kind: 'npm', downloads: 321, package: '@ex/fichiers@2.0.0', fields: [{ name: 'DOSSIER', required: false, secret: false }] });
  });

  it('says so when a catalogue does not answer', async () => {
    await expect(searchSkills(async () => ({ ok: false, status: 503 }), { q: 'x' })).rejects.toThrow('503');
    await expect(searchMcp(async () => { throw new TypeError('fetch failed'); }, {})).rejects.toThrow(/ne répond pas/);
  });
});
