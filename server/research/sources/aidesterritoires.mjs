// Aides-territoires: the public funding open to local authorities and to those who work with them.
// Documentation read on 2026-12-23: https://aides-territoires.beta.gouv.fr/data/ and
// https://aides-territoires.beta.gouv.fr/api/docs (free account; the key is exchanged for a
// token that lasts a day; open licence 2.0). Not tried for real: it needs an account.
import { lines, list, plain } from './_help.mjs';

const API = 'https://aides-territoires.beta.gouv.fr/api';
const names = (v) =>
  list(v)
    .map((x) => (typeof x === 'string' ? x : x?.name || x?.backer?.name))
    .filter(Boolean)
    .join(', ');

export default {
  id: 'aidesterritoires',
  name: 'Aides-territoires',
  family: 'aides',
  about: ['Aides publiques françaises, surtout pour les collectivités', 'French public funding, mostly for local authorities'],
  privacy: ['La recherche part chez Aides-territoires (État).', 'The search is sent to Aides-territoires (French State).'],
  key: { name: ['Clé API Aides-territoires', 'Aides-territoires API key'], url: 'https://aides-territoires.beta.gouv.fr/data/' },
  tried: false,
  every: 1000,
  rank: 1,
  good: [
    'aide',
    'aides',
    'subvention',
    'financement',
    'appel à projets',
    'collectivité',
    'association',
    'commune',
    'dossier de subvention',
    'grant',
    'funding',
  ],
  sample: 'sport',
  async search(q, { get, limit, key, keep }) {
    const { token } = await keep('token', 20, () =>
      get(`${API}/connexion/`, { method: 'POST', headers: { 'X-AUTH-TOKEN': key, 'Content-Type': 'application/json' }, body: '{}' })
    );
    const out = await get(`${API}/aids/?${new URLSearchParams({ keyword: q.slice(0, 200), itemsPerPage: Math.max(limit, 5) })}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const today = new Date().toISOString().slice(0, 10);
    return list(out?.results || out)
      .map((a) => ({ a, end: String(a.submission_deadline || a.date_submission_deadline || '').slice(0, 10) }))
      .sort((x, y) => (x.end && x.end < today ? 1 : 0) - (y.end && y.end < today ? 1 : 0))
      .slice(0, limit)
      .map(({ a, end }) => ({
        // One that is over is said to be, in its very title.
        title: `${plain(a.name)}${end && end < today ? ' (terminée)' : ''}`,
        url: a.url ? new URL(a.url, 'https://aides-territoires.beta.gouv.fr').href : `https://aides-territoires.beta.gouv.fr/aides/${a.slug}/`,
        content: [
          lines([
            ['Financeurs', names(a.aid_financers || a.financers)],
            ['Bénéficiaires', names(a.aid_audiences || a.targeted_audiences)],
            ['Type', names(a.aid_types)],
            ['Périmètre', typeof a.perimeter === 'string' ? a.perimeter : a.perimeter?.name],
            ['Dépôt jusqu’au', end || 'non précisé'],
            ['Taux', a.subvention_comment || (a.subvention_rate_max && `${a.subvention_rate_max} % au plus`)],
          ]),
          plain(a.description),
          a.eligibility && `Conditions : ${plain(a.eligibility)}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        full: Boolean(a.description),
        date: a.time_update || a.date_updated || a.date_published,
        authors: names(a.aid_financers || a.financers),
        type: 'aide',
        lang: 'fr',
      }));
  },
};
