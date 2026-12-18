import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useMediaUrl } from '../hooks/useMediaUrl';
import { getSafeActivityNoteLabel } from '../lib/activityLog';
import { formatDuration } from '../lib/bookData';
import {
  countBookStatuses,
  filterBooks,
  getBookSummaryFromNote,
  listWorkspaceBooks,
  sortBooks,
  type BookNoteSummary,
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
import {
  groupWorkspaceFiles,
  fileBadgeOf,
  listGalleryImages,
  rankSearchResults,
} from '../lib/sidePanel';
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
  RefreshCwIcon,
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

export function usedIn(item: MediaDiagnosticItem): string {
  const refs = item.referencedByNotes;
  if (refs.length === 0) return '';
  return refs.length === 1 ? refs[0].title : `${refs[0].title} +${refs.length - 1}`;
}

function MediaToolbar({
  label,
  onReload,
  onOpenFull,
  fullLabel,
}: {
  label: string;
  onReload: () => void;
  onOpenFull?: () => void;
  fullLabel: string;
}) {
  return (
    <div className="side-view-count side-view-count--bar" role="status">
      <span>{label}</span>
      <span className="side-view-bar-actions">
        <button type="button" className="side-icon-btn" onClick={onReload} title="Atualizar" aria-label="Atualizar">
          <RefreshCwIcon size={12} />
        </button>
        {onOpenFull && (
          <button type="button" className="side-open-full" onClick={onOpenFull} title={fullLabel}>
            <MaximizeIcon size={12} />
            <span>Tela cheia</span>
          </button>
        )}
      </span>
    </div>
  );
}

/* ───────────────────────────── Gallery ───────────────────────────── */

interface MediaViewProps {
  notes: Note[];
  unlockedIds: Set<string>;
  onSelectNote: (id: string) => void;
  onNotify?: (msg: string) => void;
  /** Opens the full-page version of this view in the main area. */
  onOpenFull?: () => void;
}

function GalleryThumb({ item, onOpen }: { item: MediaDiagnosticItem; onOpen: () => void }) {
  const { url } = useMediaUrl(item.encrypted ? '' : item.src);
  return (
    <button
      type="button"
      className="side-gallery-thumb"
      onClick={onOpen}
      title={`${item.name}\n${usedIn(item)}`}
      aria-label={`${item.name}, em ${usedIn(item)}`}
    >
      {url ? (
        <img src={url} alt="" loading="lazy" decoding="async" />
      ) : (
        <span className="side-gallery-thumb-empty" aria-hidden="true">
          {item.encrypted ? <LockIcon size={14} /> : null}
        </span>
      )}
    </button>
  );
}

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
  const step = useCallback(
    (dir: number) => onIndex((index + dir + items.length) % items.length),
    [index, items.length, onIndex],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, step]);

  if (!item) return null;
  return (
    <div className="side-lightbox" role="dialog" aria-modal="true" aria-label={item.name} onClick={onClose}>
      <div className="side-lightbox-stage" onClick={(e) => e.stopPropagation()}>
        {url ? (
          <img src={url} alt={item.name} />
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
          <button type="button" className="side-icon-btn" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Every image the visible pages use, as a grid with a full-size viewer. */
export function GalleryView({ notes, unlockedIds, onSelectNote, onNotify, onOpenFull }: MediaViewProps) {
  const { items, error, reload } = useWorkspaceMedia(notes, unlockedIds);
  const images = useMemo(() => (items ? listGalleryImages(items) : []), [items]);
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  if (error) return <p className="side-view-hint">Não foi possível ler as imagens.</p>;
  if (!items) return <p className="side-view-hint">Carregando imagens…</p>;

  return (
    <div className="side-view side-gallery">
      <MediaToolbar
        label={images.length === 1 ? '1 imagem' : `${images.length} imagens`}
        onReload={() => void reload()}
        onOpenFull={onOpenFull}
        fullLabel="Abrir a galeria completa"
      />
      {images.length === 0 ? (
        <p className="side-view-hint">
          As imagens que você colar ou arrastar para as páginas aparecem aqui.
        </p>
      ) : (
        <div className="side-gallery-grid">
          {images.map((item, i) => (
            <GalleryThumb key={item.id} item={item} onOpen={() => setOpenIndex(i)} />
          ))}
        </div>
      )}
      {openIndex !== null && images[openIndex] && (
        <Lightbox
          items={images}
          index={openIndex}
          onIndex={setOpenIndex}
          onClose={() => setOpenIndex(null)}
          onSelectNote={onSelectNote}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}

/* ───────────────────────────── Files ───────────────────────────── */

/** Books, PDFs, audio, video and other attachments, grouped by kind. */
export function FilesView({ notes, unlockedIds, onSelectNote, onNotify, onOpenFull }: MediaViewProps) {
  const { items, error, reload } = useWorkspaceMedia(notes, unlockedIds);
  const [filter, setFilter] = useState('');
  const groups = useMemo(() => (items ? groupWorkspaceFiles(items, filter) : []), [items, filter]);
  const total = groups.reduce((sum, g) => sum + g.items.length, 0);
  const bookInfoById = useMemo(() => {
    const map = new Map<string, BookNoteSummary>();
    for (const n of notes) {
      const info = getBookSummaryFromNote(n, unlockedIds);
      if (info) map.set(n.id, info);
    }
    return map;
  }, [notes, unlockedIds]);

  if (error) return <p className="side-view-hint">Não foi possível ler os arquivos.</p>;
  if (!items) return <p className="side-view-hint">Carregando arquivos…</p>;

  return (
    <div className="side-view side-files">
      <div className="side-search-field">
        <SearchIcon size={14} />
        <input
          type="search"
          placeholder="Filtrar arquivos"
          aria-label="Filtrar arquivos"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
      </div>
      <MediaToolbar
        label={total === 1 ? '1 arquivo' : `${total} arquivos`}
        onReload={() => void reload()}
        onOpenFull={onOpenFull}
        fullLabel="Abrir a tela completa de arquivos"
      />
      {groups.length === 0 ? (
        <p className="side-view-hint">
          {filter.trim()
            ? 'Nenhum arquivo com esse nome.'
            : 'Livros, PDFs, áudios e outros anexos das páginas aparecem aqui.'}
        </p>
      ) : (
        groups.map((group) => (
          <section key={group.id} className="side-files-group" aria-label={group.label}>
            <div className="side-files-group-head">
              <span>{group.label}</span>
              <span>
                {group.items.length} · {formatFileSize(group.bytes)}
              </span>
            </div>
            <ul>
              {group.items.map((item) => {
                const first = item.referencedByNotes[0];
                const bookInfo =
                  group.id === 'books' && first ? bookInfoById.get(first.id) ?? null : null;
                return (
                  <li key={item.id} className="side-file-row">
                    <button
                      type="button"
                      className="side-file-main"
                      onClick={() => first && onSelectNote(first.id)}
                      title={`Abrir ${first?.title ?? ''}`}
                    >
                      {bookInfo ? (
                        <BookCover src={bookInfo.coverSrc} title={bookInfo.title} size="xs" />
                      ) : (
                        <span className={`side-file-badge side-file-badge--${group.id}`}>
                          {fileBadgeOf(item)}
                        </span>
                      )}
                      <span className="side-file-text">
                        <span className="side-file-name">{item.name}</span>
                        <span className="side-file-meta">
                          {formatFileSize(item.size)} · {usedIn(item)}
                        </span>
                      </span>
                    </button>
                    {!item.encrypted && (
                      <button
                        type="button"
                        className="side-icon-btn side-file-download"
                        aria-label={`Baixar ${item.name}`}
                        title="Baixar"
                        onClick={() => {
                          downloadMediaSrc(item.src, item.name).catch(() =>
                            onNotify?.('Não foi possível baixar o arquivo.'),
                          );
                        }}
                      >
                        <DownloadIcon size={13} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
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
