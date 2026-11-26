import { useEffect, useRef, useState } from 'react';
import { getNotePageType, getPageTypeMeta } from '../lib/pageTypes';
import type {
  Note,
  SaveState,
  ThemeMode,
  ViewMode,
  WorkspaceCategory,
  WorkspaceFolder,
} from '../types/note';
import {
  CommandIcon,
  FocusIcon,
  FolderIcon,
  LockIcon,
  MoonIcon,
  PinIcon,
  SidebarIcon,
  SunIcon,
  UnlockIcon,
} from './Icons';
import { PageTypeIcon } from './PageTypeIcon';
import type { PinModalMode } from './PinModal';

interface TopBarProps {
  sidebarOpen: boolean;
  saveState: SaveState;
  /** Days since the last backup export, when a reminder is due; null hides it. */
  backupDueDays?: number | null;
  viewMode: ViewMode;
  theme: ThemeMode;
  focusMode: boolean;
  hasActiveNote: boolean;
  activeNote: Note | null;
  ancestors: Note[];
  folderPath: WorkspaceFolder[];
  category: WorkspaceCategory | null;
  activeFolder: WorkspaceFolder | null;
  myDayOpen?: boolean;
  unlockedProtectedCount?: number;
  isPinned: boolean;
  isProtected: boolean;
  isLocked: boolean;
  onToggleSidebar: () => void;
  onSelectNote: (id: string) => void;
  onSelectFolder: (id: string) => void;
  onChangeViewMode: (mode: ViewMode) => void;
  onTogglePin: () => void;
  onToggleFocus: () => void;
  onToggleTheme: () => void;
  onLockNow: () => void;
  onLockAll?: () => void;
  onOpenPinModal: (mode: PinModalMode) => void;
  onOpenPalette: () => void;
  onExportBackup: () => void;
}

const VIEW_MODES: { value: ViewMode; label: string; hideBelowLg?: boolean }[] = [
  { value: 'blocks', label: 'Escrever' },
  { value: 'markdown', label: 'Markdown' },
  { value: 'read', label: 'Ler' },
  { value: 'split', label: 'Dividir', hideBelowLg: true },
];

