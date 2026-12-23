// Where each setting of the Advanced page is, and the words people use for it. A search opens its section and leads to it.
import { tx } from '../../../../i18n';

export type SectionId = 'mission' | 'model' | 'freedom' | 'tools' | 'skills' | 'memory' | 'when' | 'helpers' | 'quality' | 'tracking' | 'versions' | 'files';

export const sections = (): { id: SectionId; title: string; help: string }[] => [
  { id: 'mission', title: tx('Mission', 'Mission'), help: tx('Son rôle, sa façon de parler', 'Its role, how it speaks') },
  { id: 'model', title: tx('Modèle', 'Model'), help: tx('Qui réfléchit, et comment', 'What thinks, and how') },
  { id: 'freedom', title: tx('Liberté', 'Freedom'), help: tx('Ce qu’il fait seul, budget', 'What it does alone, budget') },
  { id: 'tools', title: tx('Outils', 'Tools'), help: tx('Permission de chaque outil', 'Permission of each tool') },
  { id: 'skills', title: tx('Skills et MCP', 'Skills and MCP'), help: tx('Savoir-faire et serveurs', 'Know-how and servers') },
  { id: 'memory', title: tx('Mémoire et projets', 'Memory and projects'), help: tx('Ce qu’il retient, ce qu’il lit', 'What it keeps, what it reads') },
  {
    id: 'when',
    title: tx('Déclencheurs et canaux', 'Triggers and channels'),
    help: tx('Quand il travaille, et où', 'When it works, and where'),
  },
  { id: 'helpers', title: tx('Sous-agents et graphe', 'Sub-agents and graph'), help: tx('Qui l’aide, et dans quel ordre', 'Who helps it, and in which order') },
  {
    id: 'quality',
    title: tx('Qualité et essais', 'Quality and trials'),
    help: tx('Essayer, puis mesurer', 'Try, then measure'),
  },
  { id: 'tracking', title: tx('Suivi', 'Tracking'), help: tx('Coûts, erreurs, journal, arrêt', 'Costs, errors, journal, stop') },
  { id: 'versions', title: tx('Versions et export', 'Versions and export'), help: tx('Comparer, revenir, partager', 'Compare, go back, share') },
  { id: 'files', title: tx('Fichiers .md', '.md files'), help: 'AGENT, SOUL, TOOLS, MEMORY…' },
];

export interface Entry {
  /** The `data-setting` it leads to. */
  id: string;
  section: SectionId;
  label: string;
  /** Other words, in both languages. */
  words: string;
  /** Only on the page of an agent that exists. */
  made?: boolean;
}

