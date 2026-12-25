// What the reader sees: free models never hidden behind the paid ones, faults in plain words, one library, and a first
// plugin that OpenLab itself accepts.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { costOf, pickModels } from '../../src/lib/models.ts';
import { holds, inCategory, inFolder, itemsOf } from '../../src/lib/library.ts';
import { plainFault, worthLess } from '../../server/ai/plain.mjs';
import { localizeConnector } from '../../server/builtin-labels.mjs';
import { LocalDB } from '../../server/db.mjs';
import { PluginStore } from '../../server/plugins/store.mjs';
import { tempDir } from '../security/helpers.mjs';

const model = (name, more = {}) => ({
  id: name.toLowerCase(),
  fullId: `router:${name}`,
  name,
  providerId: 'router',
  providerName: 'OpenRouter',
  isLocal: false,
  priceIn: 1,
  priceOut: 2,
  priceRequest: 0,
  context: 8000,
  ...more,
});

describe('models by price', () => {
  const list = [
    model('Paid big', { priceIn: 5, priceOut: 15, context: 200000 }),
    model('Paid small', { priceIn: 0.1, priceOut: 0.2 }),
    model('Open free', { priceIn: 0, priceOut: 0, context: 32000 }),
    model('Song maker', { priceIn: 0, priceOut: 0, priceRequest: 0.04 }),
    model('Nobody knows', { priceIn: null, priceOut: null }),
    model('Home model', { isLocal: true, providerId: 'ollama', providerName: 'Ollama', priceIn: 0, priceOut: 0 }),
  ];
  const names = (f) => pickModels(list, { query: '', where: 'any', cost: 'any', sort: 'fit', ...f }).map((m) => m.name);
  it('calls free only what is free', () => {
    expect(list.map(costOf)).toEqual(['paid', 'paid', 'free', 'paid', 'unknown', 'local']);
  });
  it('shows every free model when asked, and none that is paid', () => {
    expect(names({ cost: 'free' })).toEqual(['Open free', 'Home model']);
    expect(names({ cost: 'free', where: 'cloud' })).toEqual(['Open free']);
    expect(names({ cost: 'paid' })).not.toContain('Open free');
  });
  it('puts them by price, an unknown one last, or by context', () => {
    expect(names({ sort: 'price' })).toEqual(['Open free', 'Home model', 'Paid small', 'Paid big', 'Song maker', 'Nobody knows']);
    expect(names({ sort: 'context' }).slice(0, 2)).toEqual(['Paid big', 'Open free']);
  });
  it('finds by words of the model and of its provider', () => {
    expect(names({ query: 'free openrouter' })).toEqual(['Open free']);
    expect(names({ query: 'ollama' })).toEqual(['Home model']);
  });
});