export function TopBar({
  sidebarOpen,
  saveState,
  backupDueDays = null,
  viewMode,
  theme,
  focusMode,
  hasActiveNote,
  activeNote,
  ancestors,
  folderPath,
  category,
  activeFolder,
  myDayOpen = false,
  unlockedProtectedCount = 0,
  isPinned,
  isProtected,
  isLocked,
  onToggleSidebar,
  onSelectNote,
  onSelectFolder,
  onChangeViewMode,
  onTogglePin,
  onToggleFocus,
  onToggleTheme,
  onLockNow,
  onLockAll,
  onOpenPinModal,
  onOpenPalette,
  onExportBackup,
}: TopBarProps) {
  const [pinMenuOpen, setPinMenuOpen] = useState(false);
  const pinMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setPinMenuOpen(false);
  }, [activeNote?.id, isLocked, isProtected]);

  useEffect(() => {
    if (!pinMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (pinMenuRef.current && !pinMenuRef.current.contains(e.target as Node)) {
        setPinMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [pinMenuOpen]);

  const isMac =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform);
  const cmdHint = isMac ? '⌘K' : 'Ctrl K';
  const activePageType = getNotePageType(activeNote);
  const activeTypeMeta = getPageTypeMeta(activePageType);
  const showFolderCrumbs = !myDayOpen && Boolean(activeFolder);
  const showNoteCrumbs =
    !myDayOpen &&
    !activeFolder &&
    Boolean(activeNote) &&
    (folderPath.length > 0 || Boolean(category) || ancestors.length > 0);
  const showNoteControls = !myDayOpen && !activeFolder && hasActiveNote && !isLocked;

  return (
    <header className="topbar chrome-fade">
      <div className="topbar-left">
        <button
          type="button"
          className="icon-btn"
          onClick={onToggleSidebar}
          title={sidebarOpen ? 'Recolher barra lateral (Ctrl+\\)' : 'Abrir barra lateral (Ctrl+\\)'}
          aria-label={sidebarOpen ? 'Recolher barra lateral' : 'Abrir barra lateral'}
        >
          <SidebarIcon size={16} />
        </button>

        {myDayOpen ? (
          <nav className="breadcrumbs" aria-label="Visão atual">
            <span className="breadcrumb-current">Meu Dia</span>
          </nav>
        ) : showFolderCrumbs && activeFolder ? (
          <nav className="breadcrumbs" aria-label="Caminho da pasta">
            {folderPath.slice(0, -1).map((folder, idx) => (
              <span key={folder.id} className="breadcrumb-item">
                <button
                  type="button"
                  className="breadcrumb-link breadcrumb-link--folder"
                  onClick={() => onSelectFolder(folder.id)}
                >
                  {idx === 0 && <FolderIcon size={12} className="breadcrumb-folder-icon" />}
                  <span>{folder.name}</span>
                </button>
                <span className="breadcrumb-sep" aria-hidden="true">/</span>
              </span>
            ))}
            <span className="breadcrumb-current breadcrumb-current--folder">
              {folderPath.length <= 1 && (
                <FolderIcon size={12} className="breadcrumb-folder-icon" />
              )}
              <span>{activeFolder.name}</span>
            </span>
          </nav>
        ) : showNoteCrumbs && activeNote ? (
          <nav className="breadcrumbs" aria-label="Caminho da página">
            {folderPath.map((folder, idx) => (
              <span key={folder.id} className="breadcrumb-item">
                <button
                  type="button"
                  className="breadcrumb-link breadcrumb-link--folder"
                  onClick={() => onSelectFolder(folder.id)}
                >
                  {idx === 0 && <FolderIcon size={12} className="breadcrumb-folder-icon" />}
                  <span>{folder.name}</span>
                </button>
                <span className="breadcrumb-sep" aria-hidden="true">/</span>
              </span>
            ))}
            {category && (
              <span className="breadcrumb-item">
                {category.folderId ? (
                  <button
                    type="button"
                    className="breadcrumb-link breadcrumb-link--cat"
                    onClick={() => onSelectFolder(category.folderId!)}
                  >
                    {category.name}
                  </button>
                ) : (
                  <span className="breadcrumb-cat">{category.name}</span>
                )}
                <span className="breadcrumb-sep" aria-hidden="true">/</span>
              </span>
            )}
            {ancestors.map((ancestor) => (
              <span key={ancestor.id} className="breadcrumb-item">
                <button
                  type="button"
                  className="breadcrumb-link"
                  onClick={() => onSelectNote(ancestor.id)}
                >
                  {ancestor.title.trim() || 'Sem título'}
                </button>
                <span className="breadcrumb-sep" aria-hidden="true">/</span>
              </span>
            ))}
            <span className="breadcrumb-current">
              {activeNote.title.trim() || 'Sem título'}
            </span>
          </nav>
        ) : (
          hasActiveNote && saveState !== 'error' && (
            <span className="save-indicator" aria-live="polite">
              {isLocked ? 'Protegida' : saveState === 'saving' ? 'Salvando…' : 'Salvo'}
            </span>
          )
        )}

        {saveState === 'error' && (
          <button
            type="button"
            className="save-error-pill"
            role="alert"
            onClick={onExportBackup}
            title="O navegador recusou salvar (armazenamento cheio ou bloqueado). Suas últimas alterações ainda não estão guardadas. Clique para exportar um backup agora e depois libere espaço removendo mídias ou notas antigas."
          >
            Erro ao salvar · Exportar backup
          </button>
        )}

        {saveState !== 'error' && backupDueDays !== null && (
          <button
            type="button"
            className="backup-reminder-pill"
            onClick={onExportBackup}
            title="Suas notas ficam só neste navegador. Exporte um backup (.json) e guarde-o em outro lugar, como uma pasta sincronizada na nuvem."
          >
            Sem backup há {backupDueDays} dias · Exportar
          </button>
        )}
      </div>

      <div className="topbar-right">
        {showNoteControls && (
          <>
            {activePageType === 'note' ? (
              <div className="segmented-control" role="tablist" aria-label="Modo de visualização">
                {VIEW_MODES.map((mode) => (
                  <button
                    key={mode.value}
                    type="button"
                    role="tab"
                    aria-selected={viewMode === mode.value}
                    className={`segmented-btn${viewMode === mode.value ? ' segmented-btn--active' : ''}${
                      mode.hideBelowLg ? ' hide-below-lg' : ''
                    }`}
                    onClick={() => onChangeViewMode(mode.value)}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>
            ) : (
              <span className="page-type-pill" title={activeTypeMeta.description}>
                <PageTypeIcon type={activePageType} size={13} />
                <span>{activeTypeMeta.label}</span>
              </span>
            )}

            <div className="fmt-dropdown-wrap" ref={pinMenuRef}>
              {isProtected ? (
                <button
                  type="button"
                  className="icon-btn icon-btn--active"
                  onClick={() => setPinMenuOpen((prev) => !prev)}
                  title="Opções de PIN da página"
                  aria-label="Opções de PIN"
                  aria-expanded={pinMenuOpen}
                >
                  <UnlockIcon size={15} />
                </button>
              ) : (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => onOpenPinModal('set')}
                  title="Proteger página com PIN de 4 dígitos"
                  aria-label="Proteger com PIN"
                >
                  <LockIcon size={15} />
                </button>
              )}

              {pinMenuOpen && isProtected && (
                <div className="fmt-popover fmt-popover--right">
                  <div className="fmt-popover-title">Segurança (PIN)</div>
                  <div className="fmt-swatches">
                    <button
                      type="button"
                      className="fmt-swatch-btn"
                      onClick={() => {
                        setPinMenuOpen(false);
                        onLockNow();
                      }}
                    >
                      <LockIcon size={13} />
                      <span>Bloquear agora</span>
                    </button>
                    <button
                      type="button"
                      className="fmt-swatch-btn"
                      onClick={() => {
                        setPinMenuOpen(false);
                        onOpenPinModal('change');
                      }}
                    >
                      <UnlockIcon size={13} />
                      <span>Alterar PIN</span>
                    </button>
                    <button
                      type="button"
                      className="fmt-swatch-btn"
                      onClick={() => {
                        setPinMenuOpen(false);
                        onOpenPinModal('remove');
                      }}
                    >
                      <span>Remover PIN</span>
                    </button>
                    {unlockedProtectedCount > 0 && onLockAll && (
                      <button
                        type="button"
                        className="fmt-swatch-btn"
                        onClick={() => {
                          setPinMenuOpen(false);
                          onLockAll();
                        }}
                      >
                        <LockIcon size={13} />
                        <span>Trancar tudo ({unlockedProtectedCount})</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              className={`icon-btn${isPinned ? ' icon-btn--active' : ''}`}
              onClick={onTogglePin}
              title={isPinned ? 'Desafixar nota' : 'Fixar nota'}
              aria-label={isPinned ? 'Desafixar nota' : 'Fixar nota'}
            >
              <PinIcon size={15} filled={isPinned} />
            </button>

            <button
              type="button"
              className={`icon-btn${focusMode ? ' icon-btn--active' : ''}`}
              onClick={onToggleFocus}
              title="Modo foco (Ctrl+Shift+F)"
              aria-label="Alternar modo foco"
            >
              <FocusIcon size={15} />
            </button>
          </>
        )}

        <button
          type="button"
          className="icon-btn"
          onClick={onToggleTheme}
          title={
            theme === 'light'
              ? 'Modo escuro (Ctrl+Shift+D)'
              : 'Modo claro (Ctrl+Shift+D)'
          }
          aria-label={theme === 'light' ? 'Ativar modo escuro' : 'Ativar modo claro'}
        >
          {theme === 'light' ? <MoonIcon size={15} /> : <SunIcon size={15} />}
        </button>

        <button
          type="button"
          className="cmd-trigger"
          onClick={onOpenPalette}
          title="Paleta de comandos (Ctrl+K)"
          aria-label="Abrir paleta de comandos"
        >
          <CommandIcon size={13} />
          <span className="kbd-hint">{cmdHint}</span>
        </button>
      </div>
    </header>
  );
}
