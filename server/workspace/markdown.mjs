// Reading and writing the Markdown the user shares with OpenLab.
//
// MEMORY.md: every visible line that is not a heading is one memory.
// GOALS.md: every item of the list is one goal, its indented lines are its description.
// OpenLab adds a hidden comment at the end of a line to recognise it later. A line without one is new.

const COMMENT = /\s*<!--([\s\S]*?)-->\s*/g;

/** Text without its HTML comments, also when taking one out makes another. One that is never closed stays visible. */
export function visible(text) {
  let s = String(text);
  for (let from = s.indexOf('<!--'); from >= 0; from = s.indexOf('<!--')) {
    const to = s.indexOf('-->', from + 4);
    if (to < 0) break;
    s = s.slice(0, from) + s.slice(to + 3);
  }
  return s;
}

/** "mem:1a2b kind:fact sensitive" → { mem: '1a2b', kind: 'fact', sensitive: true } */
function readTags(comment) {
  const tags = {};
  for (const part of comment.trim().split(/\s+/)) {
    const m = /^([a-z_]+)(?::(.+))?$/.exec(part);
    if (!m) return null; // an ordinary comment of the user
    tags[m[1]] = m[2] ?? true;
  }
  return tags;
}

const writeTags = (tags) =>
  `<!-- ${Object.entries(tags)
    .filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== false)
    .map(([k, v]) => (v === true ? k : `${k}:${v}`))
    .join(' ')} -->`;

/** One line, whatever was typed: a line break would make two entries. */
export const oneLine = (s) => visible(s).replace(/\s+/g, ' ').trim();

/**
 * Entries of a file, with the lines they cover. Code blocks, headings and comments on their own are skipped.
 * @param {'mem'|'goal'} kind
 * @returns {{ lines:string[], entries:{from:number, to:number, id:string, tags:object, text:string, done:boolean|null, description:string}[] }}
 */
export function parseEntries(text, kind) {
  const lines = String(text).replace(/^﻿/, '').split(/\r?\n/);
  const entries = [];
  let fence = false;
  let comment = false;
  let last = null;
  lines.forEach((raw, i) => {
    if (/^\s*(```|~~~)/.test(raw)) {
      fence = !fence;
      last = null;
      return;
    }
    if (fence) return;
    if (comment) {
      if (raw.includes('-->')) comment = false;
      return;
    }
    if (/^\s*<!--/.test(raw) && !raw.includes('-->')) {
      comment = true;
      last = null;
      return;
    }
    const bare = visible(raw);
    if (!bare.trim()) {
      if (!raw.trim()) last = null;
      return;
    }
    if (/^\s{0,3}(#{1,6}\s|(-{3,}|\*{3,}|_{3,})\s*$)/.test(bare)) {
      last = null;
      return;
    }
    const item = /^([-*+]|\d{1,3}[.)])\s+(.*)$/.exec(raw);
    if (!item && last && /^\s+\S/.test(raw)) {
      // Continuation of the line above.
      last.to = i + 1;
      last.description += `${last.description ? '\n' : ''}${bare.trim()}`;
      return;
    }
    if (kind === 'goal' && !item) return; // a goal is an item of the list; the rest is free text
    let body = item ? item[2] : raw.trim();
    let tags = {};
    for (const m of body.matchAll(COMMENT)) {
      const t = readTags(m[1]);
      if (t?.[kind]) tags = t;
    }
    body = visible(body).trim();
    const box = /^\[([ xX])\]\s+(.*)$/.exec(body);
    if (box) body = box[2];
    if (!body) return;
    last = {
      from: i,
      to: i + 1,
      id: typeof tags[kind] === 'string' ? tags[kind] : '',
      tags,
      text: body.trim(),
      done: box ? box[1] !== ' ' : null,
      description: '',
    };
    entries.push(last);
  });
  if (kind === 'mem') for (const e of entries) if (e.description) e.text = `${e.text} ${e.description.replace(/\s+/g, ' ')}`;
  return { lines, entries };
}

// --- Memories -----------------------------------------------------------------------------

export const memoryEntry = (e) => ({
  id: e.id,
  content: e.text.replace(/\s+/g, ' ').slice(0, 1000),
  kind: e.tags.kind,
  sensitive: e.tags.sensitive === true,
});
export const memoryLine = (m) =>
  `- ${oneLine(m.content)} ${writeTags({ mem: m.id.slice(0, 8), kind: m.kind, from: m.source_type, on: m.created_at.slice(0, 10), sensitive: Boolean(m.sensitive) })}`;

// --- Goals --------------------------------------------------------------------------------

export function goalEntry(e) {
  const tagged = ['active', 'paused', 'completed', 'abandoned'].includes(e.tags.status) ? e.tags.status : 'active';
  // The box is what the user sees and ticks: it wins over the hidden comment.
  const closed = ['completed', 'abandoned'].includes(tagged);
  const status = e.done === true ? (closed ? tagged : 'completed') : e.done === false && closed ? 'active' : tagged;
  return {
    id: e.id,
    title: e.text.replace(/\s+/g, ' ').slice(0, 200),
    description: e.description.slice(0, 4000),
    status,
    priority: Math.max(0, Math.min(3, Number(e.tags.priority) || 0)),
    project_id: typeof e.tags.project === 'string' ? e.tags.project : null,
    agent_id: typeof e.tags.agent === 'string' ? e.tags.agent : '',
  };
}
export const goalLine = (g) =>
  [
    `- [${['completed', 'abandoned'].includes(g.status) ? 'x' : ' '}] ${oneLine(g.title)} ${writeTags({ goal: g.id.slice(0, 8), status: g.status, priority: g.priority || undefined, project: g.project_id, agent: g.agent_id })}`,
    ...visible(g.description || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => `  ${l}`),
  ].join('\n');

/**
 * Same file with some entries replaced, removed or added. Everything else keeps its place and its form.
 * @param {Map<number, string|null>} changes  by index of entry: its new text, or null to remove it
 * @param {string[]} added
 */
export function patchEntries({ lines, entries }, changes, added) {
  const out = [];
  let at = 0;
  entries.forEach((e, i) => {
    out.push(...lines.slice(at, e.from));
    if (!changes.has(i)) out.push(...lines.slice(e.from, e.to));
    else if (changes.get(i) !== null) out.push(changes.get(i));
    at = e.to;
  });
  out.push(...lines.slice(at));
  if (added.length) {
    while (out.length && !out.at(-1).trim()) out.pop();
    // A list starts after an empty line; it goes on right below its last item.
    if (out.length && !/^([-*+]\s|\s+\S)/.test(out.at(-1))) out.push('');
    out.push(...added);
  }
  return `${out.join('\n').replace(/\n+$/, '')}\n`;
}
