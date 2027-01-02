// What is shown above an answer: the thinking the model gave, word for word, and what OpenLab really did.
// The two are never mixed. Secrets are hidden here, before anything is shown or saved.
import { strayFigures } from './said.mjs';
import { redact, redactText } from '../proactive/policy.mjs';

/** Enough for hours of thinking; past it, the block says that the end is missing. */
export const MAX_THINKING = 60_000;
const OPEN = '<think>';
const CLOSE = '</think>';

export class Trace {
  /** @param {{secrets?:string[], onEvent?:(ev:object)=>void, now?:()=>number}} [p] */
  constructor({ secrets = [], onEvent = () => {}, now = Date.now, resume = null } = {}) {
    this.secrets = secrets;
    this.onEvent = onEvent;
    this.now = now;
    this.started = now();
    this.text = resume?.text || '';
    this.held = '';
    this.ms = resume?.ms || 0;
    /** In the order it happened: a piece of its thinking, or an action by its id. */
    this.steps = resume?.steps || [];
    this.since = null;
    this.round();
  }

  /** A new call to the model: its text can start with its thinking, between tags. */
  round() {
    this.start = '';
    this.inTags = false;
    this.settled = false;
  }

  /** Every event of the run goes through here. */
  event(ev) {
    if (ev.type === 'thinking') return this._think(ev.content);
    if (ev.type === 'delta') return this._delta(ev);
    this._pause();
    if (ev.type === 'tool_start') this.steps.push({ tool: ev.id });
    if ('args' in ev || 'output' in ev)
      return this.onEvent({
        ...ev,
        ...('args' in ev ? { args: redact(ev.args, this.secrets) } : {}),
        ...('output' in ev ? { output: redactText(ev.output, this.secrets) } : {}),
      });
    this.onEvent(ev);
  }

  /** Some servers leave the thinking in the text: it is taken out while it arrives. */
  _delta(ev) {
    if (this.settled) {
      this._pause();
      return this.onEvent(ev);
    }
    this.start += ev.content;
    if (!this.inTags) {
      const seen = this.start.trimStart();
      if (!seen || (seen.length < OPEN.length && OPEN.startsWith(seen))) return;
      if (!seen.startsWith(OPEN)) {
        this.settled = true;
        this._pause();
        return this.onEvent({ ...ev, content: this.start });
      }
      this.inTags = true;
      this.start = seen.slice(OPEN.length);
    }
    const end = this.start.indexOf(CLOSE);
    if (end < 0) {
      // The end tag can arrive in pieces.
      const keep = Math.max(0, this.start.length - CLOSE.length);
      if (keep) this._think(this.start.slice(0, keep));
      this.start = this.start.slice(keep);
      return;
    }
    if (end) this._think(this.start.slice(0, end));
    this._pause();
    this.settled = true;
    const rest = this.start.slice(end + CLOSE.length).trimStart();
    if (rest) this.onEvent({ ...ev, content: rest });
  }

  _think(content) {
    this.since ??= this.now();
    this.last = this.now();
    this.held += content;
    // A secret can be cut between two pieces: only whole sentences leave, and never half a key.
    if (/-----BEGIN(?![\s\S]*-----END [^-]*-----)/.test(this.held)) return;
    let cut = Math.max(this.held.lastIndexOf('\n'), this.held.lastIndexOf('. '), this.held.lastIndexOf('。'));
    if (cut < 0 && this.held.length > 600) cut = this.held.lastIndexOf(' ', this.held.length - 200);
    if (cut >= 0) this._release(cut + 1);
  }

  _release(n) {
    const clean = redactText(this.held.slice(0, n), this.secrets);
    this.held = this.held.slice(n);
    if (!clean) return;
    this.text += clean;
    const last = this.steps.at(-1);
    if (last?.think !== undefined) last.think += clean;
    else this.steps.push({ think: clean });
    this.onEvent({ type: 'thinking', content: clean });
  }

  /** The model stopped thinking: to answer, to use a tool, or because it is over. */
  _pause() {
    if (this.since === null) return;
    this.ms += this.last - this.since;
    this.since = null;
    this._release(this.held.length);
    if (this.text && !this.text.endsWith('\n\n')) {
      this.text += '\n\n';
      this.onEvent({ type: 'thinking', content: '\n\n' });
    }
  }

