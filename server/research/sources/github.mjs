// GitHub: software projects, by their name and description.
// Documentation read on 2026-12-23: https://docs.github.com/en/rest/search/search (without a token: 10 searches a minute,
// with one: 30). Only the projects are searched: searching the code needs an account.
import { tr } from '../../i18n.mjs';
import { lines, list } from './_help.mjs';

export default {
  id: 'github',
  name: 'GitHub',
  family: 'code',
  about: ['Projets de logiciels libres', 'Open source software projects'],
  privacy: ['La recherche part chez GitHub.', 'The search is sent to GitHub.'],
  key: {
    name: ['Jeton GitHub, sans aucun droit', 'GitHub token, with no permission'],
    url: 'https://github.com/settings/personal-access-tokens',
    optional: true,
  },
  every: 6500,
  wait: 40_000,
  rank: 1,
  good: [
    'logiciel',
    'bibliothèque',
    'framework',
    'open source',
    'github',
    'code',
    'programmer',
    'application',
    'api',
    'sdk',
    'prototype',
    'library',
    'software',
  ],
  sample: 'calendar',
  async search(q, { get, limit, key }) {
    const { items } = await get(`https://api.github.com/search/repositories?${new URLSearchParams({ q: q.slice(0, 250), per_page: limit })}`, {
      headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    });
    return items.map((r) => ({
      title: r.full_name,
      url: r.html_url,
      read: r.html_url,
      content: lines([
        [tr('Projet', 'Project'), r.full_name],
        ['Description', r.description],
        [tr('Langage', 'Language'), r.language],
        ['Licence', r.license?.name],
        [tr('Étoiles', 'Stars'), r.stargazers_count],
        [tr('Dernière activité', 'Last activity'), String(r.pushed_at || '').slice(0, 10)],
        [tr('Archivé', 'Archived'), r.archived ? tr('oui', 'yes') : ''],
        [tr('Sujets', 'Topics'), list(r.topics).slice(0, 10).join(', ')],
      ]),
      date: r.pushed_at,
      type: 'logiciel',
    }));
  },
};
