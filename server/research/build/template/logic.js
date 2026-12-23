// What the prototype does with its data. No page here: it can be tried by a program.
function plainText(v) {
  return String(v === undefined || v === null ? '' : v).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}
function filterRecords(records, search, field, value) {
  var words = plainText(search).split(/\s+/).filter(Boolean);
  return records.filter(function (r) {
    if (field && value !== '' && r[field] !== value) return false;
    var all = plainText(Object.values(r).join(' '));
    return words.every(function (w) {
      return all.includes(w);
    });
  });
}
function sortRecords(records, field) {
  return records.slice().sort(function (a, b) {
    var x = a[field];
    var y = b[field];
    if (typeof x === 'number' && typeof y === 'number') return x - y;
    return String(x).localeCompare(String(y));
  });
}
/** The messages for what is missing or cannot be read, by field. Empty: everything is right. */
function checkRecord(values, fields, words) {
  var out = {};
  fields.forEach(function (f, i) {
    var v = String(values[f.key] === undefined ? '' : values[f.key]).trim();
    if (!v && (i === 0 || f.type === 'date' || f.type === 'number')) out[f.key] = words.needed;
    else if (f.type === 'number' && !Number.isFinite(Number(v.replace(',', '.')))) out[f.key] = words.number;
  });
  return out;
}
function readRecord(values, fields) {
  var out = {};
  fields.forEach(function (f) {
    var v = values[f.key];
    out[f.key] = f.type === 'number' ? Number(String(v).replace(',', '.')) : f.type === 'yesno' ? Boolean(v) : String(v === undefined ? '' : v).trim();
  });
  return out;
}
function countBy(records, field) {
  return field.choices.map(function (c) {
    return {
      name: c,
      count: records.filter(function (r) {
        return r[field.key] === c;
      }).length,
    };
  });
}
function sumOf(records, key) {
  return records.reduce(function (n, r) {
    return n + (Number(r[key]) || 0);
  }, 0);
}
/** Monday of the week of a day, `move` weeks later. */
function mondayOf(day, move) {
  var d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 7 * (move || 0));
  return d.toISOString().slice(0, 10);
}
function daysFrom(monday) {
  return [0, 1, 2, 3, 4, 5, 6].map(function (n) {
    var d = new Date(monday + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  });
}
if (typeof module !== 'undefined') module.exports = { filterRecords, sortRecords, checkRecord, readRecord, countBy, sumOf, mondayOf, daysFrom };
