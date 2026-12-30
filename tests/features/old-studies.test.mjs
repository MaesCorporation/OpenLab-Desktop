// The studies of the versions before 1.3: they cannot be run any more, and nothing of them is lost.
import { afterEach, expect, it, vi } from 'vitest';
import { LocalDB } from '../../server/db.mjs';
import { keepOldStudies } from '../../server/storage/old-studies.mjs';
import { tempDir } from '../security/helpers.mjs';

const open = [];
afterEach(() => {
  for (const db of open.splice(0)) db.db.close();
  vi.restoreAllMocks();
});
const NOW = '2026-11-02T10:00:00.000Z';
function old() {
  const db = new LocalDB(tempDir());
  open.push(db);
  const sql = db.db;
  sql.prepare('INSERT INTO projects (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)').run('p1', 'Labo', NOW, NOW);
  const study = (id, more = {}) =>
    sql
      .prepare('INSERT INTO research (id, project_id, title, question, status, team_json, report_json, artifact_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, 'p1', `Étude ${id}`, 'Où en sont les prix ?', 'paused', JSON.stringify([{ key: 'a', name: 'Analyste' }]), JSON.stringify(more.report || {}), more.artifact || '', NOW, NOW);
  return { db, sql, study };
}

it('each one gets a page in the Library, once, and its rows stay', () => {
  const { db, sql, study } = old();
  study('ecrite', { report: { sections: [{ key: 'brief', title: 'En bref', body: 'Les prix montent de 4 % [S1].' }] } });
  study('coupee');
  study('vide');
  db.upsertArtifact({ id: 'deja', conversation_id: '', title: 'Rapport', type: 'html', content: '<p>x</p>' });
  study('faite', { artifact: 'deja', report: { sections: [{ key: 'brief', title: 'En bref', body: 'Déjà là.' }] } });
  for (const id of ['ecrite', 'coupee']) sql.prepare("INSERT INTO research_sources (study_id, n, kind, title, url, at) VALUES (?, 1, 'web', 'INSEE', 'https://insee.exemple/prix', ?)").run(id, NOW);
  sql.prepare("INSERT INTO research_events (study_id, at, kind, author, body) VALUES ('coupee', ?, 'note', 'a', 'Le loyer moyen est de 900 euros [S1].')").run(NOW);
  const def = { question: 'Le modèle connaît-il les capitales ?', protocol: 'Une fois.', models: ['m'], turns: 1, cases: [{ id: 'q0', prompt: 'Capitale de la France ?', check: 'contains', expected: 'Paris' }] };
  sql.prepare("INSERT INTO studies (id, project_id, title, definition_json, status, created_at, updated_at) VALUES ('s1', 'p1', 'Capitales', ?, 'done', ?, ?)").run(JSON.stringify(def), NOW, NOW);
  sql.prepare("INSERT INTO study_results (id, study_id, model, case_id, turn, at, answer) VALUES ('r1', 's1', 'm', 'q0', 1, ?, 'C’est Paris.')").run(NOW);

  expect(keepOldStudies(db)).toBe(3);
  const page = (id) => db.getArtifact(`old-study-${id}`);
  const read = (id) => page(id).versions.at(-1).content;
  expect(read('ecrite')).toContain('## En bref\n\nLes prix montent de 4 % [[1]](https://insee.exemple/prix).');
  expect(read('coupee')).toContain('**Analyste**\n\nLe loyer moyen est de 900 euros [[1]](https://insee.exemple/prix).');
  expect(read('s1')).toContain('- m : 1/1 réponses justes');
  expect(read('s1')).toContain('> C’est Paris.');
  expect(page('s1').project_id).toBe('p1');
  expect(page('vide')).toBeFalsy();
  expect(page('faite')).toBeFalsy();

  // Deleted by the user: it does not come back.
  db.deleteArtifact('old-study-s1');
  expect(keepOldStudies(db)).toBe(0);
  expect(page('s1')).toBeFalsy();
  expect(sql.prepare('SELECT COUNT(*) AS n FROM research').get().n).toBe(4);
  expect(sql.prepare('SELECT COUNT(*) AS n FROM study_results').get().n).toBe(1);
});
