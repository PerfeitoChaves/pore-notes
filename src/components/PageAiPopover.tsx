import '../styles/ai-studio.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useBackLayer } from '../hooks/useBackLayer';
import {
  AI_QUICK_ACTIONS,
  buildFlashcardGeneratorMessages,
  buildQuickActionMessages,
  streamAiChat,
} from '../lib/aiClient';
import { answerText } from '../lib/aiAnswer';
import {
  parseGeneratedFlashcards,
  readPageForAi,
  type GeneratedFlashcardDraft,
  type PageRead,
} from '../lib/aiRag';
import {
  AI_CONFIG_CHANGED_EVENT,
  aiRoom,
  canSendNoteToAi,
  getActiveAiModelName,
  isAiProviderConfigured,
  isLocalAi,
  loadAiConfig,
  type AiConfig,
} from '../lib/aiSettings';
import { getNotePageType } from '../lib/pageTypes';
import type { Note } from '../types/note';
import { AiPageNotice } from './AiPageNotice';
import {
  ArrowLeftIcon,
  CheckIcon,
  CloseIcon,
  CopyIcon,
  FilePlusIcon,
  FlashcardsIcon,
  LockIcon,
  PlusIcon,
  SettingsIcon,
  SparklesIcon,
} from './Icons';

export interface PageAiPopoverProps {
  open: boolean;
  anchorRect: Pick<DOMRect, 'right' | 'bottom'> | null;
  note: Note | null;
  targetFolderId: string | null;
  readOnly?: boolean;
  onInsertIntoNote: (markdown: string) => void;
  onCreateNoteFromAi: (title: string, content: string) => void;
  onImportGeneratedFlashcards: (
    cards: GeneratedFlashcardDraft[],
    targetFolderId: string | null,
    sourceTitle: string,
  ) => void;
  onOpenSideChat: () => void;
  onOpenAiSettings: () => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

type PageAiMode =
  | { kind: 'menu' }
  | { kind: 'action'; id: string; title: string }
  | { kind: 'flashcards' };

const PAGE_ACTIONS = [
  { id: 'summarize', label: 'Resumir página', hint: 'Pontos principais em tópicos' },
  { id: 'explain', label: 'Explicar página', hint: 'Explicação clara e didática' },
  { id: 'checklist', label: 'Extrair tarefas', hint: 'Checklist prático - [ ]' },
  { id: 'table', label: 'Organizar em tabela', hint: 'Conceitos estruturados' },
] as const;

/**
 * Subtle floating popover anchored to the top-of-page sparkle button.
 * Offers 1-click page summary, explanation, checklist, table, or flashcards right in place
 * without taking over the screen with a large modal or sidebar.
 */
export function PageAiPopover({
  open,
  anchorRect,
  note,
  targetFolderId,
  readOnly = false,
  onInsertIntoNote,
  onCreateNoteFromAi,
  onImportGeneratedFlashcards,
  onOpenSideChat,
  onOpenAiSettings,
  onNotify,
  onClose,
}: PageAiPopoverProps) {
  const [config, setConfig] = useState<AiConfig>(() => loadAiConfig());
  const [mode, setMode] = useState<PageAiMode>({ kind: 'menu' });
  const [read, setRead] = useState<PageRead | null>(null);
  const [raw, setOutput] = useState('');
  const output = answerText(raw);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ pct: number; text: string } | null>(null);
  const [fcDrafts, setFcDrafts] = useState<GeneratedFlashcardDraft[]>([]);
  const [fcSelected, setFcSelected] = useState<Set<number>>(() => new Set());
  const popoverRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useBackLayer(open, () => {
    abortRef.current?.abort();
    onClose();
  });

