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
  estimateCurrentBookPage,
  estimateSecondsLeft,
  formatChapterPageStatus,
  formatDuration,
  locationToWeight,
  parseBookData,
  progressToLocation,
  readingStreak,
  tocProgressEntries,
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
import { extractFootnote, isFootnoteLink } from '../../lib/bookFootnotes';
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
  FootnotePopover,
  MarkToolbar,
  NoteEditor,
  PinsLayer,
  StickerTray,
  StickyEditor,
  type PinBox,
  type PopAnchor,
} from './BookAnnotations';
import { EmojiPicker } from '../EmojiPicker';
import { BookCover } from '../BookCover';
import { BookCoverSearchModal, type BookMetaDraft } from '../BookCoverSearchModal';
import { buildClozeLine, passageToMarkdown, readingNoteIntro, wikiLinkTo } from '../../lib/bookLinks';
import { extractMediaId, formatFileSize, getMediaRecord, registerMediaCacheCleaner, saveMediaFile } from '../../lib/mediaStore';
import { useBackLayer } from '../../hooks/useBackLayer';
import {
  DEFAULT_READER_PREFS,
  READER_FONTS,
  READER_LIMITS,
  READER_PREFS_EVENT,
  READER_PREFS_STORAGE_KEY,
  READER_THEMES,
  READER_WIDTHS,
  buildReaderCss,
  countPages,
  fractionForPage,
  loadReaderPrefs,
  normalizeReaderPrefs,
  pageForFraction,
  resolveReaderPalette,
  saveReaderPrefs,
  type FrameGeometry,
  type PageTurnAnimation,
  type ReaderFooterMode,
  type ReaderPrefs,
} from '../../lib/readerPrefs';
import {
  ActivityLogIcon,
  ArrowLeftIcon,
  BookOpenIcon,
  BookmarkIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  EditIcon,
  ExitFocusIcon,
  FileDocIcon,
  FocusIcon,
  ImageIcon,
  ListTreeIcon,
  MaximizeIcon,
  PlusIcon,
  RulerLineIcon,
  SearchIcon,
  SunIcon,
  TrashIcon,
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
  focusMode?: boolean;
  onToggleFocusMode?: () => void;
  onNotify?: (msg: string) => void;
}

type Panel = 'contents' | 'search' | 'settings' | 'stats' | null;
type ContentsTab = 'toc' | 'bookmarks' | 'notes';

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
  | { kind: 'footnote'; label: string; text: string; target: string; anchor: PopAnchor }
  | {
      kind: 'stickers';
      anchor: PopAnchor;
      /** A new sticker by this spot, or a sticker already on the page. */
      target: { at: number } | { pinId: string };
    };

type StickerTarget = Extract<Popover, { kind: 'stickers' }>['target'];

interface JumpStop {
  spineIndex: number;
  fraction: number;
  label: string;
}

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

const FOOTER_MODES: ReaderFooterMode[] = ['chapter-pages', 'book-pages', 'time', 'percent', 'none'];
const FOOTER_MODE_LABELS: Record<ReaderFooterMode, string> = {
  'chapter-pages': 'Páginas do capítulo',
  'book-pages': 'Páginas do livro',
  time: 'Tempo restante',
  percent: 'Porcentagem',
  none: 'Rodapé oculto',
};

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
const escHtml = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const attrsToString = (attrs: Record<string, string>) =>
  Object.entries(attrs)
    .map(([k, v]) => ` ${k}="${escAttr(v)}"`)
    .join('');

const FRAME_CSP =
  "default-src 'none'; img-src blob: data:; media-src blob: data:; " +
  "style-src 'unsafe-inline' 'self'; font-src blob: data: 'self'";

// The reader's fonts ship with the app: the chapter frame shares the app's origin.
function fontHref(prefs: ReaderPrefs): string {
  const file = READER_FONTS[prefs.font].file;
  return file ? `/fonts/${file}.css` : '';
}

function isAppDark(): boolean {
  return document.documentElement.getAttribute('data-theme') === 'dark';
}

