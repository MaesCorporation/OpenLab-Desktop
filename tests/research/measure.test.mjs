// What a study cost to its models: read from the usage log, never counted twice, never guessed.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { measureText } from '../../src/components/studies/shared.tsx';
import { setLang } from '../../src/i18n/index.ts';
import { fakeModel, startWithModel, toolCall, until } from '../proactive/helpers.mjs';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  vi.restoreAllMocks();
});

/** A server whose model answers with `reply`; `api`, and a study led to its end. */
async function boot(reply) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const model = await fakeModel(reply);
  const srv = await startWithModel(model, { researchOptions: { search: async () => ({ results: [] }), read: async () => ({}), breath: 1 } });
  open.push(
    () => srv.stop().catch(() => {}),
    () => model.close()
  );
  const study = async (p = {}) => {
    const { study: made } = await srv.api('POST', '/api/research', {
      question: 'Que valent les pistes de la ville ?',
      team: [{ role: 'writer' }],
      level: 'quick',
      ...p,
    });
    if (p.start === false) return made;
    await until(async () => (await srv.api('GET', `/api/research/${made.id}`)).study.status === 'done', 'done', 20_000);
    return (await srv.api('GET', `/api/research/${made.id}`)).study;
  };
  return { srv, model, study };
}

/** An answer whose server says how many tokens it read, some of them from its cache. */
const answered = (res, usage, delta = { content: 'Rien à dire.' }) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  res.end(`data: ${JSON.stringify({ choices: [{ delta }], usage })}\n\ndata: [DONE]\n\n`);
};

describe('the measure of a study', () => {
  it('counts the tokens, the calls and the time of this study only', async () => {
    const { model, study } = await boot(() => 'Rien à dire.');
    const first = await study();
    const calls = model.seen.length;
    expect(calls).toBeGreaterThan(0);
    // 10 tokens read and 5 written for each answer of this model. It says nothing of a cache: neither does OpenLab.
    expect(first.measure).toEqual({ calls, tokens_in: 10 * calls, tokens_cached: null, tokens_out: 5 * calls, estimated: false, ms: first.elapsed_ms });
    const second = await study();
    expect(second.measure.calls).toBe(model.seen.length - calls);
  });

  it('gives the tokens read from a cache when the provider reports them', async () => {
    const { model, study } = await boot((_r, _n, res) =>
      answered(res, { prompt_tokens: 100, completion_tokens: 7, prompt_tokens_details: { cached_tokens: 60 } })
    );
    const s = await study();
    const calls = model.seen.length;
    expect(s.measure).toMatchObject({ calls, tokens_in: 100 * calls, tokens_cached: 60 * calls, tokens_out: 7 * calls });
  });

  it('counts what a call used before it failed, and says when a server counts nothing', async () => {
    let answers = 0;
    const { study } = await boot((r, _n, res) => {
      if (r.messages.at(-1).role === 'tool') return { status: 400, body: '{"error":{"message":"no"}}' };
      answers++;
      if (answers === 1) return toolCall('sandbox_run', { language: 'javascript', code: 'console.log(1)' });
      answered(res, undefined);
    });
    const s = await study();
    expect(s.measure.calls).toBe(answers);
    expect(s.measure.estimated).toBe(true);
  });

  it('says nothing when no model was called', async () => {
    const { study } = await boot(() => 'Rien à dire.');
    expect((await study({ start: false })).measure).toBe(null);
  });
});

describe('its line on the screen', () => {
  beforeAll(() => vi.stubGlobal('document', { documentElement: {} }));
  afterEach(() => setLang('fr'));
  afterAll(() => vi.unstubAllGlobals());

  const m = { calls: 18, tokens_in: 54_210, tokens_cached: null, tokens_out: 4300, estimated: false, ms: 192_000 };
  const plain = (t) => t.replace(/[  ]/g, ' ');

  it('is read in French and in English', () => {
    expect(plain(measureText(m))).toBe('54 k tokens lus, 4,3 k écrits · 18 appels · 3 min 12 s');
    expect(plain(measureText({ ...m, calls: 1 }))).toContain('· 1 appel ·');
    setLang('en');
    expect(plain(measureText(m))).toBe('54 k tokens read, 4.3 k written · 18 calls · 3 min 12 s');
  });

  it('speaks of the cache only when the provider does, and of an estimate when it is one', () => {
    expect(plain(measureText({ ...m, tokens_cached: 12_000 }))).toContain('54 k tokens lus dont 12 k économisés grâce au cache, 4,3 k écrits');
    expect(measureText({ ...m, estimated: true })).toMatch(/^Environ /);
  });
});
