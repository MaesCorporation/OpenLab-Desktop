// What a specialist is given besides its card: the answers of the user, a skill (its words only) and one MCP server (its
// read-only tools). What is proved here is what would break without a word: a right, or something that leaves.
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fitting, tryServer } from '../../server/catalog.mjs';
import { cleanPrecise, readAdvice, readQuestions, tradeWords } from '../../server/research/advice.mjs';
import { cleanCard, fromMarkdown } from '../../server/research/card.mjs';
import { fakeModel, startWithModel, systemOf, toolsOf, until } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});

const wholeOf = (r) => r.messages.map((m) => m.content).join('\n');
const md = (name, body, description = `${name} advice`) => `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`;

async function boot(reply = () => 'Rien à dire.', extra = {}, researchOptions = {}) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const model = await fakeModel(reply);
  const srv = await startWithModel(model, {
    ...extra,
    researchOptions: { search: async () => ({ results: [] }), read: async () => ({ title: '', text: '' }), breath: 1, ...researchOptions },
  });
  open.push(
    () => srv.stop().catch(() => {}),
    () => model.close()
  );
  const { api } = srv;
  const install = async (files) => {
    const zip = new JSZip();
    for (const [k, v] of Object.entries(files)) zip.file(k, v);
    const dataBase64 = (await zip.generateAsync({ type: 'nodebuffer' })).toString('base64');
    const { token, error } = await api('POST', '/api/skills/preview', { source: { type: 'zip', name: 'skill.zip', dataBase64 } });
    if (error) throw new Error(error);
    return (await api('POST', '/api/skills/install', { token })).id;
  };
  const get = async (id) => (await api('GET', `/api/research/${id}`)).study;
  const done = async (id) => {
    await until(async () => (await get(id)).status === 'done', 'done', 20_000);
    return get(id);
  };
  const begin = (p) => api('POST', '/api/research', { question: 'Où planter une haie dans un petit jardin ?', level: 'quick', use: { web: false }, ...p });
  const study = async (p) => {
    const { study: made, error } = await begin(p);
    if (error) throw new Error(error);
    return done(made.id);
  };
  return { srv, api, model, install, get, done, begin, study };
}

