import '../styles/lazy-modals.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBackLayer } from '../hooks/useBackLayer';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { usePresence } from '../hooks/usePresence';
import {
  buildConflictComparison,
  buildMergedText,
  type HunkChoice,
} from '../lib/conflictDiff';
import { exportPageToMarkdown, getNotePageType, getPageTypeMeta } from '../lib/pageTypes';
import type { DecodedVersionSnapshot } from '../lib/versionHistory';
import type { Note } from '../types/note';
import { CheckIcon, CloseIcon, LockIcon, RefreshCwIcon, TrashIcon, UnlockIcon } from './Icons';

interface DriveConflictModalProps {
  open: boolean;
  conflicts: DecodedVersionSnapshot[];
  initialNoteId?: string | null;
  notes: Note[];
  unlockedIds: Set<string>;
  readOnly?: boolean;
  onResolve: (resolution: {
    snapshotId: string;
    noteId: string;
    choice: 'local' | 'cloud' | 'merge';
    title: string;
    content: string;
  }) => Promise<void>;
  onUnlockEdit: (noteId: string) => void;
  onJumpToNote?: (noteId: string) => void;
  onClose: () => void;
}

function formatStamp(ts: number | undefined): string {
  if (!ts) return 'Horário desconhecido';
  return new Date(ts).toLocaleString('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function countWords(text: string): number {
  const clean = text.trim();
  return clean ? clean.split(/\s+/).filter(Boolean).length : 0;
}

export function DriveConflictModal({
  open,
  conflicts,
  initialNoteId = null,
  notes,
  unlockedIds,
  readOnly = false,
  onResolve,
  onUnlockEdit,
  onJumpToNote,
  onClose,
}: DriveConflictModalProps) {
  const { mounted, stage } = usePresence(open, 210);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mergeMode, setMergeMode] = useState(false);
  const [hunkChoices, setHunkChoices] = useState<Record<number, HunkChoice>>({});
  const [mergedTitle, setMergedTitle] = useState('');
  const [mergedContent, setMergedContent] = useState('');
  const [manualEdited, setManualEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useFocusTrap(dialogRef, open);
  useBackLayer(open && !busy, onClose);

  const noteById = useMemo(() => {
    const map = new Map<string, Note>();
    for (const n of notes) map.set(n.id, n);
    return map;
  }, [notes]);

  const activeConflicts = useMemo(
    () => conflicts.filter((c) => noteById.has(c.noteId)),
    [conflicts, noteById],
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (initialNoteId) {
      const match = activeConflicts.find((c) => c.noteId === initialNoteId);
      if (match) {
        setSelectedId(match.id);
        return;
      }
    }
    setSelectedId((prev) =>
      prev && activeConflicts.some((c) => c.id === prev)
        ? prev
        : activeConflicts[0]?.id ?? null,
    );
  }, [activeConflicts, initialNoteId, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose, open]);

  const currentConflict = useMemo(
    () => activeConflicts.find((c) => c.id === selectedId) ?? activeConflicts[0] ?? null,
    [activeConflicts, selectedId],
  );
  const currentNote = currentConflict ? noteById.get(currentConflict.noteId) ?? null : null;

  const pageType = currentNote ? getNotePageType(currentNote) : 'note';
  const isStructured = pageType !== 'note';
  const isLocked = Boolean(
    currentConflict?.lockedUnavailable ||
      (currentNote?.lock && !unlockedIds.has(currentNote.id)),
  );

  // Orient Local (left) vs Cloud (right) unambiguously based on which side lost during sync.
  const sides = useMemo(() => {
    if (!currentConflict || !currentNote) return null;
    const cloudWon = currentConflict.conflictSide === 'local';
    if (cloudWon) {
      return {
        winner: 'cloud' as const,
        local: {
          title: currentConflict.title,
          content: currentConflict.content,
          updatedAt: currentConflict.noteUpdatedAt ?? currentConflict.createdAt,
          label: 'Local (cópia preservada)',
        },
        cloud: {
          title: currentNote.title,
          content: currentNote.content,
          updatedAt: currentNote.updatedAt,
          label: 'Nuvem (atual no app)',
        },
      };
    }
    return {
      winner: 'local' as const,
      local: {
        title: currentNote.title,
        content: currentNote.content,
        updatedAt: currentNote.updatedAt,
        label: 'Local (atual no app)',
      },
      cloud: {
        title: currentConflict.title,
        content: currentConflict.content,
        updatedAt: currentConflict.noteUpdatedAt ?? currentConflict.createdAt,
        label: 'Nuvem (cópia preservada)',
      },
    };
  }, [currentConflict, currentNote]);

  const displayLocalText = useMemo(() => {
    if (!sides || !currentNote || isLocked) return '';
    if (!isStructured) return sides.local.content;
    return exportPageToMarkdown({ ...currentNote, title: sides.local.title, content: sides.local.content });
  }, [currentNote, isLocked, isStructured, sides]);

  const displayCloudText = useMemo(() => {
    if (!sides || !currentNote || isLocked) return '';
    if (!isStructured) return sides.cloud.content;
    return exportPageToMarkdown({ ...currentNote, title: sides.cloud.title, content: sides.cloud.content });
  }, [currentNote, isLocked, isStructured, sides]);

  const comparison = useMemo(
    () => buildConflictComparison(displayLocalText, displayCloudText),
    [displayCloudText, displayLocalText],
  );

  // Only another text starts over: unlocking the page must not undo what was merged by hand.
  useEffect(() => {
    if (!sides) return;
    setMergeMode(false);
    setHunkChoices({});
    setManualEdited(false);
    setError(null);
    setMergedTitle(sides.winner === 'cloud' ? sides.cloud.title : sides.local.title);
    setMergedContent(buildMergedText(comparison, {}, 'both'));
  }, [currentConflict?.id, comparison, sides?.local.title, sides?.cloud.title]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSelectHunk = (hunkIndex: number, choice: HunkChoice) => {
    setHunkChoices((prev) => {
      const next = { ...prev, [hunkIndex]: choice };
      if (!manualEdited) {
        setMergedContent(buildMergedText(comparison, next, 'both'));
      }
      return next;
    });
  };

  const applyResolution = async (
    choice: 'local' | 'cloud' | 'merge',
    title: string,
    content: string,
  ) => {
    if (!currentConflict || readOnly) return;
    setBusy(true);
    setError(null);
    try {
      await onResolve({
        snapshotId: currentConflict.id,
        noteId: currentConflict.noteId,
        choice,
        title,
        content,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível resolver o conflito.');
    } finally {
      setBusy(false);
    }
  };

  if (!mounted) return null;

  return (
    <div
      className="palette-overlay"
      data-motion={stage}
      role="presentation"
      onClick={busy ? undefined : onClose}
    >
      <div
        ref={dialogRef}
        className="conflict-modal"
        data-motion={stage}
        role="dialog"
        aria-modal="true"
        aria-label="Comparador de conflitos do Google Drive"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="conflict-modal-head">
          <div className="conflict-modal-title">
            <RefreshCwIcon size={16} />
            <div>
              <h2>Conflitos do Google Drive</h2>
              <p>
                {activeConflicts.length === 0
                  ? 'Nenhum conflito pendente.'
                  : activeConflicts.length === 1
                    ? '1 conflito aguardando revisão · compare lado a lado e resolva em 1 clique.'
                    : `${activeConflicts.length} conflitos aguardando revisão · compare lado a lado e resolva em 1 clique.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Fechar"
            disabled={busy}
            onClick={onClose}
          >
            <CloseIcon size={14} />
          </button>
        </header>

        {activeConflicts.length === 0 || !currentConflict || !currentNote || !sides ? (
          <div className="conflict-modal-empty">
            <CheckIcon size={20} />
            <strong>Tudo sincronizado e sem conflitos!</strong>
            <button type="button" className="primary-mono-btn" onClick={onClose}>
              Fechar
            </button>
          </div>
        ) : (
          <div className="conflict-modal-body">
            {activeConflicts.length > 1 && (
              <div className="conflict-picker-strip" role="tablist" aria-label="Páginas com conflito">
                {activeConflicts.map((c) => {
                  const target = noteById.get(c.noteId);
                  const active = c.id === currentConflict.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      className={`conflict-picker-pill${active ? ' is-active' : ''}`}
                      onClick={() => setSelectedId(c.id)}
                    >
                      <span>{target?.title.trim() || c.title.trim() || 'Sem título'}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {isLocked ? (
              <div className="conflict-locked-state">
                <LockIcon size={20} />
                <strong>Esta página está protegida por senha/PIN</strong>
                <p>
                  {unlockedIds.has(currentNote.id)
                    ? 'Esta cópia de conflito foi criptografada com um PIN ou senha anterior e não pode ser aberta com a chave atual.'
                    : 'Desbloqueie a página primeiro para comparar e mesclar as duas versões com segurança.'}
                </p>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                  {!unlockedIds.has(currentNote.id) && onJumpToNote && (
                    <button
                      type="button"
                      className="primary-mono-btn"
                      onClick={() => {
                        onJumpToNote(currentNote.id);
                        onClose();
                      }}
                    >
                      Abrir página para desbloquear
                    </button>
                  )}
                  {!readOnly && unlockedIds.has(currentNote.id) && (
                    <button
                      type="button"
                      className="secondary-mono-btn"
                      disabled={busy}
                      onClick={() =>
                        void applyResolution('local', currentNote.title, currentNote.content)
                      }
                    >
                      Manter versão atual e descartar conflito
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <>
                {currentNote.lockedEdit && !readOnly && (
                  <div className="conflict-edit-lock">
                    <LockIcon size={14} />
                    <span>A edição desta página está travada: destrave para trocar o texto dela.</span>
                    <button
                      type="button"
                      className="spec-chip"
                      onClick={() => {
                        setError(null);
                        onUnlockEdit(currentNote.id);
                      }}
                    >
                      <UnlockIcon size={12} />
                      <span>Destravar edição</span>
                    </button>
                  </div>
                )}

                <div className="conflict-meta-grid">
                  <div className={`conflict-side-head${sides.winner === 'local' ? ' is-winner' : ''}`}>
                    <span className="conflict-side-badge">Local</span>
                    <strong>{sides.local.title || 'Sem título'}</strong>
                    <span>
                      {sides.local.label} · {formatStamp(sides.local.updatedAt)} ·{' '}
                      {countWords(displayLocalText)} palavras
                    </span>
                  </div>
                  <div className={`conflict-side-head${sides.winner === 'cloud' ? ' is-winner' : ''}`}>
                    <span className="conflict-side-badge conflict-side-badge--cloud">Nuvem</span>
                    <strong>{sides.cloud.title || 'Sem título'}</strong>
                    <span>
                      {sides.cloud.label} · {formatStamp(sides.cloud.updatedAt)} ·{' '}
                      {countWords(displayCloudText)} palavras
                    </span>
                  </div>
                </div>

                {isStructured && (
                  <p className="conflict-structured-note">
                    Página estruturada ({getPageTypeMeta(pageType).label}): exibindo prévia legível. Escolha manter a versão Local ou da Nuvem para preservar a integridade dos dados.
                  </p>
                )}

                <div className="conflict-diff-summary">
                  <span>
                    {comparison.identical
                      ? 'Conteúdo idêntico (apenas metadados ou título diferem).'
                      : `${comparison.hunks.length} ${comparison.hunks.length === 1 ? 'bloco diferente' : 'blocos diferentes'} · ${comparison.changedCount} alteradas, ${comparison.removedCount} só local, ${comparison.addedCount} só nuvem`}
                  </span>
                  {!isStructured && !comparison.identical && (
                    <button
                      type="button"
                      className={`spec-chip${mergeMode ? ' is-active' : ''}`}
                      onClick={() => setMergeMode((m) => !m)}
                    >
                      {mergeMode ? 'Voltar ao diff lado a lado' : 'Mesclar bloco a bloco'}
                    </button>
                  )}
                </div>

                {!mergeMode ? (
                  <div className="conflict-sbs-table" role="region" aria-label="Comparação lado a lado">
                    {comparison.rows.map((row, idx) => (
                      <div key={idx} className={`conflict-sbs-row conflict-sbs-row--${row.kind}`}>
                        <div className="conflict-sbs-cell conflict-sbs-cell--left">
                          <span className="conflict-line-no">{row.leftLineNo ?? ''}</span>
                          <span className="conflict-line-text">{row.leftText || '\u00a0'}</span>
                        </div>
                        <div className="conflict-sbs-cell conflict-sbs-cell--right">
                          <span className="conflict-line-no">{row.rightLineNo ?? ''}</span>
                          <span className="conflict-line-text">{row.rightText || '\u00a0'}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="conflict-merge-pane">
                    <div className="conflict-hunks-list">
                      {comparison.hunks.map((hunk) => {
                        const chosen = hunkChoices[hunk.index] ?? 'both';
                        return (
                          <div key={hunk.index} className="conflict-hunk-card">
                            <div className="conflict-hunk-head">
                              <strong>Bloco #{hunk.index + 1}</strong>
                              <div className="conflict-hunk-choices" role="group" aria-label={`Escolha para bloco ${hunk.index + 1}`}>
                                <button
                                  type="button"
                                  className={chosen === 'local' ? 'is-active' : ''}
                                  onClick={() => handleSelectHunk(hunk.index, 'local')}
                                >
                                  Local
                                </button>
                                <button
                                  type="button"
                                  className={chosen === 'cloud' ? 'is-active' : ''}
                                  onClick={() => handleSelectHunk(hunk.index, 'cloud')}
                                >
                                  Nuvem
                                </button>
                                <button
                                  type="button"
                                  className={chosen === 'both' ? 'is-active' : ''}
                                  onClick={() => handleSelectHunk(hunk.index, 'both')}
                                >
                                  Ambos
                                </button>
                              </div>
                            </div>
                            <div className="conflict-hunk-sides">
                              <pre className="conflict-hunk-pre conflict-hunk-pre--local">
                                {hunk.localLines.join('\n') || '(vazio no local)'}
                              </pre>
                              <pre className="conflict-hunk-pre conflict-hunk-pre--cloud">
                                {hunk.cloudLines.join('\n') || '(vazio na nuvem)'}
                              </pre>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <label className="project-transfer-field">
                      <span>Título mesclado</span>
                      <input
                        type="text"
                        value={mergedTitle}
                        onChange={(e) => setMergedTitle(e.target.value)}
                      />
                    </label>
                    <label className="project-transfer-field">
                      <span>Resultado final (editável antes de salvar)</span>
                      <textarea
                        rows={8}
                        className="conflict-merge-textarea"
                        value={mergedContent}
                        onChange={(e) => {
                          setManualEdited(true);
                          setMergedContent(e.target.value);
                        }}
                      />
                    </label>
                  </div>
                )}

                {error && (
                  <p className="backup-modal-error" role="alert">
                    {error}
                  </p>
                )}

                <footer className="conflict-modal-footer">
                  <button
                    type="button"
                    className="library-ghost-btn"
                    disabled={busy || readOnly}
                    onClick={() =>
                      void applyResolution('local', sides.local.title, sides.local.content)
                    }
                  >
                    <CheckIcon size={14} />
                    <span>Manter Local e remover cópia</span>
                  </button>
                  <button
                    type="button"
                    className="library-ghost-btn"
                    disabled={busy || readOnly}
                    onClick={() =>
                      void applyResolution('cloud', sides.cloud.title, sides.cloud.content)
                    }
                  >
                    <CheckIcon size={14} />
                    <span>Manter Nuvem e remover cópia</span>
                  </button>
                  {!isStructured && mergeMode && (
                    <button
                      type="button"
                      className="primary-mono-btn"
                      disabled={busy || readOnly}
                      onClick={() =>
                        void applyResolution('merge', mergedTitle.trim() || sides.local.title, mergedContent)
                      }
                    >
                      <TrashIcon size={14} />
                      <span>Salvar mescla e remover cópia</span>
                    </button>
                  )}
                </footer>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
