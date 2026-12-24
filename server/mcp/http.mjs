// What a remote MCP server is sent and what it answers, as in the Streamable HTTP transport of the specification
// (modelcontextprotocol.io, 2025-11-25): one POST for each message, a reply that is one JSON object or a stream of events,
// and a session that the server may open at `initialize`. Used by the manager and by the trial of a server found.

export const HELLO = { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'openlab-desktop', version: '1.0.0' } };

/** @param {{session?:string, version?:string}} [link]  what `initialize` gave; nothing yet when it is the one sent */
export const headersFor = ({ session = '', version = '' } = {}, own = {}) => ({
  'Content-Type': 'application/json',
  Accept: 'application/json, text/event-stream',
  ...own,
  ...(session ? { 'Mcp-Session-Id': session } : {}),
  ...(version ? { 'MCP-Protocol-Version': version } : {}),
});

/** What the next messages must carry. A value that could not be a header is not sent back. */
export const linkOf = (headers, result) => {
  const session = String(headers?.get?.('mcp-session-id') || '');
  const version = String(result?.protocolVersion || '');
  return { session: /^[\x21-\x7e]{1,1000}$/.test(session) ? session : '', version: /^\d{4}-\d{2}-\d{2}$/.test(version) ? version : '' };
};

/** The reply to this very request, among what a server may say before it. */
const pick = (said, id) =>
  [said].flat().find((m) => m && typeof m === 'object' && ('result' in m || 'error' in m) && (m.id === id || (m.error && (m.id === undefined || m.id === null))));

/** Reads a stream of events as it comes. `push` is true once the reply is there: a server may leave its stream open. */
export function replyFinder(id) {
  const decoder = new TextDecoder();
  let rest = '';
  let data = [];
  const finder = { reply: null, push };
  const event = () => {
    const said = data.join('\n');
    data = [];
    if (!said || finder.reply) return;
    try {
      finder.reply = pick(JSON.parse(said), id) || null;
    } catch {
      // Not a message: an empty event that opens the stream, a word to keep it open.
    }
  };
  function push(chunk) {
    rest += decoder.decode(chunk, { stream: true });
    // A line end may be cut in two.
    const held = rest.endsWith('\r') ? '\r' : '';
    const lines = rest.slice(0, rest.length - held.length).split(/\r\n|\n|\r/);
    rest = lines.pop() + held;
    for (const line of lines) {
      if (!line) event();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    return Boolean(finder.reply);
  }
  return finder;
}

/** The reply in a whole answer. null: it holds none that can be read. */
export function replyIn(text, id) {
  const whole = String(text).trim();
  if (/^(?:data|event|id|retry)?:/.test(whole)) {
    const finder = replyFinder(id);
    finder.push(new TextEncoder().encode(`${whole}\n\n`));
    return finder.reply;
  }
  try {
    const said = JSON.parse(whole);
    // One object is the answer to what was just asked, whatever its number.
    return Array.isArray(said) ? pick(said, id) || null : said && ('result' in said || 'error' in said) ? said : null;
  } catch {
    return null;
  }
}

/** The body of a `fetch` answer, up to the reply and never past `maxBytes`. */
export async function readReply(res, id, maxBytes) {
  const finder = replyFinder(id);
  const stream = /event-stream/i.test(res.headers.get('content-type') || '');
  const chunks = [];
  let size = 0;
  // Leaving the loop closes the connection.
  for await (const chunk of res.body || []) {
    size += chunk.length;
    if (size > maxBytes) throw Object.assign(new Error('too long'), { code: 'TOO_LONG' });
    if (stream && finder.push(chunk)) return finder.reply;
    chunks.push(chunk);
  }
  return replyIn(Buffer.concat(chunks).toString('utf-8'), id);
}
