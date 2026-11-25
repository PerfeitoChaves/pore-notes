import { useCallback, useEffect, useRef, useState } from 'react';
import type { Note } from '../../types/note';
import { ChevronRightIcon } from '../Icons';

/**
 * Synchronizes parsed structured JSON state stored inside `note.content`,
 * avoiding redundant resets when `onUpdateContent` echoes back our own serialization.
 */
export function useNoteJsonState<T>(
  noteId: string,
  content: string,
  parser: (raw: string) => T,
  onUpdateContent: (next: string) => void,
) {
  const parserRef = useRef(parser);
  parserRef.current = parser;

  const [data, setData] = useState<T>(() => parser(content));
  const latestDataRef = useRef<T>(data);
  latestDataRef.current = data;
  const lastEmittedRef = useRef<string | null>(null);
  const lastNoteIdRef = useRef<string>(noteId);

  useEffect(() => {
    if (lastNoteIdRef.current !== noteId) {
      lastNoteIdRef.current = noteId;
      lastEmittedRef.current = null;
      const parsed = parserRef.current(content);
      latestDataRef.current = parsed;
      setData(parsed);
      return;
    }
    if (content !== lastEmittedRef.current) {
      const parsed = parserRef.current(content);
      latestDataRef.current = parsed;
      setData(parsed);
    }
  }, [noteId, content]);

  const commit = useCallback(
    (updater: T | ((prev: T) => T)) => {
      const next =
        typeof updater === 'function'
          ? (updater as (p: T) => T)(latestDataRef.current)
          : updater;
      const serialized = JSON.stringify(next);
      latestDataRef.current = next;
      lastEmittedRef.current = serialized;
      setData(next);
      onUpdateContent(serialized);
    },
    [onUpdateContent],
  );

  return [data, commit, setData] as const;
}

interface SubpageFooterStripProps {
  subpages: Note[];
  onSelectNote: (id: string) => void;
  onCreateSubpage: () => void;
}

export function SubpageFooterStrip({
  subpages,
  onSelectNote,
  onCreateSubpage,
}: SubpageFooterStripProps) {
  if (subpages.length === 0) return null;

  return (
    <section className="subpages-section spec-subpages" aria-label="Subpáginas desta página">
      <div className="subpages-section-header">
        <span>Subpáginas ({subpages.length})</span>
        <button type="button" className="subpages-new-link" onClick={onCreateSubpage}>
          + Nova
        </button>
      </div>
      <div className="subpages-grid">
        {subpages.map((child) => (
          <button
            key={child.id}
            type="button"
            className="subpage-card"
            onClick={() => onSelectNote(child.id)}
          >
            <span className="subpage-card-icon">{child.icon || '📄'}</span>
            <span className="subpage-card-title">{child.title.trim() || 'Sem título'}</span>
            <ChevronRightIcon size={14} />
          </button>
        ))}
      </div>
    </section>
  );
}