function lookupCandidate(raw: string): string | null {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (!clean || clean.length > 36) return null;
  const words = clean.split(' ');
  if (words.length > 3) return null;
  return clean.replace(/^[“"'(«¿¡]+|[”"'),.!?;:»]+$/g, '') || null;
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
  focusMode = false,
  onToggleFocusMode,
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
      lastEmittedRef.current = note.content;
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
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  useEffect(() => {
    const syncIfChanged = (next: ReaderPrefs) => {
      setPrefsState((prev) =>
        JSON.stringify(prev) === JSON.stringify(next) ? prev : next,
      );
    };
    const onReaderPrefsEvent = (e: Event) => {
      const detail = (e as CustomEvent<ReaderPrefs>).detail;
      if (!detail || typeof detail !== 'object') return;
      syncIfChanged(normalizeReaderPrefs(detail));
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key !== READER_PREFS_STORAGE_KEY || !e.newValue) return;
      try {
        syncIfChanged(normalizeReaderPrefs(JSON.parse(e.newValue)));
      } catch {
        // Ignore malformed cross-tab writes
      }
    };
    window.addEventListener(READER_PREFS_EVENT, onReaderPrefsEvent);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(READER_PREFS_EVENT, onReaderPrefsEvent);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  const setPrefs = useCallback((patch: Partial<ReaderPrefs>) => {
    if (patch.layout && (patch.layout === 'scroll') !== (prefsRef.current.layout === 'scroll')) {
      pendingRef.current = { fraction: currentFractionRef.current() };
    }
    setPrefsState((prev) => {
      const next = { ...prev, ...patch };
      saveReaderPrefs(next);
      return next;
    });
  }, []);
  const resetPrefs = useCallback(() => {
    const keepLayout = prefsRef.current.layout;
    const next = { ...DEFAULT_READER_PREFS };
    if (next.layout !== keepLayout && (next.layout === 'scroll' || keepLayout === 'scroll')) {
      pendingRef.current = { fraction: currentFractionRef.current() };
    }
    saveReaderPrefs(next);
    setPrefsState(next);
    onNotify?.('Ajustes de leitura restaurados');
  }, [onNotify]);

  const [appDark, setAppDark] = useState(isAppDark);
  useEffect(() => {
    const obs = new MutationObserver(() => setAppDark(isAppDark()));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);
  const palette = resolveReaderPalette(prefs.theme, appDark);

  /* ───────────── The book file ───────────── */
  const [book, setBook] = useState<EpubBook | null>(null);
  const bookRef = useRef<EpubBook | null>(null);
  bookRef.current = book;
  const bookRtlRef = useRef(false);
  bookRtlRef.current = Boolean(book?.rtl);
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
  const [coverModalOpen, setCoverModalOpen] = useState(false);

  const extractCoverFromEpub = useCallback(async (): Promise<string | null> => {
    const opened = bookRef.current;
    if (!opened?.coverPath) return null;
    const bytes = getEpubFileBytes(opened, opened.coverPath);
    if (!bytes) return null;
    const type = opened.mediaTypes.get(opened.coverPath) ?? 'image/jpeg';
    const baseName = (dataRef.current.title || dataRef.current.fileName || 'livro').replace(/\.epub$/i, '');
    const saved = await saveMediaFile(
      new Blob([bytes as BlobPart], { type }),
      `capa-${baseName}`,
      note.id,
    );
    return `media:${saved.id}`;
  }, [note.id]);

  const handleSaveBookMeta = useCallback(
    (meta: BookMetaDraft) => {
      if (readOnly) return;
      const prevTitle = dataRef.current.title;
      const nextTitle = meta.title.trim() || prevTitle || note.title;
      commit(
        (d) => ({
          ...d,
          coverSrc: meta.coverSrc,
          title: nextTitle,
          author: meta.author.trim(),
          publishedYear: meta.publishedYear.trim(),
          publisher: meta.publisher.trim(),
          isbn: meta.isbn.trim(),
          description: meta.description.trim(),
        }),
        true,
      );
      const current = note.title.trim();
      if (nextTitle && (!current || current === 'Livro' || current === prevTitle)) {
        onUpdateTitle(nextTitle);
      }
      onNotify?.('Detalhes do livro salvos');
    },
    [commit, note.title, onNotify, onUpdateTitle, readOnly],
  );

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
        const spineWeights = opened.spine.map((s) => s.size);
        const before = dataRef.current;
        // The same file sent again (it was missing on this device): everything in it still fits.
        const sameBook =
          Boolean(before.src) &&
          before.spineWeights.length > 0 &&
          JSON.stringify(before.spineWeights) === JSON.stringify(spineWeights);
        const savedMarks = before.marks.length + before.pins.length + before.bookmarks.length;
        const started = before.location.spineIndex > 0 || before.location.fraction > 0;
        if (before.src && !sameBook && (savedMarks > 0 || started)) {
          const what =
            savedMarks > 0
              ? `O progresso e ${savedMarks === 1 ? 'a marcação ou o marcador' : `as ${savedMarks} marcações e marcadores`} deste livro serão apagados.`
              : 'O progresso começa do zero.';
          if (!window.confirm(`Este arquivo é de outro livro ou de outra edição. ${what} Trocar mesmo assim?`)) return;
        }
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
        const prev = dataRef.current;
        if (sameBook) {
          commit(
            (d) => ({ ...d, src, fileName: file.name, fileSize: file.size, coverSrc: d.coverSrc || coverSrc }),
            true,
          );
          pendingRef.current = { fraction: prev.location.fraction };
          onNotify?.('Arquivo do livro atualizado: progresso e marcações mantidos');
          return;
        }
        const wasEmpty = !prev.src;
        const fallbackTitle = opened.title || file.name.replace(/\.epub$/i, '');
        const resolvedTitle = wasEmpty && prev.title.trim() ? prev.title.trim() : fallbackTitle;
        const resolvedAuthor = wasEmpty && prev.author.trim() ? prev.author.trim() : opened.author;
        const resolvedCover = coverSrc || (wasEmpty ? prev.coverSrc : '');

        commit(
          () => ({
            ...createDefaultBookData(),
            src,
            fileName: file.name,
            fileSize: file.size,
            coverSrc: resolvedCover,
            title: resolvedTitle,
            author: resolvedAuthor,
            language: opened.language,
            description: wasEmpty ? prev.description : '',
            publisher: wasEmpty ? prev.publisher : '',
            publishedYear: wasEmpty ? prev.publishedYear : '',
            isbn: wasEmpty ? prev.isbn : '',
            spineWeights,
          }),
          true,
        );
        const current = note.title.trim();
        if (!current || current === 'Livro' || current === prev.title) {
          onUpdateTitle(resolvedTitle);
        }
        setSpineIndex(0);
        setJumpHistory([]);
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

  /* ───────────── Layout (zero-reflow safe margins) ───────────── */
  const stageRef = useRef<HTMLDivElement>(null);
  const frameWrapRef = useRef<HTMLDivElement>(null);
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
      Math.round(Math.min(prefs.margin, Math.max(16, (colWidth - 300) * 0.2)));
    // Keep stable clearance at top & bottom for floating bars and running headers
    // so hiding/showing chrome never triggers a page reflow.
    const minTopPad = w >= 768 ? 48 : 38;
    const topPad = Math.round(Math.min(64, Math.max(minTopPad, h * 0.075)));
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

  /* ───────────── Position & animations ───────────── */
  const [spineIndex, setSpineIndex] = useState(() => data.location.spineIndex);
  const [page, setPage] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  const [scrollFrac, setScrollFrac] = useState(0);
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
  const [jumpHistory, setJumpHistory] = useState<JumpStop[]>([]);
  const sequentialTurnsRef = useRef(0);
  const [anchorPos, setAnchorPos] = useState<{ spine: number; pos: Record<number, number> }>({
    spine: -1,
    pos: {},
  });
  /** Bumped whenever what is on screen moves, so pins are placed again. */
  const [layoutTick, setLayoutTick] = useState(0);
  const bumpLayout = useCallback(() => setLayoutTick((t) => t + 1), []);
  const bumpLayoutRef = useRef(bumpLayout);
  bumpLayoutRef.current = bumpLayout;
  const [popover, setPopover] = useState<Popover | null>(null);
  const popoverRef = useRef(popover);
  popoverRef.current = popover;

  // Turn animation refs & state
  const isAnimatingTurnRef = useRef(false);
  const turnAnimRafRef = useRef(0);
  const chapterEnterRef = useRef<'next' | 'prev' | null>(null);
  const [chapterEnter, setChapterEnter] = useState<'next' | 'prev' | null>(null);
  const [curlFx, setCurlFx] = useState<{ dir: 'next' | 'prev'; key: number } | null>(null);
  const curlTimerRef = useRef(0);
  const enterTimerRef = useRef(0);

  useEffect(
    () => () => {
      window.cancelAnimationFrame(turnAnimRafRef.current);
      window.clearTimeout(curlTimerRef.current);
      window.clearTimeout(enterTimerRef.current);
    },
    [],
  );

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
    // The saved place, while it is on the page shown. Rounding it to the start of the page at
    // every resize or reopening would walk the reader back a page at a time.
    const saved = dataRef.current.location;
    if (
      saved.spineIndex === spineRef.current &&
      pageForFraction(saved.fraction, pageCountRef.current) === pageRef.current
    ) {
      return saved.fraction;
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
    const now = Date.now();
    const elapsed = (now - lastMoveAtRef.current) / 1000;
    lastMoveAtRef.current = now;
    const maxDelta = elapsed * MAX_BYTES_PER_SECOND;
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
    (p: number, animate = false) => {
      const doc = frameDoc();
      const se = doc?.scrollingElement;
      const clamped = Math.max(0, Math.min(pageCountRef.current - 1, p));
      const prevPage = pageRef.current;
      if (clamped !== prevPage) setPopover(null);
      pageRef.current = clamped;
      setPage(clamped);

      if (!se) {
        bumpLayout();
        return;
      }

      const targetLeft = clamped * geoRef.current.width;
      const anim: PageTurnAnimation = animate ? prefsRef.current.turnAnimation : 'none';
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

      window.cancelAnimationFrame(turnAnimRafRef.current);
      isAnimatingTurnRef.current = false;

      if (anim === 'slide' && !reducedMotion && clamped !== prevPage) {
        const startLeft = se.scrollLeft;
        const delta = targetLeft - startLeft;
        if (Math.abs(delta) > 1) {
          const startAt = performance.now();
          const duration = 240;
          isAnimatingTurnRef.current = true;
          const step = (now: number) => {
            const t = Math.min(1, (now - startAt) / duration);
            const ease = 1 - Math.pow(1 - t, 3);
            se.scrollLeft = startLeft + delta * ease;
            if (t < 1 && frameRef.current?.contentDocument === doc) {
              turnAnimRafRef.current = window.requestAnimationFrame(step);
            } else {
              se.scrollLeft = targetLeft;
              isAnimatingTurnRef.current = false;
              bumpLayout();
            }
          };
          turnAnimRafRef.current = window.requestAnimationFrame(step);
          return;
        }
      }

      se.scrollLeft = targetLeft;

      if (anim === 'curl' && !reducedMotion && clamped !== prevPage) {
        const dir = clamped > prevPage ? 'next' : 'prev';
        window.clearTimeout(curlTimerRef.current);
        setCurlFx({ dir, key: Date.now() });
        curlTimerRef.current = window.setTimeout(() => setCurlFx(null), 300);
      }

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

      const fraction = keepFraction ?? target?.fraction;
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
      const rect = range ? (range.getClientRects()[0] ?? range.getBoundingClientRect()) : el?.getBoundingClientRect();

      if (isScroll) {
        if (rect) {
          se.scrollTop = Math.max(0, rect.top + se.scrollTop - geoRef.current.topPad);
        } else if (fraction !== undefined) {
          se.scrollTop = fraction * Math.max(0, se.scrollHeight - se.clientHeight);
        }
        setScrollFrac(currentFraction());
      } else if (rect) {
        showPage(Math.floor((rect.left + se.scrollLeft + 1) / geoRef.current.width), false);
      } else if (fraction !== undefined) {
        showPage(pageForFraction(fraction, pageCountRef.current), false);
      } else {
        showPage(pageRef.current, false);
      }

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
        setAnchorPos({ spine: spineRef.current, pos: positions });
      }
      if (target?.flash) flashMark(doc, target.flash);
      bumpLayout();
      recordLocation();
    },
    [book, bumpLayout, currentFraction, isScroll, recordLocation, showPage],
  );

  const pushJumpBack = useCallback(() => {
    const stop: JumpStop = {
      spineIndex: spineRef.current,
      fraction: currentFractionRef.current(),
      label: chapterLabelRef.current || `Parte ${spineRef.current + 1}`,
    };
    sequentialTurnsRef.current = 0;
    setJumpHistory((prev) => {
      const top = prev[prev.length - 1];
      if (top && top.spineIndex === stop.spineIndex && Math.abs(top.fraction - stop.fraction) < 0.02) {
        return prev;
      }
      return [...prev.slice(-9), stop];
    });
  }, []);

  /** Goes to a place in the book; loads another chapter when needed. */
  const goTo = useCallback(
    (index: number, target: PendingTarget, recordJump = false) => {
      if (!book) return;
      if (recordJump) pushJumpBack();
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
    [book, frameReady, pushJumpBack, relayout],
  );
  const goToRef = useRef(goTo);
  goToRef.current = goTo;

  const autoHideOnTurn = useCallback(() => {
    if (
      prefsRef.current.autoHideChrome &&
      !panelRef.current &&
      !popoverRef.current &&
      scrubRef.current === null
    ) {
      setChromeHidden(true);
      setChromePeek(false);
    }
    sequentialTurnsRef.current += 1;
    if (sequentialTurnsRef.current >= 3) {
      setJumpHistory((prev) => (prev.length > 0 ? [] : prev));
    }
  }, []);

  const next = useCallback(() => {
    if (!book) return;
    autoHideOnTurn();
    const doc = frameDoc();
    const se = doc?.scrollingElement;
    if (isScroll && se) {
      if (se.scrollTop + se.clientHeight < se.scrollHeight - 4) {
        se.scrollBy({ top: se.clientHeight * 0.9, behavior: 'smooth' });
        return;
      }
    } else if (pageRef.current < pageCountRef.current - 1) {
      stickyRef.current = null;
      showPage(pageRef.current + 1, true);
      recordLocation();
      return;
    }
    if (spineRef.current < book.spine.length - 1) {
      chapterEnterRef.current = 'next';
      goTo(spineRef.current + 1, { fraction: 0 }, false);
    } else {
      recordLocation();
    }
  }, [autoHideOnTurn, book, goTo, isScroll, recordLocation, showPage]);

  const prev = useCallback(() => {
    if (!book) return;
    autoHideOnTurn();
    const doc = frameDoc();
    const se = doc?.scrollingElement;
    if (isScroll && se) {
      if (se.scrollTop > 4) {
        se.scrollBy({ top: -se.clientHeight * 0.9, behavior: 'smooth' });
        return;
      }
    } else if (pageRef.current > 0) {
      stickyRef.current = null;
      showPage(pageRef.current - 1, true);
      recordLocation();
      return;
    }
    if (spineRef.current > 0) {
      chapterEnterRef.current = 'prev';
      goTo(spineRef.current - 1, { fraction: 1 }, false);
    }
  }, [autoHideOnTurn, book, goTo, isScroll, recordLocation, showPage]);

  /* ───────────── The chapter document ───────────── */
  const srcDoc = useMemo(() => {
    if (!book || !resRef.current) return '';
    const ch = buildChapter(book, resRef.current, spineIndex);
    const prevName = spineIndex > 0 ? tocLabelFor(book, spineIndex - 1) : '';
    const nextName = spineIndex < book.spine.length - 1 ? tocLabelFor(book, spineIndex + 1) : '';
    const topNav =
      isScroll && spineIndex > 0
        ? `<div class="pore-chapter-nav pore-chapter-nav--top"><a href="#" data-pore-prev="1">← Capítulo anterior${prevName ? `: ${escHtml(prevName)}` : ''}</a></div>`
        : '';
    const bottomNav = isScroll
      ? `<div class="pore-chapter-nav">${
          spineIndex < book.spine.length - 1
            ? `<a href="#" data-pore-next="1">Próximo capítulo${nextName ? `: ${escHtml(nextName)}` : ''} →</a>`
            : '<span class="pore-chapter-nav-end">Fim do livro</span>'
        }</div>`
      : '';
    const font = fontHref(prefs);
    return `<!DOCTYPE html><html${attrsToString(ch.htmlAttrs)}><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}"><style>${ch.bookStyles.replace(/<\/style/gi, '<\\/style')}</style><link id="pore-font" rel="stylesheet" href="${escAttr(font)}"${font ? '' : ' disabled'}><style id="pore-reader-css">${readerCssRef.current}</style></head><body${attrsToString(ch.bodyAttrs)}>${topNav}${ch.body}${bottomNav}</body></html>`;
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

  /* ───────────── Panels & Chrome state ───────────── */
  const [panel, setPanel] = useState<Panel>(null);
  const panelRef = useRef<Panel>(panel);
  panelRef.current = panel;
  const [contentsTab, setContentsTab] = useState<ContentsTab>('toc');
  const [chromeHidden, setChromeHidden] = useState(false);
  const [chromePeek, setChromePeek] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [rulerY, setRulerY] = useState<number | null>(null);
  const lastActivityRef = useRef(Date.now());
  const handlersRef = useRef({ next, prev });
  handlersRef.current = { next, prev };

  const [scrub, setScrub] = useState<number | null>(null);
  const scrubRef = useRef(scrub);
  scrubRef.current = scrub;

  const searchInputRef = useRef<HTMLInputElement>(null);

  const openPanel = useCallback((p: Panel) => {
    setPanel(p);
    if (p !== null) {
      setChromeHidden(false);
      setChromePeek(false);
    } else {
      clearSearchHighlight(frameRef.current?.contentWindow ?? null);
    }
  }, []);

  const togglePanel = useCallback(
    (p: Panel) => {
      if (panelRef.current === p) openPanel(null);
      else openPanel(p);
    },
    [openPanel],
  );

  // Cmd/Ctrl+F from App shell opens in-book search
  useEffect(() => {
    const onBookFind = () => {
      openPanel('search');
      window.setTimeout(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }, 20);
    };
    window.addEventListener('pore:book-find', onBookFind);
    return () => window.removeEventListener('pore:book-find', onBookFind);
  }, [openPanel]);

  const chapterLabel = useMemo(() => {
    if (!book) return '';
    let label = '';
    let matchedThisSpine = false;
    const posMap = anchorPos.spine === spineIndex ? anchorPos.pos : {};
    const here = isScroll ? scrollFrac + 0.02 : page;
    book.toc.forEach((entry, i) => {
      if (entry.spineIndex < spineIndex) label = entry.label;
      else if (entry.spineIndex === spineIndex) {
        const at = entry.fragment ? posMap[i] : 0;
        if (!matchedThisSpine || (at !== undefined && at <= here)) {
          label = entry.label;
          matchedThisSpine = true;
        }
      }
    });
    return label;
  }, [book, spineIndex, isScroll, scrollFrac, page, anchorPos]);
  const chapterLabelRef = useRef(chapterLabel);
  chapterLabelRef.current = chapterLabel;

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

  const toggleBookmark = useCallback(() => {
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
      chapter: chapterLabelRef.current,
      createdAt: Date.now(),
    };
    commit((d) => ({
      ...d,
      bookmarks: [...d.bookmarks, bm].sort(
        (a, b) => a.spineIndex - b.spineIndex || a.fraction - b.fraction,
      ),
    }));
    onNotify?.('Marcador adicionado');
  }, [book, canSaveProgress, commit, currentFraction, onNotify, pageBookmark, spineIndex]);
  const toggleBookmarkRef = useRef(toggleBookmark);
  toggleBookmarkRef.current = toggleBookmark;

  const followLink = useCallback(
    (target: string) => {
      if (!book) return;
      const { path, fragment } = splitFragment(target);
      const index = book.spine.findIndex((s) => s.path.toLowerCase() === path.toLowerCase());
      if (index < 0) return;
      goTo(index, fragment ? { fragment } : { fraction: 0 }, true);
    },
    [book, goTo],
  );
  const followLinkRef = useRef(followLink);
  followLinkRef.current = followLink;

  const handleKey = useCallback(
    (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;

      if (e.ctrlKey || e.metaKey) {
        if (!e.altKey && (e.key === '+' || e.key === '=' || e.key === '-')) {
          e.preventDefault();
          const delta = e.key === '-' ? -1 : 1;
          const [lo, hi] = READER_LIMITS.fontSize;
          setPrefs({ fontSize: Math.min(hi, Math.max(lo, prefsRef.current.fontSize + delta)) });
        }
        return;
      }
      if (e.altKey) return;

      lastActivityRef.current = Date.now();
      const key = e.key;
      const rtl = bookRtlRef.current;

      if (e.shiftKey && (key === 'ArrowRight' || key === 'ArrowLeft')) {
        e.preventDefault();
        const dir = key === 'ArrowRight' ? (rtl ? -1 : 1) : rtl ? 1 : -1;
        if (bookRef.current) {
          const targetIdx = spineRef.current + dir;
          if (targetIdx >= 0 && targetIdx < bookRef.current.spine.length) {
            goToRef.current(targetIdx, { fraction: 0 }, true);
          }
        }
        return;
      }

      if (key === 'ArrowRight') {
        e.preventDefault();
        if (rtl) handlersRef.current.prev();
        else handlersRef.current.next();
      } else if (key === 'ArrowLeft') {
        e.preventDefault();
        if (rtl) handlersRef.current.next();
        else handlersRef.current.prev();
      } else if (key === 'PageDown' || (key === ' ' && !e.shiftKey) || key === 'j' || key === 'J') {
        e.preventDefault();
        handlersRef.current.next();
      } else if (key === 'PageUp' || (key === ' ' && e.shiftKey) || key === 'k' || key === 'K') {
        e.preventDefault();
        handlersRef.current.prev();
      } else if (key === ']') {
        e.preventDefault();
        if (bookRef.current && spineRef.current + 1 < bookRef.current.spine.length) {
          goToRef.current(spineRef.current + 1, { fraction: 0 }, true);
        }
      } else if (key === '[') {
        e.preventDefault();
        if (spineRef.current > 0) {
          goToRef.current(spineRef.current - 1, { fraction: 0 }, true);
        }
      } else if (key === 't' || key === 'T') {
        e.preventDefault();
        setContentsTab('toc');
        togglePanel('contents');
      } else if (key === 'f' || key === 'F') {
        e.preventDefault();
        togglePanel('search');
        window.setTimeout(() => searchInputRef.current?.focus(), 20);
      } else if (key === 'a' || key === 'A') {
        e.preventDefault();
        togglePanel('settings');
      } else if (key === 'b' || key === 'B') {
        e.preventDefault();
        toggleBookmarkRef.current();
      } else if (key === 'r' || key === 'R') {
        e.preventDefault();
        setPrefs({ ruler: prefsRef.current.ruler === 'off' ? 'line' : 'off' });
      } else if (key === '+' || key === '=' || key === '-') {
        e.preventDefault();
        const delta = key === '-' ? -1 : 1;
        const [lo, hi] = READER_LIMITS.fontSize;
        setPrefs({ fontSize: Math.min(hi, Math.max(lo, prefsRef.current.fontSize + delta)) });
      } else if ((key === 'ArrowDown' || key === 'ArrowUp') && prefsRef.current.ruler !== 'off') {
        e.preventDefault();
        const step = prefsRef.current.fontSize * prefsRef.current.lineHeight;
        setRulerY((y) => {
          const base = y ?? geoRef.current.topPad + step / 2;
          return Math.max(0, Math.min(geoRef.current.height, base + (key === 'ArrowDown' ? step : -step)));
        });
      } else if (key === 'Escape') {
        openPanel(null);
        setLightbox(null);
        setPopover(null);
      }
    },
    [openPanel, setPrefs, togglePanel],
  );

  useEffect(() => {
    if (!book) return;
    const onKey = (e: KeyboardEvent) => {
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

    let pointerDown = false;
    let hadPopover = false;
    let hadPanel = false;
    let hadSelection = false;
    let selTimer = 0;

    doc.addEventListener('pointerdown', () => {
      pointerDown = true;
      hadPopover = Boolean(popoverRef.current);
      hadPanel = Boolean(panelRef.current);
      hadSelection = Boolean(String(win.getSelection() ?? '').trim());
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
      if (hadPopover) {
        hadPopover = false;
        return;
      }
      if (hadPanel) {
        hadPanel = false;
        openPanel(null);
        return;
      }
      if (hadSelection) {
        hadSelection = false;
        return;
      }
      const markEl = target?.closest?.(`[${MARK_ATTR}]`);
      if (markEl && !target?.closest?.('a')) {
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
        if (a.hasAttribute('data-pore-prev')) {
          chapterEnterRef.current = 'prev';
          goToRef.current(spineRef.current - 1, { fraction: 1 }, false);
        } else if (a.hasAttribute('data-pore-next')) {
          handlersRef.current.next();
        } else if (a.getAttribute('data-pore-external')) {
          const ext = (a.getAttribute('data-pore-external') ?? '').trim();
          if (/^(https?|mailto):/i.test(ext)) {
            window.open(ext, '_blank', 'noopener,noreferrer');
          }
        } else if (a.getAttribute('data-pore-href')) {
          const href = a.getAttribute('data-pore-href') ?? '';
          if (isFootnoteLink(a) && bookRef.current) {
            const noteHit = extractFootnote(
              bookRef.current,
              href,
              doc,
              bookRef.current.spine[spineRef.current]?.path,
            );
            if (noteHit) {
              setPopover({
                kind: 'footnote',
                label: noteHit.label,
                text: noteHit.text,
                target: href,
                anchor: frameAnchorRef.current(a.getBoundingClientRect()),
              });
              return;
            }
          }
          followLinkRef.current(href);
        }
        return;
      }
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
      if (!isScrollRef.current && x < 0.25) {
        if (bookRtlRef.current) handlersRef.current.next();
        else handlersRef.current.prev();
      } else if (!isScrollRef.current && x > 0.75) {
        if (bookRtlRef.current) handlersRef.current.prev();
        else handlersRef.current.next();
      } else {
        setChromeHidden((h) => !h);
        setChromePeek(false);
      }
    });

    doc.addEventListener('keydown', (e) => {
      const k = e.key;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (k === '+' || k === '=' || k === '-')) {
        handleKey(e);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) {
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

    let wheelLockedUntil = 0;
    let wheelAccum = 0;
    let lastAbsDelta = 0;
    doc.addEventListener(
      'wheel',
      (e) => {
        lastActivityRef.current = Date.now();
        if (isScrollRef.current) return;
        e.preventDefault();
        const now = Date.now();
        const dominant = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        const absD = Math.abs(dominant);
        if (now < wheelLockedUntil) {
          if (absD <= lastAbsDelta + 4) {
            lastAbsDelta = absD;
            return;
          }
        }
        wheelAccum += dominant;
        lastAbsDelta = absD;
        if (Math.abs(wheelAccum) < 18) return;
        const forward = bookRtlRef.current ? wheelAccum < 0 : wheelAccum > 0;
        wheelAccum = 0;
        wheelLockedUntil = now + 360;
        if (forward) handlersRef.current.next();
        else handlersRef.current.prev();
      },
      { passive: false },
    );

    let touchX = 0;
    let touchY = 0;
    let touchT = 0;
    let touchDragging = false;
    let touchIgnored = false;
    const clearDragTransform = () => {
      const wrap = frameWrapRef.current;
      if (wrap && touchDragging) {
        wrap.style.transition = 'transform 180ms cubic-bezier(0.2, 0, 0, 1)';
        wrap.style.transform = '';
      }
    };
    doc.addEventListener(
      'touchstart',
      (e) => {
        if (isScrollRef.current || e.touches.length !== 1 || String(win.getSelection() ?? '').trim()) {
          touchIgnored = true;
          return;
        }
        touchIgnored = false;
        touchDragging = false;
        touchX = e.touches[0]?.clientX ?? 0;
        touchY = e.touches[0]?.clientY ?? 0;
        touchT = performance.now();
      },
      { passive: true },
    );
    doc.addEventListener(
      'touchmove',
      (e) => {
        if (touchIgnored || isScrollRef.current || e.touches.length !== 1) return;
        const dx = (e.touches[0]?.clientX ?? touchX) - touchX;
        const dy = (e.touches[0]?.clientY ?? touchY) - touchY;
        if (!touchDragging) {
          if (Math.abs(dy) > 16 && Math.abs(dy) > Math.abs(dx)) {
            touchIgnored = true;
            return;
          }
          if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
            touchDragging = true;
          }
        }
        if (touchDragging && frameWrapRef.current) {
          const damped = Math.max(-96, Math.min(96, dx * 0.42));
          frameWrapRef.current.style.transition = 'none';
          frameWrapRef.current.style.transform = `translate3d(${damped}px, 0, 0)`;
        }
      },
      { passive: true },
    );
    doc.addEventListener('touchend', (e) => {
      lastActivityRef.current = Date.now();
      clearDragTransform();
      if (touchIgnored || isScrollRef.current) {
        touchDragging = false;
        return;
      }
      const dx = (e.changedTouches[0]?.clientX ?? touchX) - touchX;
      const dy = (e.changedTouches[0]?.clientY ?? touchY) - touchY;
      const dt = Math.max(1, performance.now() - touchT);
      const vx = Math.abs(dx) / dt;
      const wasDragging = touchDragging;
      touchDragging = false;
      if (
        (wasDragging && (Math.abs(dx) > 48 || vx > 0.35)) ||
        (!wasDragging && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5)
      ) {
        const goForward = bookRtlRef.current ? dx > 0 : dx < 0;
        if (goForward) handlersRef.current.next();
        else handlersRef.current.prev();
      }
    });
    doc.addEventListener('touchcancel', () => {
      clearDragTransform();
      touchDragging = false;
      touchIgnored = true;
    });

    let raf = 0;
    doc.addEventListener('mousemove', (e) => {
      lastActivityRef.current = Date.now();
      if (prefsRef.current.ruler === 'off') return;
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
        if (isAnimatingTurnRef.current) return;
        const se = doc.scrollingElement;
        const want = pageRef.current * geoRef.current.width;
        if (se && Math.abs(se.scrollLeft - want) > 1) se.scrollLeft = want;
        return;
      }
      cancelAnimationFrame(tickRaf);
      tickRaf = requestAnimationFrame(() => bumpLayoutRef.current());
      const open = popoverRef.current?.kind;
      if (open === 'select' || open === 'mark' || open === 'stickers' || open === 'footnote') {
        setPopover(null);
      }
      lastActivityRef.current = Date.now();
      setScrollFrac(currentFractionRef.current());
      window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(() => recordLocationRef.current(), 400);
    });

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

    if (chapterEnterRef.current) {
      const dir = chapterEnterRef.current;
      chapterEnterRef.current = null;
      const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      if (!reducedMotion && prefsRef.current.turnAnimation !== 'none') {
        window.clearTimeout(enterTimerRef.current);
        setChapterEnter(dir);
        enterTimerRef.current = window.setTimeout(() => setChapterEnter(null), 260);
      }
    }
  }, [handleKey, openPanel]);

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

  // Android's back closes one surface per press, newest first. The panel, the card and
  // the picture each get a layer, so a picture opened over a panel closes on its own.
  // (Escape still clears all three at once.)
  useBackLayer(panel !== null, () => openPanel(null));
  useBackLayer(popover !== null, () => setPopover(null));
  useBackLayer(lightbox !== null, () => setLightbox(null));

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
  const [pickerTarget, setPickerTarget] = useState<StickerTarget | null>(null);
  // Android's back closes the sticker picker, like Escape, before the popover under it.
  useBackLayer(pickerTarget !== null, () => setPickerTarget(null));
  const [undo, setUndo] = useState<{ label: string; restore: () => void } | null>(null);
  useEffect(() => {
    if (!undo) return;
    const t = window.setTimeout(() => setUndo(null), 6000);
    return () => window.clearTimeout(t);
  }, [undo]);

  const frameAnchor = useCallback((r: { left: number; right: number; top: number; bottom: number }): PopAnchor => {
    const f = frameRef.current?.getBoundingClientRect();
    const b = bodyRef.current?.getBoundingClientRect();
    const dx = (f?.left ?? 0) - (b?.left ?? 0);
    const dy = (f?.top ?? 0) - (b?.top ?? 0);
    return { x: dx + (r.left + r.right) / 2, top: dy + r.top, bottom: dy + r.bottom };
  }, []);
  const frameAnchorRef = useRef(frameAnchor);
  frameAnchorRef.current = frameAnchor;

  const screenAnchor = (r: DOMRect): PopAnchor => {
    const b = bodyRef.current?.getBoundingClientRect();
    return { x: r.left - (b?.left ?? 0) + r.width / 2, top: r.top - (b?.top ?? 0), bottom: r.bottom - (b?.top ?? 0) };
  };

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

  const sendPassage = (passage: Pick<BookMark, 'quote' | 'note' | 'chapter' | 'favorite'>) => {
    const md = passageToMarkdown(passage, note.title);
    if (md && writeReadingNote(md, true)) onNotify?.('Trecho enviado ao fichamento');
    setPopover(null);
  };

  const sendAllAnnotationsToNotes = () => {
    const lines = annotationsToMarkdown(data.marks, data.pins);
    if (lines.length === 0) return;
    if (writeReadingNote(lines.join('\n').trimEnd(), true)) {
      onNotify?.('Marcações enviadas ao fichamento');
    }
  };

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

  /* ───────────── Search across chapters ───────────── */
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [activeHitIndex, setActiveHitIndex] = useState(0);
  const [searching, setSearching] = useState(false);
  const searchRunRef = useRef(0);
  const textCacheRef = useRef(new Map<number, string>());
  useEffect(() => {
    textCacheRef.current.clear();
  }, [book]);

  const runSearch = useCallback(
    async (explicitQuery?: string) => {
      if (!book) return;
      const q = (explicitQuery ?? query).trim();
      // Starting (or clearing) a search ends the one still running.
      const run = ++searchRunRef.current;
      if (q.length < 2) {
        setHits(null);
        setActiveHitIndex(0);
        setSearching(false);
        clearSearchHighlight(frameRef.current?.contentWindow ?? null);
        return;
      }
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
      setActiveHitIndex(0);
      setSearching(false);
    },
    [book, query],
  );

  // Live debounced search when the Search panel is open
  useEffect(() => {
    if (panel !== 'search') return;
    const q = query.trim();
    if (q.length < 2) {
      void runSearch(q);
      return;
    }
    const t = window.setTimeout(() => {
      void runSearch(q);
    }, 220);
    return () => window.clearTimeout(t);
  }, [panel, query, runSearch]);

  const jumpToSearchHit = useCallback(
    (index: number) => {
      if (!hits || hits.length === 0) return;
      const wrapped = ((index % hits.length) + hits.length) % hits.length;
      setActiveHitIndex(wrapped);
      const h = hits[wrapped];
      goTo(h.spineIndex, { search: { query: query.trim(), occurrence: h.occurrence } }, true);
    },
    [goTo, hits, query],
  );

  const searchFromSelection = useCallback(
    (rawText: string) => {
      const clean = rawText.replace(/\s+/g, ' ').trim().slice(0, 80);
      if (clean.length < 2) return;
      clearFrameSelection();
      setPopover(null);
      setQuery(clean);
      openPanel('search');
      void runSearch(clean);
    },
    [openPanel, runSearch],
  );

  const lookupWord = useCallback((rawText: string) => {
    const word = lookupCandidate(rawText);
    if (!word) return;
    window.open(
      `https://pt.wiktionary.org/wiki/${encodeURIComponent(word.toLocaleLowerCase())}`,
      '_blank',
      'noopener,noreferrer',
    );
  }, []);

  /* ───────────── Derived numbers & TOC progress ───────────── */
  const spineCount = book?.spine.length ?? data.spineWeights.length;
  const weights = book ? weightsFor(book) : data.spineWeights;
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
  const bookPageInfo = useMemo(
    () => estimateCurrentBookPage(weights, spineCount, viewEnd),
    [weights, spineCount, viewEnd],
  );
  const chapterStatus = useMemo(
    () => formatChapterPageStatus(page, pageCount, isScroll ? 1 : geo.columns),
    [page, pageCount, isScroll, geo.columns],
  );

  const tocEntries = useMemo(
    () => (book ? tocProgressEntries(book.toc, weights, spineCount) : []),
    [book, weights, spineCount],
  );
  const [tocQuery, setTocQuery] = useState('');
  const currentTocIndex = useMemo(() => {
    if (!book) return -1;
    let active = -1;
    let matchedThisSpine = false;
    const posMap = anchorPos.spine === spineIndex ? anchorPos.pos : {};
    const here = isScroll ? scrollFrac + 0.02 : page;
    book.toc.forEach((entry, i) => {
      if (entry.spineIndex < spineIndex) active = i;
      else if (entry.spineIndex === spineIndex) {
        const at = entry.fragment ? posMap[i] : 0;
        if (!matchedThisSpine || (at !== undefined && at <= here)) {
          active = i;
          matchedThisSpine = true;
        }
      }
    });
    return active;
  }, [book, spineIndex, isScroll, scrollFrac, page, anchorPos]);

  const scrubTicks = useMemo(() => {
    if (tocEntries.length <= 1) return [];
    const topLevel = tocEntries.filter((e) => e.depth === 0);
    const source = topLevel.length > 1 ? topLevel : tocEntries;
    const out: number[] = [];
    for (const e of source) {
      const pctAt = Math.round(e.progress * 1000) / 10;
      if (pctAt <= 0.5 || pctAt >= 99.5) continue;
      if (out.length === 0 || pctAt - out[out.length - 1] >= 1.5) out.push(pctAt);
      if (out.length >= 50) break;
    }
    return out;
  }, [tocEntries]);

  const scrubPreview = useMemo(() => {
    if (scrub === null) return null;
    const share = scrub / 1000;
    const loc = progressToLocation(weights, spineCount, share);
    const chapter = tocLabelFor(book, loc.spineIndex) || `Parte ${loc.spineIndex + 1}`;
    const est = estimateCurrentBookPage(weights, spineCount, loc);
    return {
      pct: Math.round(scrub / 10),
      chapter,
      page: est.page,
      total: est.total,
    };
  }, [book, scrub, spineCount, weights]);

  // Auto-scroll active TOC chapter into view when Contents opens
  const tocListRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (panel !== 'contents' || contentsTab !== 'toc') return;
    const list = tocListRef.current;
    if (!list) return;
    const active = list.querySelector('.book-toc-item.is-current') as HTMLElement | null;
    active?.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
  }, [panel, contentsTab]);

  // Cycle quiet running footer on click
  const cycleFooterMode = () => {
    const idx = FOOTER_MODES.indexOf(prefs.footerMode);
    const nextMode = FOOTER_MODES[(idx + 1) % FOOTER_MODES.length];
    setPrefs({ footerMode: nextMode });
    onNotify?.(`Rodapé: ${FOOTER_MODE_LABELS[nextMode]}`);
  };

  const quietFooterText = useMemo(() => {
    if (!frameReady) return 'Abrindo…';
    switch (prefs.footerMode) {
      case 'chapter-pages':
        return isScroll
          ? `${Math.round(scrollFrac * 100)}% do capítulo`
          : `${chapterStatus.rangeLabel} · ${chapterStatus.leftLabel}`;
      case 'book-pages':
        return `Página ${bookPageInfo.page} de ${bookPageInfo.total} do livro`;
      case 'time':
        if (secondsLeftChapter !== null) {
          return secondsLeftBook !== null
            ? `${formatDuration(secondsLeftChapter)} no capítulo · ${formatDuration(secondsLeftBook)} no livro`
            : `${formatDuration(secondsLeftChapter)} no capítulo`;
        }
        return `${pct}% lido`;
      case 'percent':
        return `${pct}% do livro`;
      case 'none':
        return '';
    }
  }, [
    bookPageInfo.page,
    bookPageInfo.total,
    chapterStatus.leftLabel,
    chapterStatus.rangeLabel,
    frameReady,
    isScroll,
    pct,
    prefs.footerMode,
    scrollFrac,
    secondsLeftBook,
    secondsLeftChapter,
  ]);

  /* ───────────── Empty & error states ───────────── */
  const coverModalEl = (
    <BookCoverSearchModal
      open={coverModalOpen}
      mode="edit"
      readOnly={readOnly}
      ownerNoteId={note.id}
      initialMeta={{
        title: data.title || (note.title !== 'Livro' ? note.title : ''),
        author: data.author,
        coverSrc: data.coverSrc,
        publishedYear: data.publishedYear,
        publisher: data.publisher,
        isbn: data.isbn,
        description: data.description,
      }}
      canExtractFromEpub={Boolean(book?.coverPath)}
      onExtractFromEpub={extractCoverFromEpub}
      onSaveMeta={handleSaveBookMeta}
      onNotify={onNotify}
      onClose={() => setCoverModalOpen(false)}
    />
  );

  if (!data.src) {
    const hasOverviewMeta = Boolean(
      data.coverSrc || data.title.trim() || data.author.trim() || data.description.trim(),
    );
    const overviewTitle =
      data.title.trim() || (note.title.trim() && note.title.trim() !== 'Livro' ? note.title.trim() : 'Livro sem título');
    const overviewMetaLine = [data.author, data.publishedYear, data.publisher, data.isbn ? `ISBN ${data.isbn}` : '']
      .filter(Boolean)
      .join(' · ');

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
        {hasOverviewMeta ? (
          <div className="book-overview-card">
            <div className="book-overview-cover-col">
              <BookCover
                src={data.coverSrc}
                title={overviewTitle}
                author={data.author}
                size="hero"
                loading="eager"
              />
            </div>
            <div className="book-overview-body">
              <span className="book-overview-eyebrow">Livro na estante</span>
              <h2 className="book-overview-title">{overviewTitle}</h2>
              {overviewMetaLine && <p className="book-overview-meta">{overviewMetaLine}</p>}
              {data.description ? (
                <p className="book-overview-desc">{data.description}</p>
              ) : (
                <p className="book-overview-desc is-muted">
                  Arraste um arquivo <strong>.epub</strong> para esta tela ou selecione no dispositivo
                  para começar a leitura com esta capa e metadados.
                </p>
              )}
              <div className="book-overview-actions">
                <button
                  type="button"
                  className="primary-mono-btn"
                  disabled={readOnly || importing}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <UploadIcon size={15} />
                  <span>{importing ? 'Abrindo livro…' : 'Escolher EPUB'}</span>
                </button>
                <button
                  type="button"
                  className="library-ghost-btn"
                  onClick={() => setCoverModalOpen(true)}
                >
                  <ImageIcon size={14} />
                  <span>Capa e detalhes</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="book-empty">
            <span className="book-empty-icon">
              <BookOpenIcon size={30} />
            </span>
            <h2 className="book-empty-title">Envie um livro para ler aqui</h2>
            <p className="book-empty-sub">
              Arraste um arquivo <strong>.epub</strong> para esta página ou escolha no seu dispositivo.
              Você também pode buscar a capa e ficha online antes de enviar o arquivo.
            </p>
            <div className="book-empty-actions">
              <button
                type="button"
                className="primary-mono-btn"
                disabled={readOnly || importing}
                onClick={() => fileInputRef.current?.click()}
              >
                <UploadIcon size={15} />
                <span>{importing ? 'Abrindo livro…' : 'Escolher EPUB'}</span>
              </button>
              {!readOnly && (
                <button
                  type="button"
                  className="library-ghost-btn"
                  onClick={() => setCoverModalOpen(true)}
                >
                  <SearchIcon size={14} />
                  <span>Buscar livro / capa online</span>
                </button>
              )}
            </div>
          </div>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept=".epub,application/epub+zip"
          hidden
          onChange={onFileChosen}
        />
        {coverModalEl}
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
  const savedCount = data.bookmarks.length + data.marks.length + data.pins.length;
  const chromeVisible = !chromeHidden || chromePeek || panel !== null || scrub !== null;
  const isSpread = !isScroll && geo.columns === 2;
  const rtl = Boolean(book?.rtl);
  const topJump = jumpHistory[jumpHistory.length - 1] ?? null;

  return (
    <div
      className={`book-page${!chromeVisible ? ' is-immersive' : ''}${palette.dark ? ' is-dark' : ''}`}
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
          onDrop(e);
        } else e.preventDefault();
      }}
    >
      {/* Desktop fine-pointer edge hover strips to peek floating bars */}
      {chromeHidden && !chromePeek && panel === null && (
        <>
          <div
            className="book-edge-reveal book-edge-reveal--top"
            aria-hidden="true"
            onMouseEnter={() => setChromePeek(true)}
          />
          <div
            className="book-edge-reveal book-edge-reveal--bottom"
            aria-hidden="true"
            onMouseEnter={() => setChromePeek(true)}
          />
        </>
      )}

      <header
        className="book-bar"
        onMouseLeave={() => {
          if (chromeHidden) setChromePeek(false);
        }}
      >
        <div className="book-bar-group">
          <BarButton
            label="Sumário, marcadores e notas"
            active={panel === 'contents'}
            badge={savedCount > 0 ? savedCount : undefined}
            onClick={() => togglePanel('contents')}
          >
            <ListTreeIcon size={17} />
          </BarButton>
          <BarButton label="Buscar no livro" active={panel === 'search'} onClick={() => togglePanel('search')}>
            <SearchIcon size={17} />
          </BarButton>
        </div>

        <div className="book-bar-title" title={bookTitle}>
          <span className="book-bar-book">{bookTitle}</span>
          {chapterLabel && <span className="book-bar-chapter">{chapterLabel}</span>}
        </div>

        <div className="book-bar-group">
          {canUseReadingNote && (
            <BarButton
              label={readingNoteShown ? 'Fechar fichamento' : 'Fichamento ao lado'}
              active={readingNoteShown}
              onClick={toggleReadingNote}
            >
              <FileDocIcon size={17} />
            </BarButton>
          )}
          <button
            type="button"
            className={`book-icon-btn book-aa-btn${panel === 'settings' ? ' is-active' : ''}`}
            aria-label="Temas e ajustes"
            aria-pressed={panel === 'settings'}
            title="Temas e ajustes (A)"
            onClick={() => togglePanel('settings')}
          >
            <span className="book-aa-glyph">Aa</span>
          </button>
          {prefs.ruler !== 'off' && (
            <button
              type="button"
              className="book-ruler-pill"
              title="Desligar régua de leitura (R)"
              aria-label="Desligar régua de leitura"
              onClick={() => setPrefs({ ruler: 'off' })}
            >
              <RulerLineIcon size={14} />
              <span>Régua</span>
            </button>
          )}
          <BarButton label="Estatísticas de leitura" active={panel === 'stats'} onClick={() => togglePanel('stats')}>
            <ActivityLogIcon size={17} />
          </BarButton>
          {onToggleFocusMode ? (
            <BarButton
              label={focusMode ? 'Sair do modo foco' : 'Modo foco'}
              active={focusMode}
              onClick={onToggleFocusMode}
            >
              {focusMode ? <ExitFocusIcon size={16} /> : <FocusIcon size={16} />}
            </BarButton>
          ) : (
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
          )}
          <button
            type="button"
            className={`book-icon-btn${pageBookmark ? ' is-bookmarked' : ''}`}
            aria-label={pageBookmark ? 'Remover marcador desta página' : 'Marcar esta página'}
            aria-pressed={Boolean(pageBookmark)}
            title={pageBookmark ? 'Remover marcador desta página (B)' : 'Marcar esta página (B)'}
            onClick={toggleBookmark}
          >
            <BookmarkIcon size={17} filled={Boolean(pageBookmark)} />
          </button>
        </div>
      </header>

      <div ref={bodyRef} className="book-body">
        <button
          type="button"
          className="book-turn book-turn--prev"
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          aria-label={rtl ? 'Próxima página' : 'Página anterior'}
          onClick={rtl ? next : prev}
          hidden={isScroll}
        >
          <ChevronLeftIcon size={20} />
        </button>

        <div
          ref={stageRef}
          className="book-stage"
          onClick={(e) => {
            if (e.target !== stageRef.current) return;
            if (panelRef.current) {
              openPanel(null);
              return;
            }
            if (popoverRef.current) {
              setPopover(null);
              return;
            }
            const rect = stageRef.current.getBoundingClientRect();
            const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
            if (!isScroll && relX < 0.22) {
              if (rtl) next();
              else prev();
            } else if (!isScroll && relX > 0.78) {
              if (rtl) prev();
              else next();
            } else {
              setChromeHidden((h) => !h);
              setChromePeek(false);
            }
          }}
        >
          {book && srcDoc && (
            <div
              ref={frameWrapRef}
              className={`book-frame-wrap${frameReady ? ' is-ready' : ''}${isSpread ? ' is-spread' : ''}${
                chapterEnter ? ` is-enter-${chapterEnter}` : ''
              }`}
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

              {isSpread && frameReady && <div className="book-spread-spine" aria-hidden="true" />}

              {curlFx && (
                <div
                  key={curlFx.key}
                  className={`book-page-turn-fx book-page-turn-fx--${curlFx.dir}`}
                  aria-hidden="true"
                />
              )}

              {frameReady && !chromeVisible && (
                <div
                  className={`book-running-head${isSpread ? ' is-spread' : ''}`}
                  style={{ paddingLeft: geo.sidePad, paddingRight: geo.sidePad }}
                  aria-hidden="true"
                >
                  {isSpread ? (
                    <>
                      <span>{bookTitle}</span>
                      <span>{chapterLabel || bookTitle}</span>
                    </>
                  ) : (
                    <span>{chapterLabel || bookTitle}</span>
                  )}
                </div>
              )}

              {frameReady && !chromeVisible && (
                <button
                  type="button"
                  className={`book-running-foot${prefs.footerMode === 'none' ? ' is-hidden-label' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    cycleFooterMode();
                  }}
                  title="Clique para alternar informação do rodapé"
                  aria-label={quietFooterText || 'Mostrar informação de rodapé'}
                >
                  {quietFooterText}
                </button>
              )}

              {frameReady && pageBookmark && (
                <button
                  type="button"
                  className="book-bookmark-ribbon"
                  title="Página marcada · clique para remover"
                  aria-label="Página marcada · clique para remover"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleBookmark();
                  }}
                />
              )}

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

          {prefs.brightness < 0.99 && (
            <div
              className="book-dimmer"
              style={{ opacity: Math.min(0.55, 1 - prefs.brightness) }}
              aria-hidden="true"
            />
          )}

          {!book && <div className="book-loading">Abrindo o livro…</div>}
        </div>

        <button
          type="button"
          className="book-turn book-turn--next"
          tabIndex={-1}
          onMouseDown={(e) => e.preventDefault()}
          aria-label={rtl ? 'Página anterior' : 'Próxima página'}
          onClick={rtl ? prev : next}
          hidden={isScroll}
        >
          <ChevronRightIcon size={20} />
        </button>

        {topJump && (
          <div className="book-link-back-wrap">
            <button
              type="button"
              className="book-link-back"
              onClick={() => {
                setJumpHistory((prev) => prev.slice(0, -1));
                goTo(topJump.spineIndex, { fraction: topJump.fraction }, false);
              }}
            >
              <ArrowLeftIcon size={14} />
              <span>Voltar para {topJump.label}</span>
            </button>
            <button
              type="button"
              className="book-link-back-dismiss"
              aria-label="Dispensar botão voltar"
              title="Dispensar"
              onClick={() => setJumpHistory([])}
            >
              <CloseIcon size={12} />
            </button>
          </div>
        )}

        {undo && (
          <div className={`book-undo${topJump ? ' is-raised' : ''}`} role="status">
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
            onSearchSelection={
              popover.sel.quote.trim().length >= 2
                ? () => searchFromSelection(popover.sel.quote)
                : undefined
            }
            onLookupWord={
              lookupCandidate(popover.sel.quote)
                ? () => lookupWord(popover.sel.quote)
                : undefined
            }
            onSendToNotes={
              canUseReadingNote
                ? () => {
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
                  setPopover({
                    kind: 'stickers',
                    anchor: popover.anchor,
                    target: { at: Math.max(mark.start, mark.end - 1) },
                  })
                }
                onCopy={() => {
                  copyText(quoteForCopy(mark.quote));
                  setPopover(null);
                }}
                onSearchSelection={
                  mark.quote.trim().length >= 2 ? () => searchFromSelection(mark.quote) : undefined
                }
                onLookupWord={
                  lookupCandidate(mark.quote) ? () => lookupWord(mark.quote) : undefined
                }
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
                onChange={(noteText) => updateMark(mark.id, { note: noteText })}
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

        {popover?.kind === 'footnote' && (
          <FootnotePopover
            anchor={popover.anchor}
            label={popover.label}
            text={popover.text}
            onClose={() => setPopover(null)}
            onJump={() => {
              const target = popover.target;
              setPopover(null);
              followLink(target);
            }}
          />
        )}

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
                {panel === 'contents'
                  ? 'Conteúdo'
                  : panel === 'search'
                    ? 'Buscar no livro'
                    : 'Estatísticas'}
              </span>
              <button type="button" className="book-icon-btn" aria-label="Fechar" onClick={() => openPanel(null)}>
                <CloseIcon size={14} />
              </button>
            </div>

            {panel === 'contents' && book && (
              <div className="book-contents">
                <BookContentsHero
                  data={data}
                  bookTitle={bookTitle}
                  progress={progress}
                  secondsLeft={secondsLeftBook}
                  bookPage={bookPageInfo.page}
                  bookTotalPages={bookPageInfo.total}
                  readOnly={readOnly}
                  onEditCover={() => setCoverModalOpen(true)}
                />

                <div className="book-contents-tabs" role="tablist" aria-label="Seções do livro">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={contentsTab === 'toc'}
                    className={contentsTab === 'toc' ? 'is-active' : ''}
                    onClick={() => setContentsTab('toc')}
                  >
                    Sumário
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={contentsTab === 'bookmarks'}
                    className={contentsTab === 'bookmarks' ? 'is-active' : ''}
                    onClick={() => setContentsTab('bookmarks')}
                  >
                    Marcadores{data.bookmarks.length > 0 ? ` (${data.bookmarks.length})` : ''}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={contentsTab === 'notes'}
                    className={contentsTab === 'notes' ? 'is-active' : ''}
                    onClick={() => setContentsTab('notes')}
                  >
                    Notas{data.marks.length + data.pins.length > 0 ? ` (${data.marks.length + data.pins.length})` : ''}
                  </button>
                </div>

                {contentsTab === 'toc' && (
                  <div className="book-contents-pane">
                    {tocEntries.length > 25 && (
                      <div className="book-toc-filter">
                        <SearchIcon size={13} />
                        <input
                          value={tocQuery}
                          onChange={(e) => setTocQuery(e.target.value)}
                          placeholder="Filtrar capítulos…"
                          aria-label="Filtrar sumário"
                          onKeyDown={(e) => e.stopPropagation()}
                        />
                        {tocQuery && (
                          <button
                            type="button"
                            className="book-icon-btn"
                            aria-label="Limpar filtro"
                            onClick={() => setTocQuery('')}
                          >
                            <CloseIcon size={12} />
                          </button>
                        )}
                      </div>
                    )}
                    <ol ref={tocListRef} className="book-toc">
                      {book.toc.length === 0 &&
                        book.spine.map((_, i) => (
                          <li key={i}>
                            <button
                              type="button"
                              className={`book-toc-item${i === spineIndex ? ' is-current' : i < spineIndex ? ' is-past' : ''}`}
                              onClick={() => {
                                goTo(i, { fraction: 0 }, true);
                                openPanel(null);
                              }}
                            >
                              <span className="book-toc-label">Parte {i + 1}</span>
                            </button>
                          </li>
                        ))}
                      {tocEntries
                        .filter((e) =>
                          tocQuery.trim()
                            ? e.label.toLocaleLowerCase().includes(tocQuery.trim().toLocaleLowerCase())
                            : true,
                        )
                        .map((entry) => {
                          const isCurrent = entry.index === currentTocIndex;
                          const isPast = currentTocIndex >= 0 && entry.index < currentTocIndex;
                          return (
                            <li key={entry.index}>
                              <button
                                type="button"
                                className={`book-toc-item${isCurrent ? ' is-current' : isPast ? ' is-past' : ''}`}
                                style={{ paddingLeft: 12 + entry.depth * 14 }}
                                onClick={() => {
                                  goTo(
                                    entry.spineIndex,
                                    entry.fragment ? { fragment: entry.fragment } : { fraction: 0 },
                                    true,
                                  );
                                  openPanel(null);
                                }}
                              >
                                <span className="book-toc-label">{entry.label}</span>
                                <span className="book-toc-page">{entry.page}</span>
                              </button>
                            </li>
                          );
                        })}
                    </ol>
                  </div>
                )}

                {contentsTab === 'bookmarks' && (
                  <div className="book-contents-pane">
                    {canSaveProgress && (
                      <div className="book-bm-quick">
                        <button
                          type="button"
                          className="book-text-btn"
                          onClick={toggleBookmark}
                        >
                          {pageBookmark ? <BookmarkIcon size={14} filled /> : <PlusIcon size={14} />}
                          <span>{pageBookmark ? 'Remover marcador desta página' : 'Marcar página atual'}</span>
                        </button>
                      </div>
                    )}
                    <div className="book-list">
                      {data.bookmarks.length === 0 && (
                        <p className="book-panel-empty">
                          Nenhum marcador ainda. Toque no marcador no canto superior direito para guardar a página atual.
                        </p>
                      )}
                      {data.bookmarks.map((b) => {
                        const est = estimateCurrentBookPage(weights, spineCount, b);
                        return (
                          <div key={b.id} className="book-list-row">
                            <button
                              type="button"
                              className="book-list-main"
                              onClick={() => {
                                goTo(b.spineIndex, { fraction: b.fraction }, true);
                                openPanel(null);
                              }}
                            >
                              <span className="book-list-kicker">
                                {b.chapter || `Parte ${b.spineIndex + 1}`} · Pág. {est.page} ·{' '}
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
                        );
                      })}
                    </div>
                  </div>
                )}

                {contentsTab === 'notes' && (
                  <AnnotationsPanel
                    marks={data.marks}
                    pins={data.pins}
                    canEdit={canAnnotate}
                    progressOf={(spine, fraction) =>
                      bookProgress(weights, spineCount, { spineIndex: spine, fraction })
                    }
                    onGo={(item) => {
                      const isPin = 'kind' in item;
                      goTo(
                        item.spineIndex,
                        {
                          anchor: isPin
                            ? { start: item.at, end: item.at + Math.max(1, item.quote.length), quote: item.quote }
                            : { start: item.start, end: item.end, quote: item.quote },
                          flash: isPin ? undefined : item.id,
                        },
                        true,
                      );
                      if (window.matchMedia?.('(max-width: 767px)').matches) openPanel(null);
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
                    onSendAllToNotes={canUseReadingNote ? sendAllAnnotationsToNotes : undefined}
                  />
                )}
              </div>
            )}

            {panel === 'search' && (
              <div className="book-search">
                <form
                  className="book-search-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (hits && hits.length > 0 && !searching) {
                      jumpToSearchHit(activeHitIndex + (e.nativeEvent instanceof KeyboardEvent && e.nativeEvent.shiftKey ? -1 : 1));
                    } else {
                      void runSearch();
                    }
                  }}
                >
                  <SearchIcon size={14} />
                  <input
                    ref={searchInputRef}
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Escape') {
                        openPanel(null);
                      } else if (e.key === 'Enter' && hits && hits.length > 0 && !searching) {
                        e.preventDefault();
                        jumpToSearchHit(e.shiftKey ? activeHitIndex - 1 : activeHitIndex + 1);
                      }
                    }}
                    placeholder="Palavra ou frase…"
                    aria-label="Buscar no livro"
                  />
                  {query && (
                    <button
                      type="button"
                      className="book-icon-btn"
                      aria-label="Limpar busca"
                      onClick={() => {
                        setQuery('');
                        setHits(null);
                        setActiveHitIndex(0);
                        clearSearchHighlight(frameRef.current?.contentWindow ?? null);
                        searchInputRef.current?.focus();
                      }}
                    >
                      <CloseIcon size={12} />
                    </button>
                  )}
                </form>

                {!searching && hits && hits.length > 0 && (
                  <div className="book-search-nav">
                    <span className="book-panel-count">
                      {hits.length >= 300 ? 'Mais de 300' : `${activeHitIndex + 1} de ${hits.length}`}
                    </span>
                    <div className="book-search-nav-btns">
                      <button
                        type="button"
                        className="book-icon-btn"
                        aria-label="Resultado anterior"
                        title="Anterior (Shift+Enter)"
                        onClick={() => jumpToSearchHit(activeHitIndex - 1)}
                      >
                        <ChevronLeftIcon size={14} />
                      </button>
                      <button
                        type="button"
                        className="book-icon-btn"
                        aria-label="Próximo resultado"
                        title="Próximo (Enter)"
                        onClick={() => jumpToSearchHit(activeHitIndex + 1)}
                      >
                        <ChevronRightIcon size={14} />
                      </button>
                    </div>
                  </div>
                )}

                <div className="book-list">
                  {searching && <p className="book-panel-empty">Buscando…</p>}
                  {!searching && hits && hits.length === 0 && (
                    <p className="book-panel-empty">Nada encontrado para “{query.trim()}”.</p>
                  )}
                  {!searching &&
                    hits?.map((h, i) => (
                      <button
                        key={i}
                        type="button"
                        className={`book-list-main book-hit${i === activeHitIndex ? ' is-active' : ''}`}
                        onClick={() => jumpToSearchHit(i)}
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
                  goTo(0, { fraction: 0 }, true);
                  commit((d) => ({ ...d, stats: { ...d.stats, finishedAt: null } }));
                  openPanel(null);
                }}
                onToggleFinished={() =>
                  commit((d) => ({
                    ...d,
                    stats: { ...d.stats, finishedAt: d.stats.finishedAt ? null : Date.now() },
                  }))
                }
                onReplace={() => fileInputRef.current?.click()}
                onEditCover={() => setCoverModalOpen(true)}
              />
            )}
          </aside>
        )}

        {panel === 'settings' && (
          <ReaderSettings
            prefs={prefs}
            onChange={setPrefs}
            onReset={resetPrefs}
            onFullscreen={() => {
              const root = stageRef.current?.closest('.book-page');
              if (document.fullscreenElement) void document.exitFullscreen();
              else void root?.requestFullscreen?.();
            }}
            onClose={() => openPanel(null)}
          />
        )}
      </div>

      <footer
        className="book-foot"
        onMouseLeave={() => {
          if (chromeHidden) setChromePeek(false);
        }}
      >
        <span className="book-foot-chapter">
          {!frameReady
            ? 'Abrindo…'
            : isScroll
              ? `${Math.round(scrollFrac * 100)}% do cap.`
              : chapterStatus.rangeLabel}
          {frameReady && secondsLeftChapter !== null && ` · ${formatDuration(secondsLeftChapter)}`}
        </span>

        <div className="book-scrub-group">
          <button
            type="button"
            className="book-icon-btn book-scrub-step"
            aria-label="Capítulo anterior"
            title="Capítulo anterior ([)"
            disabled={spineIndex <= 0}
            onClick={() => spineIndex > 0 && goTo(spineIndex - 1, { fraction: 0 }, true)}
          >
            <ChevronLeftIcon size={14} />
          </button>

          <div className="book-scrub-wrap">
            {scrubPreview && scrub !== null && (
              <div
                className="book-scrub-tip"
                style={{ left: `${Math.max(8, Math.min(92, scrub / 10))}%` }}
                role="status"
              >
                <strong>{scrubPreview.chapter}</strong>
                <span>
                  Pág. {scrubPreview.page} de {scrubPreview.total} · {scrubPreview.pct}%
                </span>
              </div>
            )}
            <div className="book-scrub-ticks" aria-hidden="true">
              {scrubTicks.map((pos, idx) => (
                <span key={idx} className="book-scrub-tick" style={{ left: `${pos}%` }} />
              ))}
            </div>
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
                goTo(loc.spineIndex, { fraction: loc.fraction }, true);
              }}
              onKeyUp={() => {
                if (scrub === null) return;
                const loc = progressToLocation(weights, spineCount, scrub / 1000);
                setScrub(null);
                goTo(loc.spineIndex, { fraction: loc.fraction }, true);
              }}
              style={{ '--scrub': `${(scrub ?? progress * 1000) / 10}%` } as CSSProperties}
            />
          </div>

          <button
            type="button"
            className="book-icon-btn book-scrub-step"
            aria-label="Próximo capítulo"
            title="Próximo capítulo (])"
            disabled={spineIndex >= Math.max(0, spineCount - 1)}
            onClick={() =>
              spineIndex < spineCount - 1 && goTo(spineIndex + 1, { fraction: 0 }, true)
            }
          >
            <ChevronRightIcon size={14} />
          </button>
        </div>

        <span className="book-foot-pct">
          {scrub !== null
            ? `${Math.round(scrub / 10)}%`
            : `Pág. ${bookPageInfo.page}/${bookPageInfo.total} · ${pct}%`}
          {secondsLeftBook !== null && scrub === null && ` · ${formatDuration(secondsLeftBook)}`}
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

      {coverModalEl}

      <input ref={fileInputRef} type="file" accept=".epub,application/epub+zip" hidden onChange={onFileChosen} />
    </div>
  );
}

function BarButton({
  label,
  active = false,
  badge,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  badge?: number;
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
      {badge !== undefined && badge > 0 && (
        <span className="book-bar-badge">{badge > 99 ? '99+' : badge}</span>
      )}
    </button>
  );
}

function BookContentsHero({
  data,
  bookTitle,
  progress,
  secondsLeft,
  bookPage,
  bookTotalPages,
  readOnly,
  onEditCover,
}: {
  data: BookData;
  bookTitle: string;
  progress: number;
  secondsLeft: number | null;
  bookPage: number;
  bookTotalPages: number;
  readOnly: boolean;
  onEditCover: () => void;
}) {
  const pct = Math.round(progress * 100);
  return (
    <div className="book-contents-hero">
      <button
        type="button"
        className="book-contents-cover-btn"
        onClick={onEditCover}
        title={readOnly ? 'Ver detalhes do livro' : 'Capa e detalhes do livro'}
        aria-label={`Capa e detalhes de ${bookTitle}`}
      >
        <BookCover src={data.coverSrc} title={bookTitle} author={data.author} size="sm" />
      </button>
      <div className="book-contents-meta">
        <strong>{bookTitle}</strong>
        {data.author && <span className="book-contents-author">{data.author}</span>}
        <div className="book-contents-bar">
          <span style={{ width: `${pct}%` }} />
        </div>
        <span className="book-contents-sub">
          {pct}% · Pág. {bookPage}/{bookTotalPages}
          {secondsLeft !== null ? ` · ${formatDuration(secondsLeft)}` : ''}
        </span>
        <button type="button" className="book-contents-edit-link" onClick={onEditCover}>
          <EditIcon size={11} />
          <span>{readOnly ? 'Ver detalhes' : 'Capa e detalhes'}</span>
        </button>
      </div>
    </div>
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

function clearSearchHighlight(win: Window | null): void {
  const w = win as (Window & { CSS?: { highlights?: Map<string, unknown> } }) | null;
  w?.CSS?.highlights?.delete('pore-search');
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
  onEditCover,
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
  onEditCover: () => void;
}) {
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
  const extraMeta = [data.publishedYear, data.publisher, data.isbn ? `ISBN ${data.isbn}` : '']
    .filter(Boolean)
    .join(' · ');

  return (
    <div className="book-stats">
      <div className="book-stats-hero">
        <button
          type="button"
          className="book-stats-cover-btn"
          onClick={onEditCover}
          title={readOnly ? 'Ver detalhes do livro' : 'Capa e detalhes do livro'}
          aria-label={`Capa e detalhes de ${data.title || data.fileName}`}
        >
          <BookCover
            src={data.coverSrc}
            title={data.title || data.fileName}
            author={data.author}
            size="md"
          />
        </button>
        <div className="book-stats-meta">
          <strong>{data.title || data.fileName}</strong>
          {data.author && <span>{data.author}</span>}
          {extraMeta && <span className="book-stats-extra">{extraMeta}</span>}
          <span className="book-stats-file">
            {data.fileName} · {formatFileSize(data.fileSize)}
          </span>
        </div>
      </div>

      {data.description && (
        <p className="book-stats-synopsis">{data.description}</p>
      )}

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
            <span
              className="book-stats-day-bar"
              style={{ height: `${Math.max(d.secs > 0 ? 8 : 2, (d.secs / maxSecs) * 100)}%` }}
            />
            <span className="book-stats-day-label">{d.label}</span>
          </div>
        ))}
      </div>
      <p className="book-stats-note">Últimos 14 dias. Só conta o tempo com o livro aberto e em uso.</p>

      <div className="book-stats-actions">
        <button type="button" className="book-text-btn" onClick={onEditCover}>
          {readOnly ? 'Ver capa e detalhes' : 'Editar capa e detalhes'}
        </button>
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
  onReset,
  onFullscreen,
  onClose,
}: {
  prefs: ReaderPrefs;
  onChange: (patch: Partial<ReaderPrefs>) => void;
  onReset: () => void;
  onFullscreen: () => void;
  onClose: () => void;
}) {
  const [moreOpen, setMoreOpen] = useState(false);

  const step = (
    key: 'fontSize' | 'lineHeight' | 'paragraphSpacing' | 'margin' | 'letterSpacing',
    delta: number,
  ) => {
    const [lo, hi] = READER_LIMITS[key];
    const nextValue = Math.round((prefs[key] + delta) * 100) / 100;
    onChange({ [key]: Math.min(hi, Math.max(lo, nextValue)) } as Partial<ReaderPrefs>);
  };

  return (
    <div className="book-settings" role="dialog" aria-label="Temas e ajustes">
      <div className="book-panel-head">
        <span>Temas e ajustes</span>
        <button type="button" className="book-icon-btn" aria-label="Fechar" onClick={onClose}>
          <CloseIcon size={14} />
        </button>
      </div>

      {/* Prominent A- / A+ size bar */}
      <div className="book-size-bar">
        <button
          type="button"
          className="book-size-btn"
          aria-label="Diminuir fonte"
          disabled={prefs.fontSize <= READER_LIMITS.fontSize[0]}
          onClick={() => step('fontSize', -1)}
        >
          <span style={{ fontSize: 13 }}>A</span>
        </button>
        <span className="book-size-val">{prefs.fontSize} px</span>
        <button
          type="button"
          className="book-size-btn"
          aria-label="Aumentar fonte"
          disabled={prefs.fontSize >= READER_LIMITS.fontSize[1]}
          onClick={() => step('fontSize', 1)}
        >
          <span style={{ fontSize: 18 }}>A</span>
        </button>
      </div>

      {/* Brightness dimmer slider */}
      <div className="book-brightness">
        <SunIcon size={13} className="book-brightness-icon is-dim" />
        <input
          type="range"
          min={50}
          max={100}
          step={1}
          aria-label="Brilho da página"
          value={Math.round(prefs.brightness * 100)}
          onChange={(e) => onChange({ brightness: Number(e.target.value) / 100 })}
        />
        <SunIcon size={16} className="book-brightness-icon" />
      </div>

      {/* Apple Books Theme Cards */}
      <div className="book-theme-grid" role="radiogroup" aria-label="Tema de leitura">
        {READER_THEMES.map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={prefs.theme === t.id}
            className={`book-theme-card${prefs.theme === t.id ? ' is-active' : ''}`}
            onClick={() => onChange({ theme: t.id })}
          >
            <span
              className="book-theme-swatch"
              style={{ background: t.previewBg, color: t.previewFg }}
            >
              {t.id === 'auto' ? (
                <>
                  <span style={{ color: '#1a1a1c' }}>A</span>
                  <span style={{ color: '#f5f5f7' }}>a</span>
                </>
              ) : (
                'Aa'
              )}
            </span>
            <span className="book-theme-label">{t.label}</span>
          </button>
        ))}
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

      {prefs.layout !== 'scroll' && (
        <div className="book-set-row">
          <span className="book-set-label">Transição</span>
          <Seg
            value={prefs.turnAnimation}
            options={[
              ['slide', 'Deslizar'],
              ['curl', 'Folhear'],
              ['none', 'Nenhuma'],
            ]}
            onChange={(turnAnimation) => onChange({ turnAnimation })}
          />
        </div>
      )}

      {/* Visual Font Selector */}
      <div className="book-set-block">
        <span className="book-set-label">Fonte</span>
        <div className="book-font-grid" role="radiogroup" aria-label="Fonte">
          {Object.entries(READER_FONTS).map(([id, f]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={prefs.font === id}
              className={`book-font-chip${prefs.font === id ? ' is-active' : ''}`}
              style={f.stack ? { fontFamily: f.stack } : undefined}
              onClick={() => onChange({ font: id as ReaderPrefs['font'] })}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <label className="book-set-check">
        <input type="checkbox" checked={prefs.boldText} onChange={(e) => onChange({ boldText: e.target.checked })} />
        <span>Texto em negrito</span>
      </label>

      {/* Collapsible advanced typography & tools */}
      <button
        type="button"
        className={`book-set-collapse${moreOpen ? ' is-open' : ''}`}
        aria-expanded={moreOpen}
        onClick={() => setMoreOpen((v) => !v)}
      >
        <span>Personalizar tipografia</span>
        <ChevronDownIcon size={14} />
      </button>

      {moreOpen && (
        <div className="book-set-more">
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
          <Stepper
            label="Espaço entre letras"
            value={`${prefs.letterSpacing.toFixed(2)}em`}
            onDec={() => step('letterSpacing', -0.02)}
            onInc={() => step('letterSpacing', 0.02)}
          />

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

          <div className="book-set-row">
            <span className="book-set-label">Rodapé</span>
            <select
              className="book-select"
              value={prefs.footerMode}
              onChange={(e) => onChange({ footerMode: e.target.value as ReaderFooterMode })}
            >
              {FOOTER_MODES.map((m) => (
                <option key={m} value={m}>
                  {FOOTER_MODE_LABELS[m]}
                </option>
              ))}
            </select>
          </div>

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
            <span>Usar fontes e espaçamentos do livro</span>
          </label>
          <label className="book-set-check">
            <input
              type="checkbox"
              checked={prefs.autoHideChrome}
              onChange={(e) => onChange({ autoHideChrome: e.target.checked })}
            />
            <span>Ocultar barras ao virar página</span>
          </label>

          <div className="book-set-footer">
            <button type="button" className="book-text-btn" onClick={onFullscreen}>
              Tela cheia
            </button>
            <button type="button" className="book-text-btn" onClick={onReset}>
              Restaurar padrão
            </button>
          </div>
        </div>
      )}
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
