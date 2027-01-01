// One reply, one command. A small model writes it in a block of code; this reads it exactly, or says why it cannot.
const LANGS = new Set(['', 'bash', 'sh', 'shell', 'console', 'powershell', 'pwsh', 'ps1', 'tool_code']);
const THINK_OPEN = '<think>';
const THINK_CLOSE = '</think>';
export const FINISH = 'COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT';

/** A line that can only be a command: a usual program, then what a sentence has not. */
const BARE = /^(?:cd|ls|cat|sed|awk|grep|find|mkdir|touch|rm|mv|cp|git|printf|echo|nl|head|tail|tee|python3?|node|npm|npx|pytest|bash|sh|Get-\w+|Set-\w+|Add-Content|Remove-Item)\s+(?=.*[-/.'"*|<>=\\$])\S.*[^.!?:]$/;
/** The mark of the end glued to a last command: the command is run, and the end is said after it. */
const withoutEnd = (body) => (!body.includes(FINISH) || isFinishCommand({ body }) ? body : body.replace(new RegExp(`\\s*(?:&&|;|\\n)\\s*(?:echo\\s+)?["']?${FINISH}["']?\\s*$`), '') || body);

/** @returns {{cmd:{lang:string, body:string}, before:string}|{error:string}} `before`: what it says ahead of the command */
export function parseOneCommand(reply) {
  let text = String(reply ?? '').replace(/\r\n?/g, '\n').trimStart();
  if (text.startsWith(THINK_OPEN)) {
    const end = text.indexOf(THINK_CLOSE);
    if (end < 0) return { error: 'réflexion non terminée' };
    text = text.slice(end + THINK_CLOSE.length);
  }
  // Granite 3.3 and SmolLM2 put it between the name of the tool. As with calls, the first one counts.
  const named = text.includes('```') ? null : /<shell>([\s\S]{1,8000}?)<\/shell>/.exec(text);
  if (named) text = `${text.slice(0, named.index)}\n\`\`\`shell\n${named[1].trim()}\n\`\`\``;
  const blocks = [];
  const said = [];
  let open = null;
  for (const line of text.split('\n')) {
    if (!open) {
      const m = line.match(/^ {0,3}(`{3,})[ \t]*([\w-]*)[ \t]*$/);
      if (m) open = { size: m[1].length, lang: m[2].toLowerCase(), lines: [] };
      else if (!blocks.length) said.push(line);
    } else {
      const m = line.match(/^ {0,3}(`{3,})[ \t]*$/);
      if (m && m[1].length >= open.size) {
        blocks.push(open);
        open = null;
      } else open.lines.push(line);
    }
  }
  if (open) return { error: 'bloc non fermé' };
  // The command of the end, written without its block: it has finished all the same.
  if (!blocks.length && said.some((l) => isFinishCommand({ body: l }))) return { cmd: { lang: 'shell', body: FINISH }, before: said.filter((l) => !isFinishCommand({ body: l })).join('\n').trim() };
  // Phi-4 mini gives its command alone, without a block: nothing else is said, so nothing else can be meant.
  const alone = said.map((l) => l.trim()).filter(Boolean);
  if (!blocks.length && alone.length && alone.length <= 3 && alone.every((l) => BARE.test(l))) return { cmd: { lang: 'shell', body: withoutEnd(alone.join('\n')) }, before: '' };
  if (blocks.length !== 1) return { error: `${blocks.length} bloc trouvé, il en faut exactement un` };
  const { lang, lines } = blocks[0];
  if (!LANGS.has(lang)) return { error: `langue refusée : ${lang}` };
  const body = withoutEnd(lines.join('\n').trim());
  if (!body || body.split('\n').every((l) => !l.trim() || l.trim().startsWith('#'))) return { error: 'commande vide' };
  return { cmd: { lang: lang || 'shell', body }, before: said.join('\n').trim() };
}

export function isFinishCommand(cmd) {
  return new RegExp(`^(echo\\s+)?["']?${FINISH}["']?$`).test(cmd.body.trim());
}

/** A call written as text in the words of a model: never the example of an answer, as a block of bash can be. */
export const callInWords = (text) => /<tool_call|<function=|<shell>|```tool_code|"name"\s*:\s*"(?:shell|edit)"/.test(String(text || ''));

/** "The task is complete…" given to the shell: Granite 3.3 ends this way. */
export const saysItEnded = (body) => /^(?:the (?:task|work|job)\b[^\n]*\b(?:complete|completed|done|finished)|(?:le travail|la t[âa]che)\b[^\n]*\b(?:termin|fini|accompli))/i.test(String(body || '').trim());
