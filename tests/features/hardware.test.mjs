// What the computer has decides which models are proposed: read here, sent nowhere, never guessed.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectHardware } from '../../server/engine/hardware.mjs';
import { fitOf, memoryOf, pickModels, sightOf } from '../../server/engine/fit.mjs';
import { contextFor, LocalEngine } from '../../server/engine/engine.mjs';
import { MODEL_CATALOG } from '../../server/engine/manifest.mjs';
import { readGguf } from '../../server/engine/gguf.mjs';
import { tempDir } from '../security/helpers.mjs';

const GB = 1024 ** 3;
const cpus = Array.from({ length: 8 }, () => ({ model: 'Test  CPU' }));
/** Answers like the tools of the system, or like a system without them. */
const tools = (answers) => async (cmd, args) => answers[cmd === 'reg' ? args.at(-1) : cmd] ?? null;
const reg = (cards) => ({
  'HardwareInformation.qwMemorySize': cards
    .map(([, size], i) => (size ? `HKEY_LOCAL_MACHINE\\X\\000${i}\r\n    HardwareInformation.qwMemorySize    REG_QWORD    0x${size.toString(16)}\r\n` : ''))
    .join('\r\n'),
  DriverDesc: cards.map(([name], i) => `HKEY_LOCAL_MACHINE\\X\\000${i}\r\n    DriverDesc    REG_SZ    ${name}\r\n`).join('\r\n'),
});
const pc = (over) => detectHardware({ platform: 'win32', arch: 'x64', cpus, freemem: 4 * GB, totalmem: 16 * GB, exec: tools({}), ...over });

describe('reading the computer', () => {
  it('gives the exact memory of a dedicated card, from the driver', async () => {
    const nv = await pc({ exec: tools({ 'nvidia-smi': 'NVIDIA GeForce RTX 4060, 8188\nNVIDIA T400, 2048\n' }) });
    expect(nv.gpu).toEqual({ kind: 'dedicated', name: 'NVIDIA GeForce RTX 4060', vram: 8188 * 1024 ** 2 });
    expect(nv).toMatchObject({ os: 'win32', cpu: 'Test CPU', cores: 8, ramTotal: 16 * GB });
    const amd = await pc({
      exec: tools(
        reg([
          ['AMD Radeon(TM) Graphics', 512 * 1024 ** 2],
          ['AMD Radeon RX 7800 XT', 16 * GB],
        ])
      ),
    });
    expect(amd.gpu).toEqual({ kind: 'dedicated', name: 'AMD Radeon RX 7800 XT', vram: 16 * GB });
  });

  it('does not take the memory a processor lends to its own chip for a card', async () => {
    for (const name of ['Intel(R) UHD Graphics 620', 'Intel(R) Iris(R) Xe Graphics', 'AMD Radeon(TM) 780M Graphics', 'Qualcomm(R) Adreno(TM) X1-85 GPU']) {
      expect((await pc({ exec: tools(reg([[name, 8 * GB]])) })).gpu).toMatchObject({ kind: 'none', vram: 0 });
    }
  });

  it('says it does not know, instead of guessing', async () => {
    expect((await pc()).gpu).toEqual({ kind: 'unknown', name: '', vram: 0 });
    expect((await pc({ exec: tools(reg([['Some Discrete Card', 0]])) })).gpu).toEqual({ kind: 'unknown', name: 'Some Discrete Card', vram: 0 });
    expect((await pc({ platform: 'darwin' })).gpu.kind).toBe('unknown');
    const boom = async () => {
      throw new Error('no tool');
    };
    expect((await pc({ exec: boom })).gpu.kind).toBe('unknown');
  });

  it('macOS on Apple silicon shares its memory; Linux reads the driver of AMD', async () => {
    expect((await pc({ platform: 'darwin', arch: 'arm64' })).gpu).toEqual({ kind: 'unified', name: '', vram: 0 });
    const drm = tempDir();
    fs.mkdirSync(path.join(drm, 'card1', 'device'), { recursive: true });
    fs.writeFileSync(path.join(drm, 'card1', 'device', 'vendor'), '0x1002\n');
    fs.writeFileSync(path.join(drm, 'card1', 'device', 'mem_info_vram_total'), String(12 * GB));
    expect((await pc({ platform: 'linux', drm })).gpu).toEqual({ kind: 'dedicated', name: 'AMD', vram: 12 * GB });
    expect((await pc({ platform: 'linux', drm: path.join(drm, 'none') })).gpu.kind).toBe('none');
  });
});

