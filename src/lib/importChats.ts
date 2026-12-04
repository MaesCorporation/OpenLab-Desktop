// Reads the data export of other chat apps (a .zip, or the conversations.json inside it).
// Everything happens on this computer; images and attached files are not imported.

export interface ImportedConversation {
  id: string;
  title: string;
  messages: { role: 'user' | 'assistant'; content: string; created_at: string }[];
}

const WANTED = /(^|\/)conversations(-\d+)?\.json$/;

/** Texts of the conversation files of a zip, without loading the rest (images can weigh gigabytes). */
async function readZip(file: Blob): Promise<string[]> {
  const view = async (from: number, to: number) => new DataView(await file.slice(from, to).arrayBuffer());
  const tailStart = Math.max(0, file.size - 65_557);
  const tail = await view(tailStart, file.size);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip');
  const size = tail.getUint32(end + 12, true);
  const offset = tail.getUint32(end + 16, true);
  if (offset === 0xffffffff) throw new Error('zip64');
  const dir = await view(offset, offset + size);
  const texts: string[] = [];
  for (let p = 0; p + 46 <= dir.byteLength && dir.getUint32(p, true) === 0x02014b50; ) {
    const nameLength = dir.getUint16(p + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, nameLength));
    if (WANTED.test(name)) {
      const local = dir.getUint32(p + 42, true);
      const header = await view(local, local + 30);
      const start = local + 30 + header.getUint16(26, true) + header.getUint16(28, true);
      const data = file.slice(start, start + dir.getUint32(p + 20, true));
      const stream = dir.getUint16(p + 10, true) === 0 ? data.stream() : data.stream().pipeThrough(new DecompressionStream('deflate-raw'));
      texts.push(await new Response(stream).text());
    }
    p += 46 + nameLength + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  return texts;
}

const iso = (d: unknown, fallback: string) => {
  const date = new Date(typeof d === 'number' ? d * 1000 : String(d));
  return Number.isNaN(date.getTime()) ? fallback : date.toISOString();
};

/** Tree format: each edited or retried message is a branch; `current_node` ends the visible one. */
function treeMessages(conv: any) {
  const out: any[] = [];
  const seen = new Set<string>();
  for (let id = conv.current_node; id && conv.mapping[id] && !seen.has(id); id = conv.mapping[id].parent) {
    seen.add(id);
    const m = conv.mapping[id].message;
    // Skips what the other app never showed: hidden context, reasoning, calls to its tools.
    if (!m || m.metadata?.is_visually_hidden_from_conversation || (m.recipient && m.recipient !== 'all')) continue;
    if (!['text', 'multimodal_text'].includes(m.content?.content_type)) continue;
    const text = (m.content.parts || []).filter((x: unknown) => typeof x === 'string').join('\n');
    // Citation marks between private-use characters, unreadable outside that app.
    out.unshift({ role: m.author?.role, text: text.replace(/[^]*/g, ''), date: m.create_time });
  }
  return out;
}

/** List format. */
function listMessages(conv: any) {
  return conv.chat_messages.map((m: any) => {
    const blocks = (Array.isArray(m.content) ? m.content : []).filter((b: any) => b?.type === 'text').map((b: any) => b.text);
    return { role: m.sender === 'human' ? 'user' : m.sender, text: blocks.join('\n') || m.text || '', date: m.created_at };
  });
}

export function parseConversations(data: unknown): ImportedConversation[] {
  const result: ImportedConversation[] = [];
  for (const conv of (Array.isArray(data) ? data : [data]) as any[]) {
    const raw = conv?.mapping ? treeMessages(conv) : Array.isArray(conv?.chat_messages) ? listMessages(conv) : [];
    let date = iso(conv?.create_time ?? conv?.created_at, new Date().toISOString());
    const messages: ImportedConversation['messages'] = [];
    for (const m of raw) {
      const content = String(m.text).trim();
      if (!content || (m.role !== 'user' && m.role !== 'assistant')) continue;
      const next = iso(m.date, date);
      if (next > date) date = next; // keeps the order even when dates are missing or wrong
      const last = messages.at(-1);
      // Many models refuse two messages in a row from the same side.
      if (last?.role === m.role) last!.content += `\n\n${content}`;
      else messages.push({ role: m.role, content, created_at: date });
    }
    const id = String(conv?.id ?? conv?.conversation_id ?? conv?.uuid ?? '').replace(/[^\w-]/g, '').slice(0, 100);
    if (id && messages.length) result.push({ id: `import-${id}`, title: String(conv.title || conv.name || messages[0].content.slice(0, 48)), messages });
  }
  return result;
}

export async function readExport(file: File): Promise<ImportedConversation[]> {
  const zipped = new DataView(await file.slice(0, 4).arrayBuffer());
  const isZip = zipped.byteLength === 4 && zipped.getUint32(0, true) === 0x04034b50;
  const texts = isZip ? await readZip(file) : [await file.text()];
  return texts.flatMap((t) => parseConversations(JSON.parse(t)));
}

/** Parts small enough for one request each. */
export function batches(all: ImportedConversation[], maxChars = 4_000_000): ImportedConversation[][] {
  const out: ImportedConversation[][] = [];
  let size = Infinity;
  for (const c of all) {
    const n = JSON.stringify(c).length;
    if (size + n > maxChars) {
      out.push([]);
      size = 0;
    }
    out.at(-1)!.push(c);
    size += n;
  }
  return out;
}
