import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useBackLayer } from '../hooks/useBackLayer';
import { useMediaUrl } from '../hooks/useMediaUrl';
import { getSafeActivityNoteLabel } from '../lib/activityLog';
import { formatDuration } from '../lib/bookData';
import {
  countBookStatuses,
  filterBooks,
  getBookSummaryFromNote,
  listWorkspaceBooks,
  sortBooks,
  type BookShelfStatus,
} from '../lib/bookLibrary';
import {
  inspectWorkspaceMedia,
  type MediaDiagnosticItem,
} from '../lib/mediaDiagnostics';
import { downloadMediaSrc, formatFileSize } from '../lib/mediaStore';
import { getNotePageType, getNoteSearchableText } from '../lib/pageTypes';
import { getPlainExcerpt } from '../lib/plainExcerpt';
import { getSearchSnippet, splitHighlightParts } from '../lib/search';
import { rankSearchResults } from '../lib/sidePanel';
import { fade, recentTap, springTiming, springTranslate, springsOn } from '../lib/motion/runtime';
import type { Note } from '../types/note';
import { BookCover } from './BookCover';
import { BookCoverSearchModal, type BookMetaDraft } from './BookCoverSearchModal';
import {
  BookOpenIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  DownloadIcon,
  LockIcon,
  MaximizeIcon,
  PlusIcon,
  SearchIcon,
  UploadIcon,
} from './Icons';
import { NoteIcon } from './NoteIcon';
import { PageTypeIcon } from './PageTypeIcon';

/* ───────────────────────────── Search ───────────────────────────── */

interface SearchViewProps {
  /** Pages that match the current query and tag (already filtered). */
  results: Note[];
  query: string;
  tag: string | null;
  allTags: string[];
  unlockedIds: Set<string>;
  activeNoteId: string | null;
  /** Bumped by the app when the view is (re)opened, to focus the field. */
  focusToken: number;
  onQueryChange: (value: string) => void;
  onTagChange: (tag: string | null) => void;
  onSelectNote: (id: string) => void;
}

const MAX_RESULTS = 60;

