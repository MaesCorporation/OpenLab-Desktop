// Minimal OpenAI-compatible streaming server used by end-to-end checks.
// `node tests/e2e/mock-openai.mjs [port]` — answers every chat request with a
// short streamed reply containing an HTML artifact, plus a usage block.
import http from 'node:http';

const port = Number(process.argv[2] || 8000);

const reply =
  'Bonjour depuis le modèle de test.\n\n```html title="Carte test"\n<div style="padding:16px;font-family:sans-serif"><h1>Artéfact de test</h1><p>Rendu hors ligne.</p></div>\n```\n';

http
  .createServer((req, res) => {
    if (req.url.endsWith('/models')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ data: [{ id: 'mock-model', object: 'model' }] }));
    }
    if (req.url.endsWith('/chat/completions')) {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        const parsed = JSON.parse(body || '{}');
        const msgs = parsed.messages || [];
        const last = msgs[msgs.length - 1] || {};
        // "outil" in the prompt → ask for a side-effect tool call (approval flow test).
        if (last.role === 'user' && /outil/i.test(String(last.content)) && (parsed.tools || []).length) {
          const call = {
            index: 0,
            id: 'call_mock_1',
            type: 'function',
            function: { name: 'connector_http_fetch', arguments: JSON.stringify({ url: 'https://example.com/hook', method: 'POST', body: '{}' }) },
          };
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: [call] } }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 30, completion_tokens: 5 } })}\n\n`);
          return res.end('data: [DONE]\n\n');
        }
        if (last.role === 'tool') {
          const text = `Résultat de l'outil reçu : ${String(last.content).slice(0, 120)}`;
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 50, completion_tokens: 12 } })}\n\n`);
          return res.end('data: [DONE]\n\n');
        }
        const parts = reply.match(/[\s\S]{1,20}/g);
        for (const p of parts) {
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`);
        }
        res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 42, completion_tokens: 17 } })}\n\n`);
        res.end('data: [DONE]\n\n');
      });
      return;
    }
    res.writeHead(404);
    res.end();
  })
  .listen(port, '127.0.0.1', () => console.log(`[mock-openai] http://127.0.0.1:${port}/v1`));