  useEffect(() => {
    const sync = () => setConfig(loadAiConfig());
    window.addEventListener(AI_CONFIG_CHANGED_EVENT, sync);
    return () => {
      window.removeEventListener(AI_CONFIG_CHANGED_EVENT, sync);
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      setMode({ kind: 'menu' });
      setOutput('');
      setError(null);
      setBusy(false);
      setProgress(null);
      setFcDrafts([]);
      setFcSelected(new Set());
    } else {
      setConfig(loadAiConfig());
    }
  }, [open, note?.id]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (target.closest('[data-page-ai-trigger]')) return;
      abortRef.current?.abort();
      onClose();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        abortRef.current?.abort();
        onClose();
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose, open]);

  const stop = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setProgress(null);
  }, []);

  const providerCheck = isAiProviderConfigured(config);
  const privacyCheck = canSendNoteToAi(note, config);
  const isLocal = isLocalAi(config);

  const runPageAction = useCallback(
    async (actionId: string, label: string) => {
      if (!note || busy) return;
      const action = AI_QUICK_ACTIONS.find((a) => a.id === actionId);
      if (!action) return;
      setMode({ kind: 'action', id: actionId, title: label });
      setOutput('');
      setError(null);

      if (!providerCheck.ready) {
        setError(providerCheck.reason || 'Configure um provedor em Configurações → IA.');
        return;
      }
      if (!privacyCheck.allowed) {
        setError(privacyCheck.reason || 'Página protegida por PIN bloqueada para nuvem.');
        return;
      }

      const page = readPageForAi(note, aiRoom(config).page);
      setRead(page);
      if (!page.text) {
        setError('Esta página ainda está vazia.');
        return;
      }

      const ac = new AbortController();
      abortRef.current = ac;
      setBusy(true);
      try {
        const messages = buildQuickActionMessages(
          action,
          note.title.trim() || 'Sem título',
          page.text,
          config.systemPrompt,
        );
        await streamAiChat({
          config,
          messages,
          signal: ac.signal,
          onToken: (delta) => setOutput((prev) => prev + delta),
          onProgress: (pct, text) => setProgress({ pct, text }),
        });
      } catch (err) {
        if (!ac.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Falha ao consultar a IA.');
        }
      } finally {
        if (abortRef.current === ac) abortRef.current = null;
        setBusy(false);
        setProgress(null);
      }
    },
    [busy, config, note, privacyCheck.allowed, privacyCheck.reason, providerCheck.ready, providerCheck.reason],
  );

  const runFlashcards = useCallback(async () => {
    if (!note || busy) return;
    setMode({ kind: 'flashcards' });
    setOutput('');
    setFcDrafts([]);
    setFcSelected(new Set());
    setError(null);

    if (!providerCheck.ready) {
      setError(providerCheck.reason || 'Configure um provedor em Configurações → IA.');
      return;
    }
    if (!privacyCheck.allowed) {
      setError(privacyCheck.reason || 'Página protegida por PIN bloqueada para nuvem.');
      return;
    }

    const page = readPageForAi(note, aiRoom(config).page);
    setRead(page);
    if (!page.text) {
      setError('Esta página ainda está vazia.');
      return;
    }

    const ac = new AbortController();
    abortRef.current = ac;
    setBusy(true);
    let raw = '';
    try {
      const messages = buildFlashcardGeneratorMessages({
        sourceLabel: note.title.trim() || 'Página atual',
        sourceText: page.text,
        count: 8,
      });
      await streamAiChat({
        config,
        messages,
        signal: ac.signal,
        onToken: (delta) => {
          raw += delta;
          setOutput(raw);
        },
        onProgress: (pct, text) => setProgress({ pct, text }),
      });
      const drafts = parseGeneratedFlashcards(raw);
      if (drafts.length === 0) {
        setError('Não consegui extrair flashcards desta resposta. Tente novamente.');
      } else {
        setFcDrafts(drafts);
        setFcSelected(new Set(drafts.map((_, i) => i)));
      }
    } catch (err) {
      if (!ac.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Falha ao gerar flashcards.');
      }
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      setBusy(false);
      setProgress(null);
    }
  }, [busy, config, note, privacyCheck.allowed, privacyCheck.reason, providerCheck.ready, providerCheck.reason]);

  if (!open || !note) return null;

  // A board, a deck or a table is not text: what the AI writes would break it.
  const canInsert = !readOnly && getNotePageType(note) === 'note';
  const isExpanded = mode.kind !== 'menu';
  const width = isExpanded ? 380 : 244;
  const top = anchorRect ? Math.min(anchorRect.bottom + 6, window.innerHeight - 160) : 52;
  const right = anchorRect ? Math.max(12, window.innerWidth - anchorRect.right) : 16;

  return (
    <div
      ref={popoverRef}
      className={`ai-page-popover${isExpanded ? ' is-expanded' : ''}`}
      style={{ top, right, width: `min(${width}px, calc(100vw - 24px))` }}
      role="dialog"
      aria-modal="false"
      aria-label="Ações de IA da página"
    >
      {mode.kind === 'menu' ? (
        <div className="ai-page-menu" role="menu">
          {PAGE_ACTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className="ai-page-menu-item"
              onClick={() => void runPageAction(item.id, item.label)}
            >
              <strong>{item.label}</strong>
              <span>{item.hint}</span>
            </button>
          ))}
          <button
            type="button"
            role="menuitem"
            className="ai-page-menu-item"
            onClick={() => void runFlashcards()}
          >
            <strong>
              <FlashcardsIcon size={12} /> Gerar flashcards
            </strong>
            <span>Criar cartões de revisão FSRS</span>
          </button>

          <div className="ai-page-menu-sep" role="separator" />

          <button
            type="button"
            role="menuitem"
            className="ai-page-menu-item is-subtle"
            onClick={() => {
              onClose();
              onOpenSideChat();
            }}
          >
            <strong>
              <SparklesIcon size={12} /> Conversar com as notas…
            </strong>
          </button>

          <div className="ai-page-menu-foot">
            <span className="ai-page-menu-model" title={getActiveAiModelName(config)}>
              <span className={`ai-inline-dot${isLocal ? ' is-local' : ''}`} aria-hidden="true" />
              <span>{getActiveAiModelName(config)}</span>
            </span>
            <button
              type="button"
              className="ai-page-menu-cfg"
              onClick={() => {
                onClose();
                onOpenAiSettings();
              }}
            >
              <SettingsIcon size={12} />
              <span>Configurar</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="ai-page-result">
          <header className="ai-page-result-head">
            <button
              type="button"
              className="icon-btn"
              aria-label="Voltar ao menu"
              title="Voltar"
              onClick={() => {
                stop();
                setMode({ kind: 'menu' });
                setError(null);
              }}
            >
              <ArrowLeftIcon size={14} />
            </button>
            <strong>
              {mode.kind === 'flashcards' ? 'Flashcards gerados' : mode.title}
            </strong>
            <div className="ai-studio-header-right">
              {busy && (
                <button type="button" className="spec-chip" onClick={stop}>
                  Parar
                </button>
              )}
              <button
                type="button"
                className="icon-btn"
                aria-label="Fechar"
                onClick={() => {
                  stop();
                  onClose();
                }}
              >
                <CloseIcon size={12} />
              </button>
            </div>
          </header>

          {progress && (
            <div className="ai-inline-progress" role="status">
              <span>{progress.text}</span>
              <span>{Math.round(progress.pct * 100)}%</span>
            </div>
          )}

          {error && (
            <div className="ai-inline-notice is-error" role="alert">
              <span>
                {!privacyCheck.allowed && <LockIcon size={12} />} {error}
              </span>
              {(!providerCheck.ready || !privacyCheck.allowed) && (
                <button
                  type="button"
                  className="spec-chip"
                  onClick={() => {
                    onClose();
                    onOpenAiSettings();
                  }}
                >
                  Configurar IA
                </button>
              )}
            </div>
          )}

          {mode.kind === 'action' && (output || busy) && (
            <>
              <div className="ai-page-result-body">{output || 'Analisando página…'}</div>
              <AiPageNotice read={read} tip={canInsert ? 'Para o resto, selecione um trecho e use a IA nele.' : undefined} />
              {!busy && output.trim() && (
                <div className="ai-inline-actions">
                  {canInsert && (
                    <button
                      type="button"
                      className="primary-mono-btn ai-inline-go-btn"
                      onClick={() => {
                        onInsertIntoNote(output.trim());
                        onClose();
                      }}
                    >
                      <PlusIcon size={12} />
                      <span>Inserir na página</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="spec-chip"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(output.trim());
                        onNotify('Copiado');
                      } catch {
                        onNotify('Não foi possível copiar');
                      }
                    }}
                  >
                    <CopyIcon size={12} />
                    <span>Copiar</span>
                  </button>
                  {!readOnly && (
                    <button
                      type="button"
                      className="spec-chip"
                      onClick={() => {
                        onCreateNoteFromAi(
                          `${mode.title} · ${note.title.trim() || 'Nota'}`,
                          output.trim(),
                        );
                        onClose();
                      }}
                    >
                      <FilePlusIcon size={12} />
                      <span>Nova nota</span>
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {mode.kind === 'flashcards' && (
            <>
              {busy && <div className="ai-page-result-body">{output || 'Gerando cartões…'}</div>}
              {(busy || fcDrafts.length > 0) && <AiPageNotice read={read} />}
              {!busy && fcDrafts.length > 0 && (
                <>
                  <div className="ai-fc-list ai-page-fc-scroll">
                    {fcDrafts.map((card, idx) => (
                      <label key={`${idx}-${card.front}`} className="ai-fc-item">
                        <input
                          type="checkbox"
                          checked={fcSelected.has(idx)}
                          onChange={() =>
                            setFcSelected((prev) => {
                              const next = new Set(prev);
                              if (next.has(idx)) next.delete(idx);
                              else next.add(idx);
                              return next;
                            })
                          }
                        />
                        <div className="ai-fc-item-body">
                          <strong>{card.front}</strong>
                          <p>{card.back}</p>
                        </div>
                      </label>
                    ))}
                  </div>
                  {!readOnly && (
                    <div className="ai-inline-actions">
                      <button
                        type="button"
                        className="primary-mono-btn ai-inline-go-btn"
                        disabled={fcSelected.size === 0}
                        onClick={() => {
                          const chosen = fcDrafts.filter((_, i) => fcSelected.has(i));
                          if (!chosen.length) return;
                          onImportGeneratedFlashcards(
                            chosen,
                            targetFolderId,
                            note.title.trim() || 'Estudos',
                          );
                          onClose();
                        }}
                      >
                        <CheckIcon size={12} />
                        <span>Adicionar {fcSelected.size} ao baralho</span>
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
