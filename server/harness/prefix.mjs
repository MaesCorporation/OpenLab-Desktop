// A provider keeps what it read last time, as long as the beginning of the request is the same to the last byte. The
// order here is the one they all read: tools, instructions, then the conversation, which only grows. What changes with
// each message (date, documents found, memories, units) goes in that message, before the question.
// Sources: Don't Break the Cache (arXiv 2601.06007); The Hidden Costs of Forgetting (arXiv 2610.35496): with cache
// prices, taking text out of a conversation made none of 42 evaluations cheaper.
import crypto from 'node:crypto';

/** Always in the same order, whatever turned on first. Not `localeCompare`: it depends on the computer. */
export const sortTools = (tools) => [...tools].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

const GIVEN = /^<contexte>\n([\s\S]*?)\n<\/contexte>\n\n/;
/** « [Date] … », « [Skill …] … »: each one with its label. */
const pieces = (turn) => turn.split(/\n\n(?=\[)/);
const label = (piece) => /^\[[^\]\n]*\]?/.exec(piece)?.[0] || '';

/**
 * What OpenLab adds to a question, ahead of it: a small model answers best what it reads last. What an earlier question
 * of the same request already says, word for word, and that nothing has changed since, is not said again.
 */
export function withTurn(messages, turn) {
  if (!turn) return messages;
  const at = messages.findLastIndex((m) => m.role === 'user');
  if (at < 0) return messages;
  const last = new Map();
  for (const m of messages.slice(0, at)) if (m.role === 'user') for (const p of pieces(GIVEN.exec(m.content || '')?.[1] || '')) if (label(p)) last.set(label(p), p);
  const said = pieces(turn).filter((p) => !label(p) || last.get(label(p)) !== p).join('\n\n');
  if (!said) return messages;
  return messages.map((m, i) => (i === at ? { ...m, content: `<contexte>\n${said}\n</contexte>\n\n${m.content || ''}` } : m));
}

/** The part of a request that the next one should find again: everything but its last message. */
export function prefixOf({ tools = [], systemPrompt = '', messages = [] }) {
  const text = JSON.stringify([tools.map((t) => [t.name, t.description, t.inputSchema]), systemPrompt, messages.slice(0, -1)]);
  return { hash: crypto.createHash('sha256').update(text).digest('hex').slice(0, 16), chars: text.length, tools: tools.length };
}
