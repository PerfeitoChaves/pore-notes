import '../styles/media-library.css';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { looksLikeText, readerOf, type ReadableFile, type ReaderId } from '../lib/fileKinds';
import type { MediaDiagnosticItem } from '../lib/mediaDiagnostics';
import { downloadBlob, resolveSrcToBlob } from '../lib/mediaStore';
import { fileBadgeOf, fileGroupOf } from '../lib/sidePanel';
import { FileGlyph, fileTint } from './FileGlyph';
import { DownloadIcon, PauseIcon, PlayIcon } from './Icons';
import { DocxReader, SheetReader, type NoteActions } from './readers/OfficeReader';
import { PdfReader } from './readers/PdfReader';
import { SlidesReader } from './readers/SlidesReader';
import { TextReader, type TextShape } from './readers/TextReader';
import { ZipReader } from './readers/ZipReader';
import { useFile, useFileUrl } from './readers/useFile';

/** A file the app keeps, as the readers take it. */
export const storedFile = (item: Pick<MediaDiagnosticItem, 'src' | 'name' | 'mime' | 'size'>): ReadableFile => ({
  key: item.src,
  name: item.name,
  mime: item.mime,
  size: item.size,
  load: () => resolveSrcToBlob(item.src),
});

function clock(seconds: number): string {
  if (!Number.isFinite(seconds)) return '–:––';
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
}

const SPEEDS = [1, 1.25, 1.5, 2];

