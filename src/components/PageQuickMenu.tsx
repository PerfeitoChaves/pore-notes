import { useEffect, useRef, type CSSProperties } from 'react';
import type { Note, ViewMode } from '../types/note';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CodeIcon,
  CopyIcon,
  FilePlusIcon,
  GraduationCapIcon,
  LockIcon,
  PinIcon,
  SettingsIcon,
  SparklesIcon,
  SplitPaneIcon,
  TrashIcon,
  UnlockIcon,
} from './Icons';
import type { PinModalMode } from './PinModal';

export interface PageQuickMenuState {
  noteId: string;
  rect: { top: number; left: number; right: number; bottom: number };
}

interface PageQuickMenuProps {
  menu: PageQuickMenuState | null;
  note: Note | null;
  isLocked: boolean;
  readOnly?: boolean;
  onClose: () => void;
  onOpenSettings: (noteId: string, tab?: 'general' | 'links' | 'share') => void;
  /** On a phone: the top bar has no room for the AI button it has on a PC. */
  onOpenAi?: (noteId: string, rect: PageQuickMenuState['rect']) => void;
  /** On a phone: Markdown & Active Recall moved here so the top bar stays calm. */
  viewMode?: ViewMode;
  onChangeViewMode?: (mode: ViewMode) => void;
  studyRecallMode?: boolean;
  onToggleStudyRecall?: () => void;
  onOpenSideBySide?: (noteId: string) => void;
  isSideBySide?: boolean;
  onCreateSubpage: (noteId: string) => void;
  onTogglePin: (noteId: string) => void;
  onDuplicateNote: (noteId: string) => void;
  onLockNote: (noteId: string) => void;
  onOpenPinModal: (noteId: string, mode: PinModalMode) => void;
  onSelectNote: (noteId: string) => void;
  onArchiveNote: (noteId: string) => void;
  onUnarchiveNote: (noteId: string) => void;
  onDeleteNote: (noteId: string) => void;
}

/**
 * Compact HyperOS cascade dropdown opened immediately from any page's 3-dots (`⋯`) button.
 * Provides fast single-click page actions plus entry into the centered Settings modal.
 */
