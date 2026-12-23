// What the builder adds to an agent: blocks in order, specialists, finer permissions. Everything that comes from a
// form, a file or a model goes through here before it is kept.
import crypto from 'node:crypto';
import { tr } from '../i18n.mjs';

const text = (v, max) =>
  String(v ?? '')
    .trim()
    .slice(0, max);
const temperature = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(0, Math.min(2, Number(v))));
const uid = (v) => (/^[a-z0-9-]{1,40}$/i.test(v || '') ? v : crypto.randomBytes(4).toString('hex'));

/** read, search: tools that only read. decide: yes or no, and no ends the work. ask: the user. act: every tool it has. tell: the answer. */
export const KINDS = ['read', 'search', 'decide', 'ask', 'act', 'tell'];
export const MAX_BLOCKS = 12;
/** These two change nothing: they can be done at the same time. */
const READS = new Set(['read', 'search']);

export const kindName = (kind) =>
  ({
    read: tr('Lire', 'Read'),
    search: tr('Chercher', 'Search'),
    decide: tr('Décider', 'Decide'),
    ask: tr('Demander accord', 'Ask for consent'),
    act: tr('Agir', 'Act'),
    tell: tr('Prévenir', 'Tell'),
  })[kind] || kind;

export function cleanHelpers(list) {
  const out = [];
  for (const h of Array.isArray(list) ? list.slice(0, 8) : []) {
    const name = text(h?.name, 60).replace(/\s+/g, ' ');
    const mission = text(h?.mission, 2000);
    if (!name || !mission || out.some((x) => x.name.toLowerCase() === name.toLowerCase())) continue;
    out.push({
      id: uid(h.id),
      name,
      does: text(h.does, 160),
      mission,
      personality: text(h.personality, 4000),
      /** When the agent should hand it work, in words. */
      when: text(h.when, 300),
      model: text(h.model, 300),
      context: h.context === 'isolated' ? 'isolated' : 'shared',
      /** null: every tool that reads, among those of the agent. */
      tools: Array.isArray(h.tools) ? [...new Set(h.tools.map((x) => text(x, 120)).filter(Boolean))].slice(0, 60) : null,
      on: h.on !== false,
    });
  }
  return out;
}

export function cleanFlow(list, helpers = []) {
  const out = [];
  for (const b of Array.isArray(list) ? list.slice(0, MAX_BLOCKS) : []) {
    if (!KINDS.includes(b?.kind)) continue;
    const words = text(b.text, 600);
    if (!words) continue;
    out.push({
      id: uid(b.id),
      kind: b.kind,
      text: words,
      model: text(b.model, 300),
      temperature: temperature(b.temperature),
      helper: b.kind !== 'ask' && helpers.some((h) => h.id === b.helper && h.on) ? b.helper : '',
      together: Boolean(b.together) && READS.has(b.kind) && READS.has(out.at(-1)?.kind),
      /** Only a decision goes back: to an earlier block, and a number of times that is written here. */
      back: b.kind === 'decide' && out.some((x) => x.id === b.back) ? b.back : '',
      times: b.kind === 'decide' && out.some((x) => x.id === b.back) ? Math.max(1, Math.min(5, Math.round(Number(b.times)) || 1)) : 0,
    });
  }
  return out;
}

export const cleanPerms = (p) =>
  Object.fromEntries(
    Object.entries(p && typeof p === 'object' && !Array.isArray(p) ? p : {})
      .filter(([k]) => /^[a-z0-9_-]{2,120}$/i.test(k))
      .map(([k, v]) => [k, cleanRule(v)])
      .filter(([, v]) => v)
      .slice(0, 100)
  );

/** 'deny', 'ask', 'always'; 'read' comes from older agents. `always` can hold sites, folders and an end. */
function cleanRule(v) {
  const o = v && typeof v === 'object' ? v : { rule: v };
  if (o.rule !== 'always') return ['deny', 'ask', 'read'].includes(o.rule) ? o.rule : '';
  const list = (x) =>
    (Array.isArray(x) ? x : [])
      .map((y) => text(y, 300))
      .filter(Boolean)
      .slice(0, 50);
  const until = Date.parse(o.until);
  return { rule: 'always', hosts: list(o.hosts), folders: list(o.folders), until: Number.isFinite(until) ? new Date(until).toISOString() : '' };
}

/** Without any "always": for what comes from elsewhere. */
export const withoutAlways = (perms) => Object.fromEntries(Object.entries(cleanPerms(perms)).filter(([, v]) => v.rule !== 'always'));

/** The rule of the longest group that holds this tool. */
export function permOf(perms, name) {
  let best = '';
  for (const k of Object.keys(perms || {})) if ((name === k || (k.endsWith('_') && name.startsWith(k))) && k.length > best.length) best = k;
  return best ? perms[best] : '';
}

/** Blocks that go together, in order. */
export function groupsOf(flow) {
  const out = [];
  for (const b of flow) {
    if (b.together && out.length) out.at(-1).push(b);
    else out.push([b]);
  }
  return out;
}

/** In a conversation the blocks are a way to work; when a task starts, OpenLab runs them one by one (flow.mjs). */
export const flowGuide = (flow) =>
  flow?.length
    ? `${tr('Ta façon de travailler, dans l’ordre :', 'How you work, in order:')}\n${flow.map((b, i) => `${i + 1}. ${kindName(b.kind)} : ${b.text}`).join('\n')}`
    : '';
