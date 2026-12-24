import '../../styles/media-library.css';
import '../../styles/book-reader.css';
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type ReactNode,
} from 'react';
import type { Note } from '../../types/note';
import {
  addReadingTime,
  addReadWeight,
  dayKey,
  estimateSecondsLeft,
  formatDuration,
  getBookPageInfo,
  getBookProgress,
  readingStreak,
  stripBookExtension,
  type BookBookmark,
  type BookData,
} from '../../lib/bookData';
import { newAnnotationId, type BookMark } from '../../lib/bookAnnotations';
import { passageToMarkdown, readingNoteIntro } from '../../lib/bookLinks';
import { formatFileSize, resolveSrcToBlob } from '../../lib/mediaStore';
import { readPdfOutline, type PDFDocumentProxy, type PdfOutlineItem } from '../../lib/pdf';
import {
  readSavedPdfProgress,
  savePdfPageProgress,
  STUDY_UPDATED_EVENT,
  type StudyUpdateSource,
} from '../../lib/studySystem';
import {
  READER_THEMES,
  type ReaderPalette,
  type ReaderPrefs,
} from '../../lib/readerPrefs';
import { holdReadingScreen, readsFullScreen } from '../../lib/readingScreen';
import { syncWindowFrame } from '../../lib/windowFrame';
import { useBackLayer } from '../../hooks/useBackLayer';
import { BookCover } from '../BookCover';
import {
  ActivityLogIcon,
  ArrowLeftIcon,
  BookmarkIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  EditIcon,
  ExitFocusIcon,
  FileDocIcon,
  FlashcardsIcon,
  FocusIcon,
  ListTreeIcon,
  MoreHorizontalIcon,
  PlusIcon,
  SunIcon,
  TrashIcon,
} from '../Icons';

const PdfReader = lazy(() =>
  import('../readers/PdfReader').then((m) => ({ default: m.PdfReader })),
);

const TICK_MS = 5000;
const IDLE_AFTER_MS = 90_000;

type Panel = 'contents' | 'settings' | 'stats' | null;
type ContentsTab = 'toc' | 'bookmarks' | 'notes';

export interface PdfBookViewProps {
  note: Note;
  data: BookData;
  prefs: ReaderPrefs;
  palette: ReaderPalette;
  readOnly: boolean;
  canSaveProgress: boolean;
  focusMode?: boolean;
  phone?: boolean;
  sideNoteId?: string | null;
  coverModalEl: ReactNode;
  onCommit: (updater: (prev: BookData) => BookData, immediate?: boolean) => void;
  onFlushSave: () => void;
  onSetPrefs: (patch: Partial<ReaderPrefs>) => void;
  onOpenCoverModal: () => void;
  onReplaceFile: () => void;
  onDropFile: (e: DragEvent) => void;
  onReadingNote?: (existingId: string, intro: string, markdown: string | null, open?: boolean) => string | null;
  onCloseReadingNote?: () => void;
  onToggleFocusMode?: () => void;
  onExit?: () => void;
  onOpenPageMenu?: (rect: DOMRect) => void;
  onNotify?: (msg: string) => void;
}

