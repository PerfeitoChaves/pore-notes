import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
} from 'react';
import type { BackupModalState } from './components/BackupModal';
import { BlockEditor, type EditorCommandHandle } from './components/BlockEditor';
import { EditorPane } from './components/EditorPane';
import { EmptyStateArt } from './components/EmptyStateArt';
import { FooterBar } from './components/FooterBar';
import {
  FormatToolbar,
  type InlineFormatAction,
  type InsertBlockAction,
} from './components/FormatToolbar';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  BookOpenIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  ExitFocusIcon,
  FilePlusIcon,
  FolderIcon,
  ImageIcon,
  LayersIcon,
  LockIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SplitPaneIcon,
  TodayIcon,
  TrashIcon,
  UnlockIcon,
} from './components/Icons';
import { copyText, useFallbackContextMenu, type MenuEntry } from './components/ContextMenu';
import { NoteIcon } from './components/NoteIcon';
import { PageTypeIcon } from './components/PageTypeIcon';
import { MarkdownPreview } from './components/MarkdownPreview';
import { MobileBottomNav } from './components/MobileBottomNav';
import { AppRail } from './components/AppRail';
import type { BookMetaDraft } from './components/BookCoverSearchModal';
import { PageBoundary } from './components/PageBoundary';
import type { ImageStudioTarget } from './components/ImageStudioModal';
import type { MediaInsertResult, MediaModalKind } from './components/MediaInsertModal';
import { NoteFindBar, type FindMatchSpan } from './components/NoteFindBar';
import { NoteOutline } from './components/NoteOutline';
import {
  PageQuickMenu,
  type PageQuickMenuState,
} from './components/PageQuickMenu';
import type { PageSettingsAnchor } from './components/PageSettingsPopover';
import { PinLockView } from './components/PinLockView';
import type { PinModalMode } from './components/PinModal';
import { Sidebar } from './components/Sidebar';
import { BooksView, SearchView } from './components/SidePanelViews';
import { TopBar } from './components/TopBar';
import { TypingMotionOverlay } from './components/TypingMotionOverlay';
import { UndoToast } from './components/UndoToast';
import { WorkspaceTabsBar } from './components/WorkspaceTabsBar';
import type { NoteTemplate } from './data/noteTemplates';
import type { SampleNotebook } from './data/sampleNotebooks';
import { useCalendarReminders } from './hooks/useCalendarReminders';
import { useStudyReminders } from './hooks/useStudyReminders';
import { useEdgeSwipe } from './hooks/useEdgeSwipe';
import { useNotes } from './hooks/useNotes';
import { useDriveSync } from './hooks/useDriveSync';
import type { SyncAdapter } from './lib/driveSync';
import { syncWindowFrame } from './lib/windowFrame';
import { usePrefs } from './hooks/usePrefs';
import { useKeySound } from './hooks/useKeySound';
import { useTodayIso } from './hooks/useTodayIso';
import { usePwaInstall } from './hooks/usePwaInstall';
import type { RestorableBackup } from './lib/backupArchive';
import { createDefaultBookData, parseBookData } from './lib/bookData';
import { saveReaderPrefs } from './lib/readerPrefs';
import {
  createAttachmentBlock,
  createAudioBlock,
  createImageBlock,
  createLinkCardBlock,
  createVideoBlock,
  parseContentToBlocks,
  serializeBlocksToContent,
  type EditorBlock,
} from './lib/blocks';
import { getSafeActivityNoteLabel, recordActivity } from './lib/activityLog';
import {
  getSavedMirrorDirectory,
  isManagedDesktopServerSession,
  syncWorkspaceToDirectory,
} from './lib/desktopSync';
import { toggleChecklistLine } from './lib/markdown';
import { downloadBlob, saveMediaFile } from './lib/mediaStore';
import { dayPageTitle, findDayPage } from './lib/dayPage';
import { fileToEditorBlock } from './lib/fileBlocks';
import { revealMedia } from './lib/revealMedia';
import {
  countMyDayPendingItems,
  createDefaultPageContent,
  exportPageToMarkdown,
  getNotePageType,
  getPageTypeMeta,
  PAGE_TYPE_LIST,
  parseAgendaData,
  parseChecklistData,
  parseMatrixData,
  parseRoutineData,
  type WeekdayIndex,
} from './lib/pageTypes';
import { collectCalendarPageItems } from './lib/calendar';
import {
  OPEN_STUDY_PDF_EVENT,
  type StudyPdfTarget,
} from './components/StudyPdfSplitPane';
import {
  STUDY_REMINDER_ITEM_ID,
  collectWorkspaceStudyCards,
  isCardDue,
  mergeStudySyncData,
  readStudySyncData,
  writeStudySyncData,
} from './lib/studySystem';
import { hasVaultFailure, drainQuickCaptures, reloadReadOnlyRecords } from './lib/persistence';
import {
  canHandleBack,
  closeTopBackLayer,
  hasBackLayer,
  nextBackStep,
  subscribeBackLayers,
  type BackOverlay,
  type BackState,
} from './lib/backNavigation';
import {
  base64ToBlob,
  drainInboundNativeActions,
  isNativeAndroid,
  reportNativeBackHandling,
  subscribeInboundNativeActions,
  syncNativeHomeWidgets,
  type InboundNativeAction,
} from './lib/poreNative';
import {
  exportNoteAsMarkdown,
  getDaysSinceBackup,
  getDescendantIds,
  getFolderPath,
  getNoteAncestors,
  markBackupExported,
  normalizeNote,
  normalizeWorkspaceStructure,
  formatRelativeTime,
} from './lib/storage';
import { onWorkspaceUpdated } from './lib/tabLock';
import {
  saveNoteVersionSnapshot,
  type DecodedVersionSnapshot,
} from './lib/versionHistory';
import type { BatchReplacePatch } from './lib/workspaceReplace';
import { runThemeTransition } from './lib/viewTransition';
import {
  animatePanelToggle,
} from './lib/motion/runtime';
import { StageTransition } from './components/StageTransition';
import { lazyScreen, preloadScreens } from './lib/lazyScreen';
import { cancelPeek, peekBack } from './lib/motion/pages';
import { NO_HISTORY, neighbour, parsePlace, visit, type PlaceHistory } from './lib/placeHistory';
import { resolveEffectiveThemePolarity } from './data/appearanceCatalog';
import type { Note, PageType, SheetStyle, SideView, SurfaceTone, ViewMode } from './types/note';

const BooksScreen = lazyScreen(() =>
  import('./components/BooksScreen').then((m) => ({ default: m.BooksScreen })),
);
const GalleryScreen = lazyScreen(() =>
  import('./components/GalleryScreen').then((m) => ({ default: m.GalleryScreen })),
);
const FilesScreen = lazyScreen(() =>
  import('./components/FilesScreen').then((m) => ({ default: m.FilesScreen })),
);
const CalendarPage = lazyScreen(() =>
  import('./components/pages/CalendarPage').then((m) => ({ default: m.CalendarPage })),
  'first',
);
const DatabasePage = lazyScreen(() =>
  import('./components/pages/DatabasePage').then((m) => ({ default: m.DatabasePage })),
);
const FlashcardsPage = lazyScreen(() =>
  import('./components/pages/FlashcardsPage').then((m) => ({ default: m.FlashcardsPage })),
);
const BookPage = lazyScreen(() =>
  import('./components/pages/BookPage').then((m) => ({ default: m.BookPage })),
  'on-demand',
);
const ActiveRecallNoteView = lazyScreen(() =>
  import('./components/ActiveRecallNoteView').then((m) => ({ default: m.ActiveRecallNoteView })),
);
const StudyPdfSplitPane = lazyScreen(() =>
  import('./components/StudyPdfSplitPane').then((m) => ({ default: m.StudyPdfSplitPane })),
  'on-demand',
);
const AgendaPage = lazyScreen(() =>
  import('./components/pages/AgendaPage').then((m) => ({ default: m.AgendaPage })),
);
const KanbanPage = lazyScreen(() =>
  import('./components/pages/KanbanPage').then((m) => ({ default: m.KanbanPage })),
  'first',
);
const MatrixPage = lazyScreen(() =>
  import('./components/pages/MatrixPage').then((m) => ({ default: m.MatrixPage })),
);
const ChecklistPage = lazyScreen(() =>
  import('./components/pages/ChecklistPage').then((m) => ({ default: m.ChecklistPage })),
  'first',
);
const RoutinePage = lazyScreen(() =>
  import('./components/pages/RoutinePage').then((m) => ({ default: m.RoutinePage })),
);
const StreamPage = lazyScreen(() =>
  import('./components/pages/StreamPage').then((m) => ({ default: m.StreamPage })),
);
const CanvasPage = lazyScreen(() =>
  import('./components/pages/CanvasPage').then((m) => ({ default: m.CanvasPage })),
);
const MyDayView = lazyScreen(() =>
  import('./components/MyDayView').then((m) => ({ default: m.MyDayView })),
  'first',
);
const FolderOverview = lazyScreen(() =>
  import('./components/FolderOverview').then((m) => ({ default: m.FolderOverview })),
  'first',
);
const EmojiPicker = lazyScreen(() =>
  import('./components/EmojiPicker').then((m) => ({ default: m.EmojiPicker })),
);
const GifPicker = lazyScreen(() =>
  import('./components/GifPicker').then((m) => ({ default: m.GifPicker })),
  'on-demand',
);
const MediaInsertModal = lazyScreen(() =>
  import('./components/MediaInsertModal').then((m) => ({ default: m.MediaInsertModal })),
);
const BackupModal = lazyScreen(() =>
  import('./components/BackupModal').then((m) => ({ default: m.BackupModal })),
);
const VersionHistoryModal = lazyScreen(() =>
  import('./components/VersionHistoryModal').then((m) => ({ default: m.VersionHistoryModal })),
);
const DesktopSyncModal = lazyScreen(() =>
  import('./components/DesktopSyncModal').then((m) => ({ default: m.DesktopSyncModal })),
  'on-demand',
);
const AppSettingsModal = lazyScreen(() =>
  import('./components/AppSettingsModal').then((m) => ({ default: m.AppSettingsModal })),
);
const CommandPalette = lazyScreen(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette })),
  'first',
);
const PageSettingsPopover = lazyScreen(() =>
  import('./components/PageSettingsPopover').then((m) => ({ default: m.PageSettingsPopover })),
);
const KnowledgeGraphModal = lazyScreen(() =>
  import('./components/KnowledgeGraphModal').then((m) => ({ default: m.KnowledgeGraphModal })),
  'on-demand',
);
const ImageStudioModal = lazyScreen(() =>
  import('./components/ImageStudioModal').then((m) => ({ default: m.ImageStudioModal })),
  'on-demand',
);
const WorkspaceSearchModal = lazyScreen(() =>
  import('./components/WorkspaceSearchModal').then((m) => ({ default: m.WorkspaceSearchModal })),
);
const WritingAssistantModal = lazyScreen(() =>
  import('./components/WritingAssistantModal').then((m) => ({ default: m.WritingAssistantModal })),
  'on-demand',
);
const ProactiveWritingOverlay = lazyScreen(() =>
  import('./components/ProactiveWritingOverlay').then((m) => ({
    default: m.ProactiveWritingOverlay,
  })),
);
const SecondaryNotePane = lazyScreen(() =>
  import('./components/SecondaryNotePane').then((m) => ({ default: m.SecondaryNotePane })),
);
const PageTypeModal = lazyScreen(() =>
  import('./components/PageTypeModal').then((m) => ({ default: m.PageTypeModal })),
  'first',
);
const PinModal = lazyScreen(() =>
  import('./components/PinModal').then((m) => ({ default: m.PinModal })),
);

/** Show the backup reminder once the last export is at least this old. */
const BACKUP_REMINDER_DAYS = 7;
const HOUR_MS = 60 * 60 * 1000;

const SIDE_VIEW_TITLES: Record<SideView, string> = {
  pages: 'Páginas',
  search: 'Buscar',
  books: 'Livros',
};

interface AppProps {
  readOnly?: boolean;
  onRequestWriteAccess?: (force: boolean) => void;
}

type PageCreateTarget =
  | { kind: 'root' }
  | { kind: 'subpage'; parentId: string }
  | { kind: 'folder'; folderId: string }
  | { kind: 'category'; categoryId: string; folderId: string | null };

/** For stores App reads but need not re-render for. */
const subscribeNothing = () => () => {};

