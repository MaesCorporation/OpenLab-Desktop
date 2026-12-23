// A real screen without the packaged application: Chrome or Edge, hidden, that shows an artifact in the frame of OpenLab, as
// the application does, and gives back what the trial of the frame says of it (server/artifact/probe.mjs).
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
import { listenOnFreePort } from '../../server/security/ports.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Runs in the page: what ArtifactFrame does (src/components/ArtifactFrame.tsx), with a trial at the end. */
async function show({ kind, code, width, height }) {
  document.body.replaceChildren();
  document.body.style.margin = '0';
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.style.cssText = `border:0;width:${width}px;height:${height}px`;
  const errors = [];
  const out = await new Promise((resolve) => {
    const end = setTimeout(() => resolve(null), 45_000);
    window.onmessage = (e) => {
      const d = e.data || {};
      if (e.source !== frame.contentWindow || d.source !== 'openlab-artifact') return;
      if (d.type === 'ready') frame.contentWindow.postMessage({ type: 'openlab:render', kind, code, probe: true }, '*');
      if (d.type === 'error') errors.push(d.message);
      if (d.type === 'rendered') {
        if (!d.ok) errors.push('nothing on the screen');
        frame.contentWindow.postMessage({ type: 'openlab:try', id: 'x' }, '*');
      }
      if (d.type === 'tried') {
        clearTimeout(end);
        resolve(d.report);
      }
    };
    frame.src = '/artifact-frame';
    document.body.append(frame);
  });
  return {
    ...(out || { screens: [], words: [], dead: [], wide: [], clicks: 0, buttons: 0 }),
    errors: [...new Set([...errors, ...(out?.errors || []), ...(out ? [] : ['no answer from the page'])])],
  };
}

/**
 * @param {string} binary  the path of Chrome or Edge
 * @param {string} base  the address of the server of OpenLab
 */
export async function openScreen(binary, base) {
  const holder = await listenOnFreePort(() => http.createServer());
  const { port } = holder.address();
  await new Promise((r) => holder.close(r));
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'openlab-screen-'));
  // Any page of the same server that has no policy of its own can hold the frame.
  const args = [
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    `${base}/vendor/react.production.min.js`,
  ];
  const proc = spawn(binary, args, { stdio: 'ignore' });
  let page;
  for (let i = 0; i < 100 && !page; i++) {
    await sleep(150);
    page = await fetch(`http://127.0.0.1:${port}/json`)
      .then((r) => r.json())
      .then((l) => l.find((t) => t.type === 'page' && t.url.startsWith(base)))
      .catch(() => null);
  }
  if (!page) throw new Error('the browser did not open');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));
  const waiting = new Map();
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    waiting.get(m.id)?.(m);
    waiting.delete(m.id);
  });
  let seq = 0;
  const send = (method, params = {}) => new Promise((r) => (waiting.set(++seq, r), ws.send(JSON.stringify({ id: seq, method, params }))));
  // The page can still be on its way: its first context goes away with it.
  for (let i = 0, still = 0; i < 100 && still < 3; i++) {
    await sleep(150);
    const r = await send('Runtime.evaluate', {
      expression: 'document.readyState === "complete" && location.pathname.startsWith("/vendor/")',
      returnByValue: true,
    });
    still = r.result?.result?.value ? still + 1 : 0;
  }
  return {
    /** @returns {Promise<{errors:string[], screens:string[], words:string[], dead:string[], wide:{screen:string, by:number}[], clicks:number, buttons:number}>} */
    async tryArtifact({ kind, code, width = 390, height = 780 }) {
      const r = await send('Runtime.evaluate', {
        expression: `(${show})(${JSON.stringify({ kind, code, width, height })})`,
        awaitPromise: true,
        returnByValue: true,
      });
      if (r.error) throw new Error(r.error.message);
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'the page failed');
      return r.result.result.value;
    },
    async shot(file, { width = 390, height = 780 } = {}) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      const r = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(file, Buffer.from(r.result.data, 'base64'));
    },
    async close() {
      await Promise.race([send('Browser.close'), sleep(2000)]);
      ws.close();
      proc.kill();
      await sleep(500);
      await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }).catch(() => {});
    },
  };
}
