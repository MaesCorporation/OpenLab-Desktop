// Catalogues: what is shown of ClawHub and of the official MCP registry, and what is left out.
import { describe, expect, it } from 'vitest';
import { searchMcp, searchSkills } from '../../server/catalog.mjs';

const answer = (body) => async (url) => ({ ok: true, status: 200, url, json: async () => body });

describe('catalogues', () => {
  it('a ClawHub skill becomes something the preview can read', async () => {
    const items = await searchSkills(answer({ results: [{ slug: 'gog', displayName: 'Gog', summary: 'Agenda et mails', ownerHandle: 'auteur', downloads: 12, official: true, canonicalUrl: '/auteur/skills/gog' }, { displayName: 'sans slug' }] }), 'agenda');
    expect(items).toEqual([{ ref: '@auteur/gog', name: 'Gog', summary: 'Agenda et mails', owner: 'auteur', official: true, downloads: 12, url: 'https://clawhub.ai/auteur/skills/gog' }]);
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
    const items = await searchMcp(answer({ servers }), 'notes');
    expect(items.map((m) => m.id)).toEqual(['io.ex/notes', 'io.ex/fichiers']);
    expect(items[0]).toMatchObject({ name: 'notes', kind: 'remote', transport: 'http', url: 'https://mcp.ex/notes', fields: [{ name: 'Authorization', required: true, secret: true }] });
    expect(items[1]).toMatchObject({ kind: 'npm', package: '@ex/fichiers@2.0.0', fields: [{ name: 'DOSSIER', required: false, secret: false }] });
  });

  it('says so when a catalogue does not answer', async () => {
    await expect(searchSkills(async () => ({ ok: false, status: 503 }), 'x')).rejects.toThrow('503');
  });
});