function AudioPlayer({ url, name, autoPlay }: { url: string; name: string; autoPlay: boolean }) {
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

  // On its own screen, Space plays and pauses, unless a button has the focus.
  useEffect(() => {
    if (!autoPlay) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' || (e.target instanceof Element && e.target.closest('button, input:not([type="range"])'))) return;
      e.preventDefault();
      toggle();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [autoPlay]);

  const done = length > 0 ? at / length : 0;
  return (
    <div className="audio-player">
      <audio
        ref={ref}
        src={url}
        autoPlay={autoPlay}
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

interface ContentProps extends NoteActions {
  file: ReadableFile;
  /** The file has the screen to itself: it plays, and takes the keyboard. */
  alone?: boolean;
  onNotify?: (msg: string) => void;
}

/** What a file shows when it has no reader: its name, and a way to take it elsewhere. */
function FileCard({ file, note, onNotify, children }: ContentProps & { note?: string; children?: React.ReactNode }) {
  return (
    <div className="file-card" style={fileTint(fileGroupOf(file))}>
      <span className="file-glyph file-glyph--lg">
        <FileGlyph item={file} size={36} />
      </span>
      <strong className="file-card-name">{file.name}</strong>
      {children}
      {note && (
        <>
          <p className="viewer-note">{note}</p>
          <button
            type="button"
            className="primary-mono-btn"
            onClick={() => {
              file
                .load()
                .then((blob) => (blob ? downloadBlob(blob, file.name) : false))
                .then(
                  (ok) => ok || onNotify?.('Não foi possível baixar o arquivo.'),
                  () => onNotify?.('Não foi possível baixar o arquivo.'),
                );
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

const Broken = () => (
  <div className="reader reader--message">
    <p>Não foi possível abrir este arquivo.</p>
  </div>
);

function MediaFile({ kind, ...props }: ContentProps & { kind: 'image' | 'audio' | 'video' }) {
  const { file, alone = false } = props;
  const read = useFileUrl(file);
  const [failed, setFailed] = useState(false);
  if (read.status === 'broken') return <Broken />;
  const url = read.status === 'ready' ? read.value : null;
  if (failed) {
    return <FileCard {...props} note="Este aparelho não reconhece o formato deste arquivo. Baixe para abrir em outro programa." />;
  }
  if (kind === 'audio') {
    return <FileCard {...props}>{url && <AudioPlayer key={file.key} url={url} name={file.name} autoPlay={alone} />}</FileCard>;
  }
  if (kind === 'video') {
    return (
      <div className="file-picture file-picture--video">
        {url && <video src={url} controls autoPlay={alone} playsInline onError={() => setFailed(true)} />}
      </div>
    );
  }
  return <div className="file-picture">{url && <img src={url} alt={file.name} onError={() => setFailed(true)} />}</div>;
}

/** A name that says nothing: the first bytes tell whether it can be read as text. */
function UnknownFile(props: ContentProps) {
  const { file } = props;
  const read = useFile(file, async (blob) => looksLikeText(new Uint8Array(await blob.slice(0, 4096).arrayBuffer())));
  if (read.status === 'reading') return null;
  if (read.status === 'ready' && read.value) return <TextReader file={file} shape="text" />;
  return <FileCard {...props} note={`O pore. não abre arquivos ${fileBadgeOf(file)}. Baixe para usar em outro programa.`} />;
}

const TEXT_SHAPES: Partial<Record<ReaderId, TextShape>> = { text: 'text', markdown: 'markdown', web: 'web', json: 'json' };

/** The inside of a file, by the reader for its kind. Fills the box it is put in. */
export function FileContent(props: ContentProps) {
  const { file, alone, onInsertMarkdown, onConvertExcelToTable, onOpenAsNewNote, onNotify } = props;
  const reader = readerOf(file);
  const shape = reader && TEXT_SHAPES[reader];
  if (shape) {
    return (
      <TextReader
        key={file.key}
        file={file}
        shape={shape}
        actions={(text) => (
          <>
            {onInsertMarkdown && (shape === 'markdown' || /\.txt$/i.test(file.name)) && (
              <button type="button" className="pore-file-btn pore-file-btn--primary" onClick={() => onInsertMarkdown(text)}>
                Inserir na nota
              </button>
            )}
            {onOpenAsNewNote && (shape === 'markdown' || /\.txt$/i.test(file.name)) && (
              <button type="button" className="pore-file-btn" onClick={() => onOpenAsNewNote(file.name.replace(/\.[^.]+$/, ''), text)}>
                Abrir como nova nota
              </button>
            )}
          </>
        )}
      />
    );
  }
  switch (reader) {
    case 'pdf':
      return <PdfReader file={file} autoFocus={alone} />;
    case 'docx':
      return <DocxReader key={file.key} file={file} onInsertMarkdown={onInsertMarkdown} />;
    case 'sheet':
      return <SheetReader key={file.key} file={file} onConvertExcelToTable={onConvertExcelToTable} />;
    case 'slides':
      return <SlidesReader key={file.key} file={file} />;
    case 'zip':
      return (
        <ZipReader key={file.key} file={file}>
          {(inside) => <FileContent file={inside} onNotify={onNotify} />}
        </ZipReader>
      );
    case 'image':
    case 'audio':
    case 'video':
      return <MediaFile key={file.key} {...props} kind={reader} />;
    case 'book':
      return <FileCard {...props} note="Livros abrem no leitor do pore. Baixe este e adicione em Arquivos para ler." />;
    default:
      return <UnknownFile key={file.key} {...props} />;
  }
}

/** How much of the screen each kind of file takes in the viewer. */
function sheetOf(file: { name: string; mime: string }): 'full' | 'text' | 'fit' {
  const reader = readerOf(file);
  if (reader === 'audio' || reader === 'video' || reader === 'image' || reader === 'book' || !reader) return 'fit';
  return reader === 'docx' || reader === 'markdown' ? 'text' : 'full';
}

/** A file on its sheet, over the dark of the viewer. */
export function FilePreview({ item, onNotify }: { item: MediaDiagnosticItem; onNotify?: (msg: string) => void }) {
  return (
    <div className={`viewer-sheet viewer-sheet--${sheetOf(item)}`}>
      <FileContent file={storedFile(item)} alone onNotify={onNotify} />
    </div>
  );
}
