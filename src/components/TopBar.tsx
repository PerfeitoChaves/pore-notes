import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useBackLayer } from '../hooks/useBackLayer';
import { isAndroidAppRuntime } from '../lib/desktopSync';
import { getNotePageType, getPageTypeMeta } from '../lib/pageTypes';
import { getStudyTimerState, subscribeStudyTimer } from '../lib/studyTimer';
import type {
  Note,
  SaveState,
  ThemeMode,
  ViewMode,
  WorkspaceCategory,
  WorkspaceFolder,
} from '../types/note';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CloseIcon,
  CloudIcon,
  CommandIcon,
  FocusIcon,
  FolderIcon,
  GraduationCapIcon,
  GraphNetworkIcon,
  HistoryIcon,
  LockIcon,
  MoonIcon,
  MoreHorizontalIcon,
  PinIcon,
  SettingsIcon,
  SidebarIcon,
  SparklesIcon,
  SunIcon,
  UnlockIcon,
} from './Icons';
import { NoteIcon } from './NoteIcon';
import { PageTypeIcon } from './PageTypeIcon';
import type { PinModalMode } from './PinModal';
import { PomodoroPill } from './PomodoroPill';
import { SegmentedControl } from './SegmentedControl';

/** The pages that open with their own name in big letters, and where those are. */
const TITLED_PAGES = new Set(['note', 'database', 'flashcards', 'agenda', 'kanban', 'matrix', 'checklist', 'routine']);
const PAGE_TITLES = '.title-input, .preview-title, .spec-title-input, .folder-overview-title, .fin-hub-heading';

interface TopBarProps {
  isMobile?: boolean;
  /** The desktop rail is showing: it owns the sidebar, search, galaxy, theme and settings buttons. */
  railMode?: boolean;
  sidebarOpen: boolean;
  saveState: SaveState;
  /** A newer version of the app to tell of. */
  update?: { version: string; url: string } | null;
  onPutAwayUpdate?: () => void;
  /** Days since the last backup export, when a reminder is due; null hides it. */
  backupDueDays?: number | null;
  readOnly?: boolean;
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
  /** Title for a full-page view shown in the Meu Dia slot (Galeria, Arquivos). */
  screenTitle?: string;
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
  onToggleTheme: (origin?: { x: number; y: number }) => void;
  onLockNow: () => void;
  onLockAll?: () => void;
  onOpenPinModal: (mode: PinModalMode) => void;
  onOpenPalette: () => void;
  onExportBackup: () => void;
  canGoBack?: boolean;
  canGoForward?: boolean;
  onGoBack?: () => void;
  onGoForward?: () => void;
  onOpenGraph?: () => void;
  onOpenHistory?: () => void;
  isPageAiOpen?: boolean;
  onOpenPageAi?: (rect: DOMRect) => void;
  onNotify?: (msg: string) => void;
  isPageSettingsOpen?: boolean;
  onOpenPageSettings?: (rect: DOMRect) => void;
  onOpenAppSettings?: () => void;
  studyRecallMode?: boolean;
  onToggleStudyRecall?: () => void;
  /** Google Drive sync state for the phone header; 'off' (or absent) hides the button. */
  cloudPhase?: 'off' | 'idle' | 'syncing' | 'error' | 'needs-auth';
  cloudPending?: boolean;
  cloudTitle?: string;
  onOpenSync?: () => void;
}

const VIEW_MODES: { value: ViewMode; label: string; hideBelowLg?: boolean }[] = [
  { value: 'blocks', label: 'Escrever' },
  { value: 'markdown', label: 'Markdown' },
];

