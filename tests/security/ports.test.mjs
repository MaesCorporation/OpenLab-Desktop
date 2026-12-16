import { EventEmitter } from 'node:events';
import { expect, it } from 'vitest';
import { listenOnFreePort } from '../../server/security/ports.mjs';

it('never settles on a port that fetch() and the window refuse', async () => {
  const offered = [6000, 10080, 5060, 40123];
  const closed = [];
  const server = await listenOnFreePort(() => {
    const port = offered.shift();
    return Object.assign(new EventEmitter(), { listen: (_p, _h, cb) => cb(), address: () => ({ port }), close: (cb) => (closed.push(port), cb()) });
  });
  expect(server.address().port).toBe(40123);
  expect(closed).toEqual([6000, 10080, 5060]);
  await expect(fetch('http://127.0.0.1:6000')).rejects.toMatchObject({ cause: { message: 'bad port' } });
});
