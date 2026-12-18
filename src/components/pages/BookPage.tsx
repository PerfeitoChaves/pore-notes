import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
} from 'react';
import type { Note } from '../../types/note';
import {
  addReadingTime,
  addReadWeight,
  bookProgress,
  createDefaultBookData,
  dayKey,
  estimateSecondsLeft,
  formatDuration,
  locationToWeight,
  parseBookData,
  progressToLocation,
  readingStreak,
  type BookBookmark,
  type BookData,
  type BookLocation,
} from '../../lib/bookData';
import {
  EpubError,
  EpubResources,
  buildChapter,
  chapterText,
  collectText,
  getEpubFileBytes,
  openEpub,
  type EpubBook,
} from '../../lib/epub';
import { splitFragment } from '../../lib/epubPaths';
import {
  MARK_COLOR_HEX,
  annotationsToMarkdown,
  newAnnotationId,
  resolveAnchor,
  resolvePinOffset,
  trimSelection,
  type BookMark,
  type BookPin,
  type MarkColor,
  type MarkStyle,
} from '../../lib/bookAnnotations';
import { MARK_ATTR, flashMark, marksCss, offsetOfPoint, paintMarks, rangeForOffsets } from '../../lib/bookMarksDom';
import {
  AnnotationsPanel,
  MarkToolbar,
  NoteEditor,
  PinsLayer,
  StickerTray,
  StickyEditor,
  type PinBox,
  type PopAnchor,
} from './BookAnnotations';
import { EmojiPicker } from '../EmojiPicker';
import { buildClozeLine, passageToMarkdown, readingNoteIntro, wikiLinkTo } from '../../lib/bookLinks';
import { extractMediaId, formatFileSize, getMediaRecord, registerMediaCacheCleaner, saveMediaFile } from '../../lib/mediaStore';
import { useBackLayer } from '../../hooks/useBackLayer';
import { useMediaUrl } from '../../hooks/useMediaUrl';
import {
  READER_FONTS,
  READER_LIMITS,
  READER_WIDTHS,
  buildReaderCss,
  countPages,
  fractionForPage,
  loadReaderPrefs,
  pageForFraction,
  resolveReaderPalette,
  saveReaderPrefs,
  type FrameGeometry,
  type ReaderPrefs,
} from '../../lib/readerPrefs';
import {
  ActivityLogIcon,
  ArrowLeftIcon,
  BookOpenIcon,
  BookmarkIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  HighlightIcon,
  FileDocIcon,
  ListTreeIcon,
  MaximizeIcon,
  RulerLineIcon,
  SearchIcon,
  TrashIcon,
  TypeIcon,
  UploadIcon,
} from '../Icons';

interface BookPageProps {
  note: Note;
  /** The page's file and metadata cannot change (read-only app or edit-locked page). */
  readOnly: boolean;
  /** Reading position and statistics may be saved. */
  canSaveProgress: boolean;
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  /**
   * Opens (making it if needed) the book's reading note beside the reader and
   * appends `markdown` to it. Returns the note's id, or null when it cannot.
   */
  onReadingNote?: (existingId: string, intro: string, markdown: string | null, open?: boolean) => string | null;
  /** The page open beside the reader, if any. */
  sideNoteId?: string | null;
  onCloseReadingNote?: () => void;
  onNotify?: (msg: string) => void;
}

type Panel = 'toc' | 'bookmarks' | 'notes' | 'search' | 'settings' | 'stats' | null;

interface PendingTarget {
  fraction?: number;
  fragment?: string;
  search?: { query: string; occurrence: number };
  /** A passage by text offsets (a mark or the spot of a pin). */
  anchor?: { start: number; end: number; quote: string };
  /** A mark to pulse once it is in view. */
  flash?: string;
}

/** A passage selected in the page, as text offsets. */
interface SelectionInfo {
  start: number;
  end: number;
  quote: string;
  fraction: number;
}

/** The floating card on screen, if any. */
type Popover =
  | { kind: 'select'; sel: SelectionInfo; anchor: PopAnchor }
  | { kind: 'mark'; id: string; anchor: PopAnchor }
  | { kind: 'note'; id: string; anchor: PopAnchor }
  | { kind: 'sticky'; id: string; anchor: PopAnchor }
  | {
      kind: 'stickers';
      anchor: PopAnchor;
      /** A new sticker by this spot, or a sticker already on the page. */
      target: { at: number } | { pinId: string };
    };

type StickerTarget = Extract<Popover, { kind: 'stickers' }>['target'];

const MARK_PREFS_KEY = 'pore.reader.markStyle.v1';
function loadMarkPrefs(): { color: MarkColor; style: MarkStyle } {
  try {
    const raw = JSON.parse(localStorage.getItem(MARK_PREFS_KEY) ?? '{}') as Record<string, unknown>;
    const color = raw.color as MarkColor;
    const style = raw.style as MarkStyle;
    return {
      color: color in MARK_COLOR_HEX ? color : 'yellow',
      style: style === 'underline' || style === 'wavy' ? style : 'highlight',
    };
  } catch {
    return { color: 'yellow', style: 'highlight' };
  }
}

interface SearchHit {
  spineIndex: number;
  occurrence: number;
  before: string;
  match: string;
  after: string;
}

/* Opened books stay parsed for a moment, so switching pages back and forth is instant. */
const bookCache = new Map<string, Promise<EpubBook>>();
registerMediaCacheCleaner(() => bookCache.clear());
function loadBook(src: string): Promise<EpubBook> {
  const cached = bookCache.get(src);
  if (cached) return cached;
  const id = extractMediaId(src);
  const promise = (async () => {
    if (!id) throw new EpubError('Referência do arquivo inválida.');
    const record = await getMediaRecord(id);
    if (!record?.blob) {
      throw new EpubError('O arquivo do livro não está neste dispositivo (ou a página está bloqueada).');
    }
    return openEpub(record.blob);
  })();
  bookCache.set(src, promise);
  promise.catch(() => bookCache.delete(src));
  while (bookCache.size > 2) {
    const oldest = bookCache.keys().next().value;
    if (oldest === undefined) break;
    bookCache.delete(oldest);
  }
  return promise;
}

const SAVE_DELAY_MS = 1200;
const IDLE_AFTER_MS = 90_000;
const TICK_MS = 5_000;
/** Faster than anyone reads (bytes of XHTML a second); caps credited reading. */
const MAX_BYTES_PER_SECOND = 150;

const escAttr = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const attrsToString = (attrs: Record<string, string>) =>
  Object.entries(attrs)
    .map(([k, v]) => ` ${k}="${escAttr(v)}"`)
    .join('');

const FRAME_CSP =
  "default-src 'none'; img-src blob: data:; media-src blob: data:; " +
  "style-src 'unsafe-inline' https://fonts.googleapis.com; font-src blob: data: https://fonts.gstatic.com";

function fontHref(prefs: ReaderPrefs): string {
  const g = READER_FONTS[prefs.font].google;
  return g ? `https://fonts.googleapis.com/css2?family=${g}&display=swap` : '';
}

function isAppDark(): boolean {
  return document.documentElement.getAttribute('data-theme') === 'dark';
}