  /** What is saved with the answer. `thinking` is null when the model gave none: it is said, not made up. */
  done() {
    // A text that ended before it could be told apart from a tag.
    if (!this.settled && !this.inTags && this.start) this.onEvent({ type: 'delta', content: this.start });
    if (this.inTags && !this.settled && this.start) this._think(this.start);
    this.settled = true;
    this._pause();
    const text = redactText(this.text, this.secrets).trim();
    return {
      ms: this.now() - this.started,
      thinking: text ? { text: text.slice(0, MAX_THINKING), ms: this.ms, ...(text.length > MAX_THINKING ? { cut: true } : {}) } : null,
      ...(this.steps.some((s) => s.tool) ? { steps: this._told() } : {}),
    };
  }

  /** Whole sentences were hidden one by one; together, once more, and no longer than the rest. */
  _told() {
    let left = MAX_THINKING;
    return this.steps.flatMap((s) => {
      if (s.tool) return [s];
      const think = redactText(s.think, this.secrets).trim().slice(0, left);
      left -= think.length;
      return think ? [{ think }] : [];
    });
  }

  calls(executed) {
    return executed.map((t) => ({ ...t, args: redact(t.args, this.secrets), output: redactText(t.output, this.secrets), ...(t.view ? { view: redact(t.view, this.secrets) } : {}) }));
  }
}

/** The text of an answer, without the thinking a server left in it. */
export const withoutThinking = (text) => String(text || '').replace(/^\s*<think>[\s\S]*?(<\/think>\s*|$)/, '');

/** Only the end mark of its thinking is there: what comes before it was thinking, not an answer. Written as code, it is a word like another. */
export function loneThinking(text) {
  const end = /(?<!`)<\/think>(?!`)\s*/.exec(String(text || ''));
  return end && !text.slice(0, end.index).includes(OPEN) ? { thinking: text.slice(0, end.index), text: text.slice(end.index + end[0].length) } : null;
}

// --- What the model says it did, and nothing shows it --------------------------------------------------------

const CLAIMS = [
  {
    kind: 'search',
    re: /\b(?:j[’']ai (?:bien |donc )?(?:recherché|cherché|fait (?:une|des|plusieurs) recherches?|effectué (?:une|des|plusieurs) recherches?|lancé (?:une|des) recherches?|vérifié)[^.!?\n]{0,60}(?:web|internet|en ligne)|(?:I|I[’']ve|I have) (?:just )?(?:searched|looked up|checked|browsed)[^.!?\n]{0,60}(?:web|internet|online))/i,
    did: (n) => /web_search|http_fetch|^browser_|^mcp__|^delegate_task$/.test(n),
  },
  {
    kind: 'file',
    re: /\b(?:j[’']ai (?:bien |donc )?(?:enregistré|sauvegardé|supprimé|renommé|déplacé)[^.!?\n]{0,50}(?:fichier|dossier|disque|bureau|ordinateur)|(?:I|I[’']ve|I have) (?:just )?(?:saved|deleted|renamed|moved)[^.!?\n]{0,50}(?:file|folder|disk|desktop|computer))/i,
    did: (n) => /fs_|shell|^code_|^skill_exec_|^mcp__|^sandbox_|^delegate_task$/.test(n),
  },
  {
    kind: 'run',
    re: /\b(?:j[’']ai (?:bien |donc )?(?:exécuté|lancé|testé)[^.!?\n]{0,50}(?:code|script|commande|programme|tests)|(?:I|I[’']ve|I have) (?:just )?(?:run|ran|executed|tested)[^.!?\n]{0,50}(?:code|script|command|program|tests))/i,
    did: (n) => /shell|^skill_exec_|^mcp__|^sandbox_|^delegate_task$/.test(n),
  },
  {
    kind: 'send',
    re: /\b(?:j[’']ai (?:bien |donc )?envoyé[^.!?\n]{0,50}(?:message|mail|e-mail|courriel|notification)|(?:I|I[’']ve|I have) (?:just )?sent[^.!?\n]{0,50}(?:message|mail|e-mail|email|notification))/i,
    did: (n) => /^mcp__|^browser_|message|notif|mail|http_fetch|^delegate_task$/.test(n),
  },
];

/**
 * What the answer says was done while no successful action shows it. Only plain first-person sentences are read,
 * outside of quotes, code and letters written for the user: a doubt says nothing.
 */
