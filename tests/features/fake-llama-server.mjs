// Stands in for llama-server in tests: same options, health check, key and streaming format.
import http from 'node:http';

const opt = (name) => process.argv[process.argv.indexOf(name) + 1];
const alias = opt('--alias');
if (alias === 'broken') {
  console.error('error: unable to allocate Vulkan0 buffer');
  process.exit(1);
}
const started = Date.now();
http
  .createServer((req, res) => {
    const ready = Date.now() - started > 400;
    if (req.url === '/health') return res.writeHead(ready ? 200 : 503).end('{}');
    if (req.headers.authorization !== `Bearer ${process.env.LLAMA_API_KEY}`) return res.writeHead(401).end('{}');
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: alias }] }));
    if (req.url === '/v1/audio/transcriptions') {
      // Echoes what a real server needs: the projector, the model name and an intact WAV.
      const parts = [];
      req.on('data', (d) => parts.push(d));
      return req.on('end', () => {
        const form = Buffer.concat(parts).toString('latin1');
        res.end(JSON.stringify({ text: ` ${alias} ${opt('--mmproj').includes('mmproj-')} ${/RIFF[^]{32}data/.test(form)} ` }));
      });
    }
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', async () => {
      const { messages } = JSON.parse(body);
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const send = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
      send({ choices: [{ delta: { content: `${alias}:` } }] });
      const said = messages.at(-1).content;
      if (Array.isArray(said)) send({ choices: [{ delta: { content: ` pictures ${said.filter((p) => p.type === 'image_url').length}` } }] });
      else if (said.includes('slow')) await new Promise((r) => setTimeout(r, 800));
      send({ choices: [{ delta: { content: ` pid ${process.pid} env ${process.env.OPENLAB_TEST_TOKEN || 'clean'} sees ${process.argv.includes('--mmproj')}` }, finish_reason: 'stop' }] });
      send({ choices: [], usage: { prompt_tokens: 7, completion_tokens: 3 } });
      res.end('data: [DONE]\n\n');
    });
  })
  .listen(Number(opt('--port')), opt('--host'));
