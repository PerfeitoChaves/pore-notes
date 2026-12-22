import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { usePresence } from '../hooks/usePresence';
import { foldAccents } from '../lib/search';
import { ArrowDownIcon, ArrowUpIcon, CloseIcon, ReplaceIcon, SearchIcon } from './Icons';

export interface FindMatchSpan {
  start: number;
  end: number;
}

/**
 * Finds all accent-insensitive, case-insensitive match spans inside `text`.
 */
export function findAllFoldedMatches(text: string, query: string): FindMatchSpan[] {
  const foldedQuery = foldAccents(query.trim());
  if (!foldedQuery || !text) return [];

  let folded = '';
  const charStarts: number[] = [];
  const charEnds: number[] = [];

  let i = 0;
  while (i < text.length) {
    const cp = text.codePointAt(i)!;
    const step = cp > 0xffff ? 2 : 1;
    const rawUnit = text.slice(i, i + step);
    const foldedUnit = foldAccents(rawUnit);
    for (let j = 0; j < foldedUnit.length; j += 1) {
      folded += foldedUnit[j];
      charStarts.push(i);
      charEnds.push(i + step);
    }
    i += step;
  }

  const spans: FindMatchSpan[] = [];
  let cursor = 0;
  while (cursor <= folded.length - foldedQuery.length) {
    const hitIdx = folded.indexOf(foldedQuery, cursor);
    if (hitIdx === -1) break;
    const endIdx = hitIdx + foldedQuery.length - 1;
    spans.push({
      start: charStarts[hitIdx] ?? 0,
      end: charEnds[endIdx] ?? text.length,
    });
    cursor = hitIdx + Math.max(1, foldedQuery.length);
  }
  return spans;
}

interface NoteFindBarProps {
  open: boolean;
  replaceExpanded: boolean;
  readOnly?: boolean;
  content: string;
  onToggleReplace: () => void;
  /** Gets the match being shown, if any, so closing can put the caret on it. */
  onClose: (current: FindMatchSpan | null) => void;
  onRevealMatch: (span: FindMatchSpan, query: string) => void;
  /** Marks the matches on the page without taking the focus from the find field. */
  onPaint?: (query: string, current: FindMatchSpan | null) => void;
  onUpdateContent: (nextContent: string) => void;
  onNotify?: (msg: string) => void;
}

export function NoteFindBar({
  open,
  replaceExpanded,
  readOnly = false,
  content,
  onToggleReplace,
  onClose,
  onRevealMatch,
  onPaint,
  onUpdateContent,
  onNotify,
}: NoteFindBarProps) {
  const { mounted, stage } = usePresence(open, 180);
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // Focus once the field exists: on the render that opens the bar it is not mounted yet.
  // In the same step, before it is shown: any later, a quick first letter went to the note.
  useLayoutEffect(() => {
    if (open && mounted) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [open, mounted]);

  const matches = useMemo(() => findAllFoldedMatches(content, query), [content, query]);

  useEffect(() => {
    if (matches.length === 0) {
      setActiveIndex(0);
      return;
    }
    setActiveIndex((prev) => (prev >= matches.length ? 0 : prev));
  }, [matches.length]);

  const current = open && query.trim() ? matches[activeIndex] ?? null : null;
  useEffect(() => {
    onPaint?.(open ? query : '', current);
  }, [current, onPaint, open, query]);
  useEffect(() => () => onPaint?.('', null), [onPaint]);

  const close = () => onClose(current);

  const jumpTo = (index: number) => {
    if (matches.length === 0) return;
    const wrapped = (index + matches.length) % matches.length;
    setActiveIndex(wrapped);
    onRevealMatch(matches[wrapped], query);
  };

  const handleQueryKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      jumpTo(e.shiftKey ? activeIndex - 1 : activeIndex + 1);
    }
  };

  const handleReplaceOne = () => {
    if (readOnly || matches.length === 0) return;
    const target = matches[activeIndex] ?? matches[0];
    const nextContent =
      content.slice(0, target.start) + replacement + content.slice(target.end);
    onUpdateContent(nextContent);
    onNotify?.('Ocorrência substituída');
  };

  const handleReplaceAll = () => {
    if (readOnly || matches.length === 0) return;
    let out = '';
    let cursor = 0;
    for (const span of matches) {
      out += content.slice(cursor, span.start) + replacement;
      cursor = span.end;
    }
    out += content.slice(cursor);
    onUpdateContent(out);
    onNotify?.(`${matches.length} ${matches.length === 1 ? 'ocorrência substituída' : 'ocorrências substituídas'}`);
  };

  if (!mounted) return null;

  return (
    <div
      className="note-find-bar"
      data-motion={stage}
      role="region"
      aria-label="Localizar e substituir na nota"
    >
      <div className="note-find-row">
        {!readOnly && (
          <button
            type="button"
            className={`icon-btn${replaceExpanded ? ' icon-btn--active' : ''}`}
            onClick={onToggleReplace}
            title="Alternar substituir (Ctrl+H)"
            aria-label="Alternar substituir"
          >
            <ReplaceIcon size={14} />
          </button>
        )}
        <div className="note-find-input-wrap">
          <SearchIcon size={14} />
          <input
            ref={inputRef}
            type="text"
            className="note-find-input"
            value={query}
            placeholder="Localizar na nota…"
            onChange={(e) => {
              const val = e.target.value;
              setQuery(val);
              setActiveIndex(0);
              const nextHits = findAllFoldedMatches(content, val);
              if (nextHits.length > 0) {
                onRevealMatch(nextHits[0], val);
              }
            }}
            onKeyDown={handleQueryKeyDown}
            aria-label="Texto para localizar na nota"
          />
          <span className="note-find-count">
            {query.trim()
              ? matches.length > 0
                ? `${activeIndex + 1}/${matches.length}`
                : '0/0'
              : ''}
          </span>
        </div>
        <button
          type="button"
          className="icon-btn"
          disabled={matches.length === 0}
          onClick={() => jumpTo(activeIndex - 1)}
          title="Anterior (Shift+Enter)"
          aria-label="Ocorrência anterior"
        >
          <ArrowUpIcon size={14} />
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={matches.length === 0}
          onClick={() => jumpTo(activeIndex + 1)}
          title="Próxima (Enter)"
          aria-label="Próxima ocorrência"
        >
          <ArrowDownIcon size={14} />
        </button>
        <button
          type="button"
          className="icon-btn"
          onClick={close}
          title="Fechar busca (Esc)"
          aria-label="Fechar busca na nota"
        >
          <CloseIcon size={14} />
        </button>
      </div>

      {!readOnly && replaceExpanded && (
        <div className="note-find-row note-find-row--replace">
          <input
            type="text"
            className="note-find-replace-input"
            value={replacement}
            placeholder="Substituir por…"
            onChange={(e) => setReplacement(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                close();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                handleReplaceOne();
              }
            }}
            aria-label="Texto substituto"
          />
          <button
            type="button"
            className="spec-chip"
            disabled={matches.length === 0}
            onClick={handleReplaceOne}
          >
            Substituir
          </button>
          <button
            type="button"
            className="spec-chip"
            disabled={matches.length === 0}
            onClick={handleReplaceAll}
          >
            Tudo
          </button>
        </div>
      )}
    </div>
  );
}
