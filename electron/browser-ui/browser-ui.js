// The tab strip and the address bar of OpenLab's browser. Text only: nothing a page says is turned into HTML here.
const $ = (id) => document.getElementById(id);
const act = (action, arg) => window.openlabBrowser.act(action, arg);
const KIND = { agent: 'Agent', search: 'Recherche', user: '' };
let current = null;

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

function render(s) {
  current = s;
  const strip = $('tabs');
  strip.replaceChildren(
    ...s.tabs.map((t) =>
      el(
        'div',
        {
          class: 'tab',
          role: 'tab',
          tabindex: t.id === s.active ? '0' : '-1',
          'aria-selected': String(t.id === s.active),
          title: t.url,
          onclick: () => act('select', t.id),
          onkeydown: (e) => (e.key === 'Enter' || e.key === ' ') && act('select', t.id),
        },
        [
          ...(KIND[t.kind] ? [el('span', { class: 'kind', text: KIND[t.kind] })] : []),
          el('span', { class: 'title', text: `${t.loading ? '… ' : ''}${t.title}` }),
          el('button', {
            type: 'button',
            'aria-label': `Fermer l’onglet ${t.title}`,
            title: 'Fermer',
            text: '×',
            onclick: (e) => (e.stopPropagation(), act('close', t.id)),
          }),
        ]
      )
    ),
    el('button', { type: 'button', class: 'new', 'aria-label': 'Nouvel onglet', title: 'Nouvel onglet', text: '+', onclick: () => act('new') })
  );
  const tab = s.tabs.find((t) => t.id === s.active);
  if (document.activeElement !== $('address')) $('address').value = tab?.url && tab.url !== 'about:blank' ? tab.url : '';
  $('back').disabled = !s.canBack;
  $('forward').disabled = !s.canForward;
  $('reload').disabled = !tab;
  $('fill').disabled = !tab || !/^https?:/.test(tab.url || '');
  $('who').textContent = s.control === 'user' ? 'Vous avez la main' : 'Un agent peut agir';
  $('control').textContent = s.control === 'user' ? 'Rendre la main' : 'Prendre la main';
  $('notice').textContent = s.notice || '';
  $('banner').hidden = !s.notice;
}

$('back').addEventListener('click', () => act('back'));
$('forward').addEventListener('click', () => act('forward'));
$('reload').addEventListener('click', () => act('reload'));
$('dismiss').addEventListener('click', () => act('dismiss'));
$('fill').addEventListener('click', () => act('fill'));
$('control').addEventListener('click', () => act(current?.control === 'user' ? 'give' : 'take'));
$('go').addEventListener('submit', (e) => {
  e.preventDefault();
  act('go', $('address').value);
  $('address').blur();
});
window.openlabBrowser.onState(render);
