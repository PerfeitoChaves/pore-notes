import '../styles/media-library.css';
import '../styles/books-shelf.css';
import { useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { BOOK_FILE_ACCEPT, formatDuration, isBookFile } from '../lib/bookData';
import {
  countBookStatuses,
  filterBooks,
  listWorkspaceBooks,
  sortBooks,
  type BookShelfItem,
  type BookShelfSort,
  type BookShelfStatus,
} from '../lib/bookLibrary';
import type { Note } from '../types/note';
import { BookCover } from './BookCover';
import { BookCoverSearchModal, type BookMetaDraft } from './BookCoverSearchModal';
import {
  BookOpenIcon,
  CloseIcon,
  ColumnsLayoutIcon,
  EditIcon,
  ListChecksIcon,
  PlusIcon,
  SearchIcon,
  UploadIcon,
} from './Icons';

interface BooksScreenProps {
  notes: Note[];
  unlockedIds: Set<string>;
  readOnly: boolean;
  onSelectNote: (id: string) => void;
  onCreateBlankBook: () => void;
  onImportEpubFiles: (files: File[]) => void;
  onCreateBookFromMeta: (meta: BookMetaDraft) => void;
  onUpdateBookMeta: (noteId: string, meta: BookMetaDraft) => void;
  onNotify?: (msg: string) => void;
}

const STATUS_OPTIONS: { id: BookShelfStatus; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'reading', label: 'Lendo' },
  { id: 'unread', label: 'Não iniciados' },
  { id: 'finished', label: 'Concluídos' },
  { id: 'no-file', label: 'Sem arquivo' },
];

const SORT_LABELS: Record<BookShelfSort, string> = {
  recent: 'Lidos recentemente',
  title: 'Título (A–Z)',
  author: 'Autor (A–Z)',
  progress: 'Maior progresso',
  added: 'Adicionados recentemente',
};

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

function statusBadgeLabel(item: BookShelfItem): string | null {
  if (!item.hasFile) return 'Sem arquivo';
  if (item.status === 'finished') return 'Concluído';
  if (item.progress > 0) return `${Math.round(item.progress * 100)}%`;
  if (item.format === 'pdf') return 'PDF';
  return null;
}

