import '../../styles/book-reader.css';
import {
  Suspense,
  lazy,
  memo,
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
import { flushSync } from 'react-dom';
import type { Note } from '../../types/note';
import {
  BOOK_FILE_ACCEPT,
  addReadingTime,
  addReadWeight,
  bookProgress,
  createDefaultBookData,
  dayKey,
  estimateSecondsLeft,
  formatDuration,
  isBookFile,
  isPdfBook,
  isPdfFile,
  locationToWeight,
  parseBookData,
  progressToLocation,
  readingStreak,
  stripBookExtension,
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
  getEpubFileBytes,
  openEpub,
  bookFractions,
  type EpubBook,
} from '../../lib/epub';
import { splitFragment } from '../../lib/epubPaths';
import { noteBookStyling } from '../../lib/bookLook';
import {
  bookChapters,
  chapterAt,
  chapterPageLabel,
  chapterPages,
  pageCounter,
  type BookChapter,
} from '../../lib/bookSections';
import { findInText, foldText } from '../../lib/bookText';
import { PageTurner, SpeedMeter, type Sheet, type TurnedBy } from '../../lib/bookTurn';
import {
  boxOfElement,
  chapterTextOf,
  firstOffsetWhere,
  forgetText,
  pageDirection,
  rectAt,
  squarePages,
  stepOfRect,
  wordsFrom,
} from '../../lib/bookView';
import { motionMode, springsOn } from '../../lib/motion/runtime';
import { holdReadingScreen, readsFullScreen } from '../../lib/readingScreen';
import { syncWindowFrame } from '../../lib/windowFrame';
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
import { BookFold, type FoldHandle } from './BookFold';
import { BookLight, LightSettings } from './BookLight';
import { ListenBar, ListenPanel } from './BookListen';
import { Seg } from './BookSeg';
import { EmojiPicker } from '../EmojiPicker';
import { BookCover } from '../BookCover';
import { BookCoverSearchModal, type BookMetaDraft } from '../BookCoverSearchModal';
import { buildClozeLine, passageToMarkdown, readingNoteIntro, wikiLinkTo } from '../../lib/bookLinks';
import { FileNotHere, openWhenHere, whyNotHere } from '../../lib/mediaArrival';
import { isSafeLinkUrl } from '../../lib/mediaSafety';
import {
  extractMediaId,
  formatFileSize,
  getMediaRecord,
  registerMediaCacheCleaner,
  resolveSrcToBlob,
  saveMediaFile,
} from '../../lib/mediaStore';

const PdfBookView = lazy(() =>
  import('./PdfBookView').then((m) => ({ default: m.PdfBookView })),
);
import { useBackLayer } from '../../hooks/useBackLayer';
import { useBookListening } from '../../hooks/useBookListening';
import { smallCover } from '../../lib/listen/cover';
import { isNativeAndroid } from '../../lib/poreNative';
import {
  DEFAULT_READER_PREFS,
  READER_FACES,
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
  type AppColors,
  type FrameGeometry,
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
  HeadphonesIcon,
  ImageIcon,
  ListTreeIcon,
  MoreHorizontalIcon,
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
  /**
   * On a phone the book has the whole screen, without the app's bars, so it
   * offers the way out and the page's menu itself.
   */
  phone?: boolean;
  onExit?: () => void;
  onOpenPageMenu?: (rect: DOMRect) => void;
  onNotify?: (msg: string) => void;
}

/** How a person moves the page. */
const HAND_EVENTS = ['pointerdown', 'keydown', 'wheel'] as const;
/** Travel, in px, before the page comes loose and goes with the finger. */
const PAGE_LOCK = 8;
/** No flick goes on for longer than this, as the browser sees it, ms. */
const FLICK_LASTS = 5000;

type Panel = 'contents' | 'search' | 'settings' | 'stats' | 'listen' | null;
type ContentsTab = 'toc' | 'bookmarks' | 'notes';

interface PendingTarget {
  /** An exact place in the text; wins over `fraction`. */
  at?: number;
  /** A share of the chapter's text (0 … 1), as the progress bar counts. */
  share?: number;
  /** A share of the chapter's pages: 0 its first, 1 its last. */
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
  place: BookLocation;
  page: number;
}

/** What the page on screen holds, as offsets in the chapter's text. */
interface PageView {
  spine: number;
  page: number;
  start: number;
  /** Where the next page starts. */
  end: number;
  length: number;
  /** False when the page shows no text of its own (a picture): `start` is on a later page. */
  exact: boolean;
}

/** Where the table of contents points inside the chapter file on screen. */
interface FileMap {
  spine: number;
  /** By entry: a column, counted from the file's start, or a share of the scroll. */
  pos: Record<number, number>;
  /** Columns the file fills. */
  columns: number;
}

/** A chapter file in its iframe: the one being read, or a neighbour waiting to be. */
interface Frame {
  el: HTMLIFrameElement;
  sheet: HTMLElement;
  cleanup: () => void;
}
/** Chapter files laid out again, by their place in the book. */
type Copies = Map<number, Pick<Frame, 'el' | 'sheet'>>;

/** A chapter file larger than this, bytes, keeps a phone busy for too long to be laid out twice: its pages slide. */
const TWICE_AT_MOST = 300_000;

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
  chapter: string;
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
    if (!record?.blob) throw await whyNotHere(src);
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

/** The app's theme, read from the page, for the reading theme that follows it. */
function readAppLook(): { dark: boolean; colors: AppColors } {
  const root = document.documentElement;
  const css = getComputedStyle(root);
  const token = (name: string) => css.getPropertyValue(name).trim();
  return {
    dark: root.getAttribute('data-theme') === 'dark',
    colors: {
      bg: token('--bg-canvas'),
      fg: token('--ink-primary'),
      muted: token('--ink-muted'),
      accent: token('--icon-accent-ink'),
    },
  };
}

let bookSerial = 0;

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
  phone = false,
  onExit,
  onOpenPageMenu,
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
      pendingRef.current = currentPlaceRef.current();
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
      pendingRef.current = currentPlaceRef.current();
    }
    saveReaderPrefs(next);
    setPrefsState(next);
    onNotify?.('Ajustes de leitura restaurados');
  }, [onNotify]);

  const [appLook, setAppLook] = useState(readAppLook);
  useEffect(() => {
    const obs = new MutationObserver(() =>
      setAppLook((prev) => {
        const next = readAppLook();
        return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
      }),
    );
    // The theme is a data attribute; an accent the reader picked is an inline style.
    obs.observe(document.documentElement, { attributes: true });
    return () => obs.disconnect();
  }, []);
  const palette = useMemo(
    () => resolveReaderPalette(prefs.theme, appLook.dark, appLook.colors),
    [prefs.theme, appLook],
  );

  /* ───────────── The book file ───────────── */
  const [book, setBook] = useState<EpubBook | null>(null);
  const bookRef = useRef<EpubBook | null>(null);
  bookRef.current = book;
  const bookRtlRef = useRef(false);
  bookRtlRef.current = Boolean(book?.rtl);
  const [loadError, setLoadError] = useState<Error | null>(null);
  const [importing, setImporting] = useState(false);
  const resRef = useRef<EpubResources | null>(null);
  /** Tells the frames of one opened file from those of the next. */
  const bookKey = useMemo(() => (book ? ++bookSerial : 0), [book]);
  /** The chapters as the reader knows them; a book without contents counts its files. */
  const chapters = useMemo<BookChapter[]>(() => {
    if (!book) return [];
    const found = bookChapters(book.toc, bookFractions(book).toc);
    if (found.length > 0) return found;
    return book.spine.map((_, i) => ({
      label: `Parte ${i + 1}`,
      spineIndex: i,
      fragment: '',
      fraction: 0,
      tocIndex: -1,
    }));
  }, [book]);

  const isPdf = isPdfBook(data);

  useEffect(() => {
    if (!data.src || isPdf) {
      setBook(null);
      setLoadError(null);
      return;
    }
    let cancelled = false;
    setLoadError(null);
    const stop = openWhenHere(data.src, () => loadBook(data.src).then(
      (opened) => {
        if (!cancelled) {
          resRef.current?.dispose();
          resRef.current = new EpubResources(opened);
          setBook(opened);
          setLoadError(null);
        }
        return true;
      },
      (err: unknown) => {
        if (!cancelled) {
          setBook(null);
          setLoadError(err instanceof Error ? err : new Error('Não foi possível abrir o livro.'));
        }
        return false;
      },
    ));
    return () => {
      cancelled = true;
      stop();
    };
  }, [data.src, isPdf]);

  useEffect(
    () => () => {
      resRef.current?.dispose();
      resRef.current = null;
    },
    [],
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [coverModalOpen, setCoverModalOpen] = useState(false);

  const extractCoverFromEpub = useCallback(async (): Promise<string | null> => {
    if (isPdfBook(dataRef.current) && dataRef.current.src) {
      const blob = await resolveSrcToBlob(dataRef.current.src);
      if (!blob) return null;
      const { pdfCover } = await import('../../lib/pdf');
      const cover = await pdfCover(blob, 600);
      if (!cover) return null;
      const baseName = stripBookExtension(dataRef.current.title || dataRef.current.fileName || 'livro');
      const saved = await saveMediaFile(cover, `capa-${baseName}.webp`, note.id);
      return `media:${saved.id}`;
    }
    const opened = bookRef.current;
    if (!opened?.coverPath) return null;
    const bytes = getEpubFileBytes(opened, opened.coverPath);
    if (!bytes) return null;
    const type = opened.mediaTypes.get(opened.coverPath) ?? 'image/jpeg';
    const baseName = stripBookExtension(dataRef.current.title || dataRef.current.fileName || 'livro');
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
      if (!isBookFile(file)) {
        onNotify?.('Escolha um arquivo .epub ou .pdf');
        return;
      }
      setImporting(true);
      try {
        if (isPdfFile(file)) {
          const { inspectPdfBook } = await import('../../lib/pdf');
          const pdfBlob = new Blob([file], { type: 'application/pdf' });
          const meta = await inspectPdfBook(pdfBlob, 600);
          const before = dataRef.current;
          // The same file sent again (it was missing on this device): everything in it still fits.
          const sameBook =
            Boolean(before.src && meta.fileHash) && isPdfBook(before) && before.fileHash === meta.fileHash;
          const savedMarks = before.marks.length + before.pins.length + before.bookmarks.length;
          const started = before.location.spineIndex > 0 || before.location.fraction > 0;
          if (before.src && !sameBook && (savedMarks > 0 || started)) {
            const what =
              savedMarks > 0
                ? `O progresso e ${savedMarks === 1 ? 'a marcação ou o marcador' : `as ${savedMarks} marcações e marcadores`} deste livro serão apagados.`
                : 'O progresso começa do zero.';
            if (!window.confirm(`Este arquivo é de outro livro ou de outra edição. ${what} Trocar mesmo assim?`)) return;
          }
          const saved = await saveMediaFile(pdfBlob, file.name, note.id);
          let coverSrc = '';
          if (meta.coverBlob) {
            const cover = await saveMediaFile(
              meta.coverBlob,
              `capa-${stripBookExtension(file.name)}.webp`,
              note.id,
            );
            coverSrc = `media:${cover.id}`;
          }
          const src = `media:${saved.id}`;
          const prev = dataRef.current;
          if (sameBook) {
            commit(
              (d) => ({
                ...d,
                format: 'pdf',
                ...(meta.pageCount > 0 ? { pageCount: meta.pageCount } : {}),
                src,
                fileName: file.name,
                fileSize: file.size,
                coverSrc: d.coverSrc || coverSrc,
              }),
              true,
            );
            onNotify?.('Arquivo PDF atualizado: progresso e marcações mantidos');
            return;
          }
          const wasEmpty = !prev.src;
          const fallbackTitle = meta.title || stripBookExtension(file.name);
          const resolvedTitle = wasEmpty && prev.title.trim() ? prev.title.trim() : fallbackTitle;
          const resolvedAuthor = wasEmpty && prev.author.trim() ? prev.author.trim() : meta.author;
          const resolvedCover = coverSrc || (wasEmpty ? prev.coverSrc : '');
          commit(
            () => ({
              ...createDefaultBookData(),
              format: 'pdf',
              ...(meta.pageCount > 0 ? { pageCount: meta.pageCount } : {}),
              src,
              fileName: file.name,
              fileSize: file.size,
              fileHash: meta.fileHash,
              coverSrc: resolvedCover,
              title: resolvedTitle,
              author: resolvedAuthor,
              description: wasEmpty ? prev.description : '',
              publisher: wasEmpty ? prev.publisher : '',
              publishedYear: wasEmpty ? prev.publishedYear : '',
              isbn: wasEmpty ? prev.isbn : '',
            }),
            true,
          );
          const current = note.title.trim();
          if (!current || current === 'Livro' || current === prev.title) {
            onUpdateTitle(resolvedTitle);
          }
          return;
        }

        const opened = await openEpub(file);
        const spineWeights = opened.spine.map((s) => s.size);
        const before = dataRef.current;
        // The same file sent again (it was missing on this device): everything in it still fits.
        const sameBook =
          Boolean(before.src) &&
          !isPdfBook(before) &&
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
          pendingRef.current = prev.location;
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
        onNotify?.(err instanceof Error ? err.message : 'Não foi possível abrir este arquivo.');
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
    const file = Array.from(e.dataTransfer.files).find(isBookFile);
    if (file) void importFile(file);
    else onNotify?.('Solte um arquivo .epub ou .pdf');
  };

  const lastActivityRef = useRef(Date.now());
  const [chromeHidden, setChromeHidden] = useState(false);

  /* ───────────── Read aloud ───────────── */
  const chaptersRef = useRef(chapters);
  chaptersRef.current = chapters;
  const listening = useBookListening({
    book,
    resources: () => resRef.current,
    faces: READER_FACES,
    chapterAt: (spine, share) => {
      const index = chapterAt(chaptersRef.current, { spineIndex: spine, fraction: share });
      return { index, label: chaptersRef.current[index]?.label ?? '' };
    },
    about: async () => ({
      title: dataRef.current.title || note.title || 'Livro',
      author: dataRef.current.author,
      cover: isNativeAndroid() ? await smallCover(dataRef.current.coverSrc) : '',
    }),
    onNotify: (message) => onNotify?.(message),
    // The panel says so, and has where to download one.
    onNoVoice: () => openPanel('listen'),
  });
  const heard = listening.state.line;
  const isListening = listening.state.status !== 'off';
  const isListeningRef = useRef(isListening);
  isListeningRef.current = isListening;
  /** The page goes where the voice goes, until the reader turns away from it. */
  const [following, setFollowing] = useState(true);
  const followingRef = useRef(following);
  followingRef.current = following;
  /** When the voice last scrolled the page. A turn knows who asked for it; a scroll does not. */
  const voiceMovedRef = useRef(-Infinity);
  const movedByVoice = () => Date.now() - voiceMovedRef.current < 1500;
  /** A finger, a key or the wheel: from here on, what scrolls is the reader's doing again. */
  const byHand = useCallback(() => {
    voiceMovedRef.current = -Infinity;
  }, []);
  useEffect(() => {
    if (!isListening) return;
    for (const type of HAND_EVENTS) window.addEventListener(type, byHand, { capture: true, passive: true });
    return () => {
      for (const type of HAND_EVENTS) window.removeEventListener(type, byHand, { capture: true });
    };
  }, [byHand, isListening]);
  /** The reader turned the page: the voice reads on, and the page stays with the reader. */
  const leaveVoice = useCallback(() => {
    if (!isListeningRef.current || !followingRef.current) return;
    followingRef.current = false;
    setFollowing(false);
  }, []);

  /* ───────────── Layout (zero-reflow safe margins) ───────────── */
  const stageRef = useRef<HTMLDivElement>(null);
  const frameWrapRef = useRef<HTMLDivElement>(null);
  /** Sized by the phone's cutout and gesture bar, which the text keeps clear of. */
  const insetsRef = useRef<HTMLSpanElement>(null);
  const [stage, setStage] = useState({ w: 0, h: 0, top: 0, bottom: 0 });
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      // Hidden (another screen is up): there is no page to lay out.
      if (el.clientWidth === 0) return;
      // Layout size: while the page opens, the app's own animation scales what is on screen.
      const next = {
        w: el.clientWidth,
        h: el.clientHeight,
        top: insetsRef.current?.offsetWidth ?? 0,
        bottom: insetsRef.current?.offsetHeight ?? 0,
      };
      setStage((prev) =>
        prev.w === next.w && prev.h === next.h && prev.top === next.top && prev.bottom === next.bottom ? prev : next,
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (insetsRef.current) ro.observe(insetsRef.current);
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
    const evenPad = Math.round(Math.min(64, Math.max(minTopPad, h * 0.075)));
    const topPad = phone ? stage.top + 46 : evenPad;
    // The voice's controls stay with the page: the text makes room for them.
    const bottomPad = (phone ? stage.bottom + 46 : evenPad) + (isListening ? (phone ? 30 : 40) : 0);
    if (isScroll) {
      const width = Math.min(w, READER_WIDTHS[prefs.width] + sidePadFor(w) * 2);
      return { columns: 0, width, height: h, sidePad: sidePadFor(w), topPad, bottomPad };
    }
    const columns = prefs.layout === 'spread' && w >= 960 ? 2 : 1;
    const page = READER_WIDTHS[prefs.width];
    const sidePad = sidePadFor(Math.min(w / columns, page));
    const width = Math.min(w, columns * (page + sidePad * 2));
    return { columns, width: Math.floor(width), height: h, sidePad, topPad, bottomPad };
  }, [stage, phone, prefs.margin, prefs.width, prefs.layout, isScroll, isListening]);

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
  const frameKeyOf = (index: number) => `${bookKey}|${index}|${isScroll ? 's' : 'p'}`;
  const frameKey = frameKeyOf(spineIndex);
  const frameReady = readyKey === frameKey;
  const pendingRef = useRef<PendingTarget | null>(data.location);
  const stickyRef = useRef<PendingTarget | null>(null);
  const pageRef = useRef(0);
  const pageCountRef = useRef(1);
  const spineRef = useRef(spineIndex);
  spineRef.current = spineIndex;
  const geoRef = useRef(geo);
  geoRef.current = geo;

  /** Every chapter file loaded right now, by its place in the book. */
  const framesRef = useRef(new Map<number, Frame>());
  /** Neighbours of the file on screen, ready for a turn into them. */
  const [kept, setKept] = useState<number[]>([]);
  /**
   * Files laid out a second time. A leaf that folds over shows two pages at once, and a frame can only
   * be open on one: the other is the double's, which nobody touches and nobody sees until then.
   */
  const [twice, setTwice] = useState<number[]>([]);
  const doublesRef = useRef<Copies>(new Map());
  /** And a third time in a book open on two pages: what is printed on the back of its leaves. */
  const backsRef = useRef<Copies>(new Map());
  /** Bumped when one of them is there, for it to get all that the page wears by then. */
  const [doubled, setDoubled] = useState(0);
  const foldRef = useRef<FoldHandle>(null);
  /** Every frame this file is open in. */
  const copiesOf = useCallback(
    (index: number) =>
      [framesRef, doublesRef, backsRef].flatMap(({ current }) => {
        const frame = current.get(index);
        const doc = frame?.el.contentDocument;
        return doc?.body ? [{ doc, win: frame?.el.contentWindow ?? null }] : [];
      }),
    [],
  );
  const frameRef = useMemo(
    () => ({
      get current(): HTMLIFrameElement | null {
        return framesRef.current.get(spineRef.current)?.el ?? null;
      },
    }),
    [],
  );
  const frameDoc = useCallback(() => frameRef.current?.contentDocument ?? null, [frameRef]);

  const [jumpHistory, setJumpHistory] = useState<JumpStop[]>([]);
  const sequentialTurnsRef = useRef(0);
  const [fileMap, setFileMap] = useState<FileMap>({ spine: -1, pos: {}, columns: 1 });
  const [view, setView] = useState<PageView | null>(null);
  const viewRef = useRef<PageView | null>(null);
  /** Bumped whenever what is on screen moves, so pins are placed again. */
  const [layoutTick, setLayoutTick] = useState(0);
  const bumpLayout = useCallback(() => setLayoutTick((t) => t + 1), []);
  const bumpLayoutRef = useRef(bumpLayout);
  bumpLayoutRef.current = bumpLayout;
  const [popover, setPopover] = useState<Popover | null>(null);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const popoverRef = useRef(popover);
  popoverRef.current = popover;
  /** The last page was passed: the closing card is up. */
  const [ended, setEnded] = useState(false);
  const endedRef = useRef(ended);
  endedRef.current = ended;

  // Turn animation refs & state
  const chapterEnterRef = useRef<'next' | 'prev' | null>(null);
  const [chapterEnter, setChapterEnter] = useState<'next' | 'prev' | null>(null);
  /** When the finger last let a page go; shared, for the next tap may land on another file. */
  const flickedAtRef = useRef(-Infinity);
  const enterTimerRef = useRef(0);

  // Keep the spine index in range once the book is known.
  useEffect(() => {
    if (book && spineIndex >= book.spine.length) setSpineIndex(Math.max(0, book.spine.length - 1));
  }, [book, spineIndex]);

  /** Share of the chapter scrolled past, when it scrolls. */
  const scrolledShare = useCallback((): number => {
    const se = frameDoc()?.scrollingElement;
    if (!se) return 0;
    const max = se.scrollHeight - se.clientHeight;
    return max > 0 ? Math.min(1, se.scrollTop / max) : 0;
  }, [frameDoc]);

  /** Screenfuls of the chapter scrolled past: the pages of one that scrolls. */
  const scrolledPages = (): number => Math.round((frameDoc()?.scrollingElement?.scrollTop ?? 0) / geo.height);

  /** Which way the text runs on: 1 to the right, -1 to the left. */
  const flowDir = useCallback((): 1 | -1 => {
    const doc = frameDoc();
    if (doc?.body && pageCountRef.current > 1) return pageDirection(doc);
    return bookRtlRef.current ? -1 : 1;
  }, [frameDoc]);
  const flowDirRef = useRef(flowDir);
  flowDirRef.current = flowDir;

  /** Reads which stretch of the text is on screen. */
  const measureView = useCallback((): PageView | null => {
    const doc = frameDoc();
    const se = doc?.scrollingElement;
    if (!doc?.body || !se) return null;
    const text = chapterTextOf(doc);
    const { width, topPad } = geoRef.current;
    const p = pageRef.current;
    let start: number;
    let end: number;
    let exact = true;
    if (isScroll) {
      start = firstOffsetWhere(doc, text, (r) => r.bottom > topPad);
      end = firstOffsetWhere(doc, text, (r) => r.top > se.clientHeight - topPad);
    } else {
      const dir = pageDirection(doc);
      const pageOf = (r: DOMRect) => stepOfRect(r, se.scrollLeft, width, width, dir);
      start = firstOffsetWhere(doc, text, (r) => pageOf(r) >= p);
      end = firstOffsetWhere(doc, text, (r) => pageOf(r) >= p + 1);
      const first = rectAt(doc, text, start);
      exact = first !== null && pageOf(first) === p;
    }
    const next: PageView = { spine: spineRef.current, page: p, start, end, length: text.text.length, exact };
    viewRef.current = next;
    setView(next);
    return next;
  }, [frameDoc, isScroll]);

  /** The place being read, exact to the word where the page has any. */
  const currentPlace = useCallback((): BookLocation => {
    const spine = spineRef.current;
    const seen = viewRef.current;
    const saved = dataRef.current.location;
    if (seen && seen.spine === spine && seen.exact && seen.length > 0 && (isScroll || seen.page === pageRef.current)) {
      // The saved place, while it is still on screen. Moving it to the top of the page at every
      // resize or reopening would walk the reader back a page at a time.
      if (saved.spineIndex === spine && saved.at !== undefined && saved.at >= seen.start && saved.at < seen.end) {
        return saved;
      }
      return { spineIndex: spine, at: seen.start, fraction: seen.start / seen.length };
    }
    return {
      spineIndex: spine,
      fraction: isScroll ? scrolledShare() : fractionForPage(pageRef.current, pageCountRef.current),
    };
  }, [isScroll, scrolledShare]);
  const currentPlaceRef = useRef(currentPlace);
  currentPlaceRef.current = currentPlace;

  const weightsFor = useCallback(
    (b: EpubBook | null) =>
      dataRef.current.spineWeights.length === (b?.spine.length ?? -1)
        ? dataRef.current.spineWeights
        : (b?.spine.map((s) => s.size) ?? []),
    [],
  );

  /** Records where the reader is, and counts forward movement as reading. */
  const lastMoveAtRef = useRef(Date.now());
  const recordLocation = useCallback((said?: BookLocation) => {
    if (!book) return;
    // While a voice reads, the place in the book is the voice's.
    if (isListeningRef.current && !said) return;
    const loc = said ?? currentPlace();
    const prev = dataRef.current.location;
    if (prev.spineIndex === loc.spineIndex && prev.at === loc.at && Math.abs(prev.fraction - loc.fraction) < 1e-4) {
      return;
    }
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
        !said &&
        loc.spineIndex === n - 1 &&
        (isScroll ? scrolledShare() > 0.98 : pageRef.current >= pageCountRef.current - 1);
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
    if (!said) lastActivityRef.current = Date.now();
  }, [book, commit, currentPlace, isScroll, scrolledShare, weightsFor]);
  const recordLocationRef = useRef(recordLocation);
  recordLocationRef.current = recordLocation;

  /** A neighbour laid out and turned to the page a reader coming from here would meet. */
  const neighbourSheet = useCallback((way: 1 | -1): Sheet | null => {
    const sheet = sheetOf(framesRef.current.get(spineRef.current + way));
    if (!sheet) return null;
    const { scroller, dir } = sheet;
    const { width } = geoRef.current;
    const left = way === 1 ? 0 : dir * (countPages(scroller.scrollWidth, width) - 1) * width;
    if (Math.abs(scroller.scrollLeft - left) > 1) scroller.scrollLeft = left;
    return sheet;
  }, []);

  /** The file on screen once more, when it has the same pages there. */
  const sameSheet = useCallback((copies: Copies): Sheet | null => {
    const frame = copies.get(spineRef.current);
    const sheet = sheetOf(frame);
    if (!sheet || frame?.el.contentDocument?.fonts?.status === 'loading') return null;
    return countPages(sheet.scroller.scrollWidth, geoRef.current.width) === pageCountRef.current ? sheet : null;
  }, []);

  /** What is printed on the back of a leaf: the page on the near side of the later of the two openings it lies between. */
  const backSheet = useCallback(
    (way: 1 | -1): Sheet | null => {
      const on = way === 1 ? pageRef.current + 1 : pageRef.current;
      const past = on >= pageCountRef.current;
      const sheet = past ? sheetOf(backsRef.current.get(spineRef.current + 1)) : sameSheet(backsRef.current);
      if (sheet) sheet.scroller.scrollLeft = past ? 0 : sheet.dir * on * geoRef.current.width;
      return sheet;
    },
    [sameSheet],
  );

  /** Where the contents point to inside the file on screen. */
  const mapFile = useCallback(() => {
    const doc = frameDoc();
    const se = doc?.scrollingElement;
    if (!book || !doc?.body || !se) return;
    const { width, columns } = geoRef.current;
    const cols = Math.max(1, columns);
    const dir = pageDirection(doc);
    const span = Math.max(1, se.scrollHeight - se.clientHeight);
    const pos: Record<number, number> = {};
    book.toc.forEach((entry, i) => {
      if (entry.spineIndex !== spineRef.current || !entry.fragment) return;
      const box = boxOfElement(doc.getElementById(entry.fragment) ?? doc.getElementsByName(entry.fragment)[0]);
      if (!box) return;
      pos[i] = isScroll ? (box.top + se.scrollTop) / span : stepOfRect(box, se.scrollLeft, width / cols, width, dir);
    });
    const text = chapterTextOf(doc);
    const last = rectAt(doc, text, text.text.trimEnd().length - 1);
    const filled = last && !isScroll ? stepOfRect(last, se.scrollLeft, width / cols, width, dir) + 1 : 1;
    // Pictures after the last word still count, by the page they are on.
    setFileMap({ spine: spineRef.current, pos, columns: Math.max(filled, (pageCountRef.current - 1) * cols + 1) });
  }, [book, frameDoc, isScroll]);

  const remeasureAfterTurnRef = useRef(false);
  const relayoutAfterTurnRef = useRef<() => void>(() => {});
  const afterTurnRef = useRef({ land: (_way: 1 | -1, _crossed: boolean, _by: TurnedBy) => {}, settle: () => {} });
  afterTurnRef.current = {
    land: (way, crossed, by) => {
      stickyRef.current = null;
      if (by === 'reader') leaveVoice();
      // Pins belong to the page that just left; the next ones come once this one rests.
      if (frameWrapRef.current) frameWrapRef.current.dataset.turned = '1';
      if (!crossed) {
        pageRef.current += way;
        return;
      }
      const from = spineRef.current;
      const scroller = framesRef.current.get(from + way)?.el.contentDocument?.scrollingElement;
      const count = countPages(scroller?.scrollWidth ?? 0, geoRef.current.width);
      pageCountRef.current = count;
      pageRef.current = way === 1 ? 0 : count - 1;
      // At once: the frames trade places and what was sliding must not jump in between.
      flushSync(() => {
        setKept((k) => [...k.filter((i) => i !== from), from]);
        setSpineIndex(from + way);
        setReadyKey(frameKeyOf(from + way));
        setPageCount(count);
        setPage(pageRef.current);
      });
    },
    settle: () => {
      if (frameWrapRef.current) delete frameWrapRef.current.dataset.turned;
      foldRef.current?.hold();
      if (remeasureAfterTurnRef.current) {
        remeasureAfterTurnRef.current = false;
        relayoutAfterTurnRef.current();
        return;
      }
      // At once as well: the pins come back to rest and are placed again in the same frame.
      flushSync(() => {
        setPage(pageRef.current);
        if (fileMap.spine !== spineRef.current) mapFile();
        measureView();
        bumpLayout();
        recordLocationRef.current();
      });
    },
  };
  const turner = useMemo(
    () =>
      new PageTurner({
        sheet: () => sheetOf(framesRef.current.get(spineRef.current)),
        neighbour: neighbourSheet,
        leaf: () => (springsOn() ? (foldRef.current?.lift() ?? null) : null),
        double: () => sameSheet(doublesRef.current),
        page: () => pageRef.current,
        pageCount: () => pageCountRef.current,
        width: () => geoRef.current.width,
        bookDir: () => flowDirRef.current(),
        shift: (px) => frameWrapRef.current?.style.setProperty('--book-shift', `${px}px`),
        landed: (way, crossed, by) => afterTurnRef.current.land(way, crossed, by),
        settled: () => afterTurnRef.current.settle(),
      }),
    [neighbourSheet, sameSheet],
  );

  useEffect(
    () => () => {
      turner.cancel();
      window.clearTimeout(enterTimerRef.current);
    },
    [turner],
  );

  /** Puts a page of this file on screen, without a turn. */
  const showPage = useCallback(
    (p: number) => {
      turner.cancel();
      const clamped = Math.max(0, Math.min(pageCountRef.current - 1, p));
      if (clamped !== pageRef.current) setPopover(null);
      pageRef.current = clamped;
      setPage(clamped);
      const doc = frameDoc();
      const se = doc?.scrollingElement;
      if (doc && se) se.scrollLeft = pageDirection(doc) * clamped * geoRef.current.width;
      bumpLayout();
    },
    [bumpLayout, frameDoc, turner],
  );

  /** The passage a search led to: lit until the search is left. */
  const foundRef = useRef<{ spine: number; start: number; end: number } | null>(null);
  const lightFound = useCallback(() => {
    const spine = spineRef.current;
    const found = foundRef.current?.spine === spine ? foundRef.current : null;
    for (const { doc, win } of copiesOf(spine)) {
      highlight(win, 'pore-search', found && rangeForOffsets(doc, chapterTextOf(doc), found.start, found.end));
    }
  }, [copiesOf]);
  const forgetFound = useCallback(() => {
    foundRef.current = null;
    lightFound();
  }, [lightFound]);
  useEffect(() => {
    if (doubled > 0) lightFound();
  }, [doubled, lightFound]);

  /** Measures the chapter and moves to `keep`, to the pending target or to where it was. */
  const relayout = useCallback(
    (keep?: PendingTarget) => {
      const doc = frameDoc();
      const se = doc?.scrollingElement;
      if (!doc?.body || !se) return;
      const target = keep ?? pendingRef.current;
      pendingRef.current = null;
      const { width, topPad } = geoRef.current;

      if (!isScroll) {
        const count = squarePages(doc, width);
        pageCountRef.current = count;
        setPageCount(count);
      }

      const text = chapterTextOf(doc);
      let rect: DOMRect | null = null;
      if (target?.fragment) {
        rect = boxOfElement(doc.getElementById(target.fragment) ?? doc.getElementsByName(target.fragment)[0]);
      } else if (target?.search) {
        const hit = findInText(text.text, target.search.query, target.search.occurrence + 1)[target.search.occurrence];
        if (hit) {
          foundRef.current = { spine: spineRef.current, start: hit.at, end: hit.at + hit.length };
          lightFound();
          rect = rangeForOffsets(doc, text, hit.at, hit.at + hit.length)?.getClientRects()[0] ?? null;
        }
      } else if (target?.anchor) {
        const { start, end, quote } = target.anchor;
        const at = resolveAnchor(text.text, start, end, quote);
        if (at) rect = rectAt(doc, text, at.start);
      } else if (text.text.length > 0) {
        const last = text.text.trimEnd().length - 1;
        if (target?.at !== undefined) rect = rectAt(doc, text, Math.min(target.at, last));
        else if (target?.share !== undefined) rect = rectAt(doc, text, Math.floor(target.share * last));
      }
      const fraction = target?.fraction ?? target?.share;

      if (isScroll) {
        if (rect) {
          // Kept places sit on the first line already; the rest get some air above them.
          se.scrollTop = target?.at === 0 ? 0 : Math.max(0, rect.top + se.scrollTop - topPad);
        } else if (fraction !== undefined) {
          se.scrollTop = fraction * Math.max(0, se.scrollHeight - se.clientHeight);
        }
        setScrollFrac(scrolledShare());
      } else if (rect) {
        showPage(stepOfRect(rect, se.scrollLeft, width, width, pageDirection(doc)));
      } else {
        showPage(fraction !== undefined ? pageForFraction(fraction, pageCountRef.current) : pageRef.current);
      }

      mapFile();
      if (target?.flash) flashMark(doc, target.flash);
      measureView();
      bumpLayout();
      recordLocation();
    },
    [bumpLayout, frameDoc, isScroll, lightFound, mapFile, measureView, recordLocation, scrolledShare, showPage],
  );
  const relayoutRef = useRef(relayout);
  relayoutRef.current = relayout;

  /** Something in the chapter changed size (a font or a picture arrived). */
  const remeasure = useCallback(() => {
    if (turner.busy) {
      remeasureAfterTurnRef.current = true;
      return;
    }
    // A jump still settling goes to its target again; otherwise the place is kept.
    relayoutRef.current(stickyRef.current ?? currentPlaceRef.current());
  }, [turner]);
  relayoutAfterTurnRef.current = remeasure;

  const pushJumpBack = useCallback(() => {
    const place = currentPlaceRef.current();
    const stop: JumpStop = { place, page: counterRef.current.at(place).page };
    sequentialTurnsRef.current = 0;
    setJumpHistory((prev) => {
      const top = prev[prev.length - 1]?.place;
      if (top && top.spineIndex === place.spineIndex && top.at === place.at && top.fraction === place.fraction) {
        return prev;
      }
      return [...prev.slice(-9), stop];
    });
  }, []);

  /** Goes to a place in the book; loads another chapter file when needed. */
  const goTo = useCallback(
    (index: number, target: PendingTarget, recordJump = false, by: TurnedBy = 'reader') => {
      if (!book) return;
      if (by === 'reader') leaveVoice();
      if (recordJump) pushJumpBack();
      const i = Math.max(0, Math.min(book.spine.length - 1, index));
      turner.cancel();
      setEnded(false);
      pendingRef.current = target;
      stickyRef.current = target;
      window.setTimeout(() => {
        if (stickyRef.current === target) stickyRef.current = null;
      }, 2500);
      if (i === spineRef.current && frameReady) {
        relayout();
      } else {
        setSpineIndex(i);
      }
    },
    [book, frameReady, leaveVoice, pushJumpBack, relayout, turner],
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
  const autoHideOnTurnRef = useRef(autoHideOnTurn);
  autoHideOnTurnRef.current = autoHideOnTurn;

  /** Turns a page the way the reader chose; false when the next one is not laid out here. */
  const turnPage = useCallback(
    (way: 1 | -1, by: TurnedBy = 'reader'): boolean => {
      setPopover((prev) => (prev ? null : prev));
      return turner.turn(way, prefsRef.current.turnAnimation !== 'none', by);
    },
    [turner],
  );

  const next = useCallback(() => {
    if (!book || endedRef.current) return;
    lastActivityRef.current = Date.now();
    autoHideOnTurn();
    const se = frameDoc()?.scrollingElement;
    if (isScroll && se) {
      if (se.scrollTop + se.clientHeight < se.scrollHeight - 4) {
        se.scrollBy({ top: se.clientHeight * 0.9, behavior: 'smooth' });
        return;
      }
    } else if (turnPage(1)) {
      return;
    }
    if (spineRef.current < book.spine.length - 1) {
      chapterEnterRef.current = 'next';
      goTo(spineRef.current + 1, { fraction: 0 }, false);
    } else {
      recordLocation();
      commit((d) => (d.stats.finishedAt ? d : { ...d, stats: { ...d.stats, finishedAt: Date.now() } }));
      setEnded(true);
    }
  }, [autoHideOnTurn, book, commit, frameDoc, goTo, isScroll, recordLocation, turnPage]);

  const prev = useCallback(() => {
    if (!book) return;
    lastActivityRef.current = Date.now();
    if (endedRef.current) {
      setEnded(false);
      return;
    }
    autoHideOnTurn();
    const se = frameDoc()?.scrollingElement;
    if (isScroll && se) {
      if (se.scrollTop > 4) {
        se.scrollBy({ top: -se.clientHeight * 0.9, behavior: 'smooth' });
        return;
      }
    } else if (turnPage(-1)) {
      return;
    }
    if (spineRef.current > 0) {
      chapterEnterRef.current = 'prev';
      goTo(spineRef.current - 1, { fraction: 1 }, false);
    }
  }, [autoHideOnTurn, book, frameDoc, goTo, isScroll, turnPage]);

  /* ───────────── The chapter documents ───────────── */
  /** One chapter file, as its frame loads it. */
  const buildDoc = (index: number): string => {
    if (!book || !resRef.current) return '';
    const starts = chapters.filter((c) => c.spineIndex === index && c.fragment).map((c) => c.fragment);
    const ch = buildChapter(book, resRef.current, index, starts);
    const prevName = index > 0 ? tocLabelFor(book, index - 1) : '';
    const nextName = index < book.spine.length - 1 ? tocLabelFor(book, index + 1) : '';
    const topNav =
      isScroll && index > 0
        ? `<div class="pore-chapter-nav pore-chapter-nav--top"><a href="#" data-pore-prev="1">← ${escHtml(prevName || 'Parte anterior')}</a></div>`
        : '';
    const bottomNav = isScroll
      ? `<div class="pore-chapter-nav">${
          index < book.spine.length - 1
            ? `<a href="#" data-pore-next="1">${escHtml(nextName || 'Próxima parte')} →</a>`
            : '<span class="pore-chapter-nav-end">Fim do livro</span>'
        }</div>`
      : '';
    const font = fontHref(prefs);
    // The reader's stylesheet waits, switched off, until the book's own has been read (noteBookStyling).
    return `<!DOCTYPE html><html${attrsToString(ch.htmlAttrs)}><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}"><style>${ch.bookStyles.replace(/<\/style/gi, '<\\/style')}</style><link id="pore-font" rel="stylesheet" href="${escAttr(font)}"${font ? '' : ' disabled'}><style id="pore-reader-css" media="not all"></style></head><body${attrsToString(ch.bodyAttrs)}>${topNav}${ch.body}${bottomNav}</body></html>`;
  };

  /** Puts the reader's type, colours and spacing on a chapter. */
  const dressChapter = (doc: Document) => {
    const style = doc.getElementById('pore-reader-css') as HTMLStyleElement | null;
    if (style) {
      if (style.media === 'not all') noteBookStyling(doc, READER_FACES);
      style.textContent = readerCssRef.current;
      style.media = 'all';
    }
    const link = doc.getElementById('pore-font') as HTMLLinkElement | null;
    const href = fontHref(prefsRef.current);
    if (link) {
      link.disabled = !href;
      if (href && link.getAttribute('href') !== href) link.setAttribute('href', href);
    }
  };

  // Live style updates: new prefs or a new page size restyle in place and keep the place.
  useEffect(() => {
    const doc = frameDoc();
    if (!frameReady || !doc) return;
    turner.cancel();
    const keep = currentPlace();
    // The neighbours would have to be laid out again too: they come back once this settles.
    setKept((k) => (k.length > 0 ? [] : k));
    setTwice((k) => (k.length > 0 ? [] : k));
    dressChapter(doc);
    relayout(keep);
    // relayout reads the latest refs; running on css changes is the point.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readerCss]);

  // Near the edge of a chapter file, the one past it is laid out ahead of time, so the turn
  // into it is a page like any other. Short files (a dedication, a picture) look one further.
  const reach = pageCount <= 2 ? 2 : 1;
  const wanted = useMemo(() => {
    if (!book || isScroll || !frameReady) return [];
    const list: number[] = [];
    if (page >= pageCount - 4) for (let i = 1; i <= reach; i++) list.push(spineIndex + i);
    if (page <= 2) list.push(spineIndex - 1);
    return list.filter((i) => i >= 0 && i < book.spine.length);
  }, [book, frameReady, isScroll, page, pageCount, reach, spineIndex]);
  useEffect(() => {
    if (wanted.every((i) => kept.includes(i))) return;
    let timer = 0;
    const add = () => {
      if (turner.busy) timer = window.setTimeout(add, 120);
      else setKept((k) => [...new Set([...k.filter((i) => Math.abs(i - spineRef.current) <= 1), ...wanted])]);
    };
    timer = window.setTimeout(add, 220);
    return () => window.clearTimeout(timer);
  }, [kept, turner, wanted]);

  const folds = prefs.turnAnimation === 'curl' && !isScroll && springsOn();
  /** One leaf is folded where nobody sees it, once the book lies open and nothing on it moves. */
  const rehearsedRef = useRef(false);
  useEffect(() => {
    if (!folds || !frameReady || rehearsedRef.current) return;
    const timer = window.setTimeout(() => {
      rehearsedRef.current = true;
      if (!turner.busy) foldRef.current?.rehearse();
    }, 600);
    return () => window.clearTimeout(timer);
  }, [folds, frameReady, turner]);

  // For leaves to fold over, each file is laid out twice, once the page has come to rest: the next
  // one too when it is near, for its first leaf may be turned as soon as one gets there.
  const isSpread = !isScroll && geo.columns === 2;
  const wantedTwice = useMemo(() => {
    if (!book || !folds || !frameReady) return [];
    const list = pageCount > 1 || isSpread ? [spineIndex] : [];
    if (page >= pageCount - 3) list.push(spineIndex + 1);
    if (page <= 2) list.push(spineIndex - 1);
    return list.filter((i) => (i === spineIndex || kept.includes(i)) && book.spine[i]?.size <= TWICE_AT_MOST);
  }, [book, folds, frameReady, isSpread, kept, page, pageCount, spineIndex]);
  useEffect(() => {
    if (wantedTwice.every((i) => twice.includes(i))) return;
    let timer = 0;
    const add = () => {
      if (turner.busy) timer = window.setTimeout(add, 120);
      else setTwice((k) => [...new Set([...k.filter((i) => Math.abs(i - spineRef.current) <= 1), ...wantedTwice])]);
    };
    timer = window.setTimeout(add, 420);
    return () => window.clearTimeout(timer);
  }, [turner, twice, wantedTwice]);

  // In the order of the book: React then never moves a frame, which would reload it.
  const mounted = useMemo(
    () =>
      [...new Set([spineIndex, ...(isScroll ? [] : kept)])]
        .filter((i) => Math.abs(i - spineIndex) <= 2)
        .sort((a, b) => a - b),
    [isScroll, kept, spineIndex],
  );
  const mountedTwice = folds ? mounted.filter((i) => twice.includes(i)) : [];

  /* ───────────── Following the voice ───────────── */
  const word = listening.state.word;
  /** What the page should show: the word being said, or where its line begins. */
  const voiceAt = word ? word[0] : (heard?.start ?? 0);

  /** The voice is on the page on screen. */
  const together =
    view !== null && heard !== null && view.spine === heard.spine && voiceAt >= view.start && voiceAt < view.end;

  const handRestsRef = useRef(0);
  useEffect(() => () => window.clearTimeout(handRestsRef.current), []);
  /** Brings the voice's place on screen, as a turn when it is just the next page. */
  const followVoice = useCallback(() => {
    window.clearTimeout(handRestsRef.current);
    const line = listening.stateRef.current.line;
    // The reader is elsewhere, or busy with a passage of this page.
    if (!line || !followingRef.current || popover || lightbox || document.hidden || turner.busy) return;
    const at = listening.stateRef.current.word?.[0] ?? line.start;
    const move = (go: () => void) => {
      voiceMovedRef.current = Date.now();
      go();
    };
    const doc = frameDoc();
    const se = doc?.scrollingElement;
    if (line.spine !== spineRef.current) {
      const nextFile = line.spine === spineRef.current + 1 && pageRef.current >= pageCountRef.current - 1;
      move(() => {
        if (!nextFile || isScroll || !turnPage(1, 'voice')) goToRef.current(line.spine, { at }, false, 'voice');
      });
      return;
    }
    if (!frameReady || !doc?.body || !se) return;
    const rect = rectAt(doc, chapterTextOf(doc), at);
    if (!rect) return;
    if (isScroll) {
      // A hand on the page goes first. Not every voice tells its words: this looks again by itself.
      const wait = lastActivityRef.current + 1500 - Date.now();
      if (wait > 0) {
        handRestsRef.current = window.setTimeout(() => followVoiceRef.current(), wait);
        return;
      }
      const { topPad, bottomPad = topPad } = geoRef.current;
      if (rect.top >= topPad && rect.bottom <= se.clientHeight - bottomPad - 24) return;
      move(() => se.scrollTo({ top: Math.max(0, se.scrollTop + rect.top - se.clientHeight * 0.22), behavior: 'smooth' }));
      return;
    }
    const { width } = geoRef.current;
    const target = Math.min(pageCountRef.current - 1, stepOfRect(rect, se.scrollLeft, width, width, pageDirection(doc)));
    if (target === pageRef.current) return;
    move(() => {
      if (target !== pageRef.current + 1 || !turnPage(1, 'voice')) goToRef.current(line.spine, { at }, false, 'voice');
    });
  }, [frameDoc, frameReady, isScroll, lightbox, listening.stateRef, popover, turnPage, turner]);

  const followVoiceRef = useRef(followVoice);
  followVoiceRef.current = followVoice;

  // The voice went on, and so does the page. It may have gone on while a page was turning:
  // every page that comes to rest (`view`) looks again.
  useEffect(() => {
    followVoiceRef.current();
  }, [heard, voiceAt, view, following, popover, lightbox]);

  // On one page again, whether the reader came back or the voice caught up: they go on together.
  useEffect(() => {
    if (together) setFollowing(true);
  }, [together, view]);

  // A turn says whose it is when it lands (see `land`); of a scroll only where it ends is known.
  useEffect(() => {
    if (isScroll && view && listening.stateRef.current.line && !together && !movedByVoice()) setFollowing(false);
    // The voice going on by itself is no scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  const heardSpine = heard?.spine;
  const heardStart = heard?.start;
  useEffect(() => {
    const line = listening.stateRef.current.line;
    if (!line) return;
    recordLocationRef.current({
      spineIndex: line.spine,
      at: line.start,
      fraction: line.start / Math.max(1, line.length),
    });
  }, [heardSpine, heardStart, listening.stateRef]);

  // Back from another app or a dark screen: to where the voice got meanwhile.
  useEffect(() => {
    if (!isListening) return;
    const onShow = () => {
      if (!document.hidden) followVoiceRef.current();
    };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [isListening]);

  // The sentence being said, and in it the word.
  useEffect(() => {
    const here = frameReady && heard?.spine === spineIndex ? heard : null;
    for (const { doc, win } of copiesOf(spineIndex)) {
      const light = (name: string, start?: number, end?: number) =>
        highlight(win, name, start === undefined || end === undefined ? null : rangeForOffsets(doc, chapterTextOf(doc), start, end));
      light('pore-voice', here?.start, here?.end);
      light('pore-voice-word', here && word ? word[0] : undefined, word?.[1]);
    }
    // Marks drawn on the page split its text, and a new layout may bring a new frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heard, word, frameReady, frameKey, spineIndex, data.marks, doubled]);

  // The voice got to the end of the book, and so did whoever listened.
  const quiet = listening.state.quiet;
  useEffect(() => {
    if (quiet !== 'finished') return;
    commit((d) => (d.stats.finishedAt ? d : { ...d, stats: { ...d.stats, finishedAt: Date.now() } }));
    setEnded(true);
  }, [commit, quiet]);

  /** Reads from the page on screen, taking up where the voice left it when that is here. */
  const listenHere = useCallback(() => {
    turner.arrive();
    const seen = viewRef.current;
    const saved = dataRef.current.location;
    const spine = spineRef.current;
    const inView =
      seen?.spine === spine && saved.spineIndex === spine && saved.at !== undefined && saved.at >= seen.start && saved.at < seen.end;
    setFollowing(true);
    // The page is what counts now; the capsule stays. A bar with the focus in it would stay too.
    if (phone) {
      (document.activeElement as HTMLElement | null)?.blur();
      setChromeHidden(true);
    }
    void listening.start(spine, inView ? (saved.at ?? 0) : seen?.spine === spine ? seen.start : 0);
  }, [listening, phone, turner]);
  const toggleListening = useCallback(() => {
    if (listening.stateRef.current.status === 'off') listenHere();
    else listening.toggle();
  }, [listenHere, listening]);
  const toggleListeningRef = useRef(toggleListening);
  toggleListeningRef.current = toggleListening;

  /* ───────────── Which chapter this is ───────────── */
  const spineCount = book?.spine.length ?? data.spineWeights.length;
  const weights = useMemo(
    () => (book ? weightsFor(book) : data.spineWeights),
    [book, data.spineWeights, weightsFor],
  );
  const counter = useMemo(() => {
    const at = book ? bookFractions(book).pages : [];
    return pageCounter(
      weights,
      spineCount,
      (book?.pages ?? []).map((p, i) => ({ number: p.number, spineIndex: p.spineIndex, fraction: at[i] ?? 0 })),
    );
  }, [book, spineCount, weights]);
  const counterRef = useRef(counter);
  counterRef.current = counter;

  const columnsShown = isScroll ? 1 : Math.max(1, geo.columns);
  const fileColumns = fileMap.spine === spineIndex ? fileMap.columns : pageCount * columnsShown;
  /** The last column on screen (or how far the chapter scrolled): what starts in it is being read. */
  const here = isScroll
    ? scrollFrac + 0.02
    : Math.max(page * columnsShown, Math.min(page * columnsShown + columnsShown - 1, fileColumns - 1));
  const tocFractionsHere = useMemo(() => (book ? bookFractions(book).toc : []), [book]);
  /** Where an entry of the contents starts in this file: a column, or a share of the scroll. */
  const startOf = useCallback(
    (tocIndex: number, fragment: string): number => {
      if (!fragment) return 0;
      const measured = fileMap.spine === spineIndex ? fileMap.pos[tocIndex] : undefined;
      if (measured !== undefined) return measured;
      const share = tocFractionsHere[tocIndex] ?? 0;
      return isScroll ? share : Math.floor(share * fileColumns);
    },
    [fileColumns, fileMap, isScroll, spineIndex, tocFractionsHere],
  );
  const chapterSpan = useMemo(() => {
    const inFile: number[] = [];
    let before = -1;
    chapters.forEach((c, i) => {
      if (c.spineIndex === spineIndex) inFile.push(i);
      else if (c.spineIndex < spineIndex) before = i;
    });
    const starts = inFile.map((i) => startOf(chapters[i].tocIndex, chapters[i].fragment));
    const span = chapterPages(starts, here, isScroll ? 1 : fileColumns);
    return { chapter: span.index >= 0 ? inFile[span.index] : before, start: span.start, end: span.end };
  }, [chapters, fileColumns, here, isScroll, spineIndex, startOf]);
  const currentChapter = chapterSpan.chapter;
  const chapterLabel = chapters[currentChapter]?.label ?? '';
  const chapterLabelRef = useRef(chapterLabel);
  chapterLabelRef.current = chapterLabel;

  /** To the start of the chapter before or after this one, by the contents and not by files. */
  const stepChapter = (way: 1 | -1) => {
    if (!book) return;
    // Back from the middle of a chapter goes to its own start first, like a music player.
    const inside = isScroll ? scrollFrac > chapterSpan.start + 0.03 : page * columnsShown > chapterSpan.start;
    const target = chapters[way === -1 && inside ? currentChapter : currentChapter + way];
    if (target) goTo(target.spineIndex, target.fragment ? { fragment: target.fragment } : { fraction: 0 }, true);
    else if (way === -1) goTo(0, { fraction: 0 }, true);
  };
  const stepChapterRef = useRef(stepChapter);
  stepChapterRef.current = stepChapter;

  /* ───────────── Panels & Chrome state ───────────── */
  const [panel, setPanel] = useState<Panel>(null);
  const panelRef = useRef<Panel>(panel);
  panelRef.current = panel;
  const [contentsTab, setContentsTab] = useState<ContentsTab>('toc');
  const [chromePeek, setChromePeek] = useState(false);
  const [rulerY, setRulerY] = useState<number | null>(null);
  const isScrollRef = useRef(isScroll);
  isScrollRef.current = isScroll;
  const measureViewRef = useRef(measureView);
  measureViewRef.current = measureView;
  const handlersRef = useRef({ next, prev });
  handlersRef.current = { next, prev };

  const [scrub, setScrub] = useState<number | null>(null);
  const scrubRef = useRef(scrub);
  scrubRef.current = scrub;

  const searchInputRef = useRef<HTMLInputElement>(null);

  const openPanel = useCallback((p: Panel) => {
    setPanel(p);
    setHitStepper(false);
    if (p !== null) {
      setChromeHidden(false);
      setChromePeek(false);
    } else {
      forgetFound();
    }
  }, [forgetFound]);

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

  /** The stretch of text on screen, once measured. */
  const viewNow = view && view.spine === spineIndex && (isScroll || view.page === page) ? view : null;

  // Bookmarks on the page being shown.
  const pageBookmark = useMemo(() => {
    if (!book) return null;
    return (
      data.bookmarks.find((b) => {
        if (b.spineIndex !== spineIndex) return false;
        if (b.at !== undefined && viewNow) return b.at >= viewNow.start && b.at < viewNow.end;
        if (isScroll) return Math.abs(b.fraction - scrollFrac) < 0.04;
        return pageForFraction(b.fraction, pageCount) === page;
      }) ?? null
    );
  }, [book, data.bookmarks, spineIndex, isScroll, scrollFrac, pageCount, page, viewNow]);

  const toggleBookmark = useCallback(() => {
    if (!book || !canSaveProgress) return;
    if (pageBookmark) {
      commit((d) => ({ ...d, bookmarks: d.bookmarks.filter((b) => b.id !== pageBookmark.id) }));
      return;
    }
    const doc = frameDoc();
    const seen = measureView();
    const place = currentPlace();
    const bm: BookBookmark = {
      id: `bm_${Date.now().toString(36)}`,
      ...place,
      label: doc && seen?.exact ? wordsFrom(chapterTextOf(doc), seen.start) : '',
      chapter: chapterLabelRef.current,
      createdAt: Date.now(),
    };
    commit((d) => ({
      ...d,
      bookmarks: [...d.bookmarks, bm].sort(
        (a, b) => a.spineIndex - b.spineIndex || a.fraction - b.fraction,
      ),
    }));
  }, [book, canSaveProgress, commit, currentPlace, frameDoc, measureView, pageBookmark]);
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
      const rtl = flowDirRef.current() === -1;

      if (e.shiftKey && (key === 'ArrowRight' || key === 'ArrowLeft')) {
        e.preventDefault();
        stepChapterRef.current((key === 'ArrowRight') === rtl ? -1 : 1);
        return;
      }

      if (key === 'MediaPlayPause' || key === 'l' || key === 'L' || (key === ' ' && isListeningRef.current)) {
        e.preventDefault();
        toggleListeningRef.current();
      } else if (key === 'ArrowRight') {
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
        stepChapterRef.current(1);
      } else if (key === '[') {
        e.preventDefault();
        stepChapterRef.current(-1);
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
        setEnded(false);
      }
    },
    [openPanel, setPrefs, togglePanel],
  );

  const handleKeyRef = useRef(handleKey);
  handleKeyRef.current = handleKey;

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

  const paintedRef = useRef(new WeakMap<Document, string>());
  /** Draws the marks of a chapter file, unless it already wears them. */
  const paintChapter = useCallback((doc: Document, index: number) => {
    const marks = dataRef.current.marks.filter((m) => m.spineIndex === index);
    const key = marksKey(marks);
    if ((paintedRef.current.get(doc) ?? '') === key) return;
    paintMarks(doc, marks);
    paintedRef.current.set(doc, key);
    // Marks split the text nodes the offsets were counted on.
    forgetText(doc);
  }, []);

  /** The file on screen is loaded: find the place in it and show it. */
  const openChapter = () => {
    relayoutRef.current();
    setReadyKey(frameKeyOf(spineRef.current));
    const dir = chapterEnterRef.current;
    chapterEnterRef.current = null;
    if (dir && motionMode() !== 'off' && prefsRef.current.turnAnimation !== 'none') {
      window.clearTimeout(enterTimerRef.current);
      setChapterEnter(dir);
      enterTimerRef.current = window.setTimeout(() => setChapterEnter(null), 260);
    }
  };

  // Jumping to a file that was waiting next door: no load is coming, so open it here.
  useLayoutEffect(() => {
    if (!frameReady && framesRef.current.has(spineIndex)) openChapter();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frameKey]);

  const onFrameLoad = (index: number, frame: HTMLIFrameElement, sheet: HTMLElement) => {
    const doc = frame.contentDocument;
    const win = frame.contentWindow;
    if (!doc?.body || !win) return;
    const isCurrent = () => spineRef.current === index;
    dressChapter(doc);

    // Marks first, so the page opens with them drawn and measures them.
    paintChapter(doc, index);

    let pointerDown = false;
    let hadPopover = false;
    let hadPanel = false;
    let hadSelection = false;
    let selTimer = 0;

    for (const type of HAND_EVENTS) doc.addEventListener(type, byHand, { capture: true, passive: true });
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
      // With a leaf in the air this is the page under it, and what was touched is not what is seen.
      if (frameWrapRef.current?.dataset.fold !== undefined) {
        e.preventDefault();
        tapPage(e.clientX, e.clientY);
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
          if (isSafeLinkUrl(ext)) {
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
        // A full-page picture is a page: its edges turn it and its middle calls the bars.
        const isPage = doc.body.classList.contains('pore-picture');
        const width = geoRef.current.width;
        const onEdge = !isScrollRef.current && (e.clientX < width * 0.25 || e.clientX > width * 0.75);
        if (src && box.width > 48 && box.height > 48 && !isPage && !(onEdge && box.width > width * 0.6)) {
          setLightbox(src);
          return;
        }
      }
      if (String(win.getSelection() ?? '').trim()) return;
      tapPage(e.clientX, e.clientY);
    });

    doc.addEventListener('keydown', (e) => {
      const k = e.key;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (k === '+' || k === '=' || k === '-')) {
        handleKeyRef.current(e);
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
      handleKeyRef.current(e);
    });

    /** A tap on the page: its sides turn it, its middle calls the bars or sends them away. */
    function tapPage(clientX: number, clientY: number): void {
      // Where on the page, not in the frame: a quick tap may land while the page is still sliding in.
      const slid = frame.getBoundingClientRect().left - (frameWrapRef.current?.getBoundingClientRect().left ?? 0);
      const x = (clientX + slid) / Math.max(1, geoRef.current.width);
      if (isScrollRef.current || (x >= 0.25 && x <= 0.75)) {
        setChromeHidden((h) => !h);
        setChromePeek(false);
        return;
      }
      foldRef.current?.hold(clientY);
      if (x > 0.75 === (flowDirRef.current() === 1)) handlersRef.current.next();
      else handlersRef.current.prev();
    }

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
        // Down is always onwards; sideways follows the way the book reads.
        const dominant = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX * flowDirRef.current() : e.deltaY;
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
        const forward = wheelAccum > 0;
        wheelAccum = 0;
        wheelLockedUntil = now + 360;
        if (forward) handlersRef.current.next();
        else handlersRef.current.prev();
      },
      { passive: false },
    );

    // The page goes with the finger. Positions are taken from the screen: the frame itself
    // slides when a turn crosses into another chapter file.
    const meter = new SpeedMeter();
    let touch: { x: number; y: number; grip: number; state: 'waiting' | 'dragging' | 'ignored'; at: number } | null = null;
    const selecting = () => Boolean(String(win.getSelection() ?? '').trim());
    doc.addEventListener(
      'touchstart',
      (e) => {
        lastActivityRef.current = Date.now();
        const t = e.touches[0];
        if (touch?.state === 'dragging') turner.release(0, 0);
        const off = isScrollRef.current || e.touches.length !== 1 || !t || selecting();
        touch = off ? null : { x: t.screenX, y: t.screenY, grip: 0, state: 'waiting', at: e.timeStamp };
      },
      { passive: true },
    );
    doc.addEventListener(
      'touchmove',
      (e) => {
        const t = e.touches[0];
        if (!touch || !t || touch.state === 'ignored') return;
        if (touch.state === 'waiting') {
          const dx = t.screenX - touch.x;
          const dy = t.screenY - touch.y;
          // A long press that grew into a selection is moving its handle, not the page.
          if (selecting() || (Math.abs(dy) > 16 && Math.abs(dy) > Math.abs(dx))) {
            touch.state = 'ignored';
            return;
          }
          if (Math.abs(dx) <= PAGE_LOCK || Math.abs(dx) <= Math.abs(dy) * 1.2) return;
          touch.state = 'dragging';
          setPopover((prev) => (prev ? null : prev));
          turner.grab();
          touch.grip = turner.grip;
          // Caught on its way, the page is where the reader puts it, whoever turned it.
          if (touch.grip !== 0) leaveVoice();
          // A busy phone may tell of a whole flick in this one move: all of it counts.
          meter.reset(touch.at, touch.x);
          touch.x += Math.sign(dx) * PAGE_LOCK;
        }
        meter.add(e.timeStamp, t.screenX);
        // With turns set to "none" the page only answers when the finger lifts.
        if (prefsRef.current.turnAnimation === 'none') return;
        foldRef.current?.hold(t.clientY, touch.y - t.screenY);
        turner.drag(touch.grip - (t.screenX - touch.x) * flowDirRef.current());
      },
      { passive: true },
    );
    doc.addEventListener('touchend', (e) => {
      const held = touch;
      touch = null;
      // While it takes a flick to be still going the browser takes a tap for "stop the scroll"
      // and sends no click: a reader leafing quickly would lose that page. How long that is goes
      // by the flick and the phone, over a second as a rule. Longer does no harm: the click sent
      // here is answered like any other, and the browser's own does not come on top of it.
      const end = e.changedTouches[0];
      if (
        held?.state === 'waiting' &&
        end &&
        performance.now() - flickedAtRef.current < FLICK_LASTS &&
        e.timeStamp - held.at < 300 &&
        !(e.target as Element | null)?.closest?.(`a, img, image, [${MARK_ATTR}]`)
      ) {
        e.preventDefault();
        e.target?.dispatchEvent(
          new MouseEvent('click', { bubbles: true, cancelable: true, clientX: end.clientX, clientY: end.clientY }),
        );
        return;
      }
      if (held?.state !== 'dragging') return;
      flickedAtRef.current = performance.now();
      const dir = flowDirRef.current();
      const moved = -((e.changedTouches[0]?.screenX ?? held.x) - held.x) * dir;
      const speed = -meter.speed(e.timeStamp) * dir;
      if (prefsRef.current.turnAnimation === 'none') {
        turner.release(0, 0);
        if (moved > 40) handlersRef.current.next();
        else if (moved < -40) handlersRef.current.prev();
        return;
      }
      const { turned, wanted: past } = turner.release(moved, speed);
      if (turned !== 0) autoHideOnTurnRef.current();
      // Nothing laid out that way: the book ends there, or its next file is still loading.
      else if (past > 0) handlersRef.current.next();
      else if (past < 0) handlersRef.current.prev();
    });
    doc.addEventListener('touchcancel', () => {
      if (touch?.state === 'dragging') turner.release(0, 0);
      touch = null;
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
      if (!isCurrent()) return;
      if (!isScrollRef.current) {
        // Selecting past the edge or finding text makes the browser scroll the pages by itself.
        if (turner.busy) return;
        const se = doc.scrollingElement;
        const want = pageDirection(doc) * pageRef.current * geoRef.current.width;
        if (se && Math.abs(se.scrollLeft - want) > 1) se.scrollLeft = want;
        return;
      }
      cancelAnimationFrame(tickRaf);
      tickRaf = requestAnimationFrame(() => bumpLayoutRef.current());
      const open = popoverRef.current?.kind;
      if (open === 'select' || open === 'mark' || open === 'stickers' || open === 'footnote') {
        setPopover(null);
      }
      // Following the voice does not keep the phone awake; reading along by hand does.
      if (!movedByVoice()) lastActivityRef.current = Date.now();
      setScrollFrac(scrolledShare());
      window.clearTimeout(scrollTimer);
      scrollTimer = window.setTimeout(() => {
        stickyRef.current = null;
        measureViewRef.current();
        recordLocationRef.current();
      }, 400);
    });

    const grown = () => {
      if (framesRef.current.get(index)?.el !== frame) return;
      if (isCurrent()) relayoutAfterTurnRef.current();
      else if (!isScrollRef.current) squarePages(doc, geoRef.current.width);
    };
    for (const img of Array.from(doc.images)) {
      if (!img.complete) img.addEventListener('load', grown, { once: true });
    }
    // Faces are only fetched once the text using them is laid out, which is after this.
    doc.fonts?.addEventListener('loadingdone', grown);

    const cleanup = () => {
      window.clearTimeout(selTimer);
      window.clearTimeout(scrollTimer);
      cancelAnimationFrame(raf);
      cancelAnimationFrame(tickRaf);
      doc.fonts?.removeEventListener('loadingdone', grown);
    };
    framesRef.current.get(index)?.cleanup();
    framesRef.current.set(index, { el: frame, sheet, cleanup });
    if (isCurrent()) openChapter();
    else if (!isScrollRef.current) squarePages(doc, geoRef.current.width);
  };
  /** The second time a file is laid out: it only has to look like the first. */
  const onCopyLoad = (copies: Copies, index: number, frame: HTMLIFrameElement, sheet: HTMLElement) => {
    const doc = frame.contentDocument;
    if (!doc?.body) return;
    dressChapter(doc);
    paintChapter(doc, index);
    copies.set(index, { el: frame, sheet });
    const square = () => {
      if (copies.get(index)?.el === frame) squarePages(doc, geoRef.current.width);
    };
    square();
    for (const img of Array.from(doc.images)) {
      if (!img.complete) img.addEventListener('load', square, { once: true });
    }
    doc.fonts?.addEventListener('loadingdone', square);
    setDoubled((n) => n + 1);
  };
  const frameJobsRef = useRef({ buildDoc, onFrameLoad, onCopyLoad });
  frameJobsRef.current = { buildDoc, onFrameLoad, onCopyLoad };
  const frameHost = useMemo<FrameHost>(
    () => ({
      build: (index) => frameJobsRef.current.buildDoc(index),
      load: (index, frame, sheet) => frameJobsRef.current.onFrameLoad(index, frame, sheet),
      gone: (index, frame) => {
        const known = framesRef.current.get(index);
        if (!known || known.el !== frame) return;
        known.cleanup();
        framesRef.current.delete(index);
      },
    }),
    [],
  );
  const [doubleHost, backHost] = useMemo(
    () =>
      [doublesRef.current, backsRef.current].map(
        (copies): FrameHost => ({
          build: (index) => frameJobsRef.current.buildDoc(index),
          load: (index, frame, sheet) => frameJobsRef.current.onCopyLoad(copies, index, frame, sheet),
          gone: (index, frame) => {
            if (copies.get(index)?.el === frame) copies.delete(index);
          },
        }),
      ),
    [],
  );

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
    let tickedAt = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      const active = document.visibilityState === 'visible' && now - lastActivityRef.current < IDLE_AFTER_MS;
      if (listening.stateRef.current.status === 'playing') {
        // With the screen off the page's clock ticks once a minute, if that.
        pendingSecondsRef.current += Math.min(120, (now - tickedAt) / 1000);
      } else if (active) {
        pendingSecondsRef.current += TICK_MS / 1000;
      }
      tickedAt = now;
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
  }, [book, commit, flushSave, listening.stateRef]);

  // Android's back closes one surface per press, newest first. The panel, the card and
  // the picture each get a layer, so a picture opened over a panel closes on its own.
  // (Escape still clears all three at once.)
  useBackLayer(panel !== null, () => openPanel(null));
  useBackLayer(popover !== null, () => setPopover(null));
  useBackLayer(lightbox !== null, () => setLightbox(null));
  useBackLayer(ended, () => setEnded(false));

  // The phone stays awake while pages are being turned, and its status bar steps aside.
  const fullScreen = phone && readsFullScreen();
  useEffect(() => {
    if (!book) return;
    return holdReadingScreen({ fullScreen, lastActivity: () => lastActivityRef.current });
  }, [book, fullScreen]);

  // What the system draws around a phone's screen takes the colour of the page, and gives it back.
  useEffect(() => {
    syncWindowFrame();
    return syncWindowFrame;
  }, [book, phone, palette.bg]);

  // On a phone the bars show where things are when the book opens, then leave by themselves.
  const introRef = useRef(phone);
  const keepBars = () => {
    introRef.current = false;
  };
  useEffect(() => {
    if (!frameReady || !introRef.current) return;
    const timer = window.setTimeout(() => {
      if (introRef.current && !panelRef.current && !popoverRef.current) setChromeHidden(true);
      introRef.current = false;
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [frameReady]);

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
  }, [frameRef]);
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
    const collected = chapterTextOf(doc);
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

  const clearFrameSelection = useCallback(() => { frameDoc()?.getSelection()?.removeAllRanges(); }, [frameDoc]);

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
    const text = chapterTextOf(doc).text;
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
    if (md && writeReadingNote(md, !phone)) onNotify?.('Trecho enviado ao fichamento');
    setPopover(null);
  };

  const sendAllAnnotationsToNotes = () => {
    const lines = annotationsToMarkdown(data.marks, data.pins);
    if (lines.length === 0) return;
    if (writeReadingNote(lines.join('\n').trimEnd(), !phone)) {
      onNotify?.('Marcações enviadas ao fichamento');
    }
  };

  const makeFlashcard = (start: number, end: number, chapter: string, quote = '') => {
    const doc = frameDoc();
    if (!doc?.body) return;
    const text = chapterTextOf(doc).text;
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
  const paintKey = marksKey(marksHere);
  useEffect(() => {
    if (frameReady) for (const { doc } of copiesOf(spineIndex)) paintChapter(doc, spineIndex);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paintKey, frameReady, frameKey, doubled]);

  const pinsHere = useMemo(() => data.pins.filter((p) => p.spineIndex === spineIndex), [data.pins, spineIndex]);
  const [pinBoxes, setPinBoxes] = useState<PinBox[]>([]);
  useLayoutEffect(() => {
    const doc = frameDoc();
    if (!frameReady || !doc?.body || pinsHere.length === 0) {
      setPinBoxes((prev) => (prev.length ? [] : prev));
      return;
    }
    const collected = chapterTextOf(doc);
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
  }, [pinsHere, frameReady, layoutTick, isScroll, geo, frameDoc, frameRef]);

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
  const [hitStepper, setHitStepper] = useState(false);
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
        forgetFound();
        return;
      }
      setSearching(true);
      const found: SearchHit[] = [];
      for (let i = 0; i < book.spine.length && found.length < 300; i++) {
        let text = textCacheRef.current.get(i);
        if (text === undefined) {
          text = chapterText(book, i);
          textCacheRef.current.set(i, text);
        }
        const matches = findInText(text, q, 300 - found.length);
        for (const [occurrence, { at, length }] of matches.entries()) {
          const chapter = chapterAt(chapters, { spineIndex: i, fraction: at / text.length });
          found.push({
            spineIndex: i,
            occurrence,
            chapter: chapters[chapter]?.label ?? `Parte ${i + 1}`,
            before: text.slice(Math.max(0, at - 50), at).replace(/\s+/g, ' ').trimStart(),
            match: text.slice(at, at + length),
            after: text.slice(at + length, at + length + 70).replace(/\s+/g, ' '),
          });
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
    [book, chapters, forgetFound, query],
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
      // On a phone the list would cover what was just found: it leaves a small stepper in its place.
      if (phone) {
        setPanel(null);
        setHitStepper(true);
        setChromeHidden(true);
      }
    },
    [goTo, hits, phone, query],
  );
  const closeHitStepper = () => {
    setHitStepper(false);
    forgetFound();
  };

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
    [clearFrameSelection, openPanel, runSearch],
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
  const measured = viewNow && viewNow.exact && viewNow.length > 0 ? viewNow : null;
  // Pages are named by where they start, like in a printed book; progress counts to where they end.
  const viewStart: BookLocation = !frameReady
    ? data.location
    : {
        spineIndex,
        fraction: measured ? measured.start / measured.length : isScroll ? scrollFrac : page / Math.max(1, pageCount),
      };
  const viewEnd: BookLocation = !frameReady
    ? data.location
    : {
        spineIndex,
        fraction:
          !isScroll && page >= pageCount - 1
            ? 1
            : measured
              ? measured.end / measured.length
              : isScroll
                ? scrollFrac
                : (page + 1) / Math.max(1, pageCount),
      };
  const progress = spineCount > 0 ? bookProgress(weights, spineCount, viewEnd) : 0;
  const pct = Math.round(progress * 100);
  const totalWeight = locationToWeight(weights, spineCount, { spineIndex: spineCount - 1, fraction: 1 }).total;
  const secondsLeftBook = estimateSecondsLeft(data.stats, totalWeight * (1 - progress));
  const nextChapter = chapters[currentChapter + 1];
  const chapterEnd = nextChapter ? bookProgress(weights, spineCount, nextChapter) : 1;
  const secondsLeftChapter = estimateSecondsLeft(data.stats, totalWeight * Math.max(0, chapterEnd - progress));
  const bookPageInfo = counter.at(progress > 0.9995 ? { spineIndex: spineCount - 1, fraction: 1 } : viewStart);
  const chapterStatus = isScroll
    ? `${Math.round(scrollFrac * 100)}% do capítulo`
    : chapterPageLabel(
        page * columnsShown - chapterSpan.start + 1,
        here - chapterSpan.start + 1,
        chapterSpan.end - chapterSpan.start,
      );

  const tocEntries = useMemo(
    () =>
      book
        ? tocProgressEntries(book.toc, weights, spineCount, bookFractions(book).toc, (at) => counter.at(at).page)
        : [],
    [book, counter, weights, spineCount],
  );
  const [tocQuery, setTocQuery] = useState('');
  const currentTocIndex = useMemo(() => {
    if (!book) return -1;
    let active = -1;
    book.toc.forEach((entry, i) => {
      if (entry.spineIndex < spineIndex) active = i;
      else if (entry.spineIndex === spineIndex && startOf(i, entry.fragment) <= here) active = i;
    });
    return active;
  }, [book, here, spineIndex, startOf]);

  const scrubTicks = useMemo(() => {
    if (chapters.length <= 1) return [];
    const out: number[] = [];
    for (const c of chapters) {
      const pctAt = Math.round(bookProgress(weights, spineCount, c) * 1000) / 10;
      if (pctAt <= 0.5 || pctAt >= 99.5) continue;
      if (out.length === 0 || pctAt - out[out.length - 1] >= (phone ? 4 : 1.5)) out.push(pctAt);
    }
    return out;
  }, [chapters, phone, spineCount, weights]);

  const scrubPreview = useMemo(() => {
    if (scrub === null) return null;
    const loc = progressToLocation(weights, spineCount, scrub / 1000);
    return {
      pct: Math.round(scrub / 10),
      chapter: chapters[chapterAt(chapters, loc)]?.label ?? '',
      ...counter.at(loc),
    };
  }, [chapters, counter, scrub, spineCount, weights]);
  const landScrub = () => {
    if (scrub === null) return;
    const loc = progressToLocation(weights, spineCount, scrub / 1000);
    setScrub(null);
    goTo(loc.spineIndex, { share: loc.fraction }, true);
  };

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

  const quietFooterText = (() => {
    if (!frameReady) return '';
    switch (prefs.footerMode) {
      case 'chapter-pages':
        return chapterStatus;
      case 'book-pages':
        return `Página ${bookPageInfo.page} de ${bookPageInfo.total}`;
      case 'time':
        if (secondsLeftChapter === null) return `${pct}% lido`;
        return secondsLeftBook !== null
          ? `${formatDuration(secondsLeftChapter)} no capítulo, ${formatDuration(secondsLeftBook)} no livro`
          : `${formatDuration(secondsLeftChapter)} no capítulo`;
      case 'percent':
        return `${pct}% do livro`;
      case 'none':
        return '';
    }
  })();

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
      canExtractFromEpub={isPdf ? Boolean(data.src) : Boolean(book?.coverPath)}
      extractCoverLabel={isPdf ? 'Gerar da 1ª página' : 'Extrair do EPUB'}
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
                  Arraste um arquivo <strong>.epub</strong> ou <strong>.pdf</strong> para esta tela ou selecione no dispositivo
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
                  <UploadIcon size={16} />
                  <span>{importing ? 'Abrindo livro…' : 'Escolher EPUB ou PDF'}</span>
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
              <BookOpenIcon size={28} />
            </span>
            <h2 className="book-empty-title">Envie um livro para ler aqui</h2>
            <p className="book-empty-sub">
              Arraste um arquivo <strong>.epub</strong> ou <strong>.pdf</strong> para esta página ou escolha no seu dispositivo.
              Você também pode buscar a capa e ficha online antes de enviar o arquivo.
            </p>
            <div className="book-empty-actions">
              <button
                type="button"
                className="primary-mono-btn"
                disabled={readOnly || importing}
                onClick={() => fileInputRef.current?.click()}
              >
                <UploadIcon size={16} />
                <span>{importing ? 'Abrindo livro…' : 'Escolher EPUB ou PDF'}</span>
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
          accept={BOOK_FILE_ACCEPT}
          hidden
          onChange={onFileChosen}
        />
        {coverModalEl}
      </div>
    );
  }

  if (isPdf) {
    return (
      <>
        <Suspense fallback={<div className="book-page book-page--empty"><div className="book-empty"><p className="book-empty-sub">Abrindo PDF…</p></div></div>}>
          <PdfBookView
            note={note}
            data={data}
            prefs={prefs}
            palette={palette}
            readOnly={readOnly}
            canSaveProgress={canSaveProgress}
            focusMode={focusMode}
            phone={phone}
            sideNoteId={sideNoteId}
            coverModalEl={coverModalEl}
            onCommit={commit}
            onFlushSave={flushSave}
            onSetPrefs={setPrefs}
            onOpenCoverModal={() => setCoverModalOpen(true)}
            onReplaceFile={() => fileInputRef.current?.click()}
            onDropFile={onDrop}
            onReadingNote={onReadingNote}
            onCloseReadingNote={onCloseReadingNote}
            onToggleFocusMode={onToggleFocusMode}
            onExit={onExit}
            onOpenPageMenu={onOpenPageMenu}
            onNotify={onNotify}
          />
        </Suspense>
        <input
          ref={fileInputRef}
          type="file"
          accept={BOOK_FILE_ACCEPT}
          hidden
          onChange={onFileChosen}
        />
      </>
    );
  }

  if (loadError) {
    return (
      <div className="book-page book-page--empty">
        {phone && onExit && (
          <button type="button" className="book-icon-btn book-error-back" aria-label="Voltar" onClick={onExit}>
            <ArrowLeftIcon size={20} />
          </button>
        )}
        <div className="book-empty">
          <span className="book-empty-icon">
            <BookOpenIcon size={28} />
          </span>
          <h2 className="book-empty-title">
            {loadError instanceof FileNotHere && loadError.coming
              ? `${data.title || 'O livro'} ainda não chegou`
              : `Não foi possível abrir ${data.title || 'o livro'}`}
          </h2>
          <p className="book-empty-sub">{loadError.message}</p>
          {!readOnly && (
            <button type="button" className="primary-mono-btn" onClick={() => fileInputRef.current?.click()}>
              <UploadIcon size={16} />
              <span>Enviar o arquivo de novo</span>
            </button>
          )}
          <input ref={fileInputRef} type="file" accept={BOOK_FILE_ACCEPT} hidden onChange={onFileChosen} />
        </div>
      </div>
    );
  }

  const rulerHeight = Math.round(prefs.fontSize * prefs.lineHeight * prefs.rulerLines + 6);
  const rulerTop = rulerY === null ? null : Math.max(0, rulerY - rulerHeight / 2);
  const bookTitle = data.title || note.title || 'Livro';
  const savedCount = data.bookmarks.length + data.marks.length + data.pins.length;
  const chromeVisible = !chromeHidden || chromePeek || panel !== null || scrub !== null;
  const dim = prefs.brightness < 0.99 ? Math.min(0.55, 1 - prefs.brightness) : 0;
  const rtl = Boolean(book?.rtl);
  const topJump = jumpHistory[jumpHistory.length - 1] ?? null;
  const daysRead = Object.values(data.stats.days).filter((secs) => secs > 0).length;

  return (
    <div
      className={`book-page${!chromeVisible ? ' is-immersive' : ''}${palette.dark ? ' is-dark' : ''}${phone ? ' is-phone' : ''}${isScroll ? ' is-scroll' : ''}${isListening ? ' is-listening' : ''}`}
      style={
        {
          '--book-bg': palette.bg,
          '--book-fg': palette.fg,
          '--book-muted': palette.muted,
          '--book-accent': palette.link,
        } as CSSProperties
      }
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        if (!readOnly && Array.from(e.dataTransfer.files).some(isBookFile)) {
          onDrop(e);
        } else e.preventDefault();
      }}
    >
      <span ref={insetsRef} className="book-insets" aria-hidden="true" />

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

      {phone ? (
        <header className="book-bar" onPointerDown={keepBars}>
          <button type="button" className="book-icon-btn" aria-label="Voltar" onClick={onExit}>
            <ArrowLeftIcon size={20} />
          </button>
          <div className="book-bar-title">
            <span className="book-bar-book">{bookTitle}</span>
            {chapterLabel && <span className="book-bar-chapter">{chapterLabel}</span>}
          </div>
          {listening.supported && (
            <button
              type="button"
              className={`book-icon-btn${isListening ? ' is-listening' : ''}`}
              aria-label={isListening ? 'Voz, velocidade e timer' : 'Ouvir o livro'}
              onClick={() => (isListening ? togglePanel('listen') : listenHere())}
            >
              <HeadphonesIcon size={20} />
            </button>
          )}
          <button
            type="button"
            className={`book-icon-btn${pageBookmark ? ' is-bookmarked' : ''}`}
            aria-label={pageBookmark ? 'Remover marcador desta página' : 'Marcar esta página'}
            aria-pressed={Boolean(pageBookmark)}
            onClick={toggleBookmark}
          >
            <BookmarkIcon size={20} filled={Boolean(pageBookmark)} />
          </button>
          {onOpenPageMenu && (
            <button
              type="button"
              className="book-icon-btn"
              aria-label="Mais opções"
              onClick={(e) => onOpenPageMenu(e.currentTarget.getBoundingClientRect())}
            >
              <MoreHorizontalIcon size={20} />
            </button>
          )}
        </header>
      ) : (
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
              <ListTreeIcon size={16} />
            </BarButton>
            <BarButton label="Buscar no livro" active={panel === 'search'} onClick={() => togglePanel('search')}>
              <SearchIcon size={16} />
            </BarButton>
          </div>

          <div className="book-bar-title" title={bookTitle}>
            <span className="book-bar-book">{bookTitle}</span>
            {chapterLabel && <span className="book-bar-chapter">{chapterLabel}</span>}
          </div>

          <div className="book-bar-group">
            {listening.supported && (
              <BarButton
                label={isListening ? 'Voz, velocidade e timer' : 'Ouvir o livro (L)'}
                active={isListening || panel === 'listen'}
                onClick={() => (isListening ? togglePanel('listen') : listenHere())}
              >
                <HeadphonesIcon size={16} />
              </BarButton>
            )}
            {canUseReadingNote && (
              <BarButton
                label={readingNoteShown ? 'Fechar fichamento' : 'Fichamento ao lado'}
                active={readingNoteShown}
                onClick={toggleReadingNote}
              >
                <FileDocIcon size={16} />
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
              <ActivityLogIcon size={16} />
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
              <BookmarkIcon size={16} filled={Boolean(pageBookmark)} />
            </button>
          </div>
        </header>
      )}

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
            const area = stageRef.current;
            if (!area || (e.target !== area && e.target !== frameWrapRef.current)) return;
            if (panelRef.current) {
              openPanel(null);
              return;
            }
            if (popoverRef.current) {
              setPopover(null);
              return;
            }
            const rect = area.getBoundingClientRect();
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
          {book && (
            <div
              ref={frameWrapRef}
              className={`book-frame-wrap${frameReady ? ' is-ready' : ''}${isSpread ? ' is-spread' : ''}${
                chapterEnter ? ` is-enter-${chapterEnter}` : ''
              }`}
              style={{ width: isScroll ? '100%' : geo.width, height: geo.height }}
            >
              {stage.w > 0 &&
                mounted.flatMap((i) => [
                  <ChapterFrame
                    key={frameKeyOf(i)}
                    index={i}
                    kind={i === spineIndex ? 'current' : 'waiting'}
                    title={i === spineIndex ? `${bookTitle}: ${chapterLabel || `parte ${i + 1}`}` : ''}
                    host={frameHost}
                  />,
                  mountedTwice.includes(i) && (
                    <ChapterFrame key={`${frameKeyOf(i)}|double`} index={i} kind="double" title="" host={doubleHost} />
                  ),
                ])}

              {isSpread && frameReady && <div className="book-spread-spine" aria-hidden="true" />}

              {frameReady && !chromeVisible && (
                <div
                  className={`book-running-head${isSpread ? ' is-spread' : ''}`}
                  style={{ paddingLeft: geo.sidePad, paddingRight: geo.sidePad }}
                  aria-hidden="true"
                >
                  {isSpread && <span>{bookTitle}</span>}
                  <span>{chapterLabel || bookTitle}</span>
                  {fullScreen && <Clock />}
                </div>
              )}

              {frameReady && !chromeVisible && !topJump && !hitStepper && (
                <button
                  type="button"
                  className={`book-running-foot${quietFooterText ? '' : ' is-hidden-label'}`}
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

          {dim > 0 && <div className="book-dimmer" style={{ opacity: dim }} aria-hidden="true" />}

          {!book && <div className="book-loading">Abrindo o livro…</div>}
        </div>

        {book && folds && (
          <BookFold
            ref={foldRef}
            pages={frameWrapRef}
            spread={isSpread}
            toLeft={() => flowDirRef.current() === -1}
            light={prefs.light}
            dark={palette.dark}
            back={backSheet}
          >
            {isSpread &&
              mountedTwice.map((i) => (
                <ChapterFrame key={frameKeyOf(i)} index={i} kind="back" title="" host={backHost} />
              ))}
          </BookFold>
        )}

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

        {hitStepper && hits && hits.length > 0 && (
          <div className="book-link-back-wrap book-hit-stepper" role="group" aria-label="Resultados da busca">
            <button
              type="button"
              className="book-link-back-dismiss"
              aria-label="Resultado anterior"
              onClick={() => jumpToSearchHit(activeHitIndex - 1)}
            >
              <ChevronLeftIcon size={16} />
            </button>
            <button type="button" className="book-link-back" onClick={() => openPanel('search')}>
              <span>
                {activeHitIndex + 1} de {hits.length}
              </span>
            </button>
            <button
              type="button"
              className="book-link-back-dismiss"
              aria-label="Próximo resultado"
              onClick={() => jumpToSearchHit(activeHitIndex + 1)}
            >
              <ChevronRightIcon size={16} />
            </button>
            <button
              type="button"
              className="book-link-back-dismiss"
              aria-label="Encerrar a busca"
              onClick={closeHitStepper}
            >
              <CloseIcon size={14} />
            </button>
          </div>
        )}

        {topJump && !hitStepper && (
          <div className="book-link-back-wrap">
            <button
              type="button"
              className="book-link-back"
              onClick={() => {
                setJumpHistory((prev) => prev.slice(0, -1));
                goTo(topJump.place.spineIndex, topJump.place, false);
              }}
            >
              <ArrowLeftIcon size={14} />
              <span>Voltar à página {topJump.page}</span>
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

        {ended && (
          <div className="book-end" role="dialog" aria-label="Fim do livro">
            <div className="book-end-card">
              <BookCover src={data.coverSrc} title={bookTitle} author={data.author} size="md" />
              <h2 className="book-end-title">Você terminou “{bookTitle}”</h2>
              {data.stats.totalSeconds >= 60 && (
                <p className="book-end-sub">
                  {formatDuration(data.stats.totalSeconds)} de leitura
                  {daysRead > 1 ? `, em ${daysRead} dias` : ''}
                </p>
              )}
              <div className="book-end-actions">
                {onExit ? (
                  <button type="button" className="primary-mono-btn" onClick={onExit}>
                    Sair do livro
                  </button>
                ) : (
                  <button type="button" className="primary-mono-btn" onClick={() => setEnded(false)}>
                    Fechar
                  </button>
                )}
                {data.marks.length + data.pins.length > 0 && (
                  <button
                    type="button"
                    className="book-text-btn"
                    onClick={() => {
                      setEnded(false);
                      setContentsTab('notes');
                      openPanel('contents');
                    }}
                  >
                    Rever marcações e notas
                  </button>
                )}
                {onExit && (
                  <button type="button" className="book-text-btn" onClick={() => setEnded(false)}>
                    Voltar à última página
                  </button>
                )}
              </div>
            </div>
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
            onListen={
              listening.supported
                ? () => {
                    setPopover(null);
                    frameRef.current?.contentWindow?.getSelection()?.removeAllRanges();
                    setFollowing(true);
                    void listening.start(spineRef.current, popover.sel.start, true);
                  }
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

        {panel && panel !== 'settings' && panel !== 'listen' && (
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
                        <SearchIcon size={14} />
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
                            ? foldText(e.label).includes(foldText(tocQuery.trim()))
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
                        return (
                          <div key={b.id} className="book-list-row">
                            <button
                              type="button"
                              className="book-list-main"
                              onClick={() => {
                                goTo(b.spineIndex, { at: b.at, fraction: b.fraction }, true);
                                openPanel(null);
                              }}
                            >
                              <span className="book-list-kicker">
                                {b.chapter || `Parte ${b.spineIndex + 1}`} · Pág. {counter.at(b).page}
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
                                <TrashIcon size={14} />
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
                        forgetFound();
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
                          {h.chapter}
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
                page={bookPageInfo.page}
                pageTotal={bookPageInfo.total}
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

        {panel === 'listen' && <ListenPanel listening={listening} onClose={() => openPanel(null)} />}

        {panel === 'settings' && (
          <ReaderSettings
            prefs={prefs}
            dark={palette.dark}
            phone={phone}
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

      {isListening && (
        <ListenBar
          listening={listening}
          chapter={heard ? (chapters[chapterAt(chapters, { spineIndex: heard.spine, fraction: heard.start / Math.max(1, heard.length) })]?.label ?? '') : chapterLabel}
          astray={!following}
          panelOpen={panel === 'listen'}
          onOpenPanel={() => togglePanel('listen')}
          onFollow={() => {
            // A page still turning is the reader's, and would leave the voice again as it lands.
            turner.arrive();
            followingRef.current = true;
            setFollowing(true);
            followVoiceRef.current();
          }}
          onListenHere={listenHere}
        />
      )}

      <footer
        className="book-foot"
        onPointerDown={keepBars}
        onMouseLeave={() => {
          if (chromeHidden) setChromePeek(false);
        }}
      >
        <span className="book-foot-chapter">
          {frameReady ? chapterStatus : 'Abrindo…'}
          {!phone && frameReady && secondsLeftChapter !== null && ` · ${formatDuration(secondsLeftChapter)}`}
        </span>

        <div className="book-scrub-group">
          <button
            type="button"
            className="book-icon-btn book-scrub-step"
            aria-label="Capítulo anterior"
            title="Capítulo anterior ([)"
            disabled={currentChapter <= 0 && page === 0}
            onClick={() => stepChapter(-1)}
          >
            <ChevronLeftIcon size={phone ? 20 : 14} />
          </button>

          <div className="book-scrub-wrap">
            {scrubPreview && scrub !== null && (
              <div
                className="book-scrub-tip"
                style={{ left: `${Math.max(phone ? 30 : 8, Math.min(phone ? 70 : 92, scrub / 10))}%` }}
                role="status"
              >
                {scrubPreview.chapter && <strong>{scrubPreview.chapter}</strong>}
                <span>
                  Página {scrubPreview.page} de {scrubPreview.total} · {scrubPreview.pct}%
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
              aria-valuetext={`Página ${scrubPreview?.page ?? bookPageInfo.page} de ${bookPageInfo.total}`}
              value={scrub ?? Math.round(progress * 1000)}
              onChange={(e) => setScrub(Number(e.target.value))}
              onPointerUp={landScrub}
              onPointerCancel={landScrub}
              onKeyUp={landScrub}
              onBlur={landScrub}
              style={{ '--scrub': `${(scrub ?? progress * 1000) / 10}%` } as CSSProperties}
            />
          </div>

          <button
            type="button"
            className="book-icon-btn book-scrub-step"
            aria-label="Próximo capítulo"
            title="Próximo capítulo (])"
            disabled={currentChapter >= chapters.length - 1}
            onClick={() => stepChapter(1)}
          >
            <ChevronRightIcon size={phone ? 20 : 14} />
          </button>
        </div>

        <span className="book-foot-pct">
          {scrub !== null
            ? `${Math.round(scrub / 10)}%`
            : phone
              ? `Página ${bookPageInfo.page} de ${bookPageInfo.total}`
              : `Pág. ${bookPageInfo.page}/${bookPageInfo.total} · ${pct}%`}
          {!phone && secondsLeftBook !== null && scrub === null && ` · ${formatDuration(secondsLeftBook)}`}
        </span>

        {phone && (
          <nav className="book-tools" aria-label="Ferramentas de leitura">
            <ToolButton label="Sumário" active={panel === 'contents'} onClick={() => togglePanel('contents')}>
              <ListTreeIcon size={20} />
            </ToolButton>
            <ToolButton label="Buscar" active={panel === 'search'} onClick={() => togglePanel('search')}>
              <SearchIcon size={20} />
            </ToolButton>
            {canUseReadingNote && (
              <ToolButton label="Fichamento" active={readingNoteShown} onClick={toggleReadingNote}>
                <FileDocIcon size={20} />
              </ToolButton>
            )}
            <ToolButton label="Ajustes" active={panel === 'settings'} onClick={() => togglePanel('settings')}>
              <span className="book-aa-glyph">Aa</span>
            </ToolButton>
            <ToolButton label="Leitura" active={panel === 'stats'} onClick={() => togglePanel('stats')}>
              <ActivityLogIcon size={20} />
            </ToolButton>
          </nav>
        )}
      </footer>

      {book && prefs.light !== 'none' && (
        <BookLight
          key={prefs.light}
          kind={prefs.light}
          dark={palette.dark}
          strength={prefs.lightStrength}
          motion={prefs.lightMotion}
          dim={dim}
          place={(spineIndex * 100_000 + (isScroll ? scrolledPages() : page)) * (rtl ? 1 : -1)}
          turning={() => turner.busy}
        />
      )}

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

      <input ref={fileInputRef} type="file" accept={BOOK_FILE_ACCEPT} hidden onChange={onFileChosen} />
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
          <EditIcon size={12} />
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

/** A tool of the phone's bottom bar, with its name under the icon. */
function ToolButton({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className={`book-tool${active ? ' is-active' : ''}`} aria-pressed={active} onClick={onClick}>
      <span className="book-tool-icon" aria-hidden="true">{children}</span>
      <span className="book-tool-label">{label}</span>
    </button>
  );
}

/** Paints a stretch of the page under this name, or clears it, where the browser can (CSS Custom Highlight API). */
function highlight(win: Window | null, name: string, range: Range | null): void {
  const w = win as (Window & { CSS?: { highlights?: Map<string, unknown> }; Highlight?: new (r: Range) => unknown }) | null;
  if (!w?.CSS?.highlights || !w.Highlight) return;
  if (range) w.CSS.highlights.set(name, new w.Highlight(range));
  else w.CSS.highlights.delete(name);
}

/** Changes whenever the marks of a chapter have to be drawn again. */
function marksKey(marks: readonly BookMark[]): string {
  return marks
    .map((m) => `${m.id}:${m.start}:${m.end}:${m.color}:${m.style}:${m.favorite ? 1 : 0}:${m.note.trim() ? 1 : 0}`)
    .join('|');
}

/** A chapter file to turn the pages of, once it is laid out. */
function sheetOf(frame: Pick<Frame, 'el' | 'sheet'> | undefined): Sheet | null {
  const doc = frame?.el.contentDocument;
  const scroller = doc?.scrollingElement;
  return frame && doc?.body && scroller ? { el: frame.sheet, scroller, dir: pageDirection(doc) } : null;
}

interface FrameHost {
  build: (index: number) => string;
  load: (index: number, frame: HTMLIFrameElement, sheet: HTMLElement) => void;
  gone: (index: number, frame: HTMLIFrameElement) => void;
}

/**
 * One chapter file in its own frame. The files next to the one being read are
 * laid out here too, out of sight, so turning into them needs no loading.
 */
const ChapterFrame = memo(function ChapterFrame({
  index,
  kind,
  title,
  host,
}: {
  index: number;
  kind: 'current' | 'waiting' | 'double' | 'back';
  title: string;
  host: FrameHost;
}) {
  const current = kind === 'current';
  const sheetRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [srcDoc] = useState(() => host.build(index));
  useLayoutEffect(() => {
    const frame = frameRef.current;
    return () => {
      if (frame) host.gone(index, frame);
    };
  }, [host, index]);
  return (
    <div ref={sheetRef} className={`book-sheet is-${kind}`} aria-hidden={current ? undefined : true}>
      <iframe
        ref={frameRef}
        className="book-frame"
        title={title}
        tabIndex={current ? undefined : -1}
        sandbox="allow-same-origin"
        srcDoc={srcDoc}
        onLoad={() => {
          if (frameRef.current && sheetRef.current) host.load(index, frameRef.current, sheetRef.current);
        }}
      />
    </div>
  );
});

/** The time, for when the page covers the phone's own clock. */
function Clock() {
  const read = () => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const [time, setTime] = useState(read);
  useEffect(() => {
    const timer = window.setInterval(() => setTime(read()), 10_000);
    return () => window.clearInterval(timer);
  }, []);
  return <span className="book-clock">{time}</span>;
}

function BookStatsPanel({
  data,
  progress,
  secondsLeft,
  page,
  pageTotal,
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
  page: number;
  pageTotal: number;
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
  const date = (ts: number | null) =>
    ts ? new Date(ts).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  // Only what there is something to say about.
  const facts = (
    [
      ['Tempo de leitura', data.stats.totalSeconds > 0 ? formatDuration(data.stats.totalSeconds) : ''],
      ['Hoje', today > 0 ? formatDuration(today) : ''],
      ['Para terminar', !data.stats.finishedAt && secondsLeft !== null ? formatDuration(secondsLeft) : ''],
      ['Sequência', streak > 0 ? `${streak} ${streak === 1 ? 'dia' : 'dias'}` : ''],
      ['Sessões', data.stats.sessions > 0 ? String(data.stats.sessions) : ''],
      ['Marcadores', data.bookmarks.length > 0 ? String(data.bookmarks.length) : ''],
      ['Marcações e notas', data.marks.length + data.pins.length > 0 ? String(data.marks.length + data.pins.length) : ''],
      ['Começou', date(data.stats.startedAt)],
      [data.stats.finishedAt ? 'Terminou' : 'Última leitura', date(data.stats.finishedAt ?? data.stats.lastReadAt)],
    ] as const
  ).filter(([, value]) => value !== '');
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
            Página {page} de {pageTotal}
          </span>
        </div>
      </div>

      {facts.length > 0 ? (
        <dl className="book-stats-grid">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="book-stats-note">Leia um pouco e o seu tempo, o seu ritmo e a sua sequência aparecem aqui.</p>
      )}

      {days.some((d) => d.secs > 0) && (
        <>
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
        </>
      )}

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
  dark,
  phone,
  onChange,
  onReset,
  onFullscreen,
  onClose,
}: {
  prefs: ReaderPrefs;
  dark: boolean;
  phone: boolean;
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
        <SunIcon size={14} className="book-brightness-icon is-dim" />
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
              Aa
            </span>
            <span className="book-theme-label">{t.label}</span>
          </button>
        ))}
      </div>

      <LightSettings prefs={prefs} dark={dark} onChange={onChange} />

      <div className="book-set-row">
        <span className="book-set-label">Formato</span>
        <Seg
          // Two pages side by side never fit on a phone; it shows one whatever was chosen elsewhere.
          value={phone && prefs.layout === 'spread' ? 'paged' : prefs.layout}
          options={[
            ['paged', 'Página'],
            ...(phone ? [] : [['spread', 'Duas páginas'] as [ReaderPrefs['layout'], string]]),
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