export function App({ readOnly = false, onRequestWriteAccess }: AppProps = {}) {
  const {
    notes,
    activeNotes,
    archivedNotes,
    trashedNotes,
    folders,
    activeFolders,
    archivedFolders,
    categories,
    filteredNotes,
    activeNote,
    activeNoteId,
    setActiveNoteId,
    unlockedIds,
    isNoteProtected,
    isNoteLocked,
    isNoteArchived,
    isNoteTrashed,
    searchQuery,
    setSearchQuery,
    selectedTag,
    setSelectedTag,
    allTags,
    saveState,
    flushSave,
    lastDeleted,
    createNewNote,
    createSubpage,
    updateNote,
    unlockNote,
    lockNote,
    lockAllNotes,
    setPinForNote,
    changePinForNote,
    removePinForNote,
    deleteNote,
    deleteNotesBatch,
    restoreNoteFromTrash,
    permanentlyDeleteNote,
    emptyTrash,
    archiveNote,
    archiveNotesBatch,
    unarchiveNote,
    undoDelete,
    dismissDeleted,
    togglePin,
    togglePinBatch,
    exportNotesBatch,
    duplicateNote,
    importVaultPayload,
    importProjectPlan,
    addSampleNotebook,
    createWorkspaceFolder,
    renameWorkspaceFolder,
    updateWorkspaceFolderIcon,
    toggleWorkspaceFolderCollapse,
    moveWorkspaceFolder,
    deleteWorkspaceFolder,
    archiveWorkspaceFolder,
    unarchiveWorkspaceFolder,
    createWorkspaceCategory,
    renameWorkspaceCategory,
    toggleWorkspaceCategoryCollapse,
    moveWorkspaceCategory,
    deleteWorkspaceCategory,
    moveNoteToContainer,
    moveNotesBatchToContainer,
    getBackupSnapshot,
    restoreWorkspaceBackup,
    reloadFromStorage,
    applyRemoteChanges,
  } = useNotes({ readOnly });

  const {
    prefs,
    focusMode,
    setFocusMode,
    toggleFocusMode,
    updatePrefs,
    resetPrefs,
    resetVisualPrefs,
    toggleTheme,
    setFont,
    stepFontSize,
    setViewMode,
    toggleReadWrite,
    setSidebarOpen,
    toggleSidebar,
    toggleLockOnHide,
    toggleTypingAnimation,
    toggleKeySound,
    applyPrefs,
  } = usePrefs({ readOnly });
  useKeySound(prefs);

  const {
    canInstall: pwaCanInstall,
    isInstalled: pwaInstalled,
    promptInstall,
  } = usePwaInstall();

  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [myDayOpen, setMyDayOpen] = useState(false);
  /**
   * Full-page Gallery or Files. They ride on the Meu Dia slot of the stage
   * (myDayOpen stays true while one shows), so every path that leaves Meu Dia
   * for a page or folder also leaves these screens.
   */
  const [libraryScreen, setLibraryScreen] = useState<'books' | 'gallery' | 'files' | null>(null);
  useEffect(() => {
    if (!myDayOpen) setLibraryScreen(null);
  }, [myDayOpen]);
  const myDayShown = myDayOpen && !libraryScreen;
  const [backupModal, setBackupModal] = useState<BackupModalState>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [emojiPicker, setEmojiPicker] = useState<{
    open: boolean;
    mode: 'insert' | 'icon';
    initialTab: 'icons' | 'static' | 'animated';
    targetNoteId?: string;
    targetFolderId?: string;
  }>({ open: false, mode: 'insert', initialTab: 'icons' });
  const [gifPickerOpen, setGifPickerOpen] = useState(false);
  const [mediaModalKind, setMediaModalKind] = useState<MediaModalKind | null>(null);
  const [pinModal, setPinModal] = useState<{ noteId: string; mode: PinModalMode } | null>(null);
  const [pageQuickMenu, setPageQuickMenu] = useState<PageQuickMenuState | null>(null);
  const [pageSettingsAnchor, setPageSettingsAnchor] = useState<PageSettingsAnchor | null>(null);
  const [pageCreateTarget, setPageCreateTarget] = useState<PageCreateTarget | null>(null);
  const [pageCreateTab, setPageCreateTab] = useState<'types' | 'templates'>('types');
  const [findBar, setFindBar] = useState<{ open: boolean; replace: boolean }>({
    open: false,
    replace: false,
  });
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyTargetId, setHistoryTargetId] = useState<string | null>(null);
  const [desktopSyncOpen, setDesktopSyncOpen] = useState(false);
  const [appSettingsOpen, setAppSettingsOpen] = useState(false);
  const [graphOpen, setGraphOpen] = useState(false);
  const [workspaceSearchOpen, setWorkspaceSearchOpen] = useState(false);
  const [reviewerOpen, setReviewerOpen] = useState(false);
  const [imageStudioTarget, setImageStudioTarget] = useState<ImageStudioTarget | null>(null);
  const [secondaryNoteId, setSecondaryNoteId] = useState<string | null>(null);
  const [secondaryPaneMode, setSecondaryPaneMode] = useState<'read' | 'edit'>('read');
  const [studyRecallMode, setStudyRecallMode] = useState(false);
  const [studyPdfTarget, setStudyPdfTarget] = useState<StudyPdfTarget | null>(null);
  const studyPdfPickerRef = useRef<HTMLInputElement>(null);
  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [navHistory, setNavHistory] = useState<PlaceHistory>(NO_HISTORY);
  const isNavJumpRef = useRef(false);
  const drainingCapturesRef = useRef(false);
  const prevActiveTabIdRef = useRef<string | null>(null);
  const noteFallbackHistoryRef = useRef<{
    noteId: string | null;
    past: { title: string; content: string }[];
    future: { title: string; content: string }[];
  }>({ noteId: null, past: [], future: [] });
  const [mirrorConnected, setMirrorConnected] = useState(false);
  const [vaultFailed, setVaultFailed] = useState(hasVaultFailure);
  const [mirrorWarning, setMirrorWarning] = useState('');
  useEffect(() => {
    const refresh = () => setVaultFailed(hasVaultFailure());
    refresh();
    window.addEventListener('pore:vault-status', refresh);
    return () => window.removeEventListener('pore:vault-status', refresh);
  }, []);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [lastSyncCount, setLastSyncCount] = useState<number | null>(null);
  const [proactiveMounted, setProactiveMounted] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setProactiveMounted(true), 120);
    return () => window.clearTimeout(timer);
  }, []);

  const [lazyLoaded, setLazyLoaded] = useState({
    emoji: false,
    gif: false,
    media: false,
    backup: false,
    history: false,
    desktop: false,
    settings: false,
    palette: false,
    pageSettings: false,
    graph: false,
    imageStudio: false,
    workspaceSearch: false,
    reviewer: false,
    pageType: false,
    pin: false,
  });

  const [sidebarCreatePrompt, setSidebarCreatePrompt] = useState<{
    kind: 'folder' | 'category';
    token: number;
  } | null>(null);
  const [pinToastNoteId, setPinToastNoteId] = useState<string | null>(null);
  const [lastArchived, setLastArchived] = useState<
    | { kind: 'note'; ids: string[]; message: string }
    | { kind: 'folder'; id: string; message: string }
    | null
  >(null);
  const [isTyping, setIsTyping] = useState(false);
  const [focusTitleToken, setFocusTitleToken] = useState(0);
  const [feedbackToast, setFeedbackToast] = useState<string | null>(null);
  const [isMobileScreen, setIsMobileScreen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 767 : false,
  );
  /**
   * Full-page destinations (Meu Dia, the Estante, Gallery, Files and the
   * calendar page) take the whole stage on desktop: the side panel steps
   * aside while one shows, without touching the saved open/closed preference.
   * Asking for the panel there (a rail view, Ctrl+\) "peeks" it for that one
   * screen; going to another screen hides it again.
   */
  const fullScreenKey = myDayOpen
    ? `screen:${libraryScreen ?? 'myday'}`
    : activeNote && getNotePageType(activeNote) === 'calendar'
      ? `calendar:${activeNote.id}`
      : null;
  const [panelPeekKey, setPanelPeekKey] = useState<string | null>(null);
  const panelPeeking = fullScreenKey !== null && panelPeekKey === fullScreenKey;
  const panelAutoHidden = !isMobileScreen && fullScreenKey !== null && !panelPeeking;

  const typingTimerRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const archiveTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const projectInputRef = useRef<HTMLInputElement>(null);
  const projectImportParentRef = useRef<string | null | undefined>(undefined);
  const lastActivityRef = useRef<number>(Date.now());
  const editorHandleRef = useRef<EditorCommandHandle>(null);
  const stageWrapRef = useRef<HTMLDivElement>(null);
  const appStageRef = useRef<HTMLDivElement>(null);
  /** Set by history back/forward so the next page slides in from that side. */
  const stageNavDirRef = useRef<{ dir: 'back' | 'forward'; at: number } | null>(null);
  const didInitStartupRef = useRef(false);

  const handleThemeToggle = useCallback(
    (origin?: { x: number; y: number }) => {
      runThemeTransition(toggleTheme, origin);
    },
    [toggleTheme],
  );

  const handleChangeThemePreference = useCallback(
    (
      nextPref: typeof prefs.themePreference,
      origin?: { x: number; y: number },
    ) => {
      runThemeTransition(() => {
        updatePrefs({ themePreference: nextPref });
      }, origin);
    },
    [prefs, updatePrefs],
  );

  const handleChangeSurfaceTone = useCallback(
    (nextTone: SurfaceTone, origin?: { x: number; y: number }) => {
      runThemeTransition(() => {
        updatePrefs({ surfaceTone: nextTone });
      }, origin);
    },
    [updatePrefs],
  );

  useEffect(() => {
    if (didInitStartupRef.current) return;
    didInitStartupRef.current = true;
    if (typeof window !== 'undefined' && window.innerWidth <= 767 && activeNotes.length > 0) {
      setSidebarOpen(false);
    }
    if (prefs.startupView === 'myday') {
      setMyDayOpen(true);
    } else if (prefs.startupView === 'new' && !readOnly) {
      const existingEmpty = activeNotes.find(
        (n) => !n.title.trim() && !n.content.trim() && getNotePageType(n) === 'note',
      );
      if (existingEmpty) {
        setActiveNoteId(existingEmpty.id);
      } else {
        createNewNote({ pageType: 'note', title: '', content: '' });
      }
    }
  }, [activeNotes, createNewNote, prefs.startupView, readOnly, setActiveNoteId]);

  /** A book open on a phone: the page takes the whole screen, and brings its own bars. */
  const bookReading =
    isMobileScreen &&
    !myDayOpen &&
    !activeFolderId &&
    Boolean(activeNote) &&
    getNotePageType(activeNote!) === 'book' &&
    activeNote!.lock === undefined &&
    /"src"\s*:\s*"media:/.test(activeNote!.content);

  useEdgeSwipe({
    // Swiping from the left turns the page of a book.
    enabled: !focusMode && isMobileScreen && !bookReading,
    // The Android app leaves the left edge to the system back gesture.
    openFromEdge: !isNativeAndroid(),
    sidebarOpen: prefs.sidebarOpen,
    onOpenSidebar: () => setSidebarOpen(true),
    onCloseSidebar: () => setSidebarOpen(false),
  });

  useEffect(() => {
    if (emojiPicker.open) setLazyLoaded((p) => (p.emoji ? p : { ...p, emoji: true }));
  }, [emojiPicker.open]);
  useEffect(() => {
    if (gifPickerOpen) setLazyLoaded((p) => (p.gif ? p : { ...p, gif: true }));
  }, [gifPickerOpen]);
  useEffect(() => {
    if (mediaModalKind) setLazyLoaded((p) => (p.media ? p : { ...p, media: true }));
  }, [mediaModalKind]);
  useEffect(() => {
    if (backupModal) setLazyLoaded((p) => (p.backup ? p : { ...p, backup: true }));
  }, [backupModal]);
  useEffect(() => {
    if (historyOpen) setLazyLoaded((p) => (p.history ? p : { ...p, history: true }));
  }, [historyOpen]);
  useEffect(() => {
    if (desktopSyncOpen) setLazyLoaded((p) => (p.desktop ? p : { ...p, desktop: true }));
  }, [desktopSyncOpen]);
  useEffect(() => {
    if (appSettingsOpen) setLazyLoaded((p) => (p.settings ? p : { ...p, settings: true }));
  }, [appSettingsOpen]);
  useEffect(() => {
    if (paletteOpen) setLazyLoaded((p) => (p.palette ? p : { ...p, palette: true }));
  }, [paletteOpen]);
  useEffect(() => {
    if (pageSettingsAnchor) setLazyLoaded((p) => (p.pageSettings ? p : { ...p, pageSettings: true }));
  }, [pageSettingsAnchor]);
  useEffect(() => {
    if (graphOpen) setLazyLoaded((p) => (p.graph ? p : { ...p, graph: true }));
  }, [graphOpen]);
  useEffect(() => {
    if (imageStudioTarget) {
      setLazyLoaded((p) => (p.imageStudio ? p : { ...p, imageStudio: true }));
    }
  }, [imageStudioTarget]);
  useEffect(() => {
    if (workspaceSearchOpen) {
      setLazyLoaded((p) => (p.workspaceSearch ? p : { ...p, workspaceSearch: true }));
    }
  }, [workspaceSearchOpen]);
  useEffect(() => {
    if (reviewerOpen) {
      setLazyLoaded((p) => (p.reviewer ? p : { ...p, reviewer: true }));
    }
  }, [reviewerOpen]);
  useEffect(() => {
    if (pageCreateTarget !== null) {
      setLazyLoaded((p) => (p.pageType ? p : { ...p, pageType: true }));
    }
  }, [pageCreateTarget]);
  useEffect(() => {
    if (pinModal !== null) {
      setLazyLoaded((p) => (p.pin ? p : { ...p, pin: true }));
    }
  }, [pinModal]);

  const refreshMirrorConnection = useCallback(async () => {
    const info = await getSavedMirrorDirectory();
    setMirrorConnected(Boolean(info.handle && info.permission === 'granted'));
    if (!info.handle) setMirrorWarning('');
  }, []);

  useEffect(() => {
    void refreshMirrorConnection();
  }, [refreshMirrorConnection]);

  const handleSyncDirectoryNow = useCallback(async () => {
    const snap = await getBackupSnapshot();
    const res = await syncWorkspaceToDirectory({
      notes: snap.notes,
      structure: snap.structure,
      prefs,
    });
    setMirrorWarning(!res.ok ? 'Falha ao espelhar na pasta' : res.preserved ? 'Arquivos externos preservados' : '');
    if (res.ok) {
      setLastSyncedAt(res.syncedAt);
      setLastSyncCount(res.writtenCount);
    }
    return res;
  }, [getBackupSnapshot, prefs]);

  useEffect(() => {
    if (readOnly || !mirrorConnected) return;
    const timer = window.setTimeout(() => {
      void handleSyncDirectoryNow().catch(() => setMirrorWarning('Falha ao espelhar na pasta'));
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [readOnly, mirrorConnected, notes, folders, categories, prefs, handleSyncDirectoryNow]);

  // Keep the managed desktop server aware of the active window lifecycle
  useEffect(() => {
    if (!isManagedDesktopServerSession()) return;
    const ping = () => {
      void fetch('/__pore_heartbeat', {
        method: 'POST',
        headers: { 'X-Pore-Client': '1' },
        keepalive: true,
      }).catch(() => {});
    };
    ping();
    const timer = window.setInterval(ping, 10_000);
    const handleBye = () => {
      try {
        navigator.sendBeacon?.('/__pore_bye');
      } catch {
        // Ignore beacon errors
      }
    };
    window.addEventListener('pagehide', handleBye);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pagehide', handleBye);
    };
  }, []);

  useEffect(() => {
    const handleResize = () => {
      setIsMobileScreen(window.innerWidth <= 767);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const resolvedSpellLang =
    prefs.spellLang === 'auto'
      ? typeof navigator !== 'undefined' && navigator.language
        ? navigator.language
        : 'pt-BR'
      : prefs.spellLang;

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = resolvedSpellLang;
    }
  }, [resolvedSpellLang]);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current !== null) window.clearTimeout(typingTimerRef.current);
      if (feedbackTimerRef.current !== null) window.clearTimeout(feedbackTimerRef.current);
      if (archiveTimerRef.current !== null) window.clearTimeout(archiveTimerRef.current);
    };
  }, []);

  const dismissArchived = useCallback(() => {
    if (archiveTimerRef.current !== null) {
      window.clearTimeout(archiveTimerRef.current);
      archiveTimerRef.current = null;
    }
    setLastArchived(null);
  }, []);

  /** The pages as they are now, for work that spans several steps. */
  const notesRef = useRef(activeNotes);
  notesRef.current = activeNotes;

  const showFeedback = useCallback((message: string, durationMs = 2600) => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    dismissArchived();
    setPinToastNoteId(null);
    setFeedbackToast(message);
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedbackToast(null);
      feedbackTimerRef.current = null;
    }, durationMs);
  }, [dismissArchived]);

  // Drain pending quick captures queued by the desktop server (tray / --capture hotkey)
  useEffect(() => {
    if (readOnly) return;
    let disposed = false;

    const pullCaptures = async () => {
      if (drainingCapturesRef.current || disposed) return;
      drainingCapturesRef.current = true;
      try {
        const items = await drainQuickCaptures();
        if (disposed || items.length === 0) return;
        let importedCount = 0;
        for (const item of items) {
          const rawTitle = (item.title ?? '').trim();
          const rawContent = (item.content ?? '').trim();
          if (!rawTitle && !rawContent) continue;
          const title =
            rawTitle ||
            `Captura rápida · ${new Date(item.createdAt || Date.now()).toLocaleTimeString('pt-BR', {
              hour: '2-digit',
              minute: '2-digit',
            })}`;
          createNewNote({
            pageType: 'note',
            title,
            icon: ':icon:bolt:',
            content: rawContent,
          }, item.id);
          importedCount += 1;
        }
        if (importedCount > 0) {
          recordActivity({
            category: 'workspace',
            action: `${importedCount} captura(s) rápida(s) importada(s)`,
          });
          showFeedback(
            importedCount === 1
              ? '1 captura rápida importada'
              : `${importedCount} capturas rápidas importadas`,
          );
        }
      } finally {
        drainingCapturesRef.current = false;
      }
    };

    void pullCaptures();
    const handleFocus = () => {
      void pullCaptures();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void pullCaptures();
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      disposed = true;
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [createNewNote, readOnly, showFeedback]);

  const queueArchiveToast = useCallback(
    (payload: { kind: 'note'; ids: string[]; message: string } | { kind: 'folder'; id: string; message: string }) => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
      if (archiveTimerRef.current !== null) {
        window.clearTimeout(archiveTimerRef.current);
      }
      dismissDeleted();
      setPinToastNoteId(null);
      setFeedbackToast(null);
      setLastArchived(payload);
      archiveTimerRef.current = window.setTimeout(() => {
        setLastArchived(null);
        archiveTimerRef.current = null;
      }, 6000);
    },
    [dismissDeleted],
  );

  const handleArchiveNoteWithUndo = useCallback(
    (id: string) => {
      const target = notes.find((n) => n.id === id);
      const ids = archiveNote(id);
      if (ids.length === 0) return;
      const title = target?.title.trim() || 'Sem título';
      recordActivity({
        category: 'note',
        action: 'Página arquivada',
        noteId: id,
        noteTitle: target ? getSafeActivityNoteLabel(target, unlockedIds) : 'Sem título',
      });
      queueArchiveToast({
        kind: 'note',
        ids: [id],
        message: `Nota "${title}" arquivada`,
      });
    },
    [archiveNote, notes, queueArchiveToast, unlockedIds],
  );

  const handleArchiveNotesBatchWithUndo = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const archivedIds = archiveNotesBatch(ids);
      if (archivedIds.length === 0) return;
      queueArchiveToast({
        kind: 'note',
        ids,
        message:
          ids.length === 1
            ? 'Página arquivada'
            : `${ids.length} páginas arquivadas`,
      });
    },
    [archiveNotesBatch, queueArchiveToast],
  );

  const handleArchiveFolderWithUndo = useCallback(
    (id: string) => {
      const target = folders.find((f) => f.id === id);
      if (!target) return;
      archiveWorkspaceFolder(id);
      if (activeFolderId === id) {
        const parentIsActive = Boolean(
          target.parentId && activeFolders.some((f) => f.id === target.parentId),
        );
        setActiveFolderId(parentIsActive ? target.parentId : null);
      }
      queueArchiveToast({
        kind: 'folder',
        id,
        message: `Pasta "${target.name}" arquivada`,
      });
    },
    [activeFolderId, activeFolders, archiveWorkspaceFolder, folders, queueArchiveToast],
  );

  const handleUnarchiveNote = useCallback(
    (id: string) => {
      unarchiveNote(id);
      setActiveFolderId(null);
      showFeedback('Página restaurada');
    },
    [showFeedback, unarchiveNote],
  );

  const handleUnarchiveFolder = useCallback(
    (id: string) => {
      unarchiveWorkspaceFolder(id);
      showFeedback('Pasta restaurada');
    },
    [showFeedback, unarchiveWorkspaceFolder],
  );

  const undoArchive = useCallback(() => {
    if (!lastArchived) return;
    if (lastArchived.kind === 'folder') {
      unarchiveWorkspaceFolder(lastArchived.id);
    } else {
      for (const id of lastArchived.ids) {
        unarchiveNote(id);
      }
    }
    dismissArchived();
  }, [dismissArchived, lastArchived, unarchiveNote, unarchiveWorkspaceFolder]);

  const handleLockNoteWithFeedback = useCallback(
    (id: string) => {
      void lockNote(id).then((count) => {
        showFeedback(
          count > 1
            ? 'Página e subpáginas bloqueadas com PIN'
            : 'Página bloqueada com PIN',
        );
      });
    },
    [lockNote, showFeedback],
  );

  const handleTypingActivity = useCallback(() => {
    setIsTyping(true);
    if (typingTimerRef.current !== null) {
      window.clearTimeout(typingTimerRef.current);
    }
    typingTimerRef.current = window.setTimeout(() => {
      setIsTyping(false);
      typingTimerRef.current = null;
    }, 2200);
  }, []);

  const handleToggleTypingAnimation = useCallback(() => {
    const nextEnabled = !prefs.typingAnimation;
    toggleTypingAnimation();
    showFeedback(
      nextEnabled
        ? 'Animação de digitação ativada'
        : 'Animação de digitação desativada',
    );
  }, [prefs.typingAnimation, showFeedback, toggleTypingAnimation]);

  const handleToggleKeySound = useCallback(() => {
    showFeedback(prefs.keySound ? 'Som das teclas desligado' : 'Som das teclas ligado');
    toggleKeySound();
  }, [prefs.keySound, showFeedback, toggleKeySound]);

  const handleMouseMoveWorkspace = useCallback(() => {
    if (!isTyping) return;
    setIsTyping(false);
    if (typingTimerRef.current !== null) {
      window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
  }, [isTyping]);

  const unlockedProtectedCount = useMemo(
    () => notes.filter((n) => Boolean(n.lock) && unlockedIds.has(n.id)).length,
    [notes, unlockedIds],
  );

  // Recompute "today"-based counts when the date rolls over, not only on edits.
  const todayIso = useTodayIso();
  const myDayPendingCount = useMemo(
    () => countMyDayPendingItems(activeNotes, unlockedIds),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- todayIso re-runs the count at midnight
    [activeNotes, unlockedIds, todayIso],
  );

  const handleOpenMyDay = useCallback(() => {
    setActiveFolderId(null);
    setLibraryScreen(null);
    setMyDayOpen(true);
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  }, [setSidebarOpen]);

  const handleOpenLibrary = useCallback(
    (screen: 'books' | 'gallery' | 'files') => {
      setActiveFolderId(null);
      setLibraryScreen(screen);
      setMyDayOpen(true);
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setSidebarOpen(false);
      }
    },
    [setSidebarOpen],
  );

  const handleImportEpubFiles = useCallback(
    async (files: File[], stay = false) => {
      if (readOnly || files.length === 0) return;
      const valid = files.filter(
        (f) => /\.epub$/i.test(f.name) || f.type === 'application/epub+zip',
      );
      if (valid.length === 0) {
        showFeedback('Escolha arquivos .epub válidos');
        return;
      }
      const { getEpubFileBytes, openEpub } = await import('./lib/epub');
      let importedCount = 0;
      for (const file of valid) {
        try {
          const noteId = crypto.randomUUID();
          const opened = await openEpub(file);
          const saved = await saveMediaFile(
            new Blob([file], { type: 'application/epub+zip' }),
            file.name,
            noteId,
          );
          let coverSrc = '';
          if (opened.coverPath) {
            const bytes = getEpubFileBytes(opened, opened.coverPath);
            const type = opened.mediaTypes.get(opened.coverPath) ?? 'image/jpeg';
            if (bytes) {
              const cover = await saveMediaFile(
                new Blob([bytes as BlobPart], { type }),
                `capa-${file.name.replace(/\.epub$/i, '')}`,
                noteId,
              );
              coverSrc = `media:${cover.id}`;
            }
          }
          const title = opened.title || file.name.replace(/\.epub$/i, '') || 'Livro';
          const content = JSON.stringify({
            ...createDefaultBookData(),
            src: `media:${saved.id}`,
            fileName: file.name,
            fileSize: file.size,
            coverSrc,
            title,
            author: opened.author,
            language: opened.language,
            spineWeights: opened.spine.map((s) => s.size),
          });
          createNewNote(
            {
              pageType: 'book',
              title,
              content,
            },
            noteId,
          );
          importedCount += 1;
        } catch (err) {
          showFeedback(
            err instanceof Error
              ? err.message
              : `Não foi possível abrir ${file.name}.`,
          );
        }
      }
      if (stay) setActiveNoteId(activeNoteId);
      if (importedCount === 1 && stay) {
        showFeedback('Livro adicionado à estante');
      } else if (importedCount === 1) {
        setActiveFolderId(null);
        setLibraryScreen(null);
        setMyDayOpen(false);
        if (typeof window !== 'undefined' && window.innerWidth < 768) {
          setSidebarOpen(false);
        }
      } else if (importedCount > 1) {
        showFeedback(`${importedCount} livros importados para a estante`);
      }
    },
    [activeNoteId, createNewNote, readOnly, setActiveNoteId, setSidebarOpen, showFeedback],
  );

  /**
   * Files added from the gallery or from the files screen. They have to live on
   * a page (that is how pore. knows they are in use), so they go to one page a
   * day; books go to the shelf.
   */
  const handleAddFiles = useCallback(
    async (files: File[]) => {
      if (readOnly || files.length === 0) return;
      const isBook = (f: File) => /\.epub$/i.test(f.name) || f.type === 'application/epub+zip';
      const books = files.filter(isBook);
      const rest = files.filter((f) => !isBook(f));
      if (books.length > 0) await handleImportEpubFiles(books, true);
      if (rest.length === 0) return;

      const title = dayPageTitle(rest.every((f) => f.type.startsWith('image/')) ? 'images' : 'files');
      const existing = findDayPage(notesRef.current, title);
      const noteId = existing?.id ?? crypto.randomUUID();
      const blocks: EditorBlock[] = [];
      const refused: string[] = [];
      for (const file of rest) {
        const block = await fileToEditorBlock(file, noteId).catch(() => null);
        if (block) blocks.push(block);
        else refused.push(file.name);
      }
      if (blocks.length > 0) {
        const added = serializeBlocksToContent(blocks);
        // Read again: the page may have been written to while the files were being saved.
        const page = findDayPage(notesRef.current, title);
        if (page) updateNote(page.id, { content: `${page.content.trimEnd()}\n\n${added}`.trimStart() });
        else {
          createNewNote({ pageType: 'note', title, content: added }, noteId);
          // A new page becomes the open one; nobody asked to leave theirs.
          setActiveNoteId(activeNoteId);
        }
      }
      const done =
        blocks.length === 0
          ? ''
          : `${blocks.length === 1 ? 'Adicionado' : `${blocks.length} adicionados`} em “${title}”`;
      const failed =
        refused.length === 0
          ? ''
          : refused.length === 1
            ? `${refused[0]} não entrou: não foi possível salvar`
            : `${refused.length} não entraram: não foi possível salvar`;
      showFeedback([done, failed].filter(Boolean).join('. '), failed ? 5200 : 3200);
    },
    [activeNoteId, createNewNote, handleImportEpubFiles, readOnly, setActiveNoteId, showFeedback, updateNote],
  );

  // A file dropped where nothing takes it would replace the whole app with the file.
  useEffect(() => {
    const guard = (e: globalThis.DragEvent) => {
      if (e.defaultPrevented || !e.dataTransfer?.types.includes('Files')) return;
      if (e.target instanceof Element && e.target.closest('input[type="file"]')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'none';
    };
    window.addEventListener('dragover', guard);
    window.addEventListener('drop', guard);
    return () => {
      window.removeEventListener('dragover', guard);
      window.removeEventListener('drop', guard);
    };
  }, []);

  const handleCreateBookFromMeta = useCallback(
    (meta: BookMetaDraft) => {
      if (readOnly) return;
      const title = meta.title.trim() || 'Novo livro';
      const content = JSON.stringify({
        ...createDefaultBookData(),
        coverSrc: meta.coverSrc,
        title,
        author: meta.author.trim(),
        publishedYear: meta.publishedYear.trim(),
        publisher: meta.publisher.trim(),
        isbn: meta.isbn.trim(),
        description: meta.description.trim(),
      });
      createNewNote({
        pageType: 'book',
        title,
        content,
      });
      setActiveFolderId(null);
      setLibraryScreen(null);
      setMyDayOpen(false);
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setSidebarOpen(false);
      }
    },
    [createNewNote, readOnly, setSidebarOpen],
  );

  const handleUpdateBookMeta = useCallback(
    (noteId: string, meta: BookMetaDraft) => {
      if (readOnly) return;
      const target = notes.find((n) => n.id === noteId);
      if (!target) return;
      const prev = parseBookData(target.content);
      const nextTitle = meta.title.trim() || prev.title || target.title;
      const nextData = {
        ...prev,
        coverSrc: meta.coverSrc,
        title: nextTitle,
        author: meta.author.trim(),
        publishedYear: meta.publishedYear.trim(),
        publisher: meta.publisher.trim(),
        isbn: meta.isbn.trim(),
        description: meta.description.trim(),
      };
      const curNoteTitle = target.title.trim();
      const shouldSyncNoteTitle =
        !curNoteTitle || curNoteTitle === 'Livro' || curNoteTitle === prev.title;
      updateNote(noteId, {
        content: JSON.stringify(nextData),
        ...(shouldSyncNoteTitle && nextTitle ? { title: nextTitle } : {}),
      });
    },
    [notes, readOnly, updateNote],
  );

  const handleLockAllWithFeedback = useCallback(() => {
    void lockAllNotes().then(() => {
      showFeedback('Todas as páginas protegidas foram bloqueadas');
    });
  }, [lockAllNotes, showFeedback]);

  const [daysSinceBackup, setDaysSinceBackup] = useState(() => getDaysSinceBackup());

  useEffect(() => {
    // The app may stay open for days; re-check hourly so the reminder shows up without a reload.
    const timer = window.setInterval(() => setDaysSinceBackup(getDaysSinceBackup()), HOUR_MS);
    return () => window.clearInterval(timer);
  }, []);

  const handleExportBackup = useCallback(() => {
    setBackupModal({ kind: 'export' });
  }, []);

  const handleRunExportBackup = useCallback(
    async (options: { includeMedia: boolean; password?: string }) => {
      const { createBackupBlob } = await import('./lib/backupArchive');
      const snap = await getBackupSnapshot();
      const { blob, filename, mediaCount } = await createBackupBlob({
        notes: snap.notes,
        structure: snap.structure,
        prefs,
        includeMedia: options.includeMedia,
        password: options.password,
      });
      const ok = await downloadBlob(blob, filename);
      if (!ok) {
        throw new Error('Não foi possível salvar o backup no dispositivo.');
      }

      showFeedback(`Download solicitado (${mediaCount} mídias)`);
    },
    [getBackupSnapshot, prefs, showFeedback],
  );

  const applyParsedProject = useCallback(
    async (
      parsed: Awaited<ReturnType<(typeof import('./lib/projectArchive'))['inspectProjectFile']>>,
      targetParentFolderId?: string | null,
    ): Promise<boolean> => {
      if (readOnly || !parsed) return false;
      const { planProjectImport } = await import('./lib/projectArchive');
      const plan = planProjectImport(parsed, folders, {
        ...(targetParentFolderId !== undefined ? { targetParentFolderId } : {}),
      });
      const result = await importProjectPlan(plan);
      if (!result) return false;
      setMyDayOpen(false);
      setActiveFolderId(result.firstNoteId ? null : result.rootFolderId);
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setSidebarOpen(false);
      }
      const location = result.areaName
        ? `${result.areaName} › ${result.rootFolderName}`
        : result.rootFolderName;
      const pagePart =
        result.noteCount === 1 ? '1 página' : `${result.noteCount} páginas`;
      const mediaPart =
        result.mediaCount > 0
          ? ` · ${result.mediaCount} ${result.mediaCount === 1 ? 'mídia' : 'mídias'}`
          : '';
      showFeedback(`Projeto "${location}" importado (${pagePart}${mediaPart})`, 3400);
      return true;
    },
    [folders, importProjectPlan, readOnly, setSidebarOpen, showFeedback],
  );

  const handleTriggerImportProject = useCallback(
    (targetParentFolderId?: string | null) => {
      if (readOnly) return;
      projectImportParentRef.current = targetParentFolderId;
      projectInputRef.current?.click();
    },
    [readOnly],
  );

  const handleProjectFileChange = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      const targetParentFolderId = projectImportParentRef.current;
      projectImportParentRef.current = undefined;
      if (!file) return;
      try {
        const { inspectProjectFile } = await import('./lib/projectArchive');
        const parsed = await inspectProjectFile(file);
        if (!parsed) {
          showFeedback('Arquivo de projeto inválido');
          return;
        }
        await applyParsedProject(parsed, targetParentFolderId);
      } catch (err) {
        showFeedback(err instanceof Error ? err.message : 'Falha ao importar projeto');
      }
    },
    [applyParsedProject, showFeedback],
  );

  const handleExportProject = useCallback(
    async (folderId: string) => {
      try {
        const snapshot = await getBackupSnapshot();
        const target = snapshot.structure.folders.find((f) => f.id === folderId && !f.archived);
        if (!target) {
          showFeedback('Projeto não encontrado');
          return;
        }
        const { createProjectArchiveBlob } = await import('./lib/projectArchive');
        const { blob, filename, noteCount, mediaCount } = await createProjectArchiveBlob({
          rootFolderId: folderId,
          folders: snapshot.structure.folders,
          categories: snapshot.structure.categories,
          notes: snapshot.notes,
        });
        const ok = await downloadBlob(blob, filename);
        if (!ok) {
          showFeedback('Não foi possível salvar o projeto');
          return;
        }
        const pagePart = noteCount === 1 ? '1 página' : `${noteCount} páginas`;
        const mediaPart =
          mediaCount > 0
            ? ` · ${mediaCount} ${mediaCount === 1 ? 'mídia' : 'mídias'}`
            : '';
        showFeedback(`Projeto "${target.name}" exportado (${pagePart}${mediaPart})`, 3200);
      } catch (err) {
        showFeedback(err instanceof Error ? err.message : 'Falha ao exportar projeto');
      }
    },
    [getBackupSnapshot, showFeedback],
  );

  const handleTriggerImportBackup = useCallback(() => {
    if (readOnly) return;
    backupInputRef.current?.click();
  }, [readOnly]);

  const handleBackupFileChange = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const { inspectBackupFile } = await import('./lib/backupArchive');
        const res = await inspectBackupFile(file);
        if (res.kind === 'invalid') {
          const { inspectProjectFile } = await import('./lib/projectArchive');
          const project = await inspectProjectFile(file);
          if (project) {
            await applyParsedProject(project);
            return;
          }
          showFeedback('Arquivo de backup inválido');
          return;
        }
        if (res.kind === 'encrypted') {
          setBackupModal({ kind: 'decrypt', buffer: res.buffer, filename: file.name });
          return;
        }
        setBackupModal({ kind: 'confirm', parsed: res.parsed });
      } catch {
        showFeedback('Falha ao ler arquivo de backup');
      }
    },
    [applyParsedProject, showFeedback],
  );

  const confirmRestoreBackup = useCallback(
    async (parsed: RestorableBackup) => {
      if (readOnly) return;
      await restoreWorkspaceBackup(parsed);
      if (parsed.study) {
        writeStudySyncData(mergeStudySyncData(readStudySyncData(), parsed.study), 'data');
      }
      if (parsed.readerPrefs) {
        saveReaderPrefs(parsed.readerPrefs);
      }
      applyPrefs({ ...parsed.prefs, onlineGrammar: false });
      setActiveFolderId(null);
      setMyDayOpen(false);
      setBackupModal(null);
      showFeedback('Backup restaurado com sucesso');
    },
    [applyPrefs, readOnly, restoreWorkspaceBackup, showFeedback],
  );

  // Live sync in read-only second tab
  useEffect(() => {
    if (!readOnly) return;
    return onWorkspaceUpdated(() => {
      void reloadReadOnlyRecords().then((ok) => {
        if (ok) reloadFromStorage();
      });
    });
  }, [readOnly, reloadFromStorage]);

  // Lock protected notes immediately when tab is hidden if user enabled `lockOnHide`
  useEffect(() => {
    if (!prefs.lockOnHide || unlockedProtectedCount === 0) return;
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        void lockAllNotes();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [lockAllNotes, prefs.lockOnHide, unlockedProtectedCount]);

  const handleInstallPwa = useCallback(() => {
    void promptInstall().then((accepted) => {
      if (accepted) {
        showFeedback('pore. instalado como aplicativo');
      }
    });
  }, [promptInstall, showFeedback]);

  // PIN auto-lock after configurable inactivity period
  useEffect(() => {
    if (prefs.autoLockMinutes <= 0 || unlockedProtectedCount === 0) return;
    lastActivityRef.current = Date.now();

    const bumpActivity = () => {
      lastActivityRef.current = Date.now();
    };
    const timeoutMs = prefs.autoLockMinutes * 60_000;
    const intervalId = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current >= timeoutMs) {
        void lockAllNotes().then(() => {
          showFeedback('Páginas protegidas bloqueadas por inatividade');
        });
      }
    }, 15_000);

    window.addEventListener('mousemove', bumpActivity, { passive: true });
    window.addEventListener('keydown', bumpActivity);
    window.addEventListener('mousedown', bumpActivity);
    window.addEventListener('touchstart', bumpActivity, { passive: true });

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('mousemove', bumpActivity);
      window.removeEventListener('keydown', bumpActivity);
      window.removeEventListener('mousedown', bumpActivity);
      window.removeEventListener('touchstart', bumpActivity);
    };
  }, [lockAllNotes, prefs.autoLockMinutes, showFeedback, unlockedProtectedCount]);

  const handleCreatePageOfType = useCallback(
    (
      pageType: PageType = 'note',
      folderId: string | null = null,
      categoryId: string | null = null,
    ) => {
      const meta = getPageTypeMeta(pageType);
      createNewNote({
        pageType,
        title: pageType === 'note' ? '' : meta.defaultTitle,
        content: createDefaultPageContent(pageType),
        folderId,
        categoryId,
      });
      setActiveFolderId(null);
      setMyDayOpen(false);
      setFocusTitleToken((prev) => prev + 1);
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setSidebarOpen(false);
      }
    },
    [createNewNote, prefs.viewMode, setViewMode, setSidebarOpen],
  );

  const handleCreateNote = useCallback(() => {
    handleCreatePageOfType('note');
  }, [handleCreatePageOfType]);

  const handleCreateLinkedNote = useCallback(
    (title: string) => {
      const clean = title.trim() || 'Sem título';
      const created = createNewNote({
        title: clean,
        pageType: 'note',
        content: '',
      });
      setActiveFolderId(null);
      setMyDayOpen(false);
      recordActivity({
        category: 'note',
        action: 'Página vinculada criada',
        noteTitle: clean,
      });
      showFeedback(`Página "${clean}" criada`);
      return created?.id;
    },
    [createNewNote, prefs.viewMode, setViewMode, showFeedback],
  );

  const handleCreateSubpageOfType = useCallback(
    (parentId: string, pageType: PageType = 'note') => {
      const meta = getPageTypeMeta(pageType);
      createSubpage(parentId, {
        linkInParent: true,
        pageType,
        title: pageType === 'note' ? '' : meta.defaultTitle,
      });
      setActiveFolderId(null);
      setMyDayOpen(false);
      setFocusTitleToken((prev) => prev + 1);
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setSidebarOpen(false);
      }
    },
    [createSubpage, prefs.viewMode, setSidebarOpen, setViewMode],
  );

  const handleCreateFromTemplate = useCallback(
    (
      template: NoteTemplate,
      folderId: string | null = null,
      categoryId: string | null = null,
      parentId: string | null = null,
    ) => {
      if (parentId) {
        const sub = createSubpage(parentId, {
          linkInParent: true,
          pageType: 'note',
          title: template.defaultTitle,
        });
        if (sub) {
          updateNote(sub.id, { content: template.content, icon: template.icon });
        }
      } else {
        createNewNote({
          pageType: 'note',
          title: template.defaultTitle,
          content: template.content,
          icon: template.icon,
          folderId,
          categoryId,
        });
      }
      setActiveFolderId(null);
      setMyDayOpen(false);
      showFeedback(`Template "${template.label}" criado`);
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setSidebarOpen(false);
      }
    },
    [createNewNote, createSubpage, prefs.viewMode, setSidebarOpen, setViewMode, showFeedback, updateNote],
  );

  const handleCreateSampleNotebook = useCallback(
    (notebook: SampleNotebook) => {
      const bundle = notebook.build();
      const plan = addSampleNotebook(bundle);
      if (!plan) return;
      const where = `${bundle.area.name} › ${bundle.folder.name}`;
      setMyDayOpen(false);
      if (plan.kind === 'exists') {
        // One copy per subject: show the one already there.
        setActiveFolderId(plan.folderId);
        showFeedback(`O caderno já existe em ${where}`);
      } else {
        setActiveFolderId(null);
        showFeedback(`Caderno criado em ${where}`);
      }
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setSidebarOpen(false);
      }
    },
    [addSampleNotebook, prefs.viewMode, setSidebarOpen, setViewMode, showFeedback],
  );

  const handleCreateSubpage = useCallback(
    (parentId?: string) => {
      const targetParentId = parentId ?? activeNote?.id;
      if (!targetParentId) {
        handleCreateNote();
        return;
      }
      setPageCreateTab('types');
      setPageCreateTarget({ kind: 'subpage', parentId: targetParentId });
    },
    [activeNote?.id, handleCreateNote],
  );

  const handleSelectNote = useCallback(
    (id: string) => {
      setMyDayOpen(false);
      setActiveFolderId(null);
      setActiveNoteId(id);
      setOpenTabIds((prev) => (prev.includes(id) ? prev : [...prev.slice(-11), id]));
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setSidebarOpen(false);
      }
    },
    [setActiveNoteId, setSidebarOpen],
  );

  /** Opens a page at the block that shows a file (from the gallery and the files screen). */
  const stopRevealRef = useRef<(() => void) | null>(null);
  useEffect(() => () => stopRevealRef.current?.(), []);
  const handleOpenMediaPage = useCallback(
    (noteId: string, src: string) => {
      stopRevealRef.current?.();
      handleSelectNote(noteId);
      stopRevealRef.current = revealMedia(
        () => stageWrapRef.current,
        src,
        () => {
          const lines = notesRef.current.find((n) => n.id === noteId)?.content.split('\n') ?? [];
          const line = lines.findIndex((text) => text.includes(src));
          if (line >= 0) editorHandleRef.current?.scrollToLine?.(line);
        },
      );
    },
    [handleSelectNote],
  );

  const [calendarFocus, setCalendarFocus] = useState<{
    noteId: string;
    itemId: string;
    date: string;
    token: number;
  } | null>(null);

  const handleOpenCalendarItem = useCallback(
    (noteId: string, itemId: string, date: string) => {
      handleSelectNote(noteId);
      setCalendarFocus({ noteId, itemId, date, token: Date.now() });
    },
    [handleSelectNote],
  );

  useCalendarReminders(notes, unlockedIds, handleOpenCalendarItem, showFeedback);

  // Sync live My Day summary to Android Home Screen Widgets
  useEffect(() => {
    if (!isNativeAndroid()) return;
    const timer = window.setTimeout(() => {
      const todayDow = new Date().getDay() as WeekdayIndex;
      const publicNotes = notes.filter(n => !n.lock);
      const pending = countMyDayPendingItems(publicNotes, unlockedIds);
      const items: string[] = [];

      const calItems = collectCalendarPageItems(publicNotes, unlockedIds, todayIso, todayIso);
      for (const ci of calItems) {
        if (items.length >= 3) break;
        if (ci.done) continue;
        const prefix = ci.allDay || !ci.start ? '•' : ci.start;
        items.push(`${prefix} ${ci.title || 'Compromisso'}`);
      }

      const dueCards = collectWorkspaceStudyCards(publicNotes, unlockedIds).filter((c) =>
        isCardDue(c.srs),
      );
      if (dueCards.length > 0 && items.length < 3) {
        items.push(
          `⚡ ${dueCards.length} ${dueCards.length === 1 ? 'flashcard' : 'flashcards'} p/ revisar`,
        );
      }

      for (const n of publicNotes) {
        if (items.length >= 3) break;
        if (n.trashedAt || n.archived || (n.lock && !unlockedIds.has(n.id))) continue;
        const pType = getNotePageType(n);
        if (pType === 'agenda') {
          const ag = parseAgendaData(n.content);
          for (const ev of ag.events) {
            if (ev.date === todayIso && !ev.done && items.length < 3) {
              items.push(`${ev.startTime} ${ev.title}`);
            }
          }
        } else if (pType === 'matrix') {
          const mx = parseMatrixData(n.content);
          for (const it of mx.items) {
            if (it.quadrant === 'do' && !it.done && items.length < 3) {
              items.push(`★ ${it.text}`);
            }
          }
        } else if (pType === 'checklist') {
          const chk = parseChecklistData(n.content);
          for (const sec of chk.sections) {
            for (const it of sec.items) {
              if (it.priority && !it.done && items.length < 3) {
                items.push(`☐ ${it.text}`);
              }
            }
          }
        } else if (pType === 'routine') {
          const rt = parseRoutineData(n.content);
          const doneSet = new Set(rt.habitLogs[todayIso] ?? []);
          for (const h of rt.habits) {
            const scheduledToday = h.days.length === 0 || h.days.includes(todayDow);
            if (scheduledToday && !doneSet.has(h.id) && items.length < 3) {
              items.push(`↻ ${h.title}`);
            }
          }
        }
      }

      const dateLabel = new Date().toLocaleDateString('pt-BR', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      });
      const badgeText =
        pending === 0
          ? 'Tudo em dia ✓'
          : `${pending} ${pending === 1 ? 'pendente' : 'pendentes'}`;

      void syncNativeHomeWidgets({ dateLabel, badgeText, items });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [notes, unlockedIds, todayIso]);

  const driveAdapter = useMemo<SyncAdapter>(
    () => ({
      getSnapshot: getBackupSnapshot,
      apply: applyRemoteChanges,
      keepConflictCopy: async (note) => {
        if (!(await saveNoteVersionSnapshot(note, 'pre-restore', true))) {
          throw new Error('Conflito pendente. Não foi possível preservar as duas versões.');
        }
      },
      normalize: normalizeNote,
      normalizeStructure: normalizeWorkspaceStructure,
    }),
    [getBackupSnapshot, applyRemoteChanges],
  );
  const { status: driveStatus, syncNow: driveSyncNow, refresh: refreshDrive } = useDriveSync(
    driveAdapter,
    notes,
    folders,
    categories,
    readOnly,
  );

  // A page edited on two devices between syncs keeps the newest edit; say so, and where
  // the other one went, instead of leaving it to the sync panel.
  const lastDriveResult = driveStatus.lastResult;
  useEffect(() => {
    const n = lastDriveResult?.conflicts ?? 0;
    if (n <= 0) return;
    showFeedback(
      n === 1
        ? 'Uma página mudou em dois aparelhos: ficou a edição mais recente, a outra está no histórico da página'
        : `${n} páginas mudaram em dois aparelhos: ficaram as edições mais recentes, as outras estão no histórico de cada página`,
      7000,
    );
  }, [lastDriveResult, showFeedback]);

  /** Opens the first calendar page, creating one when none exists. */
  const handleOpenCalendar = useCallback(() => {
    const existing = notes.find(
      (n) => !n.trashedAt && !n.archived && getNotePageType(n) === 'calendar',
    );
    if (existing) handleSelectNote(existing.id);
    else handleCreatePageOfType('calendar');
  }, [notes, handleSelectNote, handleCreatePageOfType]);

  /** Opens an existing Flashcards deck (preferring active folder), or creates one. */
  const handleOpenOrCreateStudyDeck = useCallback(() => {
    const currentFolderId = activeFolderId ?? activeNote?.folderId ?? null;
    const inFolder = currentFolderId
      ? notes.find(
          (n) =>
            !n.trashedAt &&
            !n.archived &&
            n.folderId === currentFolderId &&
            getNotePageType(n) === 'flashcards',
        )
      : null;
    const anyDeck =
      inFolder ??
      notes.find((n) => !n.trashedAt && !n.archived && getNotePageType(n) === 'flashcards');
    if (anyDeck) {
      setMyDayOpen(false);
      setActiveFolderId(null);
      setStudyRecallMode(false);
      handleSelectNote(anyDeck.id);
    } else {
      setMyDayOpen(false);
      setActiveFolderId(null);
      setStudyRecallMode(false);
      handleCreatePageOfType('flashcards', currentFolderId, null);
    }
  }, [activeFolderId, activeNote?.folderId, handleCreatePageOfType, handleSelectNote, notes]);

  /** Study reminder tapped: open the deck with the most due reviews, or any deck. */
  const handleOpenStudyReview = useCallback(
    (deckNoteId: string | null) => {
      const deck = deckNoteId
        ? notes.find((n) => n.id === deckNoteId && !n.trashedAt && !n.archived)
        : undefined;
      if (!deck) {
        handleOpenOrCreateStudyDeck();
        return;
      }
      setMyDayOpen(false);
      setActiveFolderId(null);
      setStudyRecallMode(false);
      handleSelectNote(deck.id);
    },
    [handleOpenOrCreateStudyDeck, handleSelectNote, notes],
  );

  useStudyReminders(notes, unlockedIds, !readOnly, handleOpenStudyReview, showFeedback);

  // Listen for "Estudar lado a lado" triggers from any PdfBlockView
  useEffect(() => {
    const onOpenPdf = (e: Event) => {
      const detail = (e as CustomEvent<StudyPdfTarget>).detail;
      if (detail?.src) {
        setSecondaryNoteId(null);
        setStudyPdfTarget(detail);
      }
    };
    window.addEventListener(OPEN_STUDY_PDF_EVENT, onOpenPdf);
    return () => window.removeEventListener(OPEN_STUDY_PDF_EVENT, onOpenPdf);
  }, []);

  // Turn off Active Recall test view when switching to a non-standard note
  useEffect(() => {
    setStudyRecallMode(false);
  }, [activeNoteId]);

  // Keyboard shortcut Ctrl+Shift+R for Active Recall mode on notes
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'r') {
        if (activeNote && !isNoteLocked(activeNote) && getNotePageType(activeNote) === 'note') {
          e.preventDefault();
          setStudyRecallMode((prev) => !prev);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeNote, isNoteLocked]);

  // A book's reading note: made on first use as a subpage of the book, opened
  // beside it, and extended with passages sent from the reader. Kept in a ref
  // so two sends in a row both land on the latest text.
  const notesForBooksRef = useRef(notes);
  notesForBooksRef.current = notes;
  const handleBookReadingNote = useCallback(
    (
      bookId: string,
      existingId: string,
      intro: string,
      markdown: string | null,
      open = true,
    ): string | null => {
      if (readOnly) return null;
      const all = notesForBooksRef.current;
      const book = all.find((n) => n.id === bookId);
      if (!book) return null;
      let target = existingId ? all.find((n) => n.id === existingId && !n.trashedAt) ?? null : null;
      if (target && (isNoteLocked(target) || target.lockedEdit)) {
        showFeedback('O fichamento está bloqueado');
        return null;
      }
      if (!target) {
        const title = `Fichamento — ${book.title.trim() || 'Livro'}`;
        const sub = createSubpage(book.id, { title, pageType: 'note', linkInParent: false, activate: false });
        if (!sub) return null;
        const content = markdown ? `${intro}\n\n${markdown}` : `${intro}\n\n`;
        updateNote(sub.id, { content, icon: ':icon:doc:' });
        notesForBooksRef.current = [{ ...sub, content }, ...all];
        target = { ...sub, content };
      } else if (markdown) {
        const base = target.content.trimEnd();
        const content = base ? `${base}\n\n${markdown}` : markdown;
        updateNote(target.id, { content });
        notesForBooksRef.current = all.map((n) => (n.id === target!.id ? { ...n, content } : n));
      }
      if (open && isMobileScreen) {
        // Two pages side by side do not fit a phone: the note opens on its own, and back returns to the book.
        handleSelectNote(target.id);
      } else if (open) {
        const id = target.id;
        setSecondaryNoteId(id);
        setOpenTabIds((prev) => (prev.includes(id) ? prev : [...prev.slice(-11), id]));
      }
      return target.id;
    },
    [createSubpage, handleSelectNote, isMobileScreen, isNoteLocked, readOnly, showFeedback, updateNote],
  );

  const handleAppendStudyPdfSnippet = useCallback(
    (snippet: string) => {
      if (!activeNote || isNoteLocked(activeNote) || getNotePageType(activeNote) !== 'note') {
        return;
      }
      const base = activeNote.content.trimEnd();
      const next = base ? `${base}\n\n${snippet}` : snippet;
      updateNote(activeNote.id, { content: next });
      showFeedback('Adicionado ao fichamento da nota');
    },
    [activeNote, isNoteLocked, showFeedback, updateNote],
  );

  const handlePickStandaloneStudyPdf = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const meta = await saveMediaFile(file, file.name, activeNote?.id);
        setSecondaryNoteId(null);
        setStudyPdfTarget({ src: `media:${meta.id}`, name: file.name });
        if (!activeNote || getNotePageType(activeNote) !== 'note') {
          handleCreateNote();
        }
      } catch {
        showFeedback('Não foi possível abrir o PDF');
      }
    },
    [activeNote, handleCreateNote, showFeedback],
  );

  // Handle native Android Share Target, Launcher Shortcuts, and Notification Deep-Links
  const nativeActionHandlerRef = useRef<(action: InboundNativeAction) => Promise<void>>(
    async () => {},
  );
  nativeActionHandlerRef.current = async (action: InboundNativeAction) => {
    if (readOnly) return;

    if (action.kind === 'reminder_open') {
      if (action.itemId === STUDY_REMINDER_ITEM_ID) {
        handleOpenStudyReview(action.noteId === STUDY_REMINDER_ITEM_ID ? null : action.noteId);
        return;
      }
      setMyDayOpen(false);
      setActiveFolderId(null);
      handleOpenCalendarItem(action.noteId, action.itemId, action.date);
      return;
    }

    if (action.kind === 'shortcut') {
      if (action.target === 'my_day') {
        setActiveFolderId(null);
        setMyDayOpen(true);
      } else if (action.target === 'calendar') {
        setMyDayOpen(false);
        setActiveFolderId(null);
        handleOpenCalendar();
      } else if (action.target === 'voice_note') {
        setMyDayOpen(false);
        setActiveFolderId(null);
        if (!activeNote || isNoteLocked(activeNote) || getNotePageType(activeNote) !== 'note') {
          handleCreateNote();
        }
        window.setTimeout(() => setMediaModalKind('voice'), 80);
      } else {
        setMyDayOpen(false);
        setActiveFolderId(null);
        handleCreateNote();
      }
      return;
    }

    if (action.kind === 'share') {
      const blocks: string[] = [];
      const rawText = (action.text ?? '').trim();
      const rawSubject = (action.title ?? '').trim();
      if (rawText) {
        blocks.push(rawText);
      }
      if (Array.isArray(action.images) && action.images.length > 0) {
        for (const img of action.images) {
          if (!img?.base64) continue;
          try {
            const blob = base64ToBlob(img.base64, img.mimeType || 'image/jpeg');
            const meta = await saveMediaFile(blob, img.name || 'compartilhada.jpg');
            const alt = (img.name || 'Imagem').replace(/\.[^.]+$/, '');
            blocks.push(`![${alt}](media:${meta.id})`);
          } catch {
            // Skip unreadable image
          }
        }
      }
      if (blocks.length === 0 && !rawSubject) return;

      const derivedTitle =
        rawSubject ||
        (rawText && !/^https?:\/\//i.test(rawText)
          ? rawText.split(/\r?\n/)[0].slice(0, 72).trim()
          : '') ||
        `Compartilhado · ${new Date().toLocaleTimeString('pt-BR', {
          hour: '2-digit',
          minute: '2-digit',
        })}`;

      setMyDayOpen(false);
      setActiveFolderId(null);
      createNewNote({
        pageType: 'note',
        title: derivedTitle,
        icon: ':icon:bolt:',
        content: blocks.join('\n\n'),
      });
      showFeedback('Conteúdo recebido no pore.');
    }
  };

  useEffect(() => {
    if (!isNativeAndroid()) return;
    let disposed = false;
    let unsub: (() => void) | null = null;

    void (async () => {
      unsub = await subscribeInboundNativeActions((action) => {
        if (!disposed) void nativeActionHandlerRef.current(action);
      });
      const pending = await drainInboundNativeActions();
      for (const item of pending) {
        if (disposed) break;
        await nativeActionHandlerRef.current(item);
      }
    })();

    return () => {
      disposed = true;
      unsub?.();
    };
  }, []);

  // Sync open tabs and navigation history whenever activeNoteId changes
  useEffect(() => {
    const activeIds = new Set(activeNotes.map((n) => n.id));
    // Decide outside the state updater: updaters must stay pure (StrictMode runs
    // them twice), and a just-created note may reach activeNotes a render later —
    // only mark it as handled once it exists, so it still gets its tab.
    let tabToAdd: string | null = null;
    if (activeNoteId !== prevActiveTabIdRef.current) {
      if (!activeNoteId) {
        prevActiveTabIdRef.current = activeNoteId;
      } else if (activeIds.has(activeNoteId)) {
        prevActiveTabIdRef.current = activeNoteId;
        tabToAdd = activeNoteId;
      }
    }
    setOpenTabIds((prev) => {
      const filtered = prev.filter((id) => activeIds.has(id));
      if (tabToAdd && !filtered.includes(tabToAdd)) {
        return [...filtered.slice(-11), tabToAdd];
      }
      return filtered.length !== prev.length ? filtered : prev;
    });

    if (secondaryNoteId && !activeIds.has(secondaryNoteId)) {
      setSecondaryNoteId(null);
    }
  }, [activeNoteId, activeNotes, secondaryNoteId]);

  /** What fills the stage right now. */
  const place = myDayOpen
    ? `screen:${libraryScreen ?? 'myday'}`
    : activeFolderId && folders.some((f) => f.id === activeFolderId)
      ? `folder:${activeFolderId}`
      : activeNoteId
        ? `note:${activeNoteId}`
        : null;

  useEffect(() => {
    if (!place) return;
    if (isNavJumpRef.current) {
      isNavJumpRef.current = false;
      return;
    }
    setNavHistory((prev) => visit(prev, place));
  }, [place]);

  const activeNoteIdSet = useMemo(() => new Set(activeNotes.map((n) => n.id)), [activeNotes]);

  const placeExists = useCallback(
    (candidate: string) => {
      const { kind, id } = parsePlace(candidate);
      if (kind === 'note') return activeNoteIdSet.has(id);
      if (kind === 'folder') return folders.some((f) => f.id === id);
      return true;
    },
    [activeNoteIdSet, folders],
  );
  const validBackIndex = useMemo(
    () => neighbour(navHistory, 'back', place, placeExists),
    [navHistory, place, placeExists],
  );
  const validForwardIndex = useMemo(
    () => neighbour(navHistory, 'forward', place, placeExists),
    [navHistory, place, placeExists],
  );

  const goToPlaceAt = useCallback(
    (index: number, dir: 'back' | 'forward') => {
      const target = navHistory.stack[index];
      if (!target) return;
      isNavJumpRef.current = true;
      stageNavDirRef.current = { dir, at: performance.now() };
      setNavHistory((prev) => ({ ...prev, index }));
      const { kind, id } = parsePlace(target);
      setActiveFolderId(kind === 'folder' ? id : null);
      setLibraryScreen(id === 'books' || id === 'gallery' || id === 'files' ? id : null);
      setMyDayOpen(kind === 'screen');
      if (kind === 'note') setActiveNoteId(id);
    },
    [navHistory.stack, setActiveNoteId],
  );
  const handleNavBack = useCallback(() => goToPlaceAt(validBackIndex, 'back'), [goToPlaceAt, validBackIndex]);
  const handleNavForward = useCallback(
    () => goToPlaceAt(validForwardIndex, 'forward'),
    [goToPlaceAt, validForwardIndex],
  );

  /** Out of a book: back to where it was opened from, or to the shelf. */
  const handleLeaveBook = useCallback(() => {
    if (validBackIndex >= 0) goToPlaceAt(validBackIndex, 'back');
    else handleOpenLibrary('books');
  }, [goToPlaceAt, handleOpenLibrary, validBackIndex]);

  const openTabs = useMemo(() => {
    const byId = new Map(activeNotes.map((n) => [n.id, n]));
    return openTabIds
      .map((id) => byId.get(id))
      .filter((n): n is NonNullable<typeof n> => Boolean(n));
  }, [activeNotes, openTabIds]);

  const secondaryNote = useMemo(
    () =>
      secondaryNoteId ? activeNotes.find((n) => n.id === secondaryNoteId) ?? null : null,
    [activeNotes, secondaryNoteId],
  );

  const closedTabs = useRef<string[]>([]);
  const reopenTab = useCallback(() => {
    while (closedTabs.current.length) {
      const id = closedTabs.current.pop()!;
      if (activeNotes.some(note => note.id === id) && !openTabIds.includes(id)) {
        handleSelectNote(id);
        return;
      }
    }
    showFeedback('Nenhuma aba para reabrir');
  }, [activeNotes, handleSelectNote, openTabIds, showFeedback]);

  const handleCloseTab = useCallback(
    (id: string) => {
      if (openTabIds.includes(id) || activeNoteId === id) {
        closedTabs.current = [...closedTabs.current.filter((t) => t !== id).slice(-19), id];
      }
      if (secondaryNoteId === id) {
        setSecondaryNoteId(null);
      }
      const nextIds = openTabIds.filter((tabId) => tabId !== id);
      setOpenTabIds(nextIds);
      if (activeNoteId === id && nextIds.length > 0) {
        const closedIdx = openTabIds.indexOf(id);
        const fallbackId = nextIds[Math.max(0, Math.min(closedIdx, nextIds.length - 1))];
        if (fallbackId) {
          handleSelectNote(fallbackId);
        }
      } else if (activeNoteId === id) {
        // Closing the last page shows Meu Dia, so Ctrl+W always visibly closes something.
        setActiveFolderId(null);
        setMyDayOpen(true);
      }
    },
    [activeNoteId, handleSelectNote, openTabIds, secondaryNoteId],
  );

  const handleToggleSideBySide = useCallback(
    (targetId: string) => {
      if (secondaryNoteId === targetId) {
        setSecondaryNoteId(null);
        showFeedback('Painel lateral fechado');
        return;
      }
      if (activeNote && targetId === activeNote.id) {
        const fallback =
          openTabs.find((t) => t.id !== activeNote.id) ??
          activeNotes.find((n) => n.id !== activeNote.id);
        if (!fallback) {
          showFeedback('Crie ou selecione outra página para abrir ao lado');
          return;
        }
        setSecondaryNoteId(fallback.id);
        setOpenTabIds((prev) =>
          prev.includes(fallback.id) ? prev : [...prev.slice(-11), fallback.id],
        );
        showFeedback(`Aberto ao lado: ${fallback.title.trim() || 'Sem título'}`);
        return;
      }
      setSecondaryNoteId(targetId);
      setOpenTabIds((prev) =>
        prev.includes(targetId) ? prev : [...prev.slice(-11), targetId],
      );
      const target = activeNotes.find((n) => n.id === targetId);
      if (target) {
        showFeedback(`Aberto ao lado: ${target.title.trim() || 'Sem título'}`);
      }
    },
    [activeNote, activeNotes, openTabs, secondaryNoteId, showFeedback],
  );

  const handleSwapPanes = useCallback(() => {
    if (!activeNote || !secondaryNote) return;
    const prevPrimaryId = activeNote.id;
    const prevSecondaryId = secondaryNote.id;
    setSecondaryNoteId(prevPrimaryId);
    handleSelectNote(prevSecondaryId);
  }, [activeNote, handleSelectNote, secondaryNote]);

  const handleSelectFolder = useCallback(
    (id: string) => {
      setMyDayOpen(false);
      setActiveFolderId(id);
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setSidebarOpen(false);
      }
    },
    [setSidebarOpen],
  );

  const handleOpenFolderIconPicker = useCallback((folderId: string) => {
    setEmojiPicker({
      open: true,
      mode: 'icon',
      initialTab: 'icons',
      targetFolderId: folderId,
    });
  }, []);

  const handleDeleteWorkspaceFolder = useCallback(
    (id: string) => {
      const target = folders.find((f) => f.id === id);
      if (!target) return;
      deleteWorkspaceFolder(id);
      if (activeFolderId === id) {
        setActiveFolderId(target.parentId ?? null);
      }
      showFeedback(`Pasta "${target.name}" removida — páginas preservadas`);
    },
    [activeFolderId, deleteWorkspaceFolder, folders, showFeedback],
  );

  const handleDeleteWorkspaceCategory = useCallback(
    (id: string) => {
      const target = categories.find((c) => c.id === id);
      if (!target) return;
      deleteWorkspaceCategory(id);
      showFeedback(`Categoria "${target.name}" removida — páginas preservadas`);
    },
    [categories, deleteWorkspaceCategory, showFeedback],
  );

  const triggerSidebarCreatePrompt = useCallback(
    (kind: 'folder' | 'category') => {
      if (!prefs.sidebarOpen) setSidebarOpen(true);
      if (focusMode) setFocusMode(false);
      if (panelAutoHidden) setPanelPeekKey(fullScreenKey);
      setSidebarCreatePrompt((prev) => ({ kind, token: (prev?.token ?? 0) + 1 }));
    },
    [focusMode, fullScreenKey, panelAutoHidden, prefs.sidebarOpen, setFocusMode, setSidebarOpen],
  );

  const handleToggleSidebar = useCallback(() => {
    if (focusMode) {
      setFocusMode(false);
      setSidebarOpen(true);
      return;
    }
    if (panelAutoHidden) {
      setPanelPeekKey(fullScreenKey);
      setSidebarOpen(true);
      return;
    }
    if (panelPeeking && prefs.sidebarOpen) {
      // Put the panel back out of the way, keeping the saved preference.
      setPanelPeekKey(null);
      return;
    }
    toggleSidebar();
  }, [
    focusMode,
    fullScreenKey,
    panelAutoHidden,
    panelPeeking,
    prefs.sidebarOpen,
    setFocusMode,
    setSidebarOpen,
    toggleSidebar,
  ]);

  /** Bumped to focus the search field when the Search view is asked for. */
  const [sideSearchFocus, setSideSearchFocus] = useState(0);

  /**
   * Rail view buttons, editor-style: a different view opens in the side
   * panel; the view that is already showing hides the panel.
   */
  const handleSelectSideView = useCallback(
    (view: SideView, opts?: { keepOpen?: boolean }) => {
      const showing =
        prefs.sidebarOpen && !focusMode && !panelAutoHidden && prefs.sideView === view;
      if (focusMode) setFocusMode(false);
      if (showing && !opts?.keepOpen) {
        // On a full-page screen the panel was only peeking: hide it again
        // there and leave the saved preference alone.
        if (panelPeeking) setPanelPeekKey(null);
        else setSidebarOpen(false);
        return;
      }
      if (panelAutoHidden) setPanelPeekKey(fullScreenKey);
      updatePrefs({ sideView: view, sidebarOpen: true });
      if (view === 'search') setSideSearchFocus((n) => n + 1);
    },
    [
      focusMode,
      fullScreenKey,
      panelAutoHidden,
      panelPeeking,
      prefs.sideView,
      prefs.sidebarOpen,
      setFocusMode,
      setSidebarOpen,
      updatePrefs,
    ],
  );

  const handleCopyMarkdown = useCallback(async () => {
    if (!activeNote || isNoteLocked(activeNote)) return;
    const rawBody =
      getNotePageType(activeNote) !== 'note'
        ? exportPageToMarkdown(activeNote)
        : activeNote.content;
    const text = activeNote.title.trim()
      ? `# ${activeNote.title.trim()}\n\n${rawBody}`
      : rawBody;

    try {
      await navigator.clipboard.writeText(text);
      showFeedback('Copiado em Markdown');
    } catch {
      showFeedback('Não foi possível copiar');
    }
  }, [activeNote, isNoteLocked, showFeedback]);

  const handleExportNote = useCallback(() => {
    if (!activeNote || isNoteLocked(activeNote)) return;
    exportNoteAsMarkdown(activeNote);
    showFeedback('Arquivo .md exportado');
  }, [activeNote, isNoteLocked, showFeedback]);

  const handleTriggerImport = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleImportFileChange = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files ? Array.from(e.target.files) : [];
      e.target.value = '';
      if (files.length === 0) return;
      try {
        if (files.length === 1 && /\.(json|poreproject|zip)$/i.test(files[0].name)) {
          const { inspectProjectFile } = await import('./lib/projectArchive');
          const project = await inspectProjectFile(files[0]);
          if (project) {
            await applyParsedProject(project);
            return;
          }
        }
        const { parseVaultImportFiles } = await import('./lib/vaultImporter');
        const parsed = await parseVaultImportFiles(files);
        if (parsed.notes.length === 0) {
          showFeedback('Nenhuma nota .md ou planilha .csv encontrada');
          return;
        }
        const { noteCount, folderCount } = importVaultPayload(parsed);
        setActiveFolderId(null);
        setMyDayOpen(false);
        if (noteCount === 1 && folderCount === 0) {
          showFeedback('Página importada');
        } else {
          const mediaInfo = parsed.mediaCount > 0 ? ` · ${parsed.mediaCount} mídias` : '';
          showFeedback(
            `${noteCount} páginas${folderCount > 0 ? ` em ${folderCount} pastas` : ''}${mediaInfo} importadas`,
          );
        }
      } catch {
        showFeedback('Falha ao importar arquivos');
      }
    },
    [applyParsedProject, importVaultPayload, prefs.viewMode, setViewMode, showFeedback],
  );

  const handleToggleTask = useCallback(
    (lineIndex: number) => {
      if (!activeNote) return;
      const nextContent = toggleChecklistLine(activeNote.content, lineIndex);
      if (nextContent !== activeNote.content) {
        updateNote(activeNote.id, { content: nextContent });
      }
    },
    [activeNote, updateNote],
  );

  const handleSelectTagFromPreview = useCallback(
    (tag: string) => {
      setSelectedTag(tag);
      if (!isMobileScreen) {
        if (panelAutoHidden) setPanelPeekKey(fullScreenKey);
        updatePrefs({ sideView: 'search', sidebarOpen: true });
      } else if (!prefs.sidebarOpen) {
        setSidebarOpen(true);
      }
      if (focusMode) {
        setFocusMode(false);
      }
    },
    [
      setSelectedTag,
      prefs.sidebarOpen,
      setSidebarOpen,
      focusMode,
      setFocusMode,
      isMobileScreen,
      panelAutoHidden,
      fullScreenKey,
      updatePrefs,
    ],
  );

  const handleFormatInline = useCallback(
    (action: InlineFormatAction) => {
      window.requestAnimationFrame(() => {
        editorHandleRef.current?.applyInlineFormat(action);
      });
    },
    [prefs.viewMode, setViewMode],
  );

  const handleInsertBlock = useCallback(
    (action: InsertBlockAction) => {
      if (!activeNote || isNoteLocked(activeNote)) return;
      if (action === 'subpage') {
        handleCreateSubpage(activeNote.id);
        return;
      }
      if (action === 'emoji') {
        setEmojiPicker({ open: true, mode: 'insert', initialTab: 'static' });
        return;
      }
      if (action === 'animatedEmoji') {
        setEmojiPicker({ open: true, mode: 'insert', initialTab: 'animated' });
        return;
      }
      if (action === 'gif') {
        setGifPickerOpen(true);
        return;
      }
      if (
        action === 'image' ||
        action === 'audio' ||
        action === 'voice' ||
        action === 'video' ||
        action === 'pdf' ||
        action === 'docx' ||
        action === 'excel' ||
        action === 'md' ||
        action === 'link'
      ) {
        setMediaModalKind(action);
        return;
      }
      window.requestAnimationFrame(() => {
        editorHandleRef.current?.insertBlockKind(action);
      });
    },
    [activeNote, handleCreateSubpage, isNoteLocked, prefs.viewMode, setViewMode],
  );

  const handleMediaInsert = useCallback(
    (result: MediaInsertResult) => {
      window.requestAnimationFrame(() => {
        const handle = editorHandleRef.current;
        if (!handle) return;
        if (result.kind === 'image') {
          handle.insertBlock(createImageBlock(result.url, result.alt, 'md', 'left'));
        } else if (result.kind === 'audio') {
          handle.insertBlock(createAudioBlock(result.src, result.title, result.sizeLabel));
        } else if (result.kind === 'video') {
          handle.insertBlock(createVideoBlock(result.src, result.title, 'md'));
        } else if (result.kind === 'attachment') {
          handle.insertBlock(
            createAttachmentBlock(result.fileKind, result.src, result.name, result.sizeLabel),
          );
        } else if (result.kind === 'linkInline') {
          handle.insertInlineLink(result.label, result.url);
        } else if (result.kind === 'linkCard') {
          handle.insertBlock(
            createLinkCardBlock(result.url, result.title, result.description),
          );
        }
      });
    },
    [prefs.viewMode, setViewMode],
  );

  const handleOpenAsNewNote = useCallback(
    (newTitle: string, newContent: string) => {
      createNewNote({ title: newTitle, content: newContent });
      setActiveFolderId(null);
      setMyDayOpen(false);
      setViewMode('blocks');
      showFeedback(`Nota "${newTitle || 'Sem título'}" criada`);
    },
    [createNewNote, setViewMode, showFeedback],
  );

  const pushFallbackHistorySnap = useCallback(
    (target: { id: string; title: string; content: string }) => {
      const store = noteFallbackHistoryRef.current;
      if (store.noteId !== target.id) {
        store.noteId = target.id;
        store.past = [];
        store.future = [];
      }
      store.past.push({ title: target.title, content: target.content });
      if (store.past.length > 40) store.past.shift();
      store.future = [];
    },
    [],
  );

  const handleGlobalUndo = useCallback(() => {
    if (readOnly || !activeNote || isNoteLocked(activeNote) || activeNote.lockedEdit) return;
    if (editorHandleRef.current?.undo()) {
      showFeedback('Desfeito');
      recordActivity({
        category: 'edit',
        action: 'Alteração desfeita (Ctrl+Z)',
        noteId: activeNote.id,
        noteTitle: getSafeActivityNoteLabel(activeNote, unlockedIds),
      });
      return;
    }
    const store = noteFallbackHistoryRef.current;
    if (store.noteId === activeNote.id && store.past.length > 0) {
      const prev = store.past.pop()!;
      store.future.push({ title: activeNote.title, content: activeNote.content });
      updateNote(activeNote.id, { title: prev.title, content: prev.content });
      showFeedback('Desfeito');
      recordActivity({
        category: 'edit',
        action: 'Alteração desfeita (Ctrl+Z)',
        noteId: activeNote.id,
        noteTitle: getSafeActivityNoteLabel(activeNote, unlockedIds),
      });
      return;
    }
    showFeedback('Nada para desfazer');
  }, [activeNote, isNoteLocked, readOnly, showFeedback, unlockedIds, updateNote]);

  const handleGlobalRedo = useCallback(() => {
    if (readOnly || !activeNote || isNoteLocked(activeNote) || activeNote.lockedEdit) return;
    if (editorHandleRef.current?.redo()) {
      showFeedback('Refeito (Ctrl+Shift+C)');
      recordActivity({
        category: 'edit',
        action: 'Alteração refeita (Ctrl+Shift+C)',
        noteId: activeNote.id,
        noteTitle: getSafeActivityNoteLabel(activeNote, unlockedIds),
      });
      return;
    }
    const store = noteFallbackHistoryRef.current;
    if (store.noteId === activeNote.id && store.future.length > 0) {
      const next = store.future.pop()!;
      store.past.push({ title: activeNote.title, content: activeNote.content });
      updateNote(activeNote.id, { title: next.title, content: next.content });
      showFeedback('Refeito (Ctrl+Shift+C)');
      recordActivity({
        category: 'edit',
        action: 'Alteração refeita (Ctrl+Shift+C)',
        noteId: activeNote.id,
        noteTitle: getSafeActivityNoteLabel(activeNote, unlockedIds),
      });
      return;
    }
    showFeedback('Nada desfeito para voltar');
  }, [activeNote, isNoteLocked, readOnly, showFeedback, unlockedIds, updateNote]);

  // Page and tab shortcuts, read before any field sees the key: Ctrl+Tab must switch pages
  // even from inside a code block, which would otherwise indent. In a normal browser tab
  // Chrome keeps Ctrl+T, Ctrl+W, Ctrl+N and Ctrl+Tab for itself; the desktop app and
  // Android get them, and Alt+N / Alt+W stay as aliases.
  const noteOnScreen = Boolean(activeNote) && !activeFolderId && !myDayOpen;
  useEffect(() => {
    const handlePageKeys = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.altKey || e.isComposing) return;
      const key = e.key.toLowerCase();
      const stop = () => {
        e.preventDefault();
        e.stopPropagation();
      };

      if (!e.shiftKey && (key === 't' || key === 'n')) {
        stop();
        if (readOnly) {
          showFeedback('Modo somente leitura: não dá para criar página');
          return;
        }
        handleCreateNote();
        return;
      }

      if (!e.shiftKey && key === 'w') {
        stop();
        if (activeNote && noteOnScreen) handleCloseTab(activeNote.id);
        return;
      }

      if (!e.shiftKey && key === 's') {
        stop();
        if (readOnly) return;
        flushSave();
        showFeedback('Salvo. (O pore. já salva sozinho enquanto vc escreve.)');
        return;
      }

      const step =
        key === 'tab' ? (e.shiftKey ? -1 : 1)
        : !e.shiftKey && key === 'pagedown' ? 1
        : !e.shiftKey && key === 'pageup' ? -1
        : 0;
      let target: string | undefined;
      if (step !== 0) {
        stop();
        if (openTabs.length === 0) return;
        const current = activeNote && noteOnScreen ? openTabs.findIndex((t) => t.id === activeNote.id) : -1;
        const next =
          current === -1
            ? step > 0 ? 0 : openTabs.length - 1
            : (current + step + openTabs.length) % openTabs.length;
        target = openTabs[next]?.id;
      } else if (!e.shiftKey && /^[1-9]$/.test(e.key)) {
        stop();
        const n = Number(e.key);
        target = (n === 9 ? openTabs[openTabs.length - 1] : openTabs[n - 1])?.id;
      }
      if (target && !(noteOnScreen && activeNote?.id === target)) handleSelectNote(target);
    };

    window.addEventListener('keydown', handlePageKeys, true);
    return () => window.removeEventListener('keydown', handlePageKeys, true);
  }, [
    activeNote,
    flushSave,
    handleCloseTab,
    handleCreateNote,
    handleSelectNote,
    noteOnScreen,
    openTabs,
    readOnly,
    showFeedback,
  ]);

  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && !e.altKey && !e.shiftKey && key === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }

      if (mod && !e.altKey && !e.shiftKey && key === ',') {
        e.preventDefault();
        setAppSettingsOpen((prev) => !prev);
        return;
      }

      if (e.altKey && !mod && !e.shiftKey && key === 'n') {
        if (readOnly) return;
        e.preventDefault();
        handleCreateNote();
        return;
      }

      if (e.altKey && !mod && !e.shiftKey && key === 'c') {
        e.preventDefault();
        handleOpenCalendar();
        return;
      }

      if (e.altKey && !mod && !e.shiftKey && key === 'h') {
        e.preventDefault();
        if (libraryScreen) {
          setLibraryScreen(null);
          setActiveFolderId(null);
          return;
        }
        setMyDayOpen((prev) => {
          const next = !prev;
          if (next) {
            setActiveFolderId(null);
          }
          return next;
        });
        return;
      }

      if (mod && !e.altKey && !e.shiftKey && e.key === '\\') {
        e.preventDefault();
        handleToggleSidebar();
        return;
      }

      if (mod && !e.altKey && !e.shiftKey && key === 'e') {
        if (readOnly) return;
        e.preventDefault();
        toggleReadWrite();
        return;
      }

      if (mod && e.shiftKey && !e.altKey && key === 'f') {
        e.preventDefault();
        toggleFocusMode();
        return;
      }

      if (mod && e.shiftKey && !e.altKey && key === 'd') {
        e.preventDefault();
        handleThemeToggle();
        return;
      }

      if (mod && e.altKey && !e.shiftKey && key === 'f') {
        e.preventDefault();
        setWorkspaceSearchOpen((prev) => !prev);
        return;
      }

      if (mod && !e.shiftKey && !e.altKey && key === 'f') {
        if (activeNote && !isNoteLocked(activeNote) && getNotePageType(activeNote) === 'note') {
          e.preventDefault();
          setFindBar({ open: true, replace: false });
          return;
        } else if (activeNote && !isNoteLocked(activeNote) && getNotePageType(activeNote) === 'book') {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('pore:book-find'));
          return;
        }
        // Anywhere else Ctrl+F searches every page.
        e.preventDefault();
        handleSelectSideView('search', { keepOpen: true });
        return;
      }

      // Ctrl+A outside any field selects every block of the open page. A focused line
      // is handled by the editor itself, which marks the event as handled.
      if (mod && !e.shiftKey && !e.altKey && key === 'a' && !e.defaultPrevented) {
        const t = e.target as HTMLElement | null;
        const inField =
          !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
        if (
          !inField &&
          noteOnScreen &&
          activeNote &&
          !isNoteLocked(activeNote) &&
          getNotePageType(activeNote) === 'note'
        ) {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('pore:select-all', { detail: { noteId: activeNote.id } }));
          return;
        }
      }

      if (mod && !e.shiftKey && !e.altKey && key === 'h') {
        if (!readOnly && activeNote && !isNoteLocked(activeNote) && getNotePageType(activeNote) === 'note') {
          e.preventDefault();
          setFindBar({ open: true, replace: true });
          return;
        }
      }

      if (mod && e.shiftKey && !e.altKey && key === 'o') {
        if (activeNote && !isNoteLocked(activeNote) && getNotePageType(activeNote) === 'note') {
          e.preventDefault();
          setOutlineOpen((prev) => !prev);
          return;
        }
      }

      if (mod && e.shiftKey && !e.altKey && key === 'h') {
        e.preventDefault();
        setHistoryTargetId(null);
        setHistoryOpen((prev) => !prev);
        return;
      }

      if (mod && e.shiftKey && !e.altKey && key === 'c' && !imageStudioTarget) {
        e.preventDefault();
        handleGlobalRedo();
        return;
      }

      if (mod && !e.altKey && !imageStudioTarget) {
        const activeEl = document.activeElement;
        const isNativeField =
          activeEl instanceof HTMLInputElement || activeEl instanceof HTMLTextAreaElement;
        if (!isNativeField) {
          if (key === 'z' && !e.shiftKey) {
            e.preventDefault();
            handleGlobalUndo();
            return;
          }
          if ((key === 'z' && e.shiftKey) || key === 'y') {
            e.preventDefault();
            handleGlobalRedo();
            return;
          }
        }
      }

      if (mod && e.shiftKey && !e.altKey && key === 'p') {
        if (activeNote && !myDayOpen && !activeFolderId) {
          e.preventDefault();
          setPageQuickMenu(null);
          setPageSettingsAnchor((prev) =>
            prev?.noteId === activeNote.id ? null : { noteId: activeNote.id },
          );
          return;
        }
      }

      if (mod && e.shiftKey && !e.altKey && key === 's') {
        e.preventDefault();
        setDesktopSyncOpen((prev) => !prev);
        return;
      }

      if (mod && e.shiftKey && !e.altKey && key === 'b' && !isMobileScreen) {
        e.preventDefault();
        handleSelectSideView('search', { keepOpen: true });
        return;
      }

      if (mod && e.shiftKey && !e.altKey && key === 'g') {
        e.preventDefault();
        setGraphOpen((prev) => !prev);
        return;
      }

      if (mod && e.shiftKey && !e.altKey && key === 'l' && activeNote && !isNoteLocked(activeNote)) {
        e.preventDefault();
        setReviewerOpen((prev) => !prev);
        return;
      }

      if (e.altKey && !mod && !e.shiftKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        handleNavBack();
        return;
      }

      if (e.altKey && !mod && !e.shiftKey && e.key === 'ArrowRight') {
        e.preventDefault();
        handleNavForward();
        return;
      }

      if (mod && e.shiftKey && !e.altKey && key === 't') {
        e.preventDefault();
        reopenTab();
        return;
      }

      if (e.altKey && !mod && !e.shiftKey && key === 'w') {
        if (activeNote && noteOnScreen) {
          e.preventDefault();
          handleCloseTab(activeNote.id);
          return;
        }
      }

      if (mod && e.shiftKey && !e.altKey && key === 'k' && activeNote && !isNoteLocked(activeNote)) {
        if (readOnly) return;
        e.preventDefault();
        setMediaModalKind('link');
        return;
      }

      if (e.key === 'Escape') {
        if (reviewerOpen) {
          e.preventDefault();
          setReviewerOpen(false);
        } else if (imageStudioTarget) {
          e.preventDefault();
          setImageStudioTarget(null);
        } else if (workspaceSearchOpen) {
          e.preventDefault();
          setWorkspaceSearchOpen(false);
        } else if (graphOpen) {
          e.preventDefault();
          setGraphOpen(false);
        } else if (appSettingsOpen) {
          e.preventDefault();
          setAppSettingsOpen(false);
        } else if (pageQuickMenu) {
          e.preventDefault();
          setPageQuickMenu(null);
        } else if (pageSettingsAnchor) {
          e.preventDefault();
          setPageSettingsAnchor(null);
        } else if (desktopSyncOpen) {
          e.preventDefault();
          setDesktopSyncOpen(false);
        } else if (historyOpen) {
          e.preventDefault();
          setHistoryOpen(false);
        } else if (findBar.open) {
          e.preventDefault();
          setFindBar((prev) => ({ ...prev, open: false }));
        } else if (backupModal) {
          e.preventDefault();
          setBackupModal(null);
        } else if (paletteOpen) {
          e.preventDefault();
          setPaletteOpen(false);
        } else if (pageCreateTarget !== null) {
          e.preventDefault();
          setPageCreateTarget(null);
        } else if (pinModal) {
          e.preventDefault();
          setPinModal(null);
        } else if (emojiPicker.open) {
          e.preventDefault();
          setEmojiPicker((prev) => ({ ...prev, open: false }));
        } else if (gifPickerOpen) {
          e.preventDefault();
          setGifPickerOpen(false);
        } else if (mediaModalKind) {
          e.preventDefault();
          setMediaModalKind(null);
        } else if (focusMode) {
          e.preventDefault();
          setFocusMode(false);
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
    };
  }, [
    activeFolderId,
    activeNote,
    appSettingsOpen,
    graphOpen,
    reviewerOpen,
    workspaceSearchOpen,
    imageStudioTarget,
    isNoteLocked,
    myDayOpen,
    pageQuickMenu,
    pageSettingsAnchor,
    desktopSyncOpen,
    historyOpen,
    findBar.open,
    backupModal,
    paletteOpen,
    pageCreateTarget,
    pinModal,
    emojiPicker.open,
    gifPickerOpen,
    mediaModalKind,
    focusMode,
    readOnly,
    handleOpenCalendar,
    handleCloseTab,
    handleCreateNote,
    reopenTab,
    handleGlobalRedo,
    handleGlobalUndo,
    handleNavBack,
    handleNavForward,
    handleToggleSidebar,
    handleSelectSideView,
    isMobileScreen,
    libraryScreen,
    toggleReadWrite,
    toggleFocusMode,
    handleThemeToggle,
    setFocusMode,
    noteOnScreen,
  ]);

  const activeFolder = useMemo(
    () =>
      activeFolderId
        ? activeFolders.find((f) => f.id === activeFolderId) ?? null
        : null,
    [activeFolderId, activeFolders],
  );

  // Everything Android's back can undo, in one place. The handler below walks
  // it, and the native side hears whether there is anything at all: only then
  // does it take the gesture, so at the root the system plays its predictive
  // back-to-home animation. Open layers (menus, editors inside pages) only
  // need a re-render where there is a native side to tell; the handler reads
  // them live.
  const backLayerOpen = useSyncExternalStore(
    isNativeAndroid() ? subscribeBackLayers : subscribeNothing,
    hasBackLayer,
  );
  const backState = useMemo<BackState>(
    () => ({
      open: {
        layer: backLayerOpen,
        reviewer: reviewerOpen,
        imageStudio: Boolean(imageStudioTarget),
        workspaceSearch: workspaceSearchOpen,
        graph: graphOpen,
        appSettings: appSettingsOpen,
        pageQuickMenu: Boolean(pageQuickMenu),
        pageSettings: Boolean(pageSettingsAnchor),
        desktopSync: desktopSyncOpen,
        versionHistory: historyOpen,
        findBar: findBar.open,
        backup: Boolean(backupModal),
        palette: paletteOpen,
        pageCreate: pageCreateTarget !== null,
        pinModal: Boolean(pinModal),
        emojiPicker: emojiPicker.open,
        gifPicker: gifPickerOpen,
        mediaModal: Boolean(mediaModalKind),
        drawer: isMobileScreen && prefs.sidebarOpen,
        studyPdf: Boolean(studyPdfTarget),
        secondaryPane: Boolean(secondaryNoteId),
        focusMode,
      },
      historyBack: validBackIndex >= 0,
    }),
    [
      backLayerOpen,
      reviewerOpen,
      imageStudioTarget,
      workspaceSearchOpen,
      graphOpen,
      appSettingsOpen,
      pageQuickMenu,
      pageSettingsAnchor,
      desktopSyncOpen,
      historyOpen,
      findBar.open,
      backupModal,
      paletteOpen,
      pageCreateTarget,
      pinModal,
      emojiPicker.open,
      gifPickerOpen,
      mediaModalKind,
      isMobileScreen,
      prefs.sidebarOpen,
      studyPdfTarget,
      secondaryNoteId,
      focusMode,
      validBackIndex,
    ],
  );

  useEffect(() => {
    const closeOverlay = (overlay: BackOverlay) => {
      switch (overlay) {
        case 'layer':
          // A menu, the lightbox or an editor inside the page: the newest goes.
          closeTopBackLayer();
          break;
        case 'reviewer':
          setReviewerOpen(false);
          break;
        case 'imageStudio':
          setImageStudioTarget(null);
          break;
        case 'workspaceSearch':
          setWorkspaceSearchOpen(false);
          break;
        case 'graph':
          setGraphOpen(false);
          break;
        case 'appSettings':
          setAppSettingsOpen(false);
          break;
        case 'pageQuickMenu':
          setPageQuickMenu(null);
          break;
        case 'pageSettings':
          setPageSettingsAnchor(null);
          break;
        case 'desktopSync':
          setDesktopSyncOpen(false);
          break;
        case 'versionHistory':
          setHistoryOpen(false);
          break;
        case 'findBar':
          setFindBar((prev) => ({ ...prev, open: false }));
          break;
        case 'backup':
          setBackupModal(null);
          break;
        case 'palette':
          setPaletteOpen(false);
          break;
        case 'pageCreate':
          setPageCreateTarget(null);
          break;
        case 'pinModal':
          setPinModal(null);
          break;
        case 'emojiPicker':
          setEmojiPicker((prev) => ({ ...prev, open: false }));
          break;
        case 'gifPicker':
          setGifPickerOpen(false);
          break;
        case 'mediaModal':
          setMediaModalKind(null);
          break;
        case 'drawer':
          setSidebarOpen(false);
          break;
        case 'studyPdf':
          setStudyPdfTarget(null);
          break;
        case 'secondaryPane':
          setSecondaryNoteId(null);
          break;
        case 'focusMode':
          setFocusMode(false);
          break;
      }
    };

    const handleAndroidBack = (e: Event) => {
      const step = nextBackStep({ ...backState, open: { ...backState.open, layer: hasBackLayer() } });
      // Nothing left in the app: the native side hands back to the system.
      if (!step) return;
      e.preventDefault();
      if (step.kind === 'overlay') {
        closeOverlay(step.overlay);
        return;
      }
      // Going back unmounts what is on the stage. Blur the focused field first, as a tap
      // elsewhere would, so a field that saves on blur (a folder's title) keeps its text.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      handleNavBack();
    };

    window.addEventListener('pore:android-back', handleAndroidBack);
    return () => window.removeEventListener('pore:android-back', handleAndroidBack);
  }, [backState, handleNavBack, setFocusMode, setSidebarOpen]);

  useEffect(preloadScreens, []);

  // While the finger is still down on Android's back gesture, the page follows it and shows
  // where back leads. Letting go arrives as `pore:android-back`, above.
  useEffect(() => {
    const onProgress = (e: Event) => {
      const progress = (e as CustomEvent<number>).detail;
      const step = nextBackStep({ ...backState, open: { ...backState.open, layer: hasBackLayer() } });
      if (step?.kind !== 'history' || typeof progress !== 'number') return;
      const target = navHistory.stack[validBackIndex] ?? null;
      const { kind, id } = parsePlace(target ?? '');
      // A page behind a PIN is never shown as a picture of when it was open.
      const hidden = kind === 'note' && Boolean(notes.find((n) => n.id === id)?.lock);
      peekBack(progress, stageMotionKey, hidden ? null : target);
    };
    window.addEventListener('pore:android-back-progress', onProgress);
    window.addEventListener('pore:android-back-cancel', cancelPeek);
    return () => {
      window.removeEventListener('pore:android-back-progress', onProgress);
      window.removeEventListener('pore:android-back-cancel', cancelPeek);
    };
  });

  const backHasUse = canHandleBack(backState);
  useEffect(() => {
    reportNativeBackHandling(backHasUse);
  }, [backHasUse]);

  const activeCategory = useMemo(() => {
    if (activeFolder || !activeNote?.categoryId) return null;
    return categories.find((c) => c.id === activeNote.categoryId) ?? null;
  }, [activeFolder, activeNote?.categoryId, categories]);

  const folderPath = useMemo(() => {
    if (activeFolder) {
      return getFolderPath(activeFolders, activeFolder.id);
    }
    if (!activeNote) return [];
    const effectiveFolderId = activeCategory
      ? activeCategory.folderId
      : activeNote.folderId ?? null;
    return effectiveFolderId ? getFolderPath(activeFolders, effectiveFolderId) : [];
  }, [activeCategory, activeFolder, activeFolders, activeNote]);

  const ancestors = useMemo(() => {
    if (!activeNote) return [];
    return getNoteAncestors(notes, activeNote.id);
  }, [notes, activeNote]);

  const activeProtected = isNoteProtected(activeNote);
  const activeLocked = isNoteLocked(activeNote);
  const activeArchived = isNoteArchived(activeNote);
  const activeTrashed = isNoteTrashed(activeNote);
  const activePageType = getNotePageType(activeNote);
  const isEditLocked = Boolean(activeNote?.lockedEdit) && !activeLocked;

  const effectiveNoteFont = activeNote?.pageFont ?? prefs.font;
  const effectivePageThemeOverride =
    !myDayOpen && !activeFolder && activeNote ? activeNote.pageTheme : undefined;
  const effectiveCanvasTheme = resolveEffectiveThemePolarity(
    effectivePageThemeOverride,
    prefs.theme,
  );
  const effectivePageWidth =
    !myDayOpen && !activeFolder && activeNote && !activeLocked
      ? activeNote.pageWidth ?? prefs.defaultPageWidth
      : undefined;
  const effectivePageSheet =
    !myDayOpen &&
    !activeFolder &&
    activeNote &&
    !activeLocked &&
    activePageType === 'note'
      ? activeNote.pageSheet ?? prefs.defaultSheetStyle
      : undefined;

  const pageQuickMenuNote = useMemo(
    () =>
      pageQuickMenu
        ? notes.find((n) => n.id === pageQuickMenu.noteId && !n.trashedAt) ?? null
        : null,
    [notes, pageQuickMenu],
  );

  const pageSettingsNote = useMemo(
    () =>
      pageSettingsAnchor
        ? notes.find((n) => n.id === pageSettingsAnchor.noteId && !n.trashedAt) ?? null
        : null,
    [notes, pageSettingsAnchor],
  );

  useEffect(() => {
    if (pageQuickMenu && !pageQuickMenuNote) {
      setPageQuickMenu(null);
    }
    if (pageSettingsAnchor && !pageSettingsNote) {
      setPageSettingsAnchor(null);
    }
  }, [pageQuickMenu, pageQuickMenuNote, pageSettingsAnchor, pageSettingsNote]);

  const effectiveSidebarOpen = prefs.sidebarOpen && !focusMode && !panelAutoHidden;

  // Desktop side panel: animate the toggle (not the focus-mode hide, which
  // changes the whole layout at once).
  const panelMotionRef = useRef({ open: effectiveSidebarOpen, focus: focusMode });
  useLayoutEffect(() => {
    const before = panelMotionRef.current;
    panelMotionRef.current = { open: effectiveSidebarOpen, focus: focusMode };
    if (before.open === effectiveSidebarOpen || before.focus !== focusMode) return;
    if (isMobileScreen || !appStageRef.current) return;
    animatePanelToggle(appStageRef.current, effectiveSidebarOpen);
  }, [effectiveSidebarOpen, focusMode, isMobileScreen]);
  const showStudyPdfPane = Boolean(
    !focusMode && !myDayOpen && !activeFolder && studyPdfTarget && activeNote,
  );
  const showSecondaryPane = Boolean(
    !showStudyPdfPane &&
      !focusMode &&
      !myDayOpen &&
      !activeFolder &&
      secondaryNote &&
      activeNote &&
      secondaryNote.id !== activeNote.id,
  );
  // 'read' is only used internally for read-only / locked notes.
  const effectiveViewMode: ViewMode | 'read' = readOnly
    ? 'read'
    : isEditLocked && activePageType === 'note'
      ? 'read'
      : prefs.viewMode;

  useEffect(() => {
    setFindBar((prev) => (prev.open ? { open: false, replace: false } : prev));
  }, [activeNoteId, activeFolderId, myDayOpen]);

  const handleJumpToOutlineItem = useCallback(
    (lineIndex: number, ordinalIndex: number) => {
      const stageRoot = stageWrapRef.current;
      const previewEl = stageRoot?.querySelector<HTMLElement>(
        `.markdown-preview [data-outline-ord="${ordinalIndex}"]`,
      );
      if (effectiveViewMode === 'read' && previewEl) {
        previewEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        previewEl.classList.remove('pore-outline-flash');
        void previewEl.offsetWidth;
        previewEl.classList.add('pore-outline-flash');
        window.setTimeout(() => previewEl.classList.remove('pore-outline-flash'), 1100);
        return;
      }
      editorHandleRef.current?.scrollToLine?.(lineIndex);
    },
    [effectiveViewMode],
  );

  const handleRevealFindMatch = useCallback(
    (span: FindMatchSpan) => {
      editorHandleRef.current?.revealMatch?.(span.start, span.end);
    },
    [],
  );

  const handlePaintFind = useCallback((query: string, current: FindMatchSpan | null) => {
    editorHandleRef.current?.paintFind?.(query, current);
  }, []);

  // Closing the find bar puts the caret on the match it was showing, as browsers do.
  const handleCloseFind = useCallback((current: FindMatchSpan | null) => {
    setFindBar((prev) => ({ ...prev, open: false }));
    if (current) editorHandleRef.current?.revealMatch?.(current.start, current.end, { select: true });
  }, []);

  const handleRestoreVersionSnapshot = useCallback(
    async (snap: DecodedVersionSnapshot) => {
      const targetNote =
        (historyTargetId ? notes.find((n) => n.id === historyTargetId) : null) ?? activeNote;
      if (!targetNote || readOnly || targetNote.lockedEdit) return;
      await saveNoteVersionSnapshot(targetNote, 'pre-restore');
      pushFallbackHistorySnap(targetNote);
      updateNote(targetNote.id, {
        title: snap.title,
        content: snap.content,
      });
      recordActivity({
        category: 'note',
        action: 'Versão anterior restaurada',
        detail: `${snap.wordCount} palavras`,
        noteId: targetNote.id,
        noteTitle: getSafeActivityNoteLabel(targetNote, unlockedIds),
      });
      showFeedback('Versão anterior restaurada');
    },
    [
      activeNote,
      historyTargetId,
      notes,
      pushFallbackHistorySnap,
      readOnly,
      showFeedback,
      unlockedIds,
      updateNote,
    ],
  );

  const handleApplyImageStudio = useCallback(
    async (result: { blob: Blob; summary: string; asCopy: boolean }) => {
      if (!imageStudioTarget || readOnly) return;
      const targetNote = notes.find((n) => n.id === imageStudioTarget.noteId);
      if (!targetNote || targetNote.lockedEdit || isNoteLocked(targetNote)) return;

      await saveNoteVersionSnapshot(targetNote, 'pre-image-edit');
      pushFallbackHistorySnap(targetNote);

      const meta = await saveMediaFile(result.blob, 'imagem-editada.png', targetNote.id);
      const nextUrl = `media:${meta.id}`;
      const parsed = parseContentToBlocks(targetNote.content);

      let gifCursor = 0;
      let matchIdx = parsed.findIndex((blk) => {
        if (blk.type !== 'gif') return false;
        const hit = gifCursor === imageStudioTarget.gifIndex;
        gifCursor += 1;
        return hit;
      });
      if (matchIdx === -1) {
        matchIdx = parsed.findIndex(
          (blk) => blk.type === 'gif' && blk.url === imageStudioTarget.url,
        );
      }

      let nextBlocks = parsed;
      if (matchIdx !== -1) {
        const current = parsed[matchIdx];
        if (current.type === 'gif') {
          if (result.asCopy) {
            const copyAlt = current.alt ? `${current.alt} (editada)` : 'editada';
            const copyBlk = createImageBlock(nextUrl, copyAlt, current.size, current.align);
            nextBlocks = [
              ...parsed.slice(0, matchIdx + 1),
              copyBlk,
              ...parsed.slice(matchIdx + 1),
            ];
          } else {
            nextBlocks = parsed.map((blk, i) =>
              i === matchIdx && blk.type === 'gif' ? { ...blk, url: nextUrl } : blk,
            );
          }
        }
      } else {
        nextBlocks = [
          ...parsed,
          createImageBlock(nextUrl, imageStudioTarget.alt || 'editada', 'md', 'left'),
        ];
      }

      updateNote(targetNote.id, { content: serializeBlocksToContent(nextBlocks) });
      recordActivity({
        category: 'media',
        action: result.asCopy
          ? 'Cópia de imagem editada inserida'
          : 'Imagem editada aplicada',
        detail: result.summary,
        noteId: targetNote.id,
        noteTitle: getSafeActivityNoteLabel(targetNote, unlockedIds),
      });
      showFeedback(
        result.asCopy
          ? `Cópia inserida (${result.summary})`
          : `Imagem atualizada (${result.summary})`,
      );
    },
    [
      imageStudioTarget,
      isNoteLocked,
      notes,
      pushFallbackHistorySnap,
      readOnly,
      showFeedback,
      unlockedIds,
      updateNote,
    ],
  );

  const handleBatchReplace = useCallback(
    async (patches: BatchReplacePatch[], query: string, replacement: string) => {
      if (readOnly || patches.length === 0) return;
      let totalCount = 0;
      for (const patch of patches) {
        const target = notes.find((n) => n.id === patch.noteId);
        if (!target || target.lockedEdit || isNoteLocked(target)) continue;
        await saveNoteVersionSnapshot(target, 'pre-restore');
        pushFallbackHistorySnap(target);
        updateNote(target.id, { title: patch.title, content: patch.content });
        totalCount += patch.replacements;
      }
      if (totalCount > 0) {
        recordActivity({
          category: 'edit',
          action: `Substituição em massa (${totalCount}×)`,
          detail: `"${query}" → "${replacement}" em ${patches.length} página(s)`,
        });
        showFeedback(
          `${totalCount} substituição(ões) em ${patches.length} página(s)`,
        );
      }
    },
    [isNoteLocked, notes, pushFallbackHistorySnap, readOnly, showFeedback, updateNote],
  );

  const handleTogglePageQuickMenu = useCallback((noteId: string, rect: DOMRect) => {
    setPageQuickMenu((prev) =>
      prev?.noteId === noteId
        ? null
        : {
            noteId,
            rect: {
              top: rect.top,
              left: rect.left,
              right: rect.right,
              bottom: rect.bottom,
            },
          },
    );
  }, []);

  const handleOpenPageSettings = useCallback(
    (noteId: string, initialTab: 'general' | 'links' | 'share' = 'general') => {
      setPageQuickMenu(null);
      setPageSettingsAnchor({ noteId, initialTab });
    },
    [],
  );

  const handleChangeActiveFont = useCallback(
    (font: typeof prefs.font) => {
      if (activeNote && activeNote.pageFont) {
        updateNote(activeNote.id, { pageFont: font });
      } else {
        setFont(font);
      }
    },
    [activeNote, prefs, setFont, updateNote],
  );
  const childSubpages = useMemo(() => {
    if (!activeNote) return [];
    return activeNotes.filter((n) => n.parentId === activeNote.id);
  }, [activeNotes, activeNote]);
  const pageCreateHeading = useMemo(() => {
    if (!pageCreateTarget) return undefined;
    if (pageCreateTarget.kind === 'root') return undefined;
    if (pageCreateTarget.kind === 'subpage') {
      const parent = notes.find((n) => n.id === pageCreateTarget.parentId);
      return `Nova subpágina em "${parent?.title.trim() || 'Sem título'}"`;
    }
    if (pageCreateTarget.kind === 'folder') {
      const folder = folders.find((f) => f.id === pageCreateTarget.folderId);
      return `Nova página em "${folder?.name || 'Pasta'}"`;
    }
    const cat = categories.find((c) => c.id === pageCreateTarget.categoryId);
    const parentFolder = cat?.folderId
      ? folders.find((f) => f.id === cat.folderId)
      : null;
    const pathName = [parentFolder?.name, cat?.name].filter(Boolean).join(' / ');
    return `Nova página em "${pathName || 'Categoria'}"`;
  }, [categories, folders, notes, pageCreateTarget]);
  const pinModalNote = pinModal ? notes.find((n) => n.id === pinModal.noteId) ?? null : null;
  const pinModalSubpageCount = pinModal
    ? getDescendantIds(notes, pinModal.noteId).length
    : 0;

  const stageMotionKey = myDayOpen
    ? libraryScreen
      ? `stage:library:${libraryScreen}`
      : 'stage:myday'
    : activeFolder
      ? `stage:folder:${activeFolder.id}`
      : !activeNote
        ? 'stage:empty'
        : activeLocked
          ? `stage:locked:${activeNote.id}`
          : `stage:note:${activeNote.id}:${activePageType}:${effectiveViewMode}`;

  /** Back or forward through the history, for the page about to be shown (used once). */
  const takeStageDirection = useCallback(() => {
    const nav = stageNavDirRef.current;
    stageNavDirRef.current = null;
    return nav && performance.now() - nav.at < 1000 ? nav.dir : null;
  }, []);

  const stageFallback = (
    <div className="stage-loading" aria-busy="true">
      <span className="stage-loading-dot" />
    </div>
  );

  const workspaceClass = [
    'workspace',
    isTyping && !focusMode && prefs.dimChromeWhenTyping ? 'workspace--typing' : '',
    focusMode ? 'workspace--focus' : '',
    isEditLocked ? 'workspace--edit-locked' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const toastMessage = lastDeleted
    ? lastDeleted.notes.length === 1
      ? `Nota "${lastDeleted.notes[0].title.trim() || 'Sem título'}" movida para a lixeira`
      : `${lastDeleted.notes.length} notas movidas para a lixeira`
    : lastArchived
      ? lastArchived.message
      : feedbackToast;

  const activeNoteDisableExtensions =
    Boolean(activeNote?.lock) && prefs.blockExtensionsOnLockedNotes;
  const effectiveActiveSpellCheck = prefs.spellCheck && !activeNoteDisableExtensions;
  const secondaryNoteDisableExtensions =
    Boolean(secondaryNote?.lock) && prefs.blockExtensionsOnLockedNotes;
  const effectiveSecondarySpellCheck = prefs.spellCheck && !secondaryNoteDisableExtensions;

  /* ───────────── Right-click menus (Discord-style) ───────────── */

  const buildMoveToMenu = (note: Note): MenuEntry[] => {
    const here = (folderId: string | null, categoryId: string | null) =>
      (note.folderId ?? null) === folderId && (note.categoryId ?? null) === categoryId;
    const entries: MenuEntry[] = [
      {
        label: 'Páginas (sem pasta)',
        checked: here(null, null) && !note.parentId,
        disabled: here(null, null) && !note.parentId,
        onSelect: () => {
          moveNoteToContainer(note.id, null, null);
          showFeedback('Página movida para Páginas');
        },
      },
    ];
    for (const folder of activeFolders) {
      entries.push({
        label: folder.name,
        icon: folder.icon ? <NoteIcon value={folder.icon} size={12} /> : <FolderIcon size={14} />,
        checked: here(folder.id, null),
        disabled: here(folder.id, null),
        onSelect: () => {
          moveNoteToContainer(note.id, folder.id, null);
          showFeedback(`Página movida para ${folder.name}`);
        },
      });
      for (const cat of categories.filter((c) => c.folderId === folder.id)) {
        entries.push({
          label: `${folder.name} › ${cat.name}`,
          icon: <LayersIcon size={14} />,
          checked: here(folder.id, cat.id),
          disabled: here(folder.id, cat.id),
          onSelect: () => {
            moveNoteToContainer(note.id, folder.id, cat.id);
            showFeedback(`Página movida para ${cat.name}`);
          },
        });
      }
    }
    for (const cat of categories.filter((c) => !c.folderId)) {
      entries.push({
        label: cat.name,
        icon: <LayersIcon size={14} />,
        checked: here(null, cat.id),
        disabled: here(null, cat.id),
        onSelect: () => {
          moveNoteToContainer(note.id, null, cat.id);
          showFeedback(`Página movida para ${cat.name}`);
        },
      });
    }
    return entries;
  };

  /** Everything you can do to a page; reused by the sidebar, tabs and blank areas. */
  const buildNoteMenu = (
    noteId: string,
    opts: { includeOpen?: boolean } = {},
  ): MenuEntry[] => {
    const note = notes.find((n) => n.id === noteId);
    if (!note) return [];
    if (note.trashedAt) {
      return [
        { kind: 'label', label: 'Na lixeira' },
        { label: 'Restaurar', icon: <ArchiveRestoreIcon size={14} />, onSelect: () => {
            restoreNoteFromTrash(note.id);
            showFeedback('Página restaurada da lixeira');
          } },
      ];
    }
    const isLocked = Boolean(note.lock) && !unlockedIds.has(note.id);
    const title = isLocked && note.lock?.hideTitle ? 'Página privada' : note.title.trim() || 'Sem título';
    const isOpenHere = activeNoteId === note.id && !activeFolderId && !myDayOpen;
    const editable = !readOnly;
    return [
      opts.includeOpen !== false && {
        label: 'Abrir',
        disabled: isOpenHere,
        onSelect: () => handleSelectNote(note.id),
      },
      opts.includeOpen !== false && {
        label: secondaryNoteId === note.id ? 'Fechar painel lateral' : 'Abrir ao lado',
        icon: <SplitPaneIcon size={14} />,
        onSelect: () => handleToggleSideBySide(note.id),
      },
      { kind: 'separator' },
      editable && {
        label: 'Nova subpágina',
        icon: <PlusIcon size={14} />,
        onSelect: () => handleCreateSubpage(note.id),
      },
      editable && {
        label: note.pinned ? 'Desafixar' : 'Fixar no topo',
        icon: <PinIcon size={14} />,
        onSelect: () => togglePin(note.id),
      },
      editable && !isLocked && {
        label: 'Alterar ícone…',
        onSelect: () =>
          setEmojiPicker({ open: true, mode: 'icon', initialTab: 'icons', targetNoteId: note.id }),
      },
      editable && {
        label: 'Mover para',
        submenu: buildMoveToMenu(note),
      },
      { kind: 'separator' },
      !isLocked && {
        label: 'Copiar link interno',
        shortcut: '[[ ]]',
        onSelect: () =>
          void copyText(`[[${title}]]`).then((ok) =>
            showFeedback(ok ? 'Link [[…]] copiado' : 'Não foi possível copiar'),
          ),
      },
      editable && !isLocked && {
        label: note.lock ? 'Duplicar com proteção' : 'Duplicar',
        icon: <CopyIcon size={14} />,
        onSelect: () => {
          setActiveFolderId(null);
          setMyDayOpen(false);
          void duplicateNote(note.id).catch(err => showFeedback(err instanceof Error ? err.message : 'Falha ao duplicar'));
        },
      },
      !isLocked && {
        label: 'Exportar .md',
        icon: <DownloadIcon size={14} />,
        onSelect: () => {
          exportNoteAsMarkdown(note);
          showFeedback('Arquivo .md exportado');
        },
      },
      !isLocked && {
        label: 'Histórico de versões',
        onSelect: () => {
          setHistoryTargetId(note.id);
          setHistoryOpen(true);
        },
      },
      { kind: 'separator' },
      editable &&
        (note.lock
          ? isLocked
            ? false
            : { label: 'Trancar agora', icon: <LockIcon size={14} />, onSelect: () => handleLockNoteWithFeedback(note.id) }
          : {
              label: 'Proteger com PIN…',
              icon: <LockIcon size={14} />,
              onSelect: () => setPinModal({ noteId: note.id, mode: 'set' }),
            }),
      { kind: 'separator' },
      editable &&
        (note.archived
          ? { label: 'Desarquivar', icon: <ArchiveRestoreIcon size={14} />, onSelect: () => handleUnarchiveNote(note.id) }
          : { label: 'Arquivar', icon: <ArchiveIcon size={14} />, onSelect: () => handleArchiveNoteWithUndo(note.id) }),
      editable && {
        label: 'Mover para a lixeira',
        icon: <TrashIcon size={14} />,
        danger: true,
        onSelect: () => deleteNote(note.id),
      },
    ].filter(Boolean) as MenuEntry[];
  };

  const buildTabMenu = (noteId: string): MenuEntry[] => {
    const idx = openTabIds.indexOf(noteId);
    return [
      { label: 'Fechar aba', shortcut: 'Ctrl+W', onSelect: () => handleCloseTab(noteId) },
      { label: 'Reabrir aba fechada', shortcut: 'Ctrl+Shift+T', onSelect: reopenTab },
      {
        label: 'Fechar outras abas',
        disabled: openTabIds.length <= 1,
        onSelect: () => {
          setOpenTabIds([noteId]);
          if (secondaryNoteId && secondaryNoteId !== noteId) setSecondaryNoteId(null);
          if (activeNoteId !== noteId) handleSelectNote(noteId);
        },
      },
      {
        label: 'Fechar abas à direita',
        disabled: idx < 0 || idx >= openTabIds.length - 1,
        onSelect: () => {
          const keep = openTabIds.slice(0, idx + 1);
          setOpenTabIds(keep);
          if (secondaryNoteId && !keep.includes(secondaryNoteId)) setSecondaryNoteId(null);
          if (activeNoteId && !keep.includes(activeNoteId)) handleSelectNote(noteId);
        },
      },
      { kind: 'separator' },
      ...buildNoteMenu(noteId),
    ];
  };

  useFallbackContextMenu((target) => {
    if (target.closest('.ctx-menu, .modal, [role="dialog"]')) return [];
    const pageItems =
      activeNote && !activeFolderId && !myDayOpen ? buildNoteMenu(activeNote.id, { includeOpen: false }) : [];
    return [
      !readOnly && {
        label: 'Nova nota',
        icon: <FilePlusIcon size={14} />,
        shortcut: 'Ctrl+T',
        onSelect: () => handleCreateNote(),
      },
      !readOnly && {
        label: 'Nova página',
        submenu: PAGE_TYPE_LIST.map((meta) => ({
          label: meta.label,
          icon: <PageTypeIcon type={meta.type} size={14} />,
          onSelect: () => handleCreatePageOfType(meta.type),
        })),
      },
      { label: 'Buscar e comandos', icon: <SearchIcon size={14} />, shortcut: 'Ctrl+K', onSelect: () => setPaletteOpen(true) },
      { label: 'Meu Dia', icon: <TodayIcon size={14} />, shortcut: 'Alt+H', onSelect: handleOpenMyDay },
      { label: 'Livros (Estante)', icon: <BookOpenIcon size={14} />, onSelect: () => handleOpenLibrary('books') },
      { label: 'Galeria', icon: <ImageIcon size={14} />, onSelect: () => handleOpenLibrary('gallery') },
      { label: 'Arquivos', icon: <FolderIcon size={14} />, onSelect: () => handleOpenLibrary('files') },
      pageItems.length > 0 && { kind: 'separator' },
      pageItems.length > 0 && { label: 'Esta página', submenu: pageItems },
      { kind: 'separator' },
      {
        label: effectiveSidebarOpen ? 'Esconder barra lateral' : 'Mostrar barra lateral',
        shortcut: 'Ctrl+\\',
        onSelect: handleToggleSidebar,
      },
      { label: focusMode ? 'Sair do modo foco' : 'Modo foco', onSelect: toggleFocusMode },
      { label: 'Alternar tema claro/escuro', onSelect: handleThemeToggle },
      { kind: 'separator' },
      { label: 'Configurações', icon: <SettingsIcon size={14} />, shortcut: 'Ctrl+,', onSelect: () => setAppSettingsOpen(true) },
    ].filter(Boolean) as MenuEntry[];
  });

  const driveCloudTitle =
    driveStatus.phase === 'syncing'
      ? 'Sincronizando com o Google Drive…'
      : driveStatus.phase === 'needs-auth'
        ? 'Google Drive: entre de novo para continuar'
        : driveStatus.phase === 'error'
          ? `Google Drive: ${driveStatus.lastError ?? 'erro'}`
          : driveStatus.pending
            ? 'Google Drive: alterações aguardando envio'
            : driveStatus.lastSyncAt
              ? `Google Drive: sincronizado ${formatRelativeTime(driveStatus.lastSyncAt)}`
              : 'Google Drive';
  const calendarActive = !myDayOpen && getNotePageType(activeNote) === 'calendar';
  // The rail replaces the sidebar's own shortcuts on desktop; phones keep the
  // bottom nav, and focus mode hides all chrome.
  const showRail = !isMobileScreen && !focusMode;
  // Without the rail, or on a page with a theme of its own, the top of the window changes
  // colour: what the system draws around it follows.
  useEffect(() => {
    syncWindowFrame();
  }, [showRail, effectivePageThemeOverride]);
  // With the rail, the galaxy fills the stage card like any other view, so
  // going anywhere else from the rail closes it first.
  const leaveGalaxy = (go: () => void) => () => {
    setGraphOpen(false);
    go();
  };

  return (
    <div
      className={`app-shell${showRail ? ' app-shell--rail' : ''}${showRail && prefs.railLabels ? ' app-shell--rail-labels' : ''}`}
      lang={resolvedSpellLang}
      spellCheck={prefs.spellCheck}
    >
      {showRail && (
        <AppRail
          panelOpen={effectiveSidebarOpen && !graphOpen}
          sideView={prefs.sideView}
          onSelectSideView={(view) =>
            graphOpen
              ? leaveGalaxy(() => handleSelectSideView(view, { keepOpen: true }))()
              : handleSelectSideView(view)
          }
          readOnly={readOnly}
          theme={prefs.theme}
          myDayOpen={myDayShown && !graphOpen}
          myDayPendingCount={myDayPendingCount}
          calendarActive={calendarActive && !graphOpen}
          galleryActive={myDayOpen && libraryScreen === 'gallery' && !graphOpen}
          filesActive={myDayOpen && libraryScreen === 'files' && !graphOpen}
          galaxyOpen={graphOpen}
          unlockedProtectedCount={unlockedProtectedCount}
          cloudPhase={driveStatus.phase}
          cloudTitle={driveCloudTitle}
          onOpenMyDay={leaveGalaxy(handleOpenMyDay)}
          onOpenCalendar={leaveGalaxy(handleOpenCalendar)}
          onOpenGallery={leaveGalaxy(() => handleOpenLibrary('gallery'))}
          onOpenFiles={leaveGalaxy(() => handleOpenLibrary('files'))}
          onOpenGraph={() => setGraphOpen((prev) => !prev)}
          onToggleTheme={handleThemeToggle}
          onOpenSettings={leaveGalaxy(() => setAppSettingsOpen(true))}
          onOpenSync={() => setDesktopSyncOpen(true)}
          onLockAll={handleLockAllWithFeedback}
          showLabels={prefs.railLabels}
          hiddenItems={prefs.railHidden}
          showBadge={prefs.railBadge}
        />
      )}
      <div ref={appStageRef} className="app-stage">
      <Sidebar
        open={effectiveSidebarOpen}
        readOnly={readOnly}
        railMode={showRail}
        sideView={prefs.sideView}
        sideViewTitle={SIDE_VIEW_TITLES[prefs.sideView]}
        sideViewContent={
          showRail && effectiveSidebarOpen ? (
            prefs.sideView === 'search' ? (
              <SearchView
                results={filteredNotes}
                query={searchQuery}
                tag={selectedTag}
                allTags={allTags}
                unlockedIds={unlockedIds}
                activeNoteId={activeNoteId}
                focusToken={sideSearchFocus}
                onQueryChange={setSearchQuery}
                onTagChange={setSelectedTag}
                onSelectNote={handleSelectNote}
              />
            ) : prefs.sideView === 'books' ? (
              <BooksView
                notes={activeNotes}
                unlockedIds={unlockedIds}
                activeNoteId={activeNoteId}
                readOnly={readOnly}
                onSelectNote={handleSelectNote}
                onOpenFull={() => handleOpenLibrary('books')}
                onImportEpubFiles={(files) => void handleImportEpubFiles(files)}
                onCreateBookFromMeta={handleCreateBookFromMeta}
                onNotify={showFeedback}
              />
            ) : null
          ) : null
        }
        notes={showRail ? activeNotes : filteredNotes}
        allNotes={activeNotes}
        archivedNotes={archivedNotes}
        trashedNotes={trashedNotes}
        folders={activeFolders}
        archivedFolders={archivedFolders}
        categories={categories}
        activeNoteId={activeNoteId}
        activeFolderId={activeFolderId}
        myDayOpen={myDayOpen}
        myDayPendingCount={myDayPendingCount}
        unlockedProtectedCount={unlockedProtectedCount}
        unlockedIds={unlockedIds}
        searchQuery={showRail ? '' : searchQuery}
        selectedTag={showRail ? null : selectedTag}
        allTags={allTags}
        createPromptTrigger={sidebarCreatePrompt}
        onOpenMyDay={handleOpenMyDay}
        onOpenCalendar={handleOpenCalendar}
        onOpenBooks={() => handleOpenLibrary('books')}
        calendarActive={calendarActive}
        booksActive={myDayOpen && libraryScreen === 'books'}
        cloudPhase={driveStatus.phase}
        cloudTitle={driveCloudTitle}
        onOpenSync={() => {
          if (isMobileScreen) setSidebarOpen(false);
          setDesktopSyncOpen(true);
        }}
        onOpenTemplates={() => {
          setPageCreateTab('templates');
          setPageCreateTarget({ kind: 'root' });
        }}
        onOpenAppSettings={() => {
          if (isMobileScreen) setSidebarOpen(false);
          setAppSettingsOpen(true);
        }}
        onLockAll={handleLockAllWithFeedback}
        onSearchChange={setSearchQuery}
        onSelectTag={setSelectedTag}
        onSelectNote={handleSelectNote}
        onSelectFolder={handleSelectFolder}
        onCreateNote={handleCreatePageOfType}
        onOpenCreatePageInFolder={(folderId) => {
          setPageCreateTab('types');
          setPageCreateTarget({ kind: 'folder', folderId });
        }}
        onOpenCreatePageInCategory={(categoryId, folderId) => {
          setPageCreateTab('types');
          setPageCreateTarget({ kind: 'category', categoryId, folderId });
        }}
        onDeleteNote={deleteNote}
        onRestoreFromTrash={(id) => {
          restoreNoteFromTrash(id);
          showFeedback('Página restaurada da lixeira');
        }}
        onPermanentlyDeleteNote={(id) => {
          permanentlyDeleteNote(id);
          showFeedback('Página excluída permanentemente');
        }}
        onEmptyTrash={() => {
          emptyTrash();
          showFeedback('Lixeira esvaziada');
        }}
        onUnarchiveNote={handleUnarchiveNote}
        pageSettingsNoteId={pageQuickMenu?.noteId ?? pageSettingsAnchor?.noteId ?? null}
        onOpenPageSettings={(noteId, rect) => handleTogglePageQuickMenu(noteId, rect)}
        onBatchPin={togglePinBatch}
        onBatchExport={(ids) => {
          exportNotesBatch(ids);
          showFeedback('Notas exportadas');
        }}
        onBatchDelete={deleteNotesBatch}
        onBatchArchive={handleArchiveNotesBatchWithUndo}
        onBatchMove={(ids, folderId, categoryId) => {
          moveNotesBatchToContainer(ids, folderId, categoryId);
          showFeedback(
            ids.length === 1 ? 'Página movida' : `${ids.length} páginas movidas`,
          );
        }}
        onCreateFolder={(name, parentId) => createWorkspaceFolder(name, parentId)}
        onRenameFolder={renameWorkspaceFolder}
        onOpenFolderIconPicker={readOnly ? undefined : handleOpenFolderIconPicker}
        onToggleFolderCollapse={toggleWorkspaceFolderCollapse}
        onMoveFolder={moveWorkspaceFolder}
        onDeleteFolder={handleDeleteWorkspaceFolder}
        onArchiveFolder={handleArchiveFolderWithUndo}
        onUnarchiveFolder={handleUnarchiveFolder}
        onImportProject={readOnly ? undefined : handleTriggerImportProject}
        onExportProject={(folderId) => void handleExportProject(folderId)}
        onCreateCategory={(name, folderId) => createWorkspaceCategory(name, folderId)}
        onRenameCategory={renameWorkspaceCategory}
        onToggleCategoryCollapse={toggleWorkspaceCategoryCollapse}
        onMoveCategory={moveWorkspaceCategory}
        onDeleteCategory={handleDeleteWorkspaceCategory}
        onMoveNote={moveNoteToContainer}
        onCloseMobile={() => setSidebarOpen(false)}
        buildNoteMenu={buildNoteMenu}
      />

      <main
        className={workspaceClass}
        data-page-width={effectivePageWidth}
        data-page-theme={effectivePageThemeOverride}
        data-page-sheet={effectivePageSheet}
        onMouseMove={handleMouseMoveWorkspace}
      >
        {focusMode && (
          <button
            type="button"
            className="focus-exit-pill"
            onClick={() => setFocusMode(false)}
            title="Sair do modo foco (Esc)"
          >
            <ExitFocusIcon size={14} />
            <span>Esc</span>
          </button>
        )}

        {!readOnly && (vaultFailed || mirrorWarning) && (
          <button type="button" className="save-error-pill" onClick={() => setDesktopSyncOpen(true)}>
            <span role="status">{vaultFailed ? 'Falha no cofre em disco' : mirrorWarning} · Ver detalhes</span>
          </button>
        )}
        {!bookReading && (
          <TopBar
            isMobile={isMobileScreen}
            railMode={showRail}
            sidebarOpen={effectiveSidebarOpen}
            saveState={saveState}
            backupDueDays={
              !readOnly && notes.length > 0 && daysSinceBackup >= BACKUP_REMINDER_DAYS
                ? daysSinceBackup
                : null
            }
            readOnly={readOnly}
            viewMode={prefs.viewMode}
            theme={prefs.theme}
            focusMode={focusMode}
            hasActiveNote={Boolean(activeNote)}
            activeNote={activeNote}
            ancestors={ancestors}
            folderPath={folderPath}
            category={activeCategory}
            activeFolder={activeFolder}
            myDayOpen={myDayOpen}
            screenTitle={
              libraryScreen === 'books'
                ? 'Livros'
                : libraryScreen === 'gallery'
                  ? 'Galeria'
                  : libraryScreen === 'files'
                    ? 'Arquivos'
                    : undefined
            }
            unlockedProtectedCount={unlockedProtectedCount}
            isPinned={Boolean(activeNote?.pinned)}
            isProtected={activeProtected}
            isLocked={activeLocked}
            onToggleSidebar={handleToggleSidebar}
            onSelectNote={handleSelectNote}
            onSelectFolder={handleSelectFolder}
            onChangeViewMode={setViewMode}
            onTogglePin={() => activeNote && togglePin(activeNote.id)}
            onToggleFocus={toggleFocusMode}
            onToggleTheme={handleThemeToggle}
            onLockNow={() => activeNote && handleLockNoteWithFeedback(activeNote.id)}
            onLockAll={handleLockAllWithFeedback}
            onOpenPinModal={(mode) => {
              if (activeNote) setPinModal({ noteId: activeNote.id, mode });
            }}
            onOpenPalette={() => setPaletteOpen(true)}
            onExportBackup={handleExportBackup}
            canGoBack={validBackIndex >= 0}
            canGoForward={validForwardIndex >= 0}
            onGoBack={handleNavBack}
            onGoForward={handleNavForward}
            onOpenGraph={() => setGraphOpen(true)}
            onOpenHistory={() => {
              setHistoryTargetId(null);
              setHistoryOpen(true);
            }}
            onNotify={showFeedback}
            isPageSettingsOpen={Boolean(
              activeNote &&
                (pageQuickMenu?.noteId === activeNote.id ||
                  pageSettingsAnchor?.noteId === activeNote.id),
            )}
            onOpenPageSettings={(rect) =>
              activeNote && handleTogglePageQuickMenu(activeNote.id, rect)
            }
            onOpenAppSettings={() => setAppSettingsOpen(true)}
            studyRecallMode={studyRecallMode}
            onToggleStudyRecall={() => setStudyRecallMode((prev) => !prev)}
            cloudPhase={driveStatus.phase}
            cloudPending={driveStatus.pending}
            cloudTitle={driveCloudTitle}
            onOpenSync={() => setDesktopSyncOpen(true)}
          />
        )}

        {prefs.showTabsBar &&
          !isMobileScreen &&
          !focusMode &&
          !myDayOpen &&
          !activeFolder &&
          openTabs.length > 1 && (
            <WorkspaceTabsBar
              tabs={openTabs}
              activeNoteId={activeNoteId}
              secondaryNoteId={showSecondaryPane ? secondaryNote?.id ?? null : null}
              unlockedIds={unlockedIds}
              onSelectNote={handleSelectNote}
              onCloseTab={handleCloseTab}
              onOpenSideBySide={handleToggleSideBySide}
              onCreateNote={readOnly ? undefined : handleCreateNote}
              buildTabMenu={buildTabMenu}
            />
          )}

        {readOnly && (
          <div className="archived-banner readonly-banner" role="status">
            <span className="archived-banner-text">
              <span>Modo leitura sincronizado — outra janela está editando este espaço.</span>
            </span>
            {onRequestWriteAccess && (
              <div className="archived-banner-actions">
                <button
                  type="button"
                  className="spec-chip"
                  onClick={() => onRequestWriteAccess(false)}
                >
                  <span>Assumir edição nesta janela</span>
                </button>
              </div>
            )}
          </div>
        )}

        {!readOnly && !myDayOpen && !activeFolder && activeNote && activeTrashed && (
          <div className="archived-banner trashed-banner" role="status">
            <span className="archived-banner-text">
              <TrashIcon size={14} />
              <span>Esta página está na lixeira (exclusão automática após 30 dias).</span>
            </span>
            <div className="archived-banner-actions">
              <button
                type="button"
                className="spec-chip"
                onClick={() => {
                  restoreNoteFromTrash(activeNote.id);
                  showFeedback('Página restaurada da lixeira');
                }}
              >
                <ArchiveRestoreIcon size={12} />
                <span>Restaurar</span>
              </button>
              <button
                type="button"
                className="spec-chip"
                onClick={() => {
                  const label = activeNote.title.trim() || 'Sem título';
                  if (window.confirm(`Excluir "${label}" permanentemente?`)) {
                    permanentlyDeleteNote(activeNote.id);
                    showFeedback('Página excluída permanentemente');
                  }
                }}
              >
                <TrashIcon size={12} />
                <span>Excluir permanentemente</span>
              </button>
            </div>
          </div>
        )}

        {!readOnly && !myDayOpen && !activeFolder && activeNote && activeArchived && !activeTrashed && (
          <div className="archived-banner" role="status">
            <span className="archived-banner-text">
              <ArchiveIcon size={14} />
              <span>Esta página está arquivada.</span>
            </span>
            <div className="archived-banner-actions">
              <button
                type="button"
                className="spec-chip"
                onClick={() => handleUnarchiveNote(activeNote.id)}
              >
                <ArchiveRestoreIcon size={12} />
                <span>Restaurar</span>
              </button>
              <button
                type="button"
                className="spec-chip"
                onClick={() => deleteNote(activeNote.id)}
              >
                <TrashIcon size={12} />
                <span>Mover para lixeira</span>
              </button>
            </div>
          </div>
        )}

        {!readOnly &&
          !myDayOpen &&
          !activeFolder &&
          activeNote &&
          !activeLocked &&
          isEditLocked && (
            <div className="archived-banner" role="status">
              <span className="archived-banner-text">
                <LockIcon size={14} />
                <span>Edição travada nesta página para evitar alterações acidentais.</span>
              </span>
              <div className="archived-banner-actions">
                <button
                  type="button"
                  className="spec-chip"
                  onClick={() => {
                    updateNote(activeNote.id, { lockedEdit: false });
                    showFeedback('Edição destravada');
                  }}
                >
                  <UnlockIcon size={12} />
                  <span>Destravar edição</span>
                </button>
              </div>
            </div>
          )}

        {!readOnly &&
          !myDayOpen &&
          !activeFolder &&
          activeNote &&
          !activeLocked &&
          !isEditLocked &&
          activePageType === 'note' &&
          prefs.showFormatToolbar &&
          effectiveViewMode !== 'read' && (
            <FormatToolbar
              font={effectiveNoteFont}
              fontSize={prefs.fontSize}
              onChangeFont={handleChangeActiveFont}
              onStepFontSize={stepFontSize}
              onFormatInline={handleFormatInline}
              onInsertBlock={handleInsertBlock}
              onUndo={handleGlobalUndo}
              onRedo={handleGlobalRedo}
              onOpenReviewer={() => setReviewerOpen(true)}
            />
          )}

        {          !myDayOpen &&
          !activeFolder &&
          activeNote &&
          !activeLocked &&
          activePageType === 'note' && (
            <NoteFindBar
              open={findBar.open}
              replaceExpanded={findBar.replace}
              readOnly={readOnly}
              content={activeNote.content}
              onToggleReplace={() =>
                setFindBar((prev) => ({ ...prev, replace: !prev.replace }))
              }
              onClose={handleCloseFind}
              onRevealMatch={handleRevealFindMatch}
              onPaint={handlePaintFind}
              onUpdateContent={(content) => updateNote(activeNote.id, { content })}
              onNotify={showFeedback}
            />
          )}

        <div className={`workspace-stage-split${showSecondaryPane || showStudyPdfPane ? ' has-secondary' : ''}`}>
          <StageTransition stageKey={stageMotionKey} takeDirection={takeStageDirection} pageRef={stageWrapRef}>
          <PageBoundary key={stageMotionKey} onExport={handleExportBackup}>
          <Suspense fallback={stageFallback}>
            {myDayOpen ? (
              libraryScreen === 'books' ? (
              <BooksScreen
                notes={activeNotes}
                unlockedIds={unlockedIds}
                readOnly={readOnly}
                onSelectNote={handleSelectNote}
                onCreateBlankBook={() => handleCreatePageOfType('book')}
                onImportEpubFiles={(files) => void handleImportEpubFiles(files)}
                onCreateBookFromMeta={handleCreateBookFromMeta}
                onUpdateBookMeta={handleUpdateBookMeta}
                onNotify={showFeedback}
              />
            ) : libraryScreen === 'gallery' ? (
              <GalleryScreen
                notes={activeNotes}
                unlockedIds={unlockedIds}
                readOnly={readOnly}
                onSelectNote={handleSelectNote}
                onOpenPage={handleOpenMediaPage}
                onAddFiles={(files) => void handleAddFiles(files)}
                onNotify={showFeedback}
              />
            ) : libraryScreen === 'files' ? (
              <FilesScreen
                notes={activeNotes}
                unlockedIds={unlockedIds}
                readOnly={readOnly}
                onSelectNote={handleSelectNote}
                onOpenPage={handleOpenMediaPage}
                onAddFiles={(files) => void handleAddFiles(files)}
                onNotify={showFeedback}
              />
            ) : (
              <MyDayView
                notes={activeNotes}
                unlockedIds={unlockedIds}
                onSelectNote={handleSelectNote}
                onUpdateNoteContent={(id, content) => updateNote(id, { content })}
                onCreateQuickNote={handleCreateNote}
                onOpenCalendar={handleOpenCalendar}
                onOpenBooks={() => handleOpenLibrary('books')}
                onOpenStudyDeck={handleOpenOrCreateStudyDeck}
                onNotify={showFeedback}
                hiddenSections={prefs.myDayHidden}
              />
            )
            ) : activeFolder ? (
              <FolderOverview
                folder={activeFolder}
                allFolders={activeFolders}
                allCategories={categories}
                allNotes={activeNotes}
                unlockedIds={unlockedIds}
                onRenameFolder={renameWorkspaceFolder}
                onOpenFolderIconPicker={readOnly ? undefined : handleOpenFolderIconPicker}
                onSelectFolder={handleSelectFolder}
                onSelectNote={handleSelectNote}
                onCreatePageInFolder={(pageType, folderId, categoryId) =>
                  handleCreatePageOfType(pageType, folderId, categoryId)
                }
                onOpenCreatePageInCategory={(categoryId, folderId) => {
                  setPageCreateTab('types');
                  setPageCreateTarget({ kind: 'category', categoryId, folderId });
                }}
                onCreateSubfolder={(name, parentId) => createWorkspaceFolder(name, parentId)}
                onCreateCategory={(name, folderId) => createWorkspaceCategory(name, folderId)}
                onToggleCategoryCollapse={toggleWorkspaceCategoryCollapse}
                onToggleNotePin={togglePin}
                onArchiveNote={handleArchiveNoteWithUndo}
                onDeleteNote={deleteNote}
                onArchiveFolder={handleArchiveFolderWithUndo}
                onDeleteFolder={handleDeleteWorkspaceFolder}
                onExportProject={(folderId) => void handleExportProject(folderId)}
                onImportProjectHere={readOnly ? undefined : (parentId) => handleTriggerImportProject(parentId)}
                onOpenPageSettings={handleTogglePageQuickMenu}
              />
            ) : !activeNote ? (
              <section className="empty-state">
                <EmptyStateArt kind="blank-page" size={118} />
                <p className="empty-state-title">
                  {activeNotes.length === 0
                    ? 'Sua página em branco espera por você.'
                    : 'Nenhuma nota selecionada.'}
                </p>
                <p className="empty-state-sub">
                  {activeNotes.length === 0
                    ? 'Comece uma nota livre, base de dados, quadro Kanban ou rotina diária.'
                    : 'Selecione uma página na barra lateral ou crie algo novo.'}
                </p>
                <button
                  type="button"
                  className="primary-mono-btn"
                  onClick={handleCreateNote}
                >
                  <PlusIcon size={16} />
                  <span>Nova nota</span>
                </button>
                <span className="kbd-hint">Alt+N</span>
              </section>
            ) : activeLocked ? (
              <PinLockView
                noteId={activeNote.id}
                noteTitle={activeNote.title}
                noteIcon={activeNote.icon}
                lockMode={activeNote.lock?.mode}
                hideTitle={Boolean(activeNote.lock?.hideTitle)}
                onUnlock={(pin) => unlockNote(activeNote.id, pin)}
              />
            ) : activePageType === 'flashcards' ? (
              <FlashcardsPage
                note={activeNote}
                allNotes={notes}
                allFolders={activeFolders}
                unlockedIds={unlockedIds}
                childSubpages={childSubpages}
                readOnly={isEditLocked}
                onUpdateTitle={(title) => !isEditLocked && updateNote(activeNote.id, { title })}
                onUpdateContent={(content) => !isEditLocked && updateNote(activeNote.id, { content })}
                onUpdateOtherNoteContent={(id, content) => !readOnly && updateNote(id, { content })}
                onCreateSubpage={() => !isEditLocked && handleCreateSubpage(activeNote.id)}
                onSelectNote={handleSelectNote}
                onNotify={showFeedback}
              />
            ) : activePageType === 'book' ? (
              <BookPage
                key={activeNote.id}
                note={activeNote}
                readOnly={readOnly || isEditLocked}
                canSaveProgress={!readOnly}
                onUpdateTitle={(title) => !isEditLocked && updateNote(activeNote.id, { title })}
                onUpdateContent={(content) => !readOnly && updateNote(activeNote.id, { content })}
                onReadingNote={(existingId, intro, markdown, open) =>
                  handleBookReadingNote(activeNote.id, existingId, intro, markdown, open)
                }
                sideNoteId={showSecondaryPane ? secondaryNote?.id ?? null : null}
                onCloseReadingNote={() => setSecondaryNoteId(null)}
                focusMode={focusMode}
                onToggleFocusMode={toggleFocusMode}
                phone={bookReading}
                onExit={bookReading ? handleLeaveBook : undefined}
                onOpenPageMenu={(rect) => handleTogglePageQuickMenu(activeNote.id, rect)}
                onNotify={showFeedback}
              />
            ) : activePageType === 'database' ? (
              <DatabasePage
                note={activeNote}
                allNotes={notes}
                childSubpages={childSubpages}
                readOnly={isEditLocked}
                onUpdateTitle={(title) => !isEditLocked && updateNote(activeNote.id, { title })}
                onUpdateContent={(content) => !isEditLocked && updateNote(activeNote.id, { content })}
                onCreateSubpage={() => !isEditLocked && handleCreateSubpage(activeNote.id)}
                onSelectNote={handleSelectNote}
                onCreateLinkedNote={handleCreateLinkedNote}
                onNotify={showFeedback}
              />
            ) : activePageType === 'calendar' ? (
              <CalendarPage
                note={activeNote}
                allNotes={notes}
                unlockedIds={unlockedIds}
                readOnly={isEditLocked}
                onUpdateTitle={(title) => !isEditLocked && updateNote(activeNote.id, { title })}
                onUpdateContent={(content) => !isEditLocked && updateNote(activeNote.id, { content })}
                onUpdateNoteContent={(id, content) => !isEditLocked && updateNote(id, { content })}
                onSelectNote={handleSelectNote}
                focusRequest={calendarFocus?.noteId === activeNote.id ? calendarFocus : null}
              />
            ) : activePageType === 'agenda' ? (
              <AgendaPage
                note={activeNote}
                childSubpages={childSubpages}
                onUpdateTitle={(title) => !isEditLocked && updateNote(activeNote.id, { title })}
                onUpdateContent={(content) => !isEditLocked && updateNote(activeNote.id, { content })}
                onCreateSubpage={() => !isEditLocked && handleCreateSubpage(activeNote.id)}
                onSelectNote={handleSelectNote}
              />
            ) : activePageType === 'kanban' ? (
              <KanbanPage
                note={activeNote}
                allNotes={notes}
                childSubpages={childSubpages}
                onUpdateTitle={(title) => !isEditLocked && updateNote(activeNote.id, { title })}
                onUpdateContent={(content) => !isEditLocked && updateNote(activeNote.id, { content })}
                onCreateSubpage={() => !isEditLocked && handleCreateSubpage(activeNote.id)}
                onSelectNote={handleSelectNote}
                onCreateLinkedNote={handleCreateLinkedNote}
              />
            ) : activePageType === 'matrix' ? (
              <MatrixPage
                note={activeNote}
                childSubpages={childSubpages}
                onUpdateTitle={(title) => !isEditLocked && updateNote(activeNote.id, { title })}
                onUpdateContent={(content) => !isEditLocked && updateNote(activeNote.id, { content })}
                onCreateSubpage={() => !isEditLocked && handleCreateSubpage(activeNote.id)}
                onSelectNote={handleSelectNote}
              />
            ) : activePageType === 'checklist' ? (
              <ChecklistPage
                note={activeNote}
                allNotes={notes}
                childSubpages={childSubpages}
                onUpdateTitle={(title) => !isEditLocked && updateNote(activeNote.id, { title })}
                onUpdateContent={(content) => !isEditLocked && updateNote(activeNote.id, { content })}
                onCreateSubpage={() => !isEditLocked && handleCreateSubpage(activeNote.id)}
                onSelectNote={handleSelectNote}
                onCreateLinkedNote={handleCreateLinkedNote}
              />
            ) : activePageType === 'routine' ? (
              <RoutinePage
                note={activeNote}
                childSubpages={childSubpages}
                onUpdateTitle={(title) => !isEditLocked && updateNote(activeNote.id, { title })}
                onUpdateContent={(content) => !isEditLocked && updateNote(activeNote.id, { content })}
                onCreateSubpage={() => !isEditLocked && handleCreateSubpage(activeNote.id)}
                onSelectNote={handleSelectNote}
              />
            ) : activePageType === 'stream' ? (
              <StreamPage
                note={activeNote}
                onUpdateTitle={(title) => !isEditLocked && updateNote(activeNote.id, { title })}
                onUpdateContent={(content) => !isEditLocked && updateNote(activeNote.id, { content })}
                onCreateSubpage={() => !isEditLocked && handleCreateSubpage(activeNote.id)}
              />
            ) : activePageType === 'canvas' ? (
              <CanvasPage
                note={activeNote}
                onUpdateTitle={(title) => !isEditLocked && updateNote(activeNote.id, { title })}
                onUpdateContent={(content) => !isEditLocked && updateNote(activeNote.id, { content })}
                onCreateSubpage={() => !isEditLocked && handleCreateSubpage(activeNote.id)}
              />
            ) : (
              <>
                <div className="editor-stage-shell">
                  {studyRecallMode ? (
                    <ActiveRecallNoteView
                      note={activeNote}
                      allNotes={notes}
                      unlockedIds={unlockedIds}
                      font={effectiveNoteFont}
                      fontSize={prefs.fontSize}
                      onSelectTag={handleSelectTagFromPreview}
                      onSelectNote={handleSelectNote}
                      onCreateLinkedNote={handleCreateLinkedNote}
                      onOpenNewNote={handleOpenAsNewNote}
                      onOpenOrCreateDeck={handleOpenOrCreateStudyDeck}
                      onExit={() => setStudyRecallMode(false)}
                    />
                  ) : effectiveViewMode === 'read' ? (
                    <div className="editor-stage">
                      <MarkdownPreview
                        note={activeNote}
                        allNotes={notes}
                        unlockedIds={unlockedIds}
                        font={effectiveNoteFont}
                        fontSize={prefs.fontSize}
                        onToggleTask={handleToggleTask}
                        onSelectTag={handleSelectTagFromPreview}
                        onSelectNote={handleSelectNote}
                        onCreateLinkedNote={handleCreateLinkedNote}
                        onOpenNewNote={handleOpenAsNewNote}
                      />
                    </div>
                  ) : effectiveViewMode === 'markdown' ? (
                    <div className="editor-stage">
                      <EditorPane
                        ref={editorHandleRef}
                        note={activeNote}
                        font={effectiveNoteFont}
                        fontSize={prefs.fontSize}
                        spellCheck={effectiveActiveSpellCheck}
                        spellLang={resolvedSpellLang}
                        disableExtensions={activeNoteDisableExtensions}
                        focusTitleToken={focusTitleToken}
                        onUpdateTitle={(title) => updateNote(activeNote.id, { title })}
                        onUpdateContent={(content) => updateNote(activeNote.id, { content })}
                        onTypingActivity={handleTypingActivity}
                        onNotify={showFeedback}
                      />
                    </div>
                  ) : (
                    <div className="editor-stage">
                      <BlockEditor
                        ref={editorHandleRef}
                        note={activeNote}
                        allNotes={notes}
                        unlockedIds={unlockedIds}
                        font={effectiveNoteFont}
                        fontSize={prefs.fontSize}
                        spellCheck={effectiveActiveSpellCheck}
                        spellLang={resolvedSpellLang}
                        disableExtensions={activeNoteDisableExtensions}
                        focusTitleToken={focusTitleToken}
                        onUpdateTitle={(title) => updateNote(activeNote.id, { title })}
                        onUpdateContent={(content) => updateNote(activeNote.id, { content })}
                        onUpdatePageCover={(pageCover) =>
                          updateNote(activeNote.id, { pageCover })
                        }
                        onOpenImageStudio={(gifIndex, url, alt) =>
                          setImageStudioTarget({
                            noteId: activeNote.id,
                            gifIndex,
                            url,
                            alt,
                          })
                        }
                        onOpenIconPicker={() =>
                          setEmojiPicker({ open: true, mode: 'icon', initialTab: 'icons' })
                        }
                        onOpenEmojiPicker={(tab) =>
                          setEmojiPicker({ open: true, mode: 'insert', initialTab: tab })
                        }
                        onOpenGifPicker={() => setGifPickerOpen(true)}
                        onOpenMediaModal={(kind) => setMediaModalKind(kind)}
                        onCreateSubpage={() => handleCreateSubpage(activeNote.id)}
                        onCreateLinkedNote={handleCreateLinkedNote}
                        onOpenNewNote={handleOpenAsNewNote}
                        onSelectNote={handleSelectNote}
                        onSelectTag={handleSelectTagFromPreview}
                        onTypingActivity={handleTypingActivity}
                        onNotify={showFeedback}
                      />
                    </div>
                  )}

                  <NoteOutline
                    content={activeNote.content}
                    open={outlineOpen}
                    onToggleOpen={() => setOutlineOpen((prev) => !prev)}
                    onJumpToItem={handleJumpToOutlineItem}
                  />
                </div>

                {prefs.showFooterBar && !isMobileScreen && (
                  <FooterBar
                    note={activeNote}
                    font={effectiveNoteFont}
                    fontSize={prefs.fontSize}
                    wordGoal={prefs.wordGoal}
                    outlineOpen={outlineOpen}
                    onChangeFont={handleChangeActiveFont}
                    onStepFontSize={stepFontSize}
                    onChangeWordGoal={(wordGoal) => updatePrefs({ wordGoal })}
                    onToggleFind={() => setFindBar((prev) => ({ open: !prev.open, replace: false }))}
                    onToggleOutline={() => setOutlineOpen((prev) => !prev)}
                    onOpenHistory={() => {
                      setHistoryTargetId(null);
                      setHistoryOpen(true);
                    }}
                    onCopyMarkdown={handleCopyMarkdown}
                    onExportMarkdown={handleExportNote}
                  />
                )}
              </>
            )}
          </Suspense>
          </PageBoundary>
        </StageTransition>

        {showStudyPdfPane && studyPdfTarget && (
          <PageBoundary key={`study-pdf-${studyPdfTarget.src}`} onExport={handleExportBackup}>
            <Suspense fallback={null}>
              <StudyPdfSplitPane
                target={studyPdfTarget}
                ownerNoteId={activeNote?.id}
                canAppendToNote={Boolean(
                  !readOnly &&
                    !isEditLocked &&
                    activeNote &&
                    !activeLocked &&
                    activePageType === 'note',
                )}
                onChangeTarget={setStudyPdfTarget}
                onAppendMarkdownToNote={handleAppendStudyPdfSnippet}
                onClose={() => setStudyPdfTarget(null)}
              />
            </Suspense>
          </PageBoundary>
        )}

        {showSecondaryPane &&
          secondaryNote &&
          (isNoteLocked(secondaryNote) ? (
            <aside className="secondary-note-pane" aria-label="Painel secundário bloqueado">
              <div className="secondary-note-head">
                <span className="secondary-note-title">
                  {secondaryNote.lock?.hideTitle
                    ? 'Página privada'
                    : secondaryNote.title.trim() || 'Sem título'}
                </span>
                <div className="secondary-note-actions">
                  <button
                    type="button"
                    className="secondary-note-action"
                    onClick={() => setSecondaryNoteId(null)}
                    aria-label="Fechar painel ao lado"
                  >
                    <CloseIcon size={14} />
                  </button>
                </div>
              </div>
              <PinLockView
                noteId={secondaryNote.id}
                noteTitle={secondaryNote.title}
                noteIcon={secondaryNote.icon}
                lockMode={secondaryNote.lock?.mode}
                hideTitle={Boolean(secondaryNote.lock?.hideTitle)}
                onUnlock={(pin) => unlockNote(secondaryNote.id, pin)}
              />
            </aside>
          ) : (
            <PageBoundary key={`secondary-${secondaryNote.id}`} onExport={handleExportBackup}>
              <Suspense fallback={null}>
                <SecondaryNotePane
                  note={secondaryNote}
                  allNotes={notes}
                  unlockedIds={unlockedIds}
                  font={secondaryNote.pageFont ?? prefs.font}
                  fontSize={prefs.fontSize}
                  spellCheck={effectiveSecondarySpellCheck}
                  spellLang={resolvedSpellLang}
                  disableExtensions={secondaryNoteDisableExtensions}
                  readOnly={readOnly || Boolean(secondaryNote.lockedEdit)}
                  mode={secondaryPaneMode}
                  onChangeMode={setSecondaryPaneMode}
                  onSwapWithPrimary={handleSwapPanes}
                  onPromoteToPrimary={() => {
                    const targetId = secondaryNote.id;
                    setSecondaryNoteId(null);
                    handleSelectNote(targetId);
                  }}
                  onClose={() => setSecondaryNoteId(null)}
                  onUpdateTitle={(id, title) => updateNote(id, { title })}
                  onUpdateContent={(id, content) => updateNote(id, { content })}
                  onSelectTag={handleSelectTagFromPreview}
                  onSelectNote={handleSelectNote}
                  onCreateLinkedNote={handleCreateLinkedNote}
                  onOpenNewNote={handleOpenAsNewNote}
                  onNotify={showFeedback}
                />
              </Suspense>
            </PageBoundary>
          ))}
        </div>

        {isMobileScreen && !focusMode && !bookReading && (
          <MobileBottomNav
            sidebarOpen={effectiveSidebarOpen}
            myDayOpen={myDayShown}
            myDayPendingCount={myDayPendingCount}
            studyActive={activePageType === 'flashcards' || studyRecallMode}
            readOnly={readOnly}
            onToggleSidebar={handleToggleSidebar}
            onOpenMyDay={handleOpenMyDay}
            onOpenCreateModal={() => {
              setSidebarOpen(false);
              setPageCreateTab('types');
              const targetFolderId = activeFolderId ?? activeNote?.folderId ?? null;
              setPageCreateTarget(
                targetFolderId ? { kind: 'folder', folderId: targetFolderId } : { kind: 'root' },
              );
            }}
            onOpenStudyDeck={() => {
              setSidebarOpen(false);
              handleOpenOrCreateStudyDeck();
            }}
            onOpenSearch={() => {
              setSidebarOpen(false);
              setPaletteOpen(true);
            }}
          />
        )}
      </main>
      </div>

      {lazyLoaded.palette && (
        <Suspense fallback={null}>
          <CommandPalette
            open={paletteOpen}
        notes={activeNotes}
        folders={activeFolders}
        categories={categories}
        activeNote={activeNote}
        activeFolder={activeFolder}
        unlockedIds={unlockedIds}
        isActiveProtected={activeProtected}
        isActiveLocked={activeLocked}
        isActiveArchived={activeArchived}
        prefs={prefs}
        focusMode={focusMode}
        onClose={() => setPaletteOpen(false)}
        onSelectNote={handleSelectNote}
        onSelectFolder={handleSelectFolder}
        onCreateFolderPrompt={() => triggerSidebarCreatePrompt('folder')}
        onCreateCategoryPrompt={() => triggerSidebarCreatePrompt('category')}
        onCreateNote={handleCreateNote}
        onCreatePageOfType={(type) => handleCreatePageOfType(type)}
        onCreateSubpage={() => activeNote && handleCreateSubpage(activeNote.id)}
        onToggleSidebar={handleToggleSidebar}
        onToggleFocus={toggleFocusMode}
        onToggleTheme={() => handleThemeToggle()}
        onChangeViewMode={setViewMode}
        onChangeFont={setFont}
        onStepFontSize={stepFontSize}
        onInsertBlock={handleInsertBlock}
        onOpenPinModal={(mode) => {
          if (activeNote) setPinModal({ noteId: activeNote.id, mode });
        }}
        onLockNote={() => activeNote && handleLockNoteWithFeedback(activeNote.id)}
        onLockAll={handleLockAllWithFeedback}
        onTogglePin={togglePin}
        onArchiveNote={handleArchiveNoteWithUndo}
        onUnarchiveNote={handleUnarchiveNote}
        onDuplicateNote={(id) => {
          setActiveFolderId(null);
          setMyDayOpen(false);
          void duplicateNote(id).catch(err => showFeedback(err instanceof Error ? err.message : 'Falha ao duplicar'));
        }}
        onExportNote={handleExportNote}
        onImportNote={handleTriggerImport}
        onDeleteNote={deleteNote}
        onOpenMyDay={handleOpenMyDay}
        onOpenLibrary={handleOpenLibrary}
        onOpenStudyDeck={handleOpenOrCreateStudyDeck}
        onToggleStudyRecall={
          activeNote && !activeLocked && activePageType === 'note'
            ? () => setStudyRecallMode((prev) => !prev)
            : undefined
        }
        onOpenStudyPdfPicker={() => studyPdfPickerRef.current?.click()}
        onOpenCalendarItem={handleOpenCalendarItem}
        onCreateFromTemplate={(tpl) => handleCreateFromTemplate(tpl)}
        onCreateSampleNotebook={handleCreateSampleNotebook}
        onOpenFind={() => setFindBar({ open: true, replace: false })}
        onToggleOutline={() => setOutlineOpen((prev) => !prev)}
        onOpenHistory={() => {
          setHistoryTargetId(null);
          setHistoryOpen(true);
        }}
        onUndo={handleGlobalUndo}
        onRedo={handleGlobalRedo}
        onOpenWorkspaceSearch={() => setWorkspaceSearchOpen(true)}
        onOpenReviewer={() => setReviewerOpen(true)}
        onOpenDesktopSync={() => setDesktopSyncOpen(true)}
        driveOn={driveStatus.phase !== 'off'}
        onExportBackup={handleExportBackup}
        onImportBackup={handleTriggerImportBackup}
        onImportProject={readOnly ? undefined : () => handleTriggerImportProject()}
        onExportProject={(folderId) => void handleExportProject(folderId)}
        trashedCount={trashedNotes.length}
        onEmptyTrash={() => {
          if (
            window.confirm(
              `Esvaziar a lixeira? ${trashedNotes.length} ${
                trashedNotes.length === 1 ? 'página será excluída' : 'páginas serão excluídas'
              } permanentemente.`,
            )
          ) {
            emptyTrash();
            showFeedback('Lixeira esvaziada');
          }
        }}
        onToggleLockOnHide={toggleLockOnHide}
        onToggleTypingAnimation={handleToggleTypingAnimation}
        onToggleKeySound={handleToggleKeySound}
        onOpenPageSettings={() =>
          activeNote && handleOpenPageSettings(activeNote.id, 'general')
        }
        onOpenAppSettings={() => setAppSettingsOpen(true)}
        onOpenGraph={() => setGraphOpen(true)}
        onOpenSideBySide={handleToggleSideBySide}
        onChangeSurfaceTone={(tone) => handleChangeSurfaceTone(tone)}
        onChangeActiveSheet={(sheet: SheetStyle) => {
          if (
            !myDayOpen &&
            !activeFolder &&
            activeNote &&
            !activeLocked &&
            !isEditLocked &&
            activePageType === 'note'
          ) {
            updateNote(activeNote.id, { pageSheet: sheet });
            showFeedback('Estilo da folha atualizado');
          } else {
            updatePrefs({ defaultSheetStyle: sheet });
            showFeedback('Estilo padrão de folha atualizado');
          }
        }}
        onFormatInline={handleFormatInline}
        readOnly={readOnly}
        pwaCanInstall={pwaCanInstall}
        onInstallPwa={handleInstallPwa}
          />
        </Suspense>
      )}

      {lazyLoaded.pageType && (
        <Suspense fallback={null}>
          <PageTypeModal
            open={pageCreateTarget !== null}
            initialTab={pageCreateTab}
            heading={pageCreateHeading}
            onSelect={(type) => {
              if (!pageCreateTarget) return;
              if (pageCreateTarget.kind === 'subpage') {
                handleCreateSubpageOfType(pageCreateTarget.parentId, type);
              } else if (pageCreateTarget.kind === 'folder') {
                handleCreatePageOfType(type, pageCreateTarget.folderId, null);
              } else if (pageCreateTarget.kind === 'category') {
                handleCreatePageOfType(
                  type,
                  pageCreateTarget.folderId,
                  pageCreateTarget.categoryId,
                );
              } else {
                handleCreatePageOfType(type, null, null);
              }
            }}
            onSelectTemplate={(tpl) => {
              if (!pageCreateTarget) {
                handleCreateFromTemplate(tpl);
                return;
              }
              if (pageCreateTarget.kind === 'subpage') {
                handleCreateFromTemplate(tpl, null, null, pageCreateTarget.parentId);
              } else if (pageCreateTarget.kind === 'folder') {
                handleCreateFromTemplate(tpl, pageCreateTarget.folderId, null);
              } else if (pageCreateTarget.kind === 'category') {
                handleCreateFromTemplate(
                  tpl,
                  pageCreateTarget.folderId,
                  pageCreateTarget.categoryId,
                );
              } else {
                handleCreateFromTemplate(tpl, null, null);
              }
            }}
            onClose={() => setPageCreateTarget(null)}
          />
        </Suspense>
      )}

      {lazyLoaded.pin && (
        <Suspense fallback={null}>
          <PinModal
            mode={pinModal?.mode ?? null}
            noteId={pinModal?.noteId ?? ''}
            noteTitle={pinModalNote?.title ?? ''}
            existingLockMode={pinModalNote?.lock?.mode}
            existingHideTitle={Boolean(pinModalNote?.lock?.hideTitle)}
            subpageCount={pinModalSubpageCount}
            onSetPin={async (secret, options) => {
              if (!pinModal) return;
              const targetId = pinModal.noteId;
              await setPinForNote(targetId, secret, options);
              showFeedback('Proteção configurada');
              setPinToastNoteId(targetId);
            }}
            onChangePin={async (curSecret, nextSecret, options) => {
              if (!pinModal) return false;
              const ok = await changePinForNote(pinModal.noteId, curSecret, nextSecret, options);
              if (ok) showFeedback('Proteção atualizada');
              return ok;
            }}
            onRemovePin={async (curSecret) => {
              if (!pinModal) return false;
              const ok = await removePinForNote(pinModal.noteId, curSecret);
              if (ok) showFeedback('Proteção removida');
              return ok;
            }}
            onClose={() => setPinModal(null)}
          />
        </Suspense>
      )}

      {lazyLoaded.emoji && (
        <Suspense fallback={null}>
          <EmojiPicker
            open={emojiPicker.open}
            initialTab={emojiPicker.initialTab}
            allowClear={
              emojiPicker.mode === 'icon' &&
              Boolean(
                emojiPicker.targetFolderId
                  ? folders.find((f) => f.id === emojiPicker.targetFolderId)?.icon
                  : notes.find((n) => n.id === (emojiPicker.targetNoteId ?? activeNote?.id))?.icon,
              )
            }
            onSelect={(val) => {
              if (emojiPicker.mode === 'icon' && emojiPicker.targetFolderId) {
                updateWorkspaceFolderIcon(emojiPicker.targetFolderId, val);
                return;
              }
              const targetId = emojiPicker.targetNoteId ?? activeNote?.id;
              if (emojiPicker.mode === 'icon' && targetId) {
                updateNote(targetId, { icon: val });
              } else {
                editorHandleRef.current?.insertText(val);
              }
            }}
            onClear={() => {
              if (emojiPicker.targetFolderId) {
                updateWorkspaceFolderIcon(emojiPicker.targetFolderId, '');
                return;
              }
              const targetId = emojiPicker.targetNoteId ?? activeNote?.id;
              if (targetId) {
                updateNote(targetId, { icon: '' });
              }
            }}
            onClose={() =>
              setEmojiPicker((prev) => ({
                ...prev,
                open: false,
                targetNoteId: undefined,
                targetFolderId: undefined,
              }))
            }
          />
        </Suspense>
      )}

      {lazyLoaded.gif && (
        <Suspense fallback={null}>
          <GifPicker
            open={gifPickerOpen}
            ownerNoteId={activeNote?.id}
            onSelect={(url, alt) => editorHandleRef.current?.insertGif(url, alt)}
            onClose={() => setGifPickerOpen(false)}
          />
        </Suspense>
      )}

      {lazyLoaded.media && (
        <Suspense fallback={null}>
          <MediaInsertModal
            kind={mediaModalKind}
            ownerNoteId={activeNote?.id}
            onInsert={handleMediaInsert}
            onClose={() => setMediaModalKind(null)}
          />
        </Suspense>
      )}

      <UndoToast
        message={toastMessage}
        actionLabel={
          lastDeleted
            ? 'Desfazer'
            : lastArchived
              ? 'Desfazer'
              : pinToastNoteId
                ? 'Bloquear agora'
                : undefined
        }
        onAction={
          lastDeleted
            ? undoDelete
            : lastArchived
              ? undoArchive
              : pinToastNoteId
                ? () => {
                    const target = pinToastNoteId;
                    setPinToastNoteId(null);
                    handleLockNoteWithFeedback(target);
                  }
                : undefined
        }
        onDismiss={() => {
          if (lastDeleted) {
            dismissDeleted();
          } else if (lastArchived) {
            dismissArchived();
          } else {
            setPinToastNoteId(null);
            setFeedbackToast(null);
          }
        }}
      />

      <input
        ref={studyPdfPickerRef}
        type="file"
        accept=".pdf,application/pdf"
        hidden
        onChange={handlePickStandaloneStudyPdf}
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".md,.markdown,.txt,.csv,.zip,application/zip,text/markdown,text/csv"
        hidden
        onChange={handleImportFileChange}
      />
      <input
        ref={backupInputRef}
        type="file"
        accept=".json,.zip,.pore,application/json,application/zip,application/octet-stream"
        hidden
        onChange={(e) => void handleBackupFileChange(e)}
      />
      <input
        ref={projectInputRef}
        type="file"
        accept=".poreproject,.json,.zip,application/json,application/zip,application/octet-stream"
        hidden
        onChange={(e) => void handleProjectFileChange(e)}
      />

      {lazyLoaded.backup && (
        <Suspense fallback={null}>
          <BackupModal
            state={backupModal}
            noteCount={notes.length}
            folderCount={folders.length}
            onExport={handleRunExportBackup}
            onConfirmDownload={() => {
              markBackupExported();
              setDaysSinceBackup(0);
              showFeedback('Backup confirmado');
            }}
            onDecrypted={(parsed) => setBackupModal({ kind: 'confirm', parsed })}
            onConfirmRestore={confirmRestoreBackup}
            onClose={() => setBackupModal(null)}
          />
        </Suspense>
      )}

      {lazyLoaded.history && (
        <Suspense fallback={null}>
          <VersionHistoryModal
            open={historyOpen}
            note={(() => {
              const target =
                (historyTargetId ? notes.find((n) => n.id === historyTargetId) : null) ??
                activeNote;
              return target && !isNoteLocked(target) ? target : null;
            })()}
            allNotes={notes}
            unlockedIds={unlockedIds}
            readOnly={readOnly}
            onUndo={handleGlobalUndo}
            onRedo={handleGlobalRedo}
            onSelectNote={handleSelectNote}
            onRestoreVersion={handleRestoreVersionSnapshot}
            onClose={() => {
              setHistoryOpen(false);
              setHistoryTargetId(null);
            }}
          />
        </Suspense>
      )}

      {lazyLoaded.imageStudio && (
        <Suspense fallback={null}>
          <ImageStudioModal
            target={imageStudioTarget}
            readOnly={readOnly}
            onApply={handleApplyImageStudio}
            onNotify={showFeedback}
            onClose={() => setImageStudioTarget(null)}
          />
        </Suspense>
      )}

      {lazyLoaded.desktop && (
        <Suspense fallback={null}>
          <DesktopSyncModal
            open={desktopSyncOpen}
            lastSyncedAt={lastSyncedAt}
            lastSyncCount={lastSyncCount}
            onSyncNow={handleSyncDirectoryNow}
            onFolderChanged={() => void refreshMirrorConnection()}
            onClose={() => setDesktopSyncOpen(false)}
            driveStatus={driveStatus}
            onDriveSyncNow={driveSyncNow}
            onDriveChanged={refreshDrive}
          />
        </Suspense>
      )}

      <PageQuickMenu
        menu={pageQuickMenu}
        note={pageQuickMenuNote}
        isLocked={Boolean(pageQuickMenuNote && isNoteLocked(pageQuickMenuNote))}
        readOnly={readOnly}
        onClose={() => setPageQuickMenu(null)}
        onOpenSettings={(noteId, tab) => handleOpenPageSettings(noteId, tab ?? 'general')}
        onOpenSideBySide={handleToggleSideBySide}
        isSideBySide={Boolean(pageQuickMenuNote && secondaryNoteId === pageQuickMenuNote.id)}
        onCreateSubpage={(parentId) => handleCreateSubpage(parentId)}
        onTogglePin={togglePin}
        onDuplicateNote={(id) => {
          setActiveFolderId(null);
          setMyDayOpen(false);
          void duplicateNote(id).catch(err => showFeedback(err instanceof Error ? err.message : 'Falha ao duplicar'));
        }}
        onLockNote={handleLockNoteWithFeedback}
        onOpenPinModal={(noteId, mode) => setPinModal({ noteId, mode })}
        onSelectNote={handleSelectNote}
        onArchiveNote={handleArchiveNoteWithUndo}
        onUnarchiveNote={handleUnarchiveNote}
        onDeleteNote={deleteNote}
      />

      {lazyLoaded.pageSettings && (
        <Suspense fallback={null}>
          <PageSettingsPopover
            anchor={pageSettingsAnchor}
        note={pageSettingsNote}
        allNotes={notes}
        folders={activeFolders}
        categories={categories}
        unlockedIds={unlockedIds}
        globalTheme={prefs.theme}
        globalSurface={prefs.surfaceTone}
        globalSheet={prefs.defaultSheetStyle}
        globalPageWidth={prefs.defaultPageWidth}
        globalIconAccent={prefs.iconAccent}
        globalCustomAccent={prefs.customAccent}
        globalFont={prefs.font}
        readOnly={readOnly}
        onClose={() => setPageSettingsAnchor(null)}
        onUpdateNote={(id, patch) => updateNote(id, patch)}
        onSelectNote={handleSelectNote}
        onCreateSubpage={(parentId) => handleCreateSubpage(parentId)}
        onCreateLinkedNote={handleCreateLinkedNote}
        onDuplicateNote={(id) => {
          setActiveFolderId(null);
          setMyDayOpen(false);
          void duplicateNote(id).catch(err => showFeedback(err instanceof Error ? err.message : 'Falha ao duplicar'));
        }}
        onPickIcon={(targetNoteId) => {
          setEmojiPicker({
            open: true,
            mode: 'icon',
            initialTab: 'icons',
            targetNoteId,
          });
        }}
        onOpenPinModal={(noteId, mode) => setPinModal({ noteId, mode })}
        onLockNote={handleLockNoteWithFeedback}
        onOpenHistory={(targetNoteId) => {
          setHistoryTargetId(targetNoteId);
          setHistoryOpen(true);
        }}
        onArchiveNote={handleArchiveNoteWithUndo}
        onUnarchiveNote={handleUnarchiveNote}
        onDeleteNote={deleteNote}
        onExportMarkdown={(targetNote) => {
          exportNoteAsMarkdown(targetNote);
          showFeedback('Arquivo .md exportado');
        }}
        onPrintNote={(targetNoteId) => {
          if (activeNoteId !== targetNoteId) {
            handleSelectNote(targetNoteId);
            window.setTimeout(() => window.print(), 140);
          } else {
            window.print();
          }
        }}
            onOpenGraph={() => setGraphOpen(true)}
            onNotify={showFeedback}
          />
        </Suspense>
      )}

      {lazyLoaded.graph && (
        <Suspense fallback={null}>
          <KnowledgeGraphModal
            open={graphOpen}
            notes={activeNotes}
            folders={activeFolders}
            unlockedIds={unlockedIds}
            activeNoteId={activeNoteId}
            onSelectNote={handleSelectNote}
            onOpenSideBySide={handleToggleSideBySide}
            onClose={() => setGraphOpen(false)}
          />
        </Suspense>
      )}

      {lazyLoaded.workspaceSearch && (
        <Suspense fallback={null}>
          <WorkspaceSearchModal
            open={workspaceSearchOpen}
            notes={notes}
            folders={activeFolders}
            allTags={allTags}
            unlockedIds={unlockedIds}
            readOnly={readOnly}
            onSelectNote={handleSelectNote}
            onApplyBatchReplace={handleBatchReplace}
            onClose={() => setWorkspaceSearchOpen(false)}
          />
        </Suspense>
      )}

      {lazyLoaded.reviewer && activeNote && !activeLocked && (
        <Suspense fallback={null}>
          <WritingAssistantModal
            open={reviewerOpen}
            noteTitle={activeNote.title}
            content={activeNote.content}
            spellLang={resolvedSpellLang}
            isProtected={activeProtected}
            readOnly={readOnly || isEditLocked}
            onUpdateContent={(content) => updateNote(activeNote.id, { content })}
            onNotify={showFeedback}
            onClose={() => setReviewerOpen(false)}
          />
        </Suspense>
      )}

      {lazyLoaded.settings && (
        <Suspense fallback={null}>
          <AppSettingsModal
            open={appSettingsOpen}
            prefs={prefs}
            readOnly={readOnly}
            stats={{
              activeCount: activeNotes.length,
              archivedCount: archivedNotes.length,
              folderCount: activeFolders.length,
              trashedCount: trashedNotes.length,
              unlockedProtectedCount,
            }}
            allNotes={notes}
            unlockedIds={unlockedIds}
            pwaCanInstall={pwaCanInstall}
            pwaInstalled={pwaInstalled}
            onClose={() => setAppSettingsOpen(false)}
            onSelectNote={handleSelectNote}
            onEditMediaInNote={(targetNoteId, mediaUrl, alt) => {
              const targetNote = notes.find((n) => n.id === targetNoteId);
              if (!targetNote || targetNote.lockedEdit || isNoteLocked(targetNote)) return;
              const parsed = parseContentToBlocks(targetNote.content);
              const gifIdx = Math.max(
                0,
                parsed
                  .filter((b) => b.type === 'gif')
                  .findIndex((b) => b.type === 'gif' && b.url === mediaUrl),
              );
              setImageStudioTarget({
                noteId: targetNoteId,
                gifIndex: gifIdx,
                url: mediaUrl,
                alt,
              });
            }}
            onUpdatePrefs={updatePrefs}
            onResetPrefs={resetPrefs}
            onResetVisualPrefs={resetVisualPrefs}
            onChangeThemePreference={handleChangeThemePreference}
            onChangeSurfaceTone={handleChangeSurfaceTone}
            onLockAll={handleLockAllWithFeedback}
            onExportBackup={handleExportBackup}
            onImportBackup={handleTriggerImportBackup}
            onImportProject={readOnly ? undefined : () => handleTriggerImportProject()}
            onImportVault={handleTriggerImport}
            driveStatus={driveStatus}
            onOpenDesktopSync={() => setDesktopSyncOpen(true)}
            onInstallPwa={handleInstallPwa}
            onEmptyTrash={() => {
              if (
                window.confirm(
                  `Esvaziar a lixeira? ${trashedNotes.length} ${
                    trashedNotes.length === 1 ? 'página será excluída' : 'páginas serão excluídas'
                  } permanentemente.`,
                )
              ) {
                emptyTrash();
                showFeedback('Lixeira esvaziada');
              }
            }}
            onNotify={showFeedback}
          />
        </Suspense>
      )}

      <TypingMotionOverlay
        enabled={prefs.typingAnimation}
        theme={effectiveCanvasTheme}
        styleMode={prefs.typingAnimationStyle}
        motionLevel={prefs.motionLevel}
      />

      {proactiveMounted && (
        <Suspense fallback={null}>
          <ProactiveWritingOverlay
            enabled={
              effectiveActiveSpellCheck &&
              !activeNoteDisableExtensions &&
              !activeLocked &&
              !readOnly &&
              !isEditLocked
            }
            spellLang={resolvedSpellLang}
            allowOnline={prefs.onlineGrammar && !secondaryNote && activePageType === 'note'}
            isProtectedNote={activeProtected}
            activeNoteContent={activePageType === 'note' ? activeNote?.content : undefined}
            onApplyNoteContent={
              activeNote && activePageType === 'note' && !activeLocked && !isEditLocked
                ? (nextContent) => updateNote(activeNote.id, { content: nextContent })
                : undefined
            }
            onNotify={showFeedback}
          />
        </Suspense>
      )}
    </div>
  );
}
export default App;
