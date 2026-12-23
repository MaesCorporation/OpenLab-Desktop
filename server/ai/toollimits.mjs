// The limits its user gave an agent for its tools: how long one may take, how many tries, several readings at once.
import { tr } from '../i18n.mjs';

const wait = (ms, signal) =>
  new Promise((done) => {
    const t = setTimeout(done, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), done()), { once: true });
  });

/**
 * @param {(signal:AbortSignal|undefined) => Promise<any>} work
 * @param {{seconds?:number, tries?:number, reads?:boolean, signal?:AbortSignal, onTry?:(n:number) => void}} p
 *   `reads`: it changes nothing, so it can be done again. An action is never done twice.
 */
export async function withLimits(work, { seconds = 0, tries = 1, reads = false, signal, onTry = () => {} } = {}) {
  const most = reads ? Math.max(1, tries) : 1;
  for (let n = 1; ; n++) {
    onTry(n);
    try {
      return await once(work, seconds, reads, signal);
    } catch (err) {
      // Refused, or stopped by the user: trying again would change nothing.
      if (n >= most || signal?.aborted || err.code === 'blocked' || err.toolOutput?.code === 'blocked') throw err;
      await wait(400 * n, signal);
      if (signal?.aborted) throw err;
    }
  }
}

async function once(work, seconds, reads, signal) {
  if (!(seconds > 0)) return work(signal);
  const late = new AbortController();
  let timer;
  const said = () =>
    Object.assign(
      new Error(
        reads
          ? tr(
              `Arrêté après ${seconds} s : c’est la limite de cet agent pour un outil.`,
              `Stopped after ${seconds} s: this is the limit of this agent for one tool.`
            )
          : tr(
              `Arrêté après ${seconds} s : c’est la limite de cet agent pour un outil. L’action a peut-être eu lieu : vérifie avant de recommencer, et dis-le.`,
              `Stopped after ${seconds} s: this is the limit of this agent for one tool. The action may have happened: check before doing it again, and say so.`
            )
      ),
      { code: 'slow' }
    );
  try {
    return await Promise.race([
      work(signal ? AbortSignal.any([signal, late.signal]) : late.signal),
      new Promise((_, no) => {
        timer = setTimeout(() => {
          no(said());
          late.abort();
        }, seconds * 1000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
