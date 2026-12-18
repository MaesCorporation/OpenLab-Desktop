// What the official exports of ChatGPT and Claude look like. Neither format is documented by its maker, and
// both change: every field is optional here, and what is not understood is counted, never guessed.
//
// ChatGPT: conversations.json or conversations-NNN.json, a tree of messages (an edited question or a second
//   answer is a branch), files next to it named file-<id>-… or file_<id>-…, no name of project.
// Claude: conversations.json, a flat list of messages with the text of the attachments, projects.json with
//   instructions and documents, memories.json.

export const CONVERSATIONS = /(^|\/)conversations(-\d+)?\.json$/i;
export const PROJECTS = /(^|\/)projects\.json$/i;
export const MEMORIES = /(^|\/)memories\.json$/i;
const FILE_ID = /^(file-[A-Za-z0-9]+|file_[0-9A-Za-z]+)/;

const text = (v) => (typeof v === 'string' ? v : '');
const list = (v) => (Array.isArray(v) ? v : []);
const plainId = (v) => String(v ?? '').replace(/[^\w-]/g, '').slice(0, 100);
/** Keeps the order, even when dates are missing or wrong. */
const dateOf = (d, floor) => {
  const at = new Date(typeof d === 'number' ? d * 1000 : d ? String(d) : NaN);
  const iso = Number.isNaN(at.getTime()) ? floor : at.toISOString();
  return iso > floor ? iso : floor;
};
const firstDate = (...all) => {
  for (const d of all) {
    const at = new Date(typeof d === 'number' ? d * 1000 : d ? String(d) : NaN);
    if (!Number.isNaN(at.getTime())) return at.toISOString();
  }
  return new Date().toISOString();
};