export function BooksScreen({
  notes,
  unlockedIds,
  readOnly,
  onSelectNote,
  onCreateBlankBook,
  onImportEpubFiles,
  onCreateBookFromMeta,
  onUpdateBookMeta,
  onNotify,
}: BooksScreenProps) {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<BookShelfStatus>('all');
  const [sort, setSort] = useState<BookShelfSort>('recent');
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [dragOver, setDragOver] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [editingBook, setEditingBook] = useState<BookShelfItem | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const allBooks = useMemo(
    () => listWorkspaceBooks(notes, unlockedIds),
    [notes, unlockedIds],
  );
  const counts = useMemo(() => countBookStatuses(allBooks), [allBooks]);
  const readingNow = useMemo(
    () => sortBooks(allBooks.filter((b) => b.status === 'reading'), 'recent').slice(0, 6),
    [allBooks],
  );
  const visible = useMemo(
    () => sortBooks(filterBooks(allBooks, query, status), sort),
    [allBooks, query, status, sort],
  );

  const summary = useMemo(() => {
    if (allBooks.length === 0) return 'Sua estante de livros e leituras em EPUB e PDF';
    const parts = [plural(allBooks.length, 'livro', 'livros')];
    if (counts.reading > 0) parts.push(`${counts.reading} em leitura`);
    if (counts.finished > 0) parts.push(plural(counts.finished, 'concluído', 'concluídos'));
    return parts.join(' · ');
  }, [allBooks.length, counts.finished, counts.reading]);

  const handleFilesSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).filter(isBookFile);
    e.target.value = '';
    if (files.length === 0) {
      onNotify?.('Escolha arquivos .epub ou .pdf');
      return;
    }
    onImportEpubFiles(files);
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (readOnly) return;
    const files = Array.from(e.dataTransfer.files).filter(isBookFile);
    if (files.length === 0) {
      onNotify?.('Solte arquivos .epub ou .pdf para importar na estante');
      return;
    }
    onImportEpubFiles(files);
  };

  const showReadingNow =
    readingNow.length > 0 && status === 'all' && !query.trim();

  return (
    <div
      className={`spec-page-scroll books-screen-wrap${dragOver ? ' is-drag' : ''}`}
      onDragOver={(e) => {
        if (!readOnly) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={handleDrop}
    >
      <div className="library-screen books-screen">
        <header className="library-head books-screen-head">
          <div className="library-head-text">
            <h1>Livros</h1>
            <p>{summary}</p>
          </div>
          {!readOnly && (
            <div className="books-head-actions">
              <button
                type="button"
                className="library-ghost-btn"
                onClick={() => setCreateModalOpen(true)}
              >
                <SearchIcon size={14} />
                <span>Buscar online</span>
              </button>
              <button
                type="button"
                className="library-ghost-btn"
                onClick={onCreateBlankBook}
              >
                <PlusIcon size={14} />
                <span>Novo livro</span>
              </button>
              <button
                type="button"
                className="primary-mono-btn"
                onClick={() => fileInputRef.current?.click()}
              >
                <UploadIcon size={14} />
                <span>Importar livro</span>
              </button>
            </div>
          )}
        </header>

        {showReadingNow && (
          <section className="books-reading-strip" aria-label="Lendo agora">
            <div className="books-section-head">
              <h2>Lendo agora</h2>
              <span>{readingNow.length}</span>
            </div>
            <div className="books-reading-cards">
              {readingNow.map((item) => (
                <button
                  key={item.noteId}
                  type="button"
                  className="books-reading-card"
                  data-opens={`note:${item.noteId}`}
                  onClick={() => onSelectNote(item.noteId)}
                >
                  <BookCover
                    src={item.coverSrc}
                    title={item.title}
                    author={item.author}
                    size="sm"
                    loading="eager"
                  />
                  <span className="books-reading-card-info">
                    <strong title={item.title}>{item.title}</strong>
                    <span className="books-reading-card-author">
                      {item.author || 'Autor não informado'}
                    </span>
                    <span className="books-reading-card-bar" aria-hidden="true">
                      <span style={{ width: `${Math.round(item.progress * 100)}%` }} />
                    </span>
                    <span className="books-reading-card-meta">
                      {Math.round(item.progress * 100)}% lido
                      {item.secondsLeft !== null && ` · ${formatDuration(item.secondsLeft)}`}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        <div className="library-toolbar books-toolbar">
          <label className="library-search">
            <SearchIcon size={14} />
            <input
              type="search"
              value={query}
              placeholder="Buscar por título, autor, ISBN, sinopse ou notas…"
              aria-label="Buscar livros"
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className="side-icon-btn"
                onClick={() => setQuery('')}
                aria-label="Limpar busca"
              >
                <CloseIcon size={12} />
              </button>
            )}
          </label>

          <select
            className="library-select"
            value={sort}
            aria-label="Ordenar livros"
            onChange={(e) => setSort(e.target.value as BookShelfSort)}
          >
            {(Object.keys(SORT_LABELS) as BookShelfSort[]).map((key) => (
              <option key={key} value={key}>
                {SORT_LABELS[key]}
              </option>
            ))}
          </select>

          <div className="books-layout-toggle" role="group" aria-label="Modo de exibição">
            <button
              type="button"
              className={layout === 'grid' ? 'is-active' : ''}
              aria-pressed={layout === 'grid'}
              title="Grade de capas"
              aria-label="Grade de capas"
              onClick={() => setLayout('grid')}
            >
              <ColumnsLayoutIcon size={14} />
            </button>
            <button
              type="button"
              className={layout === 'list' ? 'is-active' : ''}
              aria-pressed={layout === 'list'}
              title="Lista"
              aria-label="Lista"
              onClick={() => setLayout('list')}
            >
              <ListChecksIcon size={14} />
            </button>
          </div>
        </div>

        {allBooks.length > 0 && (
          <div className="books-status-pills" role="group" aria-label="Filtrar por leitura">
            {STATUS_OPTIONS.filter((opt) => opt.id === 'all' || counts[opt.id] > 0).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`books-status-pill${status === opt.id ? ' is-active' : ''}`}
                aria-pressed={status === opt.id}
                onClick={() => setStatus(opt.id)}
              >
                <span>{opt.label}</span>
                <span className="books-status-pill-count">{counts[opt.id]}</span>
              </button>
            ))}
          </div>
        )}

        {allBooks.length === 0 ? (
          <div className="library-empty books-empty">
            <span className="books-empty-icon">
              <BookOpenIcon size={28} />
            </span>
            <strong>Nenhum livro na estante ainda</strong>
            <span>
              Importe seus arquivos <strong>.epub</strong> ou <strong>.pdf</strong>, arraste para esta
              tela ou busque livros online para montar sua biblioteca com capas e anotações.
            </span>
            {!readOnly && (
              <div className="books-empty-actions">
                <button
                  type="button"
                  className="primary-mono-btn"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <UploadIcon size={14} />
                  <span>Importar livro</span>
                </button>
                <button
                  type="button"
                  className="library-ghost-btn"
                  onClick={() => setCreateModalOpen(true)}
                >
                  <SearchIcon size={14} />
                  <span>Buscar livro online</span>
                </button>
              </div>
            )}
          </div>
        ) : visible.length === 0 ? (
          <p className="library-empty">Nenhum livro encontrado com esse filtro.</p>
        ) : layout === 'grid' ? (
          <div className="books-grid">
            {visible.map((item) => {
              const badge = statusBadgeLabel(item);
              const pct = Math.round(item.progress * 100);
              return (
                <article key={item.noteId} className="book-shelf-card">
                  <div className="book-shelf-cover-wrap">
                    <button
                      type="button"
                      className="book-shelf-open-cover"
                      data-opens={`note:${item.noteId}`}
                      onClick={() => onSelectNote(item.noteId)}
                      aria-label={`Abrir ${item.title}`}
                    >
                      <BookCover
                        src={item.coverSrc}
                        title={item.title}
                        author={item.author}
                        size="lg"
                      />
                      {badge && (
                        <span
                          className={`book-shelf-badge${item.status === 'finished' ? ' is-done' : !item.hasFile ? ' is-muted' : ''}`}
                        >
                          {badge}
                        </span>
                      )}
                      {item.hasFile && pct > 0 && item.status !== 'finished' && (
                        <span className="book-shelf-progress" aria-hidden="true">
                          <span style={{ width: `${pct}%` }} />
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      className="book-shelf-edit-btn"
                      title="Capa e detalhes"
                      aria-label={`Editar capa e detalhes de ${item.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setEditingBook(item);
                      }}
                    >
                      <EditIcon size={12} />
                    </button>
                  </div>

                  <button
                    type="button"
                    className="book-shelf-meta"
                    data-opens={`note:${item.noteId}`}
                    onClick={() => onSelectNote(item.noteId)}
                  >
                    <strong title={item.title}>{item.title}</strong>
                    <span title={item.author || undefined}>
                      {item.author || (item.hasFile ? (item.format === 'pdf' ? 'PDF' : 'Autor não informado') : 'Sem arquivo')}
                    </span>
                  </button>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="books-list">
            {visible.map((item) => {
              const pct = Math.round(item.progress * 100);
              return (
                <div key={item.noteId} className="books-list-row">
                  <button
                    type="button"
                    className="books-list-main"
                    data-opens={`note:${item.noteId}`}
                    onClick={() => onSelectNote(item.noteId)}
                  >
                    <BookCover
                      src={item.coverSrc}
                      title={item.title}
                      author={item.author}
                      size="sm"
                    />
                    <span className="books-list-text">
                      <strong>{item.title}</strong>
                      <span className="books-list-sub">
                        {[
                          item.format === 'pdf' ? 'PDF' : '',
                          item.author || 'Autor não informado',
                          item.publishedYear,
                          item.marksCount > 0
                            ? `${item.marksCount} ${item.marksCount === 1 ? 'anotação' : 'anotações'}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                  </button>

                  <div className="books-list-right">
                    <span className="books-list-status">
                      {!item.hasFile
                        ? 'Sem arquivo'
                        : item.status === 'finished'
                          ? 'Concluído'
                          : pct > 0
                            ? `${pct}% lido`
                            : 'Não iniciado'}
                    </span>
                    <button
                      type="button"
                      className="library-ghost-btn"
                      onClick={() => setEditingBook(item)}
                    >
                      <EditIcon size={12} />
                      <span>Capa e detalhes</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {dragOver && !readOnly && (
        <div className="books-drop-overlay" aria-hidden="true">
          <div className="books-drop-overlay-card">
            <UploadIcon size={28} />
            <strong>Solte para importar na estante</strong>
            <span>Arquivos .epub e .pdf serão adicionados automaticamente com suas capas.</span>
          </div>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={BOOK_FILE_ACCEPT}
        hidden
        onChange={handleFilesSelected}
      />

      <BookCoverSearchModal
        open={createModalOpen}
        mode="create"
        readOnly={readOnly}
        onCreateBook={(meta) => onCreateBookFromMeta(meta)}
        onNotify={onNotify}
        onClose={() => setCreateModalOpen(false)}
      />

      <BookCoverSearchModal
        open={editingBook !== null}
        mode="edit"
        readOnly={readOnly}
        ownerNoteId={editingBook?.noteId}
        initialMeta={
          editingBook
            ? {
                title: editingBook.title,
                author: editingBook.author,
                coverSrc: editingBook.coverSrc,
                publishedYear: editingBook.publishedYear,
                publisher: editingBook.publisher,
                isbn: editingBook.isbn,
                description: editingBook.description,
              }
            : undefined
        }
        onSaveMeta={(meta) => {
          if (editingBook) onUpdateBookMeta(editingBook.noteId, meta);
        }}
        onNotify={onNotify}
        onClose={() => setEditingBook(null)}
      />
    </div>
  );
}
