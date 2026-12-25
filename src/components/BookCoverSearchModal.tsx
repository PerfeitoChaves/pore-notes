import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useBackLayer } from '../hooks/useBackLayer';
import { usePresence } from '../hooks/usePresence';
import { persistRemoteCover, persistUploadedCover } from '../lib/bookCoverPersist';
import { searchBooksOnline, type BookSearchResult } from '../lib/bookSearch';
import { BookCover } from './BookCover';
import {
  BookOpenIcon,
  CheckIcon,
  CloseIcon,
  GlobeBrowserIcon,
  RefreshCwIcon,
  SearchIcon,
  TrashIcon,
  UploadIcon,
} from './Icons';

export interface BookMetaDraft {
  title: string;
  author: string;
  coverSrc: string;
  publishedYear: string;
  publisher: string;
  isbn: string;
  description: string;
}

interface BookCoverSearchModalProps {
  open: boolean;
  mode: 'create' | 'edit';
  readOnly?: boolean;
  ownerNoteId?: string;
  initialMeta?: Partial<BookMetaDraft>;
  initialQuery?: string;
  canExtractFromEpub?: boolean;
  extractCoverLabel?: string;
  onExtractFromEpub?: () => Promise<string | null>;
  onSaveMeta?: (meta: BookMetaDraft) => void;
  onCreateBook?: (meta: BookMetaDraft) => void;
  onNotify?: (msg: string) => void;
  onClose: () => void;
}

const EMPTY_DRAFT: BookMetaDraft = {
  title: '',
  author: '',
  coverSrc: '',
  publishedYear: '',
  publisher: '',
  isbn: '',
  description: '',
};