export const entries = (): Entry[] => {
  const at = (section: SectionId, id: string, label: string, words = '', made = false): Entry => ({ section, id, label, words, made });
  return [
    at('mission', 'who', tx('Nom et image', 'Name and picture'), 'avatar titre title'),
    at('mission', 'mission', tx('Mission', 'Mission'), 'but objectif role goal purpose'),
    at('mission', 'system', tx('Consigne système', 'System instructions'), 'prompt instructions systeme apercu preview'),
    at('mission', 'personality', tx('Personnalité', 'Personality'), 'caractere ame soul character'),
    at('mission', 'tone', tx('Ton', 'Tone'), 'style voix voice'),
    at('mission', 'language', tx('Langue', 'Language'), 'francais anglais french english traduire'),
    at('mission', 'limits', tx('Limites de comportement', 'Limits of behaviour'), 'interdit conduite conduct'),
    at('mission', 'format', tx('Format de réponse', 'Answer format'), 'tableau liste longueur table list json'),
    at('mission', 'never', tx('Règles à ne jamais enfreindre', 'Rules never to break'), 'interdit jamais rule never'),
    at('mission', 'variables', tx('Variables réutilisables', 'Reusable variables'), 'valeur modele template value'),
    at('mission', 'examples', tx('Exemples de bonnes réponses', 'Examples of good answers'), 'few shot demande sample'),
    at('files', 'file:AGENT', 'AGENT.md', 'fichier markdown file mission regles variables exemples'),
    at('files', 'file:SOUL', 'SOUL.md', 'fichier markdown file personnalite ton langue ame'),

    at('model', 'model', tx('Modèle de l’agent', 'Model of the agent'), 'ia llm api local ai'),
    at('model', 'reasoning', tx('Niveau de réflexion', 'Level of reasoning'), 'raisonnement thinking think effort'),
    at('model', 'local', tx('Sur cet ordinateur ou en ligne', 'On this computer or online'), 'local api cloud prive private'),
    at('model', 'auto', tx('Choix automatique du modèle', 'Automatic choice of the model'), 'cout vitesse qualite cost speed quality routage'),
    at('model', 'spare', tx('Modèle de secours', 'Spare model'), 'echec panne fallback backup'),
    at('model', 'temperature', tx('Température', 'Temperature'), 'style precis equilibre creatif creativite hasard precise balanced creative creativity random'),
    at('model', 'max_tokens', tx('Longueur maximum', 'Longest answer'), 'tokens jetons limite limit length'),
    at('model', 'seed', tx('Graine', 'Seed'), 'reproductible hasard seed random repeat'),
    at('model', 'steps', tx('Modèle par étape', 'Model for each step'), 'bloc etape block step'),
    at('model', 'model_note', tx('Note sur le modèle', 'Note on the model'), 'remarque memo'),

    at('freedom', 'level', tx('Niveau de liberté', 'Level of freedom'), 'lire seulement demander total mode auto autonomie read only ask full autonomy'),
    at('freedom', 'read-ask', tx('Demander aussi avant de lire', 'Ask before reading too'), 'accord consent'),
    at('freedom', 'minutes', tx('Durée d’un travail', 'Longest work'), 'temps minutes limite time limit duration'),
    at('freedom', 'purchases', tx('Achats et paiements', 'Purchases and payments'), 'acheter payer sites plafond buy pay'),
    at('freedom', 'hosts', tx('Sites où il agit seul', 'Sites where it acts alone'), 'domaine web site host allowed'),
    at('freedom', 'recipients', tx('Destinataires et canaux', 'Recipients and channels'), 'email adresse contact message canal discussion'),
    at('freedom', 'pay', tx('Plafond de paiement', 'Payment cap'), 'argent achat carte euros money purchase cap limite payees'),
    at('freedom', 'month_cap', tx('Budget du mois', 'Monthly budget'), 'plafond cout depense mensuel cap cost spend euros alerte month'),
    at('freedom', 'day_cap', tx('Budget par jour', 'Budget per day'), 'plafond cout depense quotidien cap cost spend euros daily'),
    at('freedom', 'alert', tx('Alerte de budget', 'Budget alert'), 'prevenir pourcentage warn percent'),
    at('freedom', 'folders', tx('Dossiers autorisés', 'Allowed folders'), 'fichiers lecture ecriture files read write chemin path'),
    at('freedom', 'journal', tx('Journal des actions faites seul', 'Journal of what it did alone'), 'historique log history', true),
    at('freedom', 'take-back', tx('Reprendre la main', 'Take back control'), 'revoquer revocation annuler revoke stop', true),

    at('tools', 'tools', tx('Outils et permissions', 'Tools and permissions'), 'interdit demander toujours autoriser forbid ask always allow permission'),
    at('tools', 'tools-read', tx('Lire et chercher', 'Read and search'), 'recherche web base sqlite search'),
    at('tools', 'tool:browser_', tx('Navigateur d’OpenLab', 'OpenLab’s browser'), 'web page chromium internet'),
    at('tools', 'tool:connector_fs_', tx('Fichiers et dossiers', 'Files and folders'), 'lire enregistrer read save disque'),
    at('tools', 'tool:sandbox_', tx('Bac à sable', 'Sandbox'), 'boite fermee calcul python box code'),
    at('tools', 'tool:connector_shell_exec', tx('Commandes', 'Commands'), 'terminal shell bash powershell'),
    at('tools', 'confirm', tx('Confirmer les actions irréversibles', 'Confirm what cannot be undone'), 'supprimer payer envoyer delete pay send accord'),
    at('tools', 'together', tx('Lectures en parallèle ou en séquence', 'Readings together or in sequence'), 'en meme temps parallele sequence parallel'),
    at('tools', 'tries', tx('Nombre d’essais', 'Number of tries'), 'reessayer retry erreur'),
    at('tools', 'tool_seconds', tx('Délai maximum d’un outil', 'Longest time for a tool'), 'timeout secondes attente seconds'),
    at('tools', 'max_searches', tx('Recherches web par réponse', 'Web searches for each answer'), 'recherche limite search'),
    at('tools', 'blocked_sites', tx('Sites interdits', 'Forbidden sites'), 'bloquer domaine block host regle'),
    at('files', 'file:TOOLS', 'TOOLS.md', 'fichier markdown file notes outils chemins habitudes'),

    at('skills', 'skills', 'Skills', 'savoir faire competence activer skill'),
    at('skills', 'add-skill', tx('Ajouter un skill ou un serveur', 'Add a skill or a server'), 'catalogue github mcp chercher installer install catalog'),
    at('files', 'file:SKILL', 'SKILL.md', 'fichier markdown file provenance auteur empreinte securite security author hash version bac a sable'),
    at('skills', 'advised', tx('Skills recommandés', 'Recommended skills'), 'conseil suggestion fit'),
    at('skills', 'skills-more', tx('Skill depuis un dossier ou une archive', 'Skill from a folder or an archive'), 'zip adresse github avance advanced folder'),
    at('skills', 'mcp', tx('Serveurs MCP', 'MCP servers'), 'outil externe serveur boite dossier site external'),

    at('memory', 'shared', tx('Mémoire partagée ou propre', 'Shared or own memory'), 'profil commune profile'),
    at('memory', 'memories', tx('Ce qu’il retient', 'What it remembers'), 'souvenir oublier forget memoire', true),
    at(
      'memory',
      'keep_days',
      tx('Durée de conservation et oubli automatique', 'How long it keeps, and forgetting by itself'),
      'jours days oublier forget retention'
    ),
    at('memory', 'projects', tx('Projets liés et documents', 'Linked projects and documents'), 'connaissance source knowledge document rag'),
    at('memory', 'cite', tx('Citations obligatoires', 'Sources required'), 'source reference lien citation cite'),
    at('memory', 'memory-export', tx('Exporter la mémoire', 'Export the memory'), 'sauvegarder sans secrets backup', true),
    at('files', 'file:MEMORY', 'MEMORY.md', 'fichier markdown file memoire souvenirs'),
    at('files', 'file:USER', 'USER.md', 'fichier markdown file profil utilisateur profile'),
    at('files', 'file:GOALS', 'GOALS.md', 'fichier markdown file objectifs goals'),
    at('files', 'md-import', tx('Importer des fichiers .md ou un dossier', 'Import .md files or a folder'), 'glisser deposer markdown drop folder upload'),

    at('when', 'schedule', tx('Horaire', 'Schedule'), 'heure tache cron planifier lundi jour task time plan'),
    at('when', 'zone', tx('Fuseau horaire', 'Time zone'), 'heure pays paris utc timezone'),
    at('when', 'initiative', tx('Initiative', 'Initiative'), 'proactif verifier proactive check'),
    at('when', 'quiet', tx('Heures de silence', 'Quiet hours'), 'nuit deranger notification night disturb'),
    at('when', 'by-itself', tx('Vérifications régulières', 'Regular checks'), 'proactif heures actives active hours frequence interval'),
    at('when', 'watch', tx('Consigne de veille', 'What to watch'), 'surveiller veille heartbeat'),
    at('when', 'events', tx('Événements déclencheurs', 'Events that start it'), 'flux rss page dossier github source feed folder'),
    at('when', 'channels', tx('Messageries reliées', 'Linked channels'), 'telegram discord slack whatsapp signal email canal'),
    at('when', 'people', tx('Personnes et groupes autorisés', 'Allowed people and groups'), 'groupe mention contact member'),

    at('helpers', 'helpers', tx('Sous-agents', 'Sub-agents'), 'specialiste equipe specialist team'),
    at('helpers', 'delegations', tx('Travaux confiés, au plus', 'Work handed over, at most'), 'limite boucle limit'),
    at('helpers', 'graph', tx('Graphe des étapes', 'Graph of the steps'), 'ordre orchestration bloc order'),
    at('helpers', 'loops', tx('Conditions et boucles', 'Conditions and loops'), 'si non recommencer decider if retry repeat'),

    at('quality', 'trial', tx('Essai réel', 'Real trial'), 'tester essayer test try bac a sable'),
    at('quality', 'scenarios', tx('Scénarios de test et réponses attendues', 'Test scenarios and expected answers'), 'question cas case'),
    at('quality', 'frozen', tx('Étude gelée et résultats', 'Frozen set and results'), 'evaluation note mesure score benchmark', true),
    at('quality', 'marks', tx('Comparaison des versions', 'Comparison of the versions'), 'resultat progres result', true),
    at('files', 'file:TESTS', 'TESTS.md', 'fichier markdown file scenarios'),

    at('tracking', 'figures', tx('Coût par tâche et temps moyen', 'Cost of each task and average time'), 'depense duree statistiques spend', true),
    at('tracking', 'errors', tx('Erreurs fréquentes', 'Frequent errors'), 'echec panne failure', true),
    at('tracking', 'refused', tx('Actions refusées', 'Refused actions'), 'interdit bloque blocked denied', true),
    at('tracking', 'runs', tx('Journal rejouable et reprise', 'Journal to play back, and starting again'), 'relancer echec reflexion trace retry replay', true),
    at('tracking', 'pause', tx('Pause', 'Pause'), 'arreter reprendre stop resume', true),
    at('tracking', 'halt', tx('Arrêt d’urgence', 'Emergency stop'), 'stop tout arreter danger', true),
    at('tracking', 'report', tx('Exporter le suivi en Markdown', 'Export the tracking as Markdown'), 'rapport report', true),

    at('versions', 'versions', tx('Versions et retour arrière', 'Versions and going back'), 'restaurer annuler restore undo rollback historique', true),
    at('versions', 'compare', tx('Différences entre deux versions', 'Differences between two versions'), 'comparer fichier markdown diff compare', true),
    at('versions', 'export', tx('Export sans secrets', 'Export without secrets'), 'partager fichier json share sauvegarder', true),
    at('versions', 'import', tx('Import, toujours comme brouillon', 'Import, always as a draft'), 'charger fichier load'),
  ];
};

const flat = (t: string) =>
  t
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, ' ')
    .toLowerCase();

const SMALL = new Set('a au aux ce de des du en et la le les l d par pour son sa ses un une the of for and an in on per its to'.split(' '));

/** Every word must be there. What its name says comes before what its other words say. */
export function find(query: string, all = entries()): Entry[] {
  const typed = flat(query).split(/\s+/).filter(Boolean);
  // « le budget par mois » asks for « budget » and « mois ».
  const said = typed.filter((w) => !SMALL.has(w));
  const asked = said.length ? said : typed;
  if (!asked.length) return [];
  return all
    .map((e) => {
      const name = flat(e.label);
      const words = `${name} ${flat(e.words)}`;
      const starts = (t: string, w: string) => t.split(/[^\p{L}\p{N}]+/u).some((x) => x.startsWith(w));
      const score = asked.reduce(
        (s, w) => (s < 0 ? s : starts(name, w) ? s + 3 : starts(words, w) ? s + 2 : words.includes(w) && w.length > 3 ? s + 1 : -1),
        0
      );
      // Named after the very word: before a name that only starts like it, or holds it further on.
      return { e, score: score > 0 && name.split(' ')[0] === asked[0] ? score + 1 : score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map((x) => x.e);
}
