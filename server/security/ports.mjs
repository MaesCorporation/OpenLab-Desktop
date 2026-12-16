// Ports that fetch() and Chromium refuse to connect to ("bad port", https://fetch.spec.whatwg.org/#port-blocking).
// The system can hand one out when asked for any free port: a server there would never be reachable.
const BLOCKED = new Set([1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080]);

export const isBlockedPort = (port) => port < 1024 || BLOCKED.has(port);

/**
 * Listens on a free port that clients accept.
 * @param {() => import('node:net').Server} create a new server each time
 * @returns {Promise<import('node:net').Server>}
 */
export async function listenOnFreePort(create, host = '127.0.0.1') {
  for (;;) {
    const server = create();
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, host, () => {
        server.off('error', reject);
        resolve();
      });
    });
    if (!isBlockedPort(server.address().port)) return server;
    await new Promise((resolve) => server.close(resolve));
  }
}
