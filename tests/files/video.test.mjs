// The films and sounds a window cannot read: for real, in the closed box, with the file shipped for every system.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalDB } from '../../server/db.mjs';
import { convertMedia, framesOf } from '../../server/media/convert.mjs';
import { nodePath } from '../../server/sandbox/platform.mjs';
import { Sandbox } from '../../server/sandbox/sandbox.mjs';
import { Originals } from '../../server/storage/originals.mjs';
import { tempDir } from '../security/helpers.mjs';

const JSZip = createRequire(import.meta.url)('jszip');
const root = fileURLToPath(new URL('../..', import.meta.url));
const { video } = JSON.parse(fs.readFileSync(path.join(root, 'vendor.lock.json'), 'utf-8'));
const shipped = (f) => path.join(root, 'vendor', f);

describe('the program that reads old films', () => {
  it('is the one that was built, and holds nothing under the GPL', () => {
    for (const f of video.files)
      expect(
        crypto
          .createHash('sha256')
          .update(fs.readFileSync(shipped(f.out)))
          .digest('hex'),
        f.out
      ).toBe(f.sha256);
    const code = fs.readFileSync(shipped('video/video.wasm')).toString('latin1');
    expect(code).not.toMatch(/x264_encoder|x264_param|x265_encoder|x265_api|xvid_encore|libfdk|--enable-gpl|--enable-nonfree|--enable-version3/);
    expect(code).not.toMatch(/\/home\/|\/mnt\/c|C:\\Users/); // nor the name of who built it
    const { stdout } = spawnSync(process.execPath, [shipped('video/video.cjs'), 'about'], { encoding: 'utf-8' });
    expect(stdout).toContain('LGPL version 2.1 or later');
    const notice = fs.readFileSync(shipped('video/LICENSES.txt'), 'utf-8');
    for (const words of ['GNU LESSER GENERAL PUBLIC LICENSE', 'libvpx', 'Opus', 'dav1d', 'scripts/video/build.sh']) expect(notice).toContain(words);
    // Nor in the Python of the closed boxes: its video library came with x264 and x265.
    expect(fs.readFileSync(path.join(root, 'python.lock.json'), 'utf-8')).not.toMatch(/"name": "(av|imageio-ffmpeg|opencv[\w-]*)"/);
  });
});

