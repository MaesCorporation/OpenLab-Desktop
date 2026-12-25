// The sources of the study as a file for a reference manager. OpenLab writes it alone, from what it really found.
import { tr } from '../../i18n.mjs';
import { dateOf } from '../rank.mjs';

const line = (tag, v) => (v ? `${tag}  - ${String(v).replace(/\s+/g, ' ').trim()}\r\n` : '');
/** RIS: one record for each source, with what is known of it and nothing else. */
export const risOf = (sources) =>
  sources
    .map((x) => {
      const date = x.kind === 'web' ? dateOf(x) : '';
      const [y, m, d] = date.split('-');
      const doi = /\b(10\.\d{4,9}\/[^\s"<>?#]+)/.exec(x.url || '')?.[1];
      return [
        line('TY', x.kind === 'web' ? 'ELEC' : 'GEN'),
        line('TI', x.title),
        line('UR', x.url),
        line('DO', doi),
        line('PY', y),
        line('DA', y && m ? `${y}/${m}/${d || ''}/` : ''),
        line(
          'Y2',
          String(x.at || '')
            .slice(0, 10)
            .replaceAll('-', '/')
        ),
        line('ID', `S${x.n}`),
        'ER  - \r\n',
      ].join('');
    })
    .join('\r\n');

export default {
  id: 'bibliography',
  name: ['Bibliographie', 'Bibliography'],
  help: ['Les sources de l’étude, à ouvrir dans un logiciel de références.', 'The sources of the study, to open in a reference manager.'],
  gives: ['Fichier RIS', 'RIS file'],
  words: { named: /\b(?:bibliographie|bibliography|liste de references|reference list|fichier ris)\b/, clear: /\b(?:bibliographie|bibliography)\b/ },
  ask: [],
  specialists: [],
  level: 'deep',

  plan: (_study, kit) => kit.simple(tr('Bibliographie', 'Bibliography')),
  code: { result: (study, kit) => study.report.build?.text || kit.notDone() },

  async build(ctx) {
    const sources = ctx.sources();
    if (!sources.length) throw new Error(tr('aucune source à mettre dans la bibliographie.', 'no source to put in the bibliography.'));
    ctx.data(tr('bibliographie.ris', 'bibliography.ris'), Buffer.from(risOf(sources)));
    const dated = sources.filter((x) => x.kind === 'web' && dateOf(x)).length;
    ctx.keep({
      text: tr(
        `${sources.length} références dans le fichier RIS, écrites par OpenLab à partir de ce qu’il a trouvé. ${dated} ont une date lue dans la page. Les auteurs ne sont pas devinés : complétez-les dans votre logiciel.`,
        `${sources.length} references in the RIS file, written by OpenLab from what it found. ${dated} have a date read in the page. Authors are not guessed: complete them in your software.`
      ),
    });
  },
  checks: [],
};
