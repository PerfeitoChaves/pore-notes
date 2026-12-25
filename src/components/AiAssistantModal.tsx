import '../styles/ai-studio.css';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { useBackLayer } from '../hooks/useBackLayer';
import { usePresence } from '../hooks/usePresence';
import {
  AI_QUICK_ACTIONS,
  buildFlashcardGeneratorMessages,
  buildQuickActionMessages,
  streamAiChat,
  type AiQuickAction,
} from '../lib/aiClient';
import { answerText } from '../lib/aiAnswer';
import {
  buildWorkspaceRagContext,
  chatHistory,
  fitTalk,
  parseGeneratedFlashcards,
  readPageForAi,
  type AiChatScope,
  type AiChatTurn,
  type FlashcardSource,
  type GeneratedFlashcardDraft,
  type PageRead,
  type RagSource,
} from '../lib/aiRag';
import {
  AI_CONFIG_CHANGED_EVENT,
  aiRoom,
  canSendNoteToAi,
  getActiveAiModelName,
  getAiProviderLabel,
  isAiProviderConfigured,
  isLocalAi,
  loadAiConfig,
  saveAiConfig,
  type AiChatMessage,
  type AiConfig,
} from '../lib/aiSettings';
import { getNotePageType } from '../lib/pageTypes';
import type { Note, WorkspaceCategory, WorkspaceFolder } from '../types/note';
import { AiPageNotice } from './AiPageNotice';
import {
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

export type AiStudioTab = 'chat' | 'actions' | 'flashcards';

interface UiChatTurn extends AiChatTurn {
  id: string;
  sources?: RagSource[];
  /** Whether the engine that answered was not told all that was said before. */
  untold?: boolean;
  /** Whether the page was too long for the engine, which had only parts of it. */
  partial?: boolean;
  /** How many pages with a PIN the search left out. */
  locked?: number;
}

/** Says that an answer does not cover some pages it would be taken to. */
function LockedOut({ pages = 0 }: { pages?: number }) {
  if (!pages) return null;
  return (
    <div className="ai-msg-sources">
      <LockIcon size={12} />
      <span>{pages === 1 ? '1 página com PIN ficou de fora.' : `${pages} páginas com PIN ficaram de fora.`}</span>
    </div>
  );
}

/** What the answer on show was made from. */
interface ActionSource extends PageRead {
  noteId: string;
  title: string;
  content: string;
  /** Whether the AI got to the end of its answer. */
  answered: boolean;
}

interface AiAssistantModalProps {
  open: boolean;
  initialTab?: AiStudioTab;
  initialScope?: AiChatScope;
  activeNote: Note | null;
  activeFolderId: string | null;
  notes: Note[];
  folders: WorkspaceFolder[];
  categories: WorkspaceCategory[];
  unlockedIds: Set<string>;
  readOnly?: boolean;
  onInsertIntoNote: (markdown: string) => void;
  onReplaceNoteContent: (markdown: string) => Promise<void>;
  onCreateNoteFromAi: (title: string, content: string) => void;
  onImportGeneratedFlashcards: (cards: GeneratedFlashcardDraft[], from: FlashcardSource) => void;
  onSelectNote: (noteId: string) => void;
  onOpenAiSettings: () => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

export function AiAssistantModal({
  open,
  initialTab = 'chat',
  initialScope,
  activeNote,
  activeFolderId,
  notes,
  folders,
  categories,
  unlockedIds,
  readOnly = false,
  onInsertIntoNote,
  onReplaceNoteContent,
  onCreateNoteFromAi,
  onImportGeneratedFlashcards,
  onSelectNote,
  onOpenAiSettings,
  onNotify,
  onClose,
}: AiAssistantModalProps) {
  const { mounted, stage } = usePresence(open, 180);
  const panelRef = useRef<HTMLElement>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [config, setConfig] = useState<AiConfig>(() => loadAiConfig());
  const [tab, setTab] = useState<AiStudioTab>(initialTab);
  const [scope, setScope] = useState<AiChatScope>(
    initialScope ?? (activeFolderId ? 'folder' : activeNote ? 'note' : 'workspace'),
  );
  const [turns, setTurns] = useState<UiChatTurn[]>([]);
  const [promptInput, setPromptInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progressInfo, setProgressInfo] = useState<{ pct: number; text: string } | null>(null);

  // Quick actions state
  const [actionRaw, setActionOutput] = useState('');
  const actionOutput = answerText(actionRaw);
  const [actionTitle, setActionTitle] = useState('');
  const [actionSource, setActionSource] = useState<ActionSource | null>(null);
  const [customActionInstruction, setCustomActionInstruction] = useState('');

  // Flashcards generator state
  const [fcCount, setFcCount] = useState(8);
  const [fcSourceMode, setFcSourceMode] = useState<'note' | 'folder'>(
    activeFolderId ? 'folder' : 'note',
  );
  const [fcGuidance, setFcGuidance] = useState('');
  /** What the cards on show were made from: by now another page may be open. */
  const [fcSource, setFcSource] = useState<{ from: FlashcardSource; read: PageRead | null; locked: number } | null>(null);
  const [fcRawOutput, setFcRawOutput] = useState('');
  const [fcDrafts, setFcDrafts] = useState<GeneratedFlashcardDraft[]>([]);
  const [fcSelected, setFcSelected] = useState<Set<number>>(() => new Set());

  useBackLayer(open, () => {
    abortRef.current?.abort();
    onClose();
  });

  useEffect(() => {
    const onChanged = (e: Event) => {
      const next = (e as CustomEvent<AiConfig>).detail;
      if (next) setConfig(next);
    };
    window.addEventListener(AI_CONFIG_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(AI_CONFIG_CHANGED_EVENT, onChanged);
  }, []);

  useEffect(() => {
    if (!open) return;
    setConfig(loadAiConfig());
    setTab(initialTab);
    setError(null);
  }, [initialTab, open]);

  // By the page's id: the panel stays open beside it, and the page itself changes with every letter written.
  const activeNoteId = activeNote?.id;
  useEffect(() => {
    if (!open) return;
    if (initialScope) {
      setScope(initialScope);
    } else if (activeFolderId) {
      setScope('folder');
      setFcSourceMode('folder');
    } else if (activeNoteId) {
      setScope('note');
      setFcSourceMode('note');
    } else {
      setScope('workspace');
    }
  }, [activeFolderId, activeNoteId, initialScope, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent | globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        const active = document.activeElement;
        if (active instanceof Element && active.closest('.ai-inline-bar, .note-find-bar, .slash-menu')) {
          return;
        }
        e.stopPropagation();
        abortRef.current?.abort();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, open]);

  useEffect(() => {
    return () => abortRef.current?.abort();
  }, []);

  useEffect(() => {
    if (feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [turns, busy]);

  const activeFolder = useMemo(
    () => (activeFolderId ? folders.find((f) => f.id === activeFolderId) ?? null : null),
    [activeFolderId, folders],
  );

  const effectiveFolderId = useMemo(() => {
    if (activeFolderId) return activeFolderId;
    if (activeNote?.folderId) return activeNote.folderId;
    if (activeNote?.categoryId) {
      return categories.find((c) => c.id === activeNote.categoryId)?.folderId ?? null;
    }
    return null;
  }, [activeFolderId, activeNote, categories]);

  const effectiveFolderName = useMemo(() => {
    if (!effectiveFolderId) return null;
    return folders.find((f) => f.id === effectiveFolderId)?.name ?? null;
  }, [effectiveFolderId, folders]);

  const providerCheck = useMemo(() => isAiProviderConfigured(config), [config]);
  const isLocal = isLocalAi(config);
  // A board, a deck or a table is not text: what the AI writes would break it.
  const canInsert = Boolean(!readOnly && activeNote && getNotePageType(activeNote) === 'note' && !activeNote.lockedEdit && (!activeNote.lock || unlockedIds.has(activeNote.id)));
  // The answer stays on show when another page is opened, and can be put there too: below what it has.
  const elsewhere = Boolean(actionSource && activeNote && actionSource.noteId !== activeNote.id);
  // Only an answer to the whole page, as it still is, can take its place.
  const changed = actionSource?.content !== activeNote?.content;
  const canReplace = Boolean(canInsert && !elsewhere && !changed && actionSource?.answered && actionSource.asWritten);
  const whyNot =
    !canInsert || elsewhere || !actionSource
      ? null
      : actionSource.share === 1 && !actionSource.asWritten
        ? 'A IA leu só o texto, sem as imagens e os links.'
        : actionSource.asWritten && actionSource.answered && changed
          ? 'A página mudou depois que a IA leu.'
          : null;

  const stopGeneration = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setProgressInfo(null);
  }, []);

  /** Stopped, a run may end only after the next one began: that one goes on. */
  const endRun = useCallback((ac: AbortController) => {
    if (abortRef.current && abortRef.current !== ac) return;
    abortRef.current = null;
    setBusy(false);
    setProgressInfo(null);
  }, []);

  const copyMarkdown = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        onNotify('Copiado para a área de transferência');
      } catch {
        onNotify('Não foi possível copiar');
      }
    },
    [onNotify],
  );

  const handleSendChat = useCallback(
    async (explicitPrompt?: string) => {
      const text = (explicitPrompt ?? promptInput).trim();
      if (!text || busy) return;
      setError(null);

      if (scope === 'note' && activeNote) {
        const perm = canSendNoteToAi(activeNote, config);
        if (!perm.allowed) {
          setError(perm.reason ?? 'Nota protegida por PIN.');
          return;
        }
      }

      const allowLockedNotes = isLocal || config.allowLockedNotesOnCloud;
      const room = aiRoom(config);
      const history = chatHistory(turns, notes, allowLockedNotes);
      const rag = buildWorkspaceRagContext({
        query: text,
        asked: history.filter((t) => t.role === 'user').map((t) => t.content).reverse(),
        scope,
        activeNote,
        activeFolderId: effectiveFolderId,
        notes,
        folders,
        categories,
        unlockedIds,
        allowLockedNotes,
        maxChars: room.page,
      });
      const pages = [...new Set([...rag.sources.map((s) => s.noteId), ...history.flatMap((t) => t.pages)])];

      const userTurn: UiChatTurn = {
        id: `u_${Date.now()}`,
        role: 'user',
        content: text,
        pages,
      };
      const assistantId = `a_${Date.now() + 1}`;
      const assistantTurn: UiChatTurn = {
        id: assistantId,
        role: 'assistant',
        content: '',
        pages,
        sources: rag.sources.length > 0 ? rag.sources : undefined,
        untold: turns.slice(-8).some((t) => !history.includes(t)),
        partial: rag.partial,
        locked: rag.skippedLockedCount,
      };
      const systemContent = rag.contextPrompt
        ? `${config.systemPrompt}\n\n${rag.contextPrompt}`
        : config.systemPrompt;

      const messages: AiChatMessage[] = [
        { role: 'system', content: systemContent },
        ...fitTalk(history, text, room.talk),
      ];

      setPromptInput('');
      setTurns((prev) => [...prev, userTurn, assistantTurn]);
      setBusy(true);
      setProgressInfo(null);

      const ac = new AbortController();
      abortRef.current = ac;

      try {
        await streamAiChat({
          config,
          messages,
          signal: ac.signal,
          onProgress: (pct, msg) => setProgressInfo({ pct, text: msg }),
          onToken: (delta) => {
            setProgressInfo(null);
            setTurns((prev) =>
              prev.map((t) => (t.id === assistantId ? { ...t, content: t.content + delta } : t)),
            );
          },
        });
      } catch (err) {
        if (!ac.signal.aborted) setError(err instanceof Error ? err.message : 'Erro ao conversar com a IA.');
      } finally {
        endRun(ac);
        // It failed, or was stopped, before a word.
        setTurns((prev) => prev.filter((t) => t.id !== assistantId || answerText(t.content)));
      }
    },
    [
      activeNote,
      busy,
      categories,
      config,
      effectiveFolderId,
      endRun,
      folders,
      isLocal,
      notes,
      promptInput,
      scope,
      turns,
      unlockedIds,
    ],
  );

  const handleRunQuickAction = useCallback(
    async (action: AiQuickAction) => {
      if (busy) return;
      setError(null);
      if (!activeNote) {
        setError('Abra uma página primeiro para aplicar ações rápidas.');
        return;
      }
      if (activeNote.lock && !unlockedIds.has(activeNote.id)) {
        setError('Desbloqueie a página com PIN antes de usar ações de IA.');
        return;
      }
      const perm = canSendNoteToAi(activeNote, config);
      if (!perm.allowed) {
        setError(perm.reason ?? 'Nota protegida por PIN.');
        return;
      }
      const read = readPageForAi(activeNote, aiRoom(config).page);
      if (!read.text) {
        setError('A página atual está vazia.');
        return;
      }
      const source: ActionSource = {
        ...read,
        noteId: activeNote.id,
        title: activeNote.title.trim() || 'Nota',
        content: activeNote.content,
        answered: false,
      };

      setActionTitle(action.label);
      setActionSource(source);
      setActionOutput('');
      setBusy(true);
      setProgressInfo(null);

      const ac = new AbortController();
      abortRef.current = ac;
      try {
        const messages = buildQuickActionMessages(
          action,
          activeNote.title,
          read.text,
          config.systemPrompt,
        );
        await streamAiChat({
          config,
          messages,
          signal: ac.signal,
          onProgress: (pct, msg) => setProgressInfo({ pct, text: msg }),
          onToken: (delta) => {
            setProgressInfo(null);
            setActionOutput((prev) => prev + delta);
          },
        });
        if (!ac.signal.aborted) setActionSource({ ...source, answered: true });
      } catch (err) {
        if (!ac.signal.aborted) {
          setError(err instanceof Error ? err.message : 'Erro ao executar ação de IA.');
        }
      } finally {
        endRun(ac);
      }
    },
    [activeNote, busy, config, endRun, unlockedIds],
  );

  const handleGenerateFlashcards = useCallback(async () => {
    if (busy) return;
    setError(null);

    const room = aiRoom(config).page;
    let sourceText = '';
    let sourceLabel = '';
    let read: PageRead | null = null;
    let from: FlashcardSource | null = null;
    let locked = 0;

    if (fcSourceMode === 'folder' && effectiveFolderId) {
      from = { folderId: effectiveFolderId };
      const rag = buildWorkspaceRagContext({
        query: fcGuidance || 'conceitos principais definicoes comandos praticas',
        scope: 'folder',
        activeNote,
        activeFolderId: effectiveFolderId,
        notes,
        folders,
        categories,
        unlockedIds,
        allowLockedNotes: isLocal || config.allowLockedNotesOnCloud,
        maxChunks: 12,
        maxChars: Math.min(12_000, room),
      });
      sourceText = rag.contextPrompt;
      locked = rag.skippedLockedCount;
      sourceLabel = effectiveFolderName ? `Projeto "${effectiveFolderName}"` : 'Pasta atual';
    } else if (activeNote) {
      if (activeNote.lock && !unlockedIds.has(activeNote.id)) {
        setError('Desbloqueie a página com PIN antes de gerar flashcards.');
        return;
      }
      const perm = canSendNoteToAi(activeNote, config);
      if (!perm.allowed) {
        setError(perm.reason ?? 'Nota protegida por PIN.');
        return;
      }
      from = { noteId: activeNote.id };
      read = readPageForAi(activeNote, room);
      sourceText = read.text;
      sourceLabel = activeNote.title.trim() || 'Página atual';
    }

    if (!from || !sourceText.trim()) {
      setError('Não há conteúdo de texto disponível na página ou pasta selecionada.');
      return;
    }

    setFcSource({ from, read, locked });
    setFcRawOutput('');
    setFcDrafts([]);
    setFcSelected(new Set());
    setBusy(true);
    setProgressInfo(null);

    const ac = new AbortController();
    abortRef.current = ac;

    try {
      const messages = buildFlashcardGeneratorMessages({
        sourceLabel,
        sourceText,
        count: fcCount,
        extraGuidance: fcGuidance,
      });
      const full = await streamAiChat({
        config,
        messages,
        signal: ac.signal,
        onProgress: (pct, msg) => setProgressInfo({ pct, text: msg }),
        onToken: (delta) => {
          setProgressInfo(null);
          setFcRawOutput((prev) => prev + delta);
        },
      });
      const parsed = parseGeneratedFlashcards(full);
      setFcDrafts(parsed);
      setFcSelected(new Set(parsed.map((_, idx) => idx)));
      if (parsed.length === 0) {
        setError('A IA respondeu, mas não foi possível extrair pares pergunta/resposta. Tente novamente.');
      }
    } catch (err) {
      if (!ac.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Erro ao gerar flashcards com IA.');
      }
    } finally {
      endRun(ac);
    }
  }, [
    activeNote,
    busy,
    categories,
    config,
    effectiveFolderId,
    effectiveFolderName,
    endRun,
    fcCount,
    fcGuidance,
    fcSourceMode,
    folders,
    isLocal,
    notes,
    unlockedIds,
  ]);

  const handleChatKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSendChat();
    }
  };

  const handleCustomActionSubmit = (e: FormEvent) => {
    e.preventDefault();
    const instr = customActionInstruction.trim();
    if (!instr) return;
    void handleRunQuickAction({
      id: 'custom',
      label: 'Instrução personalizada',
      description: instr,
      instruction: instr,
    });
  };

  if (!mounted) return null;

  const starterPrompts =
    scope === 'folder'
      ? [
          'Faça um resumo executivo deste projeto',
          'Quais tópicos ainda estão pendentes nas tarefas e notas?',
          'Monte um roteiro de revisão rápida baseado nestas páginas',
        ]
      : scope === 'note'
        ? [
            'Resuma esta página em 5 pontos-chave',
            'Explique os conceitos desta nota de forma simples',
            'Faça 3 perguntas para testar meu entendimento',
          ]
        : [
            'Quais são os principais temas nas minhas notas?',
            'Me ajude a estruturar um plano de estudos semanal',
            'Explique a diferença entre criptografia simétrica e assimétrica',
          ];

  return (
    <aside
      ref={panelRef}
      className="ai-side-panel"
      data-motion={stage}
      role="dialog"
      aria-modal="false"
      aria-label="Estúdio de IA do pore."
    >
      <header className="ai-studio-header">
        <div className="ai-studio-title-wrap">
          <SparklesIcon size={14} />
          <h2>Assistente</h2>
          <button
            type="button"
            className="ai-inline-model-btn"
            title={`${getAiProviderLabel(config.provider)} · clique para configurar`}
            onClick={() => {
              abortRef.current?.abort();
              onOpenAiSettings();
            }}
          >
            <span className={`ai-inline-dot${isLocal ? ' is-local' : ''}`} aria-hidden="true" />
            <span>{getActiveAiModelName(config)}</span>
          </button>
        </div>
        <div className="ai-studio-header-right">
          <button
            type="button"
            className="icon-btn"
            aria-label="Configurar IA"
            title="Configurar IA"
            onClick={() => {
              abortRef.current?.abort();
              onOpenAiSettings();
            }}
          >
            <SettingsIcon size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Fechar Estúdio de IA"
            title="Fechar (Esc)"
            onClick={() => {
              abortRef.current?.abort();
              onClose();
            }}
          >
            <CloseIcon size={14} />
          </button>
        </div>
      </header>

      <div className="ai-studio-tabs">
        <div className="ai-studio-tab-btns" role="tablist" aria-label="Modos do Estúdio de IA">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'chat'}
            className={`ai-studio-tab${tab === 'chat' ? ' is-active' : ''}`}
            onClick={() => setTab('chat')}
          >
            <SparklesIcon size={12} />
            <span>Chat</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'actions'}
            className={`ai-studio-tab${tab === 'actions' ? ' is-active' : ''}`}
            onClick={() => setTab('actions')}
          >
            <span>Página</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'flashcards'}
            className={`ai-studio-tab${tab === 'flashcards' ? ' is-active' : ''}`}
            onClick={() => setTab('flashcards')}
          >
            <FlashcardsIcon size={12} />
            <span>Flashcards</span>
          </button>
        </div>

        {tab === 'chat' && (
          <div className="ai-preset-row" role="group" aria-label="Contexto do chat">
            {activeNote && (
              <button
                type="button"
                className={`spec-chip${scope === 'note' ? ' is-active' : ''}`}
                aria-pressed={scope === 'note'}
                onClick={() => setScope('note')}
              >
                Página
              </button>
            )}
            {effectiveFolderId && (
              <button
                type="button"
                className={`spec-chip${scope === 'folder' ? ' is-active' : ''}`}
                aria-pressed={scope === 'folder'}
                onClick={() => setScope('folder')}
                title={effectiveFolderName || 'Projeto atual'}
              >
                Projeto{effectiveFolderName ? `: ${effectiveFolderName.slice(0, 14)}` : ''}
              </button>
            )}
            <button
              type="button"
              className={`spec-chip${scope === 'workspace' ? ' is-active' : ''}`}
              aria-pressed={scope === 'workspace'}
              onClick={() => setScope('workspace')}
            >
              Espaço
            </button>
            <button
              type="button"
              className={`spec-chip${scope === 'free' ? ' is-active' : ''}`}
              aria-pressed={scope === 'free'}
              onClick={() => setScope('free')}
            >
              Livre
            </button>
          </div>
        )}
      </div>

      {!providerCheck.ready && (
        <div className="ai-setup-strip">
          <span>Conecte um modelo forte ou use local:</span>
          <div className="ai-setup-strip-actions">
            <button
              type="button"
              className="primary-mono-btn ai-inline-go-btn"
              onClick={onOpenAiSettings}
            >
              Configurar
            </button>
            <button
              type="button"
              className="spec-chip"
              onClick={() => {
                const next = saveAiConfig({ ...config, provider: 'webgpu' });
                setConfig(next);
                onNotify('Alternado para WebGPU Embutido (Offline)');
              }}
            >
              WebGPU
            </button>
          </div>
        </div>
      )}

      {progressInfo && (
        <div className="ai-progress-wrap" style={{ margin: '8px 12px 0' }} role="status">
          <div className="ai-progress-track">
            <span style={{ width: `${Math.round(progressInfo.pct * 100)}%` }} />
          </div>
          <div className="ai-progress-label">
            <span>{progressInfo.text}</span>
            <strong>{Math.round(progressInfo.pct * 100)}%</strong>
          </div>
        </div>
      )}

      {error && (
        <div className="ai-status-banner is-error" style={{ margin: '8px 12px 0' }} role="alert">
          {error}
        </div>
      )}

      <div className="ai-studio-body">
        {tab === 'chat' && (
          <>
            <div ref={feedRef} className="ai-chat-feed">
              {turns.length === 0 ? (
                <div className="ai-chat-empty">
                  <strong>
                    {scope === 'folder' && (activeFolder?.name || effectiveFolderName)
                      ? `Pergunte sobre "${activeFolder?.name || effectiveFolderName}"`
                      : scope === 'note' && activeNote
                        ? `Converse sobre "${activeNote.title.trim() || 'Sem título'}"`
                        : scope === 'workspace'
                          ? 'Pesquise e converse com todo o espaço'
                          : 'Assistente livre ao lado da sua nota'}
                  </strong>
                  <div className="ai-inline-tip">
                    Para editar texto direto na página sem abrir o painel: selecione um trecho e clique em <strong>IA</strong>, digite <kbd>/ia</kbd> ou aperte <kbd>Ctrl+J</kbd>.
                  </div>
                  <div className="ai-starter-chips">
                    {starterPrompts.map((p) => (
                      <button
                        key={p}
                        type="button"
                        className="spec-chip"
                        disabled={busy || !providerCheck.ready}
                        onClick={() => void handleSendChat(p)}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                  turns.map((t) => (t.role === 'user' ? t : { ...t, content: answerText(t.content) })).map((turn) => (
                    <div key={turn.id} className={`ai-msg ai-msg--${turn.role}`}>
                      <div className="ai-msg-bubble">
                        {turn.content || (busy && turn.role === 'assistant' ? 'Pensando…' : '')}
                      </div>
                      {turn.role === 'assistant' && turn.sources && turn.sources.length > 0 && (
                        <div className="ai-msg-sources">
                          <span>Fontes:</span>
                          {turn.sources.map((src) => (
                            <button
                              key={src.noteId}
                              type="button"
                              className="ai-source-chip"
                              onClick={() => {
                                onClose();
                                onSelectNote(src.noteId);
                              }}
                            >
                              {src.title}
                            </button>
                          ))}
                        </div>
                      )}
                      {turn.untold && (
                        <div className="ai-msg-sources">
                          <LockIcon size={12} />
                          <span>O que veio de páginas com PIN não foi enviado a este motor.</span>
                        </div>
                      )}
                      <LockedOut pages={turn.locked} />
                      {turn.partial && (
                        <div className="ai-msg-sources">
                          <span>Página longa para este motor: a IA leu os trechos mais ligados à pergunta.</span>
                        </div>
                      )}
                      {turn.role === 'assistant' && turn.content.trim() && (
                        <div className="ai-msg-actions">
                          <button
                            type="button"
                            className="spec-chip"
                            onClick={() => void copyMarkdown(turn.content)}
                          >
                            <CopyIcon size={12} />
                            <span>Copiar</span>
                          </button>
                          {canInsert && (
                            <button
                              type="button"
                              className="spec-chip"
                              onClick={() => {
                                onInsertIntoNote(turn.content);
                                onNotify('Resposta inserida na página');
                              }}
                            >
                              <PlusIcon size={12} />
                              <span>Inserir na página</span>
                            </button>
                          )}
                          {!readOnly && (
                            <button
                              type="button"
                              className="spec-chip"
                              onClick={() => {
                                onCreateNoteFromAi('Resposta da IA', turn.content);
                                onClose();
                              }}
                            >
                              <FilePlusIcon size={12} />
                              <span>Nova página</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              <form
                className="ai-composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSendChat();
                }}
              >
                <div className="ai-composer-row">
                  <textarea
                    rows={2}
                    placeholder="Pergunte sobre suas notas… (Enter envia)"
                    value={promptInput}
                    disabled={busy}
                    onChange={(e) => setPromptInput(e.target.value)}
                    onKeyDown={handleChatKeyDown}
                  />
                  {busy ? (
                    <button type="button" className="spec-chip" onClick={stopGeneration}>
                      Parar
                    </button>
                  ) : (
                    <button
                      type="submit"
                      className="primary-mono-btn"
                      disabled={!promptInput.trim() || !providerCheck.ready}
                    >
                      <SparklesIcon size={14} />
                      <span>Enviar</span>
                    </button>
                  )}
                </div>
                {turns.length > 0 && !busy && (
                  <div className="ai-actions-row" style={{ marginTop: 0 }}>
                    <button type="button" className="spec-chip" onClick={() => setTurns([])}>
                      Limpar conversa
                    </button>
                  </div>
                )}
              </form>
            </>
          )}

          {tab === 'actions' && (
            <div className="ai-scroll-panel">
              {!activeNote ? (
                <div className="ai-status-banner">
                  Abra uma página para usar ações rápidas de resumo, reescrita, tradução ou checklist.
                </div>
              ) : (
                <>
                  <div className="ai-quick-grid">
                    {AI_QUICK_ACTIONS.map((action) => (
                      <button
                        key={action.id}
                        type="button"
                        className="ai-quick-card"
                        disabled={busy || !providerCheck.ready}
                        onClick={() => void handleRunQuickAction(action)}
                      >
                        <strong>{action.label}</strong>
                        <span>{action.description}</span>
                      </button>
                    ))}
                  </div>

                  <form onSubmit={handleCustomActionSubmit} className="ai-input-row">
                    <input
                      type="text"
                      placeholder="Ou digite uma instrução personalizada sobre esta página…"
                      value={customActionInstruction}
                      disabled={busy}
                      onChange={(e) => setCustomActionInstruction(e.target.value)}
                    />
                    <button
                      type="submit"
                      className="primary-mono-btn"
                      disabled={busy || !customActionInstruction.trim() || !providerCheck.ready}
                    >
                      Executar
                    </button>
                  </form>

                  {(actionOutput || busy) && (
                    <div className="ai-output-box">
                      <div className="ai-provider-card-head">
                        <strong>
                          {actionTitle || 'Resultado da IA'}
                          {elsewhere && ` — ${actionSource?.title}`}
                        </strong>
                        {busy && (
                          <button type="button" className="spec-chip" onClick={stopGeneration}>
                            Parar
                          </button>
                        )}
                      </div>
                      <pre className="ai-output-pre">{actionOutput || 'Gerando…'}</pre>
                      <AiPageNotice read={actionSource} tip={canInsert ? 'Para o resto, selecione um trecho e use a IA nele.' : undefined} />
                      {whyNot && (
                        <div className="ai-inline-notice">
                          <span>{whyNot} Por isso a resposta não pode substituir a página.</span>
                        </div>
                      )}
                      {!busy && actionOutput.trim() && (
                        <div className="ai-actions-row">
                          <button
                            type="button"
                            className="spec-chip"
                            onClick={() => void copyMarkdown(actionOutput)}
                          >
                            <CopyIcon size={12} />
                            <span>Copiar</span>
                          </button>
                          {canInsert && (
                            <>
                              <button
                                type="button"
                                className="primary-mono-btn"
                                onClick={() => {
                                  onInsertIntoNote(actionOutput);
                                  onNotify('Resultado inserido abaixo na página');
                                  onClose();
                                }}
                              >
                                <PlusIcon size={12} />
                                <span>Inserir abaixo</span>
                              </button>
                              {canReplace && (
                                <button
                                  type="button"
                                  className="spec-chip"
                                  onClick={() => {
                                    void onReplaceNoteContent(actionOutput).then(() => {
                                      onNotify('Conteúdo atualizado (versão anterior salva no histórico)');
                                      onClose();
                                    });
                                  }}
                                >
                                  <CheckIcon size={12} />
                                  <span>Substituir página</span>
                                </button>
                              )}
                            </>
                          )}
                          {!readOnly && (
                            <button
                              type="button"
                              className="spec-chip"
                              onClick={() => {
                                onCreateNoteFromAi(
                                  `${actionTitle} — ${actionSource?.title ?? 'Nota'}`,
                                  actionOutput,
                                );
                                onClose();
                              }}
                            >
                              <FilePlusIcon size={12} />
                              <span>Criar nova página</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {tab === 'flashcards' && (
            <div className="ai-scroll-panel">
              <div className="ai-field-stack" style={{ marginTop: 0 }}>
                <div className="ai-preset-row">
                  {activeNote && (
                    <button
                      type="button"
                      className={`spec-chip${fcSourceMode === 'note' ? ' is-active' : ''}`}
                      aria-pressed={fcSourceMode === 'note'}
                      onClick={() => setFcSourceMode('note')}
                    >
                      Fonte: Página atual
                    </button>
                  )}
                  {effectiveFolderId && (
                    <button
                      type="button"
                      className={`spec-chip${fcSourceMode === 'folder' ? ' is-active' : ''}`}
                      aria-pressed={fcSourceMode === 'folder'}
                      onClick={() => setFcSourceMode('folder')}
                    >
                      Fonte: Projeto {effectiveFolderName ? `(${effectiveFolderName})` : ''}
                    </button>
                  )}
                </div>

                <div className="ai-input-row">
                  <label className="ai-field" style={{ width: 150 }}>
                    <span>Quantidade</span>
                    <select
                      value={fcCount}
                      disabled={busy}
                      onChange={(e) => setFcCount(Number(e.target.value))}
                    >
                      <option value={5}>5 flashcards</option>
                      <option value={8}>8 flashcards</option>
                      <option value={12}>12 flashcards</option>
                      <option value={15}>15 flashcards</option>
                    </select>
                  </label>
                  <label className="ai-field" style={{ flex: 1 }}>
                    <span>Foco opcional (ex.: comandos, portas, definições)</span>
                    <input
                      type="text"
                      value={fcGuidance}
                      disabled={busy}
                      placeholder="Opcional: direcione o estilo das perguntas"
                      onChange={(e) => setFcGuidance(e.target.value)}
                    />
                  </label>
                </div>

                <div className="ai-actions-row">
                  {busy ? (
                    <button type="button" className="spec-chip" onClick={stopGeneration}>
                      Parar geração
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="primary-mono-btn"
                      disabled={!providerCheck.ready || (!activeNote && !effectiveFolderId)}
                      onClick={() => void handleGenerateFlashcards()}
                    >
                      <FlashcardsIcon size={14} />
                      <span>Gerar flashcards com IA</span>
                    </button>
                  )}
                  {!isLocal && activeNote?.lock && (
                    <span className="ai-pill">
                      <LockIcon size={12} /> Página com PIN
                    </span>
                  )}
                </div>
              </div>

              {busy && fcRawOutput && (
                <div className="ai-output-box">
                  <pre className="ai-output-pre">{fcRawOutput}</pre>
                </div>
              )}

              {(busy || fcDrafts.length > 0) && (
                <>
                  <AiPageNotice read={fcSource?.read ?? null} />
                  <LockedOut pages={fcSource?.locked} />
                </>
              )}

              {fcDrafts.length > 0 && (
                <>
                  <div className="ai-actions-row" style={{ justifyContent: 'space-between' }}>
                    <strong>
                      {fcSelected.size} de {fcDrafts.length} flashcards selecionados
                    </strong>
                    {!readOnly && (
                      <button
                        type="button"
                        className="primary-mono-btn"
                        disabled={fcSelected.size === 0}
                        onClick={() => {
                          const chosen = fcDrafts.filter((_, idx) => fcSelected.has(idx));
                          if (chosen.length === 0 || !fcSource) return;
                          onImportGeneratedFlashcards(chosen, fcSource.from);
                          onClose();
                        }}
                      >
                        <CheckIcon size={14} />
                        <span>Adicionar ao baralho FSRS</span>
                      </button>
                    )}
                  </div>

                  <div className="ai-fc-list">
                    {fcDrafts.map((card, idx) => {
                      const checked = fcSelected.has(idx);
                      return (
                        <label key={`${idx}-${card.front}`} className="ai-fc-item">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setFcSelected((prev) => {
                                const next = new Set(prev);
                                if (next.has(idx)) next.delete(idx);
                                else next.add(idx);
                                return next;
                              });
                            }}
                          />
                          <div className="ai-fc-item-body">
                            <strong>{card.front}</strong>
                            <p>{card.back}</p>
                            {card.tags.length > 0 && (
                              <div className="ai-preset-row">
                                {card.tags.map((t) => (
                                  <span key={t} className="ai-pill">
                                    #{t}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}
      </div>
    </aside>
  );
}
