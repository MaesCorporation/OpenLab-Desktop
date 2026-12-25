// Markdown files brought from the computer, one by one or a whole folder: which ones are read, and which file of the agent
// each one looks like. Nothing is taken here: the page shows what would change first.

export interface Brought {
  /** Its place in the folder that was given, or its name. */
  path: string;
  text: string;
}
export interface Target {
  key: string;
  name: string;
  /** The specialist or the skill it belongs to. */
  of?: string;
}

const MAX_BYTES = 256 * 1024;
const MAX_FILES = 40;
const READABLE = /\.(md|markdown|txt)$/i;
/** Folders of tools and of versions: never what an agent is made of. */
const NOISE = /(^|\/)(node_modules|\.git|\.cache|dist|build)\//i;

const flat = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
const parts = (path: string) => path.split(/[\\/]+/).filter(Boolean);

/** The file of the agent a name stands for. '' when none does: the user chooses. */
export function targetOf(path: string, targets: Target[]): string {
  const all = parts(path);
  const name = flat(all.at(-1) || '').replace(READABLE, '');
  const dirs = all.slice(0, -1).map(flat);
  const kind = { agents: 'agent', profile: 'user', profil: 'user', goal: 'goals', memories: 'memory', test: 'tests', tool: 'tools' }[name] || name;
  const near = targets.filter((t) => flat(t.name).replace(READABLE, '') === kind);
  const owned = near.find((t) => t.of && dirs.includes(flat(t.of)));
  if (owned) return owned.key;
  // In the folder of someone this agent does not have: not guessed.
  if (dirs.some((d) => /^(sous-agents|sub-agents|helpers|skills)$/.test(d))) return '';
  return near.find((t) => !t.of)?.key || '';
}

async function inside(entry: any, base: string, out: { path: string; file: File }[]): Promise<void> {
  if (out.length > 2000) return;
  if (entry.isFile) {
    const file = await new Promise<File>((ok, no) => entry.file(ok, no));
    out.push({ path: `${base}${entry.name}`, file });
  } else if (entry.isDirectory) {
    const reader = entry.createReader();
    // The browser gives a folder by pieces.
    for (;;) {
      const some: any[] = await new Promise((ok, no) => reader.readEntries(ok, no));
      if (!some.length) break;
      for (const e of some) await inside(e, `${base}${entry.name}/`, out);
    }
  }
}

/** What was dropped on the page: files, folders, or both. */
export async function dropped(data: DataTransfer): Promise<{ path: string; file: File }[]> {
  const entries = [...data.items].map((i) => (i.kind === 'file' ? (i as any).webkitGetAsEntry?.() : null)).filter(Boolean);
  if (!entries.length) return [...data.files].map((file) => ({ path: file.name, file }));
  const out: { path: string; file: File }[] = [];
  for (const e of entries) await inside(e, '', out);
  return out;
}

/** Those that can be read, and how many were left. */
export async function readable(list: { path: string; file: File }[]): Promise<{ files: Brought[]; left: { path: string; why: 'kind' | 'size' | 'many' }[] }> {
  const files: Brought[] = [];
  const left: { path: string; why: 'kind' | 'size' | 'many' }[] = [];
  for (const { path, file } of [...list].sort((a, b) => a.path.localeCompare(b.path))) {
    if (NOISE.test(`/${path}`)) continue;
    if (!READABLE.test(path)) left.push({ path, why: 'kind' });
    else if (file.size > MAX_BYTES) left.push({ path, why: 'size' });
    else if (files.length >= MAX_FILES) left.push({ path, why: 'many' });
    else files.push({ path, text: (await file.text()).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') });
  }
  return { files, left };
}
