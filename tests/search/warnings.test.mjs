// An agent must not look ready when it is not.
import { describe, expect, it } from 'vitest';
import { agentWarnings } from '../../src/lib/agentWarnings.ts';
import { adviceFor } from '../../src/components/MessageSources.tsx';

const model = { fullId: 'ollama:gpt-oss', name: 'gpt-oss', providerId: 'ollama', providerName: 'Ollama', isLocal: true };
const known = (search = {}, more = {}) => ({
  connectors: [{ id: 'web_search', search: { ready: true, code: '', message: '', engine: 'tavily', limited: false, ...search } }],
  models: [model],
  providers: [{ id: 'ollama', name: 'Ollama', kind: 'local', status: 'online', count: 1 }],
  defaults: { any: 'ollama:gpt-oss', local: '', cloud: '' },
  ...more,
});
const agent = (a) => ({ mission: '', tools: [], model: 'ollama:gpt-oss', locality: 'any', ...a });
const ids = (a, k = known()) => agentWarnings(agent(a), k).map((w) => w.id);

describe('what is said before an agent fails', () => {
  it('nothing when everything is there', () => {
    expect(ids({ mission: 'Faire une veille sur l’IA', tools: ['connector_web_search'] })).toEqual([]);
    expect(ids({ mission: 'Résumer mes documents' })).toEqual([]);
  });
  it('the tool is ticked, but the connector does not work: the reason of the backend is shown', () => {
    const [w] = agentWarnings(agent({ tools: ['connector_web_search'] }), known({ ready: false, message: 'Tavily est choisi, mais sa clé manque.' }));
    expect(w).toMatchObject({ id: 'search', place: 'connectors' });
    expect(w.text).toContain('sa clé manque');
    expect(ids({ tools: ['connector_web_search'] }, known({ limited: true }))).toEqual(['search-limited']);
    expect(ids({ tools: null, mission: 'Aider' }, known({ ready: false }))).toEqual([]);
  });
  it.each(['Faire une veille emploi', 'Repérer les offres', 'Cherche des prix', 'Suivre l’actualité', 'Search for new jobs'])('the mission « %s » needs the tool', (mission) => {
    expect(ids({ mission })).toEqual(['no-search']);
  });
  it('a model that is not there, or no model at all', () => {
    expect(agentWarnings(agent({ model: 'ollama:parti' }), known())[0].text).toMatch(/introuvable : parti · Ollama · pas installé/);
    expect(ids({ model: '', locality: 'local' })).toEqual(['model']);
    expect(ids({ model: 'ollama:parti' }, known({}, { providers: [] }))).toEqual([]);
  });
  it('a skill that is not ready, or asks for a tool the agent does not have', () => {
    const skills = [{ id: 's', name: 'PDF', enabled: true, missing: ['python'], tools: ['connector_shell_exec', 'connector_fs_'] }];
    const list = agentWarnings(agent({ skill_ids: ['s'], tools: ['connector_fs_'] }), known({}, { skills }));
    expect(list.map((w) => w.id)).toEqual(['skill-s', 'skill-tools-s']);
    expect(list[1].text).toMatch(/lancer des commandes\. Cochez/);
  });
});

it('the advice about the search is shown once for each conversation', () => {
  const m = (id, status, engine = 'duckduckgo') => ({ id, meta: { search: { status, engine, sources: [] } } });
  expect(adviceFor([{ id: '1', meta: null }, m('2', 'ok'), m('3', 'empty', 'tavily'), m('4', 'empty'), m('5', 'empty')])).toBe('4');
  expect(adviceFor([])).toBeUndefined();
});
