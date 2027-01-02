// The studies of the versions before 1.3 (« Études », and the measured studies of the projects) can no longer be run. What
// they hold stays where it is, and can be read: each one that had no report in the Library gets one there, once.
import { tr } from '../i18n.mjs';
import { checkAnswer } from '../verify/numbers.mjs';

// Never edit a released migration: append a new one.
export const RESEARCH_MIGRATIONS = [
  {
    version: 26,
    name: 'research',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS research (
          id TEXT PRIMARY KEY,
          project_id TEXT DEFAULT '',
          parent_id TEXT DEFAULT '',
          title TEXT NOT NULL,
          question TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'draft',
          awaiting TEXT DEFAULT '',
          level TEXT DEFAULT 'balanced',
          orchestrator TEXT DEFAULT 'rules',
          orchestrator_model TEXT DEFAULT '',
          team_json TEXT NOT NULL DEFAULT '[]',
          use_json TEXT NOT NULL DEFAULT '{}',
          steps_json TEXT NOT NULL DEFAULT '[]',
          report_json TEXT NOT NULL DEFAULT '{}',
          artifact_id TEXT DEFAULT '',
          cap_usd REAL DEFAULT 0,
          max_minutes INTEGER DEFAULT 0,
          spent_usd REAL DEFAULT 0,
          cost_unknown INTEGER DEFAULT 0,
          elapsed_ms INTEGER DEFAULT 0,
          note TEXT DEFAULT '',
          created_at TEXT NOT NULL,
          started_at TEXT DEFAULT '',
          finished_at TEXT DEFAULT '',
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS research_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          study_id TEXT NOT NULL,
          at TEXT NOT NULL,
          kind TEXT NOT NULL,
          author TEXT DEFAULT '',
          target TEXT DEFAULT '',
          body TEXT DEFAULT '',
          data_json TEXT DEFAULT '{}',
          FOREIGN KEY (study_id) REFERENCES research(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS research_sources (
          study_id TEXT NOT NULL,
          n INTEGER NOT NULL,
          kind TEXT NOT NULL,
          title TEXT NOT NULL,
          url TEXT DEFAULT '',
          snippet TEXT DEFAULT '',
          content TEXT DEFAULT '',
          found_by TEXT DEFAULT '',
          status TEXT DEFAULT 'added',
          at TEXT NOT NULL,
          PRIMARY KEY (study_id, n),
          FOREIGN KEY (study_id) REFERENCES research(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS research_files (
          study_id TEXT NOT NULL,
          name TEXT NOT NULL,
          author TEXT DEFAULT '',
          content TEXT NOT NULL,
          at TEXT NOT NULL,
          PRIMARY KEY (study_id, name),
          FOREIGN KEY (study_id) REFERENCES research(id) ON DELETE CASCADE
        );
        CREATE TABLE IF NOT EXISTS research_teams (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          team_json TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_research_events ON research_events(study_id, id);
        CREATE INDEX IF NOT EXISTS idx_research_project ON research(project_id);
      `);
    },
  },
];

const json = (s, fallback) => {
  try {
    return JSON.parse(s) ?? fallback;
  } catch {
    return fallback;
  }
};
const CITE = /\[\s*(?:S\s*)?\d+(?:\s*[,;]\s*(?:S\s*)?\d+)*\s*\]/gi;

/** A study led by a team: its parts when they were written, else the notes of its members. */
function teamReport(sql, r) {
  const sources = sql.prepare('SELECT n, title, url FROM research_sources WHERE study_id = ? ORDER BY n').all(r.id);
  const url = new Map(sources.map((s) => [s.n, s.url]));
  const cited = (body) => String(body).replace(CITE, (c) => c.match(/\d+/g).map((n) => (url.get(Number(n)) ? `[[${n}]](${url.get(Number(n))})` : `[${n}]`)).join(' '));
  const parts = (json(r.report_json, {}).sections || []).filter((x) => x.body);
  const team = new Map(json(r.team_json, []).map((m) => [m.key, m.name]));
  const notes = parts.length ? [] : sql.prepare("SELECT author, body FROM research_events WHERE study_id = ? AND kind IN ('note', 'answer', 'disagreement', 'user') AND body != '' ORDER BY id").all(r.id);
  if (!parts.length && !notes.length && !sources.length) return '';
  return [
    ...parts.map((x) => `## ${x.title}\n\n${cited(x.body)}`),
    ...(notes.length ? [`## ${tr('Notes prises', 'Notes taken')}`, ...notes.map((n) => `**${team.get(n.author) || tr('Vous', 'You')}**\n\n${cited(n.body)}`)] : []),
    ...(sources.length ? [`## Sources\n\n${sources.map((s) => `- [${s.n}] ${s.url ? `[${s.title.replace(/[[\]]/g, '')}](${s.url})` : s.title}`).join('\n')}`] : []),
  ].join('\n\n');
}

/**
 * A measured study: its question, its rules, and every answer with its mark.
 * @param {{frozen_at?:string, frozen_hash?:string}} r
 * @param {object} d its definition
 * @param {{model:string, case_id:string, turn:number, answer:string, error:string, rating:string}[]} results
 */
export function measuredReport(r, d, results) {
  const cases = Array.isArray(d.cases) ? d.cases : [];
  if (!cases.length && !d.question) return '';
  const mark = (c, x) => {
    const ok = x.error ? null : checkAnswer(c, x.answer);
    if (x.error) return tr('erreur', 'error');
    if (ok !== null) return ok ? tr('juste', 'right') : tr('fausse', 'wrong');
    return { good: tr('avis : bonne', 'opinion: good'), bad: tr('avis : mauvaise', 'opinion: bad') }[x.rating] || tr('sans avis', 'no opinion');
  };
  const rate = (model) => {
    const all = cases.filter((c) => c.check !== 'human').flatMap((c) => results.filter((x) => x.model === model && x.case_id === c.id && !x.error).map((x) => checkAnswer(c, x.answer)));
    return `${all.filter(Boolean).length}/${all.length}`;
  };
  return [
    d.protocol,
    (d.models || []).map((m) => `- ${m} : ${rate(m)} ${tr('réponses justes', 'right answers')}`).join('\n'),
    r.frozen_hash && `${tr('Protocole figé le', 'Protocol frozen on')} ${r.frozen_at}, SHA-256 \`${r.frozen_hash}\``,
    ...cases.flatMap((c, i) => [
      `## ${i + 1}. ${String(c.prompt).replace(/\s+/g, ' ')}`,
      c.check !== 'human' && `${tr('Attendu', 'Expected')} : ${c.expected}`,
      ...results.filter((x) => x.case_id === c.id).map((x) => `**${x.model}**, ${tr('passage', 'turn')} ${x.turn} : ${mark(c, x)}\n\n${String(x.error || x.answer).replace(/^/gm, '> ')}`),
    ]),
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** The page of an old study. */
export const titled = (title, question, body) => `# ${title}\n\n${question.trim() ? `*${question.trim().replace(/\s+/g, ' ')}*\n\n` : ''}${body}\n`;

/** Once: a report that is then deleted by the user does not come back. Nothing is taken out of the old tables. */
export function keepOldStudies(db) {
  if (db.getSetting('oldStudiesKept')) return 0;
  const sql = db.db;
  let kept = 0;
  const put = (r, question, body) => {
    if (!body) return;
    db.upsertArtifact({ id: `old-study-${r.id}`, conversation_id: '', project_id: r.project_id || null, title: r.title, type: 'markdown', content: titled(r.title, question, body) });
    kept++;
  };
  const answers = sql.prepare('SELECT model, case_id, turn, answer, error, rating FROM study_results WHERE study_id = ? ORDER BY model, turn');
  const there = sql.prepare('SELECT 1 FROM artifacts WHERE id = ?');
  db.tx(() => {
    for (const r of sql.prepare('SELECT * FROM research').all()) if (!r.artifact_id || !there.get(r.artifact_id)) put(r, r.question, teamReport(sql, r));
    for (const r of sql.prepare('SELECT * FROM studies').all()) {
      const d = json(r.definition_json, {});
      put(r, String(d.question || ''), measuredReport(r, d, answers.all(r.id)));
    }
  });
  db.setSetting('oldStudiesKept', true);
  return kept;
}