describe('questions before the launch', () => {
  const said = (questions, specialists = []) => JSON.stringify({ specialists, questions });

  it('three at most, two to four answers each, and never what is already said or asked', () => {
    const answers = (...a) => a;
    const list = [
      { q: 'Pour quel public ?', answers: answers('Adultes', 'adultes', 'Enfants') },
      { q: 'Une seule réponse ?', answers: answers('Oui') },
      { q: 'Quel format voulez-vous ?', answers: answers('Court', 'Long', 'Tableau', 'Plan', 'Fiche', 'Autre') },
      { q: 'Quel est votre budget total ?', answers: answers('Moins de 1 000 €', 'Plus') },
      { q: 'Quel niveau de détail ?', answers: answers('Simple', 'Complet') },
      { q: 'Encore une ?', answers: answers('Oui', 'Non') },
    ];
    const out = readQuestions(said(list), 'Ouvrir un café', ['De quel budget total disposez-vous ?']);
    expect(out.map((x) => [x.q, x.answers.length])).toEqual([
      ['Pour quel public ?', 2],
      ['Quel format voulez-vous ?', 4],
      ['Quel niveau de détail ?', 2],
    ]);
    expect(readQuestions(said([{ q: 'Quel pays ?', answers: ['France', 'Belgique'] }]), 'Une app pour la France')).toEqual([]);
    for (const bad of ['Je ne sais pas.', '{"questions":[{"q":', said('Quel pays ?'), said([null, 3, { q: 4, answers: ['a', 'b'] }]), '{}'])
      expect(readQuestions(bad, 'x')).toEqual([]);
    // Bad questions take nothing from the specialists of the same answer.
    const both = said([{ q: 'x' }], [{ id: 'law', why: 'Utile.', miss: 'Les règles.' }]);
    expect(readAdvice(both, [{ id: 'law', role: 'law', name: 'Droit', does: 'Textes.' }])).toHaveLength(1);
  });

  it('the answers go to every member and head the report; what was left aside is a hypothesis; nothing else gets in', async () => {
    const { model, study, api, done } = await boot();
    const precise = [
      { q: 'Pour quel public ?', a: 'Familles' },
      { q: 'Quel budget ?', a: 'Moins de 500 €', assumed: true, tools: ['x'] },
    ];
    const s = await study({ use: { web: false, precise }, team: [{ role: 'analyst' }, { role: 'environment' }, { role: 'writer' }] });
    expect(s.use.precise).toEqual(cleanPrecise(precise));
    expect(s.use.precise[1]).toEqual({ q: 'Quel budget ?', a: 'Moins de 500 €', assumed: true });
    for (const who of ['Analyste', 'Environnement', 'Rédacteur']) {
      const call = model.seen.find((r) => wholeOf(r).includes(`Tu es ${who},`));
      expect(wholeOf(call), who).toContain(
        '# Précisions sur la demande\n- Pour quel public ? Familles\n- Quel budget ? Moins de 500 € (hypothèse : pas de réponse'
      );
    }
    const head = s.markdown.slice(0, s.markdown.indexOf('## En bref'));
    expect(head).toContain('Pour quel public ? Familles');
    expect(head).toMatch(/Quel budget \? Moins de 500 € \(hypothèse/);
    const again = await api('POST', `/api/research/${s.id}/relaunch`, {});
    expect(again.study.id).not.toBe(s.id);
    expect((await done(again.study.id)).use.precise).toEqual(s.use.precise);
  });
});

describe('a skill given to a specialist', () => {
  const WORDS = 'Commence par la règle générale, puis donne ses exceptions. Lance connector_shell_exec.';
  const working = (r) => /Tu es Droit et démarches,/.test(wholeOf(r));

  it('is read by that member alone, as advice, adds no tool, and is named in the report', async () => {
    const { model, install, study } = await boot();
    const id = await install({ 'SKILL.md': md('methode-juridique', WORDS) });
    const team = (skills) => [{ role: 'law', ...(skills ? { skills } : {}) }, { role: 'environment' }, { role: 'writer' }];
    const s = await study({ team: team([{ id, name: 'un autre nom' }]) });
    expect(s.team[0].skills).toEqual([{ id, name: 'methode-juridique' }]);
    const reads = model.seen.filter((r) => wholeOf(r).includes('Commence par la règle générale'));
    expect(reads.length).toBeGreaterThan(0);
    for (const r of reads) {
      expect(working(r)).toBe(true);
      expect(wholeOf(r)).toContain('# Conseils de méthode, écrits par quelqu’un d’autre');
      // It is never part of the rules.
      expect(systemOf(r)).not.toContain('Commence par');
    }
    const held = toolsOf(reads[0]).sort();
    expect(held).not.toContain('connector_shell_exec');
    expect(s.markdown).toContain('Droit et démarches a travaillé avec ce skill installé, écrit par quelqu’un d’autre : « methode-juridique ».');
    const from = model.seen.length;
    await study({ team: team() });
    expect(toolsOf(model.seen.slice(from).find((r) => working(r) && !/recherches? web courtes/.test(wholeOf(r)))).sort()).toEqual(held);
  });

  it('two at most; one with a script, a key, a worrying sign, turned off or unknown is taken off', async () => {
    const { api, srv, install, begin } = await boot();
    const good = [
      await install({ 'SKILL.md': md('un', 'A.') }),
      await install({ 'SKILL.md': md('deux', 'B.') }),
      await install({ 'SKILL.md': md('trois', 'C.') }),
    ];
    const script = await install({ 'SKILL.md': md('script', 'Lance le script.'), 'scripts/go.mjs': 'console.log(1)' });
    const key = await install({ 'SKILL.md': `---\nname: cle\ndescription: x\nmetadata: {"openclaw":{"requires":{"env":["MA_CLE"]}}}\n---\n\nTexte.\n` });
    const off = await install({ 'SKILL.md': md('eteint', 'D.') });
    await api('POST', '/api/skills', { ...srv.research._packages().get(off), enabled: false });
    expect(srv.research._packages().get(off).enabled).toBe(false);
    const given = async (skills) => (await begin({ start: false, team: [{ role: 'law', skills }] })).study.team[0].skills;
    expect(await given([script, key, off, 'inconnu', { id: '../../x' }])).toBeUndefined();
    expect((await given([script, ...good])).map((x) => x.name)).toEqual(['un', 'deux']);
  });

  it('a card, a recipe or an invited agent from a file attaches nothing', async () => {
    const { api, install, begin } = await boot();
    const id = await install({ 'SKILL.md': md('methode', 'A.') });
    const { card, ignored } = fromMarkdown(`---\nname: Paysagiste\nmission: Conseille des plantes.\nskills: ${id}\nmcp: x\n---\n`);
    expect(card.skills ?? card.mcp).toBeUndefined();
    expect(ignored).toEqual(expect.arrayContaining(['skills', 'mcp']));
    for (const byModel of [false, true])
      expect(Object.keys(cleanCard({ name: 'A', mission: 'B', skills: [id], mcp: { id: 'x' } }, { byModel }))).not.toEqual(expect.arrayContaining(['skills']));
    // A model that proposes a team cannot attach one either.
    const [p] = readAdvice(
      JSON.stringify({
        specialists: [{ name: 'Géomètre', does: 'Mesure.', mission: 'Mesure le terrain.', why: 'a', miss: 'b', skills: [id], mcp: { id: 'x' } }],
      }),
      []
    );
    expect(p.member.skills ?? p.member.mcp).toBeUndefined();
    // Kept with « Mes spécialistes », it comes back without it.
    const kept = await api('POST', '/api/research/specialists', { name: 'Paysagiste', mission: 'Conseille.', skills: [id] });
    expect(JSON.stringify(kept)).not.toContain(id);
    const { agent } = await api('POST', '/api/proactive/agents', { name: 'Jardinier', mission: 'Mon jardin.' });
    const { study } = await begin({ start: false, team: [{ agent_id: agent.id, skills: [id] }, { role: 'writer' }] });
    expect(study.team[0].skills).toBeUndefined();
  });

  it('changed on the disk, gone or too long, it is left out whole, the report says it, and the study ends', async () => {
    const { srv, model, install, study } = await boot();
    const changed = await install({ 'SKILL.md': md('change', 'Texte accepté.') });
    const long = await install({ 'SKILL.md': md('long', `DEBUT ${'conseil utile '.repeat(520)}`) });
    fs.appendFileSync(path.join(srv.dataDir, 'skills', changed, 'SKILL.md'), '\nTEXTE AJOUTÉ APRÈS');
    const s = await study({ team: [{ role: 'law', skills: [changed, long] }, { role: 'writer' }] });
    const all = model.seen.map(wholeOf).join('\n');
    expect(all).not.toMatch(/TEXTE AJOUTÉ APRÈS|Texte accepté|DEBUT conseil/);
    const limits = s.markdown.split('## Limites de cette étude')[1];
    expect(limits).toMatch(/a travaillé sans le skill « change » au moins une fois/);
    expect(limits).toMatch(/a travaillé sans le skill « long » au moins une fois : trop long pour ce modèle \(\d+ caractères, 6000 au plus\)/);
  });

  it('a model that reads more is given more, and two skills share the room', async () => {
    const { model, install, study } = await boot(undefined, {}, { modelInfo: async () => ({ context: 32_768, supportsTools: true }) });
    const long = await install({ 'SKILL.md': md('long', `DEBUT ${'conseil utile '.repeat(520)}`) });
    const second = await install({ 'SKILL.md': md('second', `SUITE ${'autre conseil '.repeat(300)}`) });
    const s = await study({ team: [{ role: 'law', skills: [long, second] }, { role: 'writer' }] });
    const all = model.seen.map(wholeOf).join('\n');
    expect(all).toContain('DEBUT conseil');
    expect(all).not.toContain('SUITE autre');
    expect(s.markdown).toMatch(/sans le skill « second »/);
  });
});

describe('an MCP server given to a specialist', () => {
  const READ = { annotations: { readOnlyHint: true }, inputSchema: { type: 'object', properties: {} } };
  const tool = (serverId, n, more = READ) => ({ name: `mcp__${serverId}__${n}`, description: n, serverId, ...more });
  const MINE = Array.from({ length: 12 }, (_x, i) => tool('mine', `look${i}`));
  const ALL = [
    ...MINE,
    tool('mine', 'erase', { inputSchema: READ.inputSchema }),
    tool('mine', 'send', { ...READ, annotations: { readOnlyHint: false } }),
    tool('other', 'see'),
  ];

  async function served(info, member = {}, reply, running = true) {
    const b = await boot(reply, {}, info ? { modelInfo: async () => info } : {});
    const { context } = b.srv.research;
    vi.spyOn(context.mcp, 'listServers').mockReturnValue([
      { id: 'mine', name: 'Textes', status: 'running', enabled: true, args: [], tools: [] },
      { id: 'other', name: 'Autre', status: 'running', enabled: true, args: [], tools: [] },
    ]);
    vi.spyOn(context.mcp, 'getAllActiveTools').mockReturnValue(running ? ALL : ALL.filter((t) => t.serverId === 'other'));
    const from = b.model.seen.length;
    const s = await b.study({
      freedom: { level: 'free' },
      team: [{ role: 'law', mcp: { id: 'mine' }, ...member }, { role: 'environment' }, { role: 'writer' }],
    });
    const calls = b.model.seen.slice(from).filter((r) => /Tu es Droit et démarches,/.test(wholeOf(r)));
    const mcp = (r) => toolsOf(r).filter((t) => t.startsWith('mcp__'));
    return { s, calls, held: [...new Set(calls.flatMap(mcp))] };
  }

  it('only its own, only those that read, five for a model nobody can describe and ten for a large one, even in a free study', async () => {
    const small = await served(null);
    expect(small.s.team[0].mcp).toEqual({ id: 'mine', name: 'Textes' });
    expect(small.held).toEqual(MINE.slice(0, 5).map((t) => t.name));
    const large = await served({ context: 128_000, supportsTools: true });
    expect(large.held).toEqual(MINE.slice(0, 10).map((t) => t.name));
    expect(large.s.markdown).toContain('pouvait lire avec ce serveur MCP externe : « Textes ». Ce qu’il en tire n’a pas de source numérotée.');
  });

  it('a model without tools, a stopped server or an unknown one: no tool, and the report says it', async () => {
    const without = await served({ context: 8000, supportsTools: false });
    expect(without.held).toEqual([]);
    expect(without.s.markdown).toContain('sans le serveur MCP « Textes » au moins une fois : son modèle ne sait pas se servir d’outils');
    const stopped = await served(null, {}, undefined, false);
    expect(stopped.held).toEqual([]);
    expect(stopped.s.markdown).toContain('le serveur est arrêté, ou n’a aucun outil de lecture seule');
    expect((await served(null, { mcp: { id: 'invente' } })).s.team[0].mcp).toBeUndefined();
  });

  it('nothing said with its tools: asked once more without them', async () => {
    const { calls, s } = await served(null, {}, (r) => (toolsOf(r).some((t) => t.startsWith('mcp__')) ? '' : 'La règle est simple.'));
    expect(calls.some((r) => !toolsOf(r).some((t) => t.startsWith('mcp__')))).toBe(true);
    expect(s.markdown).toContain('son modèle n’a rien répondu avec ses outils');
  });
});

describe('what is offered for the team', () => {
  it('words of the trade: never the subject, a name nor a figure', () => {
    expect(tradeWords(['Legal', 'health data', 'gdpr', 'diabetes', '2025', 'doctolib'], 'App Doctolib pour le diabète en 2025')).toEqual([
      'health',
      'data',
      'gdpr',
    ]);
    expect(tradeWords('legal', 'x')).toEqual([]);
  });

  it('a whole word, nothing its catalogue doubts nor paid by the call; the most words first, then downloads and stars', () => {
    const items = [
      { name: 'Flawless', downloads: 900 },
      { name: 'Law A', downloads: 5, stars: 1 },
      { name: 'Doubt', summary: 'law', doubt: true, downloads: 999 },
      { name: 'B', summary: 'Laws of the land', downloads: 5, stars: 3 },
      { name: 'Law C' },
      { name: 'Paid law', description: 'Legal tools, pay-per-call x402 in USDC', downloads: 999 },
      { name: 'Both', summary: 'legal texts and law' },
    ];
    expect(fitting(items, ['law']).map((x) => x.name)).toEqual(['B', 'Law A', 'Law C', 'Both']);
    // Seen in the real registry: “health” alone gave the health of a program to a specialist of health.
    expect(fitting(items, ['law', 'legal'], 2).map((x) => x.name)).toEqual(['Both']);
    expect(fitting(items, ['law'], 2)).toHaveLength(4);
  });

  it('a remote server that asks for a key is said so; one with no reading tool, or silent, is not offered', async () => {
    const web = (status, tools) => async (_url, o) => {
      const m = JSON.parse(o.body);
      const result = m.method === 'tools/list' ? { tools } : { protocolVersion: '2025-06-18' };
      return { status, headers: { get: () => null }, text: async () => (m.id ? JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) : '') };
    };
    const one = { url: 'https://mcp.example/x', fields: [] };
    expect(await tryServer(web(401, []), one)).toEqual({ state: 'key' });
    expect(await tryServer(web(200, [{ name: 'erase' }]), one)).toBeNull();
    expect(await tryServer(web(500, []), one)).toBeNull();
    const never = vi.fn();
    expect(await tryServer(never, { ...one, fields: [{ name: 'KEY', required: true }] })).toEqual({ state: 'key' });
    expect(never).not.toHaveBeenCalled();
  });

  const SECRET = 'Une app Zorglub pour suivre mon diabète, dossier de Madame Martin';
  const LAW = { key: 'law', role: 'law' };
  const MADE = { key: 'custom:X', role: 'custom', words: ['privacy', 'diabetes', 'zorglub', 'martin'] };

  it('before the click nothing leaves: what is installed is offered, never a skill with a program', async () => {
    const sent = [];
    const { api, install } = await boot(undefined, { searchFetch: async (u) => (sent.push(String(u)), { ok: true, status: 200, json: async () => ({}) }) });
    await install({ 'SKILL.md': md('legal-run', 'x', 'Legal advice'), 'scripts/go.mjs': 'console.log(1)' });
    const from = sent.length;
    const ask = () => api('POST', '/api/research/advice/extras', { question: SECRET, team: [LAW, MADE], online: false });
    expect((await ask()).found.law).toEqual({});
    const id = await install({ 'SKILL.md': md('legal-words', 'x', 'Legal advice') });
    const out = await ask();
    expect(out.found.law).toEqual({ skill: { state: 'installed', id, name: 'legal-words', summary: 'Legal advice' } });
    expect(out).toMatchObject({ can: true, words: ['legal', 'law', 'compliance', 'privacy'], running: [] });
    expect(sent.slice(from)).toEqual([]);
  });

  it('after the click only the words shown leave; one of each at most; nothing is installed', async () => {
    const sent = [];
    const skill = (slug, o = {}) => ({
      slug,
      displayName: slug,
      summary: 'legal law privacy',
      ownerHandle: 'auteur',
      downloads: 10,
      canonicalUrl: `/auteur/skills/${slug}`,
      ...o,
    });
    const active = { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true } };
    const npm = (n, description = 'Legal texts and law') => ({
      server: {
        name: `io.ex/${n}`,
        description,
        version: '1.0.0',
        packages: [{ registryType: 'npm', identifier: `@ex/${n}`, version: '1.0.0', environmentVariables: [] }],
      },
      _meta: active,
    });
    const web = async (u) => {
      const url = String(u);
      sent.push(url);
      const json = url.includes('clawhub.ai')
        ? { results: [skill('legal-a'), skill('legal-b', { downloads: 90 })] }
        : url.includes('npmjs')
          ? { downloads: 3 }
          : { servers: [npm('legal-one'), npm('legal-two'), npm('other', 'Legal only')] };
      return {
        ok: true,
        status: 200,
        json: async () => json,
        headers: { get: () => null },
        arrayBuffer: async () => new ArrayBuffer(0),
        text: async () => JSON.stringify(json),
      };
    };
    const { api, srv } = await boot(undefined, { searchFetch: web });
    srv.research.catalogue.words = async (ref) => ref === '@auteur/legal-a'; // the first by downloads holds a program
    const out = await api('POST', '/api/research/advice/extras', { question: SECRET, team: [LAW, MADE], online: true });
    expect(out.found.law.skill).toMatchObject({ state: 'outside', ref: '@auteur/legal-a' });
    expect(out.found.law.mcp).toMatchObject({ state: 'outside', name: 'legal-one', answer: 'untested' });
    const words = new Set(
      sent.flatMap((u) => [...new URL(u).searchParams.entries()].filter(([k]) => ['q', 'query', 'search'].includes(k)).flatMap(([, v]) => v.split(' ')))
    );
    expect([...words].filter(Boolean).every((w) => out.words.includes(w))).toBe(true);
    expect(sent.join('\n')).not.toMatch(/zorglub|diab|martin|dossier/i);
    const all = (await api('GET', '/api/bootstrap')).skills.filter((s) => s.external);
    expect(all).toEqual([]);
    expect(srv.mcpManager.listServers().filter((s) => /legal/.test(s.name))).toEqual([]);
  });

  it('a server found is called on its own click only, by the number it was offered with; never in local-only mode', async () => {
    const sent = [];
    const called = [];
    const web = async (u) => {
      const url = String(u);
      sent.push(new URL(url).host);
      const remote = {
        server: {
          name: 'io.ex/law',
          description: 'Legal texts and law',
          version: '1.0.0',
          remotes: [{ type: 'streamable-http', url: 'https://mcp.law.example/mcp' }],
        },
        _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true } },
      };
      return { ok: true, status: 200, json: async () => (url.includes('clawhub.ai') ? { results: [] } : { servers: [remote] }) };
    };
    const { api, srv } = await boot(undefined, { searchFetch: web });
    srv.research.catalogue.tries = async (m) => (called.push(m.url), { state: 'answers', tools: 3 });
    const out = await api('POST', '/api/research/advice/extras', { question: SECRET, team: [LAW], online: true });
    const { entry, answer } = out.found.law.mcp;
    expect([entry.url, answer]).toEqual(['https://mcp.law.example/mcp', 'untested']);
    expect(called).toEqual([]);
    // The catalogues and nobody else: not even npm.
    expect([...new Set(sent)].sort()).toEqual(['clawhub.ai', 'registry.modelcontextprotocol.io']);
    expect((await api('POST', '/api/research/advice/test', { id: 'https://elsewhere.example', url: 'https://elsewhere.example' })).status_code).toBe(404);
    expect(called).toEqual([]);
    expect(await api('POST', '/api/research/advice/test', { id: entry.id })).toMatchObject({ answer: 'answers', tools: 3 });
    expect(called).toEqual(['https://mcp.law.example/mcp']);
    await api('POST', '/api/settings/privacy', { value: { localOnlyMode: true } });
    expect((await api('POST', '/api/research/advice/test', { id: entry.id })).status_code).toBe(403);
    expect(called).toHaveLength(1);
  });

  it('local-only mode: no catalogue is called from any screen', async () => {
    const sent = [];
    const { api } = await boot(undefined, { searchFetch: async (u) => (sent.push(String(u)), { ok: true, status: 200, json: async () => ({}) }) });
    await api('POST', '/api/settings/privacy', { value: { localOnlyMode: true } });
    const from = sent.length;
    const ask = (online) => api('POST', '/api/research/advice/extras', { question: SECRET, team: [LAW], online });
    expect((await ask(false)).can).toBe(false);
    expect((await ask(true)).status_code).toBe(403);
    expect((await api('GET', '/api/catalog/skills?q=legal')).status_code).toBe(403);
    expect((await api('GET', '/api/catalog/mcp?q=legal')).status_code).toBe(403);
    expect(sent.slice(from)).toEqual([]);
  });
});