export function TopBar({
  isMobile = false,
  railMode = false,
  sidebarOpen,
  saveState,
  update = null,
  onPutAwayUpdate,
  backupDueDays = null,
  readOnly = false,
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
  screenTitle,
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
  canGoBack = false,
  canGoForward = false,
  onGoBack,
  onGoForward,
  onOpenGraph,
  onOpenHistory,
  isPageAiOpen = false,
  onOpenPageAi,
  onNotify,
  isPageSettingsOpen = false,
  onOpenPageSettings,
  onOpenAppSettings,
  studyRecallMode = false,
  onToggleStudyRecall,
  cloudPhase = 'off',
  cloudPending = false,
  cloudTitle,
  onOpenSync,
}: TopBarProps) {
  // The Matrix page has its own focus timer, but a study session in progress stays visible.
  const studyTimer = useSyncExternalStore(subscribeStudyTimer, getStudyTimerState);
  const studyTimerActive = studyTimer.running || Object.values(studyTimer.accumulatedSec).some((sec) => sec > 0);
  const [pinMenuOpen, setPinMenuOpen] = useState(false);
  const pinMenuRef = useRef<HTMLDivElement>(null);
  // Android's back closes the PIN menu (shown only for a protected note) before it can leave the page.
  useBackLayer(pinMenuOpen && isProtected, () => setPinMenuOpen(false));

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
  const showStudyTimer = !readOnly && (activePageType !== 'matrix' || studyTimerActive);
  const activeTypeMeta = getPageTypeMeta(activePageType);
  const showFolderCrumbs = !myDayOpen && Boolean(activeFolder);
  const showNoteCrumbs =
    !myDayOpen &&
    !activeFolder &&
    Boolean(activeNote) &&
    (folderPath.length > 0 || Boolean(category) || ancestors.length > 0);
  const showNoteControls =
    !readOnly && !myDayOpen && !activeFolder && hasActiveNote && !isLocked;
  const activeTitleDisplay =
    isLocked && activeNote?.lock?.hideTitle
      ? 'Página privada'
      : activeNote?.title.trim() || 'Sem título';
  const pomodoroNoteTitle = activeNote?.lock?.hideTitle
    ? 'Estudo Geral'
    : activeNote?.title?.trim() || 'Estudo Geral';
  const pomodoroDefaultSubject =
    activeFolder?.name ?? folderPath[folderPath.length - 1]?.name ?? pomodoroNoteTitle;
  // "Salvo" is reassurance, not news: it only shows when the bar is hovered.
  const savedQuietly = !isLocked && saveState !== 'saving';

  const mobileHeading = myDayOpen
    ? screenTitle ?? 'Meu Dia'
    : activeFolder
      ? activeFolder.name
      : hasActiveNote
        ? activeTitleDisplay
        : 'pore.';

  // On a phone the page opens with its name in big letters, so the bar only takes it once those are gone.
  const pageKey = `${activeFolder?.id ?? ''}|${activeNote?.id ?? ''}|${screenTitle ?? ''}`;
  const [titleGoneOn, setTitleGoneOn] = useState<string | null>(null);
  useEffect(() => {
    if (!isMobile) return;
    const onScroll = ({ target }: Event) => {
      if (!(target instanceof HTMLElement) || !target.matches('.spec-page-scroll, .editor-stage, .folder-overview') || target.closest('.stage-ghost')) return;
      const title = target.querySelector(PAGE_TITLES);
      const gone = !title || title.getBoundingClientRect().bottom < target.getBoundingClientRect().top;
      setTitleGoneOn(gone ? pageKey : null);
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, [isMobile, pageKey]);
  const pageShowsTitle = myDayOpen
    ? screenTitle === 'Finanças'
    : Boolean(activeFolder) || (hasActiveNote && !isLocked && !studyRecallMode && TITLED_PAGES.has(activePageType));

  const updatePill = update && (
    <span className="update-pill">
      <a href={update.url} target="_blank" rel="noopener noreferrer" title={`Baixar a versão ${update.version} do pore.`}>
        <span className="update-pill-version">Versão {update.version} · </span>Atualizar
      </a>
      <button type="button" aria-label="Fechar o aviso de versão nova" onClick={onPutAwayUpdate}>
        <CloseIcon size={12} />
      </button>
    </span>
  );

  if (isMobile) {
    const showMobilePomodoro =
      !readOnly && (studyTimerActive || activePageType === 'flashcards');
    const showMobileCloud =
      Boolean(onOpenSync) &&
      (cloudPhase === 'syncing' ||
        cloudPhase === 'error' ||
        (cloudPhase === 'idle' && cloudPending));
    return (
      <header className={`topbar topbar--mobile chrome-fade${pageShowsTitle && titleGoneOn !== pageKey ? ' topbar--on-page' : ''}`}>
        <div className="topbar-left">
          {!readOnly && saveState === 'error' ? (
            <button type="button" className="save-error-pill" onClick={onExportBackup}>
              <span role="alert">Falha ao salvar · Exportar</span>
            </button>
          ) : (
            <button
              type="button"
              className="mobile-topbar-title"
              onClick={() => {
                if (!hasActiveNote && !activeFolder && !myDayOpen) {
                  onToggleSidebar();
                } else if (activeFolder?.parentId) {
                  onSelectFolder(activeFolder.parentId);
                } else if (activeNote?.folderId) {
                  onSelectFolder(activeNote.folderId);
                }
              }}
              title={mobileHeading}
            >
              <span className="mobile-topbar-title-text">{mobileHeading}</span>
              {!readOnly && saveState === 'saving' && (
                <span className="mobile-saving-dot" aria-label="Salvando" />
              )}
            </button>
          )}
        </div>

        <div className="topbar-right topbar-right--mobile">
          {saveState !== 'error' && updatePill}
          {/* The phone app makes its copies by itself, so this is for when it could not. */}
          {!readOnly && saveState !== 'error' && !update && backupDueDays !== null && isAndroidAppRuntime() && (
            <button type="button" className="backup-reminder-pill" onClick={onExportBackup}>
              Sem backup há {backupDueDays} dias
            </button>
          )}

          {showNoteControls && activePageType === 'note' && viewMode === 'markdown' && (
            <button
              type="button"
              className="mobile-mode-pill is-reading"
              onClick={() => onChangeViewMode('blocks')}
              title="Voltar para Escrever"
            >
              Escrever
            </button>
          )}

          {showNoteControls && activePageType === 'note' && onToggleStudyRecall && studyRecallMode && (
            <button
              type="button"
              className="icon-btn mobile-topbar-btn icon-btn--active"
              onClick={onToggleStudyRecall}
              aria-label="Sair da Revisão Ativa"
              aria-pressed={true}
            >
              <GraduationCapIcon size={20} />
            </button>
          )}

          {showMobilePomodoro && (
            <PomodoroPill
              asSheet
              defaultSubject={pomodoroDefaultSubject}
              folderId={activeFolder?.id ?? folderPath[folderPath.length - 1]?.id ?? null}
              noteId={activeNote?.lock?.hideTitle ? null : (activeNote?.id ?? null)}
              onNotify={onNotify}
            />
          )}

          {showMobileCloud && onOpenSync && (
            <button
              type="button"
              className={`icon-btn mobile-topbar-btn mobile-cloud mobile-cloud--${cloudPhase}${
                cloudPending && cloudPhase === 'idle' ? ' mobile-cloud--pending' : ''
              }`}
              onClick={onOpenSync}
              aria-label={cloudTitle ?? 'Sincronização'}
              title={cloudTitle ?? 'Sincronização'}
            >
              <CloudIcon size={20} />
            </button>
          )}

          {!myDayOpen && !activeFolder && hasActiveNote && activeNote && onOpenPageSettings ? (
            <button
              type="button"
              className={`icon-btn mobile-topbar-btn${isPageSettingsOpen ? ' icon-btn--active' : ''}`}
              data-page-dots-trigger={activeNote.id}
              onClick={(e) => onOpenPageSettings(e.currentTarget.getBoundingClientRect())}
              aria-label="Opções da página"
              aria-expanded={isPageSettingsOpen}
            >
              <MoreHorizontalIcon size={20} />
            </button>
          ) : (
            onOpenAppSettings && (
              <button
                type="button"
                className="icon-btn mobile-topbar-btn"
                onClick={onOpenAppSettings}
                aria-label="Configurações"
              >
                <SettingsIcon size={20} />
              </button>
            )
          )}
        </div>
      </header>
    );
  }

  return (
    <header className="topbar chrome-fade">
      <div className="topbar-left">
        {!railMode && (
          <button
            type="button"
            className="icon-btn"
            onClick={onToggleSidebar}
            title={sidebarOpen ? 'Recolher barra lateral (Ctrl+\\)' : 'Abrir barra lateral (Ctrl+\\)'}
            aria-label={sidebarOpen ? 'Recolher barra lateral' : 'Abrir barra lateral'}
          >
            <SidebarIcon size={16} />
          </button>
        )}

        {(onGoBack || onGoForward) && (
          <div className="topbar-history" aria-label="Navegação entre páginas">
            <button
              type="button"
              className="icon-btn"
              disabled={!canGoBack}
              onClick={onGoBack}
              title="Página anterior (Alt+←)"
              aria-label="Página anterior"
            >
              <ArrowLeftIcon size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              disabled={!canGoForward}
              onClick={onGoForward}
              title="Próxima página (Alt+→)"
              aria-label="Próxima página"
            >
              <ArrowRightIcon size={16} />
            </button>
          </div>
        )}

        {myDayOpen ? (
          <nav className="breadcrumbs" aria-label="Visão atual">
            <span className="breadcrumb-current">{screenTitle ?? 'Meu Dia'}</span>
          </nav>
        ) : showFolderCrumbs && activeFolder ? (
          <nav className="breadcrumbs" aria-label="Caminho da pasta">
            {folderPath.slice(0, -1).map((folder, idx) => (
              <span key={folder.id} className="breadcrumb-item">
                <button
                  type="button"
                  className="breadcrumb-link breadcrumb-link--folder"
                  data-opens={`folder:${folder.id}`}
                  onClick={() => onSelectFolder(folder.id)}
                >
                  {idx === 0 &&
                    (folder.icon ? (
                      <NoteIcon value={folder.icon} size={14} className="breadcrumb-folder-icon" />
                    ) : (
                      <FolderIcon size={12} className="breadcrumb-folder-icon" />
                    ))}
                  <span>{folder.name}</span>
                </button>
                <span className="breadcrumb-sep" aria-hidden="true">/</span>
              </span>
            ))}
            <span className="breadcrumb-current breadcrumb-current--folder">
              {folderPath.length <= 1 &&
                (activeFolder.icon ? (
                  <NoteIcon value={activeFolder.icon} size={14} className="breadcrumb-folder-icon" />
                ) : (
                  <FolderIcon size={12} className="breadcrumb-folder-icon" />
                ))}
              <span>{activeFolder.name}</span>
            </span>
          </nav>
        ) : showNoteCrumbs && activeNote ? (
          <>
            <nav className="breadcrumbs" aria-label="Caminho da página">
              {folderPath.map((folder, idx) => (
                <span key={folder.id} className="breadcrumb-item">
                  <button
                    type="button"
                    className="breadcrumb-link breadcrumb-link--folder"
                    data-opens={`folder:${folder.id}`}
                    onClick={() => onSelectFolder(folder.id)}
                  >
                    {idx === 0 &&
                    (folder.icon ? (
                      <NoteIcon value={folder.icon} size={14} className="breadcrumb-folder-icon" />
                    ) : (
                      <FolderIcon size={12} className="breadcrumb-folder-icon" />
                    ))}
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
                      data-opens={`folder:${category.folderId}`}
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
                    data-opens={`note:${ancestor.id}`}
                    onClick={() => onSelectNote(ancestor.id)}
                  >
                    {ancestor.title.trim() || 'Sem título'}
                  </button>
                  <span className="breadcrumb-sep" aria-hidden="true">/</span>
                </span>
              ))}
              <span className="breadcrumb-current">{activeTitleDisplay}</span>
            </nav>
            {!readOnly && saveState !== 'error' && (
              <span className={`save-indicator save-indicator--inline${savedQuietly ? ' save-indicator--saved' : ''}`} aria-live="polite">
                {isLocked ? 'Protegida' : saveState === 'saving' ? 'Salvando…' : 'Salvo'}
              </span>
            )}
          </>
        ) : (
          !readOnly &&
          hasActiveNote &&
          saveState !== 'error' && (
            <span className={`save-indicator${savedQuietly ? ' save-indicator--saved' : ''}`} aria-live="polite">
              {isLocked ? 'Protegida' : saveState === 'saving' ? 'Salvando…' : 'Salvo'}
            </span>
          )
        )}

        {readOnly && (
          <span className="readonly-pill" title="Aberta em modo leitura sincronizado">
            Somente leitura
          </span>
        )}

        {!readOnly && saveState === 'error' && (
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

        {saveState !== 'error' && updatePill}

        {!readOnly && saveState !== 'error' && !update && backupDueDays !== null && (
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
        {/* Secondary page tools stay out of sight until the pointer reaches the
            bar (or focus does); a tool that is switched on stays visible. */}
        <div className="topbar-quiet">
        {showNoteControls && (
          <>
            {activePageType === 'note' ? (
              <SegmentedControl
                options={VIEW_MODES}
                value={viewMode}
                onChange={onChangeViewMode}
                ariaLabel="Modo de visualização"
              />
            ) : (
              <span className="page-type-pill" title={activeTypeMeta.description}>
                <PageTypeIcon type={activePageType} size={14} />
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
                  <UnlockIcon size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => onOpenPinModal('set')}
                  title="Proteger página com PIN de 4 dígitos"
                  aria-label="Proteger com PIN"
                >
                  <LockIcon size={16} />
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
                      <LockIcon size={14} />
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
                      <UnlockIcon size={14} />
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
                        <LockIcon size={14} />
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
              <PinIcon size={16} filled={isPinned} />
            </button>

            {activePageType === 'note' && onToggleStudyRecall && (
              <button
                type="button"
                className={`icon-btn${studyRecallMode ? ' icon-btn--active' : ''}`}
                onClick={onToggleStudyRecall}
                title="Modo Revisão Ativa / Teste Cego (Ctrl+Shift+R)"
                aria-label="Alternar modo de Revisão Ativa"
                aria-pressed={studyRecallMode}
              >
                <GraduationCapIcon size={16} />
              </button>
            )}

            <button
              type="button"
              className={`icon-btn${focusMode ? ' icon-btn--active' : ''}`}
              onClick={onToggleFocus}
              title="Modo foco (Ctrl+Shift+F)"
              aria-label="Alternar modo foco"
            >
              <FocusIcon size={16} />
            </button>
          </>
        )}

        {showStudyTimer && (
          <PomodoroPill
            defaultSubject={pomodoroDefaultSubject}
            folderId={activeFolder?.id ?? folderPath[folderPath.length - 1]?.id ?? null}
            noteId={activeNote?.lock?.hideTitle ? null : (activeNote?.id ?? null)}
            onNotify={onNotify}
          />
        )}

        {onOpenHistory && (
          <button
            type="button"
            className="icon-btn"
            onClick={onOpenHistory}
            title="Log e História (Ctrl+Shift+H)"
            aria-label="Abrir log e histórico de versões"
          >
            <HistoryIcon size={16} />
          </button>
        )}
        </div>

        {!myDayOpen && !activeFolder && hasActiveNote && activeNote && !isLocked && onOpenPageAi && (
          <button
            type="button"
            className={`icon-btn${isPageAiOpen ? ' icon-btn--active' : ''}`}
            data-page-ai-trigger={activeNote.id}
            onClick={(e) => onOpenPageAi(e.currentTarget.getBoundingClientRect())}
            title="Ações de IA da página (Resumir, Explicar, Flashcards)"
            aria-label="Ações de IA da página"
            aria-expanded={isPageAiOpen}
          >
            <SparklesIcon size={16} />
          </button>
        )}

        {!myDayOpen && !activeFolder && hasActiveNote && activeNote && onOpenPageSettings && (
          <button
            type="button"
            className={`icon-btn${isPageSettingsOpen ? ' icon-btn--active' : ''}`}
            data-page-dots-trigger={activeNote.id}
            onClick={(e) => onOpenPageSettings(e.currentTarget.getBoundingClientRect())}
            title="Opções e configurações da página (Ctrl+Shift+P)"
            aria-label="Opções da página"
            aria-expanded={isPageSettingsOpen}
          >
            <MoreHorizontalIcon size={16} />
          </button>
        )}

        {!railMode && onOpenGraph && (
          <button
            type="button"
            className="icon-btn"
            onClick={onOpenGraph}
            title="Galáxia de notas (Ctrl+Shift+G)"
            aria-label="Abrir galáxia de notas"
          >
            <GraphNetworkIcon size={16} />
          </button>
        )}

        {!railMode && (
          <button
            type="button"
            className="icon-btn"
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              onToggleTheme({
                x: Math.round(rect.left + rect.width / 2),
                y: Math.round(rect.top + rect.height / 2),
              });
            }}
            title={
              theme === 'light'
                ? 'Modo escuro (Ctrl+Shift+D)'
                : 'Modo claro (Ctrl+Shift+D)'
            }
            aria-label={theme === 'light' ? 'Ativar modo escuro' : 'Ativar modo claro'}
          >
            {theme === 'light' ? <MoonIcon size={16} /> : <SunIcon size={16} />}
          </button>
        )}

        {!railMode && (
          <button
            type="button"
            className="cmd-trigger"
            onClick={onOpenPalette}
            title={`Paleta de comandos (${cmdHint})`}
            aria-label="Abrir paleta de comandos"
          >
            <CommandIcon size={14} />
            <span className="kbd-hint">{cmdHint}</span>
          </button>
        )}

        {!railMode && onOpenAppSettings && (
          <button
            type="button"
            className="icon-btn"
            onClick={onOpenAppSettings}
            title="Configurações globais do pore. (Ctrl+,)"
            aria-label="Configurações globais do aplicativo"
          >
            <SettingsIcon size={16} />
          </button>
        )}
      </div>
    </header>
  );
}
