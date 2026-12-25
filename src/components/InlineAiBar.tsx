import '../styles/ai-studio.css';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { answerText } from '../lib/aiAnswer';
import {
  INLINE_DRAFT_ACTIONS,
  INLINE_REFINE_CHIPS,
  INLINE_SELECTION_ACTIONS,
  buildInlineEditMessages,
  streamAiChat,
} from '../lib/aiClient';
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
import {
  CheckIcon,
  CloseIcon,
  CopyIcon,
  LockIcon,
  PlusIcon,
  SettingsIcon,
  SparklesIcon,
} from './Icons';

export type InlineAiMode = 'selection' | 'group' | 'block';

export interface InlineAiBarProps {
  mode: InlineAiMode;
  noteTitle: string;
  selectedText?: string;
  surroundingBefore?: string;
  surroundingAfter?: string;
  blockCount?: number;
  /** Whether what was selected is no longer as the AI got it. */
  changed: boolean;
  isNoteProtected: boolean;
  /** When triggered from a 1-click menu item (Reescrever, Resumir, Explicar), runs immediately. */
  autoRun?: { label: string; instruction: string };
  onReplace: (markdown: string) => void;
  onInsertBelow: (markdown: string) => void;
  onOpenAiSettings: () => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

/**
 * Minimal, text-integrated AI command bar anchored directly beneath the active block or
 * selected text inside BlockEditor — zero full-screen modal, live streaming in place.
 */
export function InlineAiBar({
  mode,
  noteTitle,
  selectedText = '',
  surroundingBefore = '',
  surroundingAfter = '',
  blockCount = 1,
  changed,
  isNoteProtected,
  autoRun,
  onReplace,
  onInsertBelow,
  onOpenAiSettings,
  onNotify,
  onClose,
}: InlineAiBarProps) {
  const [config, setConfig] = useState<AiConfig>(() => loadAiConfig());
  const [instruction, setInstruction] = useState('');
  const [raw, setOutput] = useState('');
  const output = answerText(raw);
  /** Whether what is in `output` failed half way, or was made from such a draft: it cannot take the place of the whole passage. */
  const [broken, setBroken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ ratio: number; text: string } | null>(null);
  const [showCustomInput, setShowCustomInput] = useState(!autoRun);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const didAutoRunRef = useRef<string | null>(null);

  useEffect(() => {
    const sync = () => setConfig(loadAiConfig());
    window.addEventListener(AI_CONFIG_CHANGED_EVENT, sync);
    return () => {
      window.removeEventListener(AI_CONFIG_CHANGED_EVENT, sync);
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!showCustomInput) return;
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(t);
  }, [showCustomInput]);

  const providerCheck = isAiProviderConfigured(config);
  const privacyCheck = canSendNoteToAi(isNoteProtected ? { lock: true } : null, config);
  const isLocal = isLocalAi(config);
  const activeModel = getActiveAiModelName(config);
  const presets = mode === 'block' ? INLINE_DRAFT_ACTIONS : INLINE_SELECTION_ACTIONS;

  const stopGeneration = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setProgress(null);
  }, []);

  const runInstruction = useCallback(
    async (rawInstruction: string, refinePrevious = false) => {
      const clean = rawInstruction.trim();
      if (!clean || busy) return;
      if (!providerCheck.ready) {
        setError(providerCheck.reason || 'Configure um provedor de IA primeiro.');
        return;
      }
      if (!privacyCheck.allowed) {
        setError(privacyCheck.reason || 'Página protegida por PIN bloqueada para nuvem.');
        return;
      }

      const prevDraft = refinePrevious ? output.trim() : '';
      const room = aiRoom(config).page;
      const size = (prevDraft || (mode === 'block' ? '' : selectedText.trim())).length;
      if (size > room) {
        setError(`Texto longo demais para este motor: ${size} caracteres, e cabem ${room}. Selecione um pedaço menor.`);
        return;
      }

      setError(null);
      setBusy(true);
      setBroken(refinePrevious && broken);
      setOutput('');

      const ac = new AbortController();
      abortRef.current = ac;

      const messages = buildInlineEditMessages({
        instruction: clean,
        selectedText: mode === 'block' ? undefined : selectedText,
        noteTitle,
        surroundingBefore,
        surroundingAfter,
        previousOutput: prevDraft || undefined,
        systemPrompt: config.systemPrompt,
        room,
      });

      try {
        await streamAiChat({
          config,
          messages,
          signal: ac.signal,
          onToken: (delta) => setOutput((prev) => prev + delta),
          onProgress: (ratio, text) => setProgress({ ratio, text }),
        });
        setInstruction('');
      } catch (err) {
        if (!ac.signal.aborted) {
          setBroken(true);
          setError(err instanceof Error ? err.message : 'Falha ao executar ação de IA.');
        }
      } finally {
        // Stopped, it may end only after the next one began.
        if (!abortRef.current || abortRef.current === ac) {
          abortRef.current = null;
          setBusy(false);
          setProgress(null);
        }
      }
    },
    [
      broken,
      busy,
      config,
      mode,
      noteTitle,
      output,
      privacyCheck.allowed,
      privacyCheck.reason,
      providerCheck.ready,
      providerCheck.reason,
      selectedText,
      surroundingAfter,
      surroundingBefore,
    ],
  );

  useEffect(() => {
    if (!autoRun) return;
    const runKey = `${autoRun.label}:${autoRun.instruction}:${selectedText}`;
    if (didAutoRunRef.current === runKey) return;
    didAutoRunRef.current = runKey;
    void runInstruction(autoRun.instruction, false);
  }, [autoRun, runInstruction, selectedText]);

  useEffect(() => {
    const onEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        stopGeneration();
        onClose();
      }
    };
    window.addEventListener('keydown', onEsc, true);
    return () => window.removeEventListener('keydown', onEsc, true);
  }, [onClose, stopGeneration]);

  const canReplace = mode === 'block' || !(broken || changed);
  const whyNot = changed ? 'O texto mudou depois que a IA leu.' : 'O ajuste partiu de uma resposta incompleta.';

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!instruction.trim() && output.trim() && !busy && canReplace) {
      onReplace(output.trim());
      onClose();
      return;
    }
    void runInstruction(instruction, Boolean(output.trim()));
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      stopGeneration();
      onClose();
    }
  };

  const handleCopy = async () => {
    if (!output.trim()) return;
    try {
      await navigator.clipboard.writeText(output.trim());
      onNotify('Texto da IA copiado');
    } catch {
      onNotify('Não foi possível copiar');
    }
  };

  const scopeLabel =
    mode === 'selection'
      ? `Trecho (${selectedText.trim().length} car.)`
      : mode === 'group'
        ? `${blockCount} ${blockCount === 1 ? 'bloco' : 'blocos'}`
        : 'Escrever aqui';

  const replaceLabel =
    mode === 'selection'
      ? 'Substituir trecho'
      : mode === 'group'
        ? 'Substituir blocos'
        : 'Inserir aqui';

  return (
    <div
      className="ai-inline-bar"
      role="region"
      aria-label="Assistente de IA no texto"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {!showCustomInput && autoRun ? (
        <div className="ai-inline-input-row">
          <span className="ai-inline-spark" aria-hidden="true">
            <SparklesIcon size={14} />
          </span>
          <strong className="ai-inline-action-title">
            {autoRun.label}
            {busy ? '…' : ''}
          </strong>
          <button
            type="button"
            className="ai-inline-model-btn"
            title="Trocar provedor ou modelo de IA"
            onClick={onOpenAiSettings}
          >
            <span className={`ai-inline-dot${isLocal ? ' is-local' : ''}`} aria-hidden="true" />
            <span>{activeModel}</span>
          </button>
          {busy ? (
            <button type="button" className="spec-chip" onClick={stopGeneration}>
              Parar
            </button>
          ) : (
            <button
              type="button"
              className="spec-chip"
              onClick={() => setShowCustomInput(true)}
            >
              Pedir ajuste
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label="Fechar IA inline"
            title="Fechar (Esc)"
            onClick={() => {
              stopGeneration();
              onClose();
            }}
          >
            <CloseIcon size={12} />
          </button>
        </div>
      ) : (
        <form className="ai-inline-input-row" onSubmit={handleSubmit}>
          <span className="ai-inline-spark" aria-hidden="true">
            <SparklesIcon size={14} />
          </span>
          <input
            ref={inputRef}
            type="text"
            className="ai-inline-input"
            value={instruction}
            disabled={busy}
            placeholder={
              output.trim()
                ? 'Peça um ajuste…'
                : mode === 'block'
                  ? 'Escreva o que gerar ou continuar…'
                  : 'O que fazer com o trecho?'
            }
            onChange={(e) => setInstruction(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          <span className="ai-inline-scope-tag" title={selectedText ? selectedText.slice(0, 140) : undefined}>
            {scopeLabel}
          </span>
          <button
            type="button"
            className="ai-inline-model-btn"
            title="Trocar provedor ou modelo de IA"
            onClick={onOpenAiSettings}
          >
            <span className={`ai-inline-dot${isLocal ? ' is-local' : ''}`} aria-hidden="true" />
            <span>{activeModel}</span>
          </button>
          {busy ? (
            <button type="button" className="spec-chip" onClick={stopGeneration}>
              Parar
            </button>
          ) : (
            <button
              type="submit"
              className="primary-mono-btn ai-inline-go-btn"
              disabled={!instruction.trim() || !providerCheck.ready || !privacyCheck.allowed}
            >
              Gerar
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label="Fechar IA inline"
            title="Fechar (Esc)"
            onClick={() => {
              stopGeneration();
              onClose();
            }}
          >
            <CloseIcon size={12} />
          </button>
        </form>
      )}

      {!providerCheck.ready && (
        <div className="ai-inline-notice">
          <span>{providerCheck.reason}</span>
          <button type="button" className="spec-chip" onClick={onOpenAiSettings}>
            <SettingsIcon size={12} />
            <span>Configurar IA</span>
          </button>
        </div>
      )}

      {providerCheck.ready && !privacyCheck.allowed && (
        <div className="ai-inline-notice is-warn">
          <LockIcon size={12} />
          <span>Página com PIN bloqueada para nuvem. Use Ollama/WebGPU ou libere nas configurações.</span>
          <button type="button" className="spec-chip" onClick={onOpenAiSettings}>
            Configurar
          </button>
        </div>
      )}

      {progress && (
        <div className="ai-inline-progress" role="status">
          <span>{progress.text}</span>
          <span>{Math.round(progress.ratio * 100)}%</span>
        </div>
      )}

      {error && (
        <div className="ai-inline-notice is-error" role="alert">
          <span>{error}</span>
        </div>
      )}

      {!output && !busy && providerCheck.ready && privacyCheck.allowed && (
        <div className="ai-inline-presets">
          {presets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="ai-inline-chip"
              onClick={() => void runInstruction(preset.instruction, false)}
            >
              {preset.label}
            </button>
          ))}
        </div>
      )}

      {(output || busy) && (
        <div className="ai-inline-result">
          <div className="ai-inline-preview">
            {output || 'Escrevendo…'}
          </div>
          {!busy && output.trim() && (
            <>
              {!canReplace && !error && (
                <div className="ai-inline-notice">
                  <span>{whyNot} Por isso não dá para substituir o trecho.</span>
                </div>
              )}
              <div className="ai-inline-actions">
                {canReplace && (
                  <button
                    type="button"
                    className="primary-mono-btn ai-inline-go-btn"
                    onClick={() => {
                      onReplace(output.trim());
                      onClose();
                    }}
                  >
                    <CheckIcon size={12} />
                    <span>{replaceLabel}</span>
                  </button>
                )}
                {mode !== 'block' && (
                  <button
                    type="button"
                    className="spec-chip"
                    onClick={() => {
                      onInsertBelow(output.trim());
                      onClose();
                    }}
                  >
                    <PlusIcon size={12} />
                    <span>Inserir abaixo</span>
                  </button>
                )}
                <button type="button" className="spec-chip" onClick={() => void handleCopy()}>
                  <CopyIcon size={12} />
                  <span>Copiar</span>
                </button>
                <button
                  type="button"
                  className="spec-chip"
                  onClick={() => {
                    setOutput('');
                    setError(null);
                    inputRef.current?.focus();
                  }}
                >
                  Descartar
                </button>
              </div>
              <div className="ai-inline-refine-row">
                <span className="ai-inline-refine-label">Ajustar:</span>
                {INLINE_REFINE_CHIPS.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    className="ai-inline-chip"
                    onClick={() => void runInstruction(chip.instruction, true)}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
