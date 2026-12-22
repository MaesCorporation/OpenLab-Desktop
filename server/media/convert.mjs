// A video or a sound the window cannot decode (AVI, WMV, MKV with unusual codecs…), turned into one it can. The program
// is the Python that comes with OpenLab, with FFmpeg (PyAV); it opens a file of unknown origin, so it runs in the
// closed box, without network. Nothing to install, nothing leaves the computer.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { tr } from '../i18n.mjs';
import { ownPython } from '../sandbox/python.mjs';

const fail = (message, status) => Object.assign(new Error(message), { status });
/** Half an hour, and room for a file of 500 MB and its copy. */
const LIMITS = { seconds: 1800, memoryMb: 3072, diskMb: 2048 };

// The picture is copied as it is when the window can read it (a minute of video in a second), made again otherwise.
export const PROGRAM = `import json, sys
from fractions import Fraction
import av

source, target = sys.argv[1], sys.argv[2]
box = av.open(source)
movie = next((s for s in box.streams.video if not (s.disposition & av.stream.Disposition.attached_pic)), None)
sound = box.streams.audio[0] if box.streams.audio else None
if movie is None and sound is None:
    sys.exit("no picture and no sound")

def readable(s):
    if s.type == "audio":
        return s.codec_context.name in ("aac", "mp3", "mp3float", "opus")
    return s.codec_context.name in ("h264", "vp9", "libdav1d", "av1") and s.codec_context.pix_fmt in ("yuv420p", "yuvj420p")

copy = movie is not None and readable(movie) and box.format.name.split(",")[0] not in ("avi", "mpegts", "mpeg")
name = target + (".ogg" if movie is None else ".mp4" if copy else ".webm")
out = av.open(name, "w", options={"movflags": "faststart"} if copy else {})
length = float(box.duration or 0) / 1e6
told = -1

def tell(t):
    global told
    part = int(100 * t / length) if length and t else 0
    if part >= told + 5:
        told = part
        print("%d %%" % min(part, 100), flush=True)

if movie is not None:
    if copy:
        seen = out.add_stream_from_template(movie)
    else:
        movie.thread_type = "AUTO"
        c = movie.codec_context
        scale = min(1, 1280 / max(c.width, c.height))
        size = [max(2, int(n * scale) // 2 * 2) for n in (c.width, c.height)]
        rate = movie.average_rate or movie.guessed_rate or Fraction(25)
        rate = Fraction(30) if rate > 60 or rate <= 0 else Fraction(rate).limit_denominator(1001)
        seen = out.add_stream("libvpx", rate=rate, options={"deadline": "realtime", "cpu-used": "8", "crf": "30"})
        seen.width, seen.height = size
        seen.pix_fmt = "yuv420p"
        seen.bit_rate = 1800000
        seen.codec_context.time_base = Fraction(1, 1000)
        seen.codec_context.thread_count = 4
heard = same = None
if sound is not None:
    same = copy and readable(sound)
    if same:
        heard = out.add_stream_from_template(sound)
    else:
        heard = out.add_stream("aac" if copy else "libopus", rate=48000)
        heard.layout = "stereo" if (sound.codec_context.channels or 1) > 1 else "mono"
        heard.bit_rate = 96000
        turn = av.AudioResampler(format=heard.format, layout=heard.layout, rate=48000, frame_size=heard.codec_context.frame_size or 960)

frames = parts = bad = 0
last = -1
clock = 0

def write_sound(frame):
    global clock
    for f in turn.resample(frame):
        f.pts, f.time_base = clock, Fraction(1, 48000)
        clock += f.samples
        out.mux(heard.encode(f))

for packet in box.demux([s for s in (movie, sound) if s is not None]):
    if packet.dts is None and packet.size == 0 and (copy and packet.stream is movie or same and packet.stream is sound):
        continue
    if packet.stream is movie:
        if copy:
            tell(float(packet.pts * packet.time_base) if packet.pts is not None else 0)
            if packet.dts is None:
                continue
            packet.stream = seen
            out.mux(packet)
            frames += 1
            continue
        try:
            pictures = packet.decode()
        except av.error.FFmpegError:
            bad += 1  # a damaged moment: the others are still worth seeing
            continue
        for f in pictures:
            at = int(1000 * (f.time if f.time is not None else frames / rate))
            at = max(at - int(1000 * float((movie.start_time or 0) * movie.time_base)), last + 1)
            last = at
            f = f.reformat(size[0], size[1], "yuv420p")
            f.pts, f.time_base = at, Fraction(1, 1000)
            f.pict_type = 0
            out.mux(seen.encode(f))
            frames += 1
            tell(at / 1000)
    elif same:
        packet.stream = heard
        out.mux(packet)
        parts += 1
    else:
        try:
            for f in packet.decode():
                f.pts = None
                write_sound(f)
                parts += 1
                if movie is None:
                    tell(clock / 48000)
        except av.error.FFmpegError:
            bad += 1
if movie is not None and not copy:
    out.mux(seen.encode(None))
if heard is not None and not same:
    write_sound(None)
    out.mux(heard.encode(None))
out.close()
if not frames and not parts:
    sys.exit("nothing could be decoded")
print("MADE " + json.dumps({"file": name, "frames": frames, "sound": parts, "damaged": bad}))
`;

