// The model that makes agents, on computers that are simulated: the largest one that fits whole, on this computer first.
import { expect, it } from 'vitest';
import { fitOf } from '../../server/engine/fit.mjs';
import { isSmall, makerFor } from '../../src/lib/models.ts';

const GB = 1024 ** 3;
const files = { 'small:1.2b': 0.8, 'small:4b': 3.3, 'mid:9b': 6, 'big:20b': 12, 'huge:27b': 17 };
const hw = (ram, kind, vram = 0) => ({ ramTotal: ram * GB, ramFree: ram * 0.7 * GB, gpu: { kind, name: '', vram: vram * GB } });
const list = (h) =>
  Object.entries(files).map(([id, size]) => ({ fullId: `ollama:${id}`, id, isLocal: true, sizeBytes: size * GB, supportsTools: true, fit: fitOf({ size: size * GB }, h, 8192) }));

it.each([
  ['a small machine', hw(8, 'none'), 'ollama:small:1.2b'],
  ['8 GB of video memory', hw(32, 'dedicated', 8), 'ollama:small:4b'],
  ['16 GB of video memory', hw(32, 'dedicated', 16), 'ollama:big:20b'],
  ['Apple Silicon', hw(32, 'unified'), 'ollama:big:20b'],
  ['video memory that cannot be read', hw(16, 'unknown'), 'ollama:mid:9b'],
])('%s', (name, h, wanted) => {
  const models = list(h);
  expect(makerFor(models, 'openai:any'), JSON.stringify(models.map((m) => [m.id, m.fit.verdict]))).toBe(wanted);
});

it('falls back on the usual model, and tells a small one', () => {
  expect(makerFor([], 'openai:gpt')).toBe('openai:gpt');
  expect(makerFor([{ fullId: 'x:embed', id: 'nomic-embed', isLocal: true, fit: { verdict: 'fits' }, sizeBytes: 1 }], '')).toBe('');
  expect([isSmall({ isLocal: true, id: 'qwen:4b' }), isSmall({ isLocal: true, id: 'gpt-oss:20b', sizeBytes: 12e9 }), isSmall({ isLocal: false, id: 'mini-3b' })]).toEqual([true, false, false]);
});
