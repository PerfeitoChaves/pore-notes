import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useMediaUrl } from '../hooks/useMediaUrl';
import type { MediaDiagnosticItem } from '../lib/mediaDiagnostics';
import { downloadMediaSrc } from '../lib/mediaStore';
import { isNativeAndroid } from '../lib/poreNative';
import { documentKindOf, fileBadgeOf, fileGroupOf, type FileGroupId } from '../lib/sidePanel';
import {
  ArchiveIcon,
  AudioIcon,
  BookOpenIcon,
  DownloadIcon,
  FileDocIcon,
  PauseIcon,
  PdfIcon,
  PlayIcon,
  SheetIcon,
  VideoIcon,
} from './Icons';
import type { IconSize } from '../lib/iconScale';
import { OfficeFileContent } from './MediaBlockViews';

/** The drawing that stands for a kind of file, in lists and previews alike. */
export function FileGlyph({ item, size = 20 }: { item: { name: string; mime: string }; size?: IconSize }) {
  const group = fileGroupOf(item);
  if (group === 'books') return <BookOpenIcon size={size} />;
  if (group === 'pdf') return <PdfIcon size={size} />;
  if (group === 'audio') return <AudioIcon size={size} />;
  if (group === 'video') return <VideoIcon size={size} />;
  if (group === 'docs') return documentKindOf(item) === 'excel' ? <SheetIcon size={size} /> : <FileDocIcon size={size} />;
  return <ArchiveIcon size={size} />;
}

/** The colour of each kind of file; checked for the three kinds of colour blindness. */
export const fileTint = (group: FileGroupId) => ({ '--file': `var(--file-${group})` }) as CSSProperties;

function clock(seconds: number): string {
  if (!Number.isFinite(seconds)) return '–:––';
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
}

const SPEEDS = [1, 1.25, 1.5, 2];

function AudioPlayer({ url, name }: { url: string; name: string }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [length, setLength] = useState(Number.NaN);
  const [speed, setSpeed] = useState(1);

  const toggle = () => {
    const audio = ref.current;
    if (!audio) return;
    if (audio.paused) void audio.play().catch(() => setPlaying(false));
    else audio.pause();
  };

  // Space plays and pauses, unless a button of the viewer has the focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' || (e.target instanceof Element && e.target.closest('button'))) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const done = length > 0 ? at / length : 0;
  return (
    <div className="audio-player">
      <audio
        ref={ref}
        src={url}
        autoPlay
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setLength(e.currentTarget.duration)}
        onDurationChange={(e) => setLength(e.currentTarget.duration)}
      />
      <input
        type="range"
        className="audio-player-seek"
        style={{ '--done': `${done * 100}%` } as CSSProperties}
        min={0}
        max={length > 0 && Number.isFinite(length) ? length : 1}
        step="any"
        value={at}
        aria-label={`Posição em ${name}`}
        aria-valuetext={`${clock(at)} de ${clock(length)}`}
        onChange={(e) => {
          const to = Number(e.target.value);
          if (ref.current) ref.current.currentTime = to;
          setAt(to);
        }}
      />
      <div className="audio-player-row">
        <span>{clock(at)}</span>
        <button type="button" className="audio-player-play" onClick={toggle} aria-label={playing ? 'Pausar' : 'Tocar'}>
          {playing ? <PauseIcon size={20} /> : <PlayIcon size={20} />}
        </button>
        <span>{clock(length)}</span>
        <button
          type="button"
          className="audio-player-speed"
          aria-label={`Velocidade ${speed.toLocaleString('pt-BR')}×`}
          title="Velocidade"
          onClick={() => {
            const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
            if (ref.current) ref.current.playbackRate = next;
            setSpeed(next);
          }}
        >
          {speed.toLocaleString('pt-BR')}×
        </button>
      </div>
    </div>
  );
}

/** A file on its sheet: the reader for its kind, or what can be done without one. */
export function FilePreview({
  item,
  onNotify,
}: {
  item: MediaDiagnosticItem;
  onNotify?: (msg: string) => void;
}) {
  const group = fileGroupOf(item);
  const kind = documentKindOf(item);
  // Android's web view has no PDF reader of its own.
  const readable = group === 'audio' || group === 'video' || (group === 'pdf' && !isNativeAndroid());
  const { url, error } = useMediaUrl(
    readable ? item.src : '',
    group === 'pdf' ? { expectedMime: 'application/pdf' } : undefined,
  );

  if (readable && error) {
    return (
      <div className="viewer-sheet viewer-sheet--card">
        <p className="viewer-note">Não foi possível abrir este arquivo.</p>
      </div>
    );
  }
  if (group === 'pdf' && readable) {
    return (
      <div className="viewer-sheet viewer-sheet--full">
        {url && <iframe className="viewer-pdf" src={url} title={item.name} />}
      </div>
    );
  }
  if (group === 'video') {
    return (
      <div className="viewer-sheet viewer-sheet--video">
        {url && <video src={url} controls autoPlay playsInline />}
      </div>
    );
  }
  if (kind) {
    return (
      <div className="viewer-sheet viewer-sheet--full viewer-sheet--doc">
        <OfficeFileContent kind={kind} src={item.src} name={item.name} />
      </div>
    );
  }
  return (
    <div className="viewer-sheet viewer-sheet--card" style={fileTint(group)}>
      <span className="file-glyph file-glyph--lg">
        <FileGlyph item={item} size={36} />
      </span>
      <strong className="viewer-card-name">{item.name}</strong>
      {group === 'audio' ? (
        url && <AudioPlayer key={item.id} url={url} name={item.name} />
      ) : (
        <>
          <p className="viewer-note">
            {group === 'pdf'
              ? 'O Android não mostra PDF dentro do app. Baixe para abrir no leitor do celular.'
              : `O pore. não abre arquivos ${fileBadgeOf(item)}. Baixe para usar em outro programa.`}
          </p>
          <button
            type="button"
            className="primary-mono-btn"
            onClick={() => {
              downloadMediaSrc(item.src, item.name).catch(() => onNotify?.('Não foi possível baixar o arquivo.'));
            }}
          >
            <DownloadIcon size={14} />
            <span>Baixar</span>
          </button>
        </>
      )}
    </div>
  );
}