function Highlight({ text, query }: { text: string; query: string }) {
  return (
    <>
      {splitHighlightParts(text, query).map((part, i) =>
        part.highlight ? (
          <mark key={i} className="search-hit">
            {part.text}
          </mark>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </>
  );
}

/**
 * Search across every page, shown in the side panel. It shares the app's
 * search query and #tag filter, so clicking a #tag in a note lands here.
 */
export function SearchView({
  results,
  query,
  tag,
  allTags,
  unlockedIds,
  activeNoteId,
  focusToken,
  onQueryChange,
  onTagChange,
  onSelectNote,
}: SearchViewProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const active = Boolean(query.trim() || tag);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusToken]);

  const ranked = useMemo(
    () =>
      active
        ? rankSearchResults(results, query, (n) => getSafeActivityNoteLabel(n, unlockedIds))
        : [],
    [active, results, query, unlockedIds],
  );
  const shown = ranked.slice(0, MAX_RESULTS);

  return (
    <div className="side-view side-search">
      <div className="side-search-field">
        <SearchIcon size={14} />
        <input
          ref={inputRef}
          type="search"
          placeholder="Buscar em todas as páginas"
          aria-label="Buscar em todas as páginas"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && shown[0]) onSelectNote(shown[0].id);
            if (e.key === 'Escape' && query) {
              e.stopPropagation();
              onQueryChange('');
            }
          }}
        />
        {query && (
          <button
            type="button"
            className="side-icon-btn"
            onClick={() => {
              onQueryChange('');
              inputRef.current?.focus();
            }}
            aria-label="Limpar busca"
          >
            <CloseIcon size={12} />
          </button>
        )}
      </div>

      {allTags.length > 0 && (
        <div className="side-search-tags" role="group" aria-label="Filtrar por tag">
          {allTags.map((t) => (
            <button
              key={t}
              type="button"
              className={`side-tag${tag === t ? ' is-active' : ''}`}
              aria-pressed={tag === t}
              onClick={() => onTagChange(tag === t ? null : t)}
            >
              #{t}
            </button>
          ))}
        </div>
      )}

      {!active ? (
        <p className="side-view-hint">
          Digite para buscar em títulos e no conteúdo de todas as páginas, ou escolha uma #tag.
          <br />
          <span className="side-view-hint-kbd">Ctrl+K</span> abre a paleta de comandos.
        </p>
      ) : (
        <>
          <div className="side-view-count" role="status">
            {ranked.length === 0
              ? 'Nenhuma página encontrada'
              : ranked.length === 1
                ? '1 página'
                : `${ranked.length} páginas${ranked.length > MAX_RESULTS ? ` · mostrando ${MAX_RESULTS}` : ''}`}
          </div>
          <ul className="side-search-results">
            {shown.map((note) => {
              const locked = Boolean(note.lock) && !unlockedIds.has(note.id);
              const title = getSafeActivityNoteLabel(note, unlockedIds);
              const snippet =
                !locked && query.trim()
                  ? getSearchSnippet(getPlainExcerpt(getNoteSearchableText(note), 6000), query)
                  : null;
              const pageType = getNotePageType(note);
              const bookInfo =
                !locked && pageType === 'book' && !note.icon
                  ? getBookSummaryFromNote(note, unlockedIds)
                  : null;
              return (
                <li key={note.id}>
                  <button
                    type="button"
                    className={`side-search-result${note.id === activeNoteId ? ' is-active' : ''}`}
                    data-opens={`note:${note.id}`}
                    onClick={() => onSelectNote(note.id)}
                  >
                    <span className="side-search-result-icon" aria-hidden="true">
                      {locked ? (
                        <LockIcon size={13} />
                      ) : note.icon ? (
                        <NoteIcon value={note.icon} size={14} />
                      ) : bookInfo?.coverSrc ? (
                        <BookCover src={bookInfo.coverSrc} title={bookInfo.title} size="xs" />
                      ) : (
                        <PageTypeIcon type={pageType} size={13} />
                      )}
                    </span>
                    <span className="side-search-result-main">
                      <span className="side-search-result-title">
                        <Highlight text={title} query={query} />
                      </span>
                      {snippet && (
                        <span className="side-search-result-snippet">
                          {snippet.before}
                          <mark className="search-hit">{snippet.match}</mark>
                          {snippet.after}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

/* ─────────────────────── Shared media loading ─────────────────────── */

export function useWorkspaceMedia(notes: Note[], unlockedIds: Set<string>) {
  const [items, setItems] = useState<MediaDiagnosticItem[] | null>(null);
  const [error, setError] = useState(false);
  const seq = useRef(0);
  const latest = useRef({ notes, unlockedIds });
  latest.current = { notes, unlockedIds };

  const load = useCallback(async () => {
    const id = ++seq.current;
    setError(false);
    try {
      const report = await inspectWorkspaceMedia(latest.current.notes, latest.current.unlockedIds);
      if (id === seq.current) setItems(report.items);
    } catch {
      if (id === seq.current) setError(true);
    }
  }, []);

  // Read once when the view opens, and again when pages are added, removed,
  // locked or unlocked; plain typing in a page does not trigger a rescan.
  const shapeKey = `${notes.length}:${unlockedIds.size}`;
  useEffect(() => {
    void load();
  }, [load, shapeKey]);

  useEffect(() => () => {
    seq.current++;
  }, []);

  return { items, error, reload: load };
}

/* ──────────────────────────── Image viewer ──────────────────────────── */

/** Full-size image viewer used by the Gallery screen. */

/**
 * The thumbnail an image was opened from: of the visible thumbnails for it
 * (the panel and the full gallery can both show one), the nearest the tap.
 */
function findThumb(id: string): HTMLElement | null {
  const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id;
  const visible = Array.from(
    document.querySelectorAll<HTMLElement>(`[data-media-thumb="${escaped}"]`),
  ).filter((el) => {
    const r = el.getBoundingClientRect();
    return (
      r.width > 0 &&
      r.height > 0 &&
      r.bottom > 0 &&
      r.right > 0 &&
      r.top < window.innerHeight &&
      r.left < window.innerWidth
    );
  });
  if (visible.length <= 1) return visible[0] ?? null;
  const tap = recentTap(5000);
  if (!tap) return visible[0];
  let best = visible[0];
  let bestDistance = Infinity;
  for (const el of visible) {
    const r = el.getBoundingClientRect();
    const distance = Math.hypot(r.left + r.width / 2 - tap.x, r.top + r.height / 2 - tap.y);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = el;
    }
  }
  return best;
}

/**
 * Zooms the viewer's image between a thumbnail's box and its own, cropped
 * the way the thumbnail crops it, so it reads as the same picture growing.
 */
function zoomImage(img: HTMLElement, thumb: DOMRect, opening: boolean): Animation | null {
  const box = img.getBoundingClientRect();
  if (!box.width || !box.height || !thumb.width || !thumb.height) return null;
  const scale = Math.max(thumb.width / box.width, thumb.height / box.height);
  const dx = thumb.left + thumb.width / 2 - (box.left + box.width / 2);
  const dy = thumb.top + thumb.height / 2 - (box.top + box.height / 2);
  const insetX = Math.max(0, (box.width - thumb.width / scale) / 2);
  const insetY = Math.max(0, (box.height - thumb.height / scale) / 2);
  const small = {
    transform: `translate(${dx}px, ${dy}px) scale(${scale})`,
    clipPath: `inset(${insetY}px ${insetX}px round ${8 / scale}px)`,
  };
  const full = { transform: 'translate(0px, 0px) scale(1)', clipPath: 'inset(0px 0px round 4px)' };
  return img.animate(opening ? [small, full] : [full, small], {
    ...springTiming(opening ? 'pop' : 'exit'),
    fill: opening ? 'none' : 'forwards',
  });
}

const BACKDROP_SHOWN = 'rgba(0, 0, 0, 0.86)';
const BACKDROP_HIDDEN = 'rgba(0, 0, 0, 0)';

export function Lightbox({
  items,
  index,
  onIndex,
  onClose,
  onSelectNote,
  onNotify,
}: {
  items: MediaDiagnosticItem[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  onSelectNote: (id: string) => void;
  onNotify?: (msg: string) => void;
}) {
  const item = items[index];
  const { url } = useMediaUrl(item && !item.encrypted ? item.src : '');
  const rootRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const shownRef = useRef(false);
  const closingRef = useRef(false);
  const stepDirRef = useRef<1 | -1>(1);
  const animated = springsOn();

  const step = useCallback(
    (dir: 1 | -1) => {
      stepDirRef.current = dir;
      onIndex((index + dir + items.length) % items.length);
    },
    [index, items.length, onIndex],
  );

  // The dark backdrop and the info bar come in while the picture zooms.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || !springsOn()) return;
    root.animate([{ backgroundColor: BACKDROP_HIDDEN }, { backgroundColor: BACKDROP_SHOWN }], {
      duration: 280,
      easing: 'cubic-bezier(0.2, 0, 0, 1)',
    });
    const bar = root.querySelector<HTMLElement>('.side-lightbox-bar');
    if (bar) {
      springTranslate(bar, 'y', 28, 0, 'move');
      fade(bar, 0, 1, 260);
    }
  }, []);

  /** Shrinks the picture back into its thumbnail (or away), then closes. */
  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    const root = rootRef.current;
    if (!root || !springsOn()) {
      onClose();
      return;
    }
    closingRef.current = true;
    root.style.pointerEvents = 'none';
    const img = imgRef.current;
    const thumb = item ? findThumb(item.id) : null;
    let leaving: Animation | null = null;
    if (img && thumb) {
      thumb.style.visibility = 'hidden';
      leaving = zoomImage(img, thumb.getBoundingClientRect(), false);
    } else if (img) {
      leaving = img.animate([{ opacity: 1, scale: '1' }, { opacity: 0, scale: '0.9' }], {
        ...springTiming('exit'),
        fill: 'forwards',
      });
    }
    root.animate([{ backgroundColor: BACKDROP_SHOWN }, { backgroundColor: BACKDROP_HIDDEN }], {
      duration: 240,
      easing: 'cubic-bezier(0.4, 0, 1, 1)',
      fill: 'forwards',
    });
    root.querySelector<HTMLElement>('.side-lightbox-bar')?.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 160,
      fill: 'forwards',
    });
    const done = () => {
      if (thumb) thumb.style.visibility = '';
      onClose();
    };
    if (leaving) leaving.finished.then(done, done);
    else window.setTimeout(done, 240);
  }, [item, onClose]);

  const onImageReady = () => {
    const img = imgRef.current;
    if (!img) return;
    delete img.dataset.pending;
    if (!springsOn() || closingRef.current || !item) return;
    if (!shownRef.current) {
      shownRef.current = true;
      const thumb = findThumb(item.id);
      const opening = thumb ? zoomImage(img, thumb.getBoundingClientRect(), true) : null;
      if (thumb && opening) {
        thumb.style.visibility = 'hidden';
        const restore = () => {
          thumb.style.visibility = '';
        };
        opening.finished.then(restore, restore);
      } else {
        img.animate([{ scale: '0.92' }, { scale: '1' }], springTiming('pop'));
        fade(img, 0, 1, 200);
      }
      return;
    }
    // Paging: the next picture slides in from the side it came from.
    springTranslate(img, 'x', 56 * stepDirRef.current, 0, 'glide');
    fade(img, 0, 1, 180);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (closingRef.current) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        requestClose();
      } else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [requestClose, step]);

  // Android's back closes the lightbox, like Escape.
  useBackLayer(Boolean(item), () => {
    if (!closingRef.current) requestClose();
  });

  if (!item) return null;
  return (
    <div
      ref={rootRef}
      className="side-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
      onClick={requestClose}
    >
      <div className="side-lightbox-stage" onClick={(e) => e.stopPropagation()}>
        {url ? (
          <img
            key={item.id}
            ref={imgRef}
            src={url}
            alt={item.name}
            data-pending={animated ? '' : undefined}
            onLoad={onImageReady}
            onError={onImageReady}
          />
        ) : (
          <div className="side-lightbox-locked">
            <LockIcon size={18} />
            <span>Imagem protegida: abra a página para ver.</span>
          </div>
        )}
      </div>
      <div className="side-lightbox-bar" onClick={(e) => e.stopPropagation()}>
        <div className="side-lightbox-info">
          <strong>{item.name}</strong>
          <span>
            {formatFileSize(item.size)} · {index + 1} de {items.length}
          </span>
        </div>
        <div className="side-lightbox-notes">
          {item.referencedByNotes.slice(0, 3).map((ref) => (
            <button
              key={ref.id}
              type="button"
              className="side-lightbox-note"
              onClick={() => {
                onClose();
                onSelectNote(ref.id);
              }}
            >
              Abrir “{ref.title}”
            </button>
          ))}
        </div>
        <div className="side-lightbox-actions">
          {items.length > 1 && (
            <>
              <button type="button" className="side-icon-btn" onClick={() => step(-1)} aria-label="Imagem anterior">
                <ChevronLeftIcon size={16} />
              </button>
              <button type="button" className="side-icon-btn" onClick={() => step(1)} aria-label="Próxima imagem">
                <ChevronRightIcon size={16} />
              </button>
            </>
          )}
          {!item.encrypted && (
            <button
              type="button"
              className="side-icon-btn"
              aria-label="Baixar imagem"
              onClick={() => {
                downloadMediaSrc(item.src, item.name).catch(() =>
                  onNotify?.('Não foi possível baixar a imagem.'),
                );
              }}
            >
              <DownloadIcon size={15} />
            </button>
          )}
          <button type="button" className="side-icon-btn" onClick={requestClose} aria-label="Fechar">
            <CloseIcon size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────────── Bookshelf ───────────────────────────── */

interface BooksViewProps {
  notes: Note[];
  unlockedIds: Set<string>;
  activeNoteId: string | null;
  readOnly: boolean;
  onSelectNote: (id: string) => void;
  onOpenFull?: () => void;
  onImportEpubFiles?: (files: File[]) => void;
  onCreateBookFromMeta?: (meta: BookMetaDraft) => void;
  onNotify?: (msg: string) => void;
}

const SIDE_BOOK_FILTERS: { id: BookShelfStatus; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'reading', label: 'Lendo' },
  { id: 'unread', label: 'Novos' },
  { id: 'finished', label: 'Lidos' },
];

/** Visual bookshelf side panel with covers, local filtering, and quick book creation. */
export function BooksView({
  notes,
  unlockedIds,
  activeNoteId,
  readOnly,
  onSelectNote,
  onOpenFull,
  onImportEpubFiles,
  onCreateBookFromMeta,
  onNotify,
}: BooksViewProps) {
  const [filter, setFilter] = useState('');
  const [status, setStatus] = useState<BookShelfStatus>('all');
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const allBooks = useMemo(
    () => listWorkspaceBooks(notes, unlockedIds),
    [notes, unlockedIds],
  );
  const counts = useMemo(() => countBookStatuses(allBooks), [allBooks]);
  const visible = useMemo(
    () => sortBooks(filterBooks(allBooks, filter, status), 'recent'),
    [allBooks, filter, status],
  );

  const handleFilesSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).filter(
      (f) => /\.epub$/i.test(f.name) || f.type === 'application/epub+zip',
    );
    e.target.value = '';
    if (files.length > 0) onImportEpubFiles?.(files);
  };

  return (
    <div className="side-view side-books">
      <div className="side-search-field">
        <SearchIcon size={14} />
        <input
          type="search"
          placeholder="Filtrar livros ou autores…"
          aria-label="Filtrar livros"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        {filter && (
          <button
            type="button"
            className="side-icon-btn"
            aria-label="Limpar filtro"
            onClick={() => setFilter('')}
          >
            <CloseIcon size={12} />
          </button>
        )}
      </div>

      <div className="side-view-count side-view-count--bar" role="status">
        <span>
          {allBooks.length === 1 ? '1 livro' : `${allBooks.length} livros`}
        </span>
        <span className="side-view-bar-actions">
          {!readOnly && onImportEpubFiles && (
            <button
              type="button"
              className="side-icon-btn"
              title="Importar EPUB"
              aria-label="Importar EPUB"
              onClick={() => fileInputRef.current?.click()}
            >
              <UploadIcon size={12} />
            </button>
          )}
          {!readOnly && onCreateBookFromMeta && (
            <button
              type="button"
              className="side-icon-btn"
              title="Buscar livro online"
              aria-label="Buscar livro online"
              onClick={() => setSearchModalOpen(true)}
            >
              <PlusIcon size={12} />
            </button>
          )}
          {onOpenFull && (
            <button
              type="button"
              className="side-open-full"
              onClick={onOpenFull}
              title="Abrir estante em tela cheia"
            >
              <MaximizeIcon size={12} />
              <span>Estante</span>
            </button>
          )}
        </span>
      </div>

      {allBooks.length > 0 && (
        <div className="side-books-pills" role="group" aria-label="Filtrar por status">
          {SIDE_BOOK_FILTERS.filter((f) => f.id === 'all' || counts[f.id] > 0).map((f) => (
            <button
              key={f.id}
              type="button"
              className={`side-tag${status === f.id ? ' is-active' : ''}`}
              aria-pressed={status === f.id}
              onClick={() => setStatus(f.id)}
            >
              {f.label} ({counts[f.id]})
            </button>
          ))}
        </div>
      )}

      {allBooks.length === 0 ? (
        <div className="side-books-empty">
          <BookOpenIcon size={20} />
          <p className="side-view-hint">
            Importe arquivos EPUB ou busque um livro online para montar sua estante.
          </p>
          {!readOnly && (
            <div className="side-books-empty-actions">
              {onImportEpubFiles && (
                <button
                  type="button"
                  className="library-ghost-btn"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <UploadIcon size={12} />
                  <span>Importar EPUB</span>
                </button>
              )}
              {onCreateBookFromMeta && (
                <button
                  type="button"
                  className="library-ghost-btn"
                  onClick={() => setSearchModalOpen(true)}
                >
                  <SearchIcon size={12} />
                  <span>Buscar online</span>
                </button>
              )}
            </div>
          )}
        </div>
      ) : visible.length === 0 ? (
        <p className="side-view-hint">Nenhum livro encontrado para esse filtro.</p>
      ) : (
        <ul className="side-books-list">
          {visible.map((book) => {
            const pct = Math.round(book.progress * 100);
            const active = book.noteId === activeNoteId;
            return (
              <li key={book.noteId}>
                <button
                  type="button"
                  className={`side-book-row${active ? ' is-active' : ''}`}
                  data-opens={`note:${book.noteId}`}
                  onClick={() => onSelectNote(book.noteId)}
                >
                  <BookCover
                    src={book.coverSrc}
                    title={book.title}
                    author={book.author}
                    size="sm"
                  />
                  <span className="side-book-info">
                    <span className="side-book-title">{book.title}</span>
                    {book.author && <span className="side-book-author">{book.author}</span>}
                    <span className="side-book-meta">
                      {!book.hasFile
                        ? 'Sem EPUB'
                        : book.status === 'finished'
                          ? 'Concluído'
                          : pct > 0
                            ? `${pct}% lido${book.secondsLeft !== null ? ` · ${formatDuration(book.secondsLeft)}` : ''}`
                            : 'Não iniciado'}
                    </span>
                    {book.hasFile && pct > 0 && (
                      <span className="side-book-progress" aria-hidden="true">
                        <span style={{ width: `${pct}%` }} />
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".epub,application/epub+zip"
        hidden
        onChange={handleFilesSelected}
      />

      {onCreateBookFromMeta && (
        <BookCoverSearchModal
          open={searchModalOpen}
          mode="create"
          readOnly={readOnly}
          onCreateBook={(meta) => onCreateBookFromMeta(meta)}
          onNotify={onNotify}
          onClose={() => setSearchModalOpen(false)}
        />
      )}
    </div>
  );
}