export function unconfirmed(text, toolCalls = [], { files = [], texts = null } = {}) {
  const plain = String(text || '')
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/^\s*>.*$/gm, ' ')
    .replace(/«[^»]*»|“[^”]*”|"[^"\n]*"/g, ' ');
  if (/^\W*(?:objet|subject)\s*:/im.test(plain) || /^\s*(?:cher|chère|dear|bonjour (?:madame|monsieur))\b/im.test(plain)) return [];
  const done = toolCalls.filter((t) => !t.isError && !t.guard).map((t) => String(t.name));
  const out = CLAIMS.flatMap(({ kind, re, did }) => {
    const m = re.exec(plain);
    return m && !done.some(did) ? [{ kind, quote: m[0].replace(/[*_#]/g, '').trim().slice(0, 160) }] : [];
  });
  // What OpenLab saw: the files it holds, and all that was asked, read or worked out.
  if (!files) return out;
  const missing = missingFiles(String(text || ''), files, toolCalls);
  if (missing.length) out.push({ kind: 'missing-file', quote: missing.slice(0, 4).join(', ') });
  if (!texts) return out;
  const seen = [...texts, ...toolCalls.filter((t) => !t.isError).flatMap((t) => [t.output, JSON.stringify(t.args || '')])].map((t) => (typeof t === 'string' ? t : JSON.stringify(t ?? '')));
  const all = seen.join('\n').replaceAll('\\/', '/');
  const links = [...new Set(plain.match(/https?:\/\/[^\s<>()\]"'»*]+/g) || [])].map((u) => u.replace(/[.,;:!?]+$/, '')).filter((u) => !all.includes(u.replace(/\/$/, '')));
  if (links.length) out.push({ kind: 'link', quote: links.slice(0, 3).join(', ') });
  // Figures are compared with what was read: without any reading, the model says what it knows, and nothing is promised.
  if (toolCalls.some((t) => !t.isError && READ.test(t.name))) {
    const stray = strayFigures(plain, seen).slice(0, 5);
    if (stray.length) out.push({ kind: 'figure', quote: stray.map((n) => String(n)).join(' ; ') });
  }
  return out;
}

const READ = /web_search|http_fetch|fs_read|^code_|^browser_|^mcp__|^sandbox_|^skill_exec_/;
const FILE = /[\p{L}\p{N}][\p{L}\p{N}_.-]*\.(?:csv|tsv|xlsx?|pdf|docx?|pptx?|zip|png|jpe?g|svg|mp3|mp4|ods|odt)(?![\p{L}\p{N}])/giu;
/** Said to be there, ready, joined: not a name the model proposes. */
const GIVEN =
  /(?<!\p{L})(voici|ci-joint|jointe?s?|disponibles?|télécharg|créée?s?|générée?s?|enregistrée?s?|sauvegardée?s?|produite?s?|prête?s?|here(?: is|[’']s| are)|attached|available|download|created|generated|saved|produced|ready)(?!\p{L})/iu;
const FUTURE = /(?<!\p{L})(pourra|pourr|vous pouvez créer|je vais|il faut|créez|enregistrez|will|would|could|you can (?:create|save)|let me)/iu;

/** The files an answer gives, and that OpenLab does not have. */
function missingFiles(text, files, toolCalls) {
  const base = (n) => String(n).split(/[\\/]/).pop().toLowerCase();
  const have = new Set(files.map(base));
  // A program that names a file has not made it: what it made is in `files`.
  const touched = toolCalls.filter((t) => !t.isError && !/^sandbox_|^skill_exec_/.test(t.name)).map((t) => JSON.stringify(t.args || '') + String(typeof t.output === 'string' ? t.output : JSON.stringify(t.output || ''))).join('\n').toLowerCase();
  const out = new Set();
  // A link to a file inside a machine that nobody can open: the usual way to pretend.
  for (const [, to] of text.matchAll(/\]\(\s*((?:sandbox:|file:|attachment:|\/mnt\/|\.?\/?)[^)\s]*\.\w{2,5})\s*\)/g)) if (!have.has(base(to))) out.add(base(to));
  for (const line of text.replace(/```[\s\S]*?(```|$)/g, ' ').split(/\n|(?<=[.!?])\s/)) {
    if (!GIVEN.test(line) || FUTURE.test(line)) continue;
    for (const [name] of line.replace(/https?:\/\/\S+/g, ' ').matchAll(FILE)) if (!have.has(base(name)) && !touched.includes(base(name))) out.add(name);
  }
  return [...out];
}
