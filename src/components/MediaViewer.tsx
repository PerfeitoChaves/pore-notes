import '../styles/media-library.css';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { useBackLayer } from '../hooks/useBackLayer';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useMediaUrl } from '../hooks/useMediaUrl';
import { sanitizeDisplayMediaUrl } from '../lib/mediaSafety';
import type { ReadableFile } from '../lib/fileKinds';
import type { MediaDiagnosticItem } from '../lib/mediaDiagnostics';
import { downloadBlob, downloadMediaSrc, formatFileSize } from '../lib/mediaStore';
import { stretch } from '../lib/motion/expand';
import {
  fade,
  recentTap,
  springTiming,
  springTranslate,
  springsOn,
  translationNow,
} from '../lib/motion/runtime';
import { mediaDayLabel } from '../lib/sidePanel';
import { thumbOf } from '../lib/thumbs';
import { syncWindowFrame } from '../lib/windowFrame';
import { FilePreview, storedFile } from './FilePreview';
import { useFileUrl } from './readers/useFile';
import { ArrowUpRightIcon, ChevronLeftIcon, ChevronRightIcon, CloseIcon, DownloadIcon, TrashIcon } from './Icons';

/**
 * A file to look at: one that the app keeps with the pages, or one from elsewhere, which says how it is read.
 * One with no `src` has no address of its own, and comes only when it is asked for.
 */
export interface ViewedFile extends MediaDiagnosticItem {
  file?: ReadableFile;
  /** Its small picture, shown while the whole of it comes. */
  preview?: string;
}

const MAX_ZOOM = 6;
/** What a double tap or double click zooms to. */
const TAP_ZOOM = 2.5;
/** Space between one picture and the next while they slide. */
const GAP = 24;
/** Travel, in px, before a finger commits to sliding or to pulling away. */
const AXIS_LOCK = 8;

interface View {
  scale: number;
  x: number;
  y: number;
}
const REST: View = { scale: 1, x: 0, y: 0 };

const cssOf = ({ scale, x, y }: View) => `translate(${x}px, ${y}px) scale(${scale})`;

/**
 * The thumbnail a picture was opened from. The same picture can be on screen
 * twice (a page's cover chip and its tile): the nearest to the tap wins.
 */
function findThumb(id: string): HTMLElement | null {
  const visible = Array.from(
    document.querySelectorAll<HTMLElement>(`[data-media-thumb="${CSS.escape(id)}"]`),
  ).filter((el) => {
    const r = el.getBoundingClientRect();
    return (
      r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth
    );
  });
  const tap = recentTap(5000);
  if (visible.length <= 1 || !tap) return visible[0] ?? null;
  const distance = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return Math.hypot(r.left + r.width / 2 - tap.x, r.top + r.height / 2 - tap.y);
  };
  return visible.reduce((best, el) => (distance(el) < distance(best) ? el : best));
}

/**
 * Zooms the picture between a thumbnail's box and the box it has now, cropped
 * the way the thumbnail crops it, so it reads as the same picture growing.
 */
function zoomImage(img: HTMLElement, thumb: HTMLElement, opening: boolean, now?: DOMRect): Animation | null {
  const box = img.getBoundingClientRect();
  const target = thumb.getBoundingClientRect();
  if (!box.width || !box.height || !target.width || !target.height) return null;
  const scale = Math.max(target.width / box.width, target.height / box.height);
  const insetX = Math.max(0, (box.width - target.width / scale) / 2);
  const cutY = Math.max(0, box.height - target.height / scale);
  // Tall pictures show their top in the grid; everything else its middle.
  const cutTop = thumb.dataset.crop === 'top' ? 0 : cutY / 2;
  const dx = target.left + target.width / 2 - (box.left + box.width / 2);
  const dy =
    target.top + target.height / 2 - (box.top + box.height / 2) + (cutY / 2 - cutTop) * scale;
  const radius = Number.parseFloat(getComputedStyle(thumb).borderTopLeftRadius) || 0;
  const small = {
    transform: `translate(${dx}px, ${dy}px) scale(${scale})`,
    clipPath: `inset(${cutTop}px ${insetX}px ${cutY - cutTop}px round ${radius / scale}px)`,
  };
  const from = now ?? box;
  const full = {
    transform: cssOf({
      scale: from.width / box.width,
      x: from.left + from.width / 2 - (box.left + box.width / 2),
      y: from.top + from.height / 2 - (box.top + box.height / 2),
    }),
    clipPath: 'inset(0px 0px 0px round 0px)',
  };
  return img.animate(opening ? [small, full] : [full, small], {
    ...springTiming(opening ? 'page' : 'move'),
    fill: opening ? 'none' : 'forwards',
  });
}

