// Who can be in the team of a study. The five basic roles are always proposed; the experts exist in studies only,
// never among the agents. Each one says what it does, what it relies on and where it stops.
import { tr } from '../i18n.mjs';
import { experts } from './specialists/index.mjs';

export { experts };

export const BASE = ['researcher', 'analyst', 'critic', 'checker', 'writer'];

export const roles = () => ({
  researcher: {
    name: tr('Chercheur', 'Researcher'),
    does: tr('Trouve les sources, les chiffres, les acteurs et les documents.', 'Finds sources, figures, players and documents.'),
    mission: tr(
      'Trouve ce que les sources disent vraiment sur le sujet : chiffres, dates, acteurs, prix. Préfère les sources officielles et récentes. Dis ce que tu n’as pas trouvé.',
      'Find what the sources really say about the subject: figures, dates, players, prices. Prefer official and recent sources. Say what you did not find.'
    ),
  },
  analyst: {
    name: tr('Analyste', 'Analyst'),
    does: tr('Croise les données, compare les prix, le marché et la concurrence.', 'Crosses the data, compares prices, the market and the competition.'),
    mission: tr(
      'Croise les notes et les sources : compare, relie, dégage ce qui compte. Sépare ce qui est établi de ce que tu en déduis.',
      'Cross the notes and the sources: compare, connect, bring out what matters. Separate what is established from what you infer.'
    ),
  },
  critic: {
    name: tr('Contradicteur', 'Contradictor'),
    does: tr(
      'Et si c’était faux ? Attaque les hypothèses et les chiffres, signale ce qui n’a pas de source.',
      'What if it were wrong? Attacks the assumptions and the figures, reports what has no source.'
    ),
    mission: tr(
      'Cherche ce qui est faux, exagéré, trop général ou sans source dans le travail des autres. Sois précis et juste : ne critique que ce qui le mérite.',
      'Look for what is false, exaggerated, too general or without a source in the work of the others. Be precise and fair: only criticise what deserves it.'
    ),
  },
  checker: {
    name: tr('Vérificateur', 'Checker'),
    does: tr('Contrôle chaque affirmation importante contre les sources réelles.', 'Checks each important claim against the real sources.'),
    mission: tr(
      'Compare chaque affirmation au texte de sa source. Dis oui seulement si la source le dit.',
      'Compare each claim with the text of its source. Say yes only if the source says it.'
    ),
  },
  writer: {
    name: tr('Rédacteur', 'Writer'),
    does: tr('Écrit le rapport final, sourcé et lisible.', 'Writes the final report, sourced and readable.'),
    mission: tr(
      'Écris clairement, pour quelqu’un qui découvre le sujet. Chaque fait important porte sa source. N’ajoute rien qui ne soit dans le dossier.',
      'Write clearly, for someone new to the subject. Each important fact carries its source. Add nothing that is not in the file.'
    ),
  },
});

export const roleOf = (key) => roles()[key] || experts()[key] || null;
