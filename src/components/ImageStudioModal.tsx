import { randomToken } from '../lib/randomId';
import '../styles/lazy-modals.css';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { usePresence } from '../hooks/usePresence';
import {
  ASPECT_RATIOS,
  DEFAULT_IMAGE_TRANSFORM,
  canvasToPngBlob,
  clampCropRect,
  isDefaultImageTransform,
  renderOrientedSourceCanvas,
  renderTransformedImageToCanvas,
  summarizeImageTransform,
  type AspectPreset,
  type CropRect,
  type ImageAnnotationItem,
  type ImageAnnotationTool,
  type ImageTransformState,
} from '../lib/imageTransform';
import { resolveSrcToBlob } from '../lib/mediaStore';
import {
  ArrowUpRightIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  CropIcon,
  DownloadIcon,
  FlipHorizontalIcon,
  FlipVerticalIcon,
  HighlightIcon,
  PenIcon,
  PixelateBlurIcon,
  PlusIcon,
  RedoIcon,
  RotateCcwIcon,
  RotateCwIcon,
  SlidersAdjustIcon,
  TypeIcon,
  UndoIcon,
  WarpPerspectiveIcon,
} from './Icons';
import { SegmentedControl } from './SegmentedControl';

export interface ImageStudioTarget {
  noteId: string;
  gifIndex: number;
  url: string;
  alt: string;
}

