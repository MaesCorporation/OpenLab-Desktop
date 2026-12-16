// Minimal MCP server for tests. `die` exits without answering, `slow` never answers.
import { createInterface } from 'node:readline';
const tools = ['echo', 'die', 'slow'].map((name) => ({ name, inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } }));
setTimeout(() => {
  createInterface({ input: process.stdin }).on('line', (line) => {
    const { id, method, params } = JSON.parse(line);
    if (id === undefined) return;
    if (params?.name === 'die') process.exit(3);
    if (params?.name === 'slow') return;
    if (method === 'tools/call') console.error(`token=${process.env.DEMO_TOKEN}`);
    const result = { initialize: {}, 'tools/list': { tools }, 'tools/call': { content: [{ type: 'text', text: 'pong' }] } }[method] || {};
    console.log(JSON.stringify({ jsonrpc: '2.0', id, result }));
  });
}, Number(process.env.DEMO_DELAY || 0));
