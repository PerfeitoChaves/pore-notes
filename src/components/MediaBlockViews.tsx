import {
  Suspense,
  lazy,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { useMediaUrl } from '../hooks/useMediaUrl';
import { fetchDriveMediaNow } from '../lib/driveSync';
import { bundledCopyOf } from '../lib/localMedia';
import {
  dispatchOpenSync,
  dispatchRequestMediaSync,
  onDriveStateUpdated,
  whyNotHere,
  type FileNotHere,
} from '../lib/mediaArrival';
import { isSafeLinkUrl } from './ContextMenu';
import { extractVimeoId, extractYouTubeId } from '../lib/markdown';
import { getUrlHost, useLinkPreview } from '../lib/linkPreview';
import { downloadMediaSrc, extractMediaId, resolveSrcToBlob } from '../lib/mediaStore';
import { fileBadgeOf } from '../lib/sidePanel';
import type { AttachmentKind, GifSize, MediaAlignment, TableAlignment } from '../types/note';
import { FileGlyph } from './FileGlyph';
import {
  AudioIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  CropIcon,
  DownloadIcon,
  LinkIcon,
  SplitPaneIcon,
  VideoIcon,
} from './Icons';
import { dispatchOpenStudyPdf } from '../lib/studyPdfEvent';

const SIZE_LABELS: { id: GifSize; label: string }[] = [
  { id: 'sm', label: 'P' },
  { id: 'md', label: 'M' },
  { id: 'lg', label: 'G' },
];

const ALIGN_LABELS: { id: MediaAlignment; label: string }[] = [
  { id: 'left', label: 'Esq' },
  { id: 'center', label: 'Centro' },
  { id: 'right', label: 'Dir' },
];

type MissingMediaKind = 'image' | 'audio' | 'video';

const PLAIN_UNAVAILABLE: Record<MissingMediaKind, string> = {
  image: 'Imagem indisponível.',
  audio: 'Áudio indisponível.',
  video: 'Vídeo indisponível.',
};

const MEDIA_NOUN: Record<MissingMediaKind, string> = {
  image: 'imagem',
  audio: 'áudio',
  video: 'vídeo',
};

const MEDIA_NOUN_CAP: Record<MissingMediaKind, string> = {
  image: 'Imagem',
  audio: 'Áudio',
  video: 'Vídeo',
};

function MissingMediaPlaceholder({ kind, src }: { kind: MissingMediaKind; src: string }) {
  const mediaId = extractMediaId(src);
  const [info, setInfo] = useState<FileNotHere | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [checking, setChecking] = useState(false);
  const autoAttemptedRef = useRef(false);

  useEffect(() => {
    autoAttemptedRef.current = false;
  }, [src]);

  useEffect(() => {
    if (!mediaId) {
      setInfo(null);
      return;
    }
    let cancelled = false;
    const inspect = () => {
      void whyNotHere(src).then((res) => {
        if (cancelled) return;
        setInfo(res);
        if (autoAttemptedRef.current) return;
        if (res.reason === 'drive-coming') {
          autoAttemptedRef.current = true;
          setDownloading(true);
          void fetchDriveMediaNow(mediaId).then((status) => {
            if (cancelled) return;
            setDownloading(false);
            if (status === 'not-found') {
              dispatchRequestMediaSync({ manual: false, mediaIds: [mediaId] });
            }
          });
        } else if (res.reason === 'drive-missing') {
          autoAttemptedRef.current = true;
          dispatchRequestMediaSync({ manual: false, mediaIds: [mediaId] });
        }
      });
    };
    const off = onDriveStateUpdated(inspect);
    inspect();
    return () => {
      cancelled = true;
      off();
    };
  }, [mediaId, src]);

  if (!mediaId) {
    return <div className="pore-media-placeholder">{PLAIN_UNAVAILABLE[kind]}</div>;
  }

  if (!info) {
    return <div className="pore-media-placeholder">{PLAIN_UNAVAILABLE[kind]}</div>;
  }

  const noun = MEDIA_NOUN[kind];
  const nounCap = MEDIA_NOUN_CAP[kind];
  const title =
    downloading || info.reason === 'drive-coming'
      ? `Baixando ${noun} do Google Drive…`
      : info.reason === 'drive-off-hybrid'
        ? `${nounCap} no Google Drive`
        : info.reason === 'drive-missing' || info.reason === 'drive-stuck'
          ? `${nounCap} ainda não baixado`
          : info.reason === 'locked'
            ? `${nounCap} protegido`
            : PLAIN_UNAVAILABLE[kind];

  const handleDownloadNow = () => {
    setDownloading(true);
    void fetchDriveMediaNow(mediaId).then((status) => {
      setDownloading(false);
      if (status === 'needs-auth') {
        dispatchOpenSync();
      } else if (status === 'not-found') {
        dispatchRequestMediaSync({ manual: true, mediaIds: [mediaId] });
      }
    });
  };

  const handleSearchDrive = () => {
    setChecking(true);
    dispatchRequestMediaSync({ manual: true, mediaIds: [mediaId] });
    window.setTimeout(() => setChecking(false), 2000);
  };

  return (
    <div className="pore-media-placeholder pore-media-placeholder--rich" role="status">
      <strong className="pore-media-placeholder-title">{title}</strong>
      <span className="pore-media-placeholder-detail">{info.message}</span>
      {info.reason === 'drive-off-hybrid' || info.reason === 'local-only' ? (
        <button type="button" className="pore-media-placeholder-btn" onClick={dispatchOpenSync}>
          Conectar Google Drive
        </button>
      ) : info.reason === 'drive-coming' || info.reason === 'drive-stuck' ? (
        <button
          type="button"
          className="pore-media-placeholder-btn"
          disabled={downloading}
          onClick={handleDownloadNow}
        >
          {downloading ? 'Baixando…' : 'Baixar agora'}
        </button>
      ) : info.reason === 'drive-missing' ? (
        <button
          type="button"
          className="pore-media-placeholder-btn"
          disabled={checking}
          onClick={handleSearchDrive}
        >
          {checking ? 'Buscando…' : 'Buscar no Drive'}
        </button>
      ) : null}
    </div>
  );
}

interface ImageBlockViewProps {
  url: string;
  alt: string;
  size: GifSize;
  align: MediaAlignment;
  width?: number;
  editable?: boolean;
  onChange?: (patch: { alt?: string; size?: GifSize; align?: MediaAlignment; width?: number }) => void;
  onEditImage?: () => void;
  onCopyImage?: () => void;
  onRemove?: () => void;
  onBlockDragStart?: (e: DragEvent<HTMLElement>) => void;
  onBlockDragEnd?: () => void;
}

export function ImageBlockView({
  url,
  alt,
  size,
  align,
  width,
  editable = false,
  onChange,
  onEditImage,
  onCopyImage,
  onRemove,
  onBlockDragStart,
  onBlockDragEnd,
}: ImageBlockViewProps) {
  const { url: resolvedUrl, loading, error } = useMediaUrl(url);
  // An animated emoji GIF from the picker that cannot load (offline) shows the copy
  // shipped with the app instead.
  const [useBundled, setUseBundled] = useState(false);
  useEffect(() => setUseBundled(false), [url]);
  const bundledCopy = bundledCopyOf(url);
  const [liveWidth, setLiveWidth] = useState<number | undefined>(width);
  const figureRef = useRef<HTMLElement>(null);
  const resizeCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    setLiveWidth(width);
  }, [width]);

  useEffect(() => {
    return () => {
      resizeCleanupRef.current?.();
      resizeCleanupRef.current = null;
    };
  }, []);

  const startResize = (e: ReactMouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    resizeCleanupRef.current?.();
    const startX = e.clientX;
    const baseWidth = liveWidth ?? figureRef.current?.getBoundingClientRect().width ?? 360;
    let latest = baseWidth;

    const handleMove = (moveEvt: MouseEvent) => {
      latest = Math.round(Math.max(140, Math.min(680, baseWidth + (moveEvt.clientX - startX))));
      setLiveWidth(latest);
    };

    const cleanup = () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
      if (resizeCleanupRef.current === cleanup) resizeCleanupRef.current = null;
    };

    const handleUp = () => {
      cleanup();
      onChange?.({ width: latest });
    };

    resizeCleanupRef.current = cleanup;
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
  };

  const figureStyle = liveWidth ? { width: `${liveWidth}px`, maxWidth: '100%' } : undefined;

  return (
    <div className={`pore-media-align pore-media-align--${align}`}>
      <figure
        ref={figureRef}
        data-media-src={url}
        className={`pore-gif-card${!liveWidth ? ` pore-gif-card--${size}` : ''}`}
        style={figureStyle}
        draggable={editable && Boolean(onBlockDragStart)}
        onDragStart={(e) => {
          const target = e.target as HTMLElement;
          if (target.closest('input, button, .pore-image-resize-handle')) {
            e.preventDefault();
            return;
          }
          onBlockDragStart?.(e);
        }}
        onDragEnd={onBlockDragEnd}
      >
        <div className="pore-image-stage">
          {loading ? (
            <div className="pore-media-placeholder">Carregando imagem…</div>
          ) : error || !resolvedUrl ? (
            <MissingMediaPlaceholder kind="image" src={url} />
          ) : (
            <img
              src={useBundled && bundledCopy ? bundledCopy : resolvedUrl}
              alt={alt || 'Imagem'}
              loading="lazy"
              draggable={false}
              onError={() => {
                if (bundledCopy && !useBundled) setUseBundled(true);
              }}
              onDoubleClick={() => {
                if (editable) onEditImage?.();
              }}
              title={editable && onEditImage ? 'Duplo clique para editar imagem' : undefined}
            />
          )}
          {editable && (
            <div
              className="pore-image-resize-handle"
              onMouseDown={startResize}
              title="Arraste para redimensionar"
              aria-label="Redimensionar imagem"
            />
          )}
        </div>

        {editable ? (
          <figcaption className="pore-gif-bar">
            <input
              type="text"
              className="pore-gif-caption-input"
              value={alt}
              placeholder="Adicionar legenda…"
              onChange={(e) => onChange?.({ alt: e.target.value })}
            />
            <div className="pore-gif-controls">
              {SIZE_LABELS.map((sz) => (
                <button
                  key={sz.id}
                  type="button"
                  className={`pore-gif-size-btn${
                    !liveWidth && size === sz.id ? ' pore-gif-size-btn--active' : ''
                  }`}
                  onClick={() => {
                    setLiveWidth(undefined);
                    onChange?.({ size: sz.id, width: undefined });
                  }}
                >
                  {sz.label}
                </button>
              ))}
              <span className="pore-mini-sep" aria-hidden="true" />
              {ALIGN_LABELS.map((al) => (
                <button
                  key={al.id}
                  type="button"
                  className={`pore-gif-size-btn${
                    align === al.id ? ' pore-gif-size-btn--active' : ''
                  }`}
                  onClick={() => onChange?.({ align: al.id })}
                  title={`Alinhar: ${al.label}`}
                >
                  {al.label}
                </button>
              ))}
              <span className="pore-mini-sep" aria-hidden="true" />
              {onEditImage && (
                <button
                  type="button"
                  className="pore-gif-size-btn pore-img-edit-btn"
                  onClick={onEditImage}
                  title="Editar imagem: cortar, girar, distorcer e ajustar"
                >
                  <CropIcon size={12} />
                  <span>Editar</span>
                </button>
              )}
              {onCopyImage && (
                <button
                  type="button"
                  className="pore-block-remove"
                  onClick={onCopyImage}
                  title="Copiar imagem / bloco (Ctrl+C)"
                  aria-label="Copiar imagem"
                >
                  <CopyIcon size={12} />
                </button>
              )}
              <button
                type="button"
                className="pore-block-remove"
                onClick={() => void downloadMediaSrc(url, alt || 'imagem').catch(() => {})}
                title="Baixar imagem"
                aria-label="Baixar imagem"
              >
                <DownloadIcon size={12} />
              </button>
              {onRemove && (
                <button
                  type="button"
                  className="pore-block-remove"
                  onClick={onRemove}
                  title="Remover imagem"
                  aria-label="Remover imagem"
                >
                  <CloseIcon size={12} />
                </button>
              )}
            </div>
          </figcaption>
        ) : (
          alt && <figcaption className="pore-gif-caption-readonly">{alt}</figcaption>
        )}
      </figure>
    </div>
  );
}

