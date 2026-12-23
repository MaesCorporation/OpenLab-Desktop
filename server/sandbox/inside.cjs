// First program of a box, on Linux and Windows: the box has no network at all, only a pipe that leads to the proxy of
// OpenLab. This opens a door for it on the box's own 127.0.0.1, then starts the real program.
// Usage: node inside.cjs <pipe or socket> <token> <program> [args…]
const net = require('node:net');
const { spawn } = require('node:child_process');

// Windows gives each box its own temporary folder, but does not make it.
try {
  require('node:fs').mkdirSync(require('node:os').tmpdir(), { recursive: true });
} catch {
  // the program will say it better
}

const [, , pipe, token, program, ...args] = process.argv;
const door = net.createServer((c) => {
  const out = net.connect(pipe);
  c.on('error', () => out.destroy());
  // end, not destroy: what the proxy answered just before closing must still arrive.
  out.on('error', () => c.end());
  c.pipe(out).pipe(c);
});
const start = (port) => {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  // The programs written in JavaScript are run by the same engine.
  if (program === process.execPath) env.ELECTRON_RUN_AS_NODE = '1';
  if (port) {
    const url = `http://box:${token}@127.0.0.1:${port}`;
    for (const k of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy']) env[k] = url;
    env.NODE_USE_ENV_PROXY = '1';
  }
  const child = spawn(program, args, { stdio: 'inherit', env, windowsHide: true });
  child.on('error', (e) => {
    process.stderr.write(`${e.message}\n`);
    process.exit(127);
  });
  child.on('exit', (code, signal) => process.exit(signal ? 137 : (code ?? 1)));
};
door.on('error', () => start(0));
door.listen(0, '127.0.0.1', () => start(door.address().port));