describe('a film in an old format', () => {
  let db, box, originals, ready;
  const films = {};
  const put = (data) => {
    const id = crypto.randomUUID();
    fs.writeFileSync(path.join(originals.dir, id), data);
    return id;
  };
  beforeAll(async () => {
    const zip = await JSZip.loadAsync(fs.readFileSync(new URL('./fixtures/films.zip', import.meta.url)));
    for (const f of Object.values(zip.files)) films[f.name] = await f.async('nodebuffer');
    db = new LocalDB(tempDir());
    box = new Sandbox({ db });
    originals = new Originals(db.dataDir);
    fs.mkdirSync(originals.dir, { recursive: true });
    ready = await box.check();
  }, 60_000);
  afterAll(async () => {
    for (const b of box.boxes()) await box.destroy(b.id);
    db.db.close();
  }, 60_000);
  const real = (name, fn) => it(name, async (ctx) => (nodePath() && ready.ok ? fn() : ctx.skip()), 180_000);
  const size = (jpeg) => {
    const b = Buffer.from(jpeg.split(',')[1], 'base64');
    for (let i = 2; i < b.length; i += 2 + b.readUInt16BE(i + 2))
      if (b[i + 1] >= 0xc0 && b[i + 1] <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
  };

  // Name, what it holds, what it becomes: “mp4” when the picture is copied as it is.
  it.each([
    ['divx.avi', 'MPEG-4 and MS ADPCM', '.webm'],
    ['old.avi', 'DivX 3 and MP3', '.webm'],
    ['film.wmv', 'Windows Media', '.webm'],
    ['film.flv', 'Flash', '.webm'],
    ['film.mpg', 'MPEG-2 and MP2, as on a DVD', '.webm'],
    ['film.3gp', 'H.263, an old telephone', '.webm'],
    ['film.mov', 'ProRes', '.webm'],
    ['cinepak.mov', 'Cinepak', '.webm'],
    ['hevc.mkv', 'HEVC in 10 bits and AC-3', '.webm'],
    ['phone.mov', 'HEVC filmed standing up', '.webm'],
    ['camera.mts', 'H.264 and AC-3, a camcorder', '.mp4'],
    ['sound.wma', 'Windows Media', '.ogg'],
    ['sound.aiff', 'AIFF', '.ogg'],
    ['sound.ac3', 'AC-3', '.ogg'],
  ])(
    '%s (%s) becomes a %s the window reads',
    async (name, _what, ext) => {
      if (!nodePath() || !ready.ok) return;
      const parts = [];
      const made = await convertMedia({ sandbox: box, originals, id: put(films[name]), name, onPart: (p) => parts.push(p) });
      expect(made).toMatchObject({ name: name.replace(/\.\w+$/, ext), damaged: 0 });
      const head = fs.readFileSync(path.join(originals.dir, made.id)).subarray(0, 12);
      expect(head.toString('hex')).toMatch({ '.webm': /^1a45dfa3/, '.mp4': /^.{8}66747970/, '.ogg': /^4f676753/ }[ext]);
      if (ext !== '.ogg') {
        const end = name === 'cinepak.mov' ? 0.4 : 1.8;
        const seen = await framesOf({ sandbox: box, originals, id: made.id, name: made.name, from: 0, to: end, count: 3 });
        // An AVI says when a picture is read, not when it is shown: one picture late, at most.
        expect(seen).toHaveLength(3);
        seen.forEach((f, i) => expect(Math.abs(f.time - (i * end) / 2), `picture ${i}`).toBeLessThan(0.11));
        expect(size(seen[0].dataUrl)).toEqual(name === 'phone.mov' ? [96, 128] : [128, 96]);
        expect(Math.max(...parts)).toBeGreaterThan(50);
      }
    },
    120_000
  );

  real('a film the window cannot read becomes one it can; its moments are found again; nothing of it stays behind', async () => {
    const film = fs.readFileSync(new URL('./fixtures/film.avi', import.meta.url));
    const before = box.boxes().length;
    const made = await convertMedia({ sandbox: box, originals, id: put(film), name: 'vacances.avi' });
    expect(made).toMatchObject({ name: 'vacances.webm', damaged: 0 });
    const seen = await framesOf({ sandbox: box, originals, id: made.id, name: made.name, from: 0, to: 3, count: 4 });
    expect(seen.map((f) => Math.round(f.time))).toEqual([0, 1, 2, 3]);
    expect(seen[0].dataUrl).toMatch(/^data:image\/jpeg;base64,\/9j/);
    expect(box.boxes()).toHaveLength(before);
  });
  real('a damaged film gives what can still be read; what is not a film is said, by its name; nothing stays behind', async () => {
    const cut = films['film.flv'].subarray(0, films['film.flv'].length / 2);
    expect((await convertMedia({ sandbox: box, originals, id: put(cut), name: 'coupe.flv' })).name).toBe('coupe.webm');
    const scratched = Buffer.from(films['film.wmv']);
    for (let i = 6000; i < scratched.length; i += 97) scratched[i] ^= 0x55;
    await convertMedia({ sandbox: box, originals, id: put(scratched), name: 'raye.wmv' }).then(
      (made) => expect(made.name).toBe('raye.webm'),
      (e) => expect(e.message).toMatch(/raye\.wmv.*MP4/s)
    );
    await expect(convertMedia({ sandbox: box, originals, id: put(Buffer.from('not a film at all'.repeat(50))), name: 'casse.avi' })).rejects.toThrow(
      /casse\.avi.*MP4/s
    );
    expect(fs.readdirSync(box.root).filter((n) => n.startsWith('media-'))).toEqual([]);
    expect(box.boxes()).toHaveLength(0);
  });
  real('a list of other files is not followed', async () => {
    const list = "ffconcat version 1.0\nfile '../../secret.avi'\nfile 'http://127.0.0.1:9/x.avi'\n";
    await expect(convertMedia({ sandbox: box, originals, id: put(Buffer.from(list)), name: 'liste.avi' })).rejects.toThrow(/liste\.avi/);
  });
});