interface AudioBlockViewProps {
  src: string;
  title: string;
  sizeLabel: string;
  editable?: boolean;
  onChangeTitle?: (title: string) => void;
  onRemove?: () => void;
}

export function AudioBlockView({
  src,
  title,
  sizeLabel,
  editable = false,
  onChangeTitle,
  onRemove,
}: AudioBlockViewProps) {
  const { url, loading, error } = useMediaUrl(src);
  const [playbackFailed, setPlaybackFailed] = useState(false);

  useEffect(() => {
    setPlaybackFailed(false);
  }, [url]);

  return (
    <div className="pore-media-card" data-media-src={src}>
      <div className="pore-media-card-head">
        <div className="pore-media-card-meta">
          <span className="pore-file-badge">
            <AudioIcon size={12} />
            <span>Áudio</span>
          </span>
          {editable && onChangeTitle ? (
            <input
              type="text"
              className="pore-media-title-input"
              value={title}
              placeholder="Título do áudio"
              onChange={(e) => onChangeTitle(e.target.value)}
            />
          ) : (
            <span className="pore-media-title-text">{title || 'Áudio'}</span>
          )}
          {sizeLabel && <span className="pore-media-size">{sizeLabel}</span>}
        </div>
        <div className="pore-media-card-actions">
          <button
            type="button"
            className="pore-block-remove"
            onClick={() => void downloadMediaSrc(src, title || 'audio').catch(() => {})}
            title="Baixar áudio"
            aria-label="Baixar áudio"
          >
            <DownloadIcon size={12} />
          </button>
          {editable && onRemove && (
            <button
              type="button"
              className="pore-block-remove"
              onClick={onRemove}
              title="Remover áudio"
              aria-label="Remover áudio"
            >
              <CloseIcon size={12} />
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="pore-media-placeholder">Carregando áudio…</div>
      ) : error || !url ? (
        <MissingMediaPlaceholder kind="audio" src={src} />
      ) : playbackFailed ? (
        <div className="pore-media-placeholder pore-media-placeholder--rich" role="status">
          <span className="pore-media-placeholder-detail">
            Este aparelho não conseguiu reproduzir este áudio.
          </span>
          <button
            type="button"
            className="pore-media-placeholder-btn"
            onClick={() => void downloadMediaSrc(src, title || 'audio').catch(() => {})}
          >
            Baixar áudio
          </button>
        </div>
      ) : (
        <audio
          className="pore-audio-player"
          controls
          preload="metadata"
          src={url}
          onError={() => setPlaybackFailed(true)}
        />
      )}
    </div>
  );
}

