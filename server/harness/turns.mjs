// What was really exchanged for each question: the question as it was sent, the calls, and what the tools answered.
// Two uses. The next question is sent with exactly the same beginning, which the provider then does not charge again.
// And after a crash, a turn goes on from there, without doing twice what was done (server/ai/router.mjs, `resume`).
import { tokensNeeded } from '../ai/attachments.mjs';
import { tr } from '../i18n.mjs';

const BROKEN = () => tr('Interrompu : résultat inconnu. Vérifie avant de recommencer.', 'Interrupted: result not known. Check before doing it again.');

/** A picture is never kept twice, and every call has its answer: providers refuse a conversation with a hole in it. */
export function closed(rounds) {
  const out = [];
  const open = new Map();
  const close = () => {
    for (const [id, name] of open) out.push({ role: 'tool', tool_call_id: id, name, content: BROKEN() });
    open.clear();
  };
  for (const { images: _images, ...m } of rounds) {
    if (m.role !== 'tool') close();
    if (m.role === 'tool' && !open.delete(m.tool_call_id)) continue;
    out.push(m);
    for (const tc of m.tool_calls || []) open.set(tc.id, tc.function.name);
  }
  close();
  return out;
}

export class Turns {
  /** @param {{db:object, hide?:(text:string)=>string}} p `hide`: takes the keys of the user out of what is written */
  constructor({ db, hide = (t) => t }) {
    this.sql = db.db;
    this.hide = hide;
  }

  save(id, conversationId, { state, sent = '', rounds = [], snapshot = null }) {
    this.sql
      .prepare(
        `INSERT INTO harness_turns (id, conversation_id, state, sent, rounds_json, snapshot_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET state = excluded.state, sent = excluded.sent, rounds_json = excluded.rounds_json, snapshot_json = excluded.snapshot_json, updated_at = excluded.updated_at`
      )
      .run(id, conversationId, state, this.hide(sent), this.hide(JSON.stringify(rounds.map(({ images: _images, ...m }) => m))), snapshot ? this.hide(JSON.stringify(snapshot)) : '', new Date().toISOString());
  }

  get(id) {
    const row = this.sql.prepare('SELECT * FROM harness_turns WHERE id = ?').get(id);
    return row && { ...row, rounds: JSON.parse(row.rounds_json || '[]'), snapshot: row.snapshot_json ? JSON.parse(row.snapshot_json) : null };
  }

  /** Left running by a program that stopped: they are not running any more. */
  interrupted() {
    this.sql.prepare("UPDATE harness_turns SET state = 'stopped' WHERE state = 'running'").run();
  }

  /**
   * The conversation as it was sent, instead of its texts alone. When it no longer fits, the steps of all the turns so
   * far go away at once, and stay away: many small cuts would each cost a whole reading.
   * @param {{messages:object[], ids:string[], maxTokens:number, from?:string, extra?:number}} p
   *   `messages`: ready to be sent, `ids`: of the same messages in the database, `from`: the last cut, by the id of a message
   * @returns {{messages:object[], cut:string}} `cut`: to give back as `from` next time
   */
  expand({ messages, ids, maxTokens, from = '', extra = 0 }) {
    const start = from ? ids.indexOf(from) + 1 : 0;
    const build = (first) => {
      let before = null; // the rounds of the question just before
      return messages.flatMap((m, i) => {
        // Written while the model worked: it is in the rounds already, where it was read.
        if (m.role === 'user' && m.content && before?.some((r) => r.role === 'user' && String(r.content).includes(m.content))) return [];
        // The last one is the question being asked: its turn is only starting.
        const turn = m.role === 'user' && i >= first && i < messages.length - 1 ? this.get(ids[i]) : null;
        before = turn?.rounds || null;
        return turn ? [{ ...m, content: turn.sent || m.content }, ...closed(turn.rounds)] : [m];
      });
    };
    const whole = build(start);
    if (tokensNeeded(whole, '', []) + extra <= maxTokens) return { messages: whole, cut: from };
    return { messages, cut: ids[messages.length - 2] || from };
  }

  forget(ids) {
    const del = this.sql.prepare('DELETE FROM harness_turns WHERE id = ?');
    for (const id of ids) del.run(id);
  }
}
