// The screens of the prototype. Every word is put in the page as text, never as code.
/* global PROTO, filterRecords, sortRecords, checkRecord, readRecord, countBy, sumOf, mondayOf, daysFrom */
(function () {
  var W = PROTO.words;
  var fields = PROTO.data.fields;
  var records = PROTO.records.slice();
  var asked = [];
  var view = PROTO.screens[0].id;
  var first = fields[0];
  var pick = fields.find(function (f) {
    return f.type === 'choice';
  });
  /** The one that moves on: a state, not a category. */
  var stage = fields.find(function (f) {
    return f.step;
  });
  var dated = fields.find(function (f) {
    return f.type === 'date';
  });
  var state = { search: '', value: '', sort: first.key, open: -1, week: 0 };
  var list = PROTO.screens.find(function (s) {
    return s.kind === 'list';
  });
  /** What a card shows under its name; past three, on request. */
  var rest = fields.slice(1).filter(function (f) { return f !== pick; });
  var next = 0;

  function h(tag, props) {
    var el = document.createElement(tag);
    Object.entries(props || {}).forEach(function (p) {
      if (p[1] === undefined || p[1] === false) return;
      if (p[0].startsWith('on')) el.addEventListener(p[0].slice(2), p[1]);
      else if (p[0] === 'value') el.value = p[1];
      else el.setAttribute(p[0], p[1] === true ? '' : p[1]);
    });
    Array.prototype.slice
      .call(arguments, 2)
      .flat()
      .forEach(function (k) {
        if (k !== null && k !== undefined && k !== false && k !== '') el.append(k);
      });
    return el;
  }
  function shown(f, v) {
    if (f.type === 'yesno') return v ? W.yes : W.no;
    if (f.type === 'number') return Number(v).toLocaleString(PROTO.lang, { useGrouping: 'min2' }); // a year stays 2016
    if (f.type === 'date') return v ? new Date(v + 'T00:00:00').toLocaleDateString(PROTO.lang, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    return String(v);
  }
  function say(text) {
    document.getElementById('said').textContent = text;
  }
  function go(id) {
    view = id;
    say('');
    draw();
    document.getElementById('main').focus();
    window.scrollTo(0, 0);
  }
  function head(s) {
    return h('div', { class: 'head' }, h('h1', {}, s.title), s.intro && h('p', {}, s.intro));
  }
  function points(s) {
    return (s.points || []).map(function (p) {
      return h('details', { class: 'card' }, h('summary', {}, p.title), h('p', {}, p.text));
    });
  }

  var draws = {
    home: function (s) {
      var target = list || PROTO.screens[1];
      return [
        head(s),
        h('button', { type: 'button', class: 'main', onclick: function () { go(target.id); } }, s.button || W.see),
        pick &&
          h(
            'div',
            { class: 'tiles' },
            countBy(records, pick).map(function (c) {
              return h(
                'button',
                {
                  type: 'button',
                  class: 'tile',
                  onclick: function () {
                    state.value = c.name;
                    state.search = '';
                    go(target.id);
                  },
                },
                h('strong', {}, String(c.count)),
                h('span', {}, c.name)
              );
            })
          ),
        points(s),
      ];
    },
    list: function (s) {
      var out = h('div', { class: 'cards' });
      function fill() {
        var found = sortRecords(filterRecords(records, state.search, pick && pick.key, state.value), state.sort);
        out.replaceChildren.apply(
          out,
          found.length
            ? found.map(function (r) {
                var open = state.open === r;
                return h(
                  'article',
                  { class: 'card' },
                  h('div', { class: 'row' }, h('h2', {}, shown(first, r[first.key])), pick && h('span', { class: 'tag' }, r[pick.key])),
                  h(
                    'dl',
                    {},
                    rest.slice(0, open ? rest.length : 3).map(function (f) {
                      return h('div', {}, h('dt', {}, f.label), h('dd', {}, shown(f, r[f.key])));
                    })
                  ),
                  h(
                    'div',
                    { class: 'row acts' },
                    stage &&
                      h(
                        'button',
                        {
                          type: 'button',
                          'aria-label': W.next + ', ' + r[first.key],
                          onclick: function () {
                            r[stage.key] = stage.choices[(stage.choices.indexOf(r[stage.key]) + 1) % stage.choices.length];
                            say(r[first.key] + ' : ' + r[stage.key]);
                            fill();
                          },
                        },
                        W.next
                      ),
                    rest.length > 3 &&
                      h(
                        'button',
                        { type: 'button', 'aria-expanded': String(open), 'aria-label': (open ? W.less : W.more) + ', ' + r[first.key], onclick: function () { state.open = open ? -1 : r; fill(); } },
                        open ? W.less : W.more
                      ),
                    h(
                      'button',
                      {
                        type: 'button',
                        'aria-label': W.remove + ', ' + r[first.key],
                        onclick: function () {
                          records = records.filter(function (x) { return x !== r; });
                          say(W.removed);
                          fill();
                        },
                      },
                      W.remove
                    )
                  )
                );
              })
            : [
                h('p', { class: 'card' }, W.none),
                h('button', { type: 'button', onclick: function () { state.search = ''; state.value = ''; draw(); } }, W.all),
              ]
        );
        count.textContent = found.length + ' / ' + records.length;
      }
      var count = h('p', { class: 'count', role: 'status' });
      var search = h('input', { type: 'search', id: 'search', value: state.search, oninput: function (e) { state.search = e.target.value; fill(); } });
      var sort = h(
        'select',
        { id: 'sort', onchange: function (e) { state.sort = e.target.value; fill(); } },
        fields.map(function (f) { return h('option', { value: f.key, selected: f.key === state.sort }, f.label); })
      );
      var node = [
        head(s),
        h('div', { class: 'tools' }, h('label', { for: 'search' }, W.search, search), h('label', { for: 'sort' }, W.sort, sort)),
        pick &&
          h(
            'div',
            { class: 'chips', role: 'group', 'aria-label': pick.label },
            [''].concat(pick.choices).map(function (c) {
              return h('button', { type: 'button', 'aria-pressed': String(state.value === c), onclick: function () { state.value = c; draw(); } }, c || W.every);
            })
          ),
        count,
        out,
      ];
      fill();
      return node;
    },
    form: function (s) {
      return [head(s), formOf(fields, s.button || W.add, function (values) {
        records = [readRecord(values, fields)].concat(records);
        state.search = '';
        state.value = '';
        say(W.added);
        return list && h('button', { type: 'button', onclick: function () { go(list.id); } }, W.see);
      })];
    },
    stats: function (s) {
      return [
        head(s),
        h(
          'div',
          { class: 'tiles' },
          h('div', { class: 'tile' }, h('strong', {}, String(records.length)), h('span', {}, PROTO.data.many)),
          fields.filter(function (f) { return f.type === 'number'; }).map(function (f) {
            return h('div', { class: 'tile' }, h('strong', {}, shown(f, sumOf(records, f.key))), h('span', {}, W.total + ' : ' + f.label));
          })
        ),
        fields.filter(function (f) { return f.type === 'choice'; }).map(function (f) {
          var all = countBy(records, f);
          var most = Math.max.apply(null, all.map(function (c) { return c.count; }).concat(1));
          return h(
            'section',
            { class: 'card' },
            h('h2', {}, f.label),
            all.map(function (c) {
              return h('div', { class: 'bar' }, h('span', {}, c.name), h('i', { style: 'width:' + Math.round((c.count / most) * 100) + '%' }), h('b', {}, String(c.count)));
            })
          );
        }),
        list && h('button', { type: 'button', onclick: function () { go(list.id); } }, W.see),
      ];
    },
    agenda: function (s) {
      var today = records.map(function (r) { return r[dated.key]; }).filter(Boolean).sort()[0] || new Date().toISOString().slice(0, 10);
      var monday = mondayOf(today, state.week);
      function move(n) {
        return function () {
          state.week += n;
          draw();
        };
      }
      return [
        head(s),
        h('div', { class: 'row' }, h('button', { type: 'button', onclick: move(-1) }, W.before), h('button', { type: 'button', onclick: move(1) }, W.after)),
        h(
          'ol',
          { class: 'week' },
          daysFrom(monday).map(function (d) {
            var there = records.filter(function (r) { return r[dated.key] === d; });
            return h(
              'li',
              { class: 'card' },
              h('h2', {}, new Date(d + 'T00:00:00').toLocaleDateString(PROTO.lang, { weekday: 'long', day: 'numeric', month: 'long' })),
              there.length
                ? there.map(function (r) { return h('p', {}, h('strong', {}, String(r[first.key])), pick ? ' · ' + r[pick.key] : ''); })
                : h('p', { class: 'soft' }, W.free)
            );
          })
        ),
      ];
    },
    info: function (s) {
      return [head(s), points(s)];
    },
    contact: function (s) {
      var own = [
        { key: 'c0', label: W.yourName, type: 'text' },
        { key: 'c1', label: W.message, type: 'long' },
      ];
      var kept = h('div', { class: 'cards' });
      function fill() {
        kept.replaceChildren.apply(
          kept,
          asked.map(function (a) {
            return h('p', { class: 'card' }, h('strong', {}, a.c0), ' : ' + a.c1);
          })
        );
      }
      fill();
      return [
        head(s),
        formOf(own, s.button || W.send, function (values) {
          asked = [values].concat(asked);
          say(W.kept);
          fill();
        }),
        kept,
      ];
    },
  };

  function formOf(own, label, done) {
    var inputs = {};
    var wrong = {};
    var after = h('div', {});
    function send() {
      var values = {};
      own.forEach(function (f) {
        values[f.key] = f.type === 'yesno' ? inputs[f.key].checked : inputs[f.key].value;
      });
      var errors = checkRecord(values, own, W);
      own.forEach(function (f) {
        wrong[f.key].textContent = errors[f.key] || '';
        inputs[f.key].setAttribute('aria-invalid', String(Boolean(errors[f.key])));
      });
      var bad = own.find(function (f) { return errors[f.key]; });
      if (bad) {
        say(W.fix);
        inputs[bad.key].focus();
        return;
      }
      own.forEach(function (f) {
        if (f.type === 'yesno') inputs[f.key].checked = false;
        else if (f.type !== 'choice') inputs[f.key].value = '';
      });
      after.replaceChildren(done(values) || '');
    }
    // Not a <form>: the closed frame where OpenLab shows a prototype never lets one be sent.
    var form = h(
      'div',
      {
        class: 'card form',
        role: 'group',
        'aria-label': label,
        onkeydown: function (e) {
          if (e.key === 'Enter' && e.target.tagName === 'INPUT') send();
        },
      },
      own.map(function (f) {
        var id = 'i' + ++next;
        var input =
          f.type === 'choice'
            ? h('select', { id: id }, f.choices.map(function (c) { return h('option', { value: c }, c); }))
            : f.type === 'long'
              ? h('textarea', { id: id, rows: 4 })
              : h('input', { id: id, type: f.type === 'date' ? 'date' : f.type === 'yesno' ? 'checkbox' : 'text', inputmode: f.type === 'number' ? 'decimal' : undefined, 'aria-describedby': id + 'e' });
        inputs[f.key] = input;
        wrong[f.key] = h('span', { class: 'wrong', id: id + 'e' });
        return h('div', { class: f.type === 'yesno' ? 'check' : '' }, h('label', { for: id }, f.label), input, wrong[f.key]);
      }),
      h('button', { type: 'button', class: 'main', onclick: send }, label)
    );
    return h('div', {}, form, after);
  }

  function draw() {
    var s = PROTO.screens.find(function (x) { return x.id === view; });
    document.getElementById('menu').replaceChildren.apply(
      document.getElementById('menu'),
      PROTO.screens.map(function (x) {
        return h('button', { type: 'button', 'aria-current': x.id === view ? 'page' : undefined, onclick: function () { go(x.id); } }, x.title);
      })
    );
    var screen = h('section', { 'data-screen': s.title });
    draws[s.kind](s).flat().forEach(function (n) {
      if (n) screen.append(n);
    });
    document.getElementById('main').replaceChildren(screen);
  }
  draw();
})();
