// PubChem: chemical substances, by their name in English.
// Documentation read on 2026-12-23: https://pubchem.ncbi.nlm.nih.gov/docs/pug-rest and
// https://pubchem.ncbi.nlm.nih.gov/docs/programmatic-access (no key; five requests a second at most).
import { tr } from '../../i18n.mjs';
import { lines, list, words } from './_help.mjs';

const API = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound';

export default {
  id: 'pubchem',
  name: 'PubChem',
  family: 'science',
  about: ['Substances chimiques, par leur nom', 'Chemical substances, by name'],
  privacy: ['Le nom de la substance part chez PubChem (États-Unis).', 'The name of the substance is sent to PubChem (United States).'],
  every: 400,
  rank: 8,
  good: ['chimie', 'chimique', 'molécule', 'substance', 'composé', 'formule brute', 'chemical', 'molecule', 'compound', 'substance'],
  sample: 'caffeine',
  async search(q, { get, limit }) {
    // One name at a time: the whole question first when it is short, then its longest words.
    const all = words(q);
    const names = [...new Set([all.length <= 3 ? all.join(' ') : '', ...[...all].sort((a, b) => b.length - a.length)])].filter((n) => n.length > 3).slice(0, 3);
    for (const name of names) {
      const found = await get(`${API}/name/${encodeURIComponent(name)}/property/Title,MolecularFormula,MolecularWeight,IUPACName/JSON`, { none: [400, 404] });
      const rows = list(found?.PropertyTable?.Properties).slice(0, limit);
      if (!rows.length) continue;
      const about = await get(`${API}/cid/${rows[0].CID}/description/JSON`, { none: [400, 404] }).catch(() => null);
      return rows.map((p, i) => ({
        title: p.Title || name,
        url: `https://pubchem.ncbi.nlm.nih.gov/compound/${p.CID}`,
        content: [
          lines([
            ['Substance', p.Title],
            [tr('Formule', 'Formula'), p.MolecularFormula],
            [tr('Masse molaire (g/mol)', 'Molar mass (g/mol)'), p.MolecularWeight],
            [tr('Nom IUPAC', 'IUPAC name'), p.IUPACName],
          ]),
          ...(i
            ? []
            : list(about?.InformationList?.Information)
                .map((d) => d.Description)
                .filter(Boolean)
                .slice(0, 4)),
        ].join('\n'),
        type: 'substance',
        lang: 'en',
      }));
    }
    return [];
  },
};
