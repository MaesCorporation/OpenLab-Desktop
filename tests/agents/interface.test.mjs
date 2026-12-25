// The rules behind the screens of an agent: three words for a tool, a schedule chosen without writing, files brought in.
import { afterEach, describe, expect, it } from 'vitest';
import { presetOf, toolWord, withTool } from '../../src/lib/toolWords.ts';
import { fromSentence, toSentence } from '../../src/lib/when.ts';
import { readable, targetOf } from '../../src/lib/mdFiles.ts';
import { languageSeen, narrow, noFilters } from '../../src/lib/catalog.ts';
import { parseNaturalSchedule } from '../../server/scheduler/cron.mjs';
import { ruleOf } from '../../server/agents/freedom.mjs';
import { fakeModel, startWithModel } from '../proactive/helpers.mjs';

const agent = (more = {}) => ({ tools: ['connector_web_search', 'browser_', 'sandbox_'], perms: {}, freedom: { level: 'ask' }, execution_mode: 'Auto', ...more });
const KNOWN = ['connector_web_search', 'browser_', 'sandbox_', 'connector_fs_'];

/** Looks like a key and is none: put together here, so that the repository never holds such a text. */
const KEY = ['sk', 'proj', Array.from({ length: 40 }, (_, n) => 'aB3dE7gH'[n % 8]).join('')].join('-');

describe('a tool in three words', () => {
  it('says what really happens: the tool taken away, its rule, or the level of freedom', () => {
    expect(toolWord(agent(), 'connector_fs_')).toBe('no');
    expect(toolWord(agent(), 'connector_web_search')).toBe('always'); // reading is free when it asks before acting
    expect(toolWord(agent(), 'browser_')).toBe('ask');
    expect(toolWord(agent({ freedom: { level: 'free' } }), 'browser_')).toBe('always');
    expect(toolWord(agent({ perms: { browser_: 'deny' } }), 'browser_')).toBe('no');
    expect(toolWord(agent({ execution_mode: 'Demander' }), 'connector_web_search')).toBe('ask');
    expect(toolWord(agent({ freedom: { level: 'read' } }), 'browser_')).toBe('ask');
  });

  it('writes the least that says it, and one press takes a lasting permission back', () => {
    const a = agent();
    const given = { ...a, ...withTool(a, 'browser_', 'always', KNOWN) };
    expect(given.perms).toEqual({ browser_: { rule: 'always', hosts: [], folders: [], until: '' } });
    expect(ruleOf(given.perms, 'browser_click').rule).toBe('always'); // the server reads the same thing
    const back = { ...given, ...withTool(given, 'browser_', 'ask', KNOWN) };
    expect(back.perms).toEqual({});
    expect(toolWord(back, 'browser_')).toBe('ask');
    // Forbidden: the tool is gone, or refused when the agent has them all.
    expect(withTool(a, 'browser_', 'no', KNOWN)).toEqual({ tools: ['connector_web_search', 'sandbox_'], perms: {} });
    expect(withTool(agent({ tools: null }), 'browser_', 'no', KNOWN)).toEqual({ perms: { browser_: 'deny' } });
    // In full freedom, "ask" has to be written, "always" has not.
    const free = agent({ freedom: { level: 'free' } });
    expect(withTool(free, 'browser_', 'ask', KNOWN).perms).toEqual({ browser_: 'ask' });
    expect(withTool(free, 'browser_', 'always', KNOWN).perms).toEqual({});
    expect(presetOf(a)).toBe('ask');
    expect(presetOf(given)).toBe('custom');
  });
});

describe('a schedule chosen without writing', () => {
  it('each choice makes a sentence that OpenLab understands, and is found again', () => {
    for (const w of [
      { every: 'day', at: '08:00', day: 1 },
      { every: 'workdays', at: '07:30', day: 1 },
      { every: 'week', at: '09:00', day: 1 },
      { every: 'week', at: '18:15', day: 0 },
      { every: 'month', at: '10:00', day: 1 },
      { every: 'hour', at: '08:00', day: 1 },
    ]) {
      const said = toSentence(w);
      const plan = parseNaturalSchedule(said);
      expect([said, Boolean(plan)]).toEqual([said, true]);
      expect(fromSentence(said)).toEqual(w);
      // An agent that exists gives its schedule as a cron line.
      expect(fromSentence(plan.cron)).toEqual(w);
    }
  });
  it('what is finer keeps its own words', () => {
    for (const t of ['toutes les 15 minutes', 'chaque lundi et jeudi à 9h', '*/5 * * * *', '']) expect([t, fromSentence(t).every]).toEqual([t, 'other']);
    expect(fromSentence('every monday at 9am')).toEqual({ every: 'week', at: '09:00', day: 1 });
  });
});

