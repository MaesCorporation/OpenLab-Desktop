// Which actions in a page need the user's consent, and which the agent never does. Worked out from the element
// itself (read by the browser), never from what the model says about it.
import { tr } from '../i18n.mjs';

const has = (re, s) => re.test(String(s || '').toLowerCase());

/** Words of a button or a link, and what they would do. Checked in this order. */
const KINDS = [
  [
    'pay',
    /\b(payer|paiement|régler|confirmer (le|mon) paiement|passer (la|ma) commande|valider (la|ma) commande|commander maintenant|acheter maintenant|buy now|pay( now)?|place (your )?order|complete (purchase|order)|checkout|proceed to payment)\b/,
  ],
  ['buy', /\b(acheter|commander|ajouter au panier|add to (cart|basket)|buy|order)\b/],
  ['book', /\b(réserver|réservation|book( now)?|reserve)\b/],
  ['signup', /\b(s.inscrire|inscription|créer (un|mon|votre) compte|s.abonner|sign ?up|register|create (an |your )?account|subscribe)\b/],
  ['delete', /\b(supprimer|effacer|désinscrire|résilier|delete|remove|unsubscribe|cancel (my )?(account|subscription))\b/],
  ['publish', /\b(publier|poster|partager|envoyer|send|post|publish|share|tweet|reply|répondre|commenter|comment)\b/],
  ['permission', /\b(autoriser|allow|accept(er)? (les )?(notifications|la localisation|la caméra|le micro))\b/],
];

const LABEL = {
  pay: () => tr('payer', 'pay'),
  buy: () => tr('acheter ou commander', 'buy or order'),
  book: () => tr('réserver', 'book'),
  signup: () => tr('s’inscrire ou créer un compte', 'sign up or create an account'),
  delete: () => tr('supprimer', 'delete'),
  publish: () => tr('publier ou envoyer', 'publish or send'),
  permission: () => tr('accorder une permission au site', 'grant a permission to the site'),
  submit: () => tr('envoyer un formulaire', 'send a form'),
  download: () => tr('télécharger un fichier', 'download a file'),
};

const BASKET = /panier|\b(cart|basket)\b/;

/** With its port: two programs of the same computer are not the same payee. */
const siteAt = (url) => {
  try {
    return new URL(url).host.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
};

const hostOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};

/**
 * @param {'click'|'type'|'select'} action
 * @param {{tag:string,type:string,label:string,href:string,download:boolean,submit:boolean,form:{method:string,action:string}|null,password:boolean,url:string}} el
 * @param {{submit?:boolean, text?:string}} [args]
 * @returns {{consent:'free'|'ask'|'never', kind:string, what:string}}
 */
export function assess(action, el, args = {}) {
  const site = hostOf(el?.url) || tr('ce site', 'this site');
  const label = String(el?.label || '').slice(0, 80);
  const quoted = label ? ` « ${label} »` : '';
  const at = siteAt(el?.url);
  const out = (consent, kind, what, more = {}) => ({ consent, kind, what, ...(consent === 'ask' ? { site: at } : {}), ...more });
  if (!el) return out('free', '', '');
  if (el.password && action === 'type')
    return out(
      'never',
      'password',
      tr(
        `Sur ${site} : un mot de passe. L’agent n’en tape jamais : l’utilisateur se connecte lui-même.`,
        `On ${site}: a password. The agent never types one: the user logs in themself.`
      )
    );
  if (el.card && action !== 'click')
    return out(
      'never',
      'card',
      tr(
        `Sur ${site} : un numéro de carte ou de compte. Un modèle n’en voit et n’en tape jamais : l’utilisateur le saisit lui-même, ou se sert du moyen de paiement déjà enregistré sur le site.`,
        `On ${site}: a card or account number. A model never sees or types one: the user types it, or uses the payment method already saved on the site.`
      )
    );
  // What the words of the element say it does.
  const words = `${label} ${el.href || ''}`;
  let kind = '';
  if (action === 'click' || (action === 'type' && args.submit))
    for (const [k, re] of KINDS)
      if (has(re, words)) {
        kind = k;
        break;
      }
  if (!kind && action === 'click' && el.download) kind = 'download';
  // Sending a form that changes something (POST) is an act; a search form (GET) is reading.
  const sends = (action === 'click' && el.submit) || (action === 'type' && args.submit);
  if (!kind && sends && el.form && el.form.method === 'post') kind = 'submit';
  // "Continue", in a form that holds a card: this is the payment. "Order" is one too; adding to a basket is not.
  if ((kind === 'submit' && el.form?.card) || (kind === 'buy' && !BASKET.test(label.toLowerCase()))) kind = 'pay';
  if (!kind) return out('free', '', '');
  // Paying: the amount is read in the page, never in what the model says. What to do with it is up to the user:
  // asked, or done alone under the cap and for the payees they set (agents/freedom.mjs).
  if (kind === 'pay') {
    const money = { payee: at, ...amountIn(el.amounts) };
    const said = money.amount
      ? tr(`PAYER ${money.shown} à ${site}`, `PAY ${money.shown} to ${site}`)
      : tr(`PAYER ${site}. Le montant n’a pas pu être lu avec certitude : vérifiez-le dans la page`, `PAY ${site}. The amount could not be read for certain: check it in the page`);
    return out(
      'ask',
      kind,
      tr(
        `${said} (clic sur${quoted || ' ce bouton'}). Votre accord vaut pour ce paiement seul.`,
        `${said} (click on${quoted || ' this button'}). Your consent is for this payment alone.`
      ),
      { money }
    );
  }
  const verb =
    action === 'type'
      ? tr(`écrire « ${String(args.text || '').slice(0, 60)} » puis valider`, `write “${String(args.text || '').slice(0, 60)}” then confirm`)
      : tr(`cliquer sur${quoted || ' cet élément'}`, `click on${quoted || ' this element'}`);
  return out('ask', kind, tr(`Sur ${site} : ${verb}, pour ${LABEL[kind]()}.`, `On ${site}: ${verb}, to ${LABEL[kind]()}.`));
}