export function PageQuickMenu({
  menu,
  note,
  isLocked,
  readOnly = false,
  onClose,
  onOpenSettings,
  onOpenAi,
  viewMode = 'blocks',
  onChangeViewMode,
  studyRecallMode = false,
  onToggleStudyRecall,
  onOpenSideBySide,
  isSideBySide = false,
  onCreateSubpage,
  onTogglePin,
  onDuplicateNote,
  onLockNote,
  onOpenPinModal,
  onSelectNote,
  onArchiveNote,
  onUnarchiveNote,
  onDeleteNote,
}: PageQuickMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu || !note) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-page-dots-trigger]')) return;
      if (menuRef.current && !menuRef.current.contains(target)) {
        onClose();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    const handleScroll = (e: Event) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      onClose();
    };
    const handleViewportChange = () => onClose();

    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey, true);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [menu, note, onClose]);

  if (!menu || !note) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
  const isMobileSheet = vw <= 767;
  const menuWidth = 188;

  const left =
    menu.rect.right <= 290
      ? Math.max(8, Math.min(menu.rect.right - menuWidth + 8, 260 - menuWidth))
      : Math.max(10, Math.min(menu.rect.right - menuWidth, vw - menuWidth - 12));

  const spaceBelow = vh - menu.rect.bottom - 10;
  const spaceAbove = menu.rect.top - 10;
  const openDown = spaceBelow >= 232 || spaceBelow >= spaceAbove;

  const posStyle: CSSProperties = isMobileSheet
    ? {}
    : openDown
    ? {
        top: `${Math.max(8, menu.rect.bottom + 4)}px`,
        bottom: 'auto',
        left: `${left}px`,
        maxHeight: `${Math.max(150, spaceBelow)}px`,
        transformOrigin: 'top right',
      }
    : {
        top: 'auto',
        bottom: `${Math.max(8, vh - menu.rect.top + 4)}px`,
        left: `${left}px`,
        maxHeight: `${Math.max(150, spaceAbove)}px`,
        transformOrigin: 'bottom right',
      };

  const displayTitle =
    isLocked && note.lock?.hideTitle
      ? 'Página privada'
      : note.title.trim() || 'Sem título';

  return (
    <>
      {isMobileSheet && (
        <div className="mobile-sheet-backdrop" onClick={onClose} aria-hidden="true" />
      )}
      <div
        key={menu.noteId}
        ref={menuRef}
        className={`cascade-menu page-quick-menu${isMobileSheet ? ' is-mobile-sheet' : ''}`}
        style={posStyle}
        role="menu"
        aria-label={`Opções da página ${displayTitle}`}
      >
      <button
        type="button"
        role="menuitem"
        className="cascade-item"
        onClick={() => {
          onClose();
          onOpenSettings(note.id, 'general');
        }}
      >
        <SettingsIcon size={14} />
        <span>Configurações…</span>
      </button>

      {onOpenAi && !note.trashedAt && !isLocked && (
        <button
          type="button"
          role="menuitem"
          className="cascade-item"
          onClick={() => {
            onClose();
            onOpenAi(note.id, menu.rect);
          }}
        >
          <SparklesIcon size={14} />
          <span>Ações de IA…</span>
        </button>
      )}

      {onChangeViewMode && !note.trashedAt && !isLocked && !readOnly && (
        <button
          type="button"
          role="menuitem"
          className="cascade-item"
          onClick={() => {
            onClose();
            onChangeViewMode(viewMode === 'markdown' ? 'blocks' : 'markdown');
          }}
        >
          <CodeIcon size={14} />
          <span>{viewMode === 'markdown' ? 'Voltar para blocos' : 'Modo Markdown'}</span>
        </button>
      )}

      {onToggleStudyRecall && !note.trashedAt && !isLocked && !readOnly && (
        <button
          type="button"
          role="menuitem"
          className="cascade-item"
          onClick={() => {
            onClose();
            onToggleStudyRecall();
          }}
        >
          <GraduationCapIcon size={14} />
          <span>{studyRecallMode ? 'Sair da Revisão Ativa' : 'Revisão Ativa'}</span>
        </button>
      )}

      {onOpenSideBySide && !note.trashedAt && (
        <button
          type="button"
          role="menuitem"
          className="cascade-item"
          onClick={() => {
            onClose();
            onOpenSideBySide(note.id);
          }}
        >
          <SplitPaneIcon size={14} />
          <span>{isSideBySide ? 'Fechar painel ao lado' : 'Abrir ao lado'}</span>
        </button>
      )}

      {!readOnly && (
        <>
          <div className="cascade-sep" role="separator" />

          {!isLocked && (
            <>
              <button
                type="button"
                role="menuitem"
                className="cascade-item"
                onClick={() => {
                  onClose();
                  onCreateSubpage(note.id);
                }}
              >
                <FilePlusIcon size={14} />
                <span>Criar subpágina</span>
              </button>

              <button
                type="button"
                role="menuitem"
                className="cascade-item"
                onClick={() => {
                  onClose();
                  onTogglePin(note.id);
                }}
              >
                <PinIcon size={14} filled={note.pinned} />
                <span>{note.pinned ? 'Desafixar' : 'Fixar'}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                className="cascade-item"
                onClick={() => {
                  onClose();
                  onDuplicateNote(note.id);
                }}
              >
                <CopyIcon size={14} />
                <span>Duplicar</span>
              </button>
            </>
          )}

          {!note.lock ? (
            <button
              type="button"
              role="menuitem"
              className="cascade-item"
              onClick={() => {
                onClose();
                onOpenPinModal(note.id, 'set');
              }}
            >
              <LockIcon size={14} />
              <span>Proteger com PIN</span>
            </button>
          ) : !isLocked ? (
            <button
              type="button"
              role="menuitem"
              className="cascade-item"
              onClick={() => {
                onClose();
                onLockNote(note.id);
              }}
            >
              <LockIcon size={14} />
              <span>Bloquear agora</span>
            </button>
          ) : (
            <button
              type="button"
              role="menuitem"
              className="cascade-item"
              onClick={() => {
                onClose();
                onSelectNote(note.id);
              }}
            >
              <UnlockIcon size={14} />
              <span>Desbloquear</span>
            </button>
          )}

          {!isLocked && (
            <>
              <div className="cascade-sep" role="separator" />

              <button
                type="button"
                role="menuitem"
                className="cascade-item"
                onClick={() => {
                  onClose();
                  if (note.archived) onUnarchiveNote(note.id);
                  else onArchiveNote(note.id);
                }}
              >
                {note.archived ? (
                  <ArchiveRestoreIcon size={14} />
                ) : (
                  <ArchiveIcon size={14} />
                )}
                <span>{note.archived ? 'Restaurar' : 'Arquivar'}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                className="cascade-item cascade-item--danger"
                onClick={() => {
                  onClose();
                  onDeleteNote(note.id);
                }}
              >
                <TrashIcon size={14} />
                <span>Excluir</span>
              </button>
            </>
          )}
        </>
      )}
      </div>
    </>
  );
}
