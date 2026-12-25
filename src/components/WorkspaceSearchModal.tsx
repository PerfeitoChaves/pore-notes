import '../styles/lazy-modals.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { usePresence } from '../hooks/usePresence';
import { PAGE_TYPE_LIST } from '../lib/pageTypes';
import {
  replaceAcrossNotes,
  searchWorkspaceNotes,
  type BatchReplacePatch,
} from '../lib/workspaceReplace';
import type { Note, PageType, WorkspaceFolder } from '../types/note';
import { CloseIcon, ReplaceAllIcon, SearchIcon } from './Icons';

interface WorkspaceSearchModalProps {
  open: boolean;
  notes: Note[];
  folders: WorkspaceFolder[];
  allTags: string[];
  unlockedIds: Set<string>;
  readOnly?: boolean;
  onSelectNote: (noteId: string) => void;
  onApplyBatchReplace: (patches: BatchReplacePatch[], query: string, replacement: string) => Promise<void>;
  onClose: () => void;
}

export function WorkspaceSearchModal({
  open,
  notes,
  folders,
  allTags,
  unlockedIds,
  readOnly = false,
  onSelectNote,
  onApplyBatchReplace,
  onClose,
}: WorkspaceSearchModalProps) {
  const { mounted, stage } = usePresence(open, 200);
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [includeTitles, setIncludeTitles] = useState(true);
  const [folderId, setFolderId] = useState<string>('');
  const [tag, setTag] = useState<string>('');
  const [pageType, setPageType] = useState<PageType | 'all'>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  useFocusTrap(dialogRef, open);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => searchInputRef.current?.focus(), 20);
    return () => window.clearTimeout(t);
  }, [open]);

  const hits = useMemo(
    () =>
      searchWorkspaceNotes(notes, unlockedIds, {
        query,
        caseSensitive,
        includeTitles,
        folderId: folderId || null,
        tag: tag || null,
        pageType,
      }),
    [caseSensitive, folderId, includeTitles, notes, pageType, query, tag, unlockedIds],
  );

  useEffect(() => {
    setSelectedIds(new Set(hits.filter((h) => h.canReplace).map((h) => h.noteId)));
  }, [hits]);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [open, onClose]);

  if (!mounted) return null;

  const replaceableHits = hits.filter((h) => h.canReplace);
  const selectedReplaceableCount = replaceableHits.filter((h) => selectedIds.has(h.noteId)).length;
  const totalOccurrences = hits.reduce((acc, h) => acc + h.totalMatches, 0);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const runReplaceForIds = async (targetIds: Set<string>) => {
    if (readOnly || busy || !query.trim() || targetIds.size === 0) return;
    const patches = replaceAcrossNotes(notes, unlockedIds, targetIds, {
      query,
      replacement,
      caseSensitive,
      includeTitles,
    });
    if (patches.length === 0) return;
    setBusy(true);
    try {
      await onApplyBatchReplace(patches, query.trim(), replacement);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="picker-backdrop" data-motion={stage} onClick={onClose} role="presentation">
      <div
        ref={dialogRef}
        className="picker-popover workspace-search-modal"
        data-motion={stage}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Busca e substituição em todo o espaço"
      >
        <div className="picker-header">
          <span className="version-modal-title">
            <ReplaceAllIcon size={14} />
            <span className="modal-title-text">Busca & Substituição Global</span>
          </span>
          <div className="picker-header-right">
            <span className="workspace-search-summary">
              {hits.length} página(s) · {totalOccurrences} ocorrência(s)
            </span>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
              <CloseIcon size={14} />
            </button>
          </div>
        </div>

        <div className="workspace-search-controls">
          <div className="workspace-search-inputs">
            <div className="workspace-search-field">
              <SearchIcon size={14} />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar termo em todas as notas abertas…"
                aria-label="Termo de busca global"
              />
            </div>

            {!readOnly && (
              <div className="workspace-search-field">
                <ReplaceAllIcon size={14} />
                <input
                  type="text"
                  value={replacement}
                  onChange={(e) => setReplacement(e.target.value)}
                  placeholder="Substituir por…"
                  aria-label="Texto substituto"
                />
              </div>
            )}
          </div>

          <div className="workspace-search-filters">
            <label className="workspace-search-check">
              <input
                type="checkbox"
                checked={caseSensitive}
                onChange={(e) => setCaseSensitive(e.target.checked)}
              />
              <span>Diferenciar maiúsc./minúsc.</span>
            </label>
            <label className="workspace-search-check">
              <input
                type="checkbox"
                checked={includeTitles}
                onChange={(e) => setIncludeTitles(e.target.checked)}
              />
              <span>Incluir títulos</span>
            </label>

            <select
              className="workspace-search-select"
              value={folderId}
              onChange={(e) => setFolderId(e.target.value)}
              aria-label="Filtrar por pasta"
            >
              <option value="">Todas as pastas</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>

            <select
              className="workspace-search-select"
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              aria-label="Filtrar por tag"
            >
              <option value="">Todas as tags</option>
              {allTags.map((t) => (
                <option key={t} value={t}>
                  #{t}
                </option>
              ))}
            </select>

            <select
              className="workspace-search-select"
              value={pageType}
              onChange={(e) => setPageType(e.target.value as PageType | 'all')}
              aria-label="Filtrar por tipo de página"
            >
              <option value="all">Todos os tipos</option>
              {PAGE_TYPE_LIST.map((p) => (
                <option key={p.type} value={p.type}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="workspace-search-list">
          {!query.trim() ? (
            <div className="picker-empty">
              Digite um termo para localizar em todo o espaço. Notas trancadas por senha permanecem privadas e nunca são alteradas.
            </div>
          ) : hits.length === 0 ? (
            <div className="picker-empty">Nenhuma correspondência encontrada com esses filtros.</div>
          ) : (
            hits.map((hit) => {
              const checked = selectedIds.has(hit.noteId);
              return (
                <div key={hit.noteId} className="workspace-search-hit">
                  <div className="workspace-search-hit-head">
                    <div className="workspace-search-hit-left">
                      {!readOnly && hit.canReplace && (
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelect(hit.noteId)}
                          aria-label={`Selecionar ${hit.title}`}
                        />
                      )}
                      <button
                        type="button"
                        data-opens={`note:${hit.noteId}`}
                        className="workspace-search-hit-title"
                        onClick={() => {
                          onSelectNote(hit.noteId);
                          onClose();
                        }}
                      >
                        {hit.title}
                      </button>
                      <span className="workspace-search-count">{hit.totalMatches}×</span>
                      {!hit.canReplace && (
                        <span className="workspace-search-readonly-tag">
                          {hit.lockedEdit ? 'Edição travada' : 'Página estruturada (somente leitura)'}
                        </span>
                      )}
                    </div>

                    {!readOnly && hit.canReplace && (
                      <button
                        type="button"
                        className="spec-chip"
                        disabled={busy}
                        onClick={() => void runReplaceForIds(new Set([hit.noteId]))}
                      >
                        Substituir nesta
                      </button>
                    )}
                  </div>

                  {hit.snips.length > 0 && (
                    <div className="workspace-search-snips">
                      {hit.snips.map((s) => (
                        <div key={s.lineNumber} className="workspace-search-snip">
                          <span className="workspace-search-lineno">L{s.lineNumber}</span>
                          <span>{s.text}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {!readOnly && (
          <div className="image-studio-footer">
            <div className="image-studio-footer-left">
              {replaceableHits.length > 0 && (
                <button
                  type="button"
                  className="spec-chip"
                  onClick={() => {
                    if (selectedReplaceableCount === replaceableHits.length) {
                      setSelectedIds(new Set());
                    } else {
                      setSelectedIds(new Set(replaceableHits.map((h) => h.noteId)));
                    }
                  }}
                >
                  {selectedReplaceableCount === replaceableHits.length
                    ? 'Desmarcar todas'
                    : 'Selecionar todas substituíveis'}
                </button>
              )}
            </div>

            <div className="image-studio-footer-right">
              <button
                type="button"
                className="primary-mono-btn"
                disabled={busy || selectedReplaceableCount === 0 || !query.trim()}
                onClick={() => void runReplaceForIds(selectedIds)}
              >
                <ReplaceAllIcon size={14} />
                <span>
                  {busy
                    ? 'Substituindo…'
                    : `Substituir em ${selectedReplaceableCount} selecionada(s)`}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
