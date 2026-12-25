// The invented data, apart from the rest: they come in only when the user asks for them, are marked, and go out in one click.
import fs from 'node:fs';
import path from 'node:path';
import { helpers, today } from './domain.mjs';

/** `{ table: [rows] }`. In a row, a link is the place of a row of the other table, a date a number of days from today. */
export const readExamples = () => JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'examples.json'), 'utf8'));

/** @returns {{added:number, refused:{table:string, row:number, errors:object}[], ids:Record<string, (number|null)[]>}} */
export function loadExamples({ app, db, logic }, examples = readExamples()) {
  const ids = {};
  const refused = [];
  let added = 0;
  const { addDays } = helpers(() => []);
  db.tx(() => {
    for (const key of app.order) {
      const table = db.tableOf(key);
      ids[key] = [];
      (examples[key] || []).forEach((row, i) => {
        const input = Object.fromEntries(
          table.fields.map((f) => {
            const v = row[f.key];
            if (f.type === 'date') return [f.key, typeof v === 'number' ? addDays(today(), v) : v];
            return [f.key, f.type === 'link' ? (ids[f.to]?.[v] ?? null) : v];
          })
        );
        const { record, errors } = logic.accept(table, input);
        const bad = Object.keys(errors).length > 0;
        if (bad) refused.push({ table: key, row: i, errors });
        ids[key].push(bad ? null : db.add(key, record, { example: true }).id);
        if (!bad) added++;
      });
    }
  });
  return { added, refused, ids };
}
