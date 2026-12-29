import '../styles/lazy-modals.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { usePresence } from '../hooks/usePresence';
import {
  addWordToPersonalDictionary,
  analyzeTextOffline,
  analyzeTextOnlineGrammar,
  applyAllUnambiguousIssues,
  applyIssueReplacement,
  loadPersonalDictionary,
  removeWordFromPersonalDictionary,
  type WritingIssue,
  type WritingIssueCategory,
} from '../lib/writingAssistant';
import { CheckIcon, CloseIcon, LockIcon, SparklesIcon, SpellCheckIcon } from './Icons';

interface WritingAssistantModalProps {
  open: boolean;
  noteTitle: string;
  content: string;
  spellLang: string;
  isProtected?: boolean;
  readOnly?: boolean;
  onUpdateContent: (content: string) => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

type CategoryFilter = 'all' | WritingIssueCategory;

export function WritingAssistantModal({
  open,
  noteTitle,
  content,
  spellLang,
  isProtected = false,
  readOnly = false,
  onUpdateContent,
  onNotify,
  onClose,
}: WritingAssistantModalProps) {
  const { mounted, stage } = usePresence(open, 200);
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, open);

  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [sessionIgnored, setSessionIgnored] = useState<Set<string>>(() => new Set());
  const [personalDict, setPersonalDict] = useState<string[]>(() => loadPersonalDictionary());
  const [showDict, setShowDict] = useState(false);
  const [grammarIssues, setGrammarIssues] = useState<WritingIssue[]>([]);
  const [grammarChecking, setGrammarChecking] = useState(false);
  const [grammarStatus, setGrammarStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPersonalDict(loadPersonalDictionary());
    setGrammarIssues([]);
    setGrammarStatus(null);
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [open, onClose]);

  const offlineIssues = useMemo(
    () => analyzeTextOffline(content, spellLang, sessionIgnored, personalDict),
    [content, spellLang, sessionIgnored, personalDict],
  );

  const mergedIssues = useMemo(() => {
    const out: WritingIssue[] = [...offlineIssues];
    for (const gm of grammarIssues) {
      if (sessionIgnored.has(gm.original.trim().toLowerCase())) continue;
      if (personalDict.includes(gm.original.trim().toLowerCase())) continue;
      const overlaps = out.some(
        (existing) =>
          gm.offset < existing.offset + existing.length &&
          gm.offset + gm.length > existing.offset,
      );
      if (!overlaps) {
        out.push(gm);
      }
    }
    return out.sort((a, b) => a.offset - b.offset);
  }, [grammarIssues, offlineIssues, personalDict, sessionIgnored]);

  const visibleIssues = useMemo(
    () => (filter === 'all' ? mergedIssues : mergedIssues.filter((i) => i.category === filter)),
    [filter, mergedIssues],
  );

  const fixableCount = useMemo(
    () => visibleIssues.filter((i) => i.suggestions.length > 0).length,
    [visibleIssues],
  );

  const handleRunGrammar = useCallback(async () => {
    if (isProtected || !window.confirm('Enviar o texto desta página ao LanguageTool para revisão online?')) return;
    setGrammarChecking(true);
    setGrammarStatus(null);
    try {
      const res = await analyzeTextOnlineGrammar(content, spellLang, sessionIgnored);
      setGrammarIssues(res.issues);
      if (!res.ok) {
        setGrammarStatus(res.warning || 'Serviço gramatical indisponível; mantendo revisão offline.');
      } else {
        setGrammarStatus(
          res.issues.length === 0
            ? 'Análise gramatical completa concluída sem novos apontamentos.'
            : `${res.issues.length} ${res.issues.length === 1 ? 'apontamento gramatical encontrado' : 'apontamentos gramaticais encontrados'}.`,
        );
      }
    } finally {
      setGrammarChecking(false);
    }
  }, [content, isProtected, sessionIgnored, spellLang]);

  const handleApplyOne = (issue: WritingIssue, replacement: string) => {
    if (readOnly) return;
    const next = applyIssueReplacement(content, issue, replacement);
    if (next !== content) {
      onUpdateContent(next);
      setGrammarIssues((prev) => prev.filter((item) => item.id !== issue.id));
      onNotify(`Substituído "${issue.original}" por "${replacement}"`);
    }
  };

  const handleApplyAll = () => {
    if (readOnly || fixableCount === 0) return;
    const { content: next, appliedCount } = applyAllUnambiguousIssues(content, visibleIssues);
    if (appliedCount > 0) {
      onUpdateContent(next);
      setGrammarIssues([]);
      onNotify(
        appliedCount === 1
          ? '1 correção aplicada'
          : `${appliedCount} correções aplicadas`,
      );
    }
  };

