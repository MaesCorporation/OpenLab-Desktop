// One reply, one command. A small model writes it in a block of code; this reads it exactly, or says why it cannot.
const LANGS = new Set(['', 'bash', 'sh', 'shell', 'console', 'powershell', 'pwsh', 'ps1', 'tool_code']);
/** How far its closing line may be from the margin: three spaces, as in Markdown, or as far as its first line. Further in, it belongs to the text of the command. */
const inset = (line) => Math.max(3, line.search(/`/));
const THINK_OPEN = '<think>';
const THINK_CLOSE = '</think>';
export const FINISH = 'COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT';

/** A line that can only be a command: a usual program, then what a sentence has not. */
const BARE = /^(?:cd|ls|cat|sed|awk|grep|find|mkdir|touch|rm|mv|cp|git|printf|echo|nl|head|tail|tee|python3?|node|npm|npx|pytest|bash|sh|Get-\w+|Set-\w+|Add-Content|Remove-Item)\s+(?=.*[-/.'"*|<>=\\$])\S.*[^.!?:]$/;
/** Nothing but commands, without a block. */
export function bareCommands(text) {
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  return lines.length > 0 && lines.length <= 3 && lines.every((l) => BARE.test(l));
}
/** The mark of the end glued to a last command: the command is run, and the end is said after it. */
const withoutEnd = (body) => (!body.includes(FINISH) || isFinishCommand({ body }) ? body : body.replace(new RegExp(`\\s*(?:&&|;|\\n)\\s*(?:echo\\s+)?["']?${FINISH}["']?\\s*$`), '') || body);

/**
 * A call written as JSON where the command should be: `{"function": "edit", "params": {…}}` (Granite 3.3),
 * `{"name": "shell", "arguments": {…}}` (Qwen, Hermes). Given to the shell as it is, it can only fail.
 * @returns {{name:'shell'|'edit', args:object}|null}
 */
export function callInJson(body) {
  const text = String(body || '').replace(/^\s*<tool_call>|<\/tool_call>\s*$/g, '').trim();
  if (!text.startsWith('{') || !text.endsWith('}')) return null;
  let given;
  try {
    given = JSON.parse(text);
  } catch {
    return null;
  }
  const inside = given.function && typeof given.function === 'object' ? given.function : given;
  const name = [inside.name, inside.function, inside.tool, inside.tool_name].find((n) => typeof n === 'string');
  let args = [inside.arguments, inside.params, inside.parameters, inside.args, inside.input].find((a) => a && (typeof a === 'object' || typeof a === 'string'));
  if (typeof args === 'string') {
    try {
      args = JSON.parse(args);
    } catch {
      return null;
    }
  }
  if (!name || !args || typeof args !== 'object') return null;
  return name === 'edit' ? { name, args } : /^(?:shell|bash|sh|powershell)$/i.test(name) ? { name: 'shell', args } : null;
}

/**
 * @param {string} reply
 * @param {{first?:boolean}} [how] `first`: told once already to give one block, it gave several again (its command, then the
 *   output it imagines): the first command counts, as the first call does
 * @returns {{cmd:{lang:string, body:string}, before:string, alone?:boolean}|{error:string}} `before`: what it says ahead of
 *   the command; `alone: false`: other blocks were left out
 */
export function parseOneCommand(reply, { first = false } = {}) {
  let text = String(reply ?? '').replace(/\r\n?/g, '\n').trimStart();
  if (text.startsWith(THINK_OPEN)) {
    const end = text.indexOf(THINK_CLOSE);
    if (end < 0) return { error: 'réflexion non terminée' };
    text = text.slice(end + THINK_CLOSE.length);
  }
  // Granite 3.3 and SmolLM2 put it between the name of the tool. As with calls, the first one counts.
  const tagged = /<tool_call>\s*(\{[\s\S]{1,8000}?\})\s*<\/tool_call>/.exec(text);
  const named = text.includes('```') ? null : /<shell>([\s\S]{1,8000}?)<\/shell>/.exec(text) || (callInJson(tagged?.[1]) ? tagged : null);
  if (named) text = `${text.slice(0, named.index)}\n\`\`\`shell\n${named[1].trim()}\n\`\`\``;
  const blocks = [];
  const said = [];
  let open = null;
  for (const line of text.split('\n')) {
    if (!open) {
      // Mistral 7B sets its blocks four spaces in, or more, in a list.
      const m = line.match(/^ {0,8}(`{3,})[ \t]*([\w-]*)[ \t]*$/);
      if (m) open = { in: inset(line), size: m[1].length, lang: m[2].toLowerCase(), lines: [] };
      else if (!blocks.length) said.push(line);
    } else {
      const m = line.match(/^ {0,8}(`{3,})[ \t]*$/);
      if (m && m[1].length >= open.size && inset(line) <= open.in) {
        blocks.push(open);
        open = null;
      } else open.lines.push(line);
    }
  }
  if (open) return { error: 'bloc non fermé' };
  // The command of the end, written without its block: it has finished all the same.
  if (!blocks.length && said.some((l) => isFinishCommand({ body: l }))) return { cmd: { lang: 'shell', body: FINISH }, before: said.filter((l) => !isFinishCommand({ body: l })).join('\n').trim() };
  // Phi-4 mini gives its command alone, without a block: nothing else is said, so nothing else can be meant.
  if (!blocks.length && callInJson(said.join('\n'))) return { cmd: { lang: 'shell', body: said.join('\n').trim() }, before: '' };
  const alone = said.map((l) => l.trim()).filter(Boolean);
  if (!blocks.length && bareCommands(alone.join('\n'))) return { cmd: { lang: 'shell', body: withoutEnd(alone.join('\n')) }, before: '' };
  const chosen = blocks.length === 1 ? blocks[0] : first ? blocks.find((b) => b.lang && LANGS.has(b.lang) && b.lines.some((l) => l.trim())) : null;
  if (!chosen) return { error: `${blocks.length} bloc trouvé, il en faut exactement un` };
  const { lines } = chosen;
  const lang = chosen.lang === 'json' && callInJson(lines.join('\n')) ? 'shell' : chosen.lang;
  if (!LANGS.has(lang)) return { error: `langue refusée : ${lang}` };
  const body = withoutEnd(lines.join('\n').trim());
  if (!body || body.split('\n').every((l) => !l.trim() || l.trim().startsWith('#'))) return { error: 'commande vide' };
  return { cmd: { lang: lang || 'shell', body }, before: said.join('\n').trim(), ...(blocks.length > 1 ? { alone: false } : {}) };
}

export function isFinishCommand(cmd) {
  return new RegExp(`^(echo\\s+)?["']?${FINISH}["']?$`).test(cmd.body.trim());
}

/** A call written as text in the words of a model: never the example of an answer, as a block of bash can be. */
export const callInWords = (text) => /<tool_call|<function=|<shell>|```tool_code|"(?:name|function|tool)"\s*:\s*"(?:shell|edit)"/.test(String(text || ''));

/** A whole sentence between quotes, and nothing else: no program has such a name. Llama 3.2 gives its last words so. */
const quotedSentence = (text) => /^["'][A-ZÀ-Ý][^\n]{3,1200}[.!?]["']$/.test(text) && text[0] === text.at(-1) && !text.slice(1, -1).includes(text[0]) && text.split(' ').length > 3;
const DONE_WORDS = /(?<![\wÀ-ÿ])(?:correcte?|terminée?|finie?|finition|créée?|modifiée?|ajoutée?|corrigée?|faite?|succès|done|complete|completed|finished|created|changed|updated|added|fixed|successfully|correct)(?![\wÀ-ÿ])/i;
const NOT_YET = /(?<![\wÀ-ÿ])(?:pas|plus|jamais|aucune?|rien|échou[\wÀ-ÿ]*|échec|erreurs?|not|never|fail\w*|errors?|vais|will|now|maintenant|encore|si|if)(?![\wÀ-ÿ])|\bn['’]/i;
/** `echo 'The file is created.'`, alone: said after a change, it is its last words. '' for anything else. */
export function echoedEnd(body) {
  const words = /^echo\s+((["'])[^"'`$\\\n>|]{10,400}\2)$/.exec(String(body || '').trim())?.[1].slice(1, -1).trim() || '';
  return words.split(' ').length > 3 && DONE_WORDS.test(words) && !NOT_YET.test(words) ? words : '';
}

