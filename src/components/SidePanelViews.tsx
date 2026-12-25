import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { getSafeActivityNoteLabel } from '../lib/activityLog';
import { BOOK_FILE_ACCEPT, formatDuration, isBookFile } from '../lib/bookData';
import {
  countBookStatuses,
  filterBooks,
  getBookSummaryFromNote,
  listWorkspaceBooks,
  sortBooks,
  type BookShelfStatus,
} from '../lib/bookLibrary';
import { getNotePageType, getNoteSearchableText } from '../lib/pageTypes';
import { getPlainExcerpt } from '../lib/plainExcerpt';
import { getSearchSnippet, splitHighlightParts } from '../lib/search';
import { rankSearchResults } from '../lib/sidePanel';
import type { Note } from '../types/note';
import { BookCover } from './BookCover';
import { BookCoverSearchModal, type BookMetaDraft } from './BookCoverSearchModal';
import {
  BookOpenIcon,
  CloseIcon,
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
                        <LockIcon size={14} />
                      ) : note.icon ? (
                        <NoteIcon value={note.icon} size={14} />
                      ) : bookInfo?.coverSrc ? (
                        <BookCover src={bookInfo.coverSrc} title={bookInfo.title} size="xs" />
                      ) : (
                        <PageTypeIcon type={pageType} size={14} />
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
    const files = Array.from(e.target.files ?? []).filter(isBookFile);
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
              title="Importar EPUB ou PDF"
              aria-label="Importar EPUB ou PDF"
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
            Importe arquivos EPUB ou PDF, ou busque um livro online para montar sua estante.
          </p>
          {!readOnly && (
            <div className="side-books-empty-actions">
              {onImportEpubFiles && (
                <button
                  type="button"
                  className="library-ghost-btn"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <UploadIcon size={14} />
                  <span>Importar livro</span>
                </button>
              )}
              {onCreateBookFromMeta && (
                <button
                  type="button"
                  className="library-ghost-btn"
                  onClick={() => setSearchModalOpen(true)}
                >
                  <SearchIcon size={14} />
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
                        ? 'Sem arquivo'
                        : book.status === 'finished'
                          ? 'Concluído'
                          : pct > 0
                            ? `${pct}% lido${book.secondsLeft !== null ? ` · ${formatDuration(book.secondsLeft)}` : ''}`
                            : book.format === 'pdf'
                              ? 'PDF · Não iniciado'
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
        accept={BOOK_FILE_ACCEPT}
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
