import http from 'node:http';
import { describe, expect, it } from 'vitest';
import { startRelay } from '../../scripts/bench/relay.mjs';

describe('the relay of the benchmarks', () => {
  it('counts a reply whose reader leaves as soon as it has the count, as Pi does', async () => {
    const model = http.createServer((q, r) => {
      r.writeHead(200, { 'Content-Type': 'text/event-stream' });
      r.write('data: {"choices":[{"delta":{"content":"oui"}}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":70,"completion_tokens":9}}\n\n');
      // The end of the stream never comes before the reader is gone.
    });
    await new Promise((ok) => model.listen(0, '127.0.0.1', ok));
    let told;
    const reply = new Promise((ok) => (told = ok));
    const relay = await startRelay({ upstream: `http://127.0.0.1:${model.address().port}/v1`, onReply: told });
    const gone = new AbortController();
    const r = await fetch(`http://127.0.0.1:${relay.port}/v1/chat/completions`, { method: 'POST', body: '{"stream":true}', signal: gone.signal });
    let got = '';
    for await (const c of r.body) if ((got += Buffer.from(c).toString()).includes('"usage"')) break;
    gone.abort();
    expect(await reply).toMatchObject({ read: 70, wrote: 9, said: 'oui' });
    expect((await reply).refused).toBeUndefined();
    relay.close();
    model.closeAllConnections();
    model.close();
  });
});