export function PdfBookView({
  note,
  data,
  prefs,
  palette,
  readOnly,
  canSaveProgress,
  focusMode = false,
  phone = false,
  sideNoteId = null,
  coverModalEl,
  onCommit,
  onFlushSave,
  onSetPrefs,
  onOpenCoverModal,
  onReplaceFile,
  onDropFile,
  onReadingNote,
  onCloseReadingNote,
  onToggleFocusMode,
  onExit,
  onOpenPageMenu,
  onNotify,
}: PdfBookViewProps) {
  const [panel, setPanel] = useState<Panel>(null);
  const [contentsTab, setContentsTab] = useState<ContentsTab>('toc');
  const [outline, setOutline] = useState<PdfOutlineItem[]>([]);
  const [pageCount, setPageCount] = useState<number>(() => Math.max(1, data.pageCount ?? 1));
  const [currentPage, setCurrentPage] = useState<number>(() => {
    const fromBook = Math.max(1, data.location.spineIndex + 1);
    const synced = readSavedPdfProgress(data.src);
    if (synced && synced.at > (data.stats.lastReadAt ?? 0) && synced.page >= 1) {
      return synced.page;
    }
    return fromBook;
  });
  const [selectedQuote, setSelectedQuote] = useState<string>('');
  const [dragOver, setDragOver] = useState(false);

  const dataRef = useRef(data);
  dataRef.current = data;
  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;
  const pageCountRef = useRef(pageCount);
  pageCountRef.current = pageCount;
  const lastLocalPageRef = useRef(currentPage);
  const lastActivityRef = useRef(Date.now());
  const sessionStartedRef = useRef(false);
  const pendingSecsRef = useRef(0);

  const bookTitle =
    data.title.trim() ||
    (note.title.trim() && note.title.trim() !== 'Livro' ? note.title.trim() : '') ||
    stripBookExtension(data.fileName) ||
    'Livro PDF';

  const file = useMemo(
    () => ({
      key: data.src,
      name: data.fileName || `${bookTitle}.pdf`,
      mime: 'application/pdf',
      size: data.fileSize,
      load: () => resolveSrcToBlob(data.src),
    }),
    [bookTitle, data.fileName, data.fileSize, data.src],
  );

  useBackLayer(panel !== null, () => setPanel(null));

  // Keep Android/mobile screen awake & frame colors matching reader palette.
  useEffect(() => {
    const full = readsFullScreen() && (phone || focusMode);
    if (!full) return;
    return holdReadingScreen({
      fullScreen: true,
      lastActivity: () => lastActivityRef.current,
    });
  }, [focusMode, phone]);

  useEffect(() => {
    if (!phone && !focusMode) return;
    syncWindowFrame();
  }, [focusMode, palette.bg, palette.dark, phone]);

  // Follow external BookData location updates (e.g. Drive note sync).
  useEffect(() => {
    if (data.pageCount && data.pageCount > 0) {
      setPageCount(data.pageCount);
    }
    const nextFromBook = Math.max(1, data.location.spineIndex + 1);
    if (nextFromBook !== lastLocalPageRef.current) {
      lastLocalPageRef.current = nextFromBook;
      setCurrentPage(nextFromBook);
    }
  }, [data.location.spineIndex, data.pageCount]);

  // Follow live Google Drive study.json sync for PDF page progress.
  useEffect(() => {
    const onStudyUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ source?: StudyUpdateSource }>).detail;
      if (detail?.source !== 'sync') return;
      const synced = readSavedPdfProgress(data.src);
      if (!synced) return;
      const clamped = Math.min(pageCountRef.current, Math.max(1, synced.page));
      if (clamped !== currentPageRef.current) {
        lastLocalPageRef.current = clamped;
        setCurrentPage(clamped);
        if (canSaveProgress) {
          onCommit(
            (d) => ({
              ...d,
              location: {
                spineIndex: clamped - 1,
                fraction: clamped >= pageCountRef.current ? 1 : 0,
              },
            }),
            false,
          );
        }
      }
    };
    window.addEventListener(STUDY_UPDATED_EVENT, onStudyUpdated);
    return () => window.removeEventListener(STUDY_UPDATED_EVENT, onStudyUpdated);
  }, [canSaveProgress, data.src, onCommit]);

  // Active reading time tracker (mirrors EPUB BookPage behavior).
  const flushTime = useCallback(() => {
    const secs = Math.round(pendingSecsRef.current);
    pendingSecsRef.current = 0;
    if (secs <= 0 || !canSaveProgress) return;
    const now = Date.now();
    const bumpSession = !sessionStartedRef.current;
    sessionStartedRef.current = true;
    onCommit((d) => {
      const stats = addReadingTime(d.stats, secs, now);
      return {
        ...d,
        stats: bumpSession ? { ...stats, sessions: stats.sessions + 1 } : stats,
      };
    });
  }, [canSaveProgress, onCommit]);

  useEffect(() => {
    const markActive = () => {
      lastActivityRef.current = Date.now();
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
    for (const ev of events) window.addEventListener(ev, markActive, { passive: true });
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastActivityRef.current > IDLE_AFTER_MS) return;
      pendingSecsRef.current += TICK_MS / 1000;
      if (pendingSecsRef.current >= 15) flushTime();
    }, TICK_MS);
    const onHide = () => {
      flushTime();
      onFlushSave();
    };
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      for (const ev of events) window.removeEventListener(ev, markActive);
      window.clearInterval(timer);
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
      flushTime();
      onFlushSave();
    };
  }, [flushTime, onFlushSave]);

  const handleDocumentLoaded = useCallback(
    (doc: PDFDocumentProxy) => {
      const total = Math.max(1, doc.numPages);
      setPageCount(total);
      pageCountRef.current = total;
      if (canSaveProgress && dataRef.current.pageCount !== total) {
        onCommit((d) => ({ ...d, pageCount: total }), false);
      }
      void readPdfOutline(doc).then((items) => setOutline(items));
      // Reconcile if synced study.json has a newer page than note.content.
      const synced = readSavedPdfProgress(dataRef.current.src);
      if (synced && synced.at > (dataRef.current.stats.lastReadAt ?? 0)) {
        const target = Math.min(total, Math.max(1, synced.page));
        if (target !== currentPageRef.current) {
          lastLocalPageRef.current = target;
          setCurrentPage(target);
        }
      }
    },
    [canSaveProgress, onCommit],
  );

  const currentOutlineLabel = useMemo(() => {
    let label = '';
    for (const item of outline) {
      if (item.page <= currentPage) label = item.label;
      else break;
    }
    return label || `Página ${currentPage}`;
  }, [currentPage, outline]);

  const handlePageChange = useCallback(
    (nextPage: number) => {
      lastActivityRef.current = Date.now();
      const total = pageCountRef.current;
      const clamped = Math.min(total, Math.max(1, Math.round(nextPage)));
      const prev = currentPageRef.current;
      lastLocalPageRef.current = clamped;
      setCurrentPage(clamped);
      if (!canSaveProgress) return;
      const now = Date.now();
      onCommit((d) => {
        const effTotal = Math.max(1, d.pageCount ?? total);
        const maxStep = Math.max(0.05, 3 / effTotal);
        let stats = addReadWeight(d.stats, prev, clamped, effTotal, maxStep);
        const reachedEnd = effTotal > 1 && clamped >= effTotal;
        stats = {
          ...stats,
          startedAt: stats.startedAt ?? now,
          lastReadAt: now,
          finishedAt: reachedEnd ? (stats.finishedAt ?? now) : stats.finishedAt,
        };
        return {
          ...d,
          format: 'pdf',
          pageCount: effTotal,
          location: {
            spineIndex: clamped - 1,
            fraction: clamped >= effTotal ? 1 : 0,
          },
          stats,
        };
      });
      savePdfPageProgress(dataRef.current.src, clamped, total, now);
    },
    [canSaveProgress, onCommit],
  );

  const isCurrentBookmarked = useMemo(
    () => data.bookmarks.some((b) => b.spineIndex === currentPage - 1),
    [currentPage, data.bookmarks],
  );

  const toggleBookmark = useCallback(() => {
    if (!canSaveProgress) return;
    const spineIndex = currentPageRef.current - 1;
    const existing = dataRef.current.bookmarks.find((b) => b.spineIndex === spineIndex);
    if (existing) {
      onCommit((d) => ({ ...d, bookmarks: d.bookmarks.filter((b) => b.id !== existing.id) }), true);
      onNotify?.('Marcador removido');
      return;
    }
    const next: BookBookmark = {
      id: newAnnotationId('mk'),
      spineIndex,
      fraction: 0,
      chapter: currentOutlineLabel,
      label: `Página ${currentPageRef.current}`,
      createdAt: Date.now(),
    };
    onCommit((d) => ({ ...d, bookmarks: [...d.bookmarks, next] }), true);
    onNotify?.(`Página ${currentPageRef.current} marcada`);
  }, [canSaveProgress, currentOutlineLabel, onCommit, onNotify]);

  const saveQuoteMark = useCallback(
    (quoteText: string, sendToReadingNote = false) => {
      const clean = quoteText.trim();
      if (!clean) return;
      if (canSaveProgress) {
        const mark: BookMark = {
          id: newAnnotationId('mk'),
          spineIndex: currentPageRef.current - 1,
          fraction: 0,
          start: 0,
          end: clean.length,
          quote: clean,
          note: '',
          chapter: currentOutlineLabel,
          color: 'yellow',
          style: 'highlight',
          favorite: false,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        onCommit((d) => ({ ...d, marks: [...d.marks, mark] }), true);
      }
      if (sendToReadingNote && onReadingNote) {
        const md = passageToMarkdown(
          { quote: clean, note: '', chapter: `${currentOutlineLabel} (p. ${currentPageRef.current})`, favorite: false },
          bookTitle,
        );
        const createdId = onReadingNote(
          dataRef.current.notesNoteId,
          readingNoteIntro(bookTitle, dataRef.current.author),
          md,
          true,
        );
        if (createdId && createdId !== dataRef.current.notesNoteId) {
          onCommit((d) => ({ ...d, notesNoteId: createdId }), true);
        }
        onNotify?.('Trecho enviado para o fichamento');
      } else {
        onNotify?.('Trecho salvo nas notas do livro');
      }
      setSelectedQuote('');
    },
    [bookTitle, canSaveProgress, currentOutlineLabel, onCommit, onNotify, onReadingNote],
  );

  const sendQuoteAsFlashcard = useCallback(
    (quoteText: string) => {
      const clean = quoteText.trim();
      if (!clean || !onReadingNote) return;
      const line = `Sobre "${clean.slice(0, 140)}${clean.length > 140 ? '…' : ''}" *(p. ${currentPageRef.current})* >> ${clean}`;
      const createdId = onReadingNote(
        dataRef.current.notesNoteId,
        readingNoteIntro(bookTitle, dataRef.current.author),
        `- ${line}`,
        true,
      );
      if (createdId && createdId !== dataRef.current.notesNoteId) {
        onCommit((d) => ({ ...d, notesNoteId: createdId }), true);
      }
      setSelectedQuote('');
      onNotify?.('Flashcard adicionado ao fichamento');
    },
    [bookTitle, onCommit, onNotify, onReadingNote],
  );

  const openReadingNote = useCallback(() => {
    if (!onReadingNote) return;
    if (sideNoteId && sideNoteId === dataRef.current.notesNoteId && onCloseReadingNote) {
      onCloseReadingNote();
      return;
    }
    const id = onReadingNote(
      dataRef.current.notesNoteId,
      readingNoteIntro(bookTitle, dataRef.current.author),
      null,
      true,
    );
    if (id && id !== dataRef.current.notesNoteId) {
      onCommit((d) => ({ ...d, notesNoteId: id }), true);
    }
  }, [bookTitle, onCloseReadingNote, onCommit, onReadingNote, sideNoteId]);

  const progress = getBookProgress({
    ...data,
    format: 'pdf',
    pageCount,
    location: { spineIndex: currentPage - 1, fraction: currentPage >= pageCount ? 1 : 0 },
  });
  const pct = Math.round(progress * 100);
  const pageInfo = getBookPageInfo({
    ...data,
    format: 'pdf',
    pageCount,
    location: { spineIndex: currentPage - 1, fraction: currentPage >= pageCount ? 1 : 0 },
  });
  const secondsLeft = data.stats.finishedAt
    ? null
    : estimateSecondsLeft(data.stats, Math.max(0, pageCount - currentPage));

  const pdfToneClass =
    prefs.theme === 'dark' || prefs.theme === 'black' || prefs.theme === 'slate' || (prefs.theme === 'auto' && palette.dark)
      ? ' is-pdf-dark'
      : prefs.theme === 'sepia' || prefs.theme === 'paper'
        ? ' is-pdf-sepia'
        : '';

  const style = {
    '--book-bg': palette.bg,
    '--book-fg': palette.fg,
    '--book-muted': palette.muted,
    '--book-accent': palette.link,
  } as CSSProperties;

  const togglePanel = (next: Panel) => setPanel((cur) => (cur === next ? null : next));

  const now = Date.now();
  const days14 = Array.from({ length: 14 }, (_, i) => {
    const ts = now - (13 - i) * 86_400_000;
    return { key: dayKey(ts), secs: data.stats.days[dayKey(ts)] ?? 0, label: new Date(ts).getDate() };
  });
  const maxSecs = Math.max(60, ...days14.map((d) => d.secs));
  const todaySecs = data.stats.days[dayKey(now)] ?? 0;
  const streak = readingStreak(data.stats.days, now);

  return (
    <div
      className={`book-page book-page--pdf${pdfToneClass}${dragOver ? ' is-drag' : ''}${phone ? ' is-phone' : ''}`}
      style={style}
      onDragOver={(e) => {
        if (!readOnly) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={(e) => {
        setDragOver(false);
        onDropFile(e);
      }}
    >
      <header className="book-bar">
        <div className="book-bar-group">
          {phone && onExit && (
            <button type="button" className="book-icon-btn" aria-label="Voltar" onClick={onExit}>
              <ArrowLeftIcon size={20} />
            </button>
          )}
          <button
            type="button"
            className={`book-icon-btn${panel === 'contents' ? ' is-active' : ''}`}
            title="Sumário, marcadores e notas"
            aria-label="Sumário, marcadores e notas"
            aria-pressed={panel === 'contents'}
            onClick={() => togglePanel('contents')}
          >
            <ListTreeIcon size={16} />
          </button>
        </div>

        <div className="book-bar-title" title={bookTitle}>
          <strong>{bookTitle}</strong>
          <span>
            PDF · {currentOutlineLabel} · Pág. {currentPage}/{pageCount}
          </span>
        </div>

        <div className="book-bar-group">
          {onReadingNote && (
            <button
              type="button"
              className={`book-icon-btn${sideNoteId && sideNoteId === data.notesNoteId ? ' is-active' : ''}`}
              title="Fichamento do livro"
              aria-label="Fichamento do livro"
              onClick={openReadingNote}
            >
              <FileDocIcon size={16} />
            </button>
          )}
          <button
            type="button"
            className={`book-icon-btn${isCurrentBookmarked ? ' is-active' : ''}`}
            title={isCurrentBookmarked ? 'Remover marcador desta página' : 'Marcar esta página'}
            aria-label={isCurrentBookmarked ? 'Remover marcador' : 'Marcar página'}
            aria-pressed={isCurrentBookmarked}
            disabled={!canSaveProgress}
            onClick={toggleBookmark}
          >
            <BookmarkIcon size={16} />
          </button>
          <button
            type="button"
            className={`book-icon-btn${panel === 'settings' ? ' is-active' : ''}`}
            title="Tema e brilho do PDF"
            aria-label="Tema e brilho do PDF"
            aria-pressed={panel === 'settings'}
            onClick={() => togglePanel('settings')}
          >
            <SunIcon size={16} />
          </button>
          <button
            type="button"
            className={`book-icon-btn${panel === 'stats' ? ' is-active' : ''}`}
            title="Estatísticas e detalhes"
            aria-label="Estatísticas e detalhes"
            aria-pressed={panel === 'stats'}
            onClick={() => togglePanel('stats')}
          >
            <ActivityLogIcon size={16} />
          </button>
          {onToggleFocusMode && !phone && (
            <button
              type="button"
              className={`book-icon-btn${focusMode ? ' is-active' : ''}`}
              title={focusMode ? 'Sair do modo foco' : 'Modo foco'}
              aria-label={focusMode ? 'Sair do modo foco' : 'Modo foco'}
              onClick={onToggleFocusMode}
            >
              {focusMode ? <ExitFocusIcon size={16} /> : <FocusIcon size={16} />}
            </button>
          )}
          {phone && onOpenPageMenu && (
            <button
              type="button"
              className="book-icon-btn"
              aria-label="Opções da página"
              onClick={(e) => onOpenPageMenu(e.currentTarget.getBoundingClientRect())}
            >
              <MoreHorizontalIcon size={20} />
            </button>
          )}
        </div>
      </header>

      {selectedQuote && (
        <div className="book-pdf-selection-bar" role="region" aria-label="Trecho selecionado">
          <span className="book-pdf-selection-quote" title={selectedQuote}>
            “{selectedQuote}”
          </span>
          <div className="book-pdf-selection-actions">
            {canSaveProgress && (
              <button
                type="button"
                className="library-ghost-btn"
                onClick={() => saveQuoteMark(selectedQuote, false)}
              >
                <PlusIcon size={12} />
                <span>Salvar nota</span>
              </button>
            )}
            {onReadingNote && (
              <>
                <button
                  type="button"
                  className="library-ghost-btn"
                  onClick={() => saveQuoteMark(selectedQuote, true)}
                >
                  <FileDocIcon size={12} />
                  <span>Fichar</span>
                </button>
                <button
                  type="button"
                  className="library-ghost-btn"
                  onClick={() => sendQuoteAsFlashcard(selectedQuote)}
                >
                  <FlashcardsIcon size={12} />
                  <span>Flashcard</span>
                </button>
              </>
            )}
            <button
              type="button"
              className="book-icon-btn"
              aria-label="Limpar seleção"
              onClick={() => setSelectedQuote('')}
            >
              <CloseIcon size={12} />
            </button>
          </div>
        </div>
      )}

      <div className="book-stage book-pdf-stage">
        <Suspense fallback={<div className="reader reader--message">Abrindo PDF…</div>}>
          <PdfReader
            file={file}
            page={currentPage}
            onPage={handlePageChange}
            onDocumentLoaded={handleDocumentLoaded}
            onSelectText={setSelectedQuote}
            autoFocus={!phone}
          />
        </Suspense>

        {prefs.brightness < 0.99 && (
          <div
            className="book-dimmer"
            aria-hidden="true"
            style={{ opacity: Math.max(0, Math.min(0.6, 1 - prefs.brightness)) }}
          />
        )}

        {panel === 'settings' && (
          <aside className="book-panel book-pdf-settings-panel" aria-label="Tema e brilho do PDF">
            <div className="book-panel-head">
              <span>Aparência do PDF</span>
              <button type="button" className="book-icon-btn" aria-label="Fechar" onClick={() => setPanel(null)}>
                <CloseIcon size={14} />
              </button>
            </div>
            <div className="book-pdf-settings-body">
              <div className="book-setting-group">
                <span className="book-setting-label">Tom da página</span>
                <div className="book-theme-swatches">
                  {READER_THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className={`book-theme-swatch${prefs.theme === t.id ? ' is-active' : ''}`}
                      onClick={() => onSetPrefs({ theme: t.id })}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
              <label className="book-setting-group">
                <span className="book-setting-label">
                  Brilho ({Math.round(prefs.brightness * 100)}%)
                </span>
                <input
                  type="range"
                  min={0.5}
                  max={1}
                  step={0.05}
                  value={prefs.brightness}
                  onChange={(e) => onSetPrefs({ brightness: Number(e.target.value) })}
                />
              </label>
            </div>
          </aside>
        )}

        {(panel === 'contents' || panel === 'stats') && (
          <aside className="book-panel" aria-label="Painel do livro">
            <div className="book-panel-head">
              <span>{panel === 'contents' ? 'Conteúdo' : 'Estatísticas'}</span>
              <button type="button" className="book-icon-btn" aria-label="Fechar" onClick={() => setPanel(null)}>
                <CloseIcon size={14} />
              </button>
            </div>

            {panel === 'contents' && (
              <div className="book-contents">
                <div className="book-contents-hero">
                  <button
                    type="button"
                    className="book-contents-cover-btn"
                    onClick={onOpenCoverModal}
                    title={readOnly ? 'Ver detalhes do livro' : 'Capa e detalhes do livro'}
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
                      {pct}% · Pág. {pageInfo.page}/{pageInfo.total}
                      {secondsLeft !== null ? ` · ${formatDuration(secondsLeft)}` : ''}
                    </span>
                    <button type="button" className="book-contents-edit-link" onClick={onOpenCoverModal}>
                      <EditIcon size={12} />
                      <span>{readOnly ? 'Ver detalhes' : 'Capa e detalhes'}</span>
                    </button>
                  </div>
                </div>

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
                    Notas{data.marks.length > 0 ? ` (${data.marks.length})` : ''}
                  </button>
                </div>

                {contentsTab === 'toc' && (
                  <div className="book-contents-pane">
                    {outline.length === 0 ? (
                      <p className="book-stats-note">
                        Este PDF não possui sumário embutido. Use o seletor de páginas ou a barra inferior para navegar.
                      </p>
                    ) : (
                      <ol className="book-toc">
                        {outline.map((entry, idx) => {
                          const isCurrent = entry.label === currentOutlineLabel && entry.page <= currentPage;
                          return (
                            <li key={`${entry.page}-${idx}`}>
                              <button
                                type="button"
                                className={`book-toc-item${isCurrent ? ' is-current' : entry.page < currentPage ? ' is-past' : ''}`}
                                style={{ paddingLeft: 12 + entry.depth * 14 }}
                                onClick={() => {
                                  handlePageChange(entry.page);
                                  setPanel(null);
                                }}
                              >
                                <span className="book-toc-label">{entry.label}</span>
                                <span className="book-toc-page">{entry.page}</span>
                              </button>
                            </li>
                          );
                        })}
                      </ol>
                    )}
                  </div>
                )}

                {contentsTab === 'bookmarks' && (
                  <div className="book-contents-pane">
                    {canSaveProgress && (
                      <div className="book-bm-quick">
                        <button type="button" className="book-text-btn" onClick={toggleBookmark}>
                          {isCurrentBookmarked
                            ? `Remover marcador da pág. ${currentPage}`
                            : `Marcar página ${currentPage}`}
                        </button>
                      </div>
                    )}
                    {data.bookmarks.length === 0 ? (
                      <p className="book-stats-note">Nenhum marcador ainda.</p>
                    ) : (
                      <ul className="book-bookmarks">
                        {data.bookmarks.map((bm) => (
                          <li key={bm.id} className="book-bookmark-row">
                            <button
                              type="button"
                              className="book-bookmark-go"
                              onClick={() => {
                                handlePageChange(bm.spineIndex + 1);
                                setPanel(null);
                              }}
                            >
                              <strong>{bm.label || `Página ${bm.spineIndex + 1}`}</strong>
                              {bm.chapter && <span>{bm.chapter}</span>}
                            </button>
                            {canSaveProgress && (
                              <button
                                type="button"
                                className="book-icon-btn"
                                aria-label="Remover marcador"
                                onClick={() =>
                                  onCommit(
                                    (d) => ({ ...d, bookmarks: d.bookmarks.filter((x) => x.id !== bm.id) }),
                                    true,
                                  )
                                }
                              >
                                <TrashIcon size={14} />
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {contentsTab === 'notes' && (
                  <div className="book-contents-pane">
                    {data.marks.length === 0 ? (
                      <p className="book-stats-note">
                        Selecione qualquer trecho no PDF para salvar como nota, enviar ao fichamento ou virar flashcard.
                      </p>
                    ) : (
                      <ul className="book-bookmarks">
                        {data.marks.map((m) => (
                          <li key={m.id} className="book-bookmark-row">
                            <button
                              type="button"
                              className="book-bookmark-go"
                              onClick={() => {
                                handlePageChange(m.spineIndex + 1);
                                setPanel(null);
                              }}
                            >
                              <strong>“{m.quote.slice(0, 140)}{m.quote.length > 140 ? '…' : ''}”</strong>
                              <span>
                                {m.chapter ? `${m.chapter} · ` : ''}Pág. {m.spineIndex + 1}
                              </span>
                            </button>
                            {canSaveProgress && (
                              <button
                                type="button"
                                className="book-icon-btn"
                                aria-label="Excluir nota"
                                onClick={() =>
                                  onCommit(
                                    (d) => ({ ...d, marks: d.marks.filter((x) => x.id !== m.id) }),
                                    true,
                                  )
                                }
                              >
                                <TrashIcon size={14} />
                              </button>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}

            {panel === 'stats' && (
              <div className="book-stats">
                <div className="book-stats-hero">
                  <button
                    type="button"
                    className="book-stats-cover-btn"
                    onClick={onOpenCoverModal}
                    title={readOnly ? 'Ver detalhes do livro' : 'Capa e detalhes do livro'}
                  >
                    <BookCover src={data.coverSrc} title={bookTitle} author={data.author} size="md" />
                  </button>
                  <div className="book-stats-meta">
                    <strong>{bookTitle}</strong>
                    {data.author && <span>{data.author}</span>}
                    <span className="book-stats-file">
                      {data.fileName} · {formatFileSize(data.fileSize)}
                    </span>
                  </div>
                </div>

                <div className="book-stats-progress">
                  <div className="book-stats-bar">
                    <span style={{ width: `${pct}%` }} />
                  </div>
                  <div className="book-stats-progress-row">
                    <span>{data.stats.finishedAt ? 'Concluído' : `${pct}% lido`}</span>
                    <span>
                      Página {pageInfo.page} de {pageInfo.total}
                    </span>
                  </div>
                </div>

                <dl className="book-stats-grid">
                  {data.stats.totalSeconds > 0 && (
                    <div>
                      <dt>Tempo de leitura</dt>
                      <dd>{formatDuration(data.stats.totalSeconds)}</dd>
                    </div>
                  )}
                  {todaySecs > 0 && (
                    <div>
                      <dt>Hoje</dt>
                      <dd>{formatDuration(todaySecs)}</dd>
                    </div>
                  )}
                  {secondsLeft !== null && (
                    <div>
                      <dt>Para terminar</dt>
                      <dd>{formatDuration(secondsLeft)}</dd>
                    </div>
                  )}
                  {streak > 0 && (
                    <div>
                      <dt>Sequência</dt>
                      <dd>{streak} {streak === 1 ? 'dia' : 'dias'}</dd>
                    </div>
                  )}
                  {data.bookmarks.length > 0 && (
                    <div>
                      <dt>Marcadores</dt>
                      <dd>{data.bookmarks.length}</dd>
                    </div>
                  )}
                  {data.marks.length > 0 && (
                    <div>
                      <dt>Notas salvas</dt>
                      <dd>{data.marks.length}</dd>
                    </div>
                  )}
                </dl>

                {days14.some((d) => d.secs > 0) && (
                  <div className="book-stats-days" aria-label="Minutos lidos nos últimos 14 dias">
                    {days14.map((d) => (
                      <div key={d.key} className="book-stats-day" title={`${d.key}: ${formatDuration(d.secs)}`}>
                        <span
                          className="book-stats-day-bar"
                          style={{ height: `${Math.max(d.secs > 0 ? 8 : 2, (d.secs / maxSecs) * 100)}%` }}
                        />
                        <span className="book-stats-day-label">{d.label}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="book-stats-actions">
                  <button type="button" className="book-text-btn" onClick={onOpenCoverModal}>
                    {readOnly ? 'Ver capa e detalhes' : 'Editar capa e detalhes'}
                  </button>
                  {canSaveProgress && (
                    <button
                      type="button"
                      className="book-text-btn"
                      onClick={() =>
                        onCommit(
                          (d) => ({
                            ...d,
                            stats: {
                              ...d.stats,
                              finishedAt: d.stats.finishedAt ? null : Date.now(),
                            },
                          }),
                          true,
                        )
                      }
                    >
                      {data.stats.finishedAt ? 'Marcar como não lido' : 'Marcar como concluído'}
                    </button>
                  )}
                  <button
                    type="button"
                    className="book-text-btn"
                    onClick={() => {
                      handlePageChange(1);
                      setPanel(null);
                    }}
                  >
                    Recomeçar do início
                  </button>
                  {!readOnly && (
                    <button type="button" className="book-text-btn" onClick={onReplaceFile}>
                      Trocar arquivo
                    </button>
                  )}
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      <footer className="book-foot book-pdf-foot">
        <button
          type="button"
          className="book-icon-btn"
          disabled={currentPage <= 1}
          aria-label="Página anterior"
          onClick={() => handlePageChange(currentPage - 1)}
        >
          <ChevronLeftIcon size={16} />
        </button>
        <input
          type="range"
          className="book-scrubber"
          min={1}
          max={Math.max(1, pageCount)}
          value={currentPage}
          aria-label="Progresso da leitura do PDF"
          onChange={(e) => handlePageChange(Number(e.target.value))}
        />
        <button
          type="button"
          className="book-icon-btn"
          disabled={currentPage >= pageCount}
          aria-label="Próxima página"
          onClick={() => handlePageChange(currentPage + 1)}
        >
          <ChevronRightIcon size={16} />
        </button>
        <span className="book-foot-meta">
          Pág. {currentPage}/{pageCount} · {pct}%
          {secondsLeft !== null ? ` · ${formatDuration(secondsLeft)}` : ''}
        </span>
      </footer>

      {coverModalEl}
    </div>
  );
}
