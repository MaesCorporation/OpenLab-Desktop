// Pictures, sounds and videos: seen larger, played, and written down by the speech model of this computer.
import React, { useEffect, useRef, useState } from 'react';
import { Captions, EyeOff, ZoomIn, ZoomOut } from 'lucide-react';
import { tx } from '../../i18n';
import { marksOf } from '../../lib/exif';
import { clock, MAX_SOUND_BYTES, transcribeSound } from '../../lib/sound';
import { api } from '../../services/api';
import { btn } from '../ui';

const said = 'max-w-full px-3 py-1.5 rounded-lg text-xs bg-[var(--bg-elevated)] text-[var(--text-primary)]';

export const ImageView: React.FC<{ url: string; blob: Blob; name: string }> = ({ url, blob, name }) => {
  const [size, setSize] = useState({ w: 0, h: 0 });
  /** 0: as large as the window. */
  const [zoom, setZoom] = useState(0);
  const [marks, setMarks] = useState<[string, string][]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!/\.jpe?g$/i.test(name)) return;
    blob
      .slice(0, 256 * 1024)
      .arrayBuffer()
      .then((b) => setMarks(marksOf(b)))
      .catch(() => {});
  }, [blob, name]);
  const step = (d: number) => setZoom((z) => Math.min(400, Math.max(10, (z || 100) + d)));
  return (
    <div className="flex h-full w-full flex-col items-center gap-2">
      <div tabIndex={0} className={`min-h-0 w-full flex-1 overflow-auto ${zoom ? '' : 'flex items-center justify-center'}`}>
        <img
          src={url}
          alt={name}
          onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          onClick={() => setZoom((z) => (z ? 0 : 100))}
          className={zoom ? 'max-w-none mx-auto cursor-zoom-out' : 'max-h-full max-w-full rounded-lg cursor-zoom-in'}
          style={zoom ? { width: (size.w * zoom) / 100 } : undefined}
          data-testid="preview-image"
        />
      </div>
      <div className={`${said} flex flex-wrap items-center justify-center gap-1`}>
        <button onClick={() => step(-25)} aria-label={tx('Réduire', 'Zoom out')} className={btn.icon}>
          <ZoomOut className="w-4 h-4" aria-hidden="true" />
        </button>
        <button onClick={() => setZoom((z) => (z ? 0 : 100))} className={`${btn.ghost} !min-h-7 text-xs`}>
          {zoom ? `${zoom} %` : tx('Ajustée', 'Fitted')}
        </button>
        <button onClick={() => step(25)} aria-label={tx('Agrandir', 'Zoom in')} className={btn.icon}>
          <ZoomIn className="w-4 h-4" aria-hidden="true" />
        </button>
        {size.w > 0 && (
          <span className="px-1 tabular-nums" data-testid="image-size">
            {size.w} × {size.h}
          </span>
        )}
        {marks.length > 0 && (
          <button onClick={() => setOpen(!open)} aria-expanded={open} className={`${btn.ghost} !min-h-7 text-xs`} data-testid="image-marks">
            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Informations cachées de la photo', 'Hidden information of the photo')}
          </button>
        )}
      </div>
      {open && (
        <dl className={`${said} m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5`}>
          {marks.map(([k, v]) => (
            <React.Fragment key={k}>
              <dt className="text-[var(--text-secondary)]">{k}</dt>
              <dd className="m-0">{v}</dd>
            </React.Fragment>
          ))}
          <dd className="col-span-2 m-0 pt-1 text-[var(--text-secondary)]">
            {tx(
              'Elles restent dans votre fichier. Les images données à un modèle ne les contiennent pas.',
              'They stay in your file. The pictures given to a model do not hold them.'
            )}
          </dd>
        </dl>
      )}
    </div>
  );
};