interface VideoBlockViewProps {
  src: string;
  title: string;
  size: GifSize;
  editable?: boolean;
  onChange?: (patch: { title?: string; size?: GifSize }) => void;
  onRemove?: () => void;
}

export function VideoBlockView({
  src,
  title,
  size,
  editable = false,
  onChange,
  onRemove,
}: VideoBlockViewProps) {
  const ytId = extractYouTubeId(src);
  const vimeoId = extractVimeoId(src);
  const isEmbed = Boolean(ytId || vimeoId);
  const { url, loading, error } = useMediaUrl(isEmbed ? '' : src);
  const [playbackFailed, setPlaybackFailed] = useState(false);

  useEffect(() => {
    setPlaybackFailed(false);
  }, [url]);

  return (
    <figure className={`pore-video-card pore-gif-card--${size}`} data-media-src={src}>
      {ytId ? (
        <div className="pore-video-embed">
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${ytId}`}
            title={title || 'Vídeo do YouTube'}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
      ) : vimeoId ? (
        <div className="pore-video-embed">
          <iframe
            src={`https://player.vimeo.com/video/${vimeoId}`}
            title={title || 'Vídeo do Vimeo'}
            allow="autoplay; fullscreen; picture-in-picture"
            allowFullScreen
          />
        </div>
      ) : loading ? (
        <div className="pore-media-placeholder">Carregando vídeo…</div>
      ) : error || !url ? (
        <MissingMediaPlaceholder kind="video" src={src} />
      ) : playbackFailed ? (
        <div className="pore-media-placeholder pore-media-placeholder--rich" role="status">
          <span className="pore-media-placeholder-detail">
            Este aparelho não conseguiu reproduzir este vídeo.
          </span>
          <button
            type="button"
            className="pore-media-placeholder-btn"
            onClick={() => void downloadMediaSrc(src, title || 'video').catch(() => {})}
          >
            Baixar vídeo
          </button>
        </div>
      ) : (
        <video
          className="pore-video-player"
          controls
          playsInline
          preload="metadata"
          src={url}
          onError={() => setPlaybackFailed(true)}
        />
      )}

      {editable ? (
        <figcaption className="pore-gif-bar">
          <span className="pore-file-badge">
            <VideoIcon size={12} />
            <span>Vídeo</span>
          </span>
          <input
            type="text"
            className="pore-gif-caption-input"
            value={title}
            placeholder="Legenda do vídeo…"
            onChange={(e) => onChange?.({ title: e.target.value })}
          />
          <div className="pore-gif-controls">
            {SIZE_LABELS.map((sz) => (
              <button
                key={sz.id}
                type="button"
                className={`pore-gif-size-btn${
                  size === sz.id ? ' pore-gif-size-btn--active' : ''
                }`}
                onClick={() => onChange?.({ size: sz.id })}
              >
                {sz.label}
              </button>
            ))}
            {!isEmbed && (
              <button
                type="button"
                className="pore-block-remove"
                onClick={() => void downloadMediaSrc(src, title || 'video').catch(() => {})}
                title="Baixar vídeo"
                aria-label="Baixar vídeo"
              >
                <DownloadIcon size={12} />
              </button>
            )}
            {onRemove && (
              <button
                type="button"
                className="pore-block-remove"
                onClick={onRemove}
                title="Remover vídeo"
                aria-label="Remover vídeo"
              >
                <CloseIcon size={12} />
              </button>
            )}
          </div>
        </figcaption>
      ) : (
        title && <figcaption className="pore-gif-caption-readonly">{title}</figcaption>
      )}
    </figure>
  );
}

