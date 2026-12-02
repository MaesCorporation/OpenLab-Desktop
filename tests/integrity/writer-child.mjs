// Child process for the crash test: writes messages forever and prints the
// number of committed messages after each commit. The parent kills it with
// SIGKILL at random moments.
import { LocalDB } from '../../server/db.mjs';

const dataDir = process.argv[2];
const db = new LocalDB(dataDir);
let conv = db.listConversations(1)[0];
if (!conv) conv = db.createConversation({ title: 'crash-test' });
let n = db.db.prepare('SELECT count(*) AS n FROM messages').get().n;
const filler = 'x'.repeat(2000);
for (;;) {
  db.addMessage({ conversation_id: conv.id, role: 'user', content: `message ${n} ${filler}` });
  n++;
  process.stdout.write(`${n}\n`);
}
