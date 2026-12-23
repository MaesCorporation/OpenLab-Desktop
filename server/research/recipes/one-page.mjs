// One page, and only one: the answer, what it rests on, what to do. The code counts the pages of the file it made.
import { tr } from '../../i18n.mjs';
import { countIn } from '../../files/size.mjs';

const MOST = 320;
const words = (s) => (String(s).match(/[\p{L}\p{N}]+/gu) || []).length;
/** Whole paragraphs, up to the room of a page: never cut in the middle of a sentence. */
export function fitted(text, most = MOST) {
  const out = [];
  let left = most;
  for (const p of String(text).split(/\n{2,}/)) {
    const n = words(p.replace(/\]\([^)]*\)/g, ']'));
    if (n > left) {
      const lines = p.split(/(?<=[.!?…])\s+(?=[\p{Lu}«“])|\n/u);
      const kept = [];
      for (const l of lines) {
        if (words(l) > left) break;
        kept.push(l);
        left -= words(l);
      }
      if (kept.length) out.push(kept.join(/^\s*[-*•]/.test(p) ? '\n' : ' '));
      break;
    }
    out.push(p);
    left -= n;
  }
  return out
    .join('\n\n')
    .replace(/\n+#+[^\n]*\s*$/, '')
    .trim();
}

export default {
  id: 'one-page',
  name: ['Note d’une page', 'One-page note'],
  help: ['La réponse, ses raisons et la suite, sur une seule page.', 'The answer, its reasons and what comes next, on a single page.'],
  gives: ['Word, PDF', 'Word, PDF'],
  words: {
    named: /\b(?:note (?:de synthese|d'une page|sur une page)|une page de synthese|one-page(?:r| note| summary| memo)?|one page (?:note|summary|memo))\b/,
    clear: /\b(?:d'une page|one-page)\b/,
  },
  ask: [
    { id: 'reader', text: ['Qui va la lire ?', 'Who will read it?'], hint: ['Par exemple : la direction, un client', 'For example: the management, a client'] },
  ],
  specialists: [],
  level: 'quick',

  plan: (_study, kit) => kit.simple(tr('Note d’une page', 'One-page note')),
  code: { result: (study, kit) => study.report.build?.text || kit.notDone() },

  async build(ctx) {
    const reader = ctx.answer('reader');
    const body = await ctx.ask(
      [
        tr(
          `Écris une note d’une page : ${MOST} mots au plus. D’abord la réponse en deux phrases, puis « ## Pourquoi » avec 3 à 5 points sourcés [S…], puis « ## Et maintenant » avec 2 à 4 actions. Rien d’autre : ni titre général, ni introduction.`,
          `Write a one-page note: ${MOST} words at most. First the answer in two sentences, then “## Why” with 3 to 5 sourced points [S…], then “## What next” with 2 to 4 actions. Nothing else: no general title, no introduction.`
        ),
        reader && tr(`Elle sera lue par : ${reader}.`, `It will be read by: ${reader}.`),
        ctx.confirmed(),
      ]
        .filter(Boolean)
        .join('\n\n'),
      { maxTokens: 1500 }
    );
    const text = fitted(ctx.checked(body));
    ctx.keep({ text });
    const page = `# ${ctx.study.title}\n\n${ctx.plain(text)}`;
    await ctx.give(tr('note.docx', 'note.docx'), page);
    const pdf = await ctx.give('note.pdf', page, { pages: 1 }).catch(() => null); // a sign the PDF fonts lack: the Word file has it
    ctx.keep({ pages: pdf ? await countIn('note.pdf', pdf) : 0 });
  },
  checks: [(ctx) => (ctx.build.pages > 1 ? [tr(`La note fait ${ctx.build.pages} pages.`, `The note has ${ctx.build.pages} pages.`)] : [])],
};
