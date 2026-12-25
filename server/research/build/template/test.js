// Tries what the project does with its data: node test.js
var data = typeof PROTO === 'undefined' ? require('./data.js') : PROTO;
var logic = typeof filterRecords === 'undefined' ? require('./logic.js') : { filterRecords, sortRecords, checkRecord, readRecord, countBy, sumOf, mondayOf, daysFrom };
var done = 0;
function check(what, ok) {
  if (!ok) throw new Error('KO: ' + what);
  done++;
  console.log('ok: ' + what);
}
var fields = data.data.fields;
var first = fields[0].key;
var all = data.records;
check('there are sample lines', all.length > 0);
check('a search finds a line by its name', logic.filterRecords(all, all[0][first], '', '').includes(all[0]));
check('a search that matches nothing finds nothing', logic.filterRecords(all, 'zzzz-0000', '', '').length === 0);
check('sorting keeps every line', logic.sortRecords(all, first).length === all.length);
check('an empty line is refused', Boolean(logic.checkRecord({}, fields, data.words)[first]));
var full = {};
fields.forEach(function (f) {
  full[f.key] = f.type === 'number' ? '12,5' : f.type === 'date' ? '2026-01-15' : f.type === 'choice' ? f.choices[0] : f.type === 'yesno' ? true : 'Test';
});
check('a full line is accepted', Object.keys(logic.checkRecord(full, fields, data.words)).length === 0);
check('a number is read as a number', fields.every(function (f) { return f.type !== 'number' || logic.readRecord(full, fields)[f.key] === 12.5; }));
fields.filter(function (f) { return f.type === 'choice'; }).forEach(function (f) {
  check('the split of "' + f.label + '" adds up', logic.sumOf(logic.countBy(all, f), 'count') === all.length);
});
check('a week has seven days and starts on a Monday', logic.daysFrom(logic.mondayOf('2026-01-15', 0)).join().startsWith('2026-01-12') && logic.daysFrom('2026-01-12').length === 7);
console.log(done + ' ok');
