import { useCallback, useEffect, useRef, useState } from 'react';
import { getNotePageType } from '../lib/pageTypes';
import type { Note } from '../types/note';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  LockIcon,
  PlusIcon,
  SplitPaneIcon,
} from './Icons';
import { useContextMenu, type MenuEntry } from './ContextMenu';
import { NoteIcon } from './NoteIcon';
import { PageTypeIcon } from './PageTypeIcon';

interface WorkspaceTabsBarProps {
  tabs: Note[];
  activeNoteId: string | null;
  secondaryNoteId: string | null;
  unlockedIds: Set<string>;
  onSelectNote: (id: string) => void;
  onCloseTab: (id: string) => void;
  onOpenSideBySide: (id: string) => void;
  onCreateNote?: () => void;
  buildTabMenu?: (noteId: string) => MenuEntry[];
}

/**
 * Compact studio tab strip for switching between open notes and pinning a 2nd pane side-by-side.
 */
export function WorkspaceTabsBar({
  tabs,
  activeNoteId,
  secondaryNoteId,
  unlockedIds,
  onSelectNote,
  onCloseTab,
  onOpenSideBySide,
  onCreateNote,
  buildTabMenu,
}: WorkspaceTabsBarProps) {
  const ctx = useContextMenu();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollButtons = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const activeEl = el.querySelector('.workspace-tab.is-active') as HTMLElement | null;
    activeEl?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    updateScrollButtons();
  }, [activeNoteId, tabs.length, updateScrollButtons]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateScrollButtons();
    window.addEventListener('resize', updateScrollButtons);
    return () => window.removeEventListener('resize', updateScrollButtons);
  }, [updateScrollButtons]);

  if (tabs.length === 0) return null;

  const scrollTabsBy = (delta: number) => {
    scrollRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  return (
    <div className="workspace-tabs-bar chrome-fade" role="tablist" aria-label="Páginas abertas">
      <div className="workspace-tabs-wrap">
        {canScrollLeft && (
          <button
            type="button"
            className="workspace-tabs-nav-btn"
            onClick={() => scrollTabsBy(-180)}
            aria-label="Rolar abas para a esquerda"
            title="Rolar abas à esquerda"
          >
            <ChevronLeftIcon size={11} />
          </button>
        )}
        <div
          ref={scrollRef}
          className="workspace-tabs-scroll"
          onScroll={updateScrollButtons}
        >
          {tabs.map((note) => {
            const isActive = note.id === activeNoteId;
            const isSecondary = note.id === secondaryNoteId;
            const isLocked = Boolean(note.lock) && !unlockedIds.has(note.id);
            const hideTitle = isLocked && Boolean(note.lock?.hideTitle);
            const label = hideTitle ? 'Página privada' : note.title.trim() || 'Sem título';

            return (
              <div
                key={note.id}
                className={`workspace-tab${isActive ? ' is-active' : ''}${
                  isSecondary ? ' is-secondary' : ''
                }`}
                role="tab"
                aria-selected={isActive}
                onContextMenu={buildTabMenu ? ctx(() => buildTabMenu(note.id)) : undefined}
              >
                <button
                  type="button"
                  className="workspace-tab-main"
                  data-opens={`note:${note.id}`}
                  onClick={() => onSelectNote(note.id)}
                  title={label}
                >
                  <span className="workspace-tab-icon">
                    {isLocked ? (
                      <LockIcon size={11} />
                    ) : note.icon ? (
                      <NoteIcon value={note.icon} size={16} />
                    ) : (
                      <PageTypeIcon type={getNotePageType(note)} size={13} />
                    )}
                  </span>
                  <span className="workspace-tab-label">{label}</span>
                </button>

                <div className="workspace-tab-actions">
                  <button
                    type="button"
                    className="workspace-tab-action"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenSideBySide(note.id);
                    }}
                    title={isSecondary ? 'Fechar do painel lateral' : 'Abrir lado a lado'}
                    aria-label="Abrir ao lado"
                  >
                    <SplitPaneIcon size={10} />
                  </button>
                  <button
                    type="button"
                    className="workspace-tab-action"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCloseTab(note.id);
                    }}
                    title="Fechar aba (Ctrl+W ou Alt+W)"
                    aria-label={`Fechar aba ${label}`}
                  >
                    <CloseIcon size={10} />
                  </button>
                </div>
              </div>
            );
          })}

          {onCreateNote && (
            <button
              type="button"
              className="workspace-tab-add"
              onClick={onCreateNote}
              title="Nova nota rápida em aba (Alt+N)"
              aria-label="Nova nota rápida"
            >
              <PlusIcon size={12} />
            </button>
          )}
        </div>
        {canScrollRight && (
          <button
            type="button"
            className="workspace-tabs-nav-btn"
            onClick={() => scrollTabsBy(180)}
            aria-label="Rolar abas para a direita"
            title="Rolar abas à direita"
          >
            <ChevronRightIcon size={11} />
          </button>
        )}
      </div>
    </div>
  );
}