describe('the three proposals', () => {
  const machine = (gpu, ram) => ({ ramTotal: ram * GB, gpu: { name: '', vram: 0, ...gpu } });
  const PROFILES = {
    'small, without a card': [machine({ kind: 'none' }, 8), 'Qwen 3.5 4B', 'Qwen 3.5 0.8B', null],
    'ordinary, without a card': [machine({ kind: 'none' }, 16), 'Qwen 3.5 4B', 'Qwen 3.5 0.8B', 'Qwen 3.5 9B'],
    '8 GB card': [machine({ kind: 'dedicated', vram: 8 * GB }, 16), 'Qwen 3.5 9B', 'Qwen 3.5 4B', 'Gemma 4 12B'],
    '16 GB card': [machine({ kind: 'dedicated', vram: 16 * GB }, 32), 'gpt-oss 20B', 'Qwen 3.5 9B', null],
    'Apple silicon, 16 GB': [machine({ kind: 'unified' }, 16), 'Gemma 4 12B', 'Qwen 3.5 4B', null],
    'card not readable': [machine({ kind: 'unknown' }, 16), 'Qwen 3.5 4B', 'Qwen 3.5 0.8B', 'Qwen 3.5 9B'],
  };
  it.each(Object.entries(PROFILES))('%s', (_name, [hw, recommended, light, powerful]) => {
    const context = contextFor(hw.ramTotal);
    const p = pickModels(MODEL_CATALOG, hw, context);
    expect([p.recommended?.name, p.light?.name || null, p.powerful?.name || null]).toEqual([recommended, light, powerful]);
    // What is recommended fits with its conversation and a margin, and is not slow.
    const fit = fitOf(p.recommended, hw, context);
    const { fast, slow } = memoryOf(hw);
    expect(fit.verdict).toBe('fits');
    expect(fit.speed).not.toBe('slow');
    expect(fit.need).toBeLessThanOrEqual(fast || slow);
    expect(fit.need).toBeGreaterThan(p.recommended.size);
    // Nothing that does not fit is ever proposed.
    for (const m of [p.light, p.powerful].filter(Boolean)) expect(fitOf(m, hw, context).verdict).not.toBe('too-big');
  });

  it('the sight of a model goes on the card, else in the ordinary memory, else it is left out', () => {
    const model = (name) => MODEL_CATALOG.find((m) => m.name === name);
    const place = (name, hw) => sightOf(model(name), hw, contextFor(hw.ramTotal));
    expect(place('Qwen 3.5 4B', machine({ kind: 'dedicated', vram: 8 * GB }, 16))).toBe('card');
    expect(place('Qwen 3.5 9B', machine({ kind: 'dedicated', vram: 8 * GB }, 16))).toBe('memory');
    expect(place('Qwen 3.5 4B', machine({ kind: 'none' }, 8))).toBe('none');
    expect(place('Qwen 3.5 0.8B', machine({ kind: 'none' }, 8))).toBe('card');
    expect(place('gpt-oss 20B', machine({ kind: 'dedicated', vram: 16 * GB }, 32))).toBe('none');
  });

  it('counts the disk, and proposes nothing rather than something that cannot run', () => {
    const hw = machine({ kind: 'dedicated', vram: 16 * GB }, 32);
    expect(pickModels(MODEL_CATALOG, hw, 32768, 5 * GB).recommended.name).toBe('Qwen 3.5 4B');
    expect(pickModels(MODEL_CATALOG, machine({ kind: 'none' }, 4), 8192)).toEqual({ recommended: null, light: null, powerful: null });
  });
});

describe('what the screen receives', () => {
  afterEach(() => vi.restoreAllMocks());

  it('has the computer, the proposals and the whole catalogue; nothing goes out', async () => {
    const out = vi.fn(async () => {
      throw new Error('no network');
    });
    vi.stubGlobal('fetch', out);
    let asked = 0;
    const detect = async () => (
      asked++,
      { os: 'win32', arch: 'x64', cpu: '', cores: 8, ramTotal: 16 * GB, ramFree: 0, gpu: { kind: 'dedicated', name: 'X', vram: 8 * GB } }
    );
    const engine = new LocalEngine(tempDir(), { detect, fetchImpl: out, build: null });
    const s = await engine.state();
    expect(s.picks).toEqual({ recommended: 'Qwen3.5-9B-Q4_K_M', light: 'Qwen3.5-4B-Q4_K_M', powerful: 'gemma-4-12b-it-Q4_K_M' });
    expect(s.catalog).toHaveLength(MODEL_CATALOG.length);
    expect(s.catalog.find((m) => m.id.startsWith('gemma')).fit.verdict).toBe('partial');
    await engine.state();
    expect(asked).toBe(1);
    await engine.state({ refresh: true });
    expect(asked).toBe(2);
    expect(out).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('shows the catalogue as before when the computer cannot be read', async () => {
    const engine = new LocalEngine(tempDir(), { detect: async () => Promise.reject(new Error('x')), build: null });
    const s = await engine.state();
    expect(s.hardware).toBeNull();
    expect(s.picks).toEqual({ recommended: null, light: null, powerful: null });
    expect(s.catalog.every((m) => m.fit === null)).toBe(true);
  });
});

describe('the header of a model file', () => {
  it('gives its conversation template without reading the weights', () => {
    const str = (s) => {
      const b = Buffer.from(s);
      const n = Buffer.alloc(8);
      n.writeBigUInt64LE(BigInt(b.length));
      return Buffer.concat([n, b]);
    };
    const u32 = (n) => {
      const b = Buffer.alloc(4);
      b.writeUInt32LE(n);
      return b;
    };
    const u64 = (n) => {
      const b = Buffer.alloc(8);
      b.writeBigUInt64LE(BigInt(n));
      return b;
    };
    const head = Buffer.concat([
      Buffer.from('GGUF'),
      u32(3),
      u64(0),
      u64(4),
      str('general.name'),
      u32(8),
      str('Essai'),
      str('x.block_count'),
      u32(4),
      u32(32),
      str('tokenizer.ggml.tokens'),
      u32(9),
      u32(8),
      u64(2),
      str('a'),
      str('bc'),
      str('tokenizer.chat_template'),
      u32(8),
      str('{% if enable_thinking %}'),
    ]);
    const file = path.join(tempDir(), 'm.gguf');
    fs.writeFileSync(file, head);
    expect(readGguf(file)).toEqual({ 'general.name': 'Essai', 'x.block_count': 32, 'tokenizer.chat_template': '{% if enable_thinking %}' });
    fs.writeFileSync(file, head.subarray(0, 40));
    expect(readGguf(file)).toBeNull();
    expect(readGguf(path.join(tempDir(), 'none.gguf'))).toBeNull();
  });
});
