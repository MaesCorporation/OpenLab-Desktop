// An Ollama and a llama.cpp under the control of a test: what OpenLab reads of them, and their answers.
import { serve } from './helpers.mjs';

const close = (server) => () => (server.closeAllConnections(), new Promise((r) => server.close(r)));
const body = (req) =>
  new Promise((r) => {
    let data = '';
    req.on('data', (d) => (data += d));
    req.on('end', () => r(data ? JSON.parse(data) : {}));
  });

/** @param {string[]} models  @param {(name:string) => object} [showOf] what /api/show adds for a model */
export async function fakeOllama(models, reply = () => 'Réponse locale.', showOf = () => ({})) {
  const seen = [];
  const server = await serve(async (req, res) => {
    const b = await body(req);
    const json = (o) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(o));
    if (req.url === '/api/tags') return json({ models: models.map((name) => ({ name, size: 2e9 })) });
    if (req.url === '/api/show') return json({ capabilities: ['completion', 'tools'], model_info: { 'qwen.context_length': 32768 }, ...showOf(b.model) });
    if (req.url === '/api/version') return json({ version: '0.0.0' });
    if (req.url === '/api/chat') {
      seen.push(b);
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      res.write(`${JSON.stringify({ message: { role: 'assistant', content: reply(b) }, done: false })}\n`);
      return res.end(`${JSON.stringify({ message: { content: '' }, done: true, prompt_eval_count: 12, eval_count: 4 })}\n`);
    }
    res.writeHead(404).end('{}');
  });
  return { seen, url: `http://127.0.0.1:${server.address().port}`, close: close(server) };
}

/** llama-server, and every server that speaks like OpenAI. */
export async function fakeLlamaCpp(model, reply = () => 'Réponse de llama.cpp.') {
  const seen = [];
  const server = await serve(async (req, res) => {
    const b = await body(req);
    if (req.url === '/v1/models') return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ data: [{ id: model, meta: { n_ctx_train: 8192 } }] }));
    if (req.url === '/v1/chat/completions') {
      seen.push(b);
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply(b) } }], usage: { prompt_tokens: 12, completion_tokens: 4 } })}\n\n`);
      return res.end('data: [DONE]\n\n');
    }
    res.writeHead(404).end('{}');
  });
  return { seen, url: `http://127.0.0.1:${server.address().port}/v1`, close: close(server) };
}
