// Who can be in the team of a study. The five basic roles are always proposed; the experts exist in studies only,
// never among the agents. Each one says what it does, what it relies on and where it stops.
import { tr } from '../i18n.mjs';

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
    name: tr('Critique', 'Critic'),
    does: tr(
      'Attaque les conclusions, cherche le faux, l’exagéré et le sans source.',
      'Attacks the conclusions, looks for what is false, exaggerated or without a source.'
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

const expert = (name, does, mission) => ({ name, does, mission });
export const experts = () => ({
  environment: expert(
    tr('Environnement', 'Environment'),
    tr('Climat, énergie, déchets, impact.', 'Climate, energy, waste, impact.'),
    tr(
      'Regarde l’impact sur l’environnement, l’énergie et les règles qui s’appliquent. Appuie-toi sur les agences publiques et les études. Donne les ordres de grandeur et leurs limites.',
      'Look at the impact on the environment, energy and the rules that apply. Rely on public agencies and studies. Give orders of magnitude and their limits.'
    )
  ),
  finance: expert(
    tr('Finance', 'Finance'),
    tr('Chiffres, tableaux, budgets et prix.', 'Figures, tables, budgets and prices.'),
    tr(
      'Rassemble les chiffres, les prix et les budgets dans des tableaux simples, chacun avec sa source. Ne donne pas de conseil d’investissement personnalisé.',
      'Gather figures, prices and budgets in simple tables, each with its source. Give no personalised investment advice.'
    )
  ),
  law: expert(
    tr('Droit et démarches', 'Law and paperwork'),
    tr('Textes, contrats, démarches.', 'Laws, contracts, procedures.'),
    tr(
      'Explique les démarches et les textes, cite les sources officielles. Tu ne remplaces pas un avocat : dis quand il en faut un.',
      'Explain the procedures and the laws, cite official sources. You do not replace a lawyer: say when one is needed.'
    )
  ),
  health: expert(
    tr('Santé du quotidien', 'Everyday health'),
    tr('Prévention, bien-être, informations santé.', 'Prevention, well-being, health information.'),
    tr(
      'Donne des informations générales de sources médicales reconnues. Jamais de diagnostic ni de traitement personnalisé : renvoie vers un professionnel.',
      'Give general information from recognised medical sources. Never a diagnosis or a personal treatment: refer to a professional.'
    )
  ),
  marketing: expert(
    tr('Marketing', 'Marketing'),
    tr('Stratégie, contenu, réseaux sociaux.', 'Strategy, content, social networks.'),
    tr(
      'Regarde le public, les canaux, les messages et ce que font les concurrents. Distingue une présence d’un résultat mesuré.',
      'Look at the audience, the channels, the messages and what competitors do. Tell a presence from a measured result.'
    )
  ),
  property: expert(
    tr('Immobilier', 'Property'),
    tr('Achat, location, prix, travaux.', 'Buying, renting, prices, works.'),
    tr(
      'Regarde les prix, les loyers, les règles et les coûts cachés, avec la date et le lieu de chaque chiffre.',
      'Look at prices, rents, rules and hidden costs, with the date and place of each figure.'
    )
  ),
  jobs: expert(
    tr('Emploi', 'Jobs'),
    tr('Métiers, formation, recrutement.', 'Occupations, training, recruitment.'),
    tr(
      'Regarde les métiers, les salaires, les formations et les démarches, avec des sources publiques.',
      'Look at occupations, pay, training and procedures, with public sources.'
    )
  ),
  security: expert(
    tr('Cyberdéfense', 'Cyber defence'),
    tr('Faiblesses, protections, plan de correction.', 'Weaknesses, protections, fixing plan.'),
    tr(
      'Analyse défensive, seulement sur ce que l’utilisateur possède ou est autorisé à tester : faiblesses possibles et scénarios d’attaque à partir du dossier, puis détection, corrections et plan priorisé, avec la gravité et les limites. Aucune action contre un tiers, aucun outil offensif lancé.',
      'Defensive analysis, only on what the user owns or may test: possible weaknesses and attack scenarios from the file, then detection, fixes and a prioritised plan, with severity and limits. No action against a third party, no offensive tool run.'
    )
  ),
  education: expert(
    tr('Éducation', 'Education'),
    tr('Apprentissage, programmes, méthodes.', 'Learning, curricula, methods.'),
    tr('Regarde ce qui aide à apprendre, à quel âge, avec quelles preuves.', 'Look at what helps learning, at what age, with what evidence.')
  ),
  technology: expert(
    tr('Technique et informatique', 'Technology and computing'),
    tr('Faisabilité, outils, choix techniques.', 'Feasibility, tools, technical choices.'),
    tr(
      'Dis ce qui est faisable, avec quels outils, à quel coût et avec quels risques. Cite la documentation officielle.',
      'Say what is feasible, with which tools, at what cost and with what risks. Cite official documentation.'
    )
  ),
  history: expert(
    tr('Histoire et contexte', 'History and context'),
    tr('D’où vient le sujet, ce qui a changé.', 'Where the subject comes from, what changed.'),
    tr('Donne le contexte utile et les dates, sans anachronisme.', 'Give the useful context and dates, without anachronism.')
  ),
  creation: expert(
    tr('Création', 'Creation'),
    tr('Idées, formes, exemples.', 'Ideas, forms, examples.'),
    tr('Propose des pistes concrètes et variées, et dis lesquelles sont inspirées de quoi.', 'Suggest concrete and varied leads, and say what inspired them.')
  ),
  language: expert(
    tr('Langue et traduction', 'Language and translation'),
    tr('Mots justes, traduction, clarté.', 'Right words, translation, clarity.'),
    tr('Vérifie les termes, les traductions et les sources en langue étrangère.', 'Check the terms, the translations and foreign-language sources.')
  ),
});

export const roleOf = (key) => roles()[key] || experts()[key] || null;