export const MediaView: React.FC<{ url: string; blob: Blob; name: string; film: boolean }> = ({ url, blob, name, film }) => {
  const media = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [seconds, setSeconds] = useState(0);
  const [broken, setBroken] = useState(false);
  const [work, setWork] = useState<{ done: number; parts: { time: number; text: string }[] | null; error: string }>({ done: -1, parts: null, error: '' });
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const write = async () => {
    setWork({ done: 0, parts: null, error: '' });
    try {
      if (!(await api.transcribeReady()).ready)
        throw new Error(tx('Installez d’abord la dictée : Paramètres › Modèles locaux.', 'Install dictation first: Settings › Local models.'));
      if (blob.size > MAX_SOUND_BYTES)
        throw new Error(tx('Fichier trop lourd pour être transcrit ici (300 Mo au maximum).', 'File too large to be written down here (300 MB at most).'));
      stop.current = new AbortController();
      const parts = await transcribeSound(blob, (done) => setWork((w) => ({ ...w, done })), stop.current.signal);
      setWork({ done: -1, parts, error: '' });
    } catch (e: any) {
      if (e?.name === 'AbortError') return setWork({ done: -1, parts: null, error: '' });
      setWork({
        done: -1,
        parts: null,
        error: e?.name === 'EncodingError' ? tx('Aucun son lisible dans ce fichier.', 'No sound that can be read in this file.') : e?.message || String(e),
      });
    }
  };
  const common = {
    ref: media,
    src: url,
    controls: true,
    'aria-label': name,
    onLoadedMetadata: () => setSeconds(Number.isFinite(media.current?.duration) ? media.current!.duration : 0),
    onError: () => setBroken(true),
  };
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3">
      {broken ? (
        <p role="alert" className={said}>
          {tx(
            'Ce format ne se lit pas ici. Téléchargez-le pour l’ouvrir dans un autre lecteur.',
            'This format cannot be played here. Download it to open it in another player.'
          )}
        </p>
      ) : film ? (
        <video {...common} className="min-h-0 max-h-full max-w-full rounded-lg" data-testid="preview-film" />
      ) : (
        <audio {...common} className="w-full max-w-xl" data-testid="preview-sound" />
      )}
      <div className={`${said} flex flex-wrap items-center gap-2`}>
        {seconds > 0 && <span className="tabular-nums">{tx(`Durée ${clock(seconds)}`, `Length ${clock(seconds)}`)}</span>}
        {work.done >= 0 ? (
          <>
            <span role="status">{tx(`Écriture ici… ${Math.round(work.done * 100)} %`, `Writing here… ${Math.round(work.done * 100)} %`)}</span>
            <button onClick={() => stop.current?.abort()} className={`${btn.ghost} !min-h-7 text-xs`}>
              {tx('Arrêter', 'Stop')}
            </button>
          </>
        ) : (
          !work.parts && (
            <button onClick={write} className={`${btn.ghost} !min-h-7 text-xs`} data-testid="write-down">
              <Captions className="w-3.5 h-3.5" aria-hidden="true" /> {tx('Écrire ce qui est dit', 'Write down what is said')}
            </button>
          )
        )}
        {work.error && (
          <span role="alert" className="text-[var(--warning)]">
            {work.error}
          </span>
        )}
      </div>
      {work.parts && (
        <ol className={`${said} m-0 max-h-[40%] w-full max-w-3xl overflow-auto space-y-1 list-none !text-[13px]`} tabIndex={0} data-testid="transcript">
          {work.parts.map((p) => (
            <li key={p.time} className="flex gap-3">
              <button
                onClick={() => {
                  if (!media.current) return;
                  media.current.currentTime = p.time;
                  void media.current.play();
                }}
                className="shrink-0 tabular-nums text-[var(--text-secondary)] hover:underline"
              >
                {clock(p.time)}
              </button>
              <span>{p.text}</span>
            </li>
          ))}
          {!work.parts.length && <li>{tx('Personne ne parle dans ce fichier.', 'Nobody speaks in this file.')}</li>}
        </ol>
      )}
    </div>
  );
};
