// A very detailed report: six to fifteen parts, each with its own questions, searches, writing and check. The others only read
// three lines of it. Its length follows its proofs: a part without a source says so in two lines.
import { LEVELS } from '../common.mjs';
import { tr } from '../../i18n.mjs';
import { conflictsText, threeLines } from '../build/cross.mjs';
import { chartsIn } from '../build/charts.mjs';

const partsOf = (study) => (study.use.recipe.outline || []).map((p, i) => ({ ...p, key: `p${i + 1}`, n: i + 1 }));
const bullets = (list) => list.map((l) => `- ${l}`).join('\n');
const isPart = (key) => /^p\d+$/.test(key);

/** What the other parts say, three lines each: only what was not refused by its source. */
function others(study, kit, except, room) {
  const list = kit.standing(study).filter((x) => isPart(x.key) && x.key !== except && x.body && !x.missing && !x.unsourced);
  const each = Math.max(90, Math.min(200, Math.floor(room / (3 * (list.length || 1)))));
  return list.map((x) => `**${x.title}**\n${threeLines(x.body, each).join('\n')}`).join('\n');
}

export const unsourced = (part) =>
  [
    tr(
      'Aucune source trouvée ne répond à cette partie : elle reste vide, plutôt que remplie sans preuve.',
      'No source found answers this part: it stays empty, rather than filled without proof.'
    ),
    part.asks?.length && `${tr('Questions sans réponse :', 'Questions without an answer:')} ${part.asks.join(' ; ')}`,
  ]
    .filter(Boolean)
    .join('\n');

