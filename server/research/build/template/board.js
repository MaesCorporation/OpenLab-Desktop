// A dashboard: totals, bars, and a table to search and sort. Every word is put in the page as text, never as code.
/* global BOARD */
(function () {
  var W = BOARD.words;
  var numeric = BOARD.columns
    .map(function (name, i) { return { name: name, i: i }; })
    .filter(function (c) {
      return c.i > 0 && BOARD.rows.some(function (r) { return typeof r[c.i] === 'number'; });
    });
  var state = { measure: numeric.length ? numeric[0].i : -1, search: '', sort: -1, down: true };
  function h(tag, props) {
    var el = document.createElement(tag);
    Object.entries(props || {}).forEach(function (p) {
      if (p[1] === undefined || p[1] === false) return;
      if (p[0].startsWith('on')) el.addEventListener(p[0].slice(2), p[1]);
      else el.setAttribute(p[0], p[1] === true ? '' : p[1]);
    });
    Array.prototype.slice.call(arguments, 2).flat().forEach(function (k) {
      if (k !== null && k !== undefined && k !== false && k !== '') el.append(k);
    });
    return el;
  }
  function said(v) {
    return typeof v === 'number' ? v.toLocaleString(BOARD.lang, { maximumFractionDigits: 2 }) : String(v);
  }
  /** A line “Total” would be counted twice. */
  function lines() {
    return BOARD.rows.filter(function (r) { return !/^\s*(total|somme|sum)/i.test(String(r[0])); });
  }
  function values(i) {
    return lines().map(function (r) { return r[i]; }).filter(function (v) { return typeof v === 'number'; });
  }
  function draw() {
    var main = document.getElementById('main');
    var out = h('section', { 'data-screen': BOARD.title }, h('div', { class: 'head' }, h('h1', {}, BOARD.title), h('p', {}, BOARD.from)));
    out.append(
      h(
        'div',
        { class: 'tiles' },
        h('div', { class: 'tile' }, h('strong', {}, said(lines().length)), h('span', {}, W.lines)),
        numeric.slice(0, 5).map(function (c) {
          var all = values(c.i);
          var most = Math.max.apply(null, all);
          var top = lines().find(function (r) { return r[c.i] === most; });
          return h('div', { class: 'tile' }, h('strong', {}, said(most)), h('span', {}, W.most + ' : ' + c.name + (top ? ', ' + top[0] : '')));
        })
      )
    );
    if (numeric.length > 1)
      out.append(
        h(
          'div',
          { class: 'chips', role: 'group', 'aria-label': W.measure },
          numeric.map(function (c) {
            return h('button', { type: 'button', 'aria-pressed': String(state.measure === c.i), onclick: function () { state.measure = c.i; draw(); } }, c.name);
          })
        )
      );
    if (state.measure > 0) {
      var all = values(state.measure);
      var most = Math.max.apply(null, all.map(Math.abs).concat(0)) || 1;
      out.append(
        h(
          'section',
          { class: 'card' },
          h('h2', {}, BOARD.columns[state.measure]),
          lines().filter(function (r) { return typeof r[state.measure] === 'number'; }).slice(0, 30).map(function (r) {
            return h('div', { class: 'bar' }, h('span', {}, String(r[0])), h('i', { style: 'width:' + Math.round((Math.abs(r[state.measure]) / most) * 100) + '%' }), h('b', {}, said(r[state.measure])));
          })
        )
      );
    }
    var body = h('tbody', {});
    var count = h('p', { class: 'count', role: 'status' });
    function fill() {
      var found = BOARD.rows.filter(function (r) { return r.join(' ').toLowerCase().includes(state.search.toLowerCase()); });
      if (state.sort >= 0)
        found = found.slice().sort(function (a, b) {
          var x = a[state.sort];
          var y = b[state.sort];
          var n = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
          return state.down ? -n : n;
        });
      body.replaceChildren.apply(body, found.map(function (r) {
        return h('tr', {}, r.map(function (c) { return h('td', { class: typeof c === 'number' ? 'number' : '' }, said(c)); }));
      }));
      count.textContent = found.length + ' / ' + BOARD.rows.length;
    }
    var search = h('input', { type: 'search', id: 'search', oninput: function (e) { state.search = e.target.value; fill(); } });
    search.value = state.search;
    out.append(
      h('div', { class: 'tools' }, h('label', { for: 'search' }, W.search, search)),
      count,
      h(
        'div',
        { class: 'table', tabindex: '0', role: 'region', 'aria-label': W.data },
        h(
          'table',
          {},
          h('thead', {}, h('tr', {}, BOARD.columns.map(function (c, i) {
            return h(
              'th',
              { 'aria-sort': state.sort === i ? (state.down ? 'descending' : 'ascending') : 'none' },
              h('button', { type: 'button', onclick: function () { state.down = state.sort === i ? !state.down : true; state.sort = i; draw(); } }, c)
            );
          }))),
          body
        )
      )
    );
    fill();
    main.replaceChildren(out);
  }
  draw();
})();
