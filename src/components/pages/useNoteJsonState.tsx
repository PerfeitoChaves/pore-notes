import { useCallback, useEffect, useRef, useState } from 'react';
import type { Note } from '../../types/note';
import { ChevronRightIcon } from '../Icons';
import { NoteIcon } from '../NoteIcon';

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
  const historyRef = useRef<{
    noteId: string;
    past: string[];
    future: string[];
    lastAt: number;
  }>({
    noteId,
    past: [],
    future: [],
    lastAt: 0,
  });

  useEffect(() => {
    if (lastNoteIdRef.current !== noteId) {
      lastNoteIdRef.current = noteId;
      lastEmittedRef.current = null;
      historyRef.current = { noteId, past: [], future: [], lastAt: 0 };
      const parsed = parserRef.current(content);
      latestDataRef.current = parsed;
      setData(parsed);
      return;
    }
    if (content !== lastEmittedRef.current) {
      // Remember what came in: if another device later returns to our last text, that is news too.
      lastEmittedRef.current = content;
      const parsed = parserRef.current(content);
      latestDataRef.current = parsed;
      setData(parsed);
    }
  }, [noteId, content]);

  const commit = useCallback(
    (updater: T | ((prev: T) => T)) => {
      const prevSerialized = JSON.stringify(latestDataRef.current);
      const now = Date.now();
      const hist = historyRef.current;
      if (hist.noteId !== noteId) {
        hist.noteId = noteId;
        hist.past = [];
        hist.future = [];
        hist.lastAt = 0;
      }
      if (hist.past.length === 0 || now - hist.lastAt > 400) {
        hist.past.push(prevSerialized);
        if (hist.past.length > 50) hist.past.shift();
      }
      hist.future = [];
      hist.lastAt = now;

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
    [noteId, onUpdateContent],
  );

  const undo = useCallback((): boolean => {
    const hist = historyRef.current;
    const prevRaw = hist.past.pop();
    if (!prevRaw) return false;
    const curRaw = JSON.stringify(latestDataRef.current);
    hist.future.push(curRaw);
    hist.lastAt = 0;
    const parsed = parserRef.current(prevRaw);
    latestDataRef.current = parsed;
    lastEmittedRef.current = prevRaw;
    setData(parsed);
    onUpdateContent(prevRaw);
    return true;
  }, [onUpdateContent]);

  const redo = useCallback((): boolean => {
    const hist = historyRef.current;
    const nextRaw = hist.future.pop();
    if (!nextRaw) return false;
    const curRaw = JSON.stringify(latestDataRef.current);
    hist.past.push(curRaw);
    hist.lastAt = 0;
    const parsed = parserRef.current(nextRaw);
    latestDataRef.current = parsed;
    lastEmittedRef.current = nextRaw;
    setData(parsed);
    onUpdateContent(nextRaw);
    return true;
  }, [onUpdateContent]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.altKey) return;
      const key = e.key.toLowerCase();
      const target = e.target as HTMLElement | null;
      const inField =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;

      if ((key === 'c' && e.shiftKey) || (key === 'z' && e.shiftKey) || key === 'y') {
        if (historyRef.current.future.length > 0 && redo()) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }

      if (key === 'z' && !e.shiftKey && !inField) {
        if (historyRef.current.past.length > 0 && undo()) {
          e.preventDefault();
          e.stopPropagation();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [redo, undo]);

  return [data, commit, setData, { undo, redo }] as const;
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
            data-opens={`note:${child.id}`}
            onClick={() => onSelectNote(child.id)}
          >
            <span className="subpage-card-icon">
              <NoteIcon value={child.icon} size={20} fallbackDoc />
            </span>
            <span className="subpage-card-title">{child.title.trim() || 'Sem título'}</span>
            <ChevronRightIcon size={14} />
          </button>
        ))}
      </div>
    </section>
  );
}
