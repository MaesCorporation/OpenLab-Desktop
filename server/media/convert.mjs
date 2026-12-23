// A video or a sound the window cannot decode (AVI, WMV, MKV with unusual codecs…), turned into one it can. The program
// is vendor/video (FFmpeg, its LGPL parts only: scripts/video), the same file on every system, run by the Node that comes
// with OpenLab. It opens a file of unknown origin: closed box, no network. Nothing to install, nothing leaves the computer.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tr } from '../i18n.mjs';
import { nodePath } from '../sandbox/platform.mjs';

// Beside the installed application, not inside it: anyone can put their own build of these LGPL libraries there.
const VIDEO =
  process.versions.electron && process.resourcesPath && fs.existsSync(path.join(process.resourcesPath, 'video'))
    ? path.join(process.resourcesPath, 'video')
    : fileURLToPath(new URL('../../vendor/video/', import.meta.url));
const PARTS = ['video.cjs', 'video.wasm'];
const fail = (message, status) => Object.assign(new Error(message), { status });
/** Half an hour, and room for a file of 500 MB and its copy. */
const LIMITS = { seconds: 1800, memoryMb: 3072, diskMb: 2048 };

/** In its own folder, without network, gone at the end. */
async function inBox({ sandbox, originals, id, name, why, args, limits, signal, heard }, then) {
  const work = await fs.promises.mkdtemp(path.join(sandbox.root, 'media-'));
  try {
    const source = `source${/^\.[a-z0-9]{1,5}$/i.test(path.extname(name)) ? path.extname(name).toLowerCase() : ''}`;
    await fs.promises.copyFile(path.join(originals.dir, id), path.join(work, source));
    for (const f of PARTS) await fs.promises.copyFile(path.join(VIDEO, f), path.join(work, f));
    const [what, ...rest] = args.map(String);
    const run = await sandbox.tool({
      name: 'OpenLab',
      folder: work,
      program: nodePath(),
      args: [PARTS[0], what, source, ...rest],
      language: 'javascript',
      code: `node ${PARTS[0]} ${[what, source, ...rest].join(' ')}`,
      why,
      limits,
      signal,
      heard,
    });
    signal?.throwIfAborted();
    return await then(run, work);
  } finally {
    await fs.promises.rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
}

const canRun = async (sandbox) => Boolean(nodePath() && sandbox.settings().enabled && (await sandbox.check()).ok);

/** @returns {Promise<{time:number, dataUrl:string}[]>} pictures of a video between two moments; none without a sandbox */
export async function framesOf({ sandbox, originals, id, name, from, to, count = 8, signal }) {
  if (!originals.has(id) || !(await canRun(sandbox))) return [];
  const why = tr(`Regarder ${name} de plus près`, `Look closer at ${name}`);
  return inBox(
    { sandbox, originals, id, name, why, args: ['frames', from, to, count], limits: { seconds: 120, memoryMb: 2048, diskMb: 1024 }, signal },
    async (_run, work) => {
      const files = (await fs.promises.readdir(work)).filter((f) => /^\d{3}_[\d.]+\.jpg$/.test(f)).sort();
      return Promise.all(
        files.map(async (f) => ({
          time: Number(f.slice(4, -4)),
          dataUrl: `data:image/jpeg;base64,${(await fs.promises.readFile(path.join(work, f))).toString('base64')}`,
        }))
      );
    }
  );
}

/**
 * @param {{sandbox:object, originals:object, id:string, name:string, signal?:AbortSignal, onPart?:(percent:number) => void}} p `id`: the original, already kept
 * @returns {Promise<{id:string, name:string, damaged:number}>} the readable copy, kept beside it
 */
export async function convertMedia({ sandbox, originals, id, name, signal, onPart }) {
  if (!originals.has(id)) throw fail(tr('Fichier introuvable.', 'File not found.'), 404);
  const ext = path.extname(name).toUpperCase().slice(1) || '?';
  const why = (more) =>
    fail(
      tr(
        `« ${name} » (${ext}) n’a pas pu être converti : ${more} Essayez de l’exporter en MP4 (H.264).`,
        `“${name}” (${ext}) could not be converted: ${more} Try to export it as MP4 (H.264).`
      ),
      422
    );
  if (!(await canRun(sandbox)))
    throw why(tr('la conversion a besoin du bac à sable, indisponible ici.', 'the conversion needs the sandbox, which is not available here.'));
  const heard = (text) => {
    const part = text.match(/^\d+(?= %$)/gm)?.at(-1);
    if (part) onPart?.(Number(part));
  };
  return inBox(
    { sandbox, originals, id, name, why: tr(`Conversion de ${name}`, `Conversion of ${name}`), args: ['convert', 'made'], limits: LIMITS, signal, heard },
    async (run, work) => {
      const made = JSON.parse(/^MADE (\{.*\})/m.exec(run.output)?.[1] || 'null');
      if (!made) {
        // Said as it is: a rare format is not a damaged file.
        const rare = /^UNKNOWN ([\w.-]+)/m.exec(run.output)?.[1];
        throw why(
          run.message ||
            (rare
              ? tr(`OpenLab ne sait pas lire son format, « ${rare} ».`, `OpenLab cannot read its format, “${rare}”.`)
              : /Invalid data|moov atom|nothing could be decoded|no picture/i.test(run.output)
                ? tr('le fichier est abîmé, protégé, ou ce n’est pas une vidéo.', 'the file is damaged, protected, or it is not a video.')
                : tr('son format n’est pas reconnu.', 'its format is not known.'))
        );
      }
      const copy = crypto.randomUUID();
      await fs.promises.mkdir(originals.dir, { recursive: true });
      await fs.promises.copyFile(path.join(work, path.basename(made.file)), path.join(originals.dir, copy));
      return { id: copy, name: name.replace(/\.[^.]*$/, '') + path.extname(made.file), damaged: made.damaged };
    }
  );
}
