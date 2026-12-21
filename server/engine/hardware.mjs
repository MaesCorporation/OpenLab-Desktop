// What this computer can run: memory, processor, graphics card and free disk space. Everything is read on the
// computer and stays there. A graphics memory that cannot be read reliably is said to be unknown, never guessed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

const GB = 1024 ** 3;
const DISPLAY_CLASS = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}';
/** Chips drawn into the processor: they borrow the computer's memory, whatever size they announce. */
const INTEGRATED =
  /intel.*(uhd|iris|hd graphics|graphics family|arc\(tm\) (graphics|\d{3}[tv]))|amd radeon\(tm\)( \d{3}m)?( graphics)?$|radeon \d{3}m( graphics)?$|qualcomm|adreno|basic (display|render)|virtual|remote|parsec|citrix|vmware|hyper-v/i;

const run = (cmd, args) =>
  new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: 4000, maxBuffer: 4 * 1024 * 1024 }, (err, out) => resolve(err ? null : String(out)));
  });

const biggest = (list) => list.filter((g) => g.vram > 0).sort((a, b) => b.vram - a.vram)[0] || null;

/** NVIDIA cards, on every system: the driver's own tool gives the exact memory. */
async function nvidia(exec) {
  const out = await exec('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits']);
  return (out || '')
    .split('\n')
    .map((l) => l.split(',').map((x) => x.trim()))
    .filter((c) => c.length === 2 && Number(c[1]) > 0)
    .map(([name, mib]) => ({ name, vram: Number(mib) * 1024 ** 2 }));
}

/** Windows: what each display driver wrote in the registry (64-bit size, unlike the usual 4 GB-capped one). */
async function windowsCards(exec) {
  const [sizes, names] = await Promise.all([
    exec('reg', ['query', DISPLAY_CLASS, '/s', '/v', 'HardwareInformation.qwMemorySize']),
    exec('reg', ['query', DISPLAY_CLASS, '/s', '/v', 'DriverDesc']),
  ]);
  const read = (out, re) => {
    const map = new Map();
    let key = '';
    for (const line of (out || '').split(/\r?\n/)) {
      if (line.startsWith('HKEY_')) key = line.trim();
      const m = re.exec(line);
      if (m && /\\\d{4}$/.test(key)) map.set(key, m[1].trim());
    }
    return map;
  };
  const size = read(sizes, /REG_QWORD\s+(0x[0-9a-f]+)/i);
  const name = read(names, /DriverDesc\s+REG_SZ\s+(.+)$/i);
  return [...name].map(([key, n]) => ({ name: n, vram: Number(size.get(key) || 0) }));
}

/** Linux: the amdgpu driver tells its memory; other cards are named, without a size. */
function linuxCards(root) {
  let cards = [];
  try {
    cards = fs.readdirSync(root).filter((n) => /^card\d+$/.test(n));
  } catch {
    return [];
  }
  const read = (card, file) => {
    try {
      return fs.readFileSync(path.join(root, card, 'device', file), 'utf-8').trim();
    } catch {
      return '';
    }
  };
  return cards.map((c) => {
    const vendor = read(c, 'vendor');
    return { name: { '0x1002': 'AMD', '0x8086': 'Intel', '0x10de': 'NVIDIA' }[vendor] || '', vram: Number(read(c, 'mem_info_vram_total')) || 0 };
  });
}

/**
 * @returns {Promise<{os:string, arch:string, cpu:string, cores:number, ramTotal:number, ramFree:number,
 *   gpu:{kind:'dedicated'|'unified'|'none'|'unknown', name:string, vram:number}}>}
 *   `vram` is 0 unless `kind` is 'dedicated'.
 */
export async function detectHardware({
  platform = process.platform,
  arch = process.arch,
  totalmem = os.totalmem(),
  freemem = os.freemem(),
  cpus = os.cpus(),
  exec = run,
  drm = '/sys/class/drm',
} = {}) {
  const base = { os: platform, arch, cpu: (cpus[0]?.model || '').replace(/\s+/g, ' ').trim(), cores: cpus.length, ramTotal: totalmem, ramFree: freemem };
  const gpu = (kind, g) => ({ ...base, gpu: { kind, name: g?.name || '', vram: kind === 'dedicated' ? g.vram : 0 } });
  try {
    if (platform === 'darwin') return gpu(arch === 'arm64' ? 'unified' : 'unknown');
    const card = biggest(await nvidia(exec));
    if (card) return gpu('dedicated', card);
    const all = platform === 'win32' ? await windowsCards(exec) : linuxCards(drm);
    const own = all.filter((g) => !INTEGRATED.test(g.name));
    // Under 3 GB, it is the share a processor's own chip reserves, or a card too small to matter.
    const best = biggest(own.filter((g) => g.vram >= 3 * GB));
    if (best) return gpu('dedicated', best);
    if (!all.length) return gpu(platform === 'linux' ? 'none' : 'unknown');
    // A real card whose memory is not readable: said, not guessed.
    if (own.some((g) => !g.vram))
      return gpu(
        'unknown',
        own.find((g) => !g.vram)
      );
    return gpu('none', all[0]);
  } catch {
    return gpu('unknown');
  }
}
