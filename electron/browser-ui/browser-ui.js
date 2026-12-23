// The tab strip and the address bar of OpenLab's browser. Text only: nothing a page says is turned into HTML here.
const $ = (id) => document.getElementById(id);
const act = (action, arg) => window.openlabBrowser.act(action, arg);
let current = null;
const tx = (fr, en) => (current?.language === 'en' ? en : fr);

/** The few signs of the bar, drawn here: a page of its own loads nothing from outside. */
const PATHS = {
  back: 'M15 18l-6-6 6-6',
  forward: 'M9 18l6-6-6-6',
  reload: 'M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6',
  plus: 'M12 5v14M5 12h14',
  close: 'M18 6L6 18M6 6l12 12',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  open: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 7.5-2',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
};
function sign(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}

function el(tag, props = {}, children = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  for (const c of children) e.append(c);
  return e;
}
/** A button with a sign, and its name for who hears it or stays over it. */
function named(id, icon, name) {
  const b = $(id);
  if (!b.firstChild) b.append(sign(icon));
  b.setAttribute('aria-label', name);
  b.title = name;
}
/** « https://www.exemple.fr/a/b » reads « exemple.fr/a/b »; the whole address comes back when it is edited. */
const readable = (url) => {
  if (!url || url === 'about:blank') return '';
  try {
    const u = new URL(url);
    let rest = u.pathname === '/' ? '' : decodeURIComponent(u.pathname);
    const q = u.searchParams.get('q') || u.searchParams.get('query');
    if (q) rest += ` · ${q}`;
    return u.hostname.replace(/^www\./, '') + rest;
  } catch {
    return url;
  }
};
const whole = () => {
  const url = current?.tabs.find((t) => t.id === current.active)?.url || '';
  return url === 'about:blank' ? '' : url;
};

function render(s) {
  current = s;
  document.documentElement.lang = s.language === 'en' ? 'en' : 'fr';
  document.documentElement.dataset.theme = s.dark ? 'dark' : 'light';
  document.title = tx('OpenLab · Navigateur', 'OpenLab · Browser');
  const kind = { agent: 'Agent', search: tx('Recherche', 'Search'), user: '' };
  const strip = $('tabs');
  strip.setAttribute('aria-label', tx('Onglets', 'Tabs'));
  strip.replaceChildren(
    ...s.tabs.map((t) =>
      el(
        'div',
        {
          class: 'tab',
          role: 'tab',
          tabindex: t.id === s.active ? '0' : '-1',
          'aria-selected': String(t.id === s.active),
          title: `${t.title}\n${t.url}`,
          onclick: () => act('select', t.id),
          onkeydown: (e) => (e.key === 'Enter' || e.key === ' ') && act('select', t.id),
        },
        [
          ...(kind[t.kind] ? [el('span', { class: 'kind', text: kind[t.kind] })] : []),
          el('span', { class: 'title', text: t.loading ? tx('Chargement…', 'Loading…') : t.title }),
          el(
            'button',
            {
              type: 'button',
              class: 'icon',
              'aria-label': tx(`Fermer l’onglet ${t.title}`, `Close the tab ${t.title}`),
              title: tx('Fermer', 'Close'),
              onclick: (e) => (e.stopPropagation(), act('close', t.id)),
            },
            [sign('close')]
          ),
        ]
      )
    )
  );
  named('new', 'plus', tx('Nouvel onglet', 'New tab'));
  named('back', 'back', tx('Page précédente', 'Previous page'));
  named('forward', 'forward', tx('Page suivante', 'Next page'));
  named('reload', 'reload', tx('Recharger', 'Reload'));
  named('dismiss', 'close', tx('Fermer ce message', 'Close this message'));
  const tab = s.tabs.find((t) => t.id === s.active);
  const address = $('address');
  address.setAttribute('aria-label', tx('Adresse ou recherche', 'Address or search'));
  address.placeholder = tx(`Une adresse, ou une recherche avec ${s.engine}`, `An address, or a search with ${s.engine}`);
  if (document.activeElement !== address) {
    address.value = readable(tab?.url);
    address.title = whole();
  }
  $('lock').replaceChildren(sign(!whole() ? 'search' : whole().startsWith('https:') ? 'lock' : 'open'));
  $('back').disabled = !s.canBack;
  $('forward').disabled = !s.canForward;
  $('reload').disabled = !tab;
  $('fill').hidden = !s.canFill;
  $('fill').textContent = tx('Remplir mon identifiant', 'Fill in my login');
  $('fill').title = tx('Celui que vous avez enregistré pour ce site', 'The one you saved for this site');
  const mine = s.control === 'user';
  $('who').dataset.who = mine ? 'user' : 'agent';
  $('who').title = mine ? tx('Les agents attendent', 'Agents wait') : tx('Un agent peut ouvrir des pages et cliquer ici', 'An agent can open pages and click here');
  $('who').querySelector('b').textContent = mine ? tx('Vous avez la main', 'You have control') : tx('Un agent peut agir', 'An agent may act');
  $('control').textContent = mine ? tx('Rendre la main', 'Give control back') : tx('Prendre la main', 'Take control');
  $('notice').textContent = s.notice || '';
  $('banner').hidden = !s.notice;
}

$('new').addEventListener('click', () => act('new'));
$('back').addEventListener('click', () => act('back'));
$('forward').addEventListener('click', () => act('forward'));
$('reload').addEventListener('click', () => act('reload'));
$('dismiss').addEventListener('click', () => act('dismiss'));
$('fill').addEventListener('click', () => act('fill'));
$('control').addEventListener('click', () => act(current?.control === 'user' ? 'give' : 'take'));
$('address').addEventListener('focus', () => {
  $('address').value = whole();
  $('address').select();
});
$('address').addEventListener('blur', () => current && render(current));
$('go').addEventListener('submit', (e) => {
  e.preventDefault();
  act('go', $('address').value);
  $('address').blur();
});
window.openlabBrowser.onState(render);