/** file-service://file-ABC · sediment://file_0123#… → file-ABC · file_0123 */
export const fileId = (v) => text(v).replace(/^[a-z-]+:\/\//i, '').match(FILE_ID)?.[1] || '';

export const sourceOf = (conv) => (conv?.mapping && typeof conv.mapping === 'object' ? 'chatgpt' : Array.isArray(conv?.chat_messages) ? 'claude' : '');

/** Many models refuse two messages in a row from the same side: they are joined. */
function join(raw, created) {
  const out = [];
  let at = created;
  for (const m of raw) {
    const content = m.content.trim();
    if (!['user', 'assistant'].includes(m.role) || (!content && !m.files.length)) continue;
    at = dateOf(m.date, at);
    const last = out.at(-1);
    if (last?.role === m.role) {
      last.content = [last.content, content].filter(Boolean).join('\n\n');
      last.files.push(...m.files);
    } else out.push({ id: m.id, role: m.role, content, at, model: m.model || '', files: m.files });
  }
  return out;
}

// --- ChatGPT ---------------------------------------------------------------------------------------

function nodeMessage(node, count) {
  const m = node?.message;
  if (!m || m.metadata?.is_visually_hidden_from_conversation) return null;
  const role = m.author?.role;
  // What the other application never showed as a message: its tools, its reasoning, its hidden context.
  if (!['user', 'assistant'].includes(role) || (m.recipient && m.recipient !== 'all')) {
    if (role === 'tool' || (m.recipient && m.recipient !== 'all')) count.tools++;
    return null;
  }
  if (!['text', 'multimodal_text'].includes(m.content?.content_type)) {
    count.tools++;
    return null;
  }
  const files = new Map();
  for (const a of list(m.metadata?.attachments)) if (a && typeof a === 'object') files.set(fileId(a.id) || text(a.name), { ref: fileId(a.id), name: text(a.name) || fileId(a.id) || 'fichier', type: text(a.mime_type || a.mimeType), size: Number(a.size) || 0 });
  const parts = [];
  for (const p of list(m.content.parts)) {
    if (typeof p === 'string') parts.push(p);
    else if (p?.content_type === 'audio_transcription') parts.push(text(p.text));
    else if (p?.asset_pointer) {
      const ref = fileId(p.asset_pointer);
      if (ref && !files.has(ref)) files.set(ref, { ref, name: `${ref}`, type: '', size: Number(p.size_bytes) || 0 });
    }
  }
  return {
    id: plainId(m.id || node.id),
    role,
    // Marks of citations between private-use characters: unreadable outside that application.
    content: parts.join('\n').replace(/[^]*/g, ''),
    date: m.create_time,
    model: text(m.metadata?.model_slug).slice(0, 100),
    files: [...files.values()],
  };
}

function path(conv, leaf, count) {
  const out = [];
  const seen = new Set();
  for (let id = leaf; id && conv.mapping[id] && !seen.has(id); id = conv.mapping[id].parent) {
    seen.add(id);
    const m = nodeMessage(conv.mapping[id], count);
    if (m) out.unshift(m);
  }
  return { messages: out, seen };
}

function readChatGPT(conv) {
  const id = plainId(conv.conversation_id ?? conv.id);
  const created = firstDate(conv.create_time, conv.update_time);
  const count = { tools: 0 };
  const nodes = Object.entries(conv.mapping);
  const leaves = nodes.filter(([, n]) => n && !list(n.children).some((c) => conv.mapping[c])).map(([k]) => k);
  // Without the mark of the branch last seen, the most recent one is taken.
  const main = conv.mapping[conv.current_node] ? conv.current_node : leaves.sort((a, b) => (Number(conv.mapping[b].message?.create_time) || 0) - (Number(conv.mapping[a].message?.create_time) || 0))[0];
  const shown = path(conv, main, count);
  const seen = new Set(shown.messages.map((m) => m.id));
  const branches = [];
  for (const leaf of leaves) {
    if (shown.seen.has(leaf)) continue;
    const b = path(conv, leaf, { tools: 0 });
    // One that only adds something hidden is not a branch for a reader.
    if (b.messages.some((m) => !seen.has(m.id))) branches.push({ id: plainId(leaf), messages: join(b.messages, created) });
  }
  const group = [conv.gizmo_id, conv.conversation_template_id, conv.project_id].map(text).find((g) => g.startsWith('g-p-')) || '';
  return { id, title: text(conv.title), created, updated: firstDate(conv.update_time, conv.create_time), group: plainId(group), messages: join(shown.messages, created), branches, tools: count.tools };
}

// --- Claude ------------------------------------------------------------------------------------------

function readClaude(conv) {
  const created = firstDate(conv.created_at, conv.updated_at);
  let tools = 0;
  const raw = conv.chat_messages
    .filter((m) => m && typeof m === 'object')
    .map((m, i) => {
      const blocks = list(m.content);
      tools += blocks.filter((b) => ['tool_use', 'tool_result'].includes(b?.type)).length;
      const said = blocks.filter((b) => b?.type === 'text').map((b) => text(b.text));
      const files = [
        ...list(m.attachments).map((a) => ({ ref: '', name: text(a?.file_name) || 'document', type: text(a?.file_type), size: Number(a?.file_size) || 0, text: text(a?.extracted_content) })),
        ...list(m.files).map((f) => ({ ref: '', name: text(f?.file_name) || 'fichier', type: '', size: 0 })),
      ];
      return {
        id: plainId(m.uuid) || `m${i}`,
        role: m.sender === 'human' ? 'user' : m.sender,
        content: said.filter(Boolean).join('\n') || text(m.text),
        date: m.created_at,
        // The same file can be named in both lists.
        files: files.filter((f, n) => f.text || !files.some((x, k) => k !== n && x.name === f.name && (x.text || k < n))),
      };
    });
  const group = plainId(conv.project?.uuid ?? conv.project_uuid ?? '');
  return { id: plainId(conv.uuid), title: text(conv.name), created, updated: firstDate(conv.updated_at, conv.created_at), group, messages: join(raw, created), branches: [], tools };
}

/** One conversation, whatever its origin. @returns {object|null} null when there is nothing to read in it */
export function readConversation(conv) {
  const source = sourceOf(conv);
  if (!source) return null;
  const c = source === 'chatgpt' ? readChatGPT(conv) : readClaude(conv);
  if (!c.id || !c.messages.length) return null;
  const first = c.messages.find((m) => m.content)?.content || '';
  return { ...c, source, title: (c.title || first.slice(0, 48) || 'Discussion').slice(0, 200) };
}

/** One project of Claude, with its instructions and its documents. */
export function readProject(p) {
  const id = plainId(p?.uuid);
  const name = text(p?.name).trim();
  if (!id || !name) return null;
  return {
    id,
    name: name.slice(0, 160),
    description: text(p.description).slice(0, 2000),
    instructions: text(p.prompt_template ?? p.instructions ?? p.custom_instructions).slice(0, 50_000),
    documents: list(p.docs ?? p.documents)
      .map((d, i) => ({ id: plainId(d?.uuid) || `d${i}`, name: (text(d?.filename ?? d?.name) || `document-${i + 1}.txt`).slice(0, 260), content: text(d?.content) }))
      .filter((d) => d.content.trim()),
  };
}

/** The memories, as short sentences to be accepted one by one. Their shape is not documented: any text under it counts. */
export function readMemories(value) {
  const out = [];
  const add = (s) => {
    for (const line of s.split(/\n+/)) {
      const t = line
        .replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')
        .replace(/\*\*/g, '')
        .trim();
      // Headings only name what follows.
      if (t.length < 8 || /^#{1,6}\s/.test(t) || /^[^.!?]{1,60}:$/.test(t)) continue;
      for (const part of t.length > 900 ? t.match(/[^.!?]+[.!?]*\s*/g) || [t] : [t]) if (part.trim().length >= 8 && !out.includes(part.trim())) out.push(part.trim().slice(0, 1000));
    }
  };
  const walk = (v, depth) => {
    if (depth > 6 || out.length >= 500) return;
    if (typeof v === 'string') add(v);
    else if (Array.isArray(v)) v.forEach((x) => walk(x, depth + 1));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (!/uuid|_id$|^id$|_at$|email|name|type/i.test(k)) walk(x, depth + 1);
  };
  walk(value, 0);
  return out.slice(0, 500);
}