export function BookCoverSearchModal({
  open,
  mode,
  readOnly = false,
  ownerNoteId,
  initialMeta,
  initialQuery = '',
  canExtractFromEpub = false,
  extractCoverLabel = 'Extrair do EPUB',
  onExtractFromEpub,
  onSaveMeta,
  onCreateBook,
  onNotify,
  onClose,
}: BookCoverSearchModalProps) {
  const { mounted, stage } = usePresence(open, 200);
  const [draft, setDraft] = useState<BookMetaDraft>(EMPTY_DRAFT);
  const [tab, setTab] = useState<'details' | 'online'>('details');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchWarning, setSearchWarning] = useState<string | null>(null);
  const [results, setResults] = useState<BookSearchResult[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [brokenResultIds, setBrokenResultIds] = useState<Set<string>>(() => new Set());

  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      return;
    }
    const nextDraft: BookMetaDraft = {
      title: initialMeta?.title ?? '',
      author: initialMeta?.author ?? '',
      coverSrc: initialMeta?.coverSrc ?? '',
      publishedYear: initialMeta?.publishedYear ?? '',
      publisher: initialMeta?.publisher ?? '',
      isbn: initialMeta?.isbn ?? '',
      description: initialMeta?.description ?? '',
    };
    setDraft(nextDraft);
    setTab(mode === 'create' ? 'online' : 'details');
    const suggested =
      initialQuery.trim() ||
      [nextDraft.title, nextDraft.author].filter(Boolean).join(' ').trim();
    setQuery(suggested);
    setResults(null);
    setSearchError(null);
    setSearchWarning(null);
    setBusyId(null);
    setBrokenResultIds(new Set());
  }, [
    open,
    mode,
    initialQuery,
    initialMeta?.title,
    initialMeta?.author,
    initialMeta?.coverSrc,
    initialMeta?.publishedYear,
    initialMeta?.publisher,
    initialMeta?.isbn,
    initialMeta?.description,
  ]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  // Android's back closes the modal, like Escape, before leaving the page.
  useBackLayer(open, onClose);

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  if (!mounted) return null;

  const runOnlineSearch = async (e?: FormEvent) => {
    e?.preventDefault();
    const q = query.trim();
    if (!q) {
      setSearchError('Digite um título, autor ou ISBN para buscar.');
      return;
    }
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setSearching(true);
    setSearchError(null);
    setSearchWarning(null);
    setBrokenResultIds(new Set());

    try {
      const res = await searchBooksOnline(q, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setResults(res.results);
      if (res.partialError && res.results.length > 0) {
        setSearchWarning(res.partialError);
      }
    } catch (err) {
      if (ctrl.signal.aborted) return;
      setResults([]);
      setSearchError(
        err instanceof Error
          ? err.message
          : 'Não foi possível buscar livros online agora.',
      );
    } finally {
      if (!ctrl.signal.aborted) setSearching(false);
    }
  };

  const handleUploadFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || readOnly) return;
    setUploadingCover(true);
    try {
      const src = await persistUploadedCover(file, draft.title || 'livro', ownerNoteId);
      setDraft((prev) => ({ ...prev, coverSrc: src }));
      setTab('details');
      onNotify?.('Capa carregada');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Não foi possível ler essa imagem.');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleExtractEpub = async () => {
    if (!onExtractFromEpub || readOnly) return;
    setUploadingCover(true);
    try {
      const src = await onExtractFromEpub();
      if (src) {
        setDraft((prev) => ({ ...prev, coverSrc: src }));
        onNotify?.('Capa restaurada do arquivo EPUB');
      } else {
        onNotify?.('Este EPUB não traz imagem de capa embutida.');
      }
    } finally {
      setUploadingCover(false);
    }
  };

  const applyOnlineCoverOnly = async (item: BookSearchResult) => {
    if (readOnly) return;
    if (!item.coverUrl) {
      onNotify?.('Este resultado não possui imagem de capa.');
      return;
    }
    setBusyId(item.id);
    try {
      const persisted = await persistRemoteCover(
        item.coverUrl,
        draft.title || item.title,
        ownerNoteId,
      );
      setDraft((prev) => ({ ...prev, coverSrc: persisted }));
      if (mode === 'edit') setTab('details');
      onNotify?.('Capa aplicada');
    } finally {
      setBusyId(null);
    }
  };

  const applyOnlineResult = async (item: BookSearchResult) => {
    if (readOnly) return;
    setBusyId(item.id);
    try {
      const persisted = item.coverUrl
        ? await persistRemoteCover(item.coverUrl, item.title, ownerNoteId)
        : '';
      const next: BookMetaDraft = {
        title: item.title || draft.title,
        author: item.author || draft.author,
        coverSrc: persisted || draft.coverSrc,
        publishedYear: item.publishedYear || draft.publishedYear,
        publisher: item.publisher || draft.publisher,
        isbn: item.isbn || draft.isbn,
        description: item.description || draft.description,
      };
      if (mode === 'create' && onCreateBook) {
        onCreateBook(next);
        onClose();
        return;
      }
      setDraft(next);
      setTab('details');
      onNotify?.('Capa e informações preenchidas');
    } finally {
      setBusyId(null);
    }
  };

  const handleSubmitDetails = (e: FormEvent) => {
    e.preventDefault();
    if (readOnly) {
      onClose();
      return;
    }
    const clean: BookMetaDraft = {
      title: draft.title.trim(),
      author: draft.author.trim(),
      coverSrc: draft.coverSrc,
      publishedYear: draft.publishedYear.trim(),
      publisher: draft.publisher.trim(),
      isbn: draft.isbn.trim(),
      description: draft.description.trim(),
    };
    if (mode === 'create' && onCreateBook) {
      onCreateBook({ ...clean, title: clean.title || 'Novo livro' });
      onClose();
      return;
    }
    onSaveMeta?.(clean);
    onClose();
  };

  return (
    <div
      className="book-modal-backdrop"
      data-motion={stage}
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="book-modal"
        data-motion={stage}
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'create' ? 'Adicionar livro' : 'Capa e detalhes do livro'}
      >
        <div className="book-modal-head">
          <div className="book-modal-title-group">
            <h2>{mode === 'create' ? 'Adicionar livro à estante' : 'Capa e detalhes'}</h2>
            <p>
              {mode === 'create'
                ? 'Busque em catálogos online para importar capa e ficha, ou cadastre manualmente.'
                : 'Personalize a capa, envie uma imagem do dispositivo ou busque edições online.'}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Fechar"
            onClick={onClose}
          >
            <CloseIcon size={16} />
          </button>
        </div>

        {!readOnly && (
          <div className="book-modal-tabs" role="tablist" aria-label="Modo de edição">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'online'}
              className={tab === 'online' ? 'is-active' : ''}
              onClick={() => setTab('online')}
            >
              <GlobeBrowserIcon size={14} />
              <span>Buscar capa e dados online</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'details'}
              className={tab === 'details' ? 'is-active' : ''}
              onClick={() => setTab('details')}
            >
              <BookOpenIcon size={14} />
              <span>{mode === 'create' ? 'Criar manualmente' : 'Capa e ficha do livro'}</span>
            </button>
          </div>
        )}

        <div className="book-modal-body">
          {tab === 'details' && (
            <form className="book-modal-details" onSubmit={handleSubmitDetails}>
              <div className="book-modal-cover-col">
                <BookCover
                  src={draft.coverSrc}
                  title={draft.title || 'Sem título'}
                  author={draft.author}
                  size="hero"
                  loading="eager"
                />
                {!readOnly && (
                  <div className="book-modal-cover-actions">
                    <button
                      type="button"
                      className="library-ghost-btn"
                      disabled={uploadingCover}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <UploadIcon size={14} />
                      <span>{uploadingCover ? 'Salvando…' : 'Enviar imagem'}</span>
                    </button>
                    <button
                      type="button"
                      className="library-ghost-btn"
                      onClick={() => setTab('online')}
                    >
                      <SearchIcon size={14} />
                      <span>Buscar online</span>
                    </button>
                    {canExtractFromEpub && onExtractFromEpub && (
                      <button
                        type="button"
                        className="library-ghost-btn"
                        disabled={uploadingCover}
                        onClick={() => void handleExtractEpub()}
                      >
                        <RefreshCwIcon size={14} />
                        <span>{extractCoverLabel}</span>
                      </button>
                    )}
                    {draft.coverSrc && (
                      <button
                        type="button"
                        className="library-ghost-btn book-modal-btn-danger"
                        onClick={() => setDraft((prev) => ({ ...prev, coverSrc: '' }))}
                      >
                        <TrashIcon size={14} />
                        <span>Remover capa</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="book-modal-form-col">
                <label className="book-modal-field">
                  <span>Título</span>
                  <input
                    type="text"
                    readOnly={readOnly}
                    placeholder="Ex.: Dom Casmurro"
                    value={draft.title}
                    onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
                  />
                </label>

                <label className="book-modal-field">
                  <span>Autor</span>
                  <input
                    type="text"
                    readOnly={readOnly}
                    placeholder="Ex.: Machado de Assis"
                    value={draft.author}
                    onChange={(e) => setDraft((prev) => ({ ...prev, author: e.target.value }))}
                  />
                </label>

                <div className="book-modal-field-row">
                  <label className="book-modal-field">
                    <span>Ano</span>
                    <input
                      type="text"
                      readOnly={readOnly}
                      placeholder="Ex.: 1899"
                      value={draft.publishedYear}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, publishedYear: e.target.value }))
                      }
                    />
                  </label>
                  <label className="book-modal-field">
                    <span>ISBN</span>
                    <input
                      type="text"
                      readOnly={readOnly}
                      placeholder="ISBN-10 ou ISBN-13"
                      value={draft.isbn}
                      onChange={(e) => setDraft((prev) => ({ ...prev, isbn: e.target.value }))}
                    />
                  </label>
                </div>

                <label className="book-modal-field">
                  <span>Editora</span>
                  <input
                    type="text"
                    readOnly={readOnly}
                    placeholder="Opcional"
                    value={draft.publisher}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, publisher: e.target.value }))
                    }
                  />
                </label>

                <label className="book-modal-field">
                  <span>Sinopse / notas de capa</span>
                  <textarea
                    rows={4}
                    readOnly={readOnly}
                    placeholder="Resumo do livro ou anotações sobre esta edição…"
                    value={draft.description}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, description: e.target.value }))
                    }
                  />
                </label>

                <div className="book-modal-footer">
                  <button type="button" className="library-ghost-btn" onClick={onClose}>
                    {readOnly ? 'Fechar' : 'Cancelar'}
                  </button>
                  {!readOnly && (
                    <button type="submit" className="primary-mono-btn">
                      <CheckIcon size={14} />
                      <span>{mode === 'create' ? 'Adicionar à estante' : 'Salvar alterações'}</span>
                    </button>
                  )}
                </div>
              </div>
            </form>
          )}

          {tab === 'online' && !readOnly && (
            <div className="book-modal-online">
              <form className="book-online-searchbar" onSubmit={(e) => void runOnlineSearch(e)}>
                <SearchIcon size={16} />
                <input
                  type="search"
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Busque por título, autor ou ISBN…"
                  aria-label="Buscar livro ou capa online"
                />
                {query && (
                  <button
                    type="button"
                    className="side-icon-btn"
                    aria-label="Limpar"
                    onClick={() => setQuery('')}
                  >
                    <CloseIcon size={14} />
                  </button>
                )}
                <button
                  type="submit"
                  className="primary-mono-btn"
                  disabled={searching}
                >
                  {searching ? 'Buscando…' : 'Buscar'}
                </button>
              </form>

              {searchError && (
                <div className="book-online-banner is-error" role="alert">
                  <span>{searchError}</span>
                  <button
                    type="button"
                    className="library-ghost-btn"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <UploadIcon size={14} />
                    <span>Enviar imagem</span>
                  </button>
                </div>
              )}

              {searchWarning && !searchError && (
                <div className="book-online-banner" role="status">
                  <span>{searchWarning}</span>
                </div>
              )}

              {results === null && !searching && !searchError && (
                <div className="book-online-placeholder">
                  <GlobeBrowserIcon size={28} />
                  <strong>Busque capas e metadados em catálogos públicos</strong>
                  <span>
                    Consulta Google Books e Open Library sob demanda. Se preferir, envie uma capa do
                    seu dispositivo ou preencha os dados manualmente.
                  </span>
                  <div className="book-online-placeholder-actions">
                    <button
                      type="button"
                      className="library-ghost-btn"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <UploadIcon size={14} />
                      <span>Enviar imagem do dispositivo</span>
                    </button>
                    <button
                      type="button"
                      className="library-ghost-btn"
                      onClick={() => setTab('details')}
                    >
                      <span>{mode === 'create' ? 'Cadastrar manualmente' : 'Voltar aos detalhes'}</span>
                    </button>
                  </div>
                </div>
              )}

              {searching && (
                <div className="book-online-placeholder">
                  <span>Consultando catálogos de livros…</span>
                </div>
              )}

              {!searching && results !== null && results.length === 0 && !searchError && (
                <div className="book-online-placeholder">
                  <strong>Nenhum livro encontrado para “{query.trim()}”</strong>
                  <span>Tente simplificar o título, buscar só pelo autor ou pelo número ISBN.</span>
                </div>
              )}

              {!searching && results && results.length > 0 && (
                <div className="book-online-grid">
                  {results.map((item) => {
                    const isBusy = busyId === item.id;
                    const thumbBroken = brokenResultIds.has(item.id);
                    const hasThumb = Boolean((item.thumbnailUrl || item.coverUrl) && !thumbBroken);
                    return (
                      <div key={item.id} className="book-online-card">
                        <div className="book-online-thumb">
                          {hasThumb ? (
                            <img
                              src={item.thumbnailUrl || item.coverUrl}
                              alt={`Capa de ${item.title}`}
                              loading="lazy"
                              decoding="async"
                              onError={() =>
                                setBrokenResultIds((prev) => new Set(prev).add(item.id))
                              }
                            />
                          ) : (
                            <BookCover
                              src=""
                              title={item.title}
                              author={item.author}
                              size="sm"
                            />
                          )}
                        </div>
                        <div className="book-online-info">
                          <strong title={item.title}>{item.title}</strong>
                          <span className="book-online-author">
                            {item.author || 'Autor desconhecido'}
                          </span>
                          <span className="book-online-meta">
                            {[
                              item.publishedYear,
                              item.publisher,
                              item.source === 'googlebooks' ? 'Google Books' : 'Open Library',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                          {item.description && (
                            <p className="book-online-desc">{item.description}</p>
                          )}
                          <div className="book-online-card-actions">
                            {mode === 'create' ? (
                              <button
                                type="button"
                                className="primary-mono-btn"
                                disabled={isBusy}
                                onClick={() => void applyOnlineResult(item)}
                              >
                                {isBusy ? 'Importando…' : 'Adicionar à estante'}
                              </button>
                            ) : (
                              <>
                                {item.coverUrl && (
                                  <button
                                    type="button"
                                    className="library-ghost-btn"
                                    disabled={isBusy}
                                    onClick={() => void applyOnlineCoverOnly(item)}
                                  >
                                    {isBusy ? 'Aplicando…' : 'Usar capa'}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="primary-mono-btn"
                                  disabled={isBusy}
                                  onClick={() => void applyOnlineResult(item)}
                                >
                                  {isBusy ? 'Importando…' : 'Usar capa e dados'}
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => void handleUploadFile(e)}
        />
      </div>
    </div>
  );
}