  const handleIgnoreWord = (word: string) => {
    const key = word.trim().toLowerCase();
    if (!key) return;
    setSessionIgnored((prev) => {
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  };

  const handleAddToDictionary = (word: string) => {
    const next = addWordToPersonalDictionary(word);
    setPersonalDict(next);
    onNotify(`"${word.trim()}" adicionado ao dicionário pessoal`);
  };

  if (!mounted) return null;

  return (
    <div
      className="page-settings-backdrop"
      data-motion={stage}
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        className="picker-popover writing-assistant-modal"
        data-motion={stage}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Revisor de Ortografia e Gramática"
      >
        <div className="picker-header">
          <div className="writing-assistant-title-wrap">
            <SpellCheckIcon size={16} />
            <span className="modal-title-text">Revisor de Escrita</span>
            <span className="writing-assistant-lang">{spellLang}</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar revisor">
            <CloseIcon size={14} />
          </button>
        </div>

        <div className="writing-assistant-toolbar">
          <div className="writing-assistant-filters" role="group" aria-label="Filtrar revisões">
            {(
              [
                { id: 'all', label: `Todas (${mergedIssues.length})` },
                { id: 'spelling', label: 'Ortografia' },
                { id: 'grammar', label: 'Gramática' },
                { id: 'style', label: 'Estilo' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                className={`spec-chip${filter === f.id ? ' is-active' : ''}`}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="writing-assistant-actions">
            {!isProtected ? (
              <button
                type="button"
                className="spec-ghost-btn"
                disabled={grammarChecking || !content.trim()}
                onClick={() => void handleRunGrammar()}
                title="Verifica crase, concordância verbal/nominal e estilo via LanguageTool"
              >
                <SparklesIcon size={12} />
                <span>{grammarChecking ? 'Analisando…' : 'Revisar online · LanguageTool'}</span>
              </button>
            ) : (
              <span className="writing-assistant-pin-badge" title="Notas com PIN permanecem 100% offline">
                <LockIcon size={12} />
                <span>Apenas offline (PIN)</span>
              </span>
            )}

            {!readOnly && fixableCount > 0 && (
              <button type="button" className="spec-primary-btn" onClick={handleApplyAll}>
                <CheckIcon size={12} />
                <span>Corrigir tudo ({fixableCount})</span>
              </button>
            )}
          </div>
        </div>

        {grammarStatus && (
          <div className="writing-assistant-status" role="status">
            {grammarStatus}
          </div>
        )}

        <div className="writing-assistant-list">
          {visibleIssues.length === 0 ? (
            <div className="writing-assistant-empty">
              <strong>Tudo limpo em &quot;{noteTitle.trim() || 'Sem título'}&quot;.</strong>
              <span>
                Nenhum erro óbvio de acentuação, duplicidade ou espaçamento encontrado no modo
                offline.
                {!isProtected &&
                  ' Você pode clicar em "Gramática completa" acima para analisar crase e concordância.'}
              </span>
            </div>
          ) : (
            visibleIssues.map((issue) => {
              const ctxStart = Math.max(0, issue.offset - 26);
              const ctxEnd = Math.min(content.length, issue.offset + issue.length + 26);
              const before = content.slice(ctxStart, issue.offset);
              const after = content.slice(issue.offset + issue.length, ctxEnd);
              return (
                <div key={issue.id} className="writing-issue-card">
                  <div className="writing-issue-head">
                    <span className={`writing-issue-badge is-${issue.category}`}>
                      {issue.category === 'spelling'
                        ? 'Ortografia'
                        : issue.category === 'grammar'
                          ? 'Gramática'
                          : 'Estilo'}
                    </span>
                    <span className="writing-issue-msg">{issue.message}</span>
                  </div>

                  <div className="writing-issue-context">
                    <span>{ctxStart > 0 ? '…' : ''}{before}</span>
                    <mark className="writing-issue-mark">{issue.original}</mark>
                    <span>{after}{ctxEnd < content.length ? '…' : ''}</span>
                  </div>

                  <div className="writing-issue-foot">
                    <div className="writing-issue-suggestions">
                      {!readOnly &&
                        issue.suggestions.map((rep) => (
                          <button
                            key={rep}
                            type="button"
                            className="writing-issue-fix-btn"
                            onClick={() => handleApplyOne(issue, rep)}
                          >
                            {rep === ' ' ? '(1 espaço)' : rep}
                          </button>
                        ))}
                    </div>
                    <div className="writing-issue-ignore">
                      <button
                        type="button"
                        className="page-settings-inline-link"
                        onClick={() => handleIgnoreWord(issue.original)}
                      >
                        Ignorar
                      </button>
                      {issue.category === 'spelling' && (
                        <button
                          type="button"
                          className="page-settings-inline-link"
                          onClick={() => handleAddToDictionary(issue.original)}
                        >
                          + Dicionário
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="writing-assistant-foot">
          <button
            type="button"
            className="page-settings-inline-link"
            onClick={() => setShowDict((v) => !v)}
          >
            {showDict
              ? 'Ocultar dicionário pessoal'
              : `Dicionário pessoal (${personalDict.length})`}
          </button>
          <span className="writing-assistant-shortcut-hint">Atalho: Ctrl+Shift+L</span>
        </div>

        {showDict && (
          <div className="writing-dict-drawer">
            {personalDict.length === 0 ? (
              <span className="writing-dict-empty">
                Nenhuma palavra personalizada salva ainda.
              </span>
            ) : (
              personalDict.map((word) => (
                <span key={word} className="writing-dict-chip">
                  <span>{word}</span>
                  <button
                    type="button"
                    onClick={() => setPersonalDict(removeWordFromPersonalDictionary(word))}
                    aria-label={`Remover ${word} do dicionário`}
                  >
                    ×
                  </button>
                </span>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