interface ImageStudioModalProps {
  target: ImageStudioTarget | null;
  readOnly?: boolean;
  onApply: (result: { blob: Blob; summary: string; asCopy: boolean }) => Promise<void>;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

type StudioTab = 'crop' | 'rotate' | 'distort' | 'adjust' | 'annotate';

const ANNOT_COLORS = ['#ef4444', '#eab308', '#22c55e', '#3b82f6', '#ffffff', '#18181b'];

const ANNOT_TOOLS: { id: ImageAnnotationTool; label: string }[] = [
  { id: 'arrow', label: 'Seta' },
  { id: 'pen', label: 'Caneta' },
  { id: 'highlighter', label: 'Marca-texto' },
  { id: 'rect', label: 'Retângulo' },
  { id: 'ellipse', label: 'Círculo' },
  { id: 'pixelate', label: 'Tarja Mosaico' },
  { id: 'text', label: 'Texto' },
];

interface FilterPreset {
  id: string;
  label: string;
  patch: Partial<ImageTransformState>;
}

const STUDIO_TABS: { value: StudioTab; label: string }[] = [
  { value: 'crop', label: 'Cortar' },
  { value: 'rotate', label: 'Girar' },
  { value: 'distort', label: 'Distorcer' },
  { value: 'adjust', label: 'Ajustes' },
  { value: 'annotate', label: 'Anotar' },
];

const ASPECT_OPTIONS: { id: AspectPreset; label: string }[] = [
  { id: 'free', label: 'Livre' },
  { id: '1:1', label: '1:1' },
  { id: '16:9', label: '16:9' },
  { id: '4:3', label: '4:3' },
  { id: '3:2', label: '3:2' },
  { id: '9:16', label: '9:16' },
];

const FILTER_PRESETS: FilterPreset[] = [
  {
    id: 'original',
    label: 'Original',
    patch: {
      brightness: 100,
      contrast: 100,
      saturation: 100,
      hue: 0,
      sepia: 0,
      grayscale: 0,
      invert: 0,
      blur: 0,
    },
  },
  {
    id: 'bw',
    label: 'P&B Forte',
    patch: {
      grayscale: 100,
      contrast: 128,
      brightness: 104,
      saturation: 100,
      sepia: 0,
      invert: 0,
      hue: 0,
      blur: 0,
    },
  },
  {
    id: 'doc',
    label: 'Doc Nítido',
    patch: {
      grayscale: 100,
      contrast: 145,
      brightness: 114,
      saturation: 100,
      sepia: 0,
      invert: 0,
      hue: 0,
      blur: 0,
    },
  },
  {
    id: 'sepia',
    label: 'Sépia',
    patch: {
      sepia: 75,
      contrast: 108,
      brightness: 102,
      saturation: 90,
      grayscale: 0,
      invert: 0,
      hue: 0,
      blur: 0,
    },
  },
  {
    id: 'cinema',
    label: 'Cinema Frio',
    patch: {
      contrast: 115,
      saturation: 85,
      hue: -14,
      brightness: 98,
      sepia: 0,
      grayscale: 0,
      invert: 0,
      blur: 0,
    },
  },
  {
    id: 'vintage',
    label: 'Vintage',
    patch: {
      sepia: 38,
      contrast: 94,
      brightness: 106,
      saturation: 78,
      hue: 8,
      grayscale: 0,
      invert: 0,
      blur: 0,
    },
  },
  {
    id: 'invert',
    label: 'Negativo',
    patch: {
      invert: 100,
      contrast: 105,
      brightness: 100,
      saturation: 100,
      sepia: 0,
      grayscale: 0,
      hue: 0,
      blur: 0,
    },
  },
];

const MAX_STUDIO_HISTORY = 40;

function SliderControl({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  defaultValue,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  defaultValue: number;
  onChange: (value: number) => void;
}) {
  const modified = value !== defaultValue;
  return (
    <div className="image-studio-slider">
      <div className="image-studio-slider-head">
        <button
          type="button"
          className="image-studio-slider-label"
          onClick={() => modified && onChange(defaultValue)}
          title={modified ? 'Clique para restaurar padrão' : undefined}
        >
          <span>{label}</span>
          {modified && <span className="image-studio-reset-dot" aria-hidden="true" />}
        </button>
        <span className="image-studio-slider-val">
          {value}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

/**
 * Interactive offline Canvas studio for cropping, rotating, flipping, distorting, and toning images.
 */
export function ImageStudioModal({
  target,
  readOnly = false,
  onApply,
  onNotify,
  onClose,
}: ImageStudioModalProps) {
  const open = Boolean(target);
  const { mounted, stage } = usePresence(open, 210);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, open);

  const [tab, setTab] = useState<StudioTab>('crop');
  const [state, setState] = useState<ImageTransformState>(DEFAULT_IMAGE_TRANSFORM);
  const [past, setPast] = useState<ImageTransformState[]>([]);
  const [future, setFuture] = useState<ImageTransformState[]>([]);
  const lastCoalesceRef = useRef<{ key: string; at: number } | null>(null);

  const [sourceImg, setSourceImg] = useState<HTMLImageElement | null>(null);
  const [loadingImg, setLoadingImg] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [applying, setApplying] = useState(false);
  const [outputDims, setOutputDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [annotTool, setAnnotTool] = useState<ImageAnnotationTool>('arrow');
  const [annotColor, setAnnotColor] = useState<string>('#ef4444');
  const [annotSize, setAnnotSize] = useState<number>(4);
  const [annotText, setAnnotText] = useState<string>('');
  const [draftAnnotation, setDraftAnnotation] = useState<ImageAnnotationItem | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const cropBaseCanvasRef = useRef<HTMLCanvasElement>(null);
  const cropShellRef = useRef<HTMLDivElement>(null);

  // Load target image via local mediaStore Blob or crossOrigin fetch
  useEffect(() => {
    if (!target) {
      setSourceImg(null);
      setLoadError(null);
      return;
    }
    let cancelled = false;
    let objUrl: string | null = null;
    setLoadingImg(true);
    setLoadError(null);
    setState(DEFAULT_IMAGE_TRANSFORM);
    setPast([]);
    setFuture([]);
    lastCoalesceRef.current = null;
    setCompareOriginal(false);
    setTab('crop');

    const loadImageElement = (src: string, crossOrigin?: string): Promise<HTMLImageElement> =>
      new Promise((resolve, reject) => {
        const img = new Image();
        if (crossOrigin) img.crossOrigin = crossOrigin;
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Falha ao carregar imagem no editor.'));
        img.src = src;
      });

    (async () => {
      try {
        const blob = await resolveSrcToBlob(target.url);
        if (cancelled) return;
        let loaded: HTMLImageElement;
        if (blob) {
          objUrl = URL.createObjectURL(blob);
          loaded = await loadImageElement(objUrl);
        } else {
          loaded = await loadImageElement(target.url, 'anonymous');
        }
        if (cancelled) return;
        setSourceImg(loaded);
        setLoadingImg(false);
      } catch (err) {
        if (cancelled) return;
        setLoadError(
          err instanceof Error
            ? err.message
            : 'Não foi possível decodificar esta imagem para edição (origem externa bloqueada).',
        );
        setLoadingImg(false);
      }
    })();

    return () => {
      cancelled = true;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [target]);

  const commitState = useCallback(
    (updater: (prev: ImageTransformState) => ImageTransformState, coalesceKey?: string) => {
      setState((prev) => {
        const next = updater(prev);
        const now = Date.now();
        const shouldCoalesce =
          Boolean(coalesceKey) &&
          lastCoalesceRef.current?.key === coalesceKey &&
          now - (lastCoalesceRef.current?.at ?? 0) < 600;

        if (!shouldCoalesce) {
          setPast((p) => [...p.slice(-(MAX_STUDIO_HISTORY - 1)), prev]);
        }
        lastCoalesceRef.current = coalesceKey ? { key: coalesceKey, at: now } : null;
        setFuture([]);
        return next;
      });
    },
    [],
  );

  const handleStudioUndo = useCallback(() => {
    setPast((prevPast) => {
      if (prevPast.length === 0) return prevPast;
      const previous = prevPast[prevPast.length - 1];
      setState((curr) => {
        setFuture((prevFuture) => [...prevFuture, curr]);
        return previous;
      });
      lastCoalesceRef.current = null;
      return prevPast.slice(0, -1);
    });
  }, []);

  const handleStudioRedo = useCallback(() => {
    setFuture((prevFuture) => {
      if (prevFuture.length === 0) return prevFuture;
      const next = prevFuture[prevFuture.length - 1];
      setState((curr) => {
        setPast((prevPast) => [...prevPast.slice(-(MAX_STUDIO_HISTORY - 1)), curr]);
        return next;
      });
      lastCoalesceRef.current = null;
      return prevFuture.slice(0, -1);
    });
  }, []);

  const renderFinalBlob = useCallback(async (): Promise<{ blob: Blob; canvas: HTMLCanvasElement }> => {
    if (!sourceImg) throw new Error('Nenhuma imagem carregada.');
    const canvas = renderTransformedImageToCanvas(sourceImg, state, { maxDimension: 1800 });
    const blob = await canvasToPngBlob(canvas);
    return { blob, canvas };
  }, [sourceImg, state]);

  const handleCopyPng = useCallback(async () => {
    if (!sourceImg) return;
    try {
      const { blob } = await renderFinalBlob();
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        onNotify('Imagem editada copiada para a área de transferência (Ctrl+C)');
      } else {
        onNotify('Área de transferência sem suporte a PNG direto neste navegador');
      }
    } catch {
      onNotify('Não foi possível copiar a imagem');
    }
  }, [onNotify, renderFinalBlob, sourceImg]);

  const handleDownloadPng = useCallback(async () => {
    if (!sourceImg || !target) return;
    try {
      const { blob } = await renderFinalBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const base = (target.alt || 'imagem').replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 32) || 'imagem';
      a.download = `${base}-editada.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      onNotify('PNG editado baixado');
    } catch {
      onNotify('Falha ao exportar PNG');
    }
  }, [onNotify, renderFinalBlob, sourceImg, target]);

  const handleCommitAction = useCallback(
    async (asCopy: boolean) => {
      if (!sourceImg || applying || readOnly) return;
      setApplying(true);
      try {
        const { blob } = await renderFinalBlob();
        await onApply({
          blob,
          summary: summarizeImageTransform(state),
          asCopy,
        });
        onClose();
      } catch {
        onNotify('Erro ao processar imagem editada.');
      } finally {
        setApplying(false);
      }
    },
    [applying, onApply, onClose, onNotify, readOnly, renderFinalBlob, sourceImg, state],
  );

  // Keyboard shortcuts inside studio: Esc, Ctrl+Z, Ctrl+Shift+C / Ctrl+Shift+Z / Ctrl+Y, Ctrl+C
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        handleStudioUndo();
        return;
      }
      if ((key === 'c' && e.shiftKey) || (key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        e.stopPropagation();
        handleStudioRedo();
        return;
      }
      if (key === 'c' && !e.shiftKey) {
        if (document.activeElement instanceof HTMLInputElement) return;
        e.preventDefault();
        e.stopPropagation();
        void handleCopyPng();
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [handleCopyPng, handleStudioRedo, handleStudioUndo, onClose, open]);

  // Oriented dimensions for accurate aspect-ratio crop clamping
  const orientedAspect = useMemo(() => {
    if (!sourceImg) return 1;
    const w = sourceImg.naturalWidth || sourceImg.width || 1;
    const h = sourceImg.naturalHeight || sourceImg.height || 1;
    const rotated = state.quarterTurns === 1 || state.quarterTurns === 3;
    return rotated ? h / w : w / h;
  }, [sourceImg, state.quarterTurns]);

  // Draw live stage canvas preview
  useEffect(() => {
    if (!sourceImg) return;
    if (tab === 'crop' && !compareOriginal) {
      const cropCanvas = cropBaseCanvasRef.current;
      if (!cropCanvas) return;
      const oriented = renderOrientedSourceCanvas(
        sourceImg,
        state.quarterTurns,
        state.flipH,
        state.flipV,
        960,
      );
      cropCanvas.width = oriented.width;
      cropCanvas.height = oriented.height;
      const ctx = cropCanvas.getContext('2d');
      ctx?.drawImage(oriented, 0, 0);
      setOutputDims({
        w: Math.max(1, Math.round(oriented.width * state.crop.w)),
        h: Math.max(1, Math.round(oriented.height * state.crop.h)),
      });
      return;
    }

    const previewCanvas = previewCanvasRef.current;
    if (!previewCanvas) return;
    const effectiveState = compareOriginal ? DEFAULT_IMAGE_TRANSFORM : state;
    const rendered = renderTransformedImageToCanvas(sourceImg, effectiveState, {
      maxDimension: 960,
      extraDraftAnnotation: compareOriginal ? null : draftAnnotation,
    });
    previewCanvas.width = rendered.width;
    previewCanvas.height = rendered.height;
    const ctx = previewCanvas.getContext('2d');
    ctx?.drawImage(rendered, 0, 0);
    setOutputDims({ w: rendered.width, h: rendered.height });
  }, [compareOriginal, draftAnnotation, sourceImg, state, tab]);

  const startAnnotPointer = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (tab !== 'annotate' || compareOriginal || !previewCanvasRef.current) return;
    e.preventDefault();
    const canvas = previewCanvasRef.current;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const toNorm = (cx: number, cy: number): [number, number] => [
      Math.max(0, Math.min(1, (cx - rect.left) / rect.width)),
      Math.max(0, Math.min(1, (cy - rect.top) / rect.height)),
    ];

    const [sx, sy] = toNorm(e.clientX, e.clientY);
    const id = `ann_${Date.now().toString(36)}_${randomToken(4)}`;

    if (annotTool === 'text') {
      const label = annotText.trim() || 'Nota';
      const item: ImageAnnotationItem = {
        id,
        tool: 'text',
        color: annotColor,
        size: annotSize,
        x1: sx,
        y1: sy,
        text: label,
      };
      commitState((prev) => ({ ...prev, annotations: [...prev.annotations, item] }));
      return;
    }

    let latestItem: ImageAnnotationItem =
      annotTool === 'pen' || annotTool === 'highlighter'
        ? { id, tool: annotTool, color: annotColor, size: annotSize, points: [[sx, sy]] }
        : {
            id,
            tool: annotTool,
            color: annotColor,
            size: annotSize,
            x1: sx,
            y1: sy,
            x2: sx,
            y2: sy,
          };

    setDraftAnnotation(latestItem);

    const handleMove = (mv: PointerEvent) => {
      const [nx, ny] = toNorm(mv.clientX, mv.clientY);
      if (latestItem.tool === 'pen' || latestItem.tool === 'highlighter') {
        latestItem = {
          ...latestItem,
          points: [...(latestItem.points ?? []), [nx, ny]],
        };
      } else {
        latestItem = { ...latestItem, x2: nx, y2: ny };
      }
      setDraftAnnotation(latestItem);
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      setDraftAnnotation(null);
      const valid =
        latestItem.tool === 'pen' || latestItem.tool === 'highlighter'
          ? (latestItem.points?.length ?? 0) >= 1
          : Math.hypot(
              (latestItem.x2 ?? 0) - (latestItem.x1 ?? 0),
              (latestItem.y2 ?? 0) - (latestItem.y1 ?? 0),
            ) >= 0.012;
      if (valid) {
        commitState((prev) => ({
          ...prev,
          annotations: [...prev.annotations, latestItem],
        }));
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  // Interactive crop drag (move box or resize from 4 corners)
  const startCropDrag = (
    e: ReactPointerEvent<HTMLElement>,
    mode: 'move' | 'nw' | 'ne' | 'sw' | 'se',
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const shell = cropShellRef.current;
    if (!shell) return;
    const rect = shell.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const startX = e.clientX;
    const startY = e.clientY;
    const initialCrop = { ...state.crop };
    const ratio = ASPECT_RATIOS[state.aspectPreset];
    const coalesceId = `crop:${Date.now()}`;

    const handleMove = (mv: PointerEvent) => {
      const dx = (mv.clientX - startX) / rect.width;
      const dy = (mv.clientY - startY) / rect.height;
      let next: CropRect = { ...initialCrop };

      if (mode === 'move') {
        next.x = Math.max(0, Math.min(1 - initialCrop.w, initialCrop.x + dx));
        next.y = Math.max(0, Math.min(1 - initialCrop.h, initialCrop.y + dy));
      } else {
        if (mode === 'nw' || mode === 'sw') {
          const maxLeft = initialCrop.x + initialCrop.w - 0.06;
          next.x = Math.max(0, Math.min(maxLeft, initialCrop.x + dx));
          next.w = initialCrop.x + initialCrop.w - next.x;
        } else {
          next.w = Math.max(0.06, Math.min(1 - initialCrop.x, initialCrop.w + dx));
        }

        if (mode === 'nw' || mode === 'ne') {
          const maxTop = initialCrop.y + initialCrop.h - 0.06;
          next.y = Math.max(0, Math.min(maxTop, initialCrop.y + dy));
          next.h = initialCrop.y + initialCrop.h - next.y;
        } else {
          next.h = Math.max(0.06, Math.min(1 - initialCrop.y, initialCrop.h + dy));
        }
        next = clampCropRect(next, ratio, orientedAspect);
      }

      commitState((prev) => ({ ...prev, crop: next }), coalesceId);
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  if (!mounted || !target) return null;

  const modified = !isDefaultImageTransform(state);

  return (
    <div
      className="picker-backdrop"
      data-motion={stage}
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        className="picker-popover image-studio-modal"
        data-motion={stage}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Estúdio de edição de imagem"
      >
        <div className="picker-header">
          <span className="version-modal-title">
            <CropIcon size={14} />
            <span className="modal-title-text">
              Estúdio de Imagem · {target.alt || 'Sem legenda'}
            </span>
          </span>

          <div className="picker-header-right">
            <button
              type="button"
              className="spec-chip"
              onClick={handleStudioUndo}
              disabled={past.length === 0}
              title="Desfazer alteração na imagem (Ctrl+Z)"
            >
              <UndoIcon size={12} />
              <span>Desfazer</span>
            </button>
            <button
              type="button"
              className="spec-chip"
              onClick={handleStudioRedo}
              disabled={future.length === 0}
              title="Voltar o que foi desfeito (Ctrl+Shift+C)"
            >
              <RedoIcon size={12} />
              <span>Refazer</span>
            </button>
            <button
              type="button"
              className="spec-chip"
              disabled={!modified}
              onClick={() => commitState(() => DEFAULT_IMAGE_TRANSFORM)}
              title="Restaurar imagem original"
            >
              Resetar tudo
            </button>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
              <CloseIcon size={14} />
            </button>
          </div>
        </div>

        <div className="image-studio-subbar">
          <SegmentedControl
            options={STUDIO_TABS}
            value={tab}
            onChange={setTab}
            ariaLabel="Ferramentas de imagem"
          />
          <div className="image-studio-subbar-meta">
            {outputDims.w > 0 && (
              <span className="image-studio-dims">
                {outputDims.w} × {outputDims.h} px
              </span>
            )}
            <button
              type="button"
              className={`spec-chip${compareOriginal ? ' is-active' : ''}`}
              onPointerDown={() => setCompareOriginal(true)}
              onPointerUp={() => setCompareOriginal(false)}
              onPointerLeave={() => setCompareOriginal(false)}
              onPointerCancel={() => setCompareOriginal(false)}
              disabled={!sourceImg || !modified}
              title="Segure para comparar com a imagem original"
            >
              Segurar p/ comparar
            </button>
          </div>
        </div>

        <div className="image-studio-body">
          <div className="image-studio-stage">
            {loadingImg ? (
              <div className="picker-empty">Carregando imagem em alta qualidade…</div>
            ) : loadError ? (
              <div className="picker-empty">{loadError}</div>
            ) : tab === 'crop' && !compareOriginal ? (
              <div ref={cropShellRef} className="image-studio-canvas-shell">
                <canvas ref={cropBaseCanvasRef} className="image-studio-canvas" />
                <div className="image-crop-overlay">
                  <div
                    className="image-crop-box"
                    style={{
                      left: `${state.crop.x * 100}%`,
                      top: `${state.crop.y * 100}%`,
                      width: `${state.crop.w * 100}%`,
                      height: `${state.crop.h * 100}%`,
                    }}
                    onPointerDown={(e) => startCropDrag(e, 'move')}
                  >
                    <div className="image-crop-grid" aria-hidden="true" />
                    <button
                      type="button"
                      className="image-crop-handle is-nw"
                      onPointerDown={(e) => startCropDrag(e, 'nw')}
                      aria-label="Ajustar canto superior esquerdo"
                    />
                    <button
                      type="button"
                      className="image-crop-handle is-ne"
                      onPointerDown={(e) => startCropDrag(e, 'ne')}
                      aria-label="Ajustar canto superior direito"
                    />
                    <button
                      type="button"
                      className="image-crop-handle is-sw"
                      onPointerDown={(e) => startCropDrag(e, 'sw')}
                      aria-label="Ajustar canto inferior esquerdo"
                    />
                    <button
                      type="button"
                      className="image-crop-handle is-se"
                      onPointerDown={(e) => startCropDrag(e, 'se')}
                      aria-label="Ajustar canto inferior direito"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="image-studio-canvas-shell">
                <canvas
                  ref={previewCanvasRef}
                  className={`image-studio-canvas${
                    tab === 'annotate' && !compareOriginal ? ' is-annotating' : ''
                  }`}
                  onPointerDown={startAnnotPointer}
                />
              </div>
            )}
          </div>

          <aside className="image-studio-controls">
            {tab === 'crop' && (
              <div className="image-studio-panel">
                <div className="image-studio-section-title">
                  <CropIcon size={14} />
                  <span>Proporção de corte</span>
                </div>
                <div className="image-studio-presets">
                  {ASPECT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`spec-chip${state.aspectPreset === opt.id ? ' is-active' : ''}`}
                      onClick={() =>
                        commitState((prev) => ({
                          ...prev,
                          aspectPreset: opt.id,
                          crop: clampCropRect(prev.crop, ASPECT_RATIOS[opt.id], orientedAspect),
                        }))
                      }
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="spec-chip"
                  onClick={() =>
                    commitState((prev) => ({
                      ...prev,
                      aspectPreset: 'free',
                      crop: { x: 0, y: 0, w: 1, h: 1 },
                    }))
                  }
                >
                  Restaurar enquadramento completo
                </button>
                <p className="image-studio-hint">
                  Arraste as bordas ou o centro da moldura sobre a imagem para cortar com precisão.
                </p>
              </div>
            )}

            {tab === 'rotate' && (
              <div className="image-studio-panel">
                <div className="image-studio-section-title">
                  <RotateCwIcon size={14} />
                  <span>Giro & Espelhamento</span>
                </div>
                <div className="image-studio-presets">
                  <button
                    type="button"
                    className="spec-chip"
                    onClick={() =>
                      commitState((prev) => ({
                        ...prev,
                        quarterTurns: (((prev.quarterTurns + 3) % 4) as 0 | 1 | 2 | 3),
                      }))
                    }
                  >
                    <RotateCcwIcon size={12} />
                    <span>-90°</span>
                  </button>
                  <button
                    type="button"
                    className="spec-chip"
                    onClick={() =>
                      commitState((prev) => ({
                        ...prev,
                        quarterTurns: (((prev.quarterTurns + 1) % 4) as 0 | 1 | 2 | 3),
                      }))
                    }
                  >
                    <RotateCwIcon size={12} />
                    <span>+90°</span>
                  </button>
                  <button
                    type="button"
                    className="spec-chip"
                    onClick={() =>
                      commitState((prev) => ({
                        ...prev,
                        quarterTurns: (((prev.quarterTurns + 2) % 4) as 0 | 1 | 2 | 3),
                      }))
                    }
                  >
                    180°
                  </button>
                  <button
                    type="button"
                    className={`spec-chip${state.flipH ? ' is-active' : ''}`}
                    onClick={() => commitState((prev) => ({ ...prev, flipH: !prev.flipH }))}
                  >
                    <FlipHorizontalIcon size={12} />
                    <span>Espelhar H</span>
                  </button>
                  <button
                    type="button"
                    className={`spec-chip${state.flipV ? ' is-active' : ''}`}
                    onClick={() => commitState((prev) => ({ ...prev, flipV: !prev.flipV }))}
                  >
                    <FlipVerticalIcon size={12} />
                    <span>Espelhar V</span>
                  </button>
                </div>

                <SliderControl
                  label="Ângulo livre"
                  value={state.fineAngle}
                  min={-45}
                  max={45}
                  unit="°"
                  defaultValue={0}
                  onChange={(v) => commitState((prev) => ({ ...prev, fineAngle: v }), 'fineAngle')}
                />
              </div>
            )}

            {tab === 'distort' && (
              <div className="image-studio-panel">
                <div className="image-studio-section-title">
                  <WarpPerspectiveIcon size={14} />
                  <span>Distorção Geométrica</span>
                </div>
                <SliderControl
                  label="Perspectiva Horizontal"
                  value={state.perspectiveX}
                  min={-100}
                  max={100}
                  defaultValue={0}
                  onChange={(v) =>
                    commitState((prev) => ({ ...prev, perspectiveX: v }), 'perspectiveX')
                  }
                />
                <SliderControl
                  label="Perspectiva Vertical"
                  value={state.perspectiveY}
                  min={-100}
                  max={100}
                  defaultValue={0}
                  onChange={(v) =>
                    commitState((prev) => ({ ...prev, perspectiveY: v }), 'perspectiveY')
                  }
                />
                <SliderControl
                  label="Inclinar X (Cisalhar)"
                  value={state.skewX}
                  min={-40}
                  max={40}
                  unit="°"
                  defaultValue={0}
                  onChange={(v) => commitState((prev) => ({ ...prev, skewX: v }), 'skewX')}
                />
                <SliderControl
                  label="Inclinar Y (Cisalhar)"
                  value={state.skewY}
                  min={-40}
                  max={40}
                  unit="°"
                  defaultValue={0}
                  onChange={(v) => commitState((prev) => ({ ...prev, skewY: v }), 'skewY')}
                />
                <SliderControl
                  label="Lente (Barril / Almofada)"
                  value={state.lensDistort}
                  min={-100}
                  max={100}
                  defaultValue={0}
                  onChange={(v) =>
                    commitState((prev) => ({ ...prev, lensDistort: v }), 'lensDistort')
                  }
                />
                <SliderControl
                  label="Esticar Largura"
                  value={state.stretchX}
                  min={50}
                  max={150}
                  unit="%"
                  defaultValue={100}
                  onChange={(v) => commitState((prev) => ({ ...prev, stretchX: v }), 'stretchX')}
                />
                <SliderControl
                  label="Esticar Altura"
                  value={state.stretchY}
                  min={50}
                  max={150}
                  unit="%"
                  defaultValue={100}
                  onChange={(v) => commitState((prev) => ({ ...prev, stretchY: v }), 'stretchY')}
                />
              </div>
            )}

            {tab === 'adjust' && (
              <div className="image-studio-panel">
                <div className="image-studio-section-title">
                  <SlidersAdjustIcon size={14} />
                  <span>Predefinições & Luz</span>
                </div>
                <div className="image-studio-presets">
                  {FILTER_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className="spec-chip"
                      onClick={() => commitState((prev) => ({ ...prev, ...preset.patch }))}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <SliderControl
                  label="Brilho"
                  value={state.brightness}
                  min={50}
                  max={150}
                  unit="%"
                  defaultValue={100}
                  onChange={(v) =>
                    commitState((prev) => ({ ...prev, brightness: v }), 'brightness')
                  }
                />
                <SliderControl
                  label="Contraste"
                  value={state.contrast}
                  min={50}
                  max={150}
                  unit="%"
                  defaultValue={100}
                  onChange={(v) => commitState((prev) => ({ ...prev, contrast: v }), 'contrast')}
                />
                <SliderControl
                  label="Saturação"
                  value={state.saturation}
                  min={0}
                  max={200}
                  unit="%"
                  defaultValue={100}
                  onChange={(v) =>
                    commitState((prev) => ({ ...prev, saturation: v }), 'saturation')
                  }
                />
                <SliderControl
                  label="Matiz"
                  value={state.hue}
                  min={-180}
                  max={180}
                  unit="°"
                  defaultValue={0}
                  onChange={(v) => commitState((prev) => ({ ...prev, hue: v }), 'hue')}
                />
                <SliderControl
                  label="Desfoque"
                  value={state.blur}
                  min={0}
                  max={12}
                  step={0.5}
                  unit="px"
                  defaultValue={0}
                  onChange={(v) => commitState((prev) => ({ ...prev, blur: v }), 'blur')}
                />
                <SliderControl
                  label="Cantos arredondados"
                  value={state.borderRadius}
                  min={0}
                  max={50}
                  unit="%"
                  defaultValue={0}
                  onChange={(v) =>
                    commitState((prev) => ({ ...prev, borderRadius: v }), 'borderRadius')
                  }
                />
              </div>
            )}

            {tab === 'annotate' && (
              <div className="image-studio-panel">
                <div className="image-studio-section-title">
                  <PenIcon size={14} />
                  <span>Desenho, Setas & Privacidade</span>
                </div>
                <div className="image-annot-tools">
                  {ANNOT_TOOLS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`spec-chip${annotTool === t.id ? ' is-active' : ''}`}
                      onClick={() => setAnnotTool(t.id)}
                    >
                      {t.id === 'arrow' && <ArrowUpRightIcon size={12} />}
                      {t.id === 'pen' && <PenIcon size={12} />}
                      {t.id === 'highlighter' && <HighlightIcon size={12} />}
                      {t.id === 'pixelate' && <PixelateBlurIcon size={12} />}
                      {t.id === 'text' && <TypeIcon size={12} />}
                      <span>{t.label}</span>
                    </button>
                  ))}
                </div>

                {annotTool !== 'pixelate' && (
                  <div className="image-annot-colors" role="group" aria-label="Cor da anotação">
                    {ANNOT_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={`image-annot-swatch${annotColor === c ? ' is-active' : ''}`}
                        style={{ backgroundColor: c }}
                        onClick={() => setAnnotColor(c)}
                        aria-label={`Cor ${c}`}
                      />
                    ))}
                  </div>
                )}

                {annotTool === 'text' && (
                  <input
                    type="text"
                    className="image-annot-text-input"
                    value={annotText}
                    onChange={(e) => setAnnotText(e.target.value)}
                    placeholder="Digite o texto e clique na imagem…"
                    aria-label="Texto da anotação"
                  />
                )}

                <SliderControl
                  label={annotTool === 'pixelate' ? 'Tamanho do mosaico' : 'Espessura / Tamanho'}
                  value={annotSize}
                  min={1}
                  max={10}
                  defaultValue={4}
                  onChange={setAnnotSize}
                />

                <div className="image-studio-presets">
                  <button
                    type="button"
                    className="spec-chip"
                    disabled={state.annotations.length === 0}
                    onClick={() =>
                      commitState((prev) => ({
                        ...prev,
                        annotations: prev.annotations.slice(0, -1),
                      }))
                    }
                  >
                    Remover última
                  </button>
                  <button
                    type="button"
                    className="spec-chip"
                    disabled={state.annotations.length === 0}
                    onClick={() => commitState((prev) => ({ ...prev, annotations: [] }))}
                  >
                    Limpar anotações ({state.annotations.length})
                  </button>
                </div>

                <p className="image-studio-hint">
                  Use <strong>Tarja Mosaico</strong> para pixelar senhas, valores ou rostos direto na imagem com privacidade offline.
                </p>
              </div>
            )}
          </aside>
        </div>

        <div className="image-studio-footer">
          <div className="image-studio-footer-left">
            <button
              type="button"
              className="spec-chip"
              onClick={() => void handleCopyPng()}
              disabled={!sourceImg || applying}
            >
              <CopyIcon size={12} />
              <span>Copiar PNG (Ctrl+C)</span>
            </button>
            <button
              type="button"
              className="spec-chip"
              onClick={() => void handleDownloadPng()}
              disabled={!sourceImg || applying}
            >
              <DownloadIcon size={12} />
              <span>Baixar PNG</span>
            </button>
          </div>

          <div className="image-studio-footer-right">
            {!readOnly && (
              <>
                <button
                  type="button"
                  className="spec-chip"
                  disabled={!sourceImg || applying}
                  onClick={() => void handleCommitAction(true)}
                >
                  <PlusIcon size={12} />
                  <span>Inserir como cópia</span>
                </button>
                <button
                  type="button"
                  className="primary-mono-btn"
                  disabled={!sourceImg || applying || !modified}
                  onClick={() => void handleCommitAction(false)}
                >
                  <CheckIcon size={14} />
                  <span>{applying ? 'Aplicando…' : 'Aplicar na nota'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
