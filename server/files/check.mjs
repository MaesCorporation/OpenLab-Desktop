// A file that was made is opened again and looked at by the code, before it is handed over. Three things that nobody sees at
// once: a workbook whose formulas fail or do not give what is written, a table with lines that do not have its columns, a slide
// with more than it can show. What is wrong is told by its place; nothing is corrected in silence, and no model is asked.
import { tr } from '../i18n.mjs';
import { Book } from './book.mjs';
import { calculateAll, cleanFormula, columnName } from './formulas.mjs';
import { extOf, readCsv, readSlides, readXlsx } from './preview.mjs';

/** What a slide holds at its smallest size (slides.mjs), in lines of about this many characters. */
const LINES = 14;
const WIDTH = 85;
const near = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 0.005 * Math.max(1, Math.abs(b)) : String(a) === String(b));

async function workbook(data) {
  const { sheets } = await readXlsx(data);
  const book = await Book.open(data);
  const formulas = book.sheets.map((_s, at) => book.formulas(at));
  const again = calculateAll(sheets.map((s, at) => ({ name: s.name, rows: s.rows.map((row, r) => row.map((v, c) => (formulas[at]?.[`${r},${c}`] ? { formula: cleanFormula(formulas[at][`${r},${c}`]) } : v))) })));
  const out = [];
  again.forEach((s, at) =>
    s.rows.forEach((row, r) =>
      row.forEach((v, c) => {
        if (!v || typeof v !== 'object' || v.formula === undefined) return;
        const cell = `${s.name} ${columnName(c)}${r + 1}`;
        const written = sheets[at].rows[r][c];
        if (String(v.value).startsWith('#')) out.push(tr(`${cell} : la formule échoue (${v.value})`, `${cell}: the formula fails (${v.value})`));
        else if (written !== '' && !near(written, v.value)) out.push(tr(`${cell} : le fichier dit ${written}, sa formule donne ${v.value}`, `${cell}: the file says ${written}, its formula gives ${v.value}`));
      })
    )
  );
  return out;
}

function table(data) {
  const { rows } = readCsv(data.toString('utf8'));
  if (rows.length < 2) return [tr('le tableau n’a aucune ligne', 'the table has no line')];
  const [head] = rows;
  const out = [];
  if (head.some((h) => !String(h).trim())) out.push(tr('une colonne n’a pas de nom', 'a column has no name'));
  const twice = head.find((h, i) => String(h).trim() && head.indexOf(h) !== i);
  if (twice) out.push(tr(`deux colonnes s’appellent « ${twice} »`, `two columns are called “${twice}”`));
  const odd = rows.flatMap((r, i) => (i && r.length !== head.length ? [i + 1] : []));
  if (odd.length) out.push(tr(`ligne(s) ${odd.slice(0, 5).join(', ')} : pas le même nombre de colonnes que l’en-tête`, `line(s) ${odd.slice(0, 5).join(', ')}: not as many columns as the header`));
  return out;
}

async function deck(data) {
  const slides = await readSlides(data);
  if (!slides.length) return [tr('la présentation est vide', 'the deck is empty')];
  return slides.flatMap((lines, i) => {
    const need = lines.slice(1).reduce((n, l) => n + Math.max(1, Math.ceil(String(l).length / WIDTH)), 0);
    return need > LINES ? [tr(`diapositive ${i + 1} : trop de texte pour tenir (${need} lignes)`, `slide ${i + 1}: too much text to fit (${need} lines)`)] : [];
  });
}

const KINDS = { xlsx: workbook, csv: table, pptx: deck };

/** @returns {Promise<string[]>} what is wrong in this file, in words; [] when nothing is, or for a kind that is not looked at */
export async function faultsOf(name, data) {
  const look = KINDS[extOf(name)];
  if (!look) return [];
  try {
    return (await look(data)).slice(0, 8);
  } catch (err) {
    return [tr(`il ne se rouvre pas : ${err.message}`, `it does not open again: ${err.message}`)];
  }
}
