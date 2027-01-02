// A tool may work for hours, and nothing tells from outside a long work from one that is stuck. So nothing is cut: after a
// few minutes the user sees what is waited for, and whether it still answers, and can let go of that one alone.
import crypto from 'node:crypto';
import { tr } from '../i18n.mjs';

const QUIET = 5 * 60_000;

export class Waits {
  /** @param {{tell:(conversationId:string, calls:object[])=>void, alive?:(name:string)=>Promise<boolean|null>, quietMs?:number}} deps */
  constructor({ tell, alive = async () => null, quietMs = QUIET }) {
    Object.assign(this, { tell, alive, quietMs });
    this.calls = new Map(); // id -> { conversationId, name, since, answers, shown, gone }
  }

  /** What takes long, as the window shows it. */
  of(conversationId) {
    return [...this.calls].filter(([, c]) => c.shown && c.conversationId === conversationId).map(([id, { name, since, answers }]) => ({ id, conversationId, name, lasted: Date.now() - since, answers }));
  }

  /** @param {(signal:AbortSignal)=>Promise<any>} work */
  async run({ conversationId, name, signal }, work) {
    const id = crypto.randomUUID();
    const gone = new AbortController();
    const call = { conversationId, name, since: Date.now(), answers: null, shown: false, gone };
    this.calls.set(id, call);
    const look = setInterval(async () => {
      const answers = await this.alive(name).catch(() => false);
      if (!this.calls.has(id)) return;
      Object.assign(call, { shown: true, answers });
      this.tell(conversationId, this.of(conversationId));
    }, this.quietMs);
    look.unref?.();
    // Stop: the tool gets a moment to end its own way, then nobody waits for it any more.
    let over;
    try {
      return await Promise.race([
        work(signal ? AbortSignal.any([signal, gone.signal]) : gone.signal),
        new Promise((_, no) =>
          gone.signal.addEventListener('abort', () =>
            no(new Error(tr('L’utilisateur n’a pas voulu attendre cet outil plus longtemps. Son résultat n’est pas connu : continue autrement, ou dis ce qui manque.', 'The user did not want to wait for this tool any longer. Its result is not known: go on another way, or say what is missing.')))
          )
        ),
        new Promise((_, no) => signal?.addEventListener('abort', () => (over = setTimeout(() => no(new Error('AbortError')), 2000)), { once: true })),
      ]);
    } finally {
      clearInterval(look);
      clearTimeout(over);
      this.calls.delete(id);
      if (call.shown) this.tell(conversationId, this.of(conversationId));
    }
  }

  /** The user lets go of one call: the answer goes on without it. */
  skip(conversationId, id) {
    const call = this.calls.get(id);
    if (call?.conversationId !== conversationId) return false;
    call.gone.abort();
    return true;
  }
}
