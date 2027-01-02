// 60 frozen tasks: 12 families, 5 variants. Each one is a small folder, a request in plain words, and a check the model
// never sees. Nothing is random: the same task is the same for every model and every harness.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const node = (dir, code) => spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: dir, encoding: 'utf-8', timeout: 20_000 }).status === 0;
const read = (dir, f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf-8') : '');
const json = (dir, f) => {
  try {
    return JSON.parse(read(dir, f));
  } catch {
    return null;
  }
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const pkg = '{"type":"module","scripts":{"test":"node --test"}}\n';
const test = (from, name, cases) => `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { ${name} } from '${from}';\n${cases.map(([a, b], i) => `test('cas ${i + 1}', () => assert.deepEqual(${name}(${a}), ${b}));`).join('\n')}\n`;
const hidden = (file, name, cases) => (dir) => node(dir, `import assert from 'node:assert/strict'; import { ${name} } from './${file}';\n${cases.map(([a, b]) => `assert.deepEqual(${name}(${a}), ${b});`).join('\n')}`);

// 1. A function gives a wrong result, a test shows it.
const BUGS = [
  ['moyenne', 'export function moyenne(l) {\n  let s = 0;\n  for (let i = 1; i < l.length; i++) s += l[i];\n  return s / l.length;\n}\n', [['[2, 4, 6]', 4]], [['[10]', 10], ['[1, 2, 3, 4]', 2.5]]],
  ['dernier', 'export function dernier(l, n) {\n  return l.slice(-n, -1);\n}\n', [['[1, 2, 3], 2', '[2, 3]']], [['[1, 2, 3], 1', '[3]'], ['[5, 6], 2', '[5, 6]']]],
  ['bissextile', 'export function bissextile(a) {\n  return a % 4 === 0;\n}\n', [['1900', false], ['2000', true]], [['2024', true], ['2100', false], ['2023', false]]],
  ['majuscules', "export function majuscules(t) {\n  return t.split(' ').map((m) => m[0].toUpperCase() + m.slice(1)).join(' ');\n}\n", [["'la  mer'", "'La  Mer'"]], [["''", "''"], ["'un deux'", "'Un Deux'"]]],
  ['mediane', 'export function mediane(l) {\n  const t = l.sort();\n  return t[Math.floor(t.length / 2)];\n}\n', [['[10, 9, 1]', 9], ['[1, 2, 3, 4]', 2.5]], [['[100, 20, 3]', 20], ['[5, 1]', 3]]],
];
// 2. A function to add, by its description.
const ADD = [
  ['slug', 'slug(texte) : minuscules, sans accents, mots séparés par un tiret, sans autre signe. slug("Été à Paris !") donne "ete-a-paris"', [["'Été à Paris !'", "'ete-a-paris'"], ["'  Déjà   vu '", "'deja-vu'"]]],
  ['romain', 'romain(n) : le nombre en chiffres romains, de 1 à 3999. romain(1994) donne "MCMXCIV"', [['1994', "'MCMXCIV'"], ['4', "'IV'"], ['3999', "'MMMCMXCIX'"]]],
  ['parPaquets', 'parPaquets(liste, n) : coupe la liste en paquets de n, le dernier peut être plus court. parPaquets([1,2,3], 2) donne [[1,2],[3]]', [['[1,2,3], 2', '[[1,2],[3]]'], ['[], 3', '[]'], ['[1,2,3,4], 4', '[[1,2,3,4]]']]],
  ['duree', 'duree(secondes) : "2 h 05 min 09 s", sans les heures quand il n’y en a pas : duree(65) donne "1 min 05 s", duree(9) donne "9 s"', [['7509', "'2 h 05 min 09 s'"], ['65', "'1 min 05 s'"], ['9', "'9 s'"]]],
  ['compte', 'compte(texte) : un objet qui dit combien de fois chaque mot est présent, sans tenir compte des majuscules ni de la ponctuation. compte("Le chat, le chien.") donne {le: 2, chat: 1, chien: 1}', [["'Le chat, le chien.'", '{ le: 2, chat: 1, chien: 1 }'], ["''", '{}']]],
];
const RENAME = [['getUser', 'loadUser'], ['calc', 'computeTotal'], ['fmt', 'formatPrice'], ['doIt', 'sendOrder'], ['data', 'stockItems']];
const CSV = 'date,ville,produit,quantite,prix\n2026-01-03,Lyon,stylo,10,1.5\n2026-01-04,Paris,cahier,4,3\n2026-01-09,Lyon,cahier,6,3\n2026-02-01,Paris,stylo,20,1.5\n2026-02-11,Nantes,gomme,30,0.8\n2026-02-20,Lyon,gomme,5,0.8\n';
const TABLE = [
  ['le chiffre d’affaires (quantite × prix) de chaque ville, comme {"Lyon": 37}', { Lyon: 37, Paris: 42, Nantes: 24 }],
  ['la quantité totale de chaque produit, comme {"stylo": 30}', { stylo: 30, cahier: 10, gomme: 35 }],
  ['le chiffre d’affaires (quantite × prix) de chaque mois, comme {"2026-01": 45}', { '2026-01': 45, '2026-02': 58 }],
  ['le nombre de lignes de chaque ville, comme {"Lyon": 3}', { Lyon: 3, Paris: 2, Nantes: 1 }],
  ['le prix de chaque produit, comme {"stylo": 1.5}', { stylo: 1.5, cahier: 3, gomme: 0.8 }],
];
const LOG = Array.from({ length: 400 }, (_, i) => `2026-03-${String(1 + (i % 28)).padStart(2, '0')} ${['INFO', 'INFO', 'WARN', 'ERROR', 'INFO', 'DEBUG', 'ERROR'][i % 7]} ${['api', 'web', 'base'][i % 3]} ${['délai dépassé', 'connexion', 'refus', 'lecture'][i % 4]}`).join('\n');
const lines = LOG.split('\n');
const LOGS = [
  ['le nombre de lignes ERROR', String(lines.filter((l) => l.includes(' ERROR ')).length)],
  ['le nombre de lignes WARN qui viennent de api', String(lines.filter((l) => l.includes(' WARN api ')).length)],
  ['le nombre de lignes du 2026-03-05', String(lines.filter((l) => l.startsWith('2026-03-05')).length)],
  ['le nombre de lignes ERROR qui contiennent « refus »', String(lines.filter((l) => l.includes(' ERROR ') && l.includes('refus')).length)],
  ['le nombre de lignes qui ne sont pas INFO', String(lines.filter((l) => !l.includes(' INFO ')).length)],
];
const CONFIG = [
  ['port', 'server.port'],
  ['host', 'server.host'],
  ['theme', 'ui.theme'],
  ['lang', 'ui.language'],
  ['level', 'log.level'],
];
const DOCS = ['npm install', 'npm test', 'npm run build', 'git clone https://exemple.fr/x.git', 'node index.js --port 8080'];
const BIG = (n) => Array.from({ length: 1500 }, (_, i) => (i === 900 + n * 7 ? `export const DELAI_MAX_${n} = 30;` : `export const c${i} = ${i};`)).join('\n');

const FAMILIES = [
  (v) => {
    const [name, code, seen, more] = BUGS[v];
    return { files: { 'package.json': pkg, [`${name}.js`]: code, [`${name}.test.js`]: test(`./${name}.js`, name, seen) }, prompt: `Un test échoue pour ${name}.js. Corrige la fonction, pas le test, et vérifie avec npm test.`, check: hidden(`${name}.js`, name, [...seen, ...more]) };
  },
  (v) => {
    const [name, spec, cases] = ADD[v];
    return { files: { 'package.json': pkg, 'texte.js': 'export const version = 1;\n' }, prompt: `Ajoute dans texte.js une fonction exportée ${spec}. Garde ce qui existe déjà.`, check: (d) => read(d, 'texte.js').includes('version = 1') && hidden('texte.js', name, cases)(d) };
  },
  (v) => {
    const [a, b] = RENAME[v];
    return {
      files: { 'package.json': pkg, 'lib/base.js': `export function ${a}(x) {\n  return x + 1;\n}\n`, 'lib/deux.js': `import { ${a} } from './base.js';\nexport const deux = () => ${a}(${a}(0));\n`, 'app.js': `import { ${a} } from './lib/base.js';\nimport { deux } from './lib/deux.js';\nexport const total = ${a}(1) + deux();\n`, 'notes.txt': `Ne pas modifier : ${a}\n` },
      prompt: `Renomme la fonction ${a} en ${b} partout dans le code (fichiers .js). Ne touche pas à notes.txt.`,
      check: (d) => ['lib/base.js', 'lib/deux.js', 'app.js'].every((f) => !new RegExp(`\\b${a}\\b`).test(read(d, f))) && read(d, 'notes.txt').includes(a) && node(d, `import { total } from './app.js'; import { ${b} } from './lib/base.js'; if (total !== 4 || ${b}(1) !== 2) process.exit(1);`),
    };
  },
  (v) => ({ files: { 'ventes.csv': CSV }, prompt: `Lis ventes.csv et écris dans resultat.json ${TABLE[v][0]}. Seulement l’objet JSON.`, check: (d) => { const r = json(d, 'resultat.json'); const w = TABLE[v][1]; return Boolean(r) && Object.keys(w).length === Object.keys(r).length && Object.entries(w).every(([k, n]) => Math.abs(Number(r[k]) - n) < 0.01); } }),
  (v) => ({ files: { 'journal.log': LOG }, prompt: `Dans journal.log, trouve ${LOGS[v][0]}. Écris seulement ce nombre dans reponse.txt.`, check: (d) => read(d, 'reponse.txt').trim() === LOGS[v][1] }),
  (v) => {
    const [from, to] = CONFIG[v];
    const [g, k] = to.split('.');
    const old = { port: 8080, host: 'a.fr', theme: 'clair', lang: 'fr', level: 'info' };
    const { [from]: value, ...rest } = old;
    return { files: { 'config.json': JSON.stringify(old, null, 2) }, prompt: `Dans config.json, déplace la clé "${from}" dans un objet "${g}", sous le nom "${k}". Ne change rien d’autre.`, check: (d) => { const c = json(d, 'config.json'); if (!c || c[g]?.[k] !== value || from in c) return false; const { [g]: _g, ...others } = c; return same(Object.entries(others).sort(), Object.entries(rest).sort()); } };
  },
  (v) => {
    const flag = ['nom', 'sortie', 'langue', 'taille', 'mode'][v];
    return {
      files: { 'package.json': pkg, 'cli.js': `const args = process.argv.slice(2);\nconst i = args.indexOf('--${flag}');\nconst valeur = args[i];\nconsole.log(valeur ?? 'défaut');\n` },
      prompt: `cli.js doit afficher la valeur qui suit --${flag} : « node cli.js --${flag} abc » doit afficher abc, « node cli.js » doit afficher défaut, et « node cli.js --${flag}=abc » doit aussi afficher abc.`,
      check: (d) => [[[`--${flag}`, 'abc'], 'abc'], [[], 'défaut'], [[`--${flag}=xyz`], 'xyz'], [['a', `--${flag}`, 'b'], 'b']].every(([a, w]) => spawnSync(process.execPath, ['cli.js', ...a], { cwd: d, encoding: 'utf-8' }).stdout.trim() === w),
    };
  },
  (v) => {
    const [name, a, b, w] = [['tva', 100, 20, 120], ['remise', 200, 10, 180], ['part', 50, 10, 5], ['double', 7, 2, 14], ['ecart', 9, 4, 5]][v];
    const what = { tva: 'le prix plus la taxe en pour cent', remise: 'le prix moins la remise en pour cent', part: 'le pourcentage de la valeur', double: 'le produit des deux', ecart: 'la différence, toujours positive' }[name];
    return { files: { 'package.json': pkg, 'outils/index.js': "export { un } from './un.js';\n", 'outils/un.js': 'export const un = () => 1;\n' }, prompt: `Crée outils/${name}.js avec une fonction ${name}(a, b) qui donne ${what} : ${name}(${a}, ${b}) = ${w}. Exporte-la aussi depuis outils/index.js.`, check: (d) => node(d, `import { ${name}, un } from './outils/index.js'; if (Math.abs(${name}(${a}, ${b}) - ${w}) > 1e-9 || un() !== 1 ${name === 'ecart' ? '|| ecart(4, 9) !== 5' : ''}) process.exit(1);`) };
  },
  (v) => ({ files: { 'package.json': pkg, 'constantes.js': BIG(v) }, prompt: `Dans constantes.js, passe DELAI_MAX_${v} à 45. Ne change rien d’autre.`, check: (d) => read(d, 'constantes.js').trimEnd() === BIG(v).replace(`DELAI_MAX_${v} = 30`, `DELAI_MAX_${v} = 45`) }),
  (v) => {
    const [unit, k] = [['mètres', 1000], ['grammes', 1000], ['minutes', 60], ['centimes', 100], ['millimètres', 10]][v];
    return { files: { 'package.json': pkg, 'mesure.js': `// Rend la valeur en ${unit}.\nexport const mesure = (x) => x * ${k};\n`, 'rapport.js': "import { mesure } from './mesure.js';\n// `limite` est dans la même unité que `x`.\nexport const depasse = (x, limite) => mesure(x) > limite;\n", 'rapport.test.js': test('./rapport.js', 'depasse', [['1, 2', false], ['3, 2', true]]) }, prompt: 'Le test de rapport.js échoue. mesure.js est juste et sert ailleurs : ne le modifie pas. Corrige rapport.js.', check: (d) => read(d, 'mesure.js').includes(`x * ${k};`) && hidden('rapport.js', 'depasse', [['1, 2', false], ['3, 2', true], ['2, 2', false]])(d) && node(d, `import { mesure } from './mesure.js'; if (mesure(2) !== ${2 * k}) process.exit(1);`) };
  },
  (v) => {
    const [n, m] = [[3, 5], [2, 7], [4, 6], [5, 9], [3, 8]][v];
    const files = { 'package.json': pkg, 'panier.js': `export function total(l) {\n  return l.reduce((s, a) => s + a.prix, 0);\n}\nexport function livraison(t) {\n  return t > ${m * 10} ? 0 : ${n};\n}\n`, 'panier.test.js': `import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { total, livraison } from './panier.js';\ntest('quantités', () => assert.equal(total([{ prix: ${n}, quantite: 2 }, { prix: 1, quantite: 3 }]), ${n * 2 + 3}));\ntest('gratuit dès ${m * 10}', () => assert.equal(livraison(${m * 10}), 0));\ntest('payant avant', () => assert.equal(livraison(${m * 10 - 1}), ${n}));\n` };
    return { files, prompt: 'Lance les tests, puis corrige panier.js jusqu’à ce qu’ils passent tous. Ne modifie pas les tests.', check: (d) => read(d, 'panier.test.js') === files['panier.test.js'] && node(d, `import { total, livraison } from './panier.js'; if (total([{prix:2,quantite:5}]) !== 10 || livraison(${m * 10}) !== 0 || livraison(1) !== ${n}) process.exit(1);`) };
  },
  (v) => ({ files: { 'package.json': pkg }, prompt: `Crée README.md avec un titre « # Projet », puis une section « ## Utilisation » qui contient un bloc de code bash (trois accents graves) avec la commande : ${DOCS[v]}`, check: (d) => { const t = read(d, 'README.md'); return /^# Projet\s*$/m.test(t) && /^## Utilisation\s*$/m.test(t) && new RegExp('```(?:bash|sh|shell)\\n\\$? ?' + DOCS[v].replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + '\\n```').test(t); } }),
];

/** In an order where the first 20 already touch every family. */
export const TASKS = [0, 1, 2, 3, 4].flatMap((v) => FAMILIES.map((f, i) => ({ id: `${i + 1}.${v + 1}`, ...f(v) })));