describe('Markdown files brought in', () => {
  const targets = [
    { key: 'AGENT', name: 'AGENT.md' },
    { key: 'SOUL', name: 'SOUL.md' },
    { key: 'MEMORY', name: 'MEMORY.md' },
    { key: 'h1/AGENT', name: 'AGENT.md', of: 'Comptable' },
  ];
  it('each one finds its place by its name and its folder, and nothing is guessed', () => {
    expect(targetOf('agent.md', targets)).toBe('AGENT');
    expect(targetOf('mon-agent/SOUL.markdown', targets)).toBe('SOUL');
    expect(targetOf('mon-agent/sous-agents/comptable/AGENT.md', targets)).toBe('h1/AGENT');
    expect(targetOf('mon-agent/sous-agents/Inconnu/AGENT.md', targets)).toBe('');
    expect(targetOf('notes.md', targets)).toBe('');
  });
  it('only texts of a reasonable size are read; the others are said', async () => {
    const file = (text, size = text.length) => ({ size, text: async () => text });
    const r = await readable([
      { path: 'x/SOUL.md', file: file('\uFEFFa\r\nb') },
      { path: 'x/photo.png', file: file('') },
      { path: 'x/grand.md', file: file('', 300 * 1024) },
      { path: 'x/node_modules/y/README.md', file: file('z') },
    ]);
    expect(r.files).toEqual([{ path: 'x/SOUL.md', text: 'a\nb' }]);
    expect(r.left).toEqual([
      { path: 'x/grand.md', why: 'size' },
      { path: 'x/photo.png', why: 'kind' },
    ]);
  });
});

describe('the catalogue on the screen', () => {
  const skill = (name, more = {}) => ({ type: 'skill', ref: name, source: 'clawhub', name, summary: '', owner: '', official: false, downloads: null, stars: null, updatedAt: '', topics: [], doubt: false, url: '', ...more });
  const server = (name, kind, fields = []) => ({ type: 'mcp', id: name, name, description: '', version: '', website: '', owner: '', updatedAt: '', downloads: null, stars: null, kind, fields });
  it('filters and sorts on what is known, never on what is not', () => {
    const all = [skill('b', { stars: 1 }), skill('a', { downloads: 5, official: true, topics: ['data'] }), server('local', 'npm'), server('loin', 'remote', [{ name: 'CLE', required: true, secret: true }])];
    const names = (f) => narrow(all, { ...noFilters(), ...f }).map((e) => e.name);
    expect(names({ sort: 'name' })).toEqual(['a', 'b', 'local', 'loin']);
    expect(names({ sort: 'downloads' })[0]).toBe('a');
    expect(names({ where: 'local' })).toEqual(['local']);
    expect(names({ official: true })).toEqual(['a']);
    expect(names({ topic: 'data' })).toEqual(['a']);
    expect(names({ open: true })).toEqual(['b', 'a', 'local']);
  });
  it('tells the language of a description only when it can', () => {
    expect(languageSeen('Create and read the files of your calendar')).toBe('en');
    expect(languageSeen('Créer et lire les fichiers de votre agenda')).toBe('fr');
    expect(languageSeen('PDF')).toBe('');
  });
});

describe('the Markdown page, on the server', () => {
  const open = [];
  afterEach(async () => {
    for (const close of open.splice(0)) await close();
  });
  it('shows what an import would change, puts both texts together without losing a line, and exports without a key', async () => {
    const model = await fakeModel(() => 'Bien.');
    const { close, api } = await startWithModel(model);
    open.push(close, () => model.close());
    const { items } = await api('POST', '/api/proactive/agents/look', {
      items: [
        { before: 'un\ndeux\ntrois', text: 'un\nDEUX\ntrois\nquatre' },
        { before: '', text: `cle : ${KEY}` },
      ],
    });
    expect(items[0].secret).toBe(false);
    expect(items[0].lines.map((l) => l.t + l.text)).toEqual([' un', '-deux', '+DEUX', ' trois', '+quatre']);
    expect(items[0].both).toBe('un\ndeux\nDEUX\ntrois\nquatre');
    expect(items[1].secret).toBe(true);
    const spec = { name: 'Compta', mission: 'Lire mes factures.', tool_notes: `cle : ${KEY}`, helpers: [{ id: 'h1', name: 'Vérificateur', does: '', mission: 'Vérifier.', model: '', context: 'shared', on: true }] };
    const zip = await api('POST', '/api/proactive/agents/archive', { spec, texts: {}, memories: '- Aime le court' });
    expect(zip.name).toBe('Compta - fichiers.zip');
    const { default: JSZip } = await import('jszip');
    const z = await JSZip.loadAsync(Buffer.from(zip.dataBase64, 'base64'));
    expect(Object.keys(z.files).filter((n) => !n.endsWith('/')).sort()).toEqual(['AGENT.md', 'MEMORY.md', 'SOUL.md', 'TESTS.md', 'TOOLS.md', 'sous-agents/Vérificateur/AGENT.md', 'sous-agents/Vérificateur/SOUL.md']);
    expect(await z.file('AGENT.md').async('string')).toContain('Lire mes factures.');
    expect(await z.file('TOOLS.md').async('string')).not.toContain('sk-proj-abcdef');
  });
});