interface SlideProps {
  item: ViewedFile;
  current: boolean;
  onReady: () => void;
}

/** A picture with no address of its own. */
function ComingSlide({ file, ...props }: SlideProps & { file: ReadableFile }) {
  const read = useFileUrl(file);
  if (read.status === 'reading') return <p className="viewer-note" role="status">Abrindo…</p>;
  if (read.status === 'broken') return <p className="viewer-note">Não foi possível abrir esta imagem. {read.why}</p>;
  return <ImageSlide {...props} item={{ ...props.item, src: read.value }} />;
}

function ImageSlide({ item, current, onReady }: SlideProps) {
  const { url, error } = useMediaUrl(item.src);
  const [broken, setBroken] = useState(false);
  // Shown through the picture until all of it is decoded, so it never opens blank.
  const [preview, setPreview] = useState(() => item.preview ?? thumbOf(item.id));
  if (error || broken) return <p className="viewer-note">Não foi possível abrir esta imagem.</p>;
  if (!url) return null;
  const safePreview = preview ? sanitizeDisplayMediaUrl(preview) : null;
  return (
    <img
      src={url}
      alt={item.name}
      draggable={false}
      decoding="async"
      style={safePreview ? { backgroundImage: `url("${safePreview.replace(/"/g, '%22')}")` } : undefined}
      onLoad={(e) => {
        if (current) onReady();
        e.currentTarget.decode().then(
          () => setPreview(null),
          () => {},
        );
      }}
      onError={() => {
        setBroken(true);
        if (current) onReady();
      }}
    />
  );
}

/**
 * Full-size look at one file, over whatever listed it. Pictures follow the
 * fingers: pinch or double tap to zoom, slide to the next one, pull away to
 * close. Everything else opens on a sheet with the reader it needs.
 */