export function BookPage({
  note,
  readOnly,
  canSaveProgress,
  onUpdateTitle,
  onUpdateContent,
  onReadingNote,
  sideNoteId = null,
  onCloseReadingNote,
  onNotify,
}: BookPageProps) {
  /* ───────────── Stored data ───────────── */
  const [data, setData] = useState<BookData>(() => parseBookData(note.content));
  const dataRef = useRef(data);
  dataRef.current = data;
  const lastEmittedRef = useRef<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const onUpdateContentRef = useRef(onUpdateContent);
  onUpdateContentRef.current = onUpdateContent;
  const canSaveRef = useRef(canSaveProgress);
  canSaveRef.current = canSaveProgress;

  useEffect(() => {
    if (note.content !== lastEmittedRef.current && note.content !== JSON.stringify(dataRef.current)) {
      const parsed = parseBookData(note.content);
      dataRef.current = parsed;
      setData(parsed);
    }
  }, [note.content]);

  const flushSave = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (!canSaveRef.current) return;
    const serialized = JSON.stringify(dataRef.current);
    if (serialized === lastEmittedRef.current) return;
    lastEmittedRef.current = serialized;
    onUpdateContentRef.current(serialized);
  }, []);

  /** Updates the data; `immediate` saves now (file import), otherwise after a pause. */
  const commit = useCallback(
    (updater: (prev: BookData) => BookData, immediate = false) => {
      const next = updater(dataRef.current);
      dataRef.current = next;
      setData(next);
      if (immediate) {
        flushSave();
      } else if (saveTimerRef.current === null) {
        saveTimerRef.current = window.setTimeout(() => {
          saveTimerRef.current = null;
          flushSave();
        }, SAVE_DELAY_MS);
      }
    },
    [flushSave],
  );

  /* ───────────── Reader preferences ───────────── */
  const [prefs, setPrefsState] = useState<ReaderPrefs>(loadReaderPrefs);
  const setPrefs = useCallback((patch: Partial<ReaderPrefs>) => {
    // Switching between pages and scrolling loads a new frame: carry the
    // place in the chapter over to it.
    if (patch.layout && (patch.layout === 'scroll') !== (prefsRef.current.layout === 'scroll')) {
      pendingRef.current = { fraction: currentFractionRef.current() };
    }
    setPrefsState((prev) => {
      const next = { ...prev, ...patch };
      saveReaderPrefs(next);
      return next;
    });
  }, []);
  const [appDark, setAppDark] = useState(isAppDark);
  useEffect(() => {
    const obs = new MutationObserver(() => setAppDark(isAppDark()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);
  const palette = resolveReaderPalette(prefs.theme, appDark);

  /* ───────────── The book file ───────────── */
  const [book, setBook] = useState<EpubBook | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const resRef = useRef<EpubResources | null>(null);

  useEffect(() => {
    if (!data.src) {
      setBook(null);
      setLoadError(null);
      return;
    }
    let cancelled = false;
    setLoadError(null);
    loadBook(data.src).then(
      (opened) => {
        if (cancelled) return;
        resRef.current?.dispose();
        resRef.current = new EpubResources(opened);
        setBook(opened);
      },
      (err: unknown) => {
        if (cancelled) return;
        setBook(null);
        setLoadError(err instanceof Error ? err.message : 'Não foi possível abrir o livro.');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [data.src]);

  useEffect(
    () => () => {
      frameCleanupRef.current?.();
      frameCleanupRef.current = null;
      resRef.current?.dispose();
      resRef.current = null;
    },
    [],
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const importFile = useCallback(
    async (file: File) => {
      if (readOnly) return;
      if (!/\.epub$/i.test(file.name) && file.type !== 'application/epub+zip') {
        onNotify?.('Escolha um arquivo .epub');
        return;
      }
      setImporting(true);
      try {
        const opened = await openEpub(file);
        const saved = await saveMediaFile(
          new Blob([file], { type: 'application/epub+zip' }),
          file.name,
          note.id,
        );
        let coverSrc = '';
        if (opened.coverPath) {
          const bytes = getEpubFileBytes(opened, opened.coverPath);
          const type = opened.mediaTypes.get(opened.coverPath) ?? 'image/jpeg';
          if (bytes) {
            const cover = await saveMediaFile(
              new Blob([bytes as BlobPart], { type }),
              `capa-${file.name.replace(/\.epub$/i, '')}`,
              note.id,
            );
            coverSrc = `media:${cover.id}`;
          }
        }
        const src = `media:${saved.id}`;
        bookCache.set(src, Promise.resolve(opened));
        const previousTitle = dataRef.current.title;
        commit(
          () => ({
            ...createDefaultBookData(),
            src,
            fileName: file.name,
            fileSize: file.size,
            coverSrc,
            title: opened.title || file.name.replace(/\.epub$/i, ''),
            author: opened.author,
            language: opened.language,
            spineWeights: opened.spine.map((s) => s.size),
          }),
          true,
        );
        const current = note.title.trim();
        if (!current || current === 'Livro' || current === previousTitle) {
          onUpdateTitle(opened.title || file.name.replace(/\.epub$/i, ''));
        }
        setSpineIndex(0);
        pendingRef.current = { fraction: 0 };
      } catch (err) {
        onNotify?.(err instanceof Error ? err.message : 'Não foi possível abrir este EPUB.');
      } finally {
        setImporting(false);
      }
    },
    [commit, note.id, note.title, onNotify, onUpdateTitle, readOnly],
  );

  const onFileChosen = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void importFile(file);
  };
  const [dragOver, setDragOver] = useState(false);
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = Array.from(e.dataTransfer.files).find((f) => /\.epub$/i.test(f.name));
    if (file) void importFile(file);
    else onNotify?.('Solte um arquivo .epub');
  };

  /* ───────────── Layout ───────────── */
  const stageRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setStage((prev) =>
        Math.abs(prev.w - r.width) < 1 && Math.abs(prev.h - r.height) < 1
          ? prev
          : { w: Math.floor(r.width), h: Math.floor(r.height) },
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [book]);

  const isScroll = prefs.layout === 'scroll';
  const geo: FrameGeometry = useMemo(() => {
    const w = Math.max(240, stage.w);
    const h = Math.max(240, stage.h);
    const sidePadFor = (colWidth: number) =>
      // Phones keep most of their width for text: the margin shrinks with it.
      Math.round(Math.min(prefs.margin, Math.max(16, (colWidth - 300) * 0.2)));
    const topPad = Math.round(Math.min(56, Math.max(20, h * 0.06)));
    if (isScroll) {
      const width = Math.min(w, READER_WIDTHS[prefs.width] + sidePadFor(w) * 2);
      return { columns: 0, width, height: h, sidePad: sidePadFor(w), topPad };
    }
    const columns = prefs.layout === 'spread' && w >= 960 ? 2 : 1;
    const page = READER_WIDTHS[prefs.width];
    const sidePad = sidePadFor(Math.min(w / columns, page));
    const width = Math.min(w, columns * (page + sidePad * 2));
    return { columns, width: Math.floor(width), height: h, sidePad, topPad };
  }, [stage.w, stage.h, prefs.margin, prefs.width, prefs.layout, isScroll]);

  const readerCss = useMemo(
    () => `${buildReaderCss(prefs, palette, geo)}\n${marksCss(MARK_COLOR_HEX, palette.dark)}`,
    [prefs, palette, geo],
  );
  const readerCssRef = useRef(readerCss);
  readerCssRef.current = readerCss;

  /* ───────────── Position ───────────── */
  const [spineIndex, setSpineIndex] = useState(() => data.location.spineIndex);
  const [page, setPage] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  const [scrollFrac, setScrollFrac] = useState(0);
  // The chapter frame counts as ready once the document for this exact
  // chapter and mode has loaded and been laid out.
  const [readyKey, setReadyKey] = useState('');
  const frameKey = `${data.src}|${spineIndex}|${isScroll ? 's' : 'p'}`;
  const frameKeyRef = useRef(frameKey);
  frameKeyRef.current = frameKey;
  const frameReady = readyKey === frameKey;
  const pendingRef = useRef<PendingTarget | null>({ fraction: data.location.fraction });
  const stickyRef = useRef<PendingTarget | null>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const pageRef = useRef(0);
  const pageCountRef = useRef(1);
  const spineRef = useRef(spineIndex);
  spineRef.current = spineIndex;
  const geoRef = useRef(geo);
  geoRef.current = geo;
  const [linkBack, setLinkBack] = useState<BookLocation | null>(null);
  const [anchorPos, setAnchorPos] = useState<Record<number, number>>({});
  /** Bumped whenever what is on screen moves, so pins are placed again. */
  const [layoutTick, setLayoutTick] = useState(0);
  const bumpLayout = useCallback(() => setLayoutTick((t) => t + 1), []);
  const [popover, setPopover] = useState<Popover | null>(null);
  const popoverRef = useRef(popover);
  popoverRef.current = popover;

  // Keep the spine index in range once the book is known.
  useEffect(() => {
    if (book && spineIndex >= book.spine.length) setSpineIndex(Math.max(0, book.spine.length - 1));
  }, [book, spineIndex]);

  const frameDoc = () => frameRef.current?.contentDocument ?? null;

  const currentFraction = useCallback((): number => {
    if (isScroll) {
      const doc = frameDoc();
      const se = doc?.scrollingElement;
      if (!se) return 0;
      const max = se.scrollHeight - se.clientHeight;
      return max > 0 ? Math.min(1, se.scrollTop / max) : 0;
    }
    return fractionForPage(pageRef.current, pageCountRef.current);
  }, [isScroll]);

  const weightsFor = useCallback(
    (b: EpubBook | null) =>
      dataRef.current.spineWeights.length === (b?.spine.length ?? -1)
        ? dataRef.current.spineWeights
        : (b?.spine.map((s) => s.size) ?? []),
    [],
  );

  /** Records where the reader is, and counts forward movement as reading. */
  const lastMoveAtRef = useRef(Date.now());
  const recordLocation = useCallback(() => {
    if (!book) return;
    const loc: BookLocation = { spineIndex: spineRef.current, fraction: currentFraction() };
    const prev = dataRef.current.location;
    if (prev.spineIndex === loc.spineIndex && Math.abs(prev.fraction - loc.fraction) < 1e-4) return;
    const weights = weightsFor(book);
    const n = book.spine.length;
    const from = locationToWeight(weights, n, prev);
    const to = locationToWeight(weights, n, loc);
    // Weights are bytes of XHTML; ~150 a second is beyond even a fast reader,
    // so flicking through pages does not make the estimates optimistic.
    const now = Date.now();
    const elapsed = (now - lastMoveAtRef.current) / 1000;
    lastMoveAtRef.current = now;
    const maxDelta = elapsed * MAX_BYTES_PER_SECOND;
    // Only reading onto the last page finishes the book; following a link to
    // the endnotes or dragging the progress bar there does not.
    const steppedForward = to.at > from.at && (to.at - from.at) / Math.max(1, to.total) <= 0.03;
    commit((d) => {
      const atEnd =
        steppedForward &&
        loc.spineIndex === n - 1 &&
        (isScroll ? loc.fraction > 0.98 : pageRef.current >= pageCountRef.current - 1);
      return {
        ...d,
        spineWeights: weights,
        location: loc,
        stats: {
          ...addReadWeight(d.stats, from.at, to.at, to.total, undefined, maxDelta),
          finishedAt: d.stats.finishedAt ?? (atEnd ? Date.now() : null),
        },
      };
    });
    lastActivityRef.current = Date.now();
  }, [book, commit, currentFraction, isScroll, weightsFor]);

  const showPage = useCallback(
    (p: number) => {
      const doc = frameDoc();
      const se = doc?.scrollingElement;
      const clamped = Math.max(0, Math.min(pageCountRef.current - 1, p));
      if (clamped !== pageRef.current) setPopover(null);
      pageRef.current = clamped;
      setPage(clamped);
      if (se) se.scrollLeft = clamped * geoRef.current.width;
      bumpLayout();
    },
    [bumpLayout],
  );

  /** Measures the chapter and moves to the pending target (or keeps the fraction). */
  const relayout = useCallback(
    (keepFraction?: number) => {
      const doc = frameDoc();
      const se = doc?.scrollingElement;
      if (!doc || !se) return;
      const target = pendingRef.current;
      pendingRef.current = null;

      if (!isScroll) {
        const count = countPages(se.scrollWidth, geoRef.current.width);
        pageCountRef.current = count;
        setPageCount(count);
      }

      let fraction = keepFraction ?? target?.fraction;
      let el: Element | null = null;
      let range: Range | null = null;
      if (target?.fragment) {
        el = doc.getElementById(target.fragment) ?? doc.getElementsByName(target.fragment)[0] ?? null;
      }
      if (target?.search) {
        range = findOccurrence(doc, target.search.query, target.search.occurrence);
        if (range) highlightRange(frameRef.current?.contentWindow ?? null, range);
      }
      if (target?.anchor && doc.body) {
        const collected = collectText(doc.body);
        const { start, end, quote } = target.anchor;
        const at = resolveAnchor(collected.text, start, end, quote);
        if (at) range = rangeForOffsets(doc, collected, at.start, Math.max(at.start + 1, at.end));
      }
      // The first line of a passage decides its page, not its whole span.
      const rect = range ? (range.getClientRects()[0] ?? range.getBoundingClientRect()) : el?.getBoundingClientRect();

      if (isScroll) {
        if (rect) {
          se.scrollTop = Math.max(0, rect.top + se.scrollTop - geoRef.current.topPad);
        } else if (fraction !== undefined) {
          se.scrollTop = fraction * Math.max(0, se.scrollHeight - se.clientHeight);
        }
        setScrollFrac(currentFraction());
      } else if (rect) {
        showPage(Math.floor((rect.left + se.scrollLeft + 1) / geoRef.current.width));
      } else if (fraction !== undefined) {
        showPage(pageForFraction(fraction, pageCountRef.current));
      } else {
        showPage(pageRef.current);
      }

      // Where this chapter's table-of-contents anchors fall, so the bar can
      // name the section being read rather than the chapter's last one.
      if (book) {
        const positions: Record<number, number> = {};
        const span = Math.max(1, se.scrollHeight - se.clientHeight);
        book.toc.forEach((entry, i) => {
          if (entry.spineIndex !== spineRef.current || !entry.fragment) return;
          const anchor = doc.getElementById(entry.fragment);
          if (!anchor) return;
          const r = anchor.getBoundingClientRect();
          positions[i] = isScroll
            ? (r.top + se.scrollTop) / span
            : Math.floor((r.left + se.scrollLeft + 1) / geoRef.current.width);
        });
        setAnchorPos(positions);
      }
      if (target?.flash) flashMark(doc, target.flash);
      bumpLayout();
      recordLocation();
    },
    [book, bumpLayout, currentFraction, isScroll, recordLocation, showPage],
  );

  /** Goes to a place in the book; loads another chapter when needed. */
  const goTo = useCallback(
    (index: number, target: PendingTarget) => {
      if (!book) return;
      const i = Math.max(0, Math.min(book.spine.length - 1, index));
      pendingRef.current = target;
      stickyRef.current = target.fragment || target.search || target.anchor ? target : null;
      window.setTimeout(() => {
        if (stickyRef.current === target) stickyRef.current = null;
      }, 2500);
      if (i === spineRef.current && frameReady) {
        relayout();
      } else {
        setSpineIndex(i);
      }
    },
    [book, frameReady, relayout],
  );

  const next = useCallback(() => {
    if (!book) return;
    const doc = frameDoc();
    const se = doc?.scrollingElement;
    if (isScroll && se) {
      if (se.scrollTop + se.clientHeight < se.scrollHeight - 4) {
        se.scrollBy({ top: se.clientHeight * 0.9, behavior: 'smooth' });
        return;
      }
    } else if (pageRef.current < pageCountRef.current - 1) {
      stickyRef.current = null;
      showPage(pageRef.current + 1);
      recordLocation();
      return;
    }
    if (spineRef.current < book.spine.length - 1) goTo(spineRef.current + 1, { fraction: 0 });
    else recordLocation();
  }, [book, goTo, isScroll, recordLocation, showPage]);

  const prev = useCallback(() => {
    if (!book) return;
    const doc = frameDoc();
    const se = doc?.scrollingElement;
    if (isScroll && se) {
      if (se.scrollTop > 4) {
        se.scrollBy({ top: -se.clientHeight * 0.9, behavior: 'smooth' });
        return;
      }
    } else if (pageRef.current > 0) {
      stickyRef.current = null;
      showPage(pageRef.current - 1);
      recordLocation();
      return;
    }
    if (spineRef.current > 0) goTo(spineRef.current - 1, { fraction: 1 });
  }, [book, goTo, isScroll, recordLocation, showPage]);

  /* ───────────── The chapter document ───────────── */
  const srcDoc = useMemo(() => {
    if (!book || !resRef.current) return '';
    const ch = buildChapter(book, resRef.current, spineIndex);
    const end = isScroll
      ? `<div class="pore-chapter-end">${
          spineIndex < book.spine.length - 1
            ? '<a href="#" data-pore-next="1">Próximo capítulo →</a>'
            : '<span>Fim do livro</span>'
        }</div>`
      : '';
    const font = fontHref(prefs);
    return `<!DOCTYPE html><html${attrsToString(ch.htmlAttrs)}><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}"><style>${ch.bookStyles.replace(/<\/style/gi, '<\\/style')}</style><link id="pore-font" rel="stylesheet" href="${escAttr(font)}"${font ? '' : ' disabled'}><style id="pore-reader-css">${readerCssRef.current}</style></head><body${attrsToString(ch.bodyAttrs)}>${ch.body}${end}</body></html>`;
    // Prefs reach a loaded chapter through the live style element, not a reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, spineIndex, isScroll]);

  // Live style updates: new prefs or a new frame size restyle in place and keep the place.
  useEffect(() => {
    const doc = frameDoc();
    if (!frameReady || !doc) return;
    const keep = currentFraction();
    const style = doc.getElementById('pore-reader-css');
    if (style) style.textContent = readerCss;
    const link = doc.getElementById('pore-font') as HTMLLinkElement | null;
    const href = fontHref(prefs);
    if (link) {
      link.disabled = !href;
      if (href && link.getAttribute('href') !== href) link.setAttribute('href', href);
    }
    relayout(keep);
    // relayout reads the latest refs; running on css changes is the point.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readerCss]);

  /* ───────────── Interaction inside the page ───────────── */
  const [chromeHidden, setChromeHidden] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [rulerY, setRulerY] = useState<number | null>(null);
  const lastActivityRef = useRef(Date.now());
  const handlersRef = useRef({ next, prev });
  handlersRef.current = { next, prev };

  const followLink = useCallback(
    (target: string) => {
      if (!book) return;
      const { path, fragment } = splitFragment(target);
      const index = book.spine.findIndex((s) => s.path.toLowerCase() === path.toLowerCase());
      if (index < 0) return;
      setLinkBack({ spineIndex: spineRef.current, fraction: currentFraction() });
      goTo(index, fragment ? { fragment } : { fraction: 0 });
    },
    [book, currentFraction, goTo],
  );
  const followLinkRef = useRef(followLink);
  followLinkRef.current = followLink;

  const handleKey = useCallback(
    (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      lastActivityRef.current = Date.now();
      const key = e.key;
      if (key === 'ArrowRight' || key === 'PageDown' || (key === ' ' && !e.shiftKey)) {
        e.preventDefault();
        handlersRef.current.next();
      } else if (key === 'ArrowLeft' || key === 'PageUp' || (key === ' ' && e.shiftKey)) {
        e.preventDefault();
        handlersRef.current.prev();
      } else if ((key === 'ArrowDown' || key === 'ArrowUp') && prefsRef.current.ruler !== 'off') {
        e.preventDefault();
        const step = prefsRef.current.fontSize * prefsRef.current.lineHeight;
        setRulerY((y) => {
          const base = y ?? geoRef.current.topPad + step / 2;
          return Math.max(0, Math.min(geoRef.current.height, base + (key === 'ArrowDown' ? step : -step)));
        });
      } else if (key === 'Escape') {
        setPanel(null);
        setLightbox(null);
        setPopover(null);
      }
    },
    [],
  );
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  useEffect(() => {
    if (!book) return;
    const onKey = (e: KeyboardEvent) => {
      // Only when nothing else on screen has the keyboard (the sidebar list,
      // a menu): the page itself, or nothing focused.
      if (!stageRef.current?.isConnected) return;
      const active = document.activeElement;
      if (active && active !== document.body && !active.closest('.book-page')) return;
      handleKey(e);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [book, handleKey]);

  const frameCleanupRef = useRef<(() => void) | null>(null);
  const onFrameLoad = useCallback(() => {
    frameCleanupRef.current?.();
    frameCleanupRef.current = null;
    const frame = frameRef.current;
    const doc = frame?.contentDocument;
    const win = frame?.contentWindow;
    if (!doc || !win) return;
    const style = doc.getElementById('pore-reader-css');
    if (style && style.textContent !== readerCssRef.current) style.textContent = readerCssRef.current;

    // Marks first, so the page opens with them drawn and measures them.
    paintMarks(doc, dataRef.current.marks.filter((m) => m.spineIndex === spineRef.current));

    // Selecting text: the bar appears once the pointer is up (or, for touch
    // selection handles, once the selection has settled).
    let pointerDown = false;
    let hadPopover = false;
    let selTimer = 0;
    doc.addEventListener('pointerdown', () => {
      pointerDown = true;
      hadPopover = Boolean(popoverRef.current);
      if (popoverRef.current) setPopover(null);
    });
    doc.addEventListener('pointerup', () => {
      pointerDown = false;
      window.clearTimeout(selTimer);
      selTimer = window.setTimeout(() => selectionHandlersRef.current.check(), 10);
    });
    doc.addEventListener('selectionchange', () => {
      if (pointerDown) return;
      window.clearTimeout(selTimer);
      selTimer = window.setTimeout(() => selectionHandlersRef.current.check(), 280);
    });

    doc.addEventListener('click', (e) => {
      lastActivityRef.current = Date.now();
      const target = e.target as Element | null;
      if (String(win.getSelection() ?? '').trim()) return;
      // A tap that closed a card only closes it.
      if (hadPopover) {
        hadPopover = false;
        return;
      }
      const markEl = target?.closest?.(`[${MARK_ATTR}]`);
      if (markEl && !target?.closest?.('a')) {
        // Overlapping marks nest; the tap means the shortest one under it.
        const ids: string[] = [];
        for (let el: Element | null = markEl; el; el = el.parentElement?.closest(`[${MARK_ATTR}]`) ?? null) {
          ids.push(el.getAttribute(MARK_ATTR) ?? '');
        }
        selectionHandlersRef.current.openMark(ids, markEl.getBoundingClientRect());
        return;
      }
      const a = target?.closest?.('a');
      if (a) {
        e.preventDefault();
        if (a.hasAttribute('data-pore-next')) handlersRef.current.next();
        else if (a.getAttribute('data-pore-external')) {
          const ext = (a.getAttribute('data-pore-external') ?? '').trim();
          if (/^(https?|mailto):/i.test(ext)) {
            window.open(ext, '_blank', 'noopener,noreferrer');
          }
        } else if (a.getAttribute('data-pore-href')) {
          followLinkRef.current(a.getAttribute('data-pore-href') ?? '');
        }
        return;
      }
      // Elements from the frame belong to its window, so `instanceof` against
      // this window's classes would fail; read attributes instead.
      const img = target?.closest?.('img, image') ?? null;
      if (img) {
        const box = img.getBoundingClientRect();
        const src =
          img.getAttribute('src') ??
          img.getAttribute('href') ??
          img.getAttributeNS('http://www.w3.org/1999/xlink', 'href');
        if (src && box.width > 48 && box.height > 48) {
          setLightbox(src);
          return;
        }
      }
      if (String(win.getSelection() ?? '').trim()) return;
      const x = e.clientX / Math.max(1, geoRef.current.width);
      if (!isScrollRef.current && x < 0.28) handlersRef.current.prev();
      else if (!isScrollRef.current && x > 0.72) handlersRef.current.next();
      else setChromeHidden((h) => !h);
    });

    doc.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) {
        // App shortcuts (search, new note…) still work while the page has focus.
        document.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: e.key,
            code: e.code,
            ctrlKey: e.ctrlKey,
            metaKey: e.metaKey,
            altKey: e.altKey,
            shiftKey: e.shiftKey,
            bubbles: true,
            cancelable: true,
          }),
        );
        return;
      }
      handleKey(e);
    });

    let wheelAt = 0;
    doc.addEventListener(
      'wheel',
      (e) => {
        lastActivityRef.current = Date.now();
        if (isScrollRef.current) return;
        e.preventDefault();
        const now = Date.now();
        if (now - wheelAt < 380 || Math.abs(e.deltaY) + Math.abs(e.deltaX) < 8) return;
        wheelAt = now;
        if (e.deltaY > 0 || e.deltaX > 0) handlersRef.current.next();
        else handlersRef.current.prev();
      },
      { passive: false },
    );

    let touchX = 0;
    let touchY = 0;
    doc.addEventListener('touchstart', (e) => {
      touchX = e.touches[0]?.clientX ?? 0;
      touchY = e.touches[0]?.clientY ?? 0;
    }, { passive: true });
    doc.addEventListener('touchend', (e) => {
      lastActivityRef.current = Date.now();
      if (isScrollRef.current) return;
      const dx = (e.changedTouches[0]?.clientX ?? 0) - touchX;
      const dy = (e.changedTouches[0]?.clientY ?? 0) - touchY;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        if (dx < 0) handlersRef.current.next();
        else handlersRef.current.prev();
      }
    });

    let raf = 0;
    doc.addEventListener('mousemove', (e) => {
      lastActivityRef.current = Date.now();
      if (prefsRef.current.ruler === 'off') return;
      // Snap the band to the line of text under the pointer, so it frames
      // one line instead of straddling two.
      let y = e.clientY;
      const pitch = prefsRef.current.fontSize * prefsRef.current.lineHeight;
      const caret = doc.caretRangeFromPoint?.(e.clientX, e.clientY);
      const box = caret?.getClientRects()[0] ?? caret?.getBoundingClientRect();
      if (box && box.height > 0) {
        const mid = box.top + box.height / 2;
        if (Math.abs(mid - e.clientY) < pitch) y = mid;
      }
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setRulerY(y));
    });

    let scrollTimer = 0;
    let tickRaf = 0;
    win.addEventListener('scroll', () => {
      if (!isScrollRef.current) {
        // Pages only move by whole pages; undo the drift a selection drag or
        // a find-in-page can cause.
        const se = doc.scrollingElement;
        const want = pageRef.current * geoRef.current.width;
        if (se && Math.abs(se.scrollLeft - want) > 1) se.scrollLeft = want;
        return;
      }
      cancelAnimationFrame(tickRaf);
      tickRaf = requestAnimationFrame(() => bumpLayoutRef.current());
      const open = popoverRef.current?.kind;
      if (open === 'select' || open === 'mark' || open === 'stickers') setPopover(null);
      lastActivityRef.current = Date.now();
      setScrollFrac(currentFractionRef.current());
      window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(() => recordLocationRef.current(), 400);
    });

    // Images and web fonts change the layout after load; measure again then.
    // A jump to an anchor or search hit is re-aimed after late layout changes;
    // otherwise the reader keeps the share of the chapter it was at.
    const remeasure = () => {
      if (stickyRef.current) {
        pendingRef.current = stickyRef.current;
        relayoutRef.current();
      } else {
        relayoutRef.current(currentFractionRef.current());
      }
    };
    for (const img of Array.from(doc.images)) {
      if (!img.complete) img.addEventListener('load', remeasure, { once: true });
    }
    void doc.fonts?.ready.then(() => {
      if (frameRef.current?.contentDocument === doc) remeasure();
    });

    const cleanupFrame = () => {
      window.clearTimeout(selTimer);
      window.clearTimeout(scrollTimer);
      cancelAnimationFrame(raf);
      cancelAnimationFrame(tickRaf);
    };
    win.addEventListener('pagehide', cleanupFrame, { once: true });
    frameCleanupRef.current = cleanupFrame;

    relayoutRef.current();
    setReadyKey(frameKeyRef.current);
  }, [handleKey]);

  const isScrollRef = useRef(isScroll);
  isScrollRef.current = isScroll;
  const relayoutRef = useRef(relayout);
  relayoutRef.current = relayout;
  const currentFractionRef = useRef(currentFraction);
  currentFractionRef.current = currentFraction;
  const recordLocationRef = useRef(recordLocation);
  recordLocationRef.current = recordLocation;

  /* ───────────── Reading time ───────────── */
  const pendingSecondsRef = useRef(0);
  const sessionCountedRef = useRef(false);
  useEffect(() => {
    if (!book) return;
    lastActivityRef.current = Date.now();
    const flushTime = () => {
      const secs = pendingSecondsRef.current;
      if (secs <= 0) return;
      pendingSecondsRef.current = 0;
      const countSession = !sessionCountedRef.current;
      sessionCountedRef.current = true;
      commit((d) => ({
        ...d,
        stats: {
          ...addReadingTime(d.stats, secs, Date.now()),
          sessions: d.stats.sessions + (countSession ? 1 : 0),
        },
      }));
    };
    let ticks = 0;
    const timer = window.setInterval(() => {
      const active =
        document.visibilityState === 'visible' && Date.now() - lastActivityRef.current < IDLE_AFTER_MS;
      if (active) pendingSecondsRef.current += TICK_MS / 1000;
      ticks += 1;
      if (ticks % 6 === 0) flushTime();
    }, TICK_MS);
    const onHide = () => {
      flushTime();
      flushSave();
    };
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
      flushTime();
      flushSave();
    };
  }, [book, commit, flushSave]);

  /* ───────────── Panels ───────────── */
  const [panel, setPanel] = useState<Panel>(null);
  const togglePanel = (p: Panel) => setPanel((cur) => (cur === p ? null : p));
  // Android's back closes one surface per press, newest first. The panel, the card and
  // the picture each get a layer, so a picture opened over a panel closes on its own.
  // (Escape still clears all three at once.)
  useBackLayer(panel !== null, () => setPanel(null));
  useBackLayer(popover !== null, () => setPopover(null));
  useBackLayer(lightbox !== null, () => setLightbox(null));

  const chapterLabel = useMemo(() => {
    if (!book) return '';
    let label = '';
    const here = isScroll ? scrollFrac + 0.02 : page;
    book.toc.forEach((entry, i) => {
      if (entry.spineIndex < spineIndex) label = entry.label;
      else if (entry.spineIndex === spineIndex) {
        const at = entry.fragment ? anchorPos[i] : 0;
        if (at === undefined ? !label : at <= here) label = entry.label;
      }
    });
    return label;
  }, [book, spineIndex, isScroll, scrollFrac, page, anchorPos]);

  // Bookmarks on the page being shown.
  const pageBookmark = useMemo(() => {
    if (!book) return null;
    return (
      data.bookmarks.find((b) => {
        if (b.spineIndex !== spineIndex) return false;
        if (isScroll) return Math.abs(b.fraction - scrollFrac) < 0.04;
        return pageForFraction(b.fraction, pageCount) === page;
      }) ?? null
    );
  }, [book, data.bookmarks, spineIndex, isScroll, scrollFrac, pageCount, page]);

  const toggleBookmark = () => {
    if (!book || !canSaveProgress) return;
    if (pageBookmark) {
      commit((d) => ({ ...d, bookmarks: d.bookmarks.filter((b) => b.id !== pageBookmark.id) }));
      return;
    }
    const doc = frameDoc();
    const label = doc ? visibleTextStart(doc, geoRef.current) : '';
    const bm: BookBookmark = {
      id: `bm_${Date.now().toString(36)}`,
      spineIndex,
      fraction: currentFraction(),
      label,
      chapter: chapterLabel,
      createdAt: Date.now(),
    };
    commit((d) => ({
      ...d,
      bookmarks: [...d.bookmarks, bm].sort(
        (a, b) => a.spineIndex - b.spineIndex || a.fraction - b.fraction,
      ),
    }));
    onNotify?.('Marcador adicionado');
  };

  /* ───────────── Marks, notes, post-its and stickers ───────────── */
  const canAnnotate = canSaveProgress;
  const [markPrefs, setMarkPrefsState] = useState(loadMarkPrefs);
  const setMarkPrefs = (patch: Partial<{ color: MarkColor; style: MarkStyle }>) => {
    setMarkPrefsState((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(MARK_PREFS_KEY, JSON.stringify(next));
      } catch {
        // storage blocked: the choice still holds for this session
      }
      return next;
    });
  };
  const bodyRef = useRef<HTMLDivElement>(null);
  const chapterLabelRef = useRef(chapterLabel);
  chapterLabelRef.current = chapterLabel;
  const [pickerTarget, setPickerTarget] = useState<StickerTarget | null>(null);
  // Android's back closes the sticker picker, like Escape, before the popover under it.
  useBackLayer(pickerTarget !== null, () => setPickerTarget(null));
  const [undo, setUndo] = useState<{ label: string; restore: () => void } | null>(null);
  useEffect(() => {
    if (!undo) return;
    const t = window.setTimeout(() => setUndo(null), 6000);
    return () => window.clearTimeout(t);
  }, [undo]);

  /** A rectangle in the frame's viewport, as an anchor in the reader body. */
  const frameAnchor = (r: { left: number; right: number; top: number; bottom: number }): PopAnchor => {
    const f = frameRef.current?.getBoundingClientRect();
    const b = bodyRef.current?.getBoundingClientRect();
    const dx = (f?.left ?? 0) - (b?.left ?? 0);
    const dy = (f?.top ?? 0) - (b?.top ?? 0);
    return { x: dx + (r.left + r.right) / 2, top: dy + r.top, bottom: dy + r.bottom };
  };
  /** A rectangle in this window, as an anchor in the reader body. */
  const screenAnchor = (r: DOMRect): PopAnchor => {
    const b = bodyRef.current?.getBoundingClientRect();
    return { x: r.left - (b?.left ?? 0) + r.width / 2, top: r.top - (b?.top ?? 0), bottom: r.bottom - (b?.top ?? 0) };
  };

  /** The passage selected in the page, trimmed, with the part of it on screen. */
  const readSelection = (): { sel: SelectionInfo; anchor: PopAnchor } | null => {
    const doc = frameDoc();
    const s = doc?.getSelection();
    if (!doc?.body || !s || s.isCollapsed || s.rangeCount === 0) return null;
    const range = s.getRangeAt(0);
    if (!doc.body.contains(range.commonAncestorContainer)) return null;
    const collected = collectText(doc.body);
    const raw = {
      start: offsetOfPoint(collected, range.startContainer, range.startOffset),
      end: offsetOfPoint(collected, range.endContainer, range.endOffset),
    };
    const { start, end } = trimSelection(collected.text, raw.start, raw.end);
    if (end <= start) return null;
    const frameW = frameRef.current?.clientWidth ?? geoRef.current.width;
    const frameH = frameRef.current?.clientHeight ?? geoRef.current.height;
    const rects = Array.from(range.getClientRects()).filter(
      (r) => r.width > 0 && r.right > 0 && r.left < frameW && r.bottom > 0 && r.top < frameH,
    );
    if (rects.length === 0) return null;
    const first = rects[0];
    const box = {
      left: Math.min(...rects.map((r) => r.left)),
      right: Math.max(...rects.map((r) => r.right)),
      top: first.top,
      bottom: Math.max(...rects.map((r) => r.bottom)),
    };
    return {
      sel: {
        start,
        end,
        quote: collected.text.slice(start, end),
        fraction: collected.text.length ? start / collected.text.length : 0,
      },
      anchor: frameAnchor(box),
    };
  };

  const clearFrameSelection = () => frameDoc()?.getSelection()?.removeAllRanges();

  const updateMark = (id: string, patch: Partial<BookMark>) => {
    if (!canAnnotate) return;
    commit((d) => ({
      ...d,
      marks: d.marks.map((m) => (m.id === id ? { ...m, ...patch, updatedAt: Date.now() } : m)),
    }));
  };
  const updatePin = (id: string, patch: Partial<BookPin>) => {
    if (!canAnnotate) return;
    commit((d) => ({
      ...d,
      pins: d.pins.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: Date.now() } : p)),
    }));
  };

  /** Marks the selected passage (or restyles the mark that covers exactly it). */
  const addMark = (sel: SelectionInfo, patch: Partial<BookMark> = {}): string | null => {
    if (!canAnnotate) return null;
    const same = dataRef.current.marks.find(
      (m) => m.spineIndex === spineRef.current && m.start === sel.start && m.end === sel.end,
    );
    clearFrameSelection();
    if (same) {
      updateMark(same.id, patch);
      return same.id;
    }
    const now = Date.now();
    const mark: BookMark = {
      id: newAnnotationId('mk'),
      spineIndex: spineRef.current,
      start: sel.start,
      end: sel.end,
      quote: sel.quote,
      fraction: sel.fraction,
      color: markPrefs.color,
      style: markPrefs.style,
      favorite: false,
      note: '',
      chapter: chapterLabelRef.current,
      createdAt: now,
      updatedAt: now,
      ...patch,
    };
    commit((d) => ({ ...d, marks: [...d.marks, mark] }));
    return mark.id;
  };

  /** Puts a post-it or a sticker by the text at offset `at`. */
  const addPin = (kind: BookPin['kind'], at: number, extra: Partial<BookPin> = {}): BookPin | null => {
    const doc = frameDoc();
    if (!canAnnotate || !doc?.body) return null;
    const text = collectText(doc.body).text;
    const spot = Math.max(0, Math.min(at, Math.max(0, text.length - 1)));
    const now = Date.now();
    const pin: BookPin = {
      id: newAnnotationId('pin'),
      kind,
      spineIndex: spineRef.current,
      at: spot,
      quote: text.slice(spot, spot + 40),
      fraction: text.length ? spot / text.length : 0,
      dx: 0,
      dy: 0,
      color: kind === 'sticky' ? 'yellow' : markPrefs.color,
      text: '',
      sticker: '',
      chapter: chapterLabelRef.current,
      createdAt: now,
      updatedAt: now,
      ...extra,
    };
    clearFrameSelection();
    commit((d) => ({ ...d, pins: [...d.pins, pin] }));
    return pin;
  };

  /** Removes a mark or pin, with a moment to take it back. */
  const removeAnnotation = (item: BookMark | BookPin) => {
    if (!canAnnotate) return;
    const isPin = 'kind' in item;
    commit((d) =>
      isPin
        ? { ...d, pins: d.pins.filter((p) => p.id !== item.id) }
        : { ...d, marks: d.marks.filter((m) => m.id !== item.id) },
    );
    setPopover(null);
    setUndo({
      label: isPin ? (item.kind === 'sticky' ? 'Post-it removido' : 'Figurinha removida') : 'Marcação removida',
      restore: () =>
        commit((d) =>
          isPin
            ? { ...d, pins: d.pins.some((p) => p.id === item.id) ? d.pins : [...d.pins, item] }
            : { ...d, marks: d.marks.some((m) => m.id === item.id) ? d.marks : [...d.marks, item] },
        ),
    });
  };

  const copyText = (text: string, message = 'Trecho copiado') => {
    void navigator.clipboard?.writeText(text).then(
      () => onNotify?.(message),
      () => onNotify?.('Não foi possível copiar'),
    );
  };
  const quoteForCopy = (quote: string) => {
    const by = [data.author, data.title].filter(Boolean).join(', ');
    return `“${quote.replace(/\s+/g, ' ').trim()}”${by ? `\n— ${by}` : ''}`;
  };

  const placeSticker = (target: StickerTarget, sticker: string) => {
    if ('pinId' in target) updatePin(target.pinId, { sticker });
    else addPin('sticker', target.at, { sticker });
    setPopover(null);
    setPickerTarget(null);
  };

  /* ───────────── Reading note (fichamento) and study cards ───────────── */
  const canUseReadingNote = Boolean(onReadingNote) && canAnnotate;
  const readingNoteShown = Boolean(sideNoteId && data.notesNoteId && sideNoteId === data.notesNoteId);

  /** Appends to the reading note (making it on first use); returns false when it could not. */
  const writeReadingNote = (markdown: string | null, open: boolean): boolean => {
    if (!onReadingNote) return false;
    const d = dataRef.current;
    const id = onReadingNote(d.notesNoteId, readingNoteIntro(note.title, d.author), markdown, open);
    if (!id) return false;
    if (id !== d.notesNoteId) commit((prev) => ({ ...prev, notesNoteId: id }), true);
    return true;
  };

  const toggleReadingNote = () => {
    if (readingNoteShown) onCloseReadingNote?.();
    else writeReadingNote(null, true);
  };

  /** A passage (and its note) into the reading note, opened beside the book. */
  const sendPassage = (passage: Pick<BookMark, 'quote' | 'note' | 'chapter' | 'favorite'>) => {
    const md = passageToMarkdown(passage, note.title);
    if (md && writeReadingNote(md, true)) onNotify?.('Trecho enviado ao fichamento');
    setPopover(null);
  };

  /**
   * A fill-in-the-blank card from a passage: the sentence around it with the
   * passage hidden, written to the reading note, where Estudos collects it.
   */
  const makeFlashcard = (start: number, end: number, chapter: string, quote = '') => {
    const doc = frameDoc();
    if (!doc?.body) return;
    const text = collectText(doc.body).text;
    const at = quote ? resolveAnchor(text, start, end, quote) : { start, end };
    const line = at ? buildClozeLine(text, at.start, at.end) : null;
    if (!line) {
      onNotify?.('Selecione uma palavra ou expressão curta, dentro de um parágrafo');
      return;
    }
    const source = [chapter.trim(), wikiLinkTo(note.title)].filter(Boolean).join(' · ');
    const md = source ? `${line}\n_— ${source}_` : line;
    if (writeReadingNote(md, false)) onNotify?.('Flashcard criado no fichamento: já aparece em Estudos');
    clearFrameSelection();
    setPopover(null);
  };

  /** Called from inside the frame: selection settled, or a mark tapped. */
  const selectionHandlersRef = useRef({
    check: () => {},
    openMark: (_ids: string[], _rect: DOMRect) => {},
  });
  selectionHandlersRef.current = {
    check: () => {
      const found = readSelection();
      if (found) {
        setPopover({ kind: 'select', sel: found.sel, anchor: found.anchor });
      } else if (popoverRef.current?.kind === 'select') {
        setPopover(null);
      }
    },
    openMark: (ids, rect) => {
      const hits = dataRef.current.marks.filter((m) => ids.includes(m.id));
      if (hits.length === 0) return;
      const mark = hits.reduce((a, b) => (b.end - b.start < a.end - a.start ? b : a));
      setPopover({ kind: 'mark', id: mark.id, anchor: frameAnchor(rect) });
    },
  };
  const bumpLayoutRef = useRef(bumpLayout);
  bumpLayoutRef.current = bumpLayout;

  // Redraw marks when they change in a way that shows (not while a note is typed).
  const marksHere = useMemo(
    () => data.marks.filter((m) => m.spineIndex === spineIndex),
    [data.marks, spineIndex],
  );
  const paintKey = marksHere
    .map((m) => `${m.id}:${m.start}:${m.end}:${m.color}:${m.style}:${m.favorite ? 1 : 0}:${m.note.trim() ? 1 : 0}`)
    .join('|');
  const marksHereRef = useRef(marksHere);
  marksHereRef.current = marksHere;
  useEffect(() => {
    const doc = frameDoc();
    if (!frameReady || !doc) return;
    paintMarks(doc, marksHereRef.current);
  }, [paintKey, frameReady]);

  // Where the pins of the page on screen sit, in the frame's coordinates.
  const pinsHere = useMemo(() => data.pins.filter((p) => p.spineIndex === spineIndex), [data.pins, spineIndex]);
  const [pinBoxes, setPinBoxes] = useState<PinBox[]>([]);
  useLayoutEffect(() => {
    const doc = frameDoc();
    if (!frameReady || !doc?.body || pinsHere.length === 0) {
      setPinBoxes((prev) => (prev.length ? [] : prev));
      return;
    }
    const collected = collectText(doc.body);
    const g = geoRef.current;
    const frameW = frameRef.current?.clientWidth ?? g.width;
    const frameH = frameRef.current?.clientHeight ?? g.height;
    const out: PinBox[] = [];
    for (const pin of pinsHere) {
      const at = resolvePinOffset(collected.text, pin.at, pin.quote);
      if (at === null) continue;
      const range = rangeForOffsets(doc, collected, at, Math.min(collected.text.length, at + 1));
      const r = range ? (range.getClientRects()[0] ?? range.getBoundingClientRect()) : null;
      if (!r || (r.width === 0 && r.height === 0)) continue;
      const onScreen = isScroll
        ? r.bottom > -60 && r.top < frameH + 60
        : r.left >= -2 && r.left < frameW - 1;
      if (!onScreen) continue;
      // Pins start in the margins beside their line, post-its on the right and
      // stickers on the left, so they never cover the text unless dragged there.
      const colW = isScroll ? frameW : g.width / Math.max(1, g.columns);
      const col = isScroll ? 0 : Math.floor(r.left / colW);
      const textLeft = isScroll ? (frameW - Math.min(frameW, g.width)) / 2 + g.sidePad : col * colW + g.sidePad;
      const textRight = isScroll
        ? (frameW + Math.min(frameW, g.width)) / 2 - g.sidePad
        : (col + 1) * colW - g.sidePad;
      const mid = r.top + r.height / 2;
      let x: number;
      let y: number;
      if (pin.kind === 'sticky') {
        x = g.sidePad >= 34 ? textRight + 8 : textRight - 22;
        y = mid - 12;
      } else {
        x = g.sidePad >= 44 ? textLeft - 46 : textLeft - g.sidePad;
        y = mid - 19;
      }
      const maxX = Math.max(0, frameW - (pin.kind === 'sticky' ? 28 : 48));
      const maxY = Math.max(0, frameH - (pin.kind === 'sticky' ? 28 : 40));
      out.push({
        pin,
        x: Math.max(0, Math.min(maxX, x + pin.dx)),
        y: Math.max(0, Math.min(maxY, y + pin.dy)),
        baseX: x,
        baseY: y,
        maxX,
        maxY,
      });
    }
    setPinBoxes(out);
  }, [pinsHere, frameReady, layoutTick, isScroll, geo]);

  // A press anywhere outside a card closes it.
  useEffect(() => {
    if (!popover) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (t?.closest?.('.book-pop, .book-pin, .emoji-picker, [role="dialog"]')) return;
      setPopover(null);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [popover]);

  /* Search across chapters. */
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const searchRunRef = useRef(0);
  const textCacheRef = useRef(new Map<number, string>());
  useEffect(() => {
    textCacheRef.current.clear();
  }, [book]);

  const runSearch = async () => {
    if (!book) return;
    const q = query.trim();
    if (q.length < 2) {
      setHits(null);
      return;
    }
    const run = ++searchRunRef.current;
    setSearching(true);
    const needle = q.toLocaleLowerCase();
    const found: SearchHit[] = [];
    for (let i = 0; i < book.spine.length && found.length < 300; i++) {
      let text = textCacheRef.current.get(i);
      if (text === undefined) {
        text = chapterText(book, i);
        textCacheRef.current.set(i, text);
      }
      const hay = text.toLocaleLowerCase();
      let from = 0;
      let occurrence = 0;
      for (;;) {
        const at = hay.indexOf(needle, from);
        if (at < 0 || found.length >= 300) break;
        found.push({
          spineIndex: i,
          occurrence,
          before: text.slice(Math.max(0, at - 50), at).replace(/\s+/g, ' ').trimStart(),
          match: text.slice(at, at + q.length),
          after: text.slice(at + q.length, at + q.length + 70).replace(/\s+/g, ' '),
        });
        occurrence += 1;
        from = at + needle.length;
      }
      if (i % 8 === 7) {
        await new Promise((r) => setTimeout(r, 0));
        if (run !== searchRunRef.current) return;
      }
    }
    if (run !== searchRunRef.current) return;
    setHits(found);
    setSearching(false);
  };

  /* ───────────── Derived numbers ───────────── */
  const spineCount = book?.spine.length ?? data.spineWeights.length;
  const weights = book ? weightsFor(book) : data.spineWeights;
  // Until the chapter is laid out, the saved place stands in for the view.
  const viewEnd: BookLocation = !frameReady
    ? data.location
    : {
        spineIndex,
        fraction: isScroll ? scrollFrac : pageCount > 0 ? (page + 1) / pageCount : 0,
      };
  const progress = spineCount > 0 ? bookProgress(weights, spineCount, viewEnd) : 0;
  const pct = Math.round(progress * 100);
  const totalWeight = locationToWeight(weights, spineCount, { spineIndex: spineCount - 1, fraction: 1 }).total;
  const secondsLeftBook = estimateSecondsLeft(data.stats, totalWeight * (1 - progress));
  const chapterWeight = weights[spineIndex] ?? 0;
  const secondsLeftChapter = estimateSecondsLeft(
    data.stats,
    chapterWeight * (1 - Math.min(1, viewEnd.fraction)),
  );

  const [scrub, setScrub] = useState<number | null>(null);

  /* ───────────── Rendering ───────────── */
  if (!data.src) {
    return (
      <div
        className={`book-page book-page--empty${dragOver ? ' is-drag' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!readOnly) setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
      >
        <div className="book-empty">
          <span className="book-empty-icon">
            <BookOpenIcon size={30} />
          </span>
          <h2 className="book-empty-title">Envie um livro para ler aqui</h2>
          <p className="book-empty-sub">
            Arraste um arquivo <strong>.epub</strong> para esta página ou escolha no seu dispositivo.
            O livro fica guardado só aqui, com o seu progresso, marcadores e tempo de leitura.
          </p>
          <button
            type="button"
            className="primary-mono-btn"
            disabled={readOnly || importing}
            onClick={() => fileInputRef.current?.click()}
          >
            <UploadIcon size={15} />
            <span>{importing ? 'Abrindo livro…' : 'Escolher EPUB'}</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".epub,application/epub+zip"
            hidden
            onChange={onFileChosen}
          />
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="book-page book-page--empty">
        <div className="book-empty">
          <span className="book-empty-icon">
            <BookOpenIcon size={30} />
          </span>
          <h2 className="book-empty-title">Não foi possível abrir {data.title || 'o livro'}</h2>
          <p className="book-empty-sub">{loadError}</p>
          {!readOnly && (
            <button type="button" className="primary-mono-btn" onClick={() => fileInputRef.current?.click()}>
              <UploadIcon size={15} />
              <span>Enviar o arquivo de novo</span>
            </button>
          )}
          <input ref={fileInputRef} type="file" accept=".epub,application/epub+zip" hidden onChange={onFileChosen} />
        </div>
      </div>
    );
  }

  const rulerHeight = Math.round(prefs.fontSize * prefs.lineHeight * prefs.rulerLines + 6);
  const rulerTop = rulerY === null ? null : Math.max(0, rulerY - rulerHeight / 2);
  const bookTitle = data.title || note.title || 'Livro';

  return (
    <div
      className={`book-page${chromeHidden ? ' is-immersive' : ''}${palette.dark ? ' is-dark' : ''}`}
      style={
        {
          '--book-bg': palette.bg,
          '--book-fg': palette.fg,
          '--book-muted': palette.muted,
        } as CSSProperties
      }
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        if (!readOnly && Array.from(e.dataTransfer.files).some((f) => /\.epub$/i.test(f.name))) {
          if (window.confirm('Trocar este livro pelo arquivo solto? O progresso começa do zero.')) onDrop(e);
          else e.preventDefault();
        } else e.preventDefault();
      }}
    >
      <header className="book-bar">
        <div className="book-bar-group">
          <BarButton label="Sumário" active={panel === 'toc'} onClick={() => togglePanel('toc')}>
            <ListTreeIcon size={17} />
          </BarButton>
          <BarButton label="Marcadores" active={panel === 'bookmarks'} onClick={() => togglePanel('bookmarks')}>
            <BookmarkIcon size={17} />
          </BarButton>
          <BarButton label="Marcações e notas" active={panel === 'notes'} onClick={() => togglePanel('notes')}>
            <HighlightIcon size={17} />
          </BarButton>
          {canUseReadingNote && (
            <BarButton
              label={readingNoteShown ? 'Fechar fichamento' : 'Fichamento ao lado'}
              active={readingNoteShown}
              onClick={toggleReadingNote}
            >
              <FileDocIcon size={17} />
            </BarButton>
          )}
          <BarButton label="Buscar no livro" active={panel === 'search'} onClick={() => togglePanel('search')}>
            <SearchIcon size={17} />
          </BarButton>
        </div>
        <div className="book-bar-title" title={bookTitle}>
          <span className="book-bar-book">{bookTitle}</span>
          {chapterLabel && <span className="book-bar-chapter">{chapterLabel}</span>}
        </div>
        <div className="book-bar-group">
          <BarButton label="Texto e layout" active={panel === 'settings'} onClick={() => togglePanel('settings')}>
            <TypeIcon size={17} />
          </BarButton>
          <BarButton
            label={prefs.ruler === 'off' ? 'Régua de leitura' : 'Desligar régua'}
            active={prefs.ruler !== 'off'}
            onClick={() => setPrefs({ ruler: prefs.ruler === 'off' ? 'line' : 'off' })}
          >
            <RulerLineIcon size={17} />
          </BarButton>
          <BarButton label="Acompanhamento" active={panel === 'stats'} onClick={() => togglePanel('stats')}>
            <ActivityLogIcon size={17} />
          </BarButton>
          <BarButton
            label="Tela cheia"
            onClick={() => {
              const root = stageRef.current?.closest('.book-page');
              if (document.fullscreenElement) void document.exitFullscreen();
              else void root?.requestFullscreen?.();
            }}
          >
            <MaximizeIcon size={16} />
          </BarButton>
          <BarButton
            label={pageBookmark ? 'Remover marcador desta página' : 'Marcar esta página'}
            active={Boolean(pageBookmark)}
            onClick={toggleBookmark}
          >
            <BookmarkIcon size={17} filled={Boolean(pageBookmark)} />
          </BarButton>
        </div>
      </header>

      <div ref={bodyRef} className="book-body">
        <button
          type="button"
          className="book-turn book-turn--prev"
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          aria-label="Página anterior"
          onClick={prev}
          hidden={isScroll}
        >
          <ChevronLeftIcon size={20} />
        </button>

        <div ref={stageRef} className="book-stage">
          {book && srcDoc && (
            <div
              className={`book-frame-wrap${frameReady ? ' is-ready' : ''}`}
              style={{ width: isScroll ? '100%' : geo.width, height: geo.height }}
            >
              <iframe
                key={`${spineIndex}-${isScroll ? 's' : 'p'}`}
                ref={frameRef}
                className="book-frame"
                title={`${bookTitle}: ${chapterLabel || `parte ${spineIndex + 1}`}`}
                sandbox="allow-same-origin"
                srcDoc={srcDoc}
                onLoad={onFrameLoad}
                style={{ width: isScroll ? '100%' : geo.width, height: geo.height }}
              />
              {frameReady && pinBoxes.length > 0 && (
                <PinsLayer
                  boxes={pinBoxes}
                  canEdit={canAnnotate}
                  activeId={popover && (popover.kind === 'sticky' ? popover.id : null)}
                  onOpen={(pin, rect) => {
                    const anchor = screenAnchor(rect);
                    if (pin.kind === 'sticky') setPopover({ kind: 'sticky', id: pin.id, anchor });
                    else if (canAnnotate) setPopover({ kind: 'stickers', anchor, target: { pinId: pin.id } });
                  }}
                  onMove={(pin, dx, dy) => updatePin(pin.id, { dx, dy })}
                />
              )}
              {prefs.ruler !== 'off' && rulerTop !== null && (
                <div className={`book-ruler book-ruler--${prefs.ruler}`} aria-hidden="true">
                  <div className="book-ruler-shade" style={{ height: rulerTop }} />
                  <div className="book-ruler-band" style={{ top: rulerTop, height: rulerHeight }} />
                  <div className="book-ruler-shade book-ruler-shade--below" style={{ top: rulerTop + rulerHeight }} />
                </div>
              )}
            </div>
          )}
          {!book && <div className="book-loading">Abrindo o livro…</div>}
        </div>

        <button
          type="button"
          className="book-turn book-turn--next"
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          aria-label="Próxima página"
          onClick={next}
          hidden={isScroll}
        >
          <ChevronRightIcon size={20} />
        </button>

        {linkBack && (
          <button
            type="button"
            className="book-link-back"
            onClick={() => {
              const back = linkBack;
              setLinkBack(null);
              goTo(back.spineIndex, { fraction: back.fraction });
            }}
          >
            <ArrowLeftIcon size={14} />
            <span>Voltar</span>
          </button>
        )}

        {undo && (
          <div className={`book-undo${linkBack ? ' is-raised' : ''}`} role="status">
            <span>{undo.label}</span>
            <button
              type="button"
              onClick={() => {
                undo.restore();
                setUndo(null);
              }}
            >
              Desfazer
            </button>
          </div>
        )}

        {popover?.kind === 'select' && (
          <MarkToolbar
            anchor={popover.anchor}
            mark={null}
            color={markPrefs.color}
            style={markPrefs.style}
            canEdit={canAnnotate}
            onColor={(color) => {
              setMarkPrefs({ color });
              addMark(popover.sel, { color });
              setPopover(null);
            }}
            onStyle={(style) => {
              setMarkPrefs({ style });
              addMark(popover.sel, { style });
              setPopover(null);
            }}
            onFavorite={() => {
              addMark(popover.sel, { favorite: true });
              setPopover(null);
              onNotify?.('Trecho favoritado');
            }}
            onNote={() => {
              const id = addMark(popover.sel);
              if (id) setPopover({ kind: 'note', id, anchor: popover.anchor });
            }}
            onSticky={() => {
              const pin = addPin('sticky', popover.sel.start);
              if (pin) setPopover({ kind: 'sticky', id: pin.id, anchor: popover.anchor });
            }}
            onSticker={() =>
              setPopover({
                kind: 'stickers',
                anchor: popover.anchor,
                target: { at: Math.max(popover.sel.start, popover.sel.end - 1) },
              })
            }
            onCopy={() => {
              copyText(quoteForCopy(popover.sel.quote));
              setPopover(null);
            }}
            onSendToNotes={
              canUseReadingNote
                ? () => {
                    // What goes to the notes stays marked in the book.
                    const sel = popover.sel;
                    addMark(sel);
                    sendPassage({ quote: sel.quote, note: '', chapter: chapterLabelRef.current, favorite: false });
                  }
                : undefined
            }
            onFlashcard={
              canUseReadingNote
                ? () => makeFlashcard(popover.sel.start, popover.sel.end, chapterLabelRef.current)
                : undefined
            }
            onDelete={() => setPopover(null)}
          />
        )}

        {popover?.kind === 'mark' &&
          (() => {
            const mark = data.marks.find((m) => m.id === popover.id);
            if (!mark) return null;
            return (
              <MarkToolbar
                anchor={popover.anchor}
                mark={mark}
                color={mark.color}
                style={mark.style}
                canEdit={canAnnotate}
                onColor={(color) => {
                  setMarkPrefs({ color });
                  updateMark(mark.id, { color });
                }}
                onStyle={(style) => {
                  setMarkPrefs({ style });
                  updateMark(mark.id, { style });
                }}
                onFavorite={() => updateMark(mark.id, { favorite: !mark.favorite })}
                onNote={() => setPopover({ kind: 'note', id: mark.id, anchor: popover.anchor })}
                onSticky={() => {
                  const pin = addPin('sticky', mark.start);
                  if (pin) setPopover({ kind: 'sticky', id: pin.id, anchor: popover.anchor });
                }}
                onSticker={() =>
                  setPopover({ kind: 'stickers', anchor: popover.anchor, target: { at: Math.max(mark.start, mark.end - 1) } })
                }
                onCopy={() => {
                  copyText(quoteForCopy(mark.quote));
                  setPopover(null);
                }}
                onSendToNotes={canUseReadingNote ? () => sendPassage(mark) : undefined}
                onFlashcard={
                  canUseReadingNote
                    ? () => makeFlashcard(mark.start, mark.end, mark.chapter, mark.quote)
                    : undefined
                }
                onDelete={() => removeAnnotation(mark)}
              />
            );
          })()}

        {popover?.kind === 'note' &&
          (() => {
            const mark = data.marks.find((m) => m.id === popover.id);
            if (!mark) return null;
            return (
              <NoteEditor
                key={mark.id}
                anchor={popover.anchor}
                mark={mark}
                onChange={(note) => updateMark(mark.id, { note })}
                onDone={() => setPopover(null)}
              />
            );
          })()}

        {popover?.kind === 'sticky' &&
          (() => {
            const pin = data.pins.find((p) => p.id === popover.id);
            if (!pin) return null;
            return (
              <StickyEditor
                key={pin.id}
                anchor={popover.anchor}
                pin={pin}
                canEdit={canAnnotate}
                onChange={(patch) => updatePin(pin.id, patch)}
                onDelete={() => removeAnnotation(pin)}
                onDone={() => setPopover(null)}
              />
            );
          })()}

        {popover?.kind === 'stickers' && (
          <StickerTray
            anchor={popover.anchor}
            onPick={(sticker) => placeSticker(popover.target, sticker)}
            onMore={() => setPickerTarget(popover.target)}
            onDelete={
              'pinId' in popover.target
                ? () => {
                    const target = popover.target as { pinId: string };
                    const pin = data.pins.find((p) => p.id === target.pinId);
                    if (pin) removeAnnotation(pin);
                  }
                : undefined
            }
          />
        )}

        {panel && panel !== 'settings' && (
          <aside className="book-panel" aria-label="Painel do livro">
            <div className="book-panel-head">
              <span>
                {panel === 'toc'
                  ? 'Sumário'
                  : panel === 'bookmarks'
                    ? 'Marcadores'
                    : panel === 'notes'
                      ? 'Marcações e notas'
                      : panel === 'search'
                      ? 'Buscar no livro'
                      : 'Acompanhamento'}
              </span>
              <button type="button" className="book-icon-btn" aria-label="Fechar" onClick={() => setPanel(null)}>
                <CloseIcon size={14} />
              </button>
            </div>

            {panel === 'toc' && book && (
              <ol className="book-toc">
                {book.toc.length === 0 &&
                  book.spine.map((_, i) => (
                    <li key={i}>
                      <button
                        type="button"
                        className={`book-toc-item${i === spineIndex ? ' is-current' : ''}`}
                        onClick={() => {
                          goTo(i, { fraction: 0 });
                          setPanel(null);
                        }}
                      >
                        Parte {i + 1}
                      </button>
                    </li>
                  ))}
                {book.toc.map((entry, i) => (
                  <li key={i}>
                    <button
                      type="button"
                      className={`book-toc-item${entry.label === chapterLabel && entry.spineIndex <= spineIndex ? ' is-current' : ''}`}
                      style={{ paddingLeft: 12 + entry.depth * 14 }}
                      onClick={() => {
                        goTo(entry.spineIndex, entry.fragment ? { fragment: entry.fragment } : { fraction: 0 });
                        setPanel(null);
                      }}
                    >
                      {entry.label}
                    </button>
                  </li>
                ))}
              </ol>
            )}

            {panel === 'notes' && (
              <AnnotationsPanel
                marks={data.marks}
                pins={data.pins}
                canEdit={canAnnotate}
                progressOf={(spine, fraction) => bookProgress(weights, spineCount, { spineIndex: spine, fraction })}
                onGo={(item) => {
                  const isPin = 'kind' in item;
                  goTo(item.spineIndex, {
                    anchor: isPin
                      ? { start: item.at, end: item.at + Math.max(1, item.quote.length), quote: item.quote }
                      : { start: item.start, end: item.end, quote: item.quote },
                    flash: isPin ? undefined : item.id,
                  });
                  if (window.matchMedia?.('(max-width: 767px)').matches) setPanel(null);
                }}
                onUpdateMark={updateMark}
                onUpdatePin={updatePin}
                onDelete={removeAnnotation}
                onCopyAll={() => {
                  const head = `**${data.title || bookTitle}**${data.author ? ` — ${data.author}` : ''}`;
                  copyText(
                    [head, '', ...annotationsToMarkdown(data.marks, data.pins)].join('\n').trimEnd(),
                    'Marcações copiadas em Markdown',
                  );
                }}
              />
            )}

            {panel === 'bookmarks' && (
              <div className="book-list">
                {data.bookmarks.length === 0 && (
                  <p className="book-panel-empty">
                    Nenhum marcador ainda. Use o marcador no canto de cima para guardar a página atual.
                  </p>
                )}
                {data.bookmarks.map((b) => (
                  <div key={b.id} className="book-list-row">
                    <button
                      type="button"
                      className="book-list-main"
                      onClick={() => {
                        goTo(b.spineIndex, { fraction: b.fraction });
                        setPanel(null);
                      }}
                    >
                      <span className="book-list-kicker">
                        {b.chapter || `Parte ${b.spineIndex + 1}`} ·{' '}
                        {Math.round(bookProgress(weights, spineCount, b) * 100)}%
                      </span>
                      <span className="book-list-text">{b.label || 'Sem trecho'}</span>
                    </button>
                    {canSaveProgress && (
                      <button
                        type="button"
                        className="book-icon-btn"
                        aria-label="Remover marcador"
                        onClick={() =>
                          commit((d) => ({ ...d, bookmarks: d.bookmarks.filter((x) => x.id !== b.id) }))
                        }
                      >
                        <TrashIcon size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {panel === 'search' && (
              <div className="book-search">
                <form
                  className="book-search-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runSearch();
                  }}
                >
                  <SearchIcon size={14} />
                  <input
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Palavra ou frase…"
                    aria-label="Buscar no livro"
                  />
                </form>
                <div className="book-list">
                  {searching && <p className="book-panel-empty">Buscando…</p>}
                  {!searching && hits && hits.length === 0 && (
                    <p className="book-panel-empty">Nada encontrado para “{query.trim()}”.</p>
                  )}
                  {!searching && hits && hits.length > 0 && (
                    <p className="book-panel-count">
                      {hits.length >= 300 ? 'Mais de 300' : hits.length}{' '}
                      {hits.length === 1 ? 'resultado' : 'resultados'}
                    </p>
                  )}
                  {!searching &&
                    hits?.map((h, i) => (
                      <button
                        key={i}
                        type="button"
                        className="book-list-main book-hit"
                        onClick={() =>
                          goTo(h.spineIndex, { search: { query: query.trim(), occurrence: h.occurrence } })
                        }
                      >
                        <span className="book-list-kicker">
                          {tocLabelFor(book, h.spineIndex) || `Parte ${h.spineIndex + 1}`}
                        </span>
                        <span className="book-list-text">
                          …{h.before}
                          <mark>{h.match}</mark>
                          {h.after}…
                        </span>
                      </button>
                    ))}
                </div>
              </div>
            )}

            {panel === 'stats' && (
              <BookStatsPanel
                data={data}
                progress={progress}
                secondsLeft={secondsLeftBook}
                chapterNumber={spineIndex + 1}
                chapterCount={spineCount}
                readOnly={readOnly}
                canSaveProgress={canSaveProgress}
                onRestart={() => {
                  goTo(0, { fraction: 0 });
                  commit((d) => ({ ...d, stats: { ...d.stats, finishedAt: null } }));
                  setPanel(null);
                }}
                onToggleFinished={() =>
                  commit((d) => ({
                    ...d,
                    stats: { ...d.stats, finishedAt: d.stats.finishedAt ? null : Date.now() },
                  }))
                }
                onReplace={() => fileInputRef.current?.click()}
              />
            )}
          </aside>
        )}

        {panel === 'settings' && (
          <ReaderSettings prefs={prefs} onChange={setPrefs} onClose={() => setPanel(null)} />
        )}
      </div>

      <footer className="book-foot">
        <span className="book-foot-chapter">
          {!frameReady
            ? 'Abrindo…'
            : isScroll
              ? `${Math.round(scrollFrac * 100)}% do capítulo`
              : `Página ${page + 1} de ${pageCount}`}
          {frameReady && secondsLeftChapter !== null && ` · ${formatDuration(secondsLeftChapter)} no capítulo`}
        </span>
        <input
          className="book-scrub"
          type="range"
          min={0}
          max={1000}
          step={1}
          aria-label="Posição no livro"
          value={scrub ?? Math.round(progress * 1000)}
          onChange={(e) => setScrub(Number(e.target.value))}
          onPointerUp={() => {
            if (scrub === null) return;
            const loc = progressToLocation(weights, spineCount, scrub / 1000);
            setScrub(null);
            goTo(loc.spineIndex, { fraction: loc.fraction });
          }}
          onKeyUp={() => {
            if (scrub === null) return;
            const loc = progressToLocation(weights, spineCount, scrub / 1000);
            setScrub(null);
            goTo(loc.spineIndex, { fraction: loc.fraction });
          }}
          style={{ '--scrub': `${(scrub ?? progress * 1000) / 10}%` } as CSSProperties}
        />
        <span className="book-foot-pct">
          {scrub !== null ? Math.round(scrub / 10) : pct}%
          {secondsLeftBook !== null && scrub === null && ` · ${formatDuration(secondsLeftBook)} para terminar`}
        </span>
      </footer>

      <EmojiPicker
        open={pickerTarget !== null}
        initialTab="animated"
        onSelect={(value) => {
          if (pickerTarget) placeSticker(pickerTarget, value);
        }}
        onClose={() => setPickerTarget(null)}
      />

      {lightbox && (
        <div className="book-lightbox" role="dialog" aria-label="Imagem do livro" onClick={() => setLightbox(null)}>
          <img src={lightbox} alt="" />
          <button type="button" className="book-icon-btn book-lightbox-close" aria-label="Fechar imagem">
            <CloseIcon size={16} />
          </button>
        </div>
      )}

      <input ref={fileInputRef} type="file" accept=".epub,application/epub+zip" hidden onChange={onFileChosen} />
    </div>
  );
}

function BarButton({
  label,
  active = false,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`book-icon-btn${active ? ' is-active' : ''}`}
      aria-label={label}
      aria-pressed={active}
      title={label}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** The chapter a spine item belongs to: its own first entry, else the nearest one before it. */
function tocLabelFor(book: EpubBook | null, spineIndex: number): string {
  if (!book) return '';
  const own = book.toc.find((entry) => entry.spineIndex === spineIndex);
  if (own) return own.label;
  let label = '';
  let best = -1;
  for (const entry of book.toc) {
    if (entry.spineIndex < spineIndex && entry.spineIndex > best) {
      best = entry.spineIndex;
      label = entry.label;
    }
  }
  return label;
}

/** The nth case-insensitive match of `query` in the document's text, as a Range. */
function findOccurrence(doc: Document, query: string, occurrence: number): Range | null {
  const body = doc.body;
  if (!body || !query) return null;
  const { text, nodes, starts } = collectText(body);
  if (!nodes.length) return null;
  const hay = text.toLocaleLowerCase();
  const needle = query.toLocaleLowerCase();
  let at = -1;
  let from = 0;
  for (let i = 0; i <= occurrence; i++) {
    at = hay.indexOf(needle, from);
    if (at < 0) return null;
    from = at + needle.length;
  }
  const locate = (offset: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return { node: nodes[lo], offset: offset - starts[lo] };
  };
  const a = locate(at);
  const b = locate(at + needle.length);
  const range = doc.createRange();
  range.setStart(a.node, Math.min(a.offset, a.node.length));
  range.setEnd(b.node, Math.min(b.offset, b.node.length));
  return range;
}

/** Marks a search hit with the CSS Custom Highlight API where the browser has it. */
function highlightRange(win: Window | null, range: Range): void {
  const w = win as (Window & { CSS?: { highlights?: Map<string, unknown> }; Highlight?: new (r: Range) => unknown }) | null;
  if (w?.CSS?.highlights && w.Highlight) {
    w.CSS.highlights.set('pore-search', new w.Highlight(range));
  }
}

/** First words visible on the page, to label a bookmark. */
function visibleTextStart(doc: Document, geo: FrameGeometry): string {
  const x = geo.sidePad + 4;
  const y = geo.topPad + 4;
  const caret = (doc as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null })
    .caretRangeFromPoint?.(x, y);
  let node: Node | null = caret?.startContainer ?? null;
  if (!node || !doc.body.contains(node)) return '';
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  walker.currentNode = node;
  let text = node.nodeType === Node.TEXT_NODE ? (node.nodeValue ?? '').slice(caret?.startOffset ?? 0) : '';
  while (text.replace(/\s+/g, ' ').trim().length < 90) {
    node = walker.nextNode();
    if (!node) break;
    text += ` ${node.nodeValue ?? ''}`;
  }
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 90 ? `${clean.slice(0, 90).trimEnd()}…` : clean;
}

function BookStatsPanel({
  data,
  progress,
  secondsLeft,
  chapterNumber,
  chapterCount,
  readOnly,
  canSaveProgress,
  onRestart,
  onToggleFinished,
  onReplace,
}: {
  data: BookData;
  progress: number;
  secondsLeft: number | null;
  chapterNumber: number;
  chapterCount: number;
  readOnly: boolean;
  canSaveProgress: boolean;
  onRestart: () => void;
  onToggleFinished: () => void;
  onReplace: () => void;
}) {
  const { url: coverUrl } = useMediaUrl(data.coverSrc);
  const now = Date.now();
  const days = Array.from({ length: 14 }, (_, i) => {
    const ts = now - (13 - i) * 86_400_000;
    return { key: dayKey(ts), secs: data.stats.days[dayKey(ts)] ?? 0, label: new Date(ts).getDate() };
  });
  const maxSecs = Math.max(60, ...days.map((d) => d.secs));
  const today = data.stats.days[dayKey(now)] ?? 0;
  const streak = readingStreak(data.stats.days, now);
  const dateFmt = (ts: number | null) =>
    ts ? new Date(ts).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

  return (
    <div className="book-stats">
      <div className="book-stats-hero">
        {coverUrl ? (
          <img className="book-stats-cover" src={coverUrl} alt={`Capa de ${data.title}`} />
        ) : (
          <span className="book-stats-cover book-stats-cover--blank">
            <BookOpenIcon size={22} />
          </span>
        )}
        <div className="book-stats-meta">
          <strong>{data.title || data.fileName}</strong>
          {data.author && <span>{data.author}</span>}
          <span className="book-stats-file">
            {data.fileName} · {formatFileSize(data.fileSize)}
          </span>
        </div>
      </div>

      <div className="book-stats-progress">
        <div className="book-stats-bar">
          <span style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
        <div className="book-stats-progress-row">
          <span>{data.stats.finishedAt ? 'Concluído' : `${Math.round(progress * 100)}% lido`}</span>
          <span>
            Parte {chapterNumber} de {chapterCount}
          </span>
        </div>
      </div>

      <dl className="book-stats-grid">
        <div>
          <dt>Tempo de leitura</dt>
          <dd>{data.stats.totalSeconds > 0 ? formatDuration(data.stats.totalSeconds) : '—'}</dd>
        </div>
        <div>
          <dt>Hoje</dt>
          <dd>{today > 0 ? formatDuration(today) : '—'}</dd>
        </div>
        <div>
          <dt>Para terminar</dt>
          <dd>{data.stats.finishedAt ? '—' : secondsLeft !== null ? formatDuration(secondsLeft) : 'calculando…'}</dd>
        </div>
        <div>
          <dt>Sequência</dt>
          <dd>{streak > 0 ? `${streak} ${streak === 1 ? 'dia' : 'dias'}` : '—'}</dd>
        </div>
        <div>
          <dt>Sessões</dt>
          <dd>{data.stats.sessions || '—'}</dd>
        </div>
        <div>
          <dt>Marcadores</dt>
          <dd>{data.bookmarks.length || '—'}</dd>
        </div>
        <div>
          <dt>Marcações e notas</dt>
          <dd>{data.marks.length + data.pins.length || '—'}</dd>
        </div>
        <div>
          <dt>Começou</dt>
          <dd>{dateFmt(data.stats.startedAt)}</dd>
        </div>
        <div>
          <dt>{data.stats.finishedAt ? 'Terminou' : 'Última leitura'}</dt>
          <dd>{dateFmt(data.stats.finishedAt ?? data.stats.lastReadAt)}</dd>
        </div>
      </dl>

      <div className="book-stats-days" aria-label="Minutos lidos nos últimos 14 dias">
        {days.map((d) => (
          <div key={d.key} className="book-stats-day" title={`${d.key}: ${formatDuration(d.secs)}`}>
            <span className="book-stats-day-bar" style={{ height: `${Math.max(d.secs > 0 ? 8 : 2, (d.secs / maxSecs) * 100)}%` }} />
            <span className="book-stats-day-label">{d.label}</span>
          </div>
        ))}
      </div>
      <p className="book-stats-note">Últimos 14 dias. Só conta o tempo com o livro aberto e em uso.</p>

      <div className="book-stats-actions">
        {canSaveProgress && (
          <button type="button" className="book-text-btn" onClick={onToggleFinished}>
            {data.stats.finishedAt ? 'Marcar como não lido' : 'Marcar como concluído'}
          </button>
        )}
        <button type="button" className="book-text-btn" onClick={onRestart}>
          Recomeçar do início
        </button>
        {!readOnly && (
          <button type="button" className="book-text-btn" onClick={onReplace}>
            Trocar arquivo
          </button>
        )}
      </div>
    </div>
  );
}

function ReaderSettings({
  prefs,
  onChange,
  onClose,
}: {
  prefs: ReaderPrefs;
  onChange: (patch: Partial<ReaderPrefs>) => void;
  onClose: () => void;
}) {
  const themes: Array<[ReaderPrefs['theme'], string, string, string]> = [
    ['auto', 'Auto', 'linear-gradient(135deg, #fff 50%, #1c1c1e 50%)', '#555'],
    ['light', 'Claro', '#ffffff', '#1d1d1f'],
    ['sepia', 'Sépia', '#f5edda', '#4a3b2a'],
    ['dark', 'Escuro', '#1c1c1e', '#d9d9de'],
    ['black', 'Preto', '#000000', '#c7c7cc'],
  ];
  const step = (key: 'fontSize' | 'lineHeight' | 'paragraphSpacing' | 'margin', delta: number) => {
    const [lo, hi] = READER_LIMITS[key];
    const nextValue = Math.round((prefs[key] + delta) * 100) / 100;
    onChange({ [key]: Math.min(hi, Math.max(lo, nextValue)) } as Partial<ReaderPrefs>);
  };

  return (
    <div className="book-settings" role="dialog" aria-label="Texto e layout">
      <div className="book-panel-head">
        <span>Texto e layout</span>
        <button type="button" className="book-icon-btn" aria-label="Fechar" onClick={onClose}>
          <CloseIcon size={14} />
        </button>
      </div>

      <div className="book-set-row">
        <span className="book-set-label">Tema</span>
        <div className="book-swatches">
          {themes.map(([id, label, bg, fg]) => (
            <button
              key={id}
              type="button"
              className={`book-swatch${prefs.theme === id ? ' is-active' : ''}`}
              style={{ background: bg, color: fg }}
              aria-label={label}
              title={label}
              onClick={() => onChange({ theme: id })}
            >
              Aa
            </button>
          ))}
        </div>
      </div>

      <div className="book-set-row">
        <span className="book-set-label">Formato</span>
        <Seg
          value={prefs.layout}
          options={[
            ['paged', 'Página'],
            ['spread', 'Duas páginas'],
            ['scroll', 'Rolagem'],
          ]}
          onChange={(layout) => onChange({ layout })}
        />
      </div>

      <div className="book-set-row">
        <span className="book-set-label">Fonte</span>
        <select
          className="book-select"
          value={prefs.font}
          onChange={(e) => onChange({ font: e.target.value as ReaderPrefs['font'] })}
        >
          {Object.entries(READER_FONTS).map(([id, f]) => (
            <option key={id} value={id}>
              {f.label}
            </option>
          ))}
        </select>
      </div>

      <Stepper label="Tamanho" value={`${prefs.fontSize}px`} onDec={() => step('fontSize', -1)} onInc={() => step('fontSize', 1)} />
      <Stepper
        label="Entrelinhas"
        value={prefs.lineHeight.toFixed(1)}
        onDec={() => step('lineHeight', -0.1)}
        onInc={() => step('lineHeight', 0.1)}
      />
      <Stepper
        label="Entre parágrafos"
        value={prefs.paragraphSpacing.toFixed(1)}
        onDec={() => step('paragraphSpacing', -0.2)}
        onInc={() => step('paragraphSpacing', 0.2)}
      />
      <Stepper label="Margens" value={`${prefs.margin}px`} onDec={() => step('margin', -8)} onInc={() => step('margin', 8)} />

      <div className="book-set-row">
        <span className="book-set-label">Largura</span>
        <Seg
          value={prefs.width}
          options={[
            ['narrow', 'Estreita'],
            ['medium', 'Média'],
            ['wide', 'Larga'],
          ]}
          onChange={(width) => onChange({ width })}
        />
      </div>

      <div className="book-set-row">
        <span className="book-set-label">Alinhamento</span>
        <Seg
          value={prefs.align}
          options={[
            ['book', 'Livro'],
            ['left', 'Esquerda'],
            ['justify', 'Justificado'],
          ]}
          onChange={(align) => onChange({ align })}
        />
      </div>

      <div className="book-set-row">
        <span className="book-set-label">Régua</span>
        <Seg
          value={prefs.ruler}
          options={[
            ['off', 'Desligada'],
            ['line', 'Faixa'],
            ['focus', 'Foco'],
          ]}
          onChange={(ruler) => onChange({ ruler })}
        />
      </div>
      {prefs.ruler !== 'off' && (
        <Stepper
          label="Linhas da régua"
          value={String(prefs.rulerLines)}
          onDec={() => onChange({ rulerLines: Math.max(1, prefs.rulerLines - 1) })}
          onInc={() => onChange({ rulerLines: Math.min(4, prefs.rulerLines + 1) })}
        />
      )}

      <label className="book-set-check">
        <input type="checkbox" checked={prefs.hyphenate} onChange={(e) => onChange({ hyphenate: e.target.checked })} />
        <span>Hifenizar palavras</span>
      </label>
      <label className="book-set-check">
        <input
          type="checkbox"
          checked={prefs.publisherStyles}
          onChange={(e) => onChange({ publisherStyles: e.target.checked })}
        />
        <span>Usar fontes e espaçamentos do próprio livro</span>
      </label>
    </div>
  );
}

function Seg<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<[T, string]>;
  onChange: (v: T) => void;
}) {
  return (
    <div className="book-seg" role="radiogroup">
      {options.map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          className={value === id ? 'is-active' : ''}
          onClick={() => onChange(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Stepper({
  label,
  value,
  onDec,
  onInc,
}: {
  label: string;
  value: string;
  onDec: () => void;
  onInc: () => void;
}) {
  return (
    <div className="book-set-row">
      <span className="book-set-label">{label}</span>
      <div className="book-stepper">
        <button type="button" aria-label={`Diminuir ${label.toLowerCase()}`} onClick={onDec}>
          −
        </button>
        <span>{value}</span>
        <button type="button" aria-label={`Aumentar ${label.toLowerCase()}`} onClick={onInc}>
          +
        </button>
      </div>
    </div>
  );
}