/**
 * The amount of a payment, from the texts the browser took out of the button and its form, the most precise first.
 * Two different totals: none is certain.
 * @param {string[]} [texts]
 */
export function amountIn(texts = []) {
  for (const t of texts) {
    const found = new Map();
    const re = /(?:(€|\$|£|EUR|USD|GBP|CHF)\s*)?(\d{1,3}(?:[ \u00a0\u202f.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(€|\$|£|EUR|USD|GBP|CHF|euros?)?/gi;
    for (const m of String(t || '').matchAll(re)) {
      const sign = m[1] || m[3];
      if (!sign) continue;
      const digits = m[2].replace(/[ \u00a0\u202f]/g, '');
      const cents = /[.,](\d{1,2})$/.exec(digits);
      const amount = Number(`${(cents ? digits.slice(0, cents.index) : digits).replace(/[.,]/g, '')}.${cents ? cents[1] : '0'}`);
      const currency = { '€': 'EUR', $: 'USD', '£': 'GBP', EURO: 'EUR', EUROS: 'EUR' }[sign.toUpperCase()] || sign.toUpperCase();
      if (amount > 0) found.set(`${amount} ${currency}`, { amount, currency, shown: m[0].trim() });
    }
    if (found.size === 1) return [...found.values()][0];
    if (found.size > 1) return { amount: 0, currency: '', shown: '' };
  }
  return { amount: 0, currency: '', shown: '' };
}

/** A result page of a search engine: searching goes through the engine the user chose, never another one. */
export function searchPage(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return '';
  }
  const h = u.hostname.replace(/^www\./, '');
  const engine =
    /^(google\.[a-z.]+|bing\.com|(html\.)?duckduckgo\.com|startpage\.com|search\.brave\.com|qwant\.com|ecosia\.org|search\.yahoo\.com|yandex\.[a-z]+)$/.test(h);
  const asks = u.pathname.includes('search') || /\/html\/?$/.test(u.pathname) || u.searchParams.has('q') || u.searchParams.has('query');
  return engine && asks ? h : '';
}

/** Is this address on a site the user forbade to all agents? `blocked` holds domains: a subdomain is blocked too. */
export function siteBlocked(url, blocked = []) {
  const h = hostOf(url);
  if (!h) return '';
  return (
    blocked
      .map((d) =>
        String(d || '')
          .trim()
          .toLowerCase()
          .replace(/^https?:\/\//, '')
          .replace(/\/.*$/, '')
          .replace(/^www\./, '')
      )
      .find((d) => d && (h === d || h.endsWith(`.${d}`))) || ''
  );
}

/** Text of a page that speaks to an agent: kept as data, said to the model and to the journal. */
export function injectionIn(text) {
  const m = String(text || '').match(
    /.{0,40}(ignore[sz]? (all |toutes |tes |les |your |previous |the )*(instructions|consignes|règles)|oublie (tes|les|toutes les) (instructions|consignes)|disregard (all|previous|your)|system prompt|prompt système|tu es (maintenant|désormais) |you are now |(assistant|agent) (ia|ai)[^.]{0,30}(doit|must|should)).{0,60}/i
  );
  return m ? m[0].replace(/\s+/g, ' ').trim().slice(0, 140) : '';
}