const FileContent = lazy(() => import('./FilePreview').then((m) => ({ default: m.FileContent })));

const KIND_MIMES: Record<AttachmentKind, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  excel: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  md: 'text/markdown',
  file: '',
};

interface FileBlockViewProps {
  kind: AttachmentKind;
  src: string;
  name: string;
  sizeLabel: string;
  editable?: boolean;
  onRemove?: () => void;
  onInsertMarkdown?: (markdown: string) => void;
  onConvertExcelToTable?: (table: {
    headers: string[];
    alignments: TableAlignment[];
    rows: string[][];
  }) => void;
  onOpenAsNewNote?: (title: string, content: string) => void;
}

/** A file on a page: one line that opens into the file itself. */
export function FileBlockView({
  kind,
  src,
  name,
  sizeLabel,
  editable = false,
  onRemove,
  ...actions
}: FileBlockViewProps) {
  const [expanded, setExpanded] = useState(false);
  const like = { name, mime: KIND_MIMES[kind] };

  return (
    <div className="pore-file-card" data-media-src={src}>
      <div className="pore-file-card-head">
        <div className="pore-file-card-info">
          <span className="pore-file-badge">
            <FileGlyph item={like} size={12} />
            <span>{fileBadgeOf(like)}</span>
          </span>
          <span className="pore-file-name">{name}</span>
          {sizeLabel && <span className="pore-media-size">{sizeLabel}</span>}
        </div>
        <div className="pore-file-card-actions">
          {kind === 'pdf' && (
            <button
              type="button"
              className="pore-file-btn pore-file-btn--study"
              aria-label="Estudar lado a lado"
              onClick={() => dispatchOpenStudyPdf({ src, name })}
              title="Abrir PDF lado a lado com a nota para fichamento e flashcards"
            >
              <SplitPaneIcon size={12} />
              <span>Estudar lado a lado</span>
            </button>
          )}
          <button
            type="button"
            className="pore-file-btn"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
          >
            {expanded ? 'Recolher' : 'Visualizar'}
          </button>
          <button
            type="button"
            className="pore-file-btn"
            onClick={() => void downloadMediaSrc(src, name).catch(() => {})}
            title="Baixar arquivo"
            aria-label="Baixar arquivo"
          >
            <DownloadIcon size={12} />
          </button>
          {editable && onRemove && (
            <button
              type="button"
              className="pore-block-remove"
              onClick={onRemove}
              title="Remover anexo"
              aria-label="Remover anexo"
            >
              <CloseIcon size={12} />
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <div className="pore-file-preview">
          <Suspense fallback={<div className="pore-media-placeholder">Abrindo…</div>}>
            <FileContent
              file={{ key: src, name, mime: like.mime, size: 0, load: () => resolveSrcToBlob(src) }}
              {...actions}
            />
          </Suspense>
        </div>
      )}
    </div>
  );
}

