// E2 — IPC sender check (electron/ipc-guard.cjs, used by every ipcMain handler).
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const { isTrustedSender } = createRequire(import.meta.url)('../../electron/ipc-guard.cjs');

describe('E2 — IPC sender verification', () => {
  const mainFrame = { url: 'http://127.0.0.1:3847/' };
  const webContents = { mainFrame };
  const win = { webContents };
  const origin = 'http://127.0.0.1:3847';

  it('accepts the main window top frame on the app origin', () => {
    expect(isTrustedSender({ sender: webContents, senderFrame: mainFrame }, win, origin)).toBe(true);
  });

  it('refuses a sub-frame (artifact), even on the app origin', () => {
    const sub = { url: 'http://127.0.0.1:3847/artifact-frame' };
    expect(isTrustedSender({ sender: webContents, senderFrame: sub }, win, origin)).toBe(false);
  });

  it('refuses another window or web contents', () => {
    expect(isTrustedSender({ sender: { mainFrame }, senderFrame: mainFrame }, win, origin)).toBe(false);
  });

  it('refuses the main frame once it shows another origin', () => {
    for (const url of ['https://attacker.invalid/', 'http://127.0.0.1:9999/', 'about:blank', 'data:text/html,x', 'not a url']) {
      const frame = { url };
      expect(isTrustedSender({ sender: { mainFrame: frame }, senderFrame: frame }, { webContents: { mainFrame: frame } }, origin), url).toBe(false);
    }
  });

  it('refuses when there is no window or no frame', () => {
    expect(isTrustedSender({ sender: webContents, senderFrame: mainFrame }, null, origin)).toBe(false);
    expect(isTrustedSender({ sender: webContents, senderFrame: null }, win, origin)).toBe(false);
  });
});
