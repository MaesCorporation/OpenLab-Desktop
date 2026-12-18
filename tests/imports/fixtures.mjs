// Exports made by hand, with invented content, in the shape public descriptions give of the two formats.
import zlib from 'node:zlib';
import JSZip from 'jszip';

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

const node = (id, parent, role, parts, more = {}) => ({
  id,
  parent,
  children: [],
  message: role && { id, author: { role }, create_time: more.at ?? 1767273642, recipient: more.recipient || 'all', content: { content_type: more.type || 'text', parts }, metadata: more.metadata || {} },
});
const tree = (nodes) => {
  const mapping = Object.fromEntries(nodes.map((n) => [n.id, n]));
  for (const n of nodes) if (n.parent) mapping[n.parent].children.push(n.id);
  return mapping;
};

/** An edited question (a branch), a tool, a hidden message, a picture that is there and a file that is not. */
export const recipes = (extra = []) => ({
  conversation_id: 'conv-recettes',
  title: 'Recette de gâteau',
  create_time: 1767273642,
  update_time: 1767273900 + extra.length,
  gizmo_id: 'g-p-cuisine01',
  current_node: extra.at(-1)?.id || 'a4',
  mapping: tree([
    node('root', null),
    node('sys', 'root', 'system', ['consigne cachée'], { metadata: { is_visually_hidden_from_conversation: true } }),
    node('u1', 'sys', 'user', ['Un gâteau sans œufs ?']),
    node('old', 'u1', 'assistant', ['Première version, abandonnée.'], { at: 1767273650 }),
    node('t1', 'u1', 'assistant', ['search("gâteau")'], { recipient: 'browser', at: 1767273655 }),
    node('a1', 't1', 'assistant', ['Prenez de la compoteciteturn0.'], { at: 1767273660, metadata: { model_slug: 'gpt-demo' } }),
    node('u2', 'a1', 'user', [{ content_type: 'image_asset_pointer', asset_pointer: 'sediment://file_00abc123', size_bytes: PNG.length }, 'Comme sur la photo ?'], {
      type: 'multimodal_text',
      at: 1767273700,
      metadata: { attachments: [{ id: 'file_00abc123', name: 'gateau.png', mime_type: 'image/png', size: PNG.length }, { id: 'file-Perdu42', name: 'absent.pdf', mime_type: 'application/pdf' }, { id: 'file-Liste7', name: 'courses.txt', mime_type: 'text/plain' }] },
    }),
    node('a4', 'u2', 'assistant', ['Oui, tout à fait.'], { at: 1767273800 }),
    ...extra,
  ]),
});
export const more = [node('u5', 'a4', 'user', ['Combien de temps au four ?'], { at: 1767273900 }), node('a5', 'u5', 'assistant', ['Quarante minutes.'], { at: 1767273950 })];
export const trip = { id: 'conv-voyage', title: 'Voyage', create_time: 1767000000, update_time: 1767000100, current_node: 'b', mapping: tree([node('a', null, 'user', ['Où partir en mai ?'], { at: 1767000000 }), node('b', 'a', 'assistant', ['Lisbonne.'], { at: 1767000100 })]) };
const hidden = { id: 'conv-vide', title: 'Vide', mapping: tree([node('z', null)]) };

export async function zipOf(files) {
  const z = new JSZip();
  for (const [k, v] of Object.entries(files)) z.file(k, v);
  return z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export const chatgpt = (conversations = [recipes(), trip, hidden]) =>
  zipOf({
    'conversations-000.json': JSON.stringify(conversations.slice(0, 1)),
    'conversations-001.json': JSON.stringify(conversations.slice(1)),
    'conv-recettes/image/file_00abc123-gateau.png': PNG,
    'file-Liste7-courses.txt': 'compote, farine, sucre',
    'user.json': '{"email":"personne@exemple.fr"}',
    'chat.html': '<html></html>',
  });

export const claudeChat = (messages = 2) => ({
  uuid: '11111111-aaaa-4aaa-8aaa-111111111111',
  name: 'Plan de cours',
  created_at: '2026-03-01T09:00:00.000Z',
  updated_at: `2026-03-01T09:0${messages}:00.000Z`,
  account: { uuid: 'compte' },
  project_uuid: '22222222-bbbb-4bbb-8bbb-222222222222',
  chat_messages: [
    { uuid: 'm1', sender: 'human', text: 'Lis ce document.', content: [{ type: 'text', text: 'Lis ce document.' }], created_at: '2026-03-01T09:00:00.000Z', attachments: [{ file_name: 'notes.txt', file_type: 'txt', file_size: 20, extracted_content: 'Chapitre un : les fractions.' }], files: [{ file_name: 'notes.txt' }, { file_name: 'schema.png' }] },
    { uuid: 'm2', sender: 'assistant', text: '', content: [{ type: 'thinking', thinking: 'hmm' }, { type: 'tool_use', name: 'recherche', input: {} }, { type: 'text', text: 'Il parle des fractions.' }], created_at: '2026-03-01T09:01:00.000Z' },
    { uuid: 'm3', sender: 'human', content: [{ type: 'text', text: 'Fais un plan.' }], created_at: '2026-03-01T09:02:00.000Z' },
    { uuid: 'm4', sender: 'assistant', content: [{ type: 'text', text: 'Trois parties.' }], created_at: '2026-03-01T09:03:00.000Z' },
  ].slice(0, messages),
});
export const claude = (o = {}) =>
  zipOf({
    'conversations.json': JSON.stringify([claudeChat(o.messages), { uuid: '33333333-cccc-4ccc-8ccc-333333333333', name: '', created_at: '2026-02-01T09:00:00.000Z', chat_messages: [{ uuid: 'x1', sender: 'human', text: 'Bonjour' }, { uuid: 'x2', sender: 'assistant', text: 'Bonjour !' }] }]),
    'projects.json': JSON.stringify([{ uuid: '22222222-bbbb-4bbb-8bbb-222222222222', name: 'Cours de maths', description: 'Classe de sixième', prompt_template: 'Réponds comme un professeur.', docs: [{ uuid: 'd1', filename: 'programme.md', content: 'Le programme : fractions, aires, volumes.' }] }]),
    'memories.json': o.memories ?? JSON.stringify([{ conversations_memory: '**Travail**\n\n- Enseigne les mathématiques en sixième.\n- Préfère des réponses courtes.', account_uuid: 'compte' }]),
    'users.json': '[{"email_address":"personne@exemple.fr"}]',
  });

/** What a bad connection, or a trap, can make of an archive. */
export const cut = (zip) => zip.subarray(0, Math.floor(zip.length / 2));
export function damage(zip, name) {
  // Breaks the packed bytes of one file, and leaves the others as they are.
  const out = Buffer.from(zip);
  const at = out.indexOf(Buffer.from(name)) + name.length + 12;
  for (let i = 0; i < 24; i++) out[at + i] ^= 0x5a;
  return out;
}
export const bomb = (size) => {
  const data = zlib.deflateRawSync(Buffer.alloc(size, 0x20));
  return { data, size };
};
