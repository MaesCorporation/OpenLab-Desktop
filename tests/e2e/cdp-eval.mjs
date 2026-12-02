// Dev helper: evaluate an expression in a running OpenLab window through the
// Chrome DevTools Protocol (Electron started with --remote-debugging-port).
// Usage: node tests/e2e/cdp-eval.mjs <port> "<async js expression>"
import WebSocket from 'ws';

const [port, expr] = process.argv.slice(2);
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === 'page' && !t.url.startsWith('devtools'));
if (!page) {
  console.error('No page target');
  process.exit(1);
}
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.on('open', r));
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } }));
ws.on('message', (m) => {
  const msg = JSON.parse(m);
  if (msg.id !== 1) return;
  const { result, exceptionDetails } = msg.result || {};
  console.log(JSON.stringify(exceptionDetails ? { exception: exceptionDetails.text, detail: result?.description } : result?.value, null, 2));
  ws.close();
});
