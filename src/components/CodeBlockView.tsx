import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { CODE_LANGUAGES } from '../data/mediaCatalog';
import { tokenizeCode } from '../lib/syntaxHighlight';
import { CheckIcon, CodeIcon, CopyIcon, EyeIcon } from './Icons';
import {
  DiagramBlockRenderer,
  MathFormulaRenderer,
  isDiagramLanguage,
  isMathLanguage,
} from './RichCodeRenderers';

interface CodeBlockViewProps {
  code: string;
  language: string;
  editable?: boolean;
  onChangeCode?: (code: string) => void;
  onChangeLanguage?: (language: string) => void;
}

export function CodeBlockView({
  code,
  language,
  editable = false,
  onChangeCode,
  onChangeLanguage,
}: CodeBlockViewProps) {
  const isDiagram = isDiagramLanguage(language);
  const isMath = isMathLanguage(language);
  const isRich = isDiagram || isMath;

  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const tokens = useMemo(
    () => (isRich ? [] : tokenizeCode(code, language)),
    [code, isRich, language],
  );

  useLayoutEffect(() => {
    if (!editing || !textareaRef.current) return;
    const el = textareaRef.current;
    el.style.height = 'auto';
    el.style.height = `${Math.max(96, el.scrollHeight)}px`;
  }, [editing, code]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard errors
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const el = textareaRef.current;
      if (!el || !onChangeCode) return;
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const next = `${code.slice(0, start)}  ${code.slice(end)}`;
      onChangeCode(next);
      window.requestAnimationFrame(() => {
        el.setSelectionRange(start + 2, start + 2);
      });
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setEditing(false);
    }
  };

  const showSourceEditor = editable && (editing || (isRich && code.trim() === ''));

  return (
    <div className={`pore-codeblock${isRich ? ' pore-codeblock--rich' : ''}`}>
      <div className="pore-codeblock-header">
        {editable && onChangeLanguage ? (
          <select
            className="pore-codeblock-select"
            value={language || 'texto'}
            onChange={(e) => onChangeLanguage(e.target.value)}
            aria-label="Linguagem do bloco"
          >
            {CODE_LANGUAGES.map((lang) => (
              <option key={lang} value={lang}>
                {lang === 'mermaid' ? 'diagrama (mermaid)' : lang === 'math' ? 'fórmula (latex)' : lang}
              </option>
            ))}
            {language && !CODE_LANGUAGES.includes(language) && (
              <option value={language}>{language}</option>
            )}
          </select>
        ) : (
          <span className="pore-codeblock-lang">
            {isDiagram ? 'diagrama' : isMath ? 'fórmula' : language || 'texto'}
          </span>
        )}

        <div className="pore-codeblock-actions">
          {isRich && editable && (
            <button
              type="button"
              className="pore-codeblock-copy"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setEditing((prev) => !prev)}
            >
              {showSourceEditor ? <EyeIcon size={12} /> : <CodeIcon size={12} />}
              <span>{showSourceEditor ? 'Visualizar' : 'Editar código'}</span>
            </button>
          )}
          <button
            type="button"
            className="pore-codeblock-copy"
            onClick={handleCopy}
            aria-label="Copiar código"
          >
            {copied ? <CheckIcon size={12} /> : <CopyIcon size={12} />}
            <span>{copied ? 'Copiado' : 'Copiar'}</span>
          </button>
        </div>
      </div>

      {showSourceEditor ? (
        <textarea
          ref={textareaRef}
          className="pore-codeblock-textarea"
          value={code}
          placeholder={
            isDiagram
              ? 'flowchart LR\n  A[Ideia] --> B{Aprovada?}\n  B -->|Sim| C[Construir]\n  B -->|Não| D[Revisar]'
              : isMath
                ? 'f(x) = \\int_{-\\infty}^{\\infty} e^{-x^2} dx = \\sqrt{\\pi}'
                : '// Digite ou cole seu código aqui…'
          }
          onChange={(e) => onChangeCode?.(e.target.value)}
          onBlur={() => {
            if (code.trim() !== '') setEditing(false);
          }}
          onKeyDown={handleKeyDown}
          spellCheck={false}
          autoFocus={editing}
          aria-label="Editor de bloco"
        />
      ) : isDiagram ? (
        <div
          className={editable ? 'pore-rich-preview pore-rich-preview--editable' : 'pore-rich-preview'}
          onDoubleClick={() => editable && setEditing(true)}
          title={editable ? 'Duplo clique ou "Editar código" para alterar o diagrama' : undefined}
        >
          <DiagramBlockRenderer code={code} />
        </div>
      ) : isMath ? (
        <div
          className={editable ? 'pore-rich-preview pore-rich-preview--editable' : 'pore-rich-preview'}
          onDoubleClick={() => editable && setEditing(true)}
          title={editable ? 'Duplo clique ou "Editar código" para alterar a fórmula' : undefined}
        >
          <MathFormulaRenderer tex={code} displayMode />
        </div>
      ) : (
        <pre
          className={`pore-codeblock-pre${editable ? ' pore-codeblock-pre--editable' : ''}`}
          onClick={() => {
            if (editable) setEditing(true);
          }}
          title={editable ? 'Clique para editar o código' : undefined}
        >
          <code>
            {code.trim() === '' && editable ? (
              <span className="pore-codeblock-placeholder">Clique para escrever código…</span>
            ) : (
              tokens.map((tok, idx) => (
                <span key={idx} className={tok.type === 'plain' ? undefined : `tok-${tok.type}`}>
                  {tok.text}
                </span>
              ))
            )}
          </code>
        </pre>
      )}
    </div>
  );
}