/** "The task is complete…" given to the shell: Granite 3.3 ends this way. */
export const saysItEnded = (body) => quotedSentence(String(body || '').trim()) || /^(?:the (?:task|work|job)\b[^\n]*\b(?:complete|completed|done|finished)|(?:le travail|la t[âa]che)\b[^\n]*\b(?:termin|fini|accompli))/i.test(String(body || '').trim());

/** Somebody else's turn, written by the model itself. */
const OTHER_TURN = /^\s*(?:user|human|utilisateur)\s*:\s*\S/i;

/**
 * What a reply needs is there, and the model goes on: it writes the result it imagines, then the next words of the user.
 * Granite 3.3 on a slow computer spent twenty minutes so. Agents that work in text stop there (ReAct, arXiv 2210.03629: the
 * reply ends where the observation would begin).
 * @param {string} text what is written so far
 * @param {boolean} blocks one command in a block is waited for: what follows it is of no use
 * @returns {number} where the useful part ends, or -1
 */
export function endOfReply(text, blocks) {
  let at = 0;
  if (text.trimStart().startsWith(THINK_OPEN)) {
    const end = text.indexOf(THINK_CLOSE);
    if (end < 0) return -1;
    at = end + THINK_CLOSE.length;
  }
  let open = null;
  for (let next = text.indexOf('\n', at); next >= 0; at = next + 1, next = text.indexOf('\n', at)) {
    const line = text.slice(at, next);
    const fence = /^ {0,8}(`{3,})[ \t]*([\w-]*)[ \t]*\r?$/.exec(line);
    if (!open) {
      if (fence) open = { in: inset(line), size: fence[1].length, lang: fence[2].toLowerCase(), from: next + 1 };
      else if (OTHER_TURN.test(line) && text.slice(0, at).trim()) return at;
    } else if (fence && !fence[2] && fence[1].length >= open.size && inset(line) <= open.in) {
      const body = text.slice(open.from, at).trim();
      if (blocks && open.lang && LANGS.has(open.lang) && body && !body.includes(FINISH)) return next;
      open = null;
    }
  }
  return -1;
}
