// A model on this computer can take long to read a request before its first word, and long again in silence when it writes
// a whole file. Node gives up after five minutes of either: fine for a service, not for a slow computer. The user has Stop.
// Same way as OpenCode (pull request 71617) and Cline (issues 6549 and 13371), which had the same failure.

/** Where Node's own fetch finds what sends its requests: it is asked the same, without the two limits. */
const dispatcher = {
  dispatch: (options, handler) => globalThis[Symbol.for('undici.globalDispatcher.1')].dispatch({ ...options, headersTimeout: 0, bodyTimeout: 0 }, handler),
};

/** To add to the options of `fetch` for a model on this computer or its network. */
export const NO_HURRY = { dispatcher };
