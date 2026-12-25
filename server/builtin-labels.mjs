// English display texts for what OpenLab seeds in French in the database (built-in
// connectors and skills, default instructions). Stored rows stay unchanged; the English
// text is only shown when the app language is English and the row still holds the seed.
import { getServerLang } from './i18n.mjs';

const CONNECTORS = {
  filesystem: {
    name: ['Système de fichiers local', 'Local file system'],
    category: ['Système', 'System'],
    description: ['Lecture, écriture, recherche et listing sécurisé dans les dossiers autorisés.', 'Safe reading, writing, searching and listing in the allowed folders.'],
  },
  shell: {
    name: ['Terminal & Commandes Locales', 'Terminal & local commands'],
    category: ['Système', 'System'],
    description: ['Exécution de commandes PowerShell / Bash, chacune soumise à votre approbation.', 'Runs PowerShell / Bash commands, each one subject to your approval.'],
  },
  web_search: {
    name: ['Recherche web', 'Web search'],
    category: ['Web & Données', 'Web & data'],
    description: [
      'Recherche web via SearXNG (votre instance), Brave Search ou Tavily. Par défaut : réponses instantanées DuckDuckGo, encyclopédiques seulement (ce n’est pas un moteur de recherche complet).',
      'Web search through SearXNG (your instance), Brave Search or Tavily. By default: DuckDuckGo instant answers, encyclopedic only (not a full search engine).',
    ],
  },
  http_rest: {
    name: ['Client API REST & Webhooks', 'REST API client & webhooks'],
    category: ['Intégrations', 'Integrations'],
    description: ['Appels HTTP/REST avec authentification Bearer/API Key et déclenchement de webhooks.', 'HTTP/REST calls with Bearer/API key authentication and webhook triggers.'],
  },
  clipboard: {
    name: ['Presse-papiers & Notifications OS', 'Clipboard & OS notifications'],
    category: ['Productivité', 'Productivity'],
    description: ['Lire/écrire le presse-papiers et envoyer des notifications système natives.', 'Read/write the clipboard and send native system notifications.'],
  },
  sqlite_inspector: {
    name: ['Inspecteur SQLite Local', 'Local SQLite inspector'],
    category: ['Bases de données', 'Databases'],
    description: ['Exécuter des requêtes SQL en lecture seule ou écriture sur des bases SQLite locales.', 'Run read-only or write SQL queries on local SQLite databases.'],
  },
};

const SKILLS = {
  'skill-architect': {
    name: ['Architecte Full-Stack', 'Full-stack architect'],
    description: ['Conçoit des architectures logicielles modulaires, schémas SQLite et APIs robustes.', 'Designs modular software architectures, SQLite schemas and solid APIs.'],
  },
  'skill-react-artifact': {
    name: ['Studio Artéfact React & Tailwind', 'React & Tailwind artifact studio'],
    description: ['Crée des interfaces interactives React + Tailwind + Lucide compilées en direct.', 'Builds interactive React + Tailwind + Lucide interfaces compiled live.'],
  },
  'skill-code-reviewer': {
    name: ['Auditeur & Refactoring Code', 'Code auditor & refactoring'],
    description: ['Inspecte un dépôt local, détecte les failles de sécurité et propose des diffs propres.', 'Inspects a local repository, finds security flaws and suggests clean diffs.'],
  },
};

export const DEFAULT_INSTRUCTIONS = {
  fr: "Tu es un assistant IA précis, structuré et efficace. Réponds en français par défaut sauf demande contraire. Lorsque tu génères du code complet, des applications React, du HTML, du SVG ou des diagrammes Mermaid, encapsule-les proprement pour qu'ils s'affichent dans le panneau d'Artéfacts.",
  en: 'You are a precise, structured and efficient AI assistant. Reply in English by default unless asked otherwise. When you generate complete code, React apps, HTML, SVG or Mermaid diagrams, wrap them properly so they show up in the artifacts panel.',
};

/** Instructions to keep when the language changes: the stock text follows the language, edited text is kept. */
export function instructionsForLang(current, lang) {
  const stock = Object.values(DEFAULT_INSTRUCTIONS);
  return !current || stock.includes(current) ? DEFAULT_INSTRUCTIONS[lang === 'en' ? 'en' : 'fr'] : current;
}

function overlay(row, table) {
  const t = table[row.id];
  if (!t || getServerLang() !== 'en') return row;
  const out = { ...row };
  for (const [field, [fr, en]] of Object.entries(t)) if (row[field] === fr) out[field] = en;
  return out;
}

/** The text kept in the database speaks of the engine of older versions: what is shown is what is true now. */
const SEARCH_NOW = [
  'Cherche avec le navigateur d’OpenLab et le moteur de votre choix, sans clé. SearXNG, Brave et Tavily sont possibles aussi.',
  'Searches with OpenLab’s browser and the engine you choose, without a key. SearXNG, Brave and Tavily are possible too.',
];
export function localizeConnector(c) {
  const out = overlay(c, CONNECTORS);
  return c.id === 'web_search' && c.description === CONNECTORS.web_search.description[0] ? { ...out, description: SEARCH_NOW[getServerLang() === 'en' ? 1 : 0] } : out;
}
export const localizeSkill = (s) => overlay(s, SKILLS);

/** Before saving a skill the UI sent back: an English seed text goes back to the stored French seed. */
export function delocalizeSkill(s) {
  const t = SKILLS[s?.id];
  if (!t) return s;
  const out = { ...s };
  for (const [field, [fr, en]] of Object.entries(t)) if (s[field] === en) out[field] = fr;
  return out;
}
