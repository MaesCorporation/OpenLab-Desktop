// Bases without a network: what each address answers is given by the test.
import { DatabaseSync } from 'node:sqlite';
import { RESEARCH_MIGRATIONS } from '../../../server/research/schema.mjs';
import { Bases } from '../../../server/research/sources/index.mjs';

export function memoryDb() {
  const db = new DatabaseSync(':memory:');
  for (const m of RESEARCH_MIGRATIONS) m.up(db);
  // « Encrypted » here means turned round: enough to see that a key is never kept nor shown as it is.
  const turn = (s) => [...String(s || '')].reverse().join('');
  return { db, _writeKey: turn, _readKey: turn };
}

export const answer = (body, { status = 200, headers = {} } = {}) => {
  const data = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  return { status, headers: { get: (k) => headers[k.toLowerCase()] ?? null }, bytes: async () => data, text: async () => data.toString('utf-8'), cut: false };
};

/** `request(url, options)` stands for the network: an address it does not know is a failure of the test. */
export async function bases(request, { sources = null, slow = false, ...deps } = {}) {
  const b = new Bases({ db: memoryDb(), request, web: async () => ({ results: [] }), ...deps });
  await b.ready;
  b.all = (sources || b.all).map((s) => (slow ? s : { ...s, every: 0 }));
  return b;
}