export default {
  id: 'detailed-report',
  name: ['Rapport très détaillé', 'Very detailed report'],
  help: ['6 à 15 parties, chacune cherchée, écrite et vérifiée à part.', '6 to 15 parts, each one searched, written and checked apart.'],
  gives: ['Word, PDF, page', 'Word, PDF, page'],
  words: {
    named:
      /\b(?:rapport|etude|dossier|report|study)\b(?= (?:(?:tres|very) )?(?:detaille|complet|complete|approfondi|long)e?\b)|\b(?:very )?(?:detailed|in-depth|full|complete) (?:report|study)\b/,
    maybe: /\b(?:rapport|report)\b[^.]{0,40}\b(?:detaille|complet|approfondi|detailed|in-depth|parties|parts|chapitres|chapters)\b/,
  },
  ask: [
    {
      id: 'reader',
      text: ['Pour qui est ce rapport ?', 'Who is this report for?'],
      hint: ['Par exemple : des élus, un débutant', 'For example: elected officials, a beginner'],
    },
  ],
  specialists: [],
  level: 'balanced',
  outline: true,

  plan(study, kit) {
    const parts = partsOf(study);
    const alone = study.team.every((m) => ['researcher', 'checker', 'writer'].includes(m.key));
    return {
      sections: [
        { key: 'toc', title: tr('Sommaire', 'Contents'), code: true },
        { key: 'intro', title: 'Introduction' },
        ...parts.map((p) => ({ key: p.key, title: `${p.n}. ${p.title}` })),
        { key: 'unknown', title: tr('Ce qu’on ne sait pas', 'What is not known') },
        ...(study.parent_id ? [{ key: 'changes', title: tr('Ce qui a changé', 'What changed') }] : []),
        { key: 'method', title: tr('Méthode', 'Method'), code: true },
        { key: 'annex', title: tr('Annexes', 'Annexes'), code: true },
        { key: 'brief', title: tr('Synthèse', 'Summary') },
      ],
      steps: [
        // A team larger than who searches, writes and checks works first: each part then takes what concerns it.
        ...(alone ? [] : kit.team),
        ...parts.flatMap((p) => [
          kit.step('search', kit.member('researcher'), { part: p.key, title: p.title }),
          kit.write(p.key, `${p.n}. ${p.title}`, { part: p.key }),
          kit.step('proof', kit.member('checker'), { part: p.key, title: p.title }),
        ]),
        kit.step('cross', 'openlab'),
        kit.step('section', 'openlab', { section: 'unknown', title: tr('Ce qu’on ne sait pas', 'What is not known') }),
        ...(study.parent_id ? [kit.write('changes', tr('Ce qui a changé', 'What changed'))] : []),
        // Last: they speak of all the others.
        kit.write('intro', 'Introduction', { part: 'intro' }),
        kit.write('brief', tr('Synthèse', 'Summary'), { part: 'brief' }),
      ],
    };
  },

  /** The words of a part that a member writes: a text, or what to ask. */
  writes(key, study, kit) {
    const parts = partsOf(study);
    const part = parts.find((p) => p.key === key);
    const contents = parts.map((p) => `${p.n}. ${p.title}`).join('\n');
    const reader = kit.answer('reader');
    const for_ = reader ? tr(`Le rapport est pour : ${reader}.`, `The report is for: ${reader}.`) : '';
    if (key === 'intro')
      return {
        task: [
          tr(
            'Écris l’introduction d’un rapport très détaillé, en deux courts paragraphes : le sujet et pourquoi il compte, puis ce que couvre le rapport, sans donner ses résultats ni aucun chiffre. Sans titre.',
            'Write the introduction of a very detailed report, in two short paragraphs: the subject and why it matters, then what the report covers, without its results or any figure. No title.'
          ),
          for_,
          `${tr('Ses parties :', 'Its parts:')}\n${contents}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        options: { sources: false, notes: false, figures: false, maxTokens: 1500 },
      };
    if (key === 'brief') {
      const all = others(study, kit, '', kit.local ? 5000 : 14_000);
      if (!all) return kit.assembledBrief();
      return {
        task: [
          tr(
            'Écris la synthèse du rapport, en cinq à dix phrases : la réponse à la question d’abord, puis les points qui la fondent et les réserves. Un seul fait par phrase, avec la source qui le dit. Garde les numéros de source [S…]. N’emploie que ce qui est ci-dessous. Sans titre.',
            'Write the summary of the report, in five to ten sentences: the answer to the question first, then the points it rests on and the reservations. One fact in each sentence, with the source that says it. Keep the source numbers [S…]. Use only what is below. No title.'
          ),
          for_,
          `${tr('Ce que disent les parties :', 'What the parts say:')}\n${all}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        options: { sources: false, notes: false, maxTokens: 2500 },
      };
    }
    const query = `${part.title}. ${part.asks.join(' ')}`;
    const found = kit.foundFor(key, query);
    if (!found) return kit.notDone();
    if (!found.length) return { otherwise: unsourced(part) };
    const said = others(study, kit, key, kit.local ? 2600 : 9000);
    const notes = kit.notesOn(query, kit.local ? 1500 : 6000);
    return {
      task: [
        tr(
          `Écris la partie ${part.n}, « ${part.title} », d’un rapport très détaillé. Elle répond à :\n${bullets(part.asks.length ? part.asks : [part.title])}`,
          `Write part ${part.n}, “${part.title}”, of a very detailed report. It answers:\n${bullets(part.asks.length ? part.asks : [part.title])}`
        ),
        for_,
        `${tr('Sommaire du rapport :', 'Outline of the report:')}\n${contents}`,
        said &&
          `${tr('Ce que disent déjà les autres parties (ne le répète pas ; au besoin, renvoie avec « voir partie N ») :', 'What the other parts already say (do not repeat it; if needed, refer with “see part N”):')}\n${said}`,
        notes && `${tr('Travail de l’équipe sur ce point :', 'Work of the team on this point:')}\n${notes}`,
        tr(
          'Écris tout ce que les sources permettent de dire, en paragraphes, et rien de plus : ni remplissage, ni répétition, ni conclusion qu’aucune source n’écrit. Chaque fait porte sa source [S…]. Parle du sujet, jamais des sources (« les extraits fournis », « le texte ne précise pas »). Quand au moins trois chiffres de même nature se comparent, mets-les dans un tableau Markdown, avec leur source, sans reprendre ceux d’une autre partie. Si une question reste sans réponse, finis par une seule ligne : « Manque : … ». Pas de titre général ; des sous-titres « ### » si la partie est longue.',
          'Write all that the sources allow to say, in paragraphs, and nothing more: no padding, no repetition, no conclusion that no source writes. Each fact carries its source [S…]. Speak of the subject, never of the sources (“the extracts provided”, “the text does not say”). When three figures or more of the same kind can be compared, put them in a Markdown table, with their source, without those of another part. If a question stays without an answer, end with a single line: “Missing: …”. No general title; “###” subtitles if the part is long.'
        ),
      ]
        .filter(Boolean)
        .join('\n\n'),
      options: { only: found, notes: false, about: query, keep: true, maxTokens: kit.local ? 3000 : 5000 },
      // Written without a single source: it is not a part of this report.
      otherwise: unsourced(part),
    };
  },

  code: {
    toc: (study) =>
      partsOf(study)
        .map((p) => `- ${p.n}. ${p.title}`)
        .join('\n'),
    unknown(study) {
      const parts = (study.report.sections || []).filter((x) => isPart(x.key));
      const missing = parts.flatMap((x) =>
        [...String(x.body).matchAll(/^\W*(?:Manque|Missing)\s*:\s*(.+)$/gim)].map((m) => `- ${x.title}${tr(' :', ':')} ${m[1].trim()}`)
      );
      const empty = parts.filter((x) => x.unsourced).map((x) => `- ${x.title}${tr(' : aucune source trouvée.', ': no source found.')}`);
      const undone = parts.filter((x) => x.missing).map((x) => `- ${x.title}${tr(' : partie non traitée.', ': part not covered.')}`);
      const conflicts = study.report.cross?.conflicts || [];
      return [
        [...empty, ...undone, ...missing].join('\n'),
        conflicts.length &&
          `${tr('Des chiffres ne s’accordent pas d’une partie à l’autre :', 'Some figures do not agree from one part to another:')}\n\n${conflictsText(conflicts)}`,
      ]
        .filter(Boolean)
        .join('\n\n');
    },
    method(study, kit) {
      const searches = kit.events().filter((e) => e.kind === 'search');
      const sources = kit.sources();
      const read = sources.filter((x) => x.content).length;
      const checks = study.report.checks || [];
      const count = (...v) => checks.filter((c) => v.includes(c.verdict)).length;
      const cross = study.report.cross;
      const level = { quick: tr('rapide', 'quick'), balanced: tr('équilibré', 'balanced'), deep: tr('approfondi', 'thorough') }[study.level] || study.level;
      return bullets(
        [
          tr(
            `Chaque partie a eu ses propres recherches, sa rédaction et sa vérification. Niveau de preuve : ${level}, ${LEVELS[study.level].pages} pages ouvertes au plus au départ.`,
            `Each part had its own searches, writing and check. Level of proof: ${level}, ${LEVELS[study.level].pages} pages opened at most to begin with.`
          ),
          tr(
            `${searches.flatMap((e) => e.data.queries || []).length} recherches, ${sources.length} sources trouvées, ${read} lues.`,
            `${searches.flatMap((e) => e.data.queries || []).length} searches, ${sources.length} sources found, ${read} read.`
          ),
          checks.length &&
            tr(
              `${checks.length} phrases comparées avec leur source : ${count('confirmed', 'found')} retrouvées, ${count('contradicted')} contredites et retirées, ${count('unverified')} non vérifiées.`,
              `${checks.length} sentences compared with their source: ${count('confirmed', 'found')} found, ${count('contradicted')} contradicted and taken out, ${count('unverified')} not verified.`
            ),
          cross &&
            tr(
              `Lecture croisée par OpenLab : ${cross.repeats} répétition(s) retirée(s), ${cross.references} renvoi(s) faux retiré(s), ${cross.conflicts.length} écart(s) de chiffres entre parties signalé(s).`,
              `Read across by OpenLab: ${cross.repeats} repeat(s) taken out, ${cross.references} wrong reference(s) taken out, ${cross.conflicts.length} difference(s) of figures between parts reported.`
            ),
          tr('Les numéros de source sont donnés par OpenLab, jamais par un modèle.', 'The source numbers are given by OpenLab, never by a model.'),
        ].filter(Boolean)
      );
    },
    annex(study, kit) {
      const parts = partsOf(study);
      const by = kit.events().filter((e) => e.kind === 'search' && e.data.queries?.length);
      const charts = chartsIn(
        (study.report.sections || []).filter((x) => isPart(x.key)),
        study.report.figures
      );
      return [
        charts && `### ${tr('Graphiques', 'Charts')}\n\n${charts}`,
        by.length && `### ${tr('Recherches faites', 'Searches done')}\n\n${bullets(by.flatMap((e) => e.data.queries))}`,
        `### ${tr('Preuves par partie', 'Proofs by part')}\n\n| ${tr('Partie', 'Part')} | Sources | ${tr('Phrases contrôlées', 'Sentences checked')} |\n| --- | --- | --- |\n${parts
          .map((p) => {
            const { sources, checks } = kit.proofsOf(p.key);
            return `| ${p.n}. ${p.title.replace(/\|/g, '/')} | ${sources} | ${checks} |`;
          })
          .join('\n')}`,
      ]
        .filter(Boolean)
        .join('\n\n');
    },
  },
};
