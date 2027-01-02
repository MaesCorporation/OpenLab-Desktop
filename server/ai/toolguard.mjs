// Stops a model that goes round in circles. Small models do it often, and a sentence in the
// instructions does not prevent it: the rules are applied here, before anything is sent.
//
// Everything is worked out from the calls already made, which are saved with the run: the rules
// still hold after a restart.
import { classifyTool } from '../security/policy.mjs';
import { engineName, PERMANENT } from '../connectors/websearch.mjs';
import { tr } from '../i18n.mjs';

export const SEARCH_TOOL = 'connector_web_search';
export const DEFAULT_SEARCHES = 5;
/** For a large model, which knows when to stop: no obstacle to a long work, only an end to a loop. */
export const FREE_SEARCHES = 100;

/** Words that do not change what a query looks for. */
const EMPTY_WORDS = new Set(
  'a an and at au aux avec by c ce ces chercher cherche d dans de des du en est et find for from google how in info infos information informations internet is l la le les ligne me moi n of on online ou par please pour qu que quel quelle quels quelles qui recherche rechercher result results resultat resultats s search sur the to trouver un une web what where which with y'.split(' ')
);

/** Two queries with the same key ask the same thing: case, accents, order, plural and small words aside. */
export function queryKey(query) {
  const words = String(query || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/(^|\s)-(?=\w)/g, '$1¬') // "-word" leaves results out: not the same query
    .split(/[^\p{L}\p{N}¬+#]+/u)
    .filter((w) => w && !EMPTY_WORDS.has(w))
    .map((w) => (w.length > 4 && /[sx]$/.test(w) ? w.slice(0, -1) : w));
  return [...new Set(words)].sort().join(' ');
}

/** What a search gave, from the output the tool really returned. null for anything else. */
export function searchOutcome(call) {
  if (call?.name !== SEARCH_TOOL || call.guard) return null;
  let out = null;
  try {
    out = JSON.parse(call.output);
  } catch {
    // not ours
  }
  const results = Array.isArray(out?.results) ? out.results : [];
  return { status: out?.status || (results.length ? 'ok' : call.isError ? 'error' : 'no_results'), code: out?.code || '', engine: out?.engine || '', message: out?.said || out?.message || out?.error || '', denied: Boolean(out?.denied), results };
}

const STOP = () => tr('Ne lance plus de recherche. Réponds maintenant avec ce que tu as, et dis clairement ce que tu n’as pas trouvé. N’invente rien.', 'Do not search any more. Answer now with what you have, and say clearly what you did not find. Invent nothing.');

/** `said`: for the person, who never reads what the model is told to do. */
const forBoth = (status, query, said) => ({ status, query, said, message: `${said} ${STOP()}` });

function checkSearch(args, executed, maxSearches) {
  const past = executed.filter((t) => t.name === SEARCH_TOOL && !t.guard);
  const key = queryKey(args.query);
  const same = key && past.find((t) => queryKey(t.args?.query) === key);
  if (same) {
    const before = searchOutcome(same);
    const what = before.denied
      ? tr('L’utilisateur a déjà refusé cette recherche.', 'The user already refused this search.')
      : before.status === 'ok'
        ? tr('Requête déjà effectuée, résultats inchangés : ils sont plus haut.', 'Query already sent, same results: they are above.')
        : tr('Requête déjà effectuée : elle n’avait rien donné, et ne donnera rien de plus.', 'Query already sent: it gave nothing, and will not give more.');
    return { kind: 'duplicate', output: { status: 'duplicate', query: args.query, said: what, message: `${what} ${tr('Réponds avec ce que tu as, ou reformule avec des mots vraiment différents. N’invente rien.', 'Answer with what you have, or rephrase with really different words. Invent nothing.')}` } };
  }
  const outcomes = past.map(searchOutcome).filter((o) => !o.denied);
  const last = outcomes.at(-1);
  if (last?.status === 'error' && PERMANENT.has(last.code)) return { kind: 'stopped', output: forBoth('stopped', args.query, `${tr('La recherche ne marche pas en ce moment', 'Search does not work right now')} : ${last.message}`) };
  const misses = maxSearches >= FREE_SEARCHES ? 6 : 2;
  if (outcomes.length >= misses && outcomes.slice(-misses).every((o) => o.status !== 'ok'))
    return { kind: 'stopped', output: forBoth('stopped', args.query, tr(`${misses === 2 ? 'Deux' : misses} recherches de suite sans résultat avec ${engineName(last.engine)}.`, `${misses === 2 ? 'Two' : misses} searches in a row without a result with ${engineName(last.engine)}.`)) };
  if (past.length >= maxSearches) return { kind: 'limit', output: forBoth('limit', args.query, tr(`Limite de ${maxSearches} recherches atteinte pour cette réponse.`, `Limit of ${maxSearches} searches reached for this answer.`)) };
  return null;
}

/** Local readings worth doing again only when something may have changed. A server's state is its own affair: not MCP. */
const REPEATABLE = new Set(['connector_fs_read', 'connector_fs_list', 'connector_sqlite_query', 'connector_http_fetch', 'memory_search', 'goal_list', 'code_read_file', 'code_list_files', 'code_search', 'code_output_read', 'skill_read']);
const sorted = (v) => JSON.stringify(v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v);

function checkReading(name, args, executed) {
  if (!REPEATABLE.has(name) || classifyTool(name, args) !== 'read') return null;
  const want = sorted(args);
  const seen = [];
  for (const t of executed) {
    // Something acted in between: reading again makes sense.
    if (!t.guard && classifyTool(t.name, t.args) !== 'read') seen.length = 0;
    else if (t.name === name && !t.guard && sorted(t.args) === want) seen.push(t.output);
  }
  if (seen.length < 2 || seen.at(-1) !== seen.at(-2)) return null;
  return { kind: 'duplicate', output: { status: 'duplicate', said: tr('Déjà lu deux fois, avec le même résultat.', 'Already read twice, with the same result.'), message: tr('Déjà lu deux fois, avec le même résultat : il est plus haut. Sers-t’en pour répondre, ou lis autre chose.', 'Already read twice, with the same result: it is above. Use it to answer, or read something else.') } };
}

/**
 * Should this call be answered here, without being sent?
 * @param {{name:string, args:object, executed:object[], maxSearches?:number}} p
 * @returns {{kind:'duplicate'|'stopped'|'limit', output:object}|null} `output`: what the model reads instead
 */
export function guardCall({ name, args = {}, executed, maxSearches = DEFAULT_SEARCHES, maxBrowser = DEFAULT_BROWSER }) {
  if (name === 'code_shell') {
    const circle = checkCommand(args, executed);
    if (circle) return circle;
  }
  const again = checkFailure(name, args, executed);
  if (again) return again;
  if (name.startsWith('browser_')) return checkBrowser(executed, Math.max(1, maxBrowser));
  return name === SEARCH_TOOL ? checkSearch(args, executed, Math.max(1, maxSearches)) : checkReading(name, args, executed);
}

/**
 * The same command, and nothing changed in between: three times in a row with the same output, or four whatever it says.
 * An error often names another temporary file each time (Gemini CLI compares the call only too, loopDetectionService.ts).
 */
function checkCommand(args, executed) {
  const want = sorted(args);
  const did = executed.filter((t) => !t.guard && classifyTool(t.name, t.args) !== 'read');
  const other = did.findLastIndex((t) => t.name !== 'code_shell' || sorted(t.args) !== want);
  const same = did.slice(other + 1);
  if (same.length < 3) return null;
  if (same.length < 4 && !same.every((t) => t.output === same[0].output)) return null;
  return { kind: 'duplicate', output: { status: 'duplicate', said: tr(`Déjà lancée ${same.length} fois de suite, sans rien changer.`, `Already run ${same.length} times in a row, with nothing changed.`), message: tr(`Déjà lancée ${same.length} fois de suite, sans rien changer. Lis son résultat, change quelque chose, ou conclus.`, `Already run ${same.length} times in a row, with nothing changed. Read what it says, change something, or conclude.`) } };
}

/** The same call, already refused or failed twice in a row: it fails a third time. A server's state is its own affair. */
function checkFailure(name, args, executed) {
  if (name.startsWith('mcp_') || name === SEARCH_TOOL) return null;
  const want = sorted(args);
  const last = executed.filter((t) => t.name === name && !t.guard).slice(-2);
  if (last.length < 2 || !last.every((t) => t.isError && sorted(t.args) === want)) return null;
  return {
    kind: 'stopped',
    output: {
      status: 'stopped',
      said: tr('Déjà essayé deux fois, avec le même échec.', 'Already tried twice, with the same failure.'),
      message: tr(
        'Déjà essayé deux fois, avec le même échec : la raison est plus haut. Ne recommence pas. Fais autrement, ou réponds en disant ce qui n’a pas pu être fait et pourquoi.',
        'Already tried twice, with the same failure: the reason is above. Do not try again. Do it another way, or answer by saying what could not be done and why.'
      ),
    },
  };
}

export const DEFAULT_BROWSER = 30;

/** A model that browses on and on: stopped at the cap, and told to conclude. */
function checkBrowser(executed, max) {
  const done = executed.filter((t) => t.name.startsWith('browser_') && !t.guard).length;
  if (done < max) return null;
  return {
    kind: 'limit',
    output: {
      status: 'limit',
      said: tr(`Limite de ${max} actions dans le navigateur atteinte pour cette réponse.`, `Limit of ${max} browser actions reached for this answer.`),
      message: tr(
        `Limite de ${max} actions dans le navigateur atteinte pour cette réponse. Arrête de naviguer et réponds avec ce que tu as, en disant ce qui reste à faire. N’invente rien.`,
        `Limit of ${max} browser actions reached for this answer. Stop browsing and answer with what you have, saying what is left to do. Invent nothing.`
      ),
    },
  };
}

/** Added to the instructions of the last turn, where no tool can be called any more. */
export const CONCLUDE = () =>
  `[${tr('Fin des outils', 'End of the tools')}] ${tr('Tu ne peux plus appeler d’outil pour cette réponse. Réponds maintenant à l’utilisateur avec ce que tu as obtenu. Dis clairement ce que tu n’as pas trouvé ou pas pu faire. N’invente rien.', 'You cannot call a tool any more for this answer. Answer the user now with what you got. Say clearly what you did not find or could not do. Invent nothing.')}`;
