// Slides: as many as asked, counted in the file. The last one gives the sources, written by OpenLab.
import { themeOf } from '../../files/slides.mjs';
import { countAsked, countIn } from '../../files/size.mjs';
import { tr } from '../../i18n.mjs';
import { citations } from '../text.mjs';

const USUAL = 8;
/** The slides of an answer: a title each, eight lines at most. */
export function slidesIn(text) {
  const out = [];
  for (const l of String(text).split('\n')) {
    const h = /^\s*(?:#{1,3}\s+|\*\*(?:diapo(?:sitive)?|slide)\s*\d+\s*:?\s*)(.+?)\**\s*$/i.exec(l);
    if (h)
      out.push({
        title: h[1]
          .replace(/^(?:diapo(?:sitive)?|slide|titre|title)\s*\d+\s*[:.–-]\s*/i, '')
          .replace(/\*/g, '')
          .trim()
          // “1. The market”: the slide has its number already.
          .replace(/^\d{1,2}\s*[.)]\s+(?=\p{L})/u, ''),
        lines: [],
      });
    else if (l.trim() && out.length) out.at(-1).lines.push(l.trim());
  }
  return out.filter((s) => s.title && s.lines.length).map((s) => ({ ...s, lines: s.lines.slice(0, 8) }));
}

export default {
  id: 'slides',
  name: ['Présentation', 'Slides'],
  help: ['Des diapositives courtes, tirées de l’étude, avec leurs sources à la fin.', 'Short slides, taken from the study, with their sources at the end.'],
  gives: ['PowerPoint', 'PowerPoint'],
  words: {
    named:
      /\b(?:diaporama|power ?point|slide ?deck|deck|(?:\w+ )?(?:diapos|diapositives|slides)|presentation (?:de|en|of|in|with|avec) \w+ (?:diapos|diapositives|slides))\b/,
    clear: /\b(?:diaporama|power ?point|slide ?deck|\w+[ -](?:diapos?|diapositives?|slides?))\b/,
    // The word alone can also be a text about somebody: one question.
    maybe: /\b(?:fai[st]e?s?|prepare[rz]?|cree[rz]?|make|create|prepare)\b[^.?!]{0,30}\bpresentation\b/,
  },
  ask: [
    // One question for both: a recipe never asks more than two.
    {
      id: 'count',
      text: ['Combien de diapositives, et quelles couleurs ?', 'How many slides, and which colours?'],
      hint: [`${USUAL} en violet si vous ne dites rien. Aussi : océan, terre`, `${USUAL} in violet if you say nothing. Also: ocean, earth`],
    },
    {
      id: 'reader',
      text: ['Pour quel public ?', 'For which audience?'],
      hint: ['Par exemple : des investisseurs, une classe', 'For example: investors, a class'],
    },
  ],
  specialists: [],
  level: 'quick',

  plan: (_study, kit) => kit.simple(tr('Présentation', 'Slides')),
  code: { result: (study, kit) => study.report.build?.text || kit.notDone() },

  async build(ctx) {
    const said = Number(/\d{1,2}/.exec(ctx.answer('count'))?.[0]) || countAsked(ctx.study.question, 'pptx') || USUAL;
    const count = Math.max(2, Math.min(30, said));
    // The last one is for the sources, when there is room for it.
    const own = ctx.sources().length && count > 3 ? count - 1 : count;
    const reader = ctx.answer('reader');
    const ask = (wrong = '') =>
      ctx.ask(
        [
          tr(
            `Écris une présentation de ${own} diapositives exactement. Chacune : une ligne « # Titre » qui dit l’idée, puis 3 à 5 lignes « - » de douze mots au plus, avec la source [S…] des faits. La première donne la réponse à la question, la dernière dit quoi faire. Rien d’autre.`,
            `Write a presentation of exactly ${own} slides. Each one: a line “# Title” that says the idea, then 3 to 5 lines “-” of twelve words at most, with the source [S…] of the facts. The first gives the answer to the question, the last says what to do. Nothing else.`
          ),
          reader && tr(`Public : ${reader}.`, `Audience: ${reader}.`),
          wrong,
          ctx.confirmed(),
        ]
          .filter(Boolean)
          .join('\n\n'),
        { maxTokens: 3500 }
      );
    let slides = slidesIn(await ask());
    if (slides.length !== own) {
      const again = slidesIn(
        await ask(
          tr(
            `Ta réponse précédente avait ${slides.length} diapositives : il en faut ${own}.`,
            `Your previous answer had ${slides.length} slides: ${own} are needed.`
          )
        )
      );
      if (again.length && Math.abs(again.length - own) <= Math.abs(slides.length - own)) slides = again;
    }
    if (!slides.length) throw new Error(tr('le modèle n’a écrit aucune diapositive.', 'the model wrote no slide.'));
    slides = slides.slice(0, own);
    const text = ctx.checked(slides.map((s) => `# ${s.title}\n${s.lines.join('\n')}`).join('\n\n'));
    const cited = citations(text);
    const listed = ctx
      .sources()
      .filter((s) => cited.includes(s.n))
      .slice(0, 8);
    const deck = [
      ctx.plain(text),
      own < count && `# Sources\n${(listed.length ? listed : ctx.sources().slice(0, 8)).map((s) => `- [${s.n}] ${s.title}`).join('\n')}`,
    ]
      .filter(Boolean)
      .join('\n\n');
    const file = tr('presentation.pptx', 'slides.pptx');
    const data = await ctx.give(file, deck, { slides: count, theme: themeOf(ctx.answer('count')) });
    ctx.keep({
      count,
      is: data ? await countIn(file, data) : 0,
      text: slidesIn(text)
        .map((s, i) => `**${i + 1}. ${s.title}**\n\n${s.lines.join('\n')}`)
        .join('\n\n'),
    });
  },
  checks: [
    (ctx) =>
      ctx.build.is && ctx.build.is !== ctx.build.count
        ? [tr(`${ctx.build.is} diapositives au lieu de ${ctx.build.count}.`, `${ctx.build.is} slides instead of ${ctx.build.count}.`)]
        : [],
  ],
};
