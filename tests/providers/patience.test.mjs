// A model on this computer is never dropped because it is slow; a service on the Internet keeps the limits of Node.
import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NO_HURRY } from '../../server/ai/patience.mjs';

const KEY = Symbol.for('undici.globalDispatcher.1');
let server;
let base;
beforeAll(async () => {
  server = http.createServer((req, res) => req.resume().on('end', () => res.end('bonjour')));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await fetch(base).then((r) => r.text());
});
afterAll(() => server.close());

describe('the two limits of five minutes', () => {
  it('are taken away, through what sends the requests of Node', async () => {
    const sent = vi.spyOn(globalThis[KEY], 'dispatch');
    const options = { method: 'POST', body: 'x' };
    expect(await fetch(base, options).then((r) => r.text())).toBe('bonjour');
    expect(await fetch(base, { ...options, ...NO_HURRY }).then((r) => r.text())).toBe('bonjour');
    expect(sent.mock.calls.map(([o]) => [o.headersTimeout, o.bodyTimeout])).toEqual([
      [undefined, undefined],
      [0, 0],
    ]);
    sent.mockRestore();
  });
  it('and Stop still stops', async () => {
    const slow = http.createServer(() => {});
    await new Promise((r) => slow.listen(0, '127.0.0.1', r));
    const stop = new AbortController();
    const asked = fetch(`http://127.0.0.1:${slow.address().port}`, { ...NO_HURRY, signal: stop.signal });
    setTimeout(() => stop.abort(), 50);
    await expect(asked).rejects.toThrow(/abort/i);
    slow.closeAllConnections();
    slow.close();
  });
});
