// Starts the application on this computer only. « npm start » runs this file: it needs Node, and nothing to install.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`Node 22.13+ (https://nodejs.org). Node ${process.versions.node}.`);
  process.exit(1);
}
if (fs.existsSync(path.join(root, '.env'))) process.loadEnvFile(path.join(root, '.env'));
const { openApp } = await import('./app.mjs');
const { words } = await import('../shared/words.mjs');

const app = openApp({ data: path.resolve(root, process.env.APP_DATA || 'data') });
const wanted = Number(process.env.PORT) || 4300;
const listen = (port) =>
  new Promise((resolve, reject) => {
    app.server.once('error', reject);
    // 127.0.0.1 and nothing else: no other computer can reach it.
    app.server.listen(port, '127.0.0.1', () => (app.server.off('error', reject), resolve(app.server.address().port)));
  });
let port = 0;
for (let i = 0; !port; i++)
  port = await listen(wanted + i).catch((err) => {
    if (err.code !== 'EADDRINUSE' || i >= 20) throw err;
    return 0;
  });
console.log(`${words.started} http://127.0.0.1:${port}\n${words.toStop}`);
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    app.close();
    process.exit(0);
  });
