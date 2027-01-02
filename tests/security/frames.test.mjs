// What a frame of the window may load (electron/frames.cjs): an artifact goes nowhere, the preview of Code only to its server.
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

const { createFrameRules } = createRequire(import.meta.url)('../../electron/frames.cjs');
const APP = 'http://127.0.0.1:3847';
const rules = () => createFrameRules({ isAppUrl: (u) => URL.canParse(u) && new URL(u).origin === APP });

it('loads a preview the engine gave, and its other pages', () => {
  const r = rules();
  expect(r.mayLoad('http://127.0.0.1:5000/index.html')).toBe(false);
  r.addPreview('http://127.0.0.1:5000/index.html');
  expect(r.mayLoad('http://127.0.0.1:5000/index.html')).toBe(true);
  expect([r.isPreview('http://127.0.0.1:5000/'), r.isPreview('http://127.0.0.1:5001/'), r.isPreview('nothing')]).toEqual([true, false, false]);
  expect(r.mayLoad('http://127.0.0.1:5000/contact.html', 'http://127.0.0.1:5000/index.html')).toBe(true);
});

it('keeps everything else closed: the internet, another port, an artifact', () => {
  const r = rules();
  for (const url of ['https://attacker.invalid/', 'http://192.168.1.1/', 'http://127.0.0.1.attacker.invalid/', 'file:///etc/passwd', 'not a url', `${APP}/x`]) r.addPreview(url);
  r.addPreview('http://localhost:5173/');
  for (const url of ['https://attacker.invalid/?d=1', 'http://192.168.1.1/', 'http://127.0.0.1.attacker.invalid/', 'http://127.0.0.1:6000/', 'https://localhost:5173/', 'not a url']) expect(r.mayLoad(url, 'http://localhost:5173/'), url).toBe(false);
  expect(r.mayLoad('http://localhost:5173/?d=1', `${APP}/artifact-frame`)).toBe(false);
  expect(r.mayLoad(`${APP}/artifact-frame`)).toBe(true);
});
