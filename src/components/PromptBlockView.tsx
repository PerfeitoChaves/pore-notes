import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { Collapsible } from './Collapsible';
import {
  CheckIcon,
  ChevronRightIcon,
  CloseIcon,
  CopyIcon,
  PromptIcon,
} from './Icons';

interface PromptBlockViewProps {
  title: string;
  body: string;
  collapsed: boolean;
  model?: string;
  tags?: string[];
  editable?: boolean;
  spellCheck?: boolean;
  autoFocusTitle?: boolean;
  onChange?: (patch: {
    title?: string;
    body?: string;
    collapsed?: boolean;
    model?: string;
    tags?: string[];
  }) => void;
  onRemove?: () => void;
}

const PROMPT_MODELS = ['GPT-4o', 'Claude', 'Gemini', 'Midjourney', 'Llama', 'Outro'];
const PROMPT_VAR_REGEX = /\{\{\s*([^{}\n]{1,40}?)\s*\}\}/g;

export function PromptBlockView({
  title,
  body,
  collapsed: initialCollapsed,
  model = '',
  tags = [],
  editable = false,
  spellCheck = true,
  autoFocusTitle = false,
  onChange,
  onRemove,
}: PromptBlockViewProps) {
  const [localCollapsed, setLocalCollapsed] = useState(initialCollapsed);
  const [copied, setCopied] = useState(false);
  const [varValues, setVarValues] = useState<Record<string, string>>({});
  const [tagDraft, setTagDraft] = useState('');

  const titleRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingFocusBodyRef = useRef(false);

  useEffect(() => {
    setLocalCollapsed(initialCollapsed);
  }, [initialCollapsed]);

  useEffect(() => {
    if (autoFocusTitle && editable) {
      titleRef.current?.focus();
    }
  }, [autoFocusTitle, editable]);

  const collapsed = editable && onChange ? initialCollapsed : localCollapsed;

  useEffect(() => {
    if (!collapsed && editable && pendingFocusBodyRef.current) {
      pendingFocusBodyRef.current = false;
      textareaRef.current?.focus();
    }
  }, [collapsed, editable]);

  useLayoutEffect(() => {
    if (collapsed || !editable || !textareaRef.current) return;
    const el = textareaRef.current;
    el.style.height = 'auto';
    // Starts at ~3 lines and grows with the text; long prompts scroll inside.
    el.style.height = `${Math.min(360, Math.max(44, el.scrollHeight))}px`;
  }, [collapsed, editable, body]);

  const stats = useMemo(() => {
    const trimmed = body.trim();
    if (!trimmed) return { words: 0, chars: 0, tokens: 0 };
    const words = trimmed.split(/\s+/).filter(Boolean).length;
    const chars = body.length;
    const tokens = Math.max(1, Math.ceil(chars / 4));
    return { words, chars, tokens };
  }, [body]);

  const variables = useMemo(() => {
    const seen = new Set<string>();
    const result: string[] = [];
    const regex = new RegExp(PROMPT_VAR_REGEX.source, 'g');
    let match: RegExpExecArray | null;
    while ((match = regex.exec(body)) !== null) {
      const name = match[1].trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        result.push(name);
      }
    }
    return result;
  }, [body]);

  const filledCount = useMemo(
    () => variables.filter((v) => (varValues[v] ?? '').trim().length > 0).length,
    [variables, varValues],
  );

  const compiledBody = useMemo(() => {
    if (variables.length === 0 || filledCount === 0) return body;
    return body.replace(
      new RegExp(PROMPT_VAR_REGEX.source, 'g'),
      (full, rawName: string) => {
        const key = rawName.trim();
        const val = varValues[key];
        return val && val.length > 0 ? val : full;
      },
    );
  }, [body, variables.length, filledCount, varValues]);

  const toggleCollapsed = () => {
    const next = !collapsed;
    if (editable && onChange) {
      onChange({ collapsed: next });
    } else {
      setLocalCollapsed(next);
    }
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(compiledBody);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handlePasteFromClipboard = async () => {
    if (!editable || !onChange) return;
    try {
      const clipText = await navigator.clipboard.readText();
      if (!clipText) return;
      const el = textareaRef.current;
      if (el) {
        const start = el.selectionStart;
        const end = el.selectionEnd;
        const nextBody = `${body.slice(0, start)}${clipText}${body.slice(end)}`;
        onChange({ body: nextBody });
        window.requestAnimationFrame(() => {
          el.focus();
          const pos = start + clipText.length;
          el.setSelectionRange(pos, pos);
        });
      } else {
        onChange({ body: body ? `${body}\n${clipText}` : clipText });
      }
    } catch {
      textareaRef.current?.focus();
    }
  };

  const handleTextareaKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    e.stopPropagation();
    if (e.key === 'Tab') {
      e.preventDefault();
      const el = textareaRef.current;
      if (!el || !onChange) return;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = `${body.slice(0, start)}  ${body.slice(end)}`;
      onChange({ body: next });
      window.requestAnimationFrame(() => {
        el.setSelectionRange(start + 2, start + 2);
      });
    }
  };

  const addPromptTag = (raw: string) => {
    if (!editable || !onChange) return;
    const normalized = raw.replace(/[|,\]]/g, '').trim().toLowerCase();
    if (!normalized) {
      setTagDraft('');
      return;
    }
    if (!tags.includes(normalized)) {
      onChange({ tags: [...tags, normalized] });
    }
    setTagDraft('');
  };

  const removePromptTag = (tagToRemove: string) => {
    if (!editable || !onChange) return;
    onChange({ tags: tags.filter((t) => t !== tagToRemove) });
  };

  const modelOptions = useMemo(() => {
    const cleanModel = model.trim();
    if (cleanModel && !PROMPT_MODELS.includes(cleanModel)) {
      return [cleanModel, ...PROMPT_MODELS];
    }
    return PROMPT_MODELS;
  }, [model]);

  const oneLinePreview = useMemo(() => {
    const cleaned = body.replace(/\s+/g, ' ').trim();
    if (!cleaned) return 'Prompt vazio — clique para expandir e colar';
    return cleaned.length > 96 ? `${cleaned.slice(0, 96).trimEnd()}…` : cleaned;
  }, [body]);

  const headerCopyLabel = filledCount > 0 ? 'Copiar pronto' : 'Copiar';

  const showFooterMeta = Boolean(editable && onChange) || model.trim() !== '' || tags.length > 0;

  return (
    <div className={`pore-prompt-card${collapsed ? ' pore-prompt-card--collapsed' : ''}`}>
      <div className="pore-prompt-header">
        <button
          type="button"
          className="pore-prompt-toggle"
          onClick={toggleCollapsed}
          aria-expanded={!collapsed}
          title={collapsed ? 'Expandir prompt' : 'Minimizar prompt'}
          aria-label={collapsed ? 'Expandir prompt' : 'Minimizar prompt'}
        >
          <span className={`pore-chevron${!collapsed ? ' pore-chevron--open' : ''}`}>
            <ChevronRightIcon size={13} />
          </span>
        </button>

        <span className="pore-prompt-icon" aria-hidden="true">
          <PromptIcon size={13} />
        </span>

        {editable && onChange ? (
          <input
            ref={titleRef}
            type="text"
            className="pore-prompt-title-input"
            value={title}
            placeholder="Nome do prompt"
            spellCheck={spellCheck}
            onChange={(e) => onChange({ title: e.target.value })}
            onPaste={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') {
                e.preventDefault();
                if (collapsed) {
                  pendingFocusBodyRef.current = true;
                  onChange({ collapsed: false });
                } else {
                  textareaRef.current?.focus();
                }
              }
            }}
            aria-label="Nome do prompt"
          />
        ) : (
          <button
            type="button"
            className="pore-prompt-title-readonly"
            onClick={toggleCollapsed}
          >
            {title.trim() || 'Prompt sem nome'}
          </button>
        )}

        {collapsed ? (
          <button
            type="button"
            className="pore-prompt-inline-preview"
            onClick={toggleCollapsed}
            title="Expandir prompt"
          >
            {oneLinePreview}
          </button>
        ) : (
          <span className="pore-prompt-spacer" />
        )}

        {model.trim() && (
          <span className="pore-prompt-model-pill" title={`Modelo: ${model.trim()}`}>
            {model.trim()}
          </span>
        )}

        <div className="pore-prompt-actions">
          <button
            type="button"
            className="pore-prompt-icon-btn"
            onClick={handleCopyPrompt}
            title={
              copied
                ? 'Copiado'
                : filledCount > 0
                  ? 'Copiar prompt preenchido com as variáveis'
                  : 'Copiar prompt'
            }
            aria-label={headerCopyLabel}
          >
            {copied ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
          </button>
          {editable && onRemove && (
            <button
              type="button"
              className="pore-prompt-icon-btn pore-prompt-icon-btn--danger"
              onClick={onRemove}
              title="Remover bloco de prompt"
              aria-label="Remover bloco de prompt"
            >
              <CloseIcon size={12} />
            </button>
          )}
        </div>
      </div>

      <Collapsible open={!collapsed}>
        <div className="pore-prompt-body">
          {variables.length > 0 && (
            <div className="pore-prompt-vars">
              <div className="pore-prompt-vars-head">
                <span>Variáveis ({variables.length})</span>
                {filledCount > 0 && (
                  <button
                    type="button"
                    className="pore-prompt-vars-clear"
                    onClick={() => setVarValues({})}
                  >
                    Limpar
                  </button>
                )}
              </div>
              <div className="pore-prompt-var-grid">
                {variables.map((varName) => (
                  <label key={varName} className="pore-prompt-var-field">
                    <span className="pore-prompt-var-label">{`{{${varName}}}`}</span>
                    <input
                      type="text"
                      className="pore-prompt-var-input"
                      value={varValues[varName] ?? ''}
                      placeholder={`Valor de ${varName}…`}
                      onChange={(e) =>
                        setVarValues((prev) => ({ ...prev, [varName]: e.target.value }))
                      }
                      onPaste={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                    />
                  </label>
                ))}
              </div>
            </div>
          )}

          {editable && onChange ? (
            <textarea
              ref={textareaRef}
              className="pore-prompt-textarea"
              rows={1}
              value={body}
              placeholder="Cole ou escreva o prompt… use {{variavel}} para campos preenchíveis"
              onChange={(e) => onChange({ body: e.target.value })}
              onKeyDown={handleTextareaKeyDown}
              onPaste={(e) => e.stopPropagation()}
              spellCheck={spellCheck}
              aria-label="Texto do prompt"
            />
          ) : (
            <div className="pore-prompt-readonly">
              {body.trim() ? body : 'Prompt vazio.'}
            </div>
          )}

          <div className="pore-prompt-footer">
            {showFooterMeta && (
              <div className="pore-prompt-meta">
                {editable && onChange && (
                  <select
                    className="pore-prompt-model-select"
                    value={model}
                    onChange={(e) => onChange({ model: e.target.value })}
                    onKeyDown={(e) => e.stopPropagation()}
                    aria-label="Modelo do prompt"
                  >
                    <option value="">Qualquer modelo</option>
                    {modelOptions.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                )}
                {tags.map((tag) => (
                  <span key={tag} className="pore-prompt-tag-chip">
                    <span>#{tag}</span>
                    {editable && onChange && (
                      <button
                        type="button"
                        className="pore-prompt-tag-remove"
                        onClick={() => removePromptTag(tag)}
                        aria-label={`Remover tag ${tag}`}
                      >
                        ×
                      </button>
                    )}
                  </span>
                ))}
                {editable && onChange && (
                  <input
                    type="text"
                    className="pore-prompt-tag-input"
                    value={tagDraft}
                    placeholder="+ tag"
                    onChange={(e) => setTagDraft(e.target.value)}
                    onPaste={(e) => e.stopPropagation()}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter' || e.key === ',') {
                        e.preventDefault();
                        addPromptTag(tagDraft);
                      } else if (e.key === 'Backspace' && tagDraft === '' && tags.length > 0) {
                        removePromptTag(tags[tags.length - 1]);
                      }
                    }}
                    onBlur={() => {
                      if (tagDraft.trim()) addPromptTag(tagDraft);
                    }}
                    aria-label="Adicionar tag ao prompt"
                  />
                )}
              </div>
            )}
            <div className="pore-prompt-footer-actions">
              <span
                className="pore-prompt-stats"
                title={`${stats.words} palavras · ${stats.chars} caracteres · ~${stats.tokens} tokens`}
              >
                {stats.words} {stats.words === 1 ? 'palavra' : 'palavras'} · ~{stats.tokens} tokens
              </span>
              {editable && onChange && (
                <button
                  type="button"
                  className="pore-prompt-text-btn"
                  onClick={handlePasteFromClipboard}
                  title="Colar da área de transferência"
                >
                  Colar
                </button>
              )}
            </div>
          </div>
        </div>
      </Collapsible>
    </div>
  );
}
