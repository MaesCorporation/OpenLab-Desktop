// What went wrong with a model, in the words of its user. The exact message of the server is kept apart: it holds JSON and
// addresses of this computer, and belongs in a folded detail or a journal, never in the middle of the screen.
import { tr } from '../i18n.mjs';

const CUT =
  /forcibly closed|wsarecv|wsasend|ECONNRESET|EPIPE|socket hang up|other side closed|unexpected EOF|\bEOF\b|runner process has terminated|runner (?:has )?(?:stopped|crashed)|connection (?:was |is )?(?:closed|reset|lost)|UND_ERR_SOCKET|^terminated$|stream (?:was )?(?:closed|interrupted)/i;
const MEMORY = /out of memory|not enough memory|insufficient (?:system )?memory|requires more (?:system )?memory|failed to allocate|cudaMalloc|unable to allocate|memory allocation|\bOOM\b/i;
const OFF = /ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|fetch failed|ENOTFOUND|EAI_AGAIN|connect ETIMEDOUT/i;
const LONG = /context (?:length|window|size)|maximum context|too many tokens|prompt is too long|input is too long|exceeds? the (?:available )?context/i;
const MISSING = /model .{0,120}(?:not found|does not exist|is not installed)|no such model|unknown model|mod[eè]le .{0,60}introuvable/i;

/** Text that only a program reads: a JSON answer, an address of this computer, the name of a system error. */
const raw = (t) => /[{[]\s*"|"error"|https?:\/\/|\b127\.0\.0\.1|\blocalhost\b|\[::1\]|\bE[A-Z]{5,}\b|0x[0-9a-f]{4,}/i.test(t);

/**
 * @param {unknown} err what was thrown, or its message
 * @param {{local?:boolean}} [about]
 * @returns {{kind:'cut'|'memory'|'off'|'missing'|'long'|'key'|'money'|'many'|'server'|'other', text:string, detail:string}}
 *   `detail`: the message as it came, '' when it already reads well
 */
export function plainFault(err, { local = false } = {}) {
  const e = err && typeof err === 'object' ? err : { message: String(err ?? '') };
  const cause = e.cause && typeof e.cause === 'object' ? ` ${e.cause.code || ''} ${e.cause.message || ''}` : '';
  const said = `${e.detail || e.message || ''}${cause}`.trim();
  const status = Number(e.providerStatus) || Number(/(?:erreur|error|HTTP|status)\D{0,12}(\d{3})\b/i.exec(said)?.[1]) || 0;
  const as = (kind, text) => ({ kind, text, detail: said });
  if (MEMORY.test(said)) return as('memory', local ? tr('Le modèle local manque de mémoire.', 'The local model is short of memory.') : tr('Le modèle manque de mémoire.', 'The model is short of memory.'));
  if (LONG.test(said)) return as('long', tr('La demande est trop longue pour ce modèle.', 'The request is too long for this model.'));
  if (CUT.test(said)) return as('cut', local ? tr('Le modèle local a coupé.', 'The local model cut off.') : tr('La connexion avec le modèle a été coupée.', 'The connection with the model was cut.'));
  if (OFF.test(said))
    return as('off', local ? tr('Le modèle local ne répond plus : son serveur est arrêté.', 'The local model no longer answers: its server is stopped.') : tr('Le fournisseur du modèle est injoignable.', 'The provider of the model cannot be reached.'));
  if (MISSING.test(said) || status === 404) return as('missing', tr('Ce modèle est introuvable : il a été retiré ou renommé.', 'This model cannot be found: it was removed or renamed.'));
  if (status === 401 || status === 403) return as('key', tr('La clé de ce fournisseur est refusée.', 'The key of this provider is refused.'));
  if (status === 402) return as('money', tr('Le crédit chez ce fournisseur est épuisé.', 'The credit at this provider is used up.'));
  if (status === 429) return as('many', tr('Le fournisseur demande d’attendre : trop de demandes en peu de temps.', 'The provider asks to wait: too many requests in a short time.'));
  if (status >= 500) return as('server', local ? tr('Le modèle local a eu une erreur.', 'The local model had an error.') : tr('Le fournisseur du modèle a eu une erreur.', 'The provider of the model had an error.'));
  if (raw(said)) return as('other', tr('Le modèle a répondu par une erreur.', 'The model answered with an error.'));
  // Already a sentence of OpenLab.
  return { kind: 'other', text: said, detail: '' };
}

/** After one of these, a shorter request has a chance; a pause too, while the server starts again. */
export const worthLess = (kind) => ['cut', 'memory', 'long', 'server'].includes(kind);