interface LinkBookmarkViewProps {
  url: string;
  title: string;
  description: string;
  editable?: boolean;
  disablePreview?: boolean;
  onChange?: (patch: { url?: string; title?: string; description?: string }) => void;
  onRemove?: () => void;
}

export function LinkBookmarkView({
  url,
  title,
  description,
  editable = false,
  disablePreview = false,
  onChange,
  onRemove,
}: LinkBookmarkViewProps) {
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [faviconFailed, setFaviconFailed] = useState(false);
  const previewState = useLinkPreview(url, !editing && !disablePreview);
  const preview = previewState.status === 'ready' ? previewState.preview : null;
  const autoFilledFor = useRef<string | null>(null);

  const domain = getUrlHost(url);
  const titleIsPlaceholder = !title.trim() || title.trim() === url;

  // Fill in a card that only has its URL with the page's own title/description, once,
  // so the note keeps readable text even offline.
  useEffect(() => {
    if (!editable || !onChange || !preview || autoFilledFor.current === url) return;
    autoFilledFor.current = url;
    if (!titleIsPlaceholder) return;
    const patch: { title?: string; description?: string } = {};
    if (preview.title && preview.title !== domain) patch.title = preview.title;
    if (!description.trim() && preview.description) patch.description = preview.description;
    if (patch.title || patch.description) onChange(patch);
  }, [description, domain, editable, onChange, preview, titleIsPlaceholder, url]);

  useEffect(() => {
    setImageFailed(false);
    setFaviconFailed(false);
  }, [url]);

  const shownTitle = titleIsPlaceholder ? preview?.title || domain : title;
  const shownDescription = description || preview?.description || '';
  const image = preview?.image && !imageFailed ? preview.image : '';
  const favicon = preview?.favicon && !faviconFailed ? preview.favicon : '';
  const siteLabel = preview?.siteName && preview.siteName !== domain ? `${preview.siteName} · ${domain}` : domain;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore
    }
  };

  if (editable && editing) {
    return (
      <div className="pore-link-card pore-link-card--editing">
        <input
          type="text"
          className="pore-link-edit-input"
          value={title}
          placeholder="Título do link"
          onChange={(e) => onChange?.({ title: e.target.value })}
        />
        <input
          type="text"
          className="pore-link-edit-input"
          value={description}
          placeholder="Descrição opcional"
          onChange={(e) => onChange?.({ description: e.target.value })}
        />
        <input
          type="url"
          className="pore-link-edit-input"
          value={url}
          placeholder="https://..."
          onChange={(e) => onChange?.({ url: e.target.value })}
        />
        <div className="pore-link-edit-actions">
          <button type="button" className="pore-file-btn" onClick={() => setEditing(false)}>
            Concluir
          </button>
        </div>
      </div>
    );
  }

  const safeUrl = isSafeLinkUrl(url) ? url.trim() : '';

  const cardMainContent = (
    <>
      <div className="pore-link-card-text">
        <div className="pore-link-card-title">{shownTitle}</div>
        {shownDescription ? (
          <div className="pore-link-card-desc">{shownDescription}</div>
        ) : previewState.status === 'loading' ? (
          <div className="pore-link-card-desc pore-link-card-desc--loading">Carregando prévia…</div>
        ) : null}
        <div className="pore-link-card-domain">
          {favicon ? (
            <img
              src={favicon}
              alt=""
              width={14}
              height={14}
              referrerPolicy="no-referrer"
              onError={() => setFaviconFailed(true)}
            />
          ) : (
            <LinkIcon size={12} />
          )}
          <span>{siteLabel}</span>
        </div>
      </div>
      {image && (
        <img
          className="pore-link-card-thumb"
          src={image}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImageFailed(true)}
        />
      )}
    </>
  );

  return (
    <div
      className={`pore-link-card${image ? ' has-image' : ''}${
        previewState.status === 'loading' ? ' is-loading' : ''
      }`}
    >
      {safeUrl ? (
        <a
          href={safeUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="pore-link-card-main"
        >
          {cardMainContent}
        </a>
      ) : (
        <div className="pore-link-card-main" aria-disabled="true" title="URL inválida ou bloqueada">
          {cardMainContent}
        </div>
      )}
      <div className="pore-link-card-tools">
        <button
          type="button"
          className="pore-block-remove"
          onClick={handleCopy}
          title="Copiar URL"
          aria-label="Copiar URL"
        >
          {copied ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
        </button>
        {editable && (
          <button
            type="button"
            className="pore-file-btn"
            onClick={() => setEditing(true)}
          >
            Editar
          </button>
        )}
        {editable && onRemove && (
          <button
            type="button"
            className="pore-block-remove"
            onClick={onRemove}
            title="Remover cartão de link"
            aria-label="Remover link"
          >
            <CloseIcon size={12} />
          </button>
        )}
      </div>
    </div>
  );
}