export function MediaViewer({
  items,
  index,
  onIndex,
  onClose,
  onOpenPage,
  onDelete,
  onNotify,
}: {
  items: ViewedFile[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  /** Files that are on no page lead to none. */
  onOpenPage?: (noteId: string, src: string) => void;
  /** Deletes a standalone library item (or removes it from the system library). */
  onDelete?: (item: ViewedFile) => void | Promise<void>;
  onNotify?: (msg: string) => void;
}) {
  const item = items[index];
  const isImage = item?.kind === 'image';
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<View>(REST);
  const enteredRef = useRef(false);
  /** Its way out, while it is on one. Each has its own, to be told from one that was given up. */
  const closingRef = useRef<object | null>(null);
  const [zoomed, setZoomed] = useState(false);
  /** Bars put away to see only the picture (a tap brings them back). */
  const [bare, setBare] = useState(false);

  /** The box that carries the zoom of the picture in front. */
  const zoomBox = useCallback(
    () => stageRef.current?.querySelector<HTMLElement>('.viewer-slide.is-current .viewer-zoom') ?? null,
    [],
  );
  const picture = useCallback(
    () => zoomBox()?.querySelector<HTMLElement>('img') ?? null,
    [zoomBox],
  );

  const setView = useCallback((next: View, animate?: 'move' | 'settle') => {
    const box = zoomBox();
    const before = viewRef.current;
    viewRef.current = next;
    setZoomed(next.scale > 1.01);
    if (!box) return;
    box.style.transform = next === REST ? '' : cssOf(next);
    if (animate && springsOn()) {
      box.animate([{ transform: cssOf(before) }, { transform: cssOf(next) }], springTiming(animate));
    }
  }, [zoomBox]);

  /** Keeps a zoomed picture from being dragged off the screen. */
  const within = useCallback((view: View): View => {
    const stage = stageRef.current;
    const img = picture();
    if (!stage || !img || view.scale <= 1) return REST;
    const maxX = Math.max(0, (img.offsetWidth * view.scale - stage.clientWidth) / 2);
    const maxY = Math.max(0, (img.offsetHeight * view.scale - stage.clientHeight) / 2);
    return {
      scale: view.scale,
      x: Math.min(maxX, Math.max(-maxX, view.x)),
      y: Math.min(maxY, Math.max(-maxY, view.y)),
    };
  }, [picture]);

  /** Zooms keeping the point under the pointer in place. */
  const zoomAt = useCallback(
    (scale: number, clientX: number, clientY: number, animate?: 'move') => {
      const stage = stageRef.current;
      if (!stage) return;
      const r = stage.getBoundingClientRect();
      const px = clientX - (r.left + r.width / 2);
      const py = clientY - (r.top + r.height / 2);
      const { scale: was, x, y } = viewRef.current;
      const next = Math.min(MAX_ZOOM, Math.max(1, scale));
      setView(
        within({ scale: next, x: px - ((px - x) * next) / was, y: py - ((py - y) * next) / was }),
        animate,
      );
    },
    [setView, within],
  );

  /* ── Going from one to the next ── */

  const step = useCallback(
    (dir: 1 | -1) => {
      if (closingRef.current || !items[index + dir]) return;
      onIndex(index + dir);
    },
    [index, items, onIndex],
  );

  /** Everything around the file, which comes and goes with the viewer. */
  const around = () =>
    rootRef.current?.querySelectorAll<HTMLElement>('.viewer-backdrop, .viewer-bar, .viewer-foot, .viewer-arrow') ?? [];
  const bringSheet = () => {
    const sheet = rootRef.current?.querySelector<HTMLElement>('.viewer-slide.is-current .viewer-sheet');
    if (!sheet) return;
    springTranslate(sheet, 'y', 48, 0, 'move');
    fade(sheet, 0, 1, 200);
  };

  // The new one is already in front when this runs: it only has to travel there.
  const shown = useRef({ index, id: item?.id, drag: 0, speed: 0 });
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = { index, id: item?.id, drag: 0, speed: 0 };
    if (before.id === item?.id) return;
    // The next one may have loaded while it waited at the side.
    enteredRef.current = true;
    if (rootRef.current) delete rootRef.current.dataset.pending;
    viewRef.current = REST;
    setZoomed(false);
    for (const box of stageRef.current?.querySelectorAll<HTMLElement>('.viewer-zoom') ?? []) box.style.transform = '';
    if (rootRef.current && closingRef.current) {
      // Opened from below while the one before was on its way out: it takes its place.
      closingRef.current = null;
      rootRef.current.style.pointerEvents = '';
      const parts = Array.from(around(), (el) => ({ el, seen: Number(getComputedStyle(el).opacity) }));
      for (const leaving of rootRef.current.getAnimations({ subtree: true })) leaving.cancel();
      for (const { el, seen } of parts) fade(el, seen, 1, 200);
      bringSheet();
      return;
    }
    const track = trackRef.current;
    if (!track || !springsOn() || Math.abs(index - before.index) !== 1) return;
    const width = track.clientWidth + GAP;
    const moving = translationNow(track);
    springTranslate(track, 'x', (index - before.index) * width + before.drag + moving.offset, 0, 'glide', {
      velocity: before.speed || moving.velocity,
    });
  }, [index, item?.id]);

  /* ── Opening and closing ── */

  // The trap notes who had the focus, to give it back; only then can it be taken.
  useFocusTrap(rootRef, true);
  useEffect(() => rootRef.current?.focus({ preventScroll: true }), []);
  useLayoutEffect(() => {
    if (!springsOn()) return;
    around().forEach((el) => fade(el, 0, 1, 260));
    bringSheet();
  }, []);

  const onReady = () => {
    const img = picture();
    if (rootRef.current) delete rootRef.current.dataset.pending;
    if (enteredRef.current || !item) return;
    enteredRef.current = true;
    if (!img || !springsOn() || closingRef.current) return;
    const thumb = findThumb(item.id);
    const opening = thumb ? zoomImage(img, thumb, true) : null;
    if (!thumb || !opening) {
      img.animate([{ scale: '0.92' }, { scale: '1' }], springTiming('pop'));
      fade(img, 0, 1, 200);
      return;
    }
    thumb.style.visibility = 'hidden';
    const restore = () => {
      thumb.style.visibility = '';
    };
    opening.finished.then(restore, restore);
  };

  /** Shrinks the picture back into its thumbnail (or away), then closes. */
  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    const root = rootRef.current;
    if (!root || !springsOn()) {
      onClose();
      return;
    }
    const way = {};
    closingRef.current = way;
    root.style.pointerEvents = 'none';
    const box = zoomBox();
    const img = picture();
    const front = img ?? box?.querySelector<HTMLElement>('.viewer-sheet') ?? null;
    const thumb = img && item ? findThumb(item.id) : null;
    let leaving: Animation | null = null;
    if (front && box) {
      // The picture leaves from wherever the finger or the zoom left it.
      const now = front.getBoundingClientRect();
      box.getAnimations().forEach((a) => a.cancel());
      box.style.transform = '';
      if (thumb) {
        thumb.style.visibility = 'hidden';
        leaving = zoomImage(front, thumb, false, now);
      } else {
        leaving = front.animate(
          [{ opacity: 1, translate: '0px 0px' }, { opacity: 0, translate: '0px 40px' }],
          { ...springTiming('exit'), fill: 'forwards' },
        );
      }
    }
    const gone = { duration: 200, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' } as const;
    around().forEach((el) => el.animate([{ opacity: getComputedStyle(el).opacity }, { opacity: 0 }], gone));
    const done = () => {
      if (thumb) thumb.style.visibility = '';
      // Unless another one was opened meanwhile.
      if (closingRef.current === way) onClose();
    };
    if (leaving) leaving.finished.then(done, done);
    else window.setTimeout(done, 200);
  }, [item, onClose, picture, zoomBox]);

  // Android's back closes the viewer, like Escape.
  const showing = Boolean(item);
  useBackLayer(showing, requestClose);

  // A phone's clock has to show over the dark, and over the app again after it.
  useEffect(() => {
    syncWindowFrame();
    return syncWindowFrame;
  }, [showing]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (closingRef.current) return;
      const from = e.target instanceof Element ? e.target : null;
      const wide = from?.closest('.reader-body');
      if (e.key === 'Escape') {
        // A search inside a file closes before the file does.
        if (from?.closest('[data-keeps-escape]')) return;
        requestClose();
      } else if (from instanceof HTMLInputElement) return;
      // A zoomed page and a wide table scroll sideways.
      else if (wide && wide.scrollWidth > wide.clientWidth + 1) return;
      else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
      else if (isImage && (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '0')) {
        const r = stageRef.current?.getBoundingClientRect();
        if (!r) return;
        const { scale } = viewRef.current;
        const next = e.key === '0' ? 1 : e.key === '-' ? scale / 1.5 : scale * 1.5;
        zoomAt(next, r.left + r.width / 2, r.top + r.height / 2, 'move');
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isImage, requestClose, step, zoomAt]);

  // The wheel zooms. React listens passively, and the page behind must not scroll.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !isImage) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const pull = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(viewRef.current.scale * Math.exp(-pull * (e.ctrlKey ? 0.012 : 0.0022)), e.clientX, e.clientY);
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [isImage, zoomAt]);

  /* ── Fingers ── */

  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{
    kind: 'wait' | 'pan' | 'slide' | 'pull' | 'pinch';
    startX: number;
    startY: number;
    view: View;
    /** Distance between the two fingers when the pinch began. */
    spread: number;
    at: number;
    /** The last moves, to know how fast it was let go. */
    trail: { x: number; y: number; t: number }[];
  } | null>(null);
  const lastTap = useRef<{ x: number; y: number; t: number } | null>(null);
  const tapTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(tapTimer.current), []);

  const middle = () => {
    const all = [...fingers.current.values()];
    return {
      x: all.reduce((sum, p) => sum + p.x, 0) / all.length,
      y: all.reduce((sum, p) => sum + p.y, 0) / all.length,
      spread: all.length > 1 ? Math.hypot(all[0].x - all[1].x, all[0].y - all[1].y) : 0,
    };
  };

  const begin = () => {
    const { x, y, spread } = middle();
    gesture.current = {
      kind: fingers.current.size > 1 ? 'pinch' : 'wait',
      startX: x,
      startY: y,
      view: viewRef.current,
      spread,
      at: performance.now(),
      trail: [],
    };
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isImage || closingRef.current || e.button !== 0 || fingers.current.size >= 2) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    zoomBox()?.getAnimations().forEach((a) => a.finish());
    begin();
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g || !fingers.current.has(e.pointerId)) return;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const { x, y, spread } = middle();
    const dx = x - g.startX;
    const dy = y - g.startY;
    g.trail = [...g.trail.filter((p) => e.timeStamp - p.t < 90), { x, y, t: e.timeStamp }];
    const stage = stageRef.current;
    if (!stage) return;

    if (g.kind === 'pinch') {
      const wanted = (g.view.scale * spread) / Math.max(1, g.spread);
      const scale = wanted < 1 ? 1 - (1 - wanted) * 0.4 : Math.min(MAX_ZOOM * 1.15, wanted);
      const r = stage.getBoundingClientRect();
      const px = g.startX - (r.left + r.width / 2);
      const py = g.startY - (r.top + r.height / 2);
      const k = scale / g.view.scale;
      setView({ scale, x: px + dx - (px - g.view.x) * k, y: py + dy - (py - g.view.y) * k });
      return;
    }
    if (g.kind === 'wait') {
      if (Math.hypot(dx, dy) < AXIS_LOCK) return;
      if (g.view.scale > 1.01) g.kind = 'pan';
      else if (e.pointerType === 'mouse') return;
      else g.kind = Math.abs(dx) > Math.abs(dy) ? 'slide' : 'pull';
    }
    if (g.kind === 'pan') {
      setView({ scale: g.view.scale, x: g.view.x + dx, y: g.view.y + dy });
    } else if (g.kind === 'slide') {
      const end = !items[index + (dx < 0 ? 1 : -1)];
      const drag = end ? stretch(dx, stage.clientWidth) : dx;
      shown.current.drag = drag;
      if (trackRef.current) trackRef.current.style.transform = `translateX(${drag}px)`;
    } else if (g.kind === 'pull') {
      const away = Math.min(1, Math.abs(dy) / (stage.clientHeight * 0.6));
      const box = zoomBox();
      if (box) box.style.transform = cssOf({ scale: 1 - away * 0.35, x: dx, y: dy });
      rootRef.current?.style.setProperty('--pull', String(away));
    }
  };

  const onPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!fingers.current.delete(e.pointerId) || !g) return;
    if (fingers.current.size > 0) {
      // One finger of a pinch is still down: it goes on dragging from here.
      begin();
      if (viewRef.current.scale > 1.01 && gesture.current) gesture.current.kind = 'pan';
      return;
    }
    gesture.current = null;
    const first = g.trail[0];
    const elapsed = first ? Math.max(1, e.timeStamp - first.t) : 1;
    const speedX = first ? ((e.clientX - first.x) / elapsed) * 1000 : 0;
    const speedY = first ? ((e.clientY - first.y) / elapsed) * 1000 : 0;
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;

    if (g.kind === 'pinch' || g.kind === 'pan') {
      const { scale, x, y } = viewRef.current;
      const carried = g.kind === 'pan' ? { x: x + speedX * 0.12, y: y + speedY * 0.12 } : { x, y };
      setView(within({ scale: Math.min(MAX_ZOOM, scale), ...carried }), 'settle');
      return;
    }
    if (g.kind === 'slide') {
      const track = trackRef.current;
      if (!track) return;
      track.style.transform = '';
      const dir = dx < 0 ? 1 : -1;
      const flung = Math.abs(speedX) > 450 && Math.sign(speedX) === Math.sign(dx);
      if (e.type !== 'pointercancel' && items[index + dir] && (flung || Math.abs(dx) > track.clientWidth * 0.25)) {
        shown.current.speed = speedX;
        onIndex(index + dir);
      } else {
        if (springsOn()) springTranslate(track, 'x', shown.current.drag, 0, 'edge', { velocity: speedX });
        shown.current.drag = 0;
      }
      return;
    }
    if (g.kind === 'pull') {
      if (e.type !== 'pointercancel' && (Math.abs(dy) > 110 || Math.abs(speedY) > 700)) {
        requestClose();
        return;
      }
      const box = zoomBox();
      const from = box?.style.transform;
      rootRef.current?.style.removeProperty('--pull');
      if (!box || !from) return;
      box.style.transform = '';
      if (springsOn()) box.animate([{ transform: from }, { transform: cssOf(REST) }], springTiming('settle'));
      return;
    }

    // It never moved: a tap.
    if (e.type === 'pointercancel' || performance.now() - g.at > 400) return;
    const before = lastTap.current;
    const tap = { x: e.clientX, y: e.clientY, t: performance.now() };
    lastTap.current = tap;
    if (before && tap.t - before.t < 300 && Math.hypot(tap.x - before.x, tap.y - before.y) < 32) {
      lastTap.current = null;
      window.clearTimeout(tapTimer.current);
      if (viewRef.current.scale > 1.01) setView(REST, 'move');
      else zoomAt(TAP_ZOOM, tap.x, tap.y, 'move');
      return;
    }
    const box = picture()?.getBoundingClientRect();
    const outside = !box || tap.x < box.left || tap.x > box.right || tap.y < box.top || tap.y > box.bottom;
    if (e.pointerType === 'mouse') {
      if (outside) requestClose();
      return;
    }
    // Waits to know it is not the first half of a double tap.
    tapTimer.current = window.setTimeout(() => setBare((was) => !was), 300);
  };

  if (!item) return null;
  const slides = [index - 1, index, index + 1].filter((i) => items[i] && (i === index || items[i].kind === 'image'));
  const hasMany = items.length > 1;
  const saveOutside = item.file?.saveOutside;

  return createPortal(
    <div
      ref={rootRef}
      className={`viewer${isImage ? ' viewer--image' : ''}${zoomed ? ' is-zoomed' : ''}${bare ? ' is-bare' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
      tabIndex={-1}
      data-pending={isImage && !enteredRef.current && springsOn() ? '' : undefined}
      data-no-drawer-swipe=""
    >
      <div className="viewer-backdrop" />

      <header className="viewer-bar">
        <button type="button" className="viewer-btn" onClick={requestClose} aria-label="Fechar" title="Fechar (Esc)">
          <CloseIcon size={20} />
        </button>
        <div className="viewer-title">
          <strong title={item.name}>{item.name}</strong>
          <span>
            {mediaDayLabel(item.createdAt)} · {formatFileSize(item.size)}
          </span>
        </div>
        {onDelete && item.inLibrary && !item.encrypted && (
          <button
            type="button"
            className="viewer-btn viewer-btn--danger"
            title={item.referencedByNotes.length > 0 ? 'Remover da biblioteca' : 'Excluir'}
            aria-label={item.referencedByNotes.length > 0 ? `Remover ${item.name} da biblioteca` : `Excluir ${item.name}`}
            onClick={() => void onDelete(item)}
          >
            <TrashIcon size={20} />
          </button>
        )}
        <button
          type="button"
          className="viewer-btn"
          title={saveOutside ? 'Salvar fora do Cofre' : 'Baixar'}
          aria-label={saveOutside ? 'Salvar fora do Cofre' : `Baixar ${item.name}`}
          onClick={() => {
            if (saveOutside) return saveOutside();
            const saved = item.src || !item.file
              ? downloadMediaSrc(item.src, item.name)
              : item.file.load().then((blob) => downloadBlob(blob!, item.name));
            saved.catch(() => onNotify?.('Não foi possível baixar o arquivo.'));
          }}
        >
          <DownloadIcon size={20} />
        </button>
      </header>

      <div
        ref={stageRef}
        className="viewer-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClick={(e) => {
          // Around a sheet; pictures sort their own taps out above.
          if (!isImage && e.target instanceof Element && !e.target.closest('.viewer-sheet')) requestClose();
        }}
      >
        <div ref={trackRef} className="viewer-track">
          {slides.map((i) => (
            <div
              key={items[i].id}
              className={`viewer-slide${i === index ? ' is-current' : ''}`}
              style={{ '--at': i - index } as CSSProperties}
              aria-hidden={i !== index || undefined}
              inert={i !== index}
            >
              <div className="viewer-zoom">
                {items[i].kind === 'image' && !items[i].src && items[i].file ? (
                  <ComingSlide file={items[i].file!} item={items[i]} current={i === index} onReady={onReady} />
                ) : items[i].kind === 'image' ? (
                  <ImageSlide item={items[i]} current={i === index} onReady={onReady} />
                ) : (
                  <FilePreview file={items[i].file ?? storedFile(items[i])} onNotify={onNotify} />
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {hasMany && (
        <>
          <button
            type="button"
            className="viewer-arrow viewer-arrow--prev"
            onClick={() => step(-1)}
            disabled={index === 0}
            aria-label="Anterior"
          >
            <ChevronLeftIcon size={20} />
          </button>
          <button
            type="button"
            className="viewer-arrow viewer-arrow--next"
            onClick={() => step(1)}
            disabled={index === items.length - 1}
            aria-label="Próximo"
          >
            <ChevronRightIcon size={20} />
          </button>
        </>
      )}

      <footer className="viewer-foot">
        <div className="viewer-pages">
          {item.referencedByNotes.slice(0, 3).map((ref) => (
            <button
              key={ref.id}
              type="button"
              className="viewer-page"
              title={`Ir para “${ref.title}”`}
              onClick={() => {
                onClose();
                onOpenPage?.(ref.id, item.src);
              }}
            >
              <span>{ref.title}</span>
              <ArrowUpRightIcon size={14} />
            </button>
          ))}
        </div>
        {hasMany && (
          <span className="viewer-count">
            {index + 1} de {items.length}
          </span>
        )}
      </footer>
    </div>,
    document.body,
  );
}
