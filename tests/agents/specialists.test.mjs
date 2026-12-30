// The ready-made helpers of an agent, and one written from a sentence.
import { afterEach, expect, it, vi } from 'vitest';
import { fakeModel, startWithModel } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});
const boot = async (reply) => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const model = await fakeModel(reply);
  const srv = await startWithModel(model);
  open.push(() => srv.stop(), () => model.close());
  return srv.api;
};

it('gives the list, and writes a card from one sentence', async () => {
  const api = await boot(() => 'NOM : Conseiller aides\nFAIT : Trouve les aides aux entreprises.\nMISSION : Cherche les aides publiques. Dis leurs limites.');
  const list = await api('GET', '/api/specialists');
  expect(list.base.map((r) => r.name)).toEqual(['Chercheur', 'Analyste', 'Critique', 'Vérificateur', 'Rédacteur']);
  expect(list.experts.slice(0, 8).map((r) => r.name)).toEqual(['Environnement', 'Finance', 'Droit et démarches', 'Santé du quotidien', 'Marketing', 'Immobilier', 'Emploi', 'Cyberdéfense']);
  expect((await api('POST', '/api/specialists', { text: 'quelqu’un qui connaît les aides aux entreprises' })).specialist).toEqual({
    role: 'custom',
    name: 'Conseiller aides',
    does: 'Trouve les aides aux entreprises.',
    mission: 'Cherche les aides publiques. Dis leurs limites.',
  });
  // They are not agents.
  expect((await api('GET', '/api/proactive/agents')).agents).toEqual([]);
});

it('gives a card all the same when the model answers something else, and refuses an empty wish', async () => {
  const api = await boot(() => 'Bonjour !');
  expect((await api('POST', '/api/specialists', { text: 'un expert en jardinage' })).specialist).toMatchObject({ role: 'custom', name: 'Jardinage' });
  expect((await api('POST', '/api/specialists', { text: 'non' })).status_code).toBe(400);
});

it('the old studies cannot be reached any more', async () => {
  const api = await boot(() => 'ok');
  for (const path of ['/api/research', '/api/research/roles', '/api/studies/x']) expect((await api('GET', path)).status_code).toBe(404);
});
