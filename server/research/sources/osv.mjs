// OSV: known vulnerabilities of an open source package, by its name and its version.
// Documentation read on 2026-12-25: https://google.github.io/osv.dev/post-v1-query/ (no key, no quota announced).
// Only the name of a package and its version leave, never a sentence: a search that names no package sends nothing.
import { tr } from '../../i18n.mjs';
import { lines } from './_help.mjs';

const NAME = String.raw`(@[\w.-]+\/[\w.-]+|[a-z0-9][\w.-]*)`;
const NOT = /^(?:le|la|les|de|du|des|un|une|et|ou|the|a|an|of|and|or|is|est|for|pour|npm|pypi|pip|python|node|version|package|paquet|module|library)$/i;
/** The packages a search names: “sharp@0.30.0”, “paquet npm sharp 0.30.0”, “the npm package left-pad”. @returns {{name:string, version:string, ecosystem:string}[]} */
export function packagesIn(q) {
  const out = [];
  const add = (name, version = '') => {
    const n = String(name || '').replace(/[.,;:]+$/, '');
    if (n.length > 1 && !NOT.test(n) && !/^\d/.test(n) && !out.some((x) => x.name === n))
      out.push({ name: n, version, ecosystem: /\b(?:pypi|pip|python)\b/i.test(q) ? 'PyPI' : 'npm' });
  };
  for (const m of q.matchAll(new RegExp(String.raw`(?<![\w/])${NAME}@v?(\d+(?:\.\d+){0,3}[\w.-]*)`, 'gi'))) add(m[1], m[2]);
  for (const m of q.matchAll(
    new RegExp(
      String.raw`\b(?:paquets?|packages?|modules?|librar(?:y|ies)|bibliothèques?|dépendances?|npm|pypi|pip)\s+(?:(?:npm|pypi|pip|python|node)\s+)?(?:[«“"'\`]\s?)?${NAME}(?:\s?[»”"'\`])?(?:\s+(?:version\s+)?v?(\d+\.\d+(?:\.\d+)?[\w.-]*))?`,
      'gi'
    )
  ))
    add(m[1], m[2]);
  return out.slice(0, 3);
}

export default {
  id: 'osv',
  name: 'OSV',
  family: 'code',
  about: ['Failles connues des paquets libres (npm, PyPI)', 'Known vulnerabilities of open source packages (npm, PyPI)'],
  privacy: ['Le nom du paquet et sa version partent chez OSV (Google).', 'The name of the package and its version are sent to OSV (Google).'],
  every: 300,
  rank: 2,
  good: ['faille', 'vulnérabilité', 'cve', 'paquet', 'npm', 'pypi', 'dépendance', 'vulnerability', 'package', 'dependency'],
  sample: 'paquet npm minimist 1.2.0',
  async search(q, { get, limit }) {
    const out = [];
    for (const p of packagesIn(q)) {
      const { vulns = [] } = await get('https://api.osv.dev/v1/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ package: { name: p.name, ecosystem: p.ecosystem }, ...(p.version ? { version: p.version } : {}) }),
      });
      for (const v of vulns.slice(0, limit)) {
        const fixed = [
          ...new Set(
            (v.affected || [])
              .filter((a) => a.package?.name === p.name)
              .flatMap((a) => (a.ranges || []).flatMap((r) => (r.events || []).map((e) => e.fixed).filter(Boolean)))
          ),
        ];
        out.push({
          title: `${v.id} : ${v.summary || p.name}`,
          url: `https://osv.dev/vulnerability/${v.id}`,
          content: lines([
            [tr('Paquet', 'Package'), `${p.name} (${p.ecosystem})${p.version ? `, ${p.version}` : ''}`],
            [tr('Autres noms', 'Other names'), (v.aliases || []).join(', ')],
            [tr('Gravité', 'Severity'), v.database_specific?.severity],
            [tr('Corrigée dans', 'Fixed in'), fixed.join(', ')],
            [tr('Résumé', 'Summary'), v.summary],
            [
              tr('Détails', 'Details'),
              String(v.details || '')
                .replace(/\s+/g, ' ')
                .slice(0, 1200),
            ],
          ]),
          full: true,
          date: v.modified,
          lang: 'en',
        });
      }
    }
    return out.slice(0, limit);
  },
};
