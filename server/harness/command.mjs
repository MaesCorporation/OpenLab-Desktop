// One reply, one command. A small model writes it in a block of code; this reads it exactly, or says why it cannot.
const LANGS = new Set(['', 'bash', 'sh', 'shell', 'console', 'powershell', 'pwsh', 'ps1']);
const THINK_OPEN = '<think>';
const THINK_CLOSE = '</think>';
export const FINISH = 'COMPLETE_TASK_AND_SUBMIT_FINAL_OUTPUT';

/** @returns {{cmd:{lang:string, body:string}, before:string}|{error:string}} `before`: what it says ahead of the command */
export function parseOneCommand(reply) {
  let text = String(reply ?? '').replace(/\r\n?/g, '\n').trimStart();
  if (text.startsWith(THINK_OPEN)) {
    const end = text.indexOf(THINK_CLOSE);
    if (end < 0) return { error: 'réflexion non terminée' };
    text = text.slice(end + THINK_CLOSE.length);
  }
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
  if (blocks.length !== 1) return { error: `${blocks.length} bloc trouvé, il en faut exactement un` };
  const { lang, lines } = blocks[0];
  if (!LANGS.has(lang)) return { error: `langue refusée : ${lang}` };
  const body = lines.join('\n').trim();
  if (!body || body.split('\n').every((l) => !l.trim() || l.trim().startsWith('#'))) return { error: 'commande vide' };
  return { cmd: { lang: lang || 'shell', body }, before: said.join('\n').trim() };
}

export function isFinishCommand(cmd) {
  return new RegExp(`^(echo\\s+)?["']?${FINISH}["']?$`).test(cmd.body.trim());
}
