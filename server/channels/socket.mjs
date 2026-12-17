// A connection OpenLab opens towards a messaging service and keeps open. No port is opened here.
import WebSocket from 'ws';

/** Opens, listens, and comes back after a cut, later each time it fails in a row. */
export class KeptSocket {
  /**
   * @param {object} p
   * @param {() => Promise<string>} p.url      address of the next connection
   * @param {(ws:WebSocket, data:object) => void} p.onMessage
   * @param {(ws:WebSocket) => void} [p.onOpen]
   * @param {(code:number) => string} [p.fatal]  reason to stop for good, or ''
   * @param {(error:string) => void} p.onState   '' when it works
   */
  constructor({ url, onMessage, onOpen = () => {}, fatal = () => '', onState, retryMs = 2000 }) {
    Object.assign(this, { url, onMessage, onOpen, fatal, onState, retryMs });
    this.ws = null;
    this.failures = 0;
    this.wanted = false;
  }
  get open() {
    return this.wanted;
  }
  start() {
    if (this.wanted) return;
    this.wanted = true;
    this._connect();
  }
  stop() {
    this.wanted = false;
    clearTimeout(this.timer);
    this.ws?.terminate();
    this.ws = null;
  }
  /** Closes this connection and opens another one. */
  renew() {
    this.ws?.close(4000);
  }
  /** The service answered: the next cut starts again from a short wait. */
  healthy() {
    this.failures = 0;
    this.onState('');
  }

  async _connect() {
    if (!this.wanted) return;
    let address;
    try {
      address = await this.url();
    } catch (err) {
      this.onState(err.message);
      if (err.permanent) {
        this.wanted = false;
        return;
      }
      return this._later(err.retryAfterMs);
    }
    if (!this.wanted) return;
    const ws = new WebSocket(address, { handshakeTimeout: 20_000, maxPayload: 8 * 1024 * 1024 });
    this.ws = ws;
    ws.on('open', () => this.onOpen(ws));
    ws.on('message', (raw) => {
      let data;
      try {
        data = JSON.parse(raw.toString());
      } catch {
        return;
      }
      try {
        this.onMessage(ws, data);
      } catch (err) {
        console.error('[OpenLab]', err.message);
      }
    });
    ws.on('error', () => {}); // followed by 'close'
    ws.on('close', (code) => {
      if (this.ws === ws) this.ws = null;
      if (!this.wanted) return;
      const why = this.fatal(code);
      if (why) {
        this.wanted = false;
        return this.onState(why);
      }
      this._later();
    });
  }

  _later(ms) {
    this.failures++;
    const wait = ms || Math.min(5 * 60_000, this.retryMs * 2 ** Math.min(this.failures - 1, 7)) * (0.8 + 0.4 * Math.random());
    this.timer = setTimeout(() => this._connect(), wait);
    this.timer.unref?.();
  }
}