describe('faults in plain words', () => {
  const RAW = /[{}[\]"]|https?:|127\.0\.0\.1|localhost|ECONN|wsarecv/;
  it.each([
    [
      '{"error":{"message":"Post \\"http://127.0.0.1:51234/completion\\": read tcp: wsarecv: An existing connection was forcibly closed by the remote host."}}',
      'cut',
    ],
    [Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED', message: 'connect ECONNREFUSED 127.0.0.1:11434' } }), 'off'],
    ['{"error":"model requires more system memory (12 GiB) than is available"}', 'memory'],
    ['{"error":"the input is too long: exceeds the available context size"}', 'long'],
    [Object.assign(new Error('{"error":"rate"}'), { providerStatus: 429 }), 'many'],
    [Object.assign(new Error('{"error":"x"}'), { providerStatus: 401 }), 'key'],
    [Object.assign(new Error('boom'), { providerStatus: 500 }), 'server'],
    ['{"weird":true}', 'other'],
  ])('%s', (err, kind) => {
    const f = plainFault(err, { local: true });
    expect(f.kind).toBe(kind);
    expect(f.text).not.toMatch(RAW);
    expect(f.detail).not.toBe('');
  });
  it('leaves a sentence of OpenLab as it is, and tries shorter only when it can help', () => {
    expect(plainFault('Choisissez un modèle.')).toEqual({ kind: 'other', text: 'Choisissez un modèle.', detail: '' });
    expect(['cut', 'memory', 'long', 'server'].every(worthLess)).toBe(true);
    expect(['key', 'money', 'missing', 'off'].some(worthLess)).toBe(false);
  });
});

describe('the library', () => {
  const items = itemsOf({
    artifacts: [{ id: 'a', title: 'Menu', type: 'html', updated_at: '2026-01-02', conversation_id: 'c', versions: [{ content: '<h1>Soup</h1>' }] }],
    files: [
      { id: 'f', name: 'report.pdf', family: 'pdf', created_at: '2026-01-03', origin: { kind: 'study', id: 's1', title: 'Shops' } },
      { id: 'g', name: 'photo.png', family: 'image', created_at: '2026-01-01', origin: { kind: 'project', id: 'p1', project_id: 'p1', title: 'Site' } },
    ],
    runs: [{ id: 'r', title: 'News of the day', output_text: 'Two articles', finished_at: '2026-01-04', agent_id: 'ag', conversation_id: '' }],
    conversations: [{ id: 'c', title: 'Dinner', agent_id: 'ag', project_id: 'p1' }],
  });
  const keys = (list) => list.map((i) => i.key).sort();
  it('puts together what was made and received, each in its kinds', () => {
    const of = (c, fav = []) => keys(items.filter((i) => inCategory(i, c, new Set(fav))));
    expect(of('all')).toHaveLength(4);
    expect(of('artifacts')).toEqual(['artifact:a']);
    expect(of('images')).toEqual(['file:g']);
    expect(of('documents')).toEqual(['file:f']);
    expect(of('tasks')).toEqual(['task:r']);
    expect(of('favorites', ['task:r'])).toEqual(['task:r']);
  });
  it('keeps the folders of projects, agents and studies', () => {
    const of = (kind, id) => keys(items.filter((i) => inFolder(i, { kind, id })));
    expect(of('project', 'p1')).toEqual(['artifact:a', 'file:g']);
    expect(of('agent', 'ag')).toEqual(['artifact:a', 'task:r']);
    expect(of('study', 's1')).toEqual(['file:f']);
  });
  it('is searched in the title, the text and the place it comes from', () => {
    const of = (q) => keys(items.filter((i) => holds(i, q)));
    expect(of('soup')).toEqual(['artifact:a']);
    expect(of('two articles')).toEqual(['task:r']);
    expect(of('dinner menu')).toEqual(['artifact:a']);
  });
});

it('writes a first plugin that its own check accepts, and never over another', async () => {
  const store = new PluginStore(tempDir());
  const parent = tempDir();
  const made = store.create(parent, 'Mon idée');
  const dir = made.path || made;
  expect(path.basename(dir)).toBe('mon-idee');
  expect(JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf-8'))).toMatchObject({
    id: 'mon-idee',
    name: 'Mon idée',
    permissions: { network: [], storage: false },
  });
  expect((await store.preview({ type: 'folder', path: dir })).manifest.id).toBe('mon-idee');
  expect(() => store.create(parent, 'Mon idée')).toThrow(/déjà/);
  expect(() => store.create(parent, '!')).toThrow(/nom/);
  expect(() => store.create('nowhere', 'Other')).toThrow(/introuvable/);
});

it('says how the web is really searched, whatever the database kept from older versions', () => {
  const db = new LocalDB(tempDir());
  const row = db.db.prepare("SELECT * FROM connectors WHERE id = 'web_search'").get();
  expect(localizeConnector(row).description).toMatch(/navigateur d’OpenLab/);
  expect(localizeConnector({ ...row, description: 'Mine' }).description).toBe('Mine');
  db.db.close();
});