// Other moments of a video, when the model wants to look closer.
const FRAMES = `import sys
import av

source, start, end, count = sys.argv[1], float(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4])
box = av.open(source)
movie = box.streams.video[0]
movie.thread_type = "AUTO"
zero = float((movie.start_time or 0) * movie.time_base)
box.seek(int(max(0, start + zero) / movie.time_base), stream=movie)
gap = (end - start) / max(1, count - 1)
made = 0
late = None

def save(f, at):
    global made
    scale = min(1, 1024 / max(f.width, f.height))
    f.reformat(int(f.width * scale) // 2 * 2, int(f.height * scale) // 2 * 2).to_image().save("%03d_%.2f.jpg" % (made, max(0, at)), quality=85)
    made += 1

for f in box.decode(movie):
    if f.time is None:
        continue
    at = f.time - zero
    if at > end + 0.05 and made:
        break
    if at + 0.02 < start + made * gap:
        late = (f, at)
        continue
    save(f, at)
    late = None
    if made >= count:
        break
# The end was asked for, a little after the last picture.
if late and made < count:
    save(*late)
print("MADE", made)
`;

/** In its own folder, without network, gone at the end. */
async function inBox({ sandbox, originals, id, name, why, code, args, limits, signal }, then) {
  const work = await fs.promises.mkdtemp(path.join(sandbox.root, 'media-'));
  try {
    const source = `source${/^\.[a-z0-9]{1,5}$/i.test(path.extname(name)) ? path.extname(name).toLowerCase() : ''}`;
    await fs.promises.copyFile(path.join(originals.dir, id), path.join(work, source));
    await fs.promises.writeFile(path.join(work, 'media.py'), code);
    const run = await sandbox.tool({
      name: 'OpenLab',
      folder: work,
      program: ownPython(),
      args: ['media.py', source, ...args.map(String)],
      language: 'python',
      code,
      why,
      limits,
      signal,
    });
    signal?.throwIfAborted();
    return await then(run, work);
  } finally {
    await fs.promises.rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
}

const canRun = async (sandbox) => Boolean(ownPython() && sandbox.settings().enabled && (await sandbox.check()).ok);

/** @returns {Promise<{time:number, dataUrl:string}[]>} pictures of a video between two moments; none without a sandbox */
export async function framesOf({ sandbox, originals, id, name, from, to, count = 8, signal }) {
  if (!originals.has(id) || !(await canRun(sandbox))) return [];
  const why = tr(`Regarder ${name} de plus près`, `Look closer at ${name}`);
  return inBox(
    { sandbox, originals, id, name, why, code: FRAMES, args: [from, to, count], limits: { seconds: 120, memoryMb: 2048, diskMb: 1024 }, signal },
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
 * @param {{sandbox:object, originals:object, id:string, name:string, signal?:AbortSignal}} p `id`: the original, already kept
 * @returns {Promise<{id:string, name:string, damaged:number}>} the readable copy, kept beside it
 */
export async function convertMedia({ sandbox, originals, id, name, signal }) {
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
  return inBox(
    { sandbox, originals, id, name, why: tr(`Conversion de ${name}`, `Conversion of ${name}`), code: PROGRAM, args: ['made'], limits: LIMITS, signal },
    async (run, work) => {
      const made = JSON.parse(/^MADE (\{.*\})/m.exec(run.output)?.[1] || 'null');
      if (!made) {
        const last = run.output.trim().split('\n').at(-1) || '';
        throw why(
          run.message ||
            (/Invalid data|moov atom|nothing could be decoded|no picture/i.test(last)
              ? tr('le fichier est abîmé, ou ce n’est pas une vidéo.', 'the file is damaged, or it is not a video.')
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
