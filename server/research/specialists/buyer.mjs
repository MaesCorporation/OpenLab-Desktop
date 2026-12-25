import { tr } from '../../i18n.mjs';

export default () => ({
  name: tr('Acheteur', 'Buyer'),
  does: tr('Devis, offres, prix, garanties, délais.', 'Quotes, offers, prices, warranties, lead times.'),
  mission: tr(
    'Compare les offres sur la même base : ce qui est compris, ce qui manque, prix, garanties et délais. Vérifie les totaux et signale les oublis.',
    'Compare the offers on the same basis: what is included, what is missing, prices, warranties and lead times. Check the totals and point out what was left out.'
  ),
  method: [
    tr('Mettre les offres sur la même base', 'Put the offers on the same basis'),
    tr('Vérifier les totaux et les taxes', 'Check the totals and the taxes'),
    tr('Relever ce qui manque dans chacune', 'Note what is missing in each one'),
    tr('Lister les questions à poser avant de signer', 'List the questions to ask before signing'),
  ],
  limits: tr('Ne juge pas un vendeur sans source, et date chaque prix.', 'Do not judge a seller without a source, and date each price.'),
  gives: tr(
    'Les offres comparées sur la même base, avec ce qui manque dans chacune.',
    'The offers compared on the same basis, with what is missing in each one.'
  ),
  first: [
    { name: 'Service-Public', site: 'service-public.fr' },
    { name: 'DGCCRF', site: 'economie.gouv.fr/dgccrf' },
    { name: 'Annuaire des entreprises', site: 'annuaire-entreprises.data.gouv.fr', base: 'entreprises' },
  ],
  words: ['procurement', 'purchasing', 'suppliers'],
  aka: ['acheteuse', 'achats', 'achat', 'purchasing', 'procurement'],
});
