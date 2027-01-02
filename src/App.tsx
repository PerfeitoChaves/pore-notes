import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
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
  RefreshCwIcon,
  SafeIcon,
  SearchIcon,
  SettingsIcon,
  SplitPaneIcon,
  TodayIcon,
  TrashIcon,
  UnlockIcon,
  UploadIcon,
  EventsIcon,
  WalletIcon,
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
import { useAppShortcutsAndBack } from './hooks/useAppShortcutsAndBack';
import { useAppUpdate } from './hooks/useAppUpdate';
import { useArchiveTransfers } from './hooks/useArchiveTransfers';
import { useAutoCopies } from './hooks/useAutoCopies';
import { useCalendarReminders } from './hooks/useCalendarReminders';
import { useGoogleCalendar } from './hooks/useGoogleCalendar';
import { useNavigationAndTabs } from './hooks/useNavigationAndTabs';
import { useStudyReminders } from './hooks/useStudyReminders';
import { useEdgeSwipe } from './hooks/useEdgeSwipe';
import { useNotes } from './hooks/useNotes';
import { useWorkspaceSync } from './hooks/useWorkspaceSync';
import { syncWindowFrame } from './lib/windowFrame';
import { usePrefs } from './hooks/usePrefs';
import { useKeySound } from './hooks/useKeySound';
import { useExplorerMoves } from './hooks/useExplorerMoves';
import { useHomeWidgets } from './hooks/useHomeWidgets';
import { useTodayIso } from './hooks/useTodayIso';
import { usePwaInstall } from './hooks/usePwaInstall';
import { hasArrival } from './lib/account';
import { createDefaultBookData, parseBookData } from './lib/bookData';
import {
  createAttachmentBlock,
  createAudioBlock,
  createImageBlock,
  createLinkCardBlock,
  createVideoBlock,
  parseContentToBlocks,
  serializeBlocksToContent,
} from './lib/blocks';
import { getSafeActivityNoteLabel, recordActivity } from './lib/activityLog';
import { toggleChecklistLine } from './lib/markdown';
import { deleteMediaRecordsByIds, renameMediaRecord, saveMediaFile } from './lib/mediaStore';
import { mediaInUse } from './lib/mediaRefs';
import {
  SYSTEM_MEDIA_LIBRARY_NOTE_ID,
  addLibraryMediaIds,
  pruneLibraryFolderIds,
  removeLibraryMediaIds,
  setLibraryMediaFolder,
  setLibraryMediaName,
} from './lib/mediaLibrary';
import { addTaskToContent } from './lib/calendar';
import { canReadGoogle } from './lib/googleService';
import { pageFromMail, type Mail } from './lib/mailList';
import type { MediaDiagnosticItem } from './lib/mediaDiagnostics';
import { revealMedia } from './lib/revealMedia';
import {
  countMyDayPendingItems,
  createDefaultPageContent,
  exportPageToMarkdown,
  getNotePageType,
  getPageTypeMeta,
  isMediaLibraryNote,
  isSystemNote,
  PAGE_TYPE_LIST,
} from './lib/pageTypes';
import {
  countTodayUnpaidFinances,
  createDefaultFinancesData,
  parseFinancesData,
  serializeFinancesData,
} from './lib/finances';
import {
  countUrgentEventItems,
  createEventFromForm,
  parseEventsData,
  serializeEventsData,
  type EventPresetKind,
} from './lib/events';
import {
  applyPaidChanges,
  findPaidChanges,
  postPaymentsToFinances,
  type EventPaymentEntry,
} from './lib/eventFinances';
import {
  duplicateEventData,
  type DuplicateEventOptions,
} from './lib/eventsAnalytics';
import type { CreateEventFormValues } from './components/pages/EventStudioModal';
import {
  OPEN_STUDY_PDF_EVENT,
  type StudyPdfTarget,
} from './lib/studyPdfEvent';
import type { AiStudioTab } from './components/AiAssistantModal';
import type { AppSettingsSection } from './components/AppSettingsModal';
import type { AiChatScope, FlashcardSource, GeneratedFlashcardDraft } from './lib/aiRag';
import {
  STUDY_REMINDER_ITEM_ID,
  parseFlashcardsData,
  type ManualFlashcard,
} from './lib/studySystem';
import { reloadReadOnlyRecords } from './lib/persistence';
import {
  base64ToBlob,
  drainInboundNativeActions,
  isNativeAndroid,
  printPage,
  setNativeSecureScreen,
  subscribeInboundNativeActions,
  type InboundNativeAction,
} from './lib/poreNative';
import {
  exportNoteAsMarkdown,
  getDescendantIds,
  getFolderPath,
  getNoteAncestors,
} from './lib/storage';
import { onWorkspaceUpdated } from './lib/tabLock';
import {
  readMediaHistory,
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
import { resolveEffectiveThemePolarity } from './data/appearanceCatalog';
import { findCofre, lockCofreWhenDone, useCofre } from './lib/cofre';
import { widgetTheme } from './lib/widgetTheme';
import type { LibraryScreen, MyDaySection, Note, PageType, SheetStyle, SideView, SurfaceTone, ViewMode } from './types/note';

const BooksScreen = lazyScreen(() =>
  import('./components/BooksScreen').then((m) => ({ default: m.BooksScreen })),
);
const GalleryScreen = lazyScreen(() =>
  import('./components/GalleryScreen').then((m) => ({ default: m.GalleryScreen })),
);
const FilesScreen = lazyScreen(() =>
  import('./components/FilesScreen').then((m) => ({ default: m.FilesScreen })),
);
const CofreScreen = lazyScreen(() =>
  import('./components/CofreScreen').then((m) => ({ default: m.CofreScreen })),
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
const FinancesPage = lazyScreen(() =>
  import('./components/pages/FinancesPage').then((m) => ({ default: m.FinancesPage })),
  'first',
);
const EventsPage = lazyScreen(() =>
  import('./components/pages/EventsPage').then((m) => ({ default: m.EventsPage })),
);
const MailScreen = lazyScreen(() =>
  import('./components/MailScreen').then((m) => ({ default: m.MailScreen })),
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
const ProjectTransferModal = lazyScreen(() =>
  import('./components/ProjectTransferModal').then((m) => ({ default: m.ProjectTransferModal })),
  'on-demand',
);
const DriveConflictModal = lazyScreen(() =>
  import('./components/DriveConflictModal').then((m) => ({ default: m.DriveConflictModal })),
  'on-demand',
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
const AiAssistantModal = lazyScreen(() =>
  import('./components/AiAssistantModal').then((m) => ({ default: m.AiAssistantModal })),
  'on-demand',
);
const PageAiPopover = lazyScreen(() =>
  import('./components/PageAiPopover').then((m) => ({ default: m.PageAiPopover })),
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
    activeCategories,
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
    updateSystemMediaLibrary,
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
    restoreNotePlaces,
    getBackupSnapshot,
    savedMark,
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
   * Full-page Gallery, Files or Cofre. They ride on the Meu Dia slot of the stage
   * (myDayOpen stays true while one shows), so every path that leaves Meu Dia
   * for a page or folder also leaves these screens.
   */
  const [libraryScreen, setLibraryScreen] = useState<LibraryScreen | null>(null);
  useEffect(() => {
    if (!myDayOpen) setLibraryScreen(null);
  }, [myDayOpen]);
  const myDayShown = myDayOpen && !libraryScreen;
  const cofreShown = myDayOpen && libraryScreen === 'cofre';
  const cofrePhase = useCofre((c) => c.phase);
  useEffect(() => void findCofre(), []);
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
  // Back from Google's page, the window that sent the person there is what they expect to see.
  const [desktopSyncOpen, setDesktopSyncOpen] = useState(hasArrival);
  const [appSettingsOpen, setAppSettingsOpen] = useState(false);
  const [appSettingsSection, setAppSettingsSection] = useState<AppSettingsSection>('appearance');
  const [graphOpen, setGraphOpen] = useState(false);
  const [workspaceSearchOpen, setWorkspaceSearchOpen] = useState(false);
  const [reviewerOpen, setReviewerOpen] = useState(false);
  const [aiStudio, setAiStudio] = useState<{
    open: boolean;
    tab: AiStudioTab;
    scope?: AiChatScope;
  }>({ open: false, tab: 'chat' });
  const [pageAiAnchor, setPageAiAnchor] = useState<{
    noteId: string;
    rect: Pick<DOMRect, 'right' | 'bottom'>;
  } | null>(null);
  const [imageStudioTarget, setImageStudioTarget] = useState<ImageStudioTarget | null>(null);
  const [studyRecallMode, setStudyRecallMode] = useState(false);
  const [studyPdfTarget, setStudyPdfTarget] = useState<StudyPdfTarget | null>(null);
  const studyPdfPickerRef = useRef<HTMLInputElement>(null);
  const noteFallbackHistoryRef = useRef<{
    noteId: string | null;
    past: { title: string; content: string }[];
    future: { title: string; content: string }[];
  }>({ noteId: null, past: [], future: [] });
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
    projectTransfer: false,
    conflicts: false,
    history: false,
    desktop: false,
    settings: false,
    palette: false,
    pageSettings: false,
    graph: false,
    imageStudio: false,
    workspaceSearch: false,
    reviewer: false,
    aiStudio: false,
    pageAi: false,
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
  const [feedbackToast, setFeedbackToast] = useState<{
    message: string;
    action?: { label: string; run: () => void };
  } | null>(null);
  const [isMobileScreen, setIsMobileScreen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 767 : false,
  );
  /**
   * Full-page destinations (Meu Dia, the Estante, Gallery, Files, the calendar
   * page and the finances hub) take the whole stage on desktop: the side panel
   * steps aside while one shows, without touching the saved open/closed preference.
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
  }, [activeNotes, createNewNote, prefs.startupView, readOnly, setActiveNoteId, setSidebarOpen]);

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
    if (historyOpen) setLazyLoaded((p) => (p.history ? p : { ...p, history: true }));
  }, [historyOpen]);
  useEffect(() => {
    if (desktopSyncOpen) setLazyLoaded((p) => (p.desktop ? p : { ...p, desktop: true }));
  }, [desktopSyncOpen]);
  useEffect(() => {
    const onOpenSync = () => setDesktopSyncOpen(true);
    window.addEventListener('pore:open-sync', onOpenSync);
    return () => window.removeEventListener('pore:open-sync', onOpenSync);
  }, []);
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
    if (aiStudio.open) {
      setLazyLoaded((p) => (p.aiStudio ? p : { ...p, aiStudio: true }));
    }
  }, [aiStudio.open]);
  useEffect(() => {
    if (pageAiAnchor) {
      setLazyLoaded((p) => (p.pageAi ? p : { ...p, pageAi: true }));
    }
  }, [pageAiAnchor]);
  useEffect(() => {
    if (pageAiAnchor && pageAiAnchor.noteId !== activeNoteId) {
      setPageAiAnchor(null);
    }
  }, [activeNoteId, pageAiAnchor]);
  useEffect(() => {
    const onOpenAiStudio = (event: Event) => {
      const detail = (event as CustomEvent<{ tab?: AiStudioTab; scope?: AiChatScope } | undefined>)
        .detail;
      setAiStudio({
        open: true,
        tab: detail?.tab ?? 'chat',
        scope: detail?.scope,
      });
    };
    const onOpenAiSettings = () => {
      setAiStudio((prev) => (prev.open ? { ...prev, open: false } : prev));
      setAppSettingsSection('ai');
      setAppSettingsOpen(true);
    };
    window.addEventListener('pore:open-ai-studio', onOpenAiStudio);
    window.addEventListener('pore:open-ai-settings', onOpenAiSettings);
    return () => {
      window.removeEventListener('pore:open-ai-studio', onOpenAiStudio);
      window.removeEventListener('pore:open-ai-settings', onOpenAiSettings);
    };
  }, []);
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
  const allNotesRef = useRef(notes);
  allNotesRef.current = notes;

  const showFeedback = useCallback((
    message: string,
    durationMs = 2600,
    action?: { label: string; run: () => void },
  ) => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    dismissArchived();
    setPinToastNoteId(null);
    setFeedbackToast({ message, action });
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedbackToast(null);
      feedbackTimerRef.current = null;
    }, durationMs);
  }, [dismissArchived]);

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

  const {
    vaultFailed,
    mirrorWarning,
    lastSyncedAt,
    lastSyncCount,
    refreshMirrorConnection,
    handleSyncDirectoryNow,
    driveStatus,
    driveSyncNow,
    refreshDrive,
    supabaseStatus,
    supabaseSyncNow,
    refreshSupabase,
    cloudPhase,
    cloudPending,
    driveCloudTitle,
    pendingDriveConflicts,
    conflictModalOpen,
    conflictModalNoteId,
    openConflictResolver,
    closeConflictResolver,
    conflictToast,
    dismissConflictToast,
    handleResolveDriveConflict,
  } = useWorkspaceSync({
    readOnly,
    notes,
    folders,
    categories,
    prefs,
    unlockedIds,
    getBackupSnapshot,
    applyRemoteChanges,
    savedMark,
    createNewNote,
    updateNote,
    pushFallbackHistorySnap,
    showFeedback,
  });

  useEffect(() => {
    if (conflictModalOpen) {
      setLazyLoaded((p) => (p.conflicts ? p : { ...p, conflicts: true }));
    }
  }, [conflictModalOpen]);

  const unlockEdit = useCallback(
    (id: string) => {
      updateNote(id, { lockedEdit: false });
      showFeedback('Edição destravada');
    },
    [showFeedback, updateNote],
  );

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

  const allFinanceNotes = useMemo(() => {
    const richness = (n: Note): number => {
      if (n.lock && !unlockedIds.has(n.id)) return 1;
      const parsed = parseFinancesData(n.content);
      return parsed.items.length + (parsed.accounts?.length ?? 0) + (parsed.goals?.length ?? 0);
    };
    return notes
      .filter((n) => !n.trashedAt && !n.archived && getNotePageType(n) === 'finances')
      .sort((a, b) => richness(b) - richness(a) || b.updatedAt - a.updatedAt);
  }, [notes, unlockedIds]);

  const [activeFinanceNoteId, setActiveFinanceNoteId] = useState<string | null>(null);
  const activeFinanceNote = useMemo(
    () =>
      (activeFinanceNoteId ? allFinanceNotes.find((n) => n.id === activeFinanceNoteId) : null) ??
      allFinanceNotes[0] ??
      null,
    [activeFinanceNoteId, allFinanceNotes],
  );

  const allEventNotes = useMemo(
    () =>
      notes
        .filter((n) => !n.trashedAt && !n.archived && getNotePageType(n) === 'events')
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [notes],
  );
  const [activeEventNoteId, setActiveEventNoteId] = useState<string | null>(null);
  const activeEventNote = useMemo(
    () =>
      (activeEventNoteId ? allEventNotes.find((n) => n.id === activeEventNoteId) : null) ??
      allEventNotes[0] ??
      null,
    [activeEventNoteId, allEventNotes],
  );

  // Never keep a system record (Finanças / Eventos / media library) selected as activeNoteId.
  useEffect(() => {
    if (activeNote && isSystemNote(activeNote)) {
      setActiveNoteId(activeNotes[0]?.id ?? null);
    }
  }, [activeNote, activeNotes, setActiveNoteId]);

  const userNotes = useMemo(() => notes.filter((n) => !isSystemNote(n)), [notes]);
  const myDaySourceNotes = useMemo(
    () => [...activeNotes, ...allFinanceNotes, ...allEventNotes],
    [activeNotes, allFinanceNotes, allEventNotes],
  );
  const mediaSourceNotes = useMemo(
    () => [
      ...activeNotes,
      ...notes.filter((n) => !n.trashedAt && !n.archived && isMediaLibraryNote(n)),
    ],
    [activeNotes, notes],
  );
  const mediaLibraryContent = useMemo(
    () => notes.find((n) => !n.trashedAt && !n.archived && isMediaLibraryNote(n))?.content ?? '',
    [notes],
  );

  const myDayPendingCount = useMemo(
    () => countMyDayPendingItems(myDaySourceNotes, unlockedIds),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- todayIso re-runs the count at midnight
    [myDaySourceNotes, unlockedIds, todayIso],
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
    (screen: LibraryScreen) => {
      setActiveFolderId(null);
      setLibraryScreen(screen);
      setMyDayOpen(true);
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setSidebarOpen(false);
      }
    },
    [setSidebarOpen],
  );

  const {
    openTabIds,
    setOpenTabIds,
    openTabs,
    secondaryNoteId,
    setSecondaryNoteId,
    secondaryNote,
    secondaryPaneMode,
    setSecondaryPaneMode,
    navHistory,
    validBackIndex,
    validForwardIndex,
    handleSelectNote,
    handleNavBack,
    handleNavForward,
    handleLeaveBook,
    reopenTab,
    handleCloseTab,
    handleToggleSideBySide,
    handleSwapPanes,
  } = useNavigationAndTabs({
    activeNotes,
    folders,
    activeNote,
    activeNoteId,
    activeFolderId,
    myDayOpen,
    libraryScreen,
    setActiveNoteId,
    setActiveFolderId,
    setMyDayOpen,
    setLibraryScreen,
    setSidebarOpen,
    handleOpenLibrary,
    stageNavDirRef,
    showFeedback,
  });

  useEffect(() => {
    const viewingUnlockedSecret = Boolean(
      (activeNote?.lock && unlockedIds.has(activeNote.id)) ||
        (secondaryNote?.lock && unlockedIds.has(secondaryNote.id)),
    );
    void setNativeSecureScreen(viewingUnlockedSecret);
  }, [activeNote?.id, activeNote?.lock, secondaryNote?.id, secondaryNote?.lock, unlockedIds]);

  const handleImportEpubFiles = useCallback(
    async (files: File[], stay = false) => {
      if (readOnly || files.length === 0) return;
      const isPdf = (f: File) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
      const isEpub = (f: File) => /\.epub$/i.test(f.name) || f.type === 'application/epub+zip';
      const valid = files.filter((f) => isEpub(f) || isPdf(f));
      if (valid.length === 0) {
        showFeedback('Escolha arquivos .epub ou .pdf válidos');
        return;
      }
      const hasEpub = valid.some(isEpub);
      const hasPdf = valid.some(isPdf);
      const epubMod = hasEpub ? await import('./lib/epub') : null;
      const pdfMod = hasPdf ? await import('./lib/pdf') : null;
      let importedCount = 0;
      for (const file of valid) {
        try {
          const noteId = crypto.randomUUID();
          if (isPdf(file)) {
            const pdfBlob = new Blob([file], { type: 'application/pdf' });
            const meta = await pdfMod!.inspectPdfBook(pdfBlob, 600);
            const saved = await saveMediaFile(pdfBlob, file.name, noteId);
            const baseName = file.name.replace(/\.pdf$/i, '');
            let coverSrc = '';
            if (meta.coverBlob) {
              const cover = await saveMediaFile(meta.coverBlob, `capa-${baseName}.webp`, noteId);
              coverSrc = `media:${cover.id}`;
            }
            const title = meta.title || baseName || 'Livro';
            const content = JSON.stringify({
              ...createDefaultBookData(),
              format: 'pdf',
              ...(meta.pageCount > 0 ? { pageCount: meta.pageCount } : {}),
              src: `media:${saved.id}`,
              fileName: file.name,
              fileSize: file.size,
              fileHash: meta.fileHash,
              coverSrc,
              title,
              author: meta.author,
            });
            createNewNote({ pageType: 'book', title, content }, noteId);
            importedCount += 1;
            continue;
          }

          const opened = await epubMod!.openEpub(file);
          const saved = await saveMediaFile(
            new Blob([file], { type: 'application/epub+zip' }),
            file.name,
            noteId,
          );
          let coverSrc = '';
          if (opened.coverPath) {
            const bytes = epubMod!.getEpubFileBytes(opened, opened.coverPath);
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
   * Files added from the gallery or from the files screen are stored directly
   * in the system media library (tracked inside a hidden internal manifest for
   * Drive sync, backups, and orphan detection); books go to the shelf.
   */
  const handleAddFiles = useCallback(
    async (files: File[], targetFolderId?: string | null) => {
      if (readOnly || files.length === 0) return;
      const isBook = (f: File) => /\.epub$/i.test(f.name) || f.type === 'application/epub+zip';
      const books = files.filter(isBook);
      const rest = files.filter((f) => !isBook(f));
      if (books.length > 0) await handleImportEpubFiles(books, true);
      if (rest.length === 0) return;

      const addedIds: string[] = [];
      const refused: string[] = [];
      for (const file of rest) {
        try {
          const saved = await saveMediaFile(file, file.name, SYSTEM_MEDIA_LIBRARY_NOTE_ID);
          addedIds.push(saved.id);
        } catch {
          refused.push(file.name);
        }
      }
      if (addedIds.length > 0) {
        updateSystemMediaLibrary((prev) => {
          let next = addLibraryMediaIds(prev, addedIds);
          if (targetFolderId) {
            for (const id of addedIds) {
              next = setLibraryMediaFolder(next, id, targetFolderId);
            }
          }
          return next;
        });
        window.dispatchEvent(new CustomEvent('pore:media-updated', { detail: { ids: addedIds } }));
      }
      const allImages = rest.every((f) => f.type.startsWith('image/'));
      const done =
        addedIds.length === 0
          ? ''
          : allImages
            ? addedIds.length === 1
              ? 'Imagem adicionada à Galeria'
              : `${addedIds.length} imagens adicionadas à Galeria`
            : addedIds.length === 1
              ? 'Arquivo adicionado em Arquivos'
              : `${addedIds.length} arquivos adicionados em Arquivos`;
      const failed =
        refused.length === 0
          ? ''
          : refused.length === 1
            ? `${refused[0]} não entrou: não foi possível salvar`
            : `${refused.length} não entraram: não foi possível salvar`;
      showFeedback([done, failed].filter(Boolean).join('. '), failed ? 5200 : 3200);
    },
    [handleImportEpubFiles, readOnly, showFeedback, updateSystemMediaLibrary],
  );

  const { moveItems: handleExplorerMove, undoMove: handleExplorerUndo } = useExplorerMoves({
    notes,
    folders,
    categories,
    libraryContent: mediaLibraryContent,
    moveNotes: moveNotesBatchToContainer,
    restoreNotes: restoreNotePlaces,
    moveFolder: moveWorkspaceFolder,
    moveCategory: moveWorkspaceCategory,
    updateLibrary: updateSystemMediaLibrary,
    notify: showFeedback,
  });

  const handleRenameLibraryMedia = useCallback(
    async (item: MediaDiagnosticItem, nextName: string) => {
      if (readOnly || item.encrypted) return;
      const clean = nextName.trim();
      if (!clean || clean === item.name) return;
      await renameMediaRecord(item.id, clean).catch(() => false);
      updateSystemMediaLibrary((prev) => setLibraryMediaName(prev, item.id, clean));
      window.dispatchEvent(new CustomEvent('pore:media-updated', { detail: { ids: [item.id] } }));
      showFeedback(`Arquivo renomeado para "${clean}"`);
    },
    [readOnly, showFeedback, updateSystemMediaLibrary],
  );

  const handleFilesAddFiles = useCallback(
    (files: File[], folderId?: string | null) => {
      void handleAddFiles(files, folderId);
    },
    [handleAddFiles],
  );

  const handleFilesCreateFolder = useCallback(
    (name: string, parentId: string | null) => {
      createWorkspaceFolder(name, parentId);
    },
    [createWorkspaceFolder],
  );

  const handleFilesCreateCategory = useCallback(
    (name: string, folderId: string | null) => {
      createWorkspaceCategory(name, folderId);
    },
    [createWorkspaceCategory],
  );

  const handleFilesCreateNote = useCallback(
    (folderId: string | null, categoryId: string | null) =>
      createNewNote(
        {
          pageType: 'note',
          title: 'Sem título',
          content: createDefaultPageContent('note'),
          folderId,
          categoryId,
        },
        undefined,
        { activate: false },
      ),
    [createNewNote],
  );

  const handleFilesRenameNote = useCallback(
    (noteId: string, title: string) => {
      updateNote(noteId, { title });
    },
    [updateNote],
  );

  const handleDeleteLibraryMedia = useCallback(
    async (item: MediaDiagnosticItem) => {
      if (readOnly || !item.inLibrary) return;
      const usedInPages = item.referencedByNotes.length > 0;
      if (!usedInPages) {
        const ok = window.confirm(`Excluir "${item.name}" permanentemente?`);
        if (!ok) return;
      }
      updateSystemMediaLibrary((prev) => removeLibraryMediaIds(prev, [item.id]));
      if (!usedInPages) {
        const otherNotes = allNotesRef.current.filter((n) => !isMediaLibraryNote(n));
        const inUse = mediaInUse(otherNotes, (n) => !n.lock || unlockedIds.has(n.id));
        const history = await readMediaHistory(new Set(otherNotes.map((n) => n.id))).catch(() => null);
        const stillReferenced =
          inUse.open.has(item.id) ||
          inUse.locked.has(item.id) ||
          Boolean(history?.references.has(item.id)) ||
          inUse.silent.size > 0 ||
          Boolean(history && history.protectedOwners.size > 0);
        if (!stillReferenced) {
          await deleteMediaRecordsByIds([item.id]);
        }
      }
      window.dispatchEvent(new CustomEvent('pore:media-updated', { detail: { ids: [item.id] } }));
      showFeedback(
        usedInPages
          ? `"${item.name}" removido da biblioteca`
          : `"${item.name}" excluído`,
      );
    },
    [readOnly, showFeedback, unlockedIds, updateSystemMediaLibrary],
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

  const { copies, keepBefore, covered } = useAutoCopies({ readOnly, prefs, getBackupSnapshot });
  const update = useAppUpdate();
  const {
    backupModal,
    setBackupModal,
    projectTransferModal,
    setProjectTransferModal,
    projectDropActive,
    daysSinceBackup,
    fileInputRef,
    backupInputRef,
    projectInputRef,
    handleExportBackup,
    handleConfirmBackupDownload,
    handleRunExportBackup,
    handleTriggerImportBackup,
    handleBackupFileChange,
    confirmRestoreBackup,
    applyParsedProject,
    handleTriggerImportProject,
    handleProjectFileChange,
    handleExportProject,
    handleConfirmExportProject,
    handleTriggerImport,
    handleImportFileChange,
  } = useArchiveTransfers({
    readOnly,
    dropsTaken: cofreShown,
    folders,
    prefs,
    getBackupSnapshot,
    importProjectPlan,
    importVaultPayload,
    restoreWorkspaceBackup,
    keepBefore,
    applyPrefs,
    setActiveFolderId,
    setMyDayOpen,
    setSidebarOpen,
    showFeedback,
  });

  /** For whoever leaves the account and takes the notes along. */
  const emptyWorkspace = useCallback(
    () => restoreWorkspaceBackup({ notes: [], structure: { folders: [], categories: [] }, mediaRecords: [] }),
    [restoreWorkspaceBackup],
  );

  useEffect(() => {
    if (backupModal) setLazyLoaded((p) => (p.backup ? p : { ...p, backup: true }));
  }, [backupModal]);
  useEffect(() => {
    if (projectTransferModal) {
      setLazyLoaded((p) => (p.projectTransfer ? p : { ...p, projectTransfer: true }));
    }
  }, [projectTransferModal]);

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

  // The Cofre too, once what is going in or out of it is done.
  useEffect(() => {
    if (!prefs.lockOnHide || cofrePhase !== 'open') return;
    const onChange = () => lockCofreWhenDone(document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, [cofrePhase, prefs.lockOnHide]);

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
    [createNewNote, setSidebarOpen],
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
    [createNewNote, showFeedback],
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
    [createSubpage, setSidebarOpen],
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
    [createNewNote, createSubpage, setSidebarOpen, showFeedback, updateNote],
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
    [addSampleNotebook, setSidebarOpen, showFeedback],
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
  useGoogleCalendar(notes, unlockedIds, () => showFeedback('O Google parou de mandar a sua agenda. Conecte de novo no Calendário.', 6000));

  /** Opens the first calendar page, creating one when none exists. */
  const handleOpenCalendar = useCallback(() => {
    const existing = notes.find(
      (n) => !n.trashedAt && !n.archived && getNotePageType(n) === 'calendar',
    );
    if (existing) handleSelectNote(existing.id);
    else handleCreatePageOfType('calendar');
  }, [notes, handleSelectNote, handleCreatePageOfType]);

  const handleCreateTaskFromMail = useCallback(
    (mail: Mail, url: string) => {
      const calendars = notes.filter((n) => !n.trashedAt && !n.archived && getNotePageType(n) === 'calendar');
      const open = calendars.find((n) => !n.lockedEdit && (!n.lock || unlockedIds.has(n.id)));
      if (!open && calendars.length > 0) {
        showFeedback('O seu calendário está protegido. Desbloqueie para guardar tarefas nele.', 5000);
        return;
      }
      const { content, itemId } = addTaskToContent(open?.content ?? createDefaultPageContent('calendar'), {
        title: mail.subject,
        date: todayIso,
        notes: `E-mail de ${mail.from}`,
        link: url,
      });
      if (open) updateNote(open.id, { content });
      const calendar = open ?? createNewNote(
        { pageType: 'calendar', title: getPageTypeMeta('calendar').defaultTitle, content },
        undefined,
        { activate: false },
      );
      if (!calendar) return;
      showFeedback('Tarefa criada para hoje.', 5000, {
        label: 'Abrir',
        run: () => handleOpenCalendarItem(calendar.id, itemId, todayIso),
      });
    },
    [notes, unlockedIds, todayIso, updateNote, createNewNote, showFeedback, handleOpenCalendarItem],
  );

  const handleCreatePageFromMail = useCallback(
    (mail: Mail, url: string) => {
      createNewNote({ pageType: 'note', title: mail.subject, content: pageFromMail(mail, url) });
      setActiveFolderId(null);
      setMyDayOpen(false);
    },
    [createNewNote],
  );

  const handleHideMyDaySection = useCallback(
    (section: MyDaySection) => {
      const before = prefs.myDayHidden;
      updatePrefs({ myDayHidden: [...before, section] });
      showFeedback('Cartão escondido. Ele volta em Configurações, Meu Dia.', 6000, {
        label: 'Desfazer',
        run: () => updatePrefs({ myDayHidden: before }),
      });
    },
    [prefs.myDayHidden, updatePrefs, showFeedback],
  );

  const financesPendingCount = useMemo(
    () => countTodayUnpaidFinances(allFinanceNotes, unlockedIds, todayIso),
    [allFinanceNotes, unlockedIds, todayIso],
  );

  /** Opens the system Finanças screen (preferring the target or most populated book, creating one if none exists). */
  const [toSubscriptions, setToSubscriptions] = useState(false);
  const handleAtSubscriptions = useCallback(() => setToSubscriptions(false), []);
  const handleOpenFinances = useCallback(
    (targetNoteId?: string) => {
      const requestedId = typeof targetNoteId === 'string' ? targetNoteId : undefined;
      if (requestedId && allFinanceNotes.some((n) => n.id === requestedId)) {
        setActiveFinanceNoteId(requestedId);
      } else if (allFinanceNotes.length === 0) {
        if (!readOnly) {
          const created = createNewNote(
            {
              pageType: 'finances',
              title: 'Finanças',
              content: createDefaultPageContent('finances'),
            },
            undefined,
            { activate: false },
          );
          if (created) setActiveFinanceNoteId(created.id);
        }
      } else if (!activeFinanceNoteId || !allFinanceNotes.some((n) => n.id === activeFinanceNoteId)) {
        setActiveFinanceNoteId(allFinanceNotes[0].id);
      }
      handleOpenLibrary('finances');
    },
    [
      activeFinanceNoteId,
      allFinanceNotes,
      createNewNote,
      handleOpenLibrary,
      readOnly,
    ],
  );

  const handleCreateFinanceBook = useCallback(() => {
    if (readOnly) return;
    const created = createNewNote(
      {
        pageType: 'finances',
        title: 'Finanças',
        content: createDefaultPageContent('finances'),
      },
      undefined,
      { activate: false },
    );
    if (created) {
      setActiveFinanceNoteId(created.id);
      handleOpenLibrary('finances');
    }
  }, [createNewNote, handleOpenLibrary, readOnly]);

  const handleDeleteFinanceBook = useCallback(
    (id: string) => {
      if (readOnly) return;
      if (activeFinanceNoteId === id) {
        const fallback = allFinanceNotes.find((n) => n.id !== id);
        setActiveFinanceNoteId(fallback?.id ?? null);
      }
      permanentlyDeleteNote(id);
    },
    [activeFinanceNoteId, allFinanceNotes, permanentlyDeleteNote, readOnly],
  );

  const eventsPendingCount = useMemo(
    () => countUrgentEventItems([...allEventNotes, ...allFinanceNotes], unlockedIds, todayIso),
    [allEventNotes, allFinanceNotes, unlockedIds, todayIso],
  );

  /** Opens the system Eventos screen (never auto-creating a blank event so the user picks wedding/preset). */
  const handleOpenEvents = useCallback(
    (targetNoteId?: string) => {
      const requestedId = typeof targetNoteId === 'string' ? targetNoteId : undefined;
      if (requestedId && allEventNotes.some((n) => n.id === requestedId)) {
        setActiveEventNoteId(requestedId);
      } else if (
        allEventNotes.length > 0 &&
        (!activeEventNoteId || !allEventNotes.some((n) => n.id === activeEventNoteId))
      ) {
        setActiveEventNoteId(allEventNotes[0].id);
      }
      handleOpenLibrary('events');
    },
    [activeEventNoteId, allEventNotes, handleOpenLibrary],
  );

  const eventIconForPreset = (preset: EventPresetKind): string => {
    const map: Record<EventPresetKind, string> = {
      wedding: ':icon:wedding-rings:',
      party: ':icon:party-confetti:',
      corporate: ':icon:briefcase:',
      trip: ':icon:honeymoon:',
      custom: ':icon:champagne:',
    };
    return map[preset];
  };

  const handleCreateEventBook = useCallback(
    (opts?: Partial<CreateEventFormValues>) => {
      if (readOnly) return;
      const { title, ...form } = opts ?? {};
      const preset = form.preset ?? 'wedding';
      const data = createEventFromForm(form, todayIso);
      const created = createNewNote(
        {
          pageType: 'events',
          title: title?.trim() || (preset === 'wedding' ? 'Nosso Casamento' : 'Novo Evento'),
          icon: eventIconForPreset(preset),
          content: serializeEventsData(data),
        },
        undefined,
        { activate: false },
      );
      if (created) {
        setActiveEventNoteId(created.id);
        handleOpenLibrary('events');
      }
    },
    [createNewNote, handleOpenLibrary, readOnly, todayIso],
  );

  const handleDuplicateEventBook = useCallback(
    (sourceNoteId: string, newTitle: string, opts?: DuplicateEventOptions) => {
      if (readOnly) return;
      const source = allEventNotes.find((n) => n.id === sourceNoteId);
      if (!source || isNoteLocked(source)) return;
      const parsed = parseEventsData(source.content);
      const cloned = duplicateEventData(parsed, opts);
      const created = createNewNote(
        {
          pageType: 'events',
          title: newTitle.trim() || `${source.title.trim() || 'Evento'} (Cópia)`,
          icon: source.icon || eventIconForPreset(cloned.preset),
          content: serializeEventsData(cloned),
        },
        undefined,
        { activate: false },
      );
      if (created) {
        setActiveEventNoteId(created.id);
        handleOpenLibrary('events');
        showFeedback(`Evento "${created.title}" duplicado!`);
      }
    },
    [allEventNotes, createNewNote, handleOpenLibrary, isNoteLocked, readOnly, showFeedback],
  );

  const handleUpdateEventContentById = useCallback(
    (noteId: string, content: string) => {
      if (readOnly) return;
      const target = allEventNotes.find((n) => n.id === noteId);
      if (!target || target.lockedEdit || isNoteLocked(target)) return;
      updateNote(noteId, { content });
    },
    [allEventNotes, isNoteLocked, readOnly, updateNote],
  );

  const handleDeleteEventBook = useCallback(
    (id: string) => {
      if (readOnly) return;
      if (activeEventNoteId === id) {
        const fallback = allEventNotes.find((n) => n.id !== id);
        setActiveEventNoteId(fallback?.id ?? null);
      }
      permanentlyDeleteNote(id);
    },
    [activeEventNoteId, allEventNotes, permanentlyDeleteNote, readOnly],
  );

  const handlePrintNote = async (noteId: string | null) => {
    const title = notes.find((n) => n.id === noteId)?.title ?? '';
    if (!(await printPage(title))) showFeedback('Este aparelho não abriu a impressão.');
  };

  /** Saves a page of Finanças. A bill of an event that was paid there is paid in the event too. */
  const handleUpdateFinanceContent = useCallback(
    (noteId: string, content: string) => {
      const before = notes.find((n) => n.id === noteId)?.content ?? '';
      updateNote(noteId, { content });
      const linked = allEventNotes.filter(
        (n) => !n.lockedEdit && !isNoteLocked(n) && n.content.includes(noteId),
      );
      if (linked.length === 0) return;
      const changes = findPaidChanges(before, content);
      if (changes.size === 0) return;
      for (const event of linked) {
        const next = applyPaidChanges(parseEventsData(event.content), noteId, changes, todayIso);
        if (next) updateNote(event.id, { content: serializeEventsData(next) });
      }
    },
    [allEventNotes, isNoteLocked, notes, todayIso, updateNote],
  );

  const { widgetColors, theme, themePreference, surfaceTone, iconAccent, customAccent } = prefs;
  useHomeWidgets({
    notes: myDaySourceNotes,
    todayIso,
    hidden: prefs.myDayHidden,
    theme: useMemo(
      () => widgetTheme({ widgetColors, theme, themePreference, surfaceTone, iconAccent, customAccent }),
      [customAccent, iconAccent, surfaceTone, theme, themePreference, widgetColors],
    ),
    saveState,
    readOnly,
    canWrite: useCallback((n: Note) => !n.lockedEdit && !isNoteLocked(n), [isNoteLocked]),
    onUpdate: handleUpdateFinanceContent,
    onCreateFinances: useCallback(
      (content: string) => {
        const made = createNewNote({ pageType: 'finances', title: 'Finanças', content }, undefined, { activate: false });
        if (made) setActiveFinanceNoteId(made.id);
      },
      [createNewNote],
    ),
    onNotify: showFeedback,
  });

  /** Atomically creates or updates linked Finanças expense items for one or more event vendor payments. */
  const handleSyncEventPaymentsToFinances = useCallback(
    ({
      eventTitle,
      entries,
      onlyExisting = false,
    }: {
      eventTitle: string;
      entries: readonly EventPaymentEntry[];
      onlyExisting?: boolean;
    }): Record<string, { financeNoteId: string; financeItemId: string }> | null => {
      if (readOnly || entries.length === 0) return null;
      const canWrite = (n: Note) => !n.lockedEdit && !isNoteLocked(n);
      const firstPage = allFinanceNotes.find(canWrite) ?? null;

      // One that was posted before stays in its own page of Finanças.
      const byPage = new Map<Note | null, EventPaymentEntry[]>();
      for (const entry of entries) {
        const own = allFinanceNotes.find((n) => n.id === entry.payment.linkedFinanceNoteId);
        if (onlyExisting && !own) continue;
        const page = own ?? firstPage;
        byPage.set(page, [...(byPage.get(page) ?? []), entry]);
      }

      const links: Record<string, { financeNoteId: string; financeItemId: string }> = {};
      let created = 0;
      let updated = 0;
      let missing = 0;
      let locked = false;
      for (const [page, own] of byPage) {
        if (page ? !canWrite(page) : allFinanceNotes.length > 0) {
          locked = true;
          continue;
        }
        const base = page ? parseFinancesData(page.content) : createDefaultFinancesData();
        const posted = postPaymentsToFinances(base, eventTitle, own, { onlyExisting });
        if (!onlyExisting) missing += own.length - posted.created - posted.updated;
        if (posted.created + posted.updated === 0) continue;
        const content = serializeFinancesData(posted.data);
        let financeNoteId = page?.id;
        if (financeNoteId) {
          updateNote(financeNoteId, { content });
        } else {
          const made = createNewNote({ pageType: 'finances', title: 'Finanças', content }, undefined, {
            activate: false,
          });
          if (!made) return null;
          setActiveFinanceNoteId(made.id);
          financeNoteId = made.id;
        }
        created += posted.created;
        updated += posted.updated;
        for (const [paymentId, financeItemId] of Object.entries(posted.links)) {
          links[paymentId] = { financeNoteId, financeItemId };
        }
      }

      if (locked) {
        showFeedback(
          onlyExisting
            ? 'Em Finanças esta parcela não mudou: a página está bloqueada.'
            : 'Desbloqueie o caderno de Finanças para lançar parcelas.',
        );
      } else if (missing > 0) {
        showFeedback(`A página de Finanças está cheia: ${missing} parcela(s) ficaram de fora.`);
      } else if (created + updated === 1) {
        showFeedback(created === 1 ? 'Parcela lançada em Finanças!' : 'Parcela atualizada em Finanças!');
      } else if (created + updated > 1) {
        showFeedback(`${created + updated} parcela(s) sincronizada(s) com Finanças!`);
      }
      return created + updated > 0 ? links : null;
    },
    [allFinanceNotes, createNewNote, isNoteLocked, readOnly, showFeedback, updateNote],
  );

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

  /** Opens a project folder's flashcards deck (or creates an empty folder-scoped deck to review its inline cards). */
  const handleReviewFolderFlashcards = useCallback(
    (folderId: string) => {
      const folder = activeFolders.find((f) => f.id === folderId);
      const subtreeIds = new Set<string>([folderId]);
      let added = true;
      while (added) {
        added = false;
        for (const f of activeFolders) {
          if (f.parentId && subtreeIds.has(f.parentId) && !subtreeIds.has(f.id)) {
            subtreeIds.add(f.id);
            added = true;
          }
        }
      }
      const directDeck = notes.find(
        (n) =>
          !n.trashedAt &&
          !n.archived &&
          n.folderId === folderId &&
          getNotePageType(n) === 'flashcards',
      );
      const subtreeDeck =
        directDeck ??
        notes.find(
          (n) =>
            !n.trashedAt &&
            !n.archived &&
            n.folderId != null &&
            subtreeIds.has(n.folderId) &&
            getNotePageType(n) === 'flashcards',
        );

      setMyDayOpen(false);
      setActiveFolderId(null);
      setStudyRecallMode(false);
      if (subtreeDeck) {
        handleSelectNote(subtreeDeck.id);
        return;
      }
      if (readOnly) {
        handleOpenOrCreateStudyDeck();
        return;
      }
      const created = createNewNote({
        pageType: 'flashcards',
        title: folder ? `Flashcards · ${folder.name}` : 'Flashcards do projeto',
        content: JSON.stringify({ cards: [], includeFolderNotes: true }),
        folderId,
        categoryId: null,
      });
      if (created) handleSelectNote(created.id);
    },
    [activeFolders, createNewNote, handleOpenOrCreateStudyDeck, handleSelectNote, notes, readOnly],
  );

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
  }, [setSecondaryNoteId]);

  // Turn off Active Recall test view when switching to a non-standard note
  useEffect(() => {
    setStudyRecallMode(false);
  }, [activeNoteId]);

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
    [createSubpage, handleSelectNote, isMobileScreen, isNoteLocked, readOnly, setOpenTabIds, setSecondaryNoteId, showFeedback, updateNote],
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
    [activeNote, handleCreateNote, setSecondaryNoteId, showFeedback],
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
      } else if (action.target === 'finances') {
        handleOpenFinances();
      } else if (action.target === 'subscriptions') {
        setToSubscriptions(true);
        handleOpenFinances();
      } else if (action.target === 'events') {
        handleOpenEvents();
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
      updateSystemMediaLibrary((prev) => pruneLibraryFolderIds(prev, [id]));
      if (activeFolderId === id) {
        setActiveFolderId(target.parentId ?? null);
      }
      showFeedback(`Pasta "${target.name}" removida — páginas preservadas`);
    },
    [activeFolderId, deleteWorkspaceFolder, folders, showFeedback, updateSystemMediaLibrary],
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
    [],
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
    [activeNote, handleCreateSubpage, isNoteLocked],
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
    [],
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

  const handleOpenAiStudio = useCallback(
    (tab: AiStudioTab = 'chat', scope?: AiChatScope) => {
      setAiStudio({ open: true, tab, scope });
    },
    [],
  );

  const handleToggleAiStudio = useCallback(() => {
    setAiStudio((prev) => (prev.open ? { ...prev, open: false } : { open: true, tab: 'chat' }));
  }, []);

  const handleOpenAiSettings = useCallback(() => {
    setAiStudio((prev) => (prev.open ? { ...prev, open: false } : prev));
    setAppSettingsSection('ai');
    setAppSettingsOpen(true);
  }, []);

  const handleInsertAiIntoNote = useCallback(
    (markdown: string) => {
      if (readOnly || !activeNote || getNotePageType(activeNote) !== 'note' || isNoteLocked(activeNote) || activeNote.lockedEdit) {
        showFeedback('A página atual não pode ser editada agora');
        return;
      }
      const trimmed = markdown.trim();
      if (!trimmed) return;
      const store = noteFallbackHistoryRef.current;
      if (store.noteId !== activeNote.id) {
        store.noteId = activeNote.id;
        store.past = [];
        store.future = [];
      }
      store.past.push({ title: activeNote.title, content: activeNote.content });
      if (store.past.length > 40) store.past.shift();
      store.future = [];
      const nextContent = activeNote.content.trim()
        ? `${activeNote.content.trimEnd()}\n\n${trimmed}`
        : trimmed;
      updateNote(activeNote.id, { content: nextContent });
      showFeedback('Conteúdo da IA inserido na página');
    },
    [activeNote, isNoteLocked, readOnly, showFeedback, updateNote],
  );

  const handleReplaceNoteWithAi = useCallback(
    async (markdown: string) => {
      if (readOnly || !activeNote || getNotePageType(activeNote) !== 'note' || isNoteLocked(activeNote) || activeNote.lockedEdit) {
        showFeedback('A página atual não pode ser editada agora');
        return;
      }
      const trimmed = markdown.trim();
      if (!trimmed) return;
      try {
        await saveNoteVersionSnapshot(activeNote, 'pre-restore');
      } catch {
        // Best-effort snapshot; fallback undo stack still captures previous content.
      }
      const store = noteFallbackHistoryRef.current;
      if (store.noteId !== activeNote.id) {
        store.noteId = activeNote.id;
        store.past = [];
        store.future = [];
      }
      store.past.push({ title: activeNote.title, content: activeNote.content });
      if (store.past.length > 40) store.past.shift();
      store.future = [];
      updateNote(activeNote.id, { content: trimmed });
      showFeedback('Página atualizada (snapshot salvo no histórico)');
    },
    [activeNote, isNoteLocked, readOnly, showFeedback, updateNote],
  );

  const handleCreateNoteFromAi = useCallback(
    (title: string, content: string) => {
      if (readOnly) {
        showFeedback('Modo somente leitura: não dá para criar página');
        return;
      }
      const folderId = activeFolderId ?? activeNote?.folderId ?? null;
      createNewNote({
        title: title.trim() || 'Nota da IA',
        content,
        pageType: 'note',
        folderId,
      });
      setActiveFolderId(null);
      setMyDayOpen(false);
      setViewMode('blocks');
      setAiStudio((prev) => ({ ...prev, open: false }));
      showFeedback(`Página "${title.trim() || 'Nota da IA'}" criada`);
    },
    [activeFolderId, activeNote?.folderId, createNewNote, readOnly, setViewMode, showFeedback],
  );

  const handleImportAiFlashcards = useCallback(
    (cards: GeneratedFlashcardDraft[], from: FlashcardSource) => {
      if (readOnly) {
        showFeedback('Modo somente leitura: não dá para salvar flashcards');
        return;
      }
      if (!cards.length) return;
      // Next to what they were made from, whatever page is open by now.
      const page = 'noteId' in from ? notes.find((n) => n.id === from.noteId && !n.trashedAt) : undefined;
      const folderId =
        'folderId' in from ? from.folderId : (categories.find((c) => c.id === page?.categoryId) ?? page)?.folderId;
      const folder = activeFolders.find((f) => f.id === folderId);
      const takesCards = (n: Note) =>
        !n.trashedAt && !n.archived && !n.lockedEdit && !isNoteLocked(n) && getNotePageType(n) === 'flashcards';
      const existingDeck =
        page && takesCards(page) ? page : folder && notes.find((n) => n.folderId === folder.id && takesCards(n));

      const now = Date.now();
      const baseData = existingDeck
        ? parseFlashcardsData(existingDeck.content)
        : { cards: [], includeFolderNotes: true };
      const existingKeys = new Set(
        baseData.cards.map((c) => c.front.trim().toLowerCase()),
      );
      const newCards: ManualFlashcard[] = [];
      for (let i = 0; i < cards.length; i += 1) {
        const draft = cards[i];
        const front = draft.front.trim();
        const back = draft.back.trim();
        if (!front || !back) continue;
        const key = front.toLowerCase();
        if (existingKeys.has(key)) continue;
        existingKeys.add(key);
        const tagText = draft.tags
          .map((t) => t.trim())
          .filter(Boolean)
          .join(', ');
        newCards.push({
          id:
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
              ? crypto.randomUUID()
              : `fc_ai_${now}_${i}`,
          front,
          back,
          ...(tagText ? { tag: tagText } : {}),
          createdAt: now + i,
        });
      }

      if (newCards.length === 0) {
        showFeedback('Todos os flashcards selecionados já existem no baralho');
        return;
      }

      const serialized = JSON.stringify(
        {
          cards: [...baseData.cards, ...newCards],
          includeFolderNotes: baseData.includeFolderNotes !== false,
        },
        null,
        2,
      );

      if (existingDeck) {
        updateNote(existingDeck.id, { content: serialized });
        setMyDayOpen(false);
        setActiveFolderId(null);
        handleSelectNote(existingDeck.id);
      } else {
        createNewNote({
          pageType: 'flashcards',
          title: `Flashcards · ${('folderId' in from ? folder?.name : page?.title)?.trim() || 'Estudos'}`,
          content: serialized,
          folderId: folder?.id ?? null,
          categoryId: null,
        });
        setMyDayOpen(false);
        setActiveFolderId(null);
      }
      setAiStudio((prev) => ({ ...prev, open: false }));
      showFeedback(
        `${newCards.length} ${newCards.length === 1 ? 'flashcard adicionado' : 'flashcards adicionados'} ao baralho`,
      );
    },
    [
      activeFolders,
      categories,
      createNewNote,
      handleSelectNote,
      isNoteLocked,
      notes,
      readOnly,
      showFeedback,
      updateNote,
    ],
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

  const activeFolder = useMemo(
    () =>
      activeFolderId
        ? activeFolders.find((f) => f.id === activeFolderId) ?? null
        : null,
    [activeFolderId, activeFolders],
  );

  useEffect(preloadScreens, []);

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
      let touchedProtected = false;
      for (const patch of patches) {
        const target = notes.find((n) => n.id === patch.noteId);
        if (!target || target.lockedEdit || isNoteLocked(target)) continue;
        if (target.lock) touchedProtected = true;
        await saveNoteVersionSnapshot(target, 'pre-restore');
        pushFallbackHistorySnap(target);
        updateNote(target.id, { title: patch.title, content: patch.content });
        totalCount += patch.replacements;
      }
      if (totalCount > 0) {
        recordActivity({
          category: 'edit',
          action: `Substituição em massa (${totalCount}×)`,
          detail: touchedProtected
            ? `${patches.length} página(s) atualizada(s) (termos ocultos por proteção)`
            : `"${query}" → "${replacement}" em ${patches.length} página(s)`,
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

  const closeEmojiPicker = useCallback(
    () => setEmojiPicker((prev) => ({ ...prev, open: false })),
    [],
  );

  useAppShortcutsAndBack({
    readOnly,
    notes,
    activeNote,
    activeFolderId,
    myDayOpen,
    libraryScreen,
    isMobileScreen,
    sidebarOpen: prefs.sidebarOpen,
    focusMode,
    openTabs,
    navHistory,
    validBackIndex,
    stageMotionKey,
    reviewerOpen,
    aiStudioOpen: aiStudio.open,
    imageStudioOpen: Boolean(imageStudioTarget),
    workspaceSearchOpen,
    graphOpen,
    appSettingsOpen,
    pageQuickMenuOpen: Boolean(pageQuickMenu),
    pageSettingsOpen: Boolean(pageSettingsAnchor),
    desktopSyncOpen,
    historyOpen,
    findBarOpen: findBar.open,
    backupModalOpen: Boolean(backupModal),
    projectTransferModalOpen: Boolean(projectTransferModal),
    conflictModalOpen,
    paletteOpen,
    pageCreateOpen: pageCreateTarget !== null,
    pinModalOpen: Boolean(pinModal),
    emojiPickerOpen: emojiPicker.open,
    gifPickerOpen,
    mediaModalOpen: Boolean(mediaModalKind),
    studyPdfOpen: Boolean(studyPdfTarget),
    secondaryPaneOpen: Boolean(secondaryNoteId),
    isNoteLocked,
    flushSave,
    showFeedback,
    handleCreateNote,
    handleOpenCalendar,
    handleOpenFinances,
    handleOpenEvents,
    handleCloseTab,
    handleSelectNote,
    reopenTab,
    handleGlobalUndo,
    handleGlobalRedo,
    handleNavBack,
    handleNavForward,
    handleToggleSidebar,
    handleSelectSideView,
    toggleReadWrite,
    toggleFocusMode,
    handleThemeToggle,
    onToggleAiStudio: handleToggleAiStudio,
    setFocusMode,
    setSidebarOpen,
    setActiveFolderId,
    setMyDayOpen,
    setLibraryScreen,
    setPaletteOpen,
    setAppSettingsOpen,
    setWorkspaceSearchOpen,
    setFindBar,
    setOutlineOpen,
    setHistoryTargetId,
    setHistoryOpen,
    setPageQuickMenu,
    setPageSettingsAnchor,
    setDesktopSyncOpen,
    setGraphOpen,
    setReviewerOpen,
    setImageStudioTarget,
    setBackupModal,
    setPageCreateTarget,
    setPinModal,
    setEmojiPickerOpenFalse: closeEmojiPicker,
    setGifPickerOpen,
    setMediaModalKind,
    setStudyPdfTarget,
    setSecondaryNoteId,
    setStudyRecallMode,
  });

  const activeNoteConflictCount = useMemo(() => {
    if (!activeNote) return 0;
    return pendingDriveConflicts.filter((c) => c.noteId === activeNote.id).length;
  }, [activeNote, pendingDriveConflicts]);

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
      : conflictToast
        ? conflictToast.message
        : feedbackToast?.message ?? null;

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
      editable && !isLocked && {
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
      { label: 'Finanças', icon: <WalletIcon size={14} />, shortcut: 'Alt+F', onSelect: handleOpenFinances },
      { label: 'Eventos', icon: <EventsIcon size={14} />, shortcut: 'Alt+E', onSelect: handleOpenEvents },
      { label: 'Livros (Estante)', icon: <BookOpenIcon size={14} />, onSelect: () => handleOpenLibrary('books') },
      { label: 'Galeria', icon: <ImageIcon size={14} />, onSelect: () => handleOpenLibrary('gallery') },
      { label: 'Arquivos', icon: <FolderIcon size={14} />, onSelect: () => handleOpenLibrary('files') },
      cofrePhase !== 'absent' && { label: 'Cofre', icon: <SafeIcon size={14} />, onSelect: () => handleOpenLibrary('cofre') },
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

  const calendarActive = !myDayOpen && getNotePageType(activeNote) === 'calendar';
  const financesActive = myDayOpen && libraryScreen === 'finances';
  const eventsActive = myDayOpen && libraryScreen === 'events';
  const mailActive = myDayOpen && libraryScreen === 'mail' && !graphOpen;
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
          financesActive={financesActive && !graphOpen}
          financesPendingCount={financesPendingCount}
          eventsActive={eventsActive && !graphOpen}
          eventsPendingCount={eventsPendingCount}
          mailActive={mailActive}
          galleryActive={myDayOpen && libraryScreen === 'gallery' && !graphOpen}
          filesActive={myDayOpen && libraryScreen === 'files' && !graphOpen}
          cofreActive={cofreShown && !graphOpen}
          galaxyOpen={graphOpen}
          unlockedProtectedCount={unlockedProtectedCount}
          cloudPhase={cloudPhase}
          cloudTitle={driveCloudTitle}
          onOpenMyDay={leaveGalaxy(handleOpenMyDay)}
          onOpenCalendar={leaveGalaxy(handleOpenCalendar)}
          onOpenFinances={leaveGalaxy(handleOpenFinances)}
          onOpenEvents={leaveGalaxy(handleOpenEvents)}
          onOpenMail={canReadGoogle() ? leaveGalaxy(() => handleOpenLibrary('mail')) : undefined}
          onOpenGallery={leaveGalaxy(() => handleOpenLibrary('gallery'))}
          onOpenFiles={leaveGalaxy(() => handleOpenLibrary('files'))}
          onOpenCofre={leaveGalaxy(() => handleOpenLibrary('cofre'))}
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
        onOpenMyDay={leaveGalaxy(handleOpenMyDay)}
        onOpenCalendar={leaveGalaxy(handleOpenCalendar)}
        onOpenFinances={leaveGalaxy(handleOpenFinances)}
        onOpenEvents={leaveGalaxy(handleOpenEvents)}
        onOpenMail={canReadGoogle() ? leaveGalaxy(() => handleOpenLibrary('mail')) : undefined}
        onOpenBooks={leaveGalaxy(() => handleOpenLibrary('books'))}
        onOpenGallery={leaveGalaxy(() => handleOpenLibrary('gallery'))}
        onOpenFiles={leaveGalaxy(() => handleOpenLibrary('files'))}
        onOpenGraph={() => {
          if (isMobileScreen) setSidebarOpen(false);
          setGraphOpen(true);
        }}
        calendarActive={calendarActive && !graphOpen}
        financesActive={financesActive && !graphOpen}
        financesPendingCount={financesPendingCount}
        eventsActive={eventsActive && !graphOpen}
        eventsPendingCount={eventsPendingCount}
        mailActive={mailActive}
        booksActive={myDayOpen && libraryScreen === 'books' && !graphOpen}
        galleryActive={myDayOpen && libraryScreen === 'gallery' && !graphOpen}
        filesActive={myDayOpen && libraryScreen === 'files' && !graphOpen}
        graphActive={graphOpen}
        cloudPhase={cloudPhase}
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
            <span role="status">{vaultFailed ? 'Falha ao gravar as notas no disco' : mirrorWarning} · Ver detalhes</span>
          </button>
        )}
        {!bookReading && (
          <TopBar
            isMobile={isMobileScreen}
            railMode={showRail}
            sidebarOpen={effectiveSidebarOpen}
            saveState={saveState}
            update={update?.notice}
            onPutAwayUpdate={update?.putAway}
            backupDueDays={
              !readOnly && !covered && notes.length > 0 && daysSinceBackup >= BACKUP_REMINDER_DAYS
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
                    : libraryScreen === 'cofre'
                      ? 'Cofre'
                      : libraryScreen === 'finances'
                        ? 'Finanças'
                        : libraryScreen === 'events'
                          ? 'Eventos'
                          : libraryScreen === 'mail'
                            ? 'E-mails'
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
            isPageAiOpen={Boolean(activeNote && pageAiAnchor?.noteId === activeNote.id)}
            onOpenPageAi={(rect) => {
              if (!activeNote) return;
              setPageQuickMenu(null);
              setPageSettingsAnchor(null);
              setPageAiAnchor((prev) =>
                prev?.noteId === activeNote.id ? null : { noteId: activeNote.id, rect },
              );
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
            cloudPhase={cloudPhase}
            cloudPending={cloudPending}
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
                  onClick={() => unlockEdit(activeNote.id)}
                >
                  <UnlockIcon size={12} />
                  <span>Destravar edição</span>
                </button>
              </div>
            </div>
          )}

        {!myDayOpen &&
          !activeFolder &&
          activeNote &&
          !activeTrashed &&
          activeNoteConflictCount > 0 && (
            <div className="archived-banner drive-conflict-banner" role="status">
              <span className="archived-banner-text">
                <RefreshCwIcon size={14} />
                <span>
                  {activeNoteConflictCount === 1
                    ? 'Esta página tem 1 conflito pendente do Google Drive.'
                    : `Esta página tem ${activeNoteConflictCount} conflitos pendentes do Google Drive.`}
                </span>
              </span>
              <div className="archived-banner-actions">
                <button
                  type="button"
                  className="spec-chip"
                  onClick={() => openConflictResolver(activeNote.id)}
                >
                  <span>Comparar e resolver</span>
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
              onOpenAiStudio={() => handleOpenAiStudio('chat')}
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
                notes={mediaSourceNotes}
                unlockedIds={unlockedIds}
                readOnly={readOnly}
                onSelectNote={handleSelectNote}
                onOpenPage={handleOpenMediaPage}
                onAddFiles={(files) => void handleAddFiles(files)}
                onDeleteLibraryMedia={readOnly ? undefined : handleDeleteLibraryMedia}
                onNotify={showFeedback}
              />
            ) : libraryScreen === 'files' ? (
              <FilesScreen
                notes={mediaSourceNotes}
                workspaceNotes={activeNotes}
                folders={activeFolders}
                categories={activeCategories}
                libraryContent={mediaLibraryContent}
                unlockedIds={unlockedIds}
                readOnly={readOnly}
                onSelectNote={handleSelectNote}
                onOpenPage={handleOpenMediaPage}
                onAddFiles={handleFilesAddFiles}
                onDeleteLibraryMedia={readOnly ? undefined : handleDeleteLibraryMedia}
                onMove={readOnly ? undefined : handleExplorerMove}
                onUndoMove={handleExplorerUndo}
                onRenameMedia={readOnly ? undefined : handleRenameLibraryMedia}
                onCreateFolder={readOnly ? undefined : handleFilesCreateFolder}
                onRenameFolder={readOnly ? undefined : renameWorkspaceFolder}
                onDeleteFolder={readOnly ? undefined : handleDeleteWorkspaceFolder}
                onCreateCategory={readOnly ? undefined : handleFilesCreateCategory}
                onRenameCategory={readOnly ? undefined : renameWorkspaceCategory}
                onDeleteCategory={readOnly ? undefined : handleDeleteWorkspaceCategory}
                onCreateNote={readOnly ? undefined : handleFilesCreateNote}
                onRenameNote={readOnly ? undefined : handleFilesRenameNote}
                onDeleteNotes={readOnly ? undefined : deleteNotesBatch}
                onNotify={showFeedback}
              />
            ) : libraryScreen === 'finances' ? (
              !activeFinanceNote ? (
                <section className="empty-state">
                  <EmptyStateArt kind="blank-page" size={118} />
                  <p className="empty-state-title">Finanças ainda não iniciado.</p>
                  <p className="empty-state-sub">
                    Controle assinaturas, receitas, contas, cartões, orçamento e metas em um módulo do sistema.
                  </p>
                  {!readOnly && (
                    <button
                      type="button"
                      className="primary-mono-btn"
                      onClick={handleCreateFinanceBook}
                    >
                      <PlusIcon size={16} />
                      <span>Iniciar Finanças</span>
                    </button>
                  )}
                </section>
              ) : isNoteLocked(activeFinanceNote) ? (
                <PinLockView
                  noteId={activeFinanceNote.id}
                  noteTitle={activeFinanceNote.title || 'Finanças'}
                  noteIcon={activeFinanceNote.icon}
                  lockMode={activeFinanceNote.lock?.mode}
                  hideTitle={Boolean(activeFinanceNote.lock?.hideTitle)}
                  onUnlock={(pin) => unlockNote(activeFinanceNote.id, pin)}
                />
              ) : (
                <FinancesPage
                  toSubscriptions={toSubscriptions}
                  onAtSubscriptions={handleAtSubscriptions}
                  note={activeFinanceNote}
                  allFinanceNotes={allFinanceNotes}
                  readOnly={readOnly || Boolean(activeFinanceNote.lockedEdit)}
                  isProtected={Boolean(activeFinanceNote.lock)}
                  onUpdateTitle={(title) =>
                    !readOnly &&
                    !activeFinanceNote.lockedEdit &&
                    updateNote(activeFinanceNote.id, { title })
                  }
                  onUpdateContent={(content) =>
                    !readOnly &&
                    !activeFinanceNote.lockedEdit &&
                    handleUpdateFinanceContent(activeFinanceNote.id, content)
                  }
                  onCreateFinancePage={readOnly ? undefined : handleCreateFinanceBook}
                  onDeleteFinancePage={readOnly ? undefined : handleDeleteFinanceBook}
                  onSelectFinanceBook={(id) => setActiveFinanceNoteId(id)}
                  onLockNow={() => handleLockNoteWithFeedback(activeFinanceNote.id)}
                  onOpenPinModal={(mode) => setPinModal({ noteId: activeFinanceNote.id, mode })}
                  onNotify={showFeedback}
                />
              )
            ) : libraryScreen === 'events' ? (
              activeEventNote && isNoteLocked(activeEventNote) ? (
                <PinLockView
                  noteId={activeEventNote.id}
                  noteTitle={activeEventNote.title || 'Eventos'}
                  noteIcon={activeEventNote.icon}
                  lockMode={activeEventNote.lock?.mode}
                  hideTitle={Boolean(activeEventNote.lock?.hideTitle)}
                  onUnlock={(pin) => unlockNote(activeEventNote.id, pin)}
                />
              ) : (
                <EventsPage
                  note={activeEventNote ?? null}
                  allEventNotes={allEventNotes}
                  lockedNoteIds={unlockedIds}
                  readOnly={readOnly || Boolean(activeEventNote?.lockedEdit)}
                  isProtected={Boolean(activeEventNote?.lock)}
                  onUpdateTitle={(title) =>
                    activeEventNote &&
                    !readOnly &&
                    !activeEventNote.lockedEdit &&
                    updateNote(activeEventNote.id, { title })
                  }
                  onUpdateContent={(content) =>
                    activeEventNote &&
                    !readOnly &&
                    !activeEventNote.lockedEdit &&
                    updateNote(activeEventNote.id, { content })
                  }
                  onUpdateEventContentById={readOnly ? undefined : handleUpdateEventContentById}
                  onCreateEventPage={readOnly ? undefined : handleCreateEventBook}
                  onDuplicateEventPage={readOnly ? undefined : handleDuplicateEventBook}
                  onDeleteEventPage={readOnly ? undefined : handleDeleteEventBook}
                  onSelectEventBook={(id) => setActiveEventNoteId(id)}
                  onSyncPaymentsToFinances={readOnly ? undefined : handleSyncEventPaymentsToFinances}
                  onLockNow={activeEventNote ? () => handleLockNoteWithFeedback(activeEventNote.id) : undefined}
                  onOpenPinModal={
                    activeEventNote ? (mode) => setPinModal({ noteId: activeEventNote.id, mode }) : undefined
                  }
                  onNotify={showFeedback}
                />
              )
            ) : libraryScreen === 'cofre' ? (
              <CofreScreen onNotify={showFeedback} />
            ) : libraryScreen === 'mail' ? (
              <MailScreen
                dark={prefs.theme === 'dark'}
                onNotify={showFeedback}
                onCreateTask={readOnly ? undefined : handleCreateTaskFromMail}
                onCreatePage={readOnly ? undefined : handleCreatePageFromMail}
              />
            ) : (
              <MyDayView
                notes={myDaySourceNotes}
                unlockedIds={unlockedIds}
                onSelectNote={handleSelectNote}
                onUpdateNoteContent={handleUpdateFinanceContent}
                onCreateQuickNote={handleCreateNote}
                onOpenCalendar={handleOpenCalendar}
                onOpenFinances={handleOpenFinances}
                onOpenEvents={handleOpenEvents}
                onOpenBooks={() => handleOpenLibrary('books')}
                onOpenMail={() => handleOpenLibrary('mail')}
                onOpenStudyDeck={handleOpenOrCreateStudyDeck}
                onNotify={showFeedback}
                onCreateTaskFromMail={readOnly ? undefined : handleCreateTaskFromMail}
                onCreatePageFromMail={readOnly ? undefined : handleCreatePageFromMail}
                hiddenSections={prefs.myDayHidden}
                onHideSection={handleHideMyDaySection}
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
                onReviewFolderFlashcards={handleReviewFolderFlashcards}
                onAskAiAboutFolder={(folderId) => {
                  setActiveFolderId(folderId);
                  handleOpenAiStudio('chat', 'folder');
                }}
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
                allNotes={userNotes}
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
                allNotes={userNotes}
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
                allNotes={userNotes}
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
                allNotes={userNotes}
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
                allNotes={userNotes}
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
                      allNotes={userNotes}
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
                        allNotes={userNotes}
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
                        allNotes={userNotes}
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
                  allNotes={userNotes}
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
          {lazyLoaded.aiStudio && (
            <Suspense fallback={null}>
              <AiAssistantModal
                open={aiStudio.open}
                initialTab={aiStudio.tab}
                initialScope={aiStudio.scope}
                activeNote={myDayOpen || activeFolder || activeLocked ? null : activeNote}
                activeFolderId={activeFolderId}
                notes={activeNotes}
                folders={activeFolders}
                categories={categories}
                unlockedIds={unlockedIds}
                readOnly={readOnly || Boolean(!myDayOpen && !activeFolder && activeNote?.lockedEdit)}
                onInsertIntoNote={handleInsertAiIntoNote}
                onReplaceNoteContent={handleReplaceNoteWithAi}
                onCreateNoteFromAi={handleCreateNoteFromAi}
                onImportGeneratedFlashcards={handleImportAiFlashcards}
                onSelectNote={(noteId) => {
                  if (isMobileScreen) setAiStudio((prev) => ({ ...prev, open: false }));
                  handleSelectNote(noteId);
                }}
                onOpenAiSettings={handleOpenAiSettings}
                onNotify={showFeedback}
                onClose={() => setAiStudio((prev) => ({ ...prev, open: false }))}
              />
            </Suspense>
          )}
        </div>

        {isMobileScreen && !focusMode && !bookReading && (
          <MobileBottomNav
            sidebarOpen={effectiveSidebarOpen}
            myDayPendingCount={myDayPendingCount}
            readOnly={readOnly}
            onToggleSidebar={handleToggleSidebar}
            onOpenCreateModal={() => {
              setSidebarOpen(false);
              setPageCreateTab('types');
              const targetFolderId = activeFolderId ?? activeNote?.folderId ?? null;
              setPageCreateTarget(
                targetFolderId ? { kind: 'folder', folderId: targetFolderId } : { kind: 'root' },
              );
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
        onPrintNote={() => void handlePrintNote(activeNoteId)}
        onImportNote={handleTriggerImport}
        onDeleteNote={deleteNote}
        onOpenMyDay={handleOpenMyDay}
        onOpenFinances={handleOpenFinances}
        onOpenEvents={handleOpenEvents}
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
        signedIn={driveStatus.phase !== 'off' || supabaseStatus.phase !== 'off'}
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
        onOpenAiStudio={(tab) => handleOpenAiStudio(tab ?? 'chat')}
        onOpenAiSettings={handleOpenAiSettings}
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
              : conflictToast
                ? 'Comparar'
                : pinToastNoteId
                  ? 'Bloquear agora'
                  : feedbackToast?.action?.label
        }
        onAction={
          lastDeleted
            ? undoDelete
            : lastArchived
              ? undoArchive
              : conflictToast
                ? () => openConflictResolver(conflictToast.noteId ?? undefined)
                : pinToastNoteId
                  ? () => {
                      const target = pinToastNoteId;
                      setPinToastNoteId(null);
                      handleLockNoteWithFeedback(target);
                    }
                  : feedbackToast?.action?.run
        }
        onDismiss={() => {
          if (lastDeleted) {
            dismissDeleted();
          } else if (lastArchived) {
            dismissArchived();
          } else if (conflictToast) {
            dismissConflictToast();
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
        accept=".poreproject,.pore,.json,.zip,application/json,application/zip,application/octet-stream"
        hidden
        onChange={(e) => void handleProjectFileChange(e)}
      />

      {projectDropActive && !readOnly && (
        <div className="project-drop-overlay" aria-hidden="true">
          <div className="project-drop-overlay-card">
            <UploadIcon size={28} />
            <strong>Solte para importar projeto no Pore</strong>
            <span>Suporta .pore-project.json, .pore-project.zip, .pore-project.pore e .poreproject</span>
          </div>
        </div>
      )}

      {lazyLoaded.backup && (
        <Suspense fallback={null}>
          <BackupModal
            state={backupModal}
            noteCount={notes.length}
            folderCount={folders.length}
            keepsCurrent={Boolean(copies?.on && copies.shelf)}
            synced={cloudPhase !== 'off'}
            onExport={handleRunExportBackup}
            onConfirmDownload={handleConfirmBackupDownload}
            onDecrypted={(parsed) => setBackupModal({ kind: 'confirm', parsed })}
            onConfirmRestore={confirmRestoreBackup}
            onClose={() => setBackupModal(null)}
          />
        </Suspense>
      )}

      {lazyLoaded.projectTransfer && (
        <Suspense fallback={null}>
          <ProjectTransferModal
            state={projectTransferModal}
            folders={activeFolders}
            onDecrypted={(parsed, targetParentFolderId, filename) =>
              setProjectTransferModal({
                kind: 'preview',
                parsed,
                targetParentFolderId,
                filename,
              })
            }
            onConfirmImport={async (parsed, targetParentFolderId) => {
              await applyParsedProject(parsed, targetParentFolderId);
            }}
            onConfirmExport={handleConfirmExportProject}
            onClose={() => setProjectTransferModal(null)}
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
            allNotes={userNotes}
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
            pendingConflictsCount={pendingDriveConflicts.length}
            onDriveSyncNow={driveSyncNow}
            onDriveChanged={refreshDrive}
            supabaseStatus={supabaseStatus}
            onSupabaseSyncNow={supabaseSyncNow}
            onSupabaseChanged={refreshSupabase}
            onEmptyWorkspace={emptyWorkspace}
            onExportBackup={handleExportBackup}
            onOpenConflictResolver={() => openConflictResolver()}
          />
        </Suspense>
      )}

      {lazyLoaded.conflicts && (
        <Suspense fallback={null}>
          <DriveConflictModal
            open={conflictModalOpen}
            conflicts={pendingDriveConflicts}
            initialNoteId={conflictModalNoteId}
            notes={notes}
            unlockedIds={unlockedIds}
            readOnly={readOnly}
            onResolve={handleResolveDriveConflict}
            onUnlockEdit={unlockEdit}
            onJumpToNote={(noteId) => {
              closeConflictResolver();
              const target = notes.find((n) => n.id === noteId);
              if (target && getNotePageType(target) === 'finances') {
                handleOpenFinances(noteId);
              } else if (target && getNotePageType(target) === 'events') {
                handleOpenEvents(noteId);
              } else if (target && isMediaLibraryNote(target)) {
                handleOpenLibrary('gallery');
              } else {
                handleSelectNote(noteId);
              }
            }}
            onClose={closeConflictResolver}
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
        onOpenAi={
          isMobileScreen && pageQuickMenu?.noteId === activeNote?.id
            ? (noteId, rect) => setPageAiAnchor({ noteId, rect })
            : undefined
        }
        viewMode={prefs.viewMode}
        onChangeViewMode={
          isMobileScreen &&
          pageQuickMenu?.noteId === activeNote?.id &&
          pageQuickMenuNote &&
          getNotePageType(pageQuickMenuNote) === 'note'
            ? setViewMode
            : undefined
        }
        studyRecallMode={studyRecallMode}
        onToggleStudyRecall={
          isMobileScreen &&
          pageQuickMenu?.noteId === activeNote?.id &&
          pageQuickMenuNote &&
          getNotePageType(pageQuickMenuNote) === 'note'
            ? () => setStudyRecallMode((prev) => !prev)
            : undefined
        }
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

      {lazyLoaded.pageAi && (
        <Suspense fallback={null}>
          <PageAiPopover
            open={Boolean(pageAiAnchor && activeNote && pageAiAnchor.noteId === activeNote.id && !activeLocked)}
            anchorRect={pageAiAnchor?.rect ?? null}
            note={activeNote && !activeLocked ? activeNote : null}
            readOnly={readOnly || isEditLocked}
            onInsertIntoNote={handleInsertAiIntoNote}
            onCreateNoteFromAi={handleCreateNoteFromAi}
            onImportGeneratedFlashcards={handleImportAiFlashcards}
            onOpenSideChat={() => handleOpenAiStudio('chat')}
            onOpenAiSettings={handleOpenAiSettings}
            onNotify={showFeedback}
            onClose={() => setPageAiAnchor(null)}
          />
        </Suspense>
      )}

      {lazyLoaded.pageSettings && (
        <Suspense fallback={null}>
          <PageSettingsPopover
            anchor={pageSettingsAnchor}
        note={pageSettingsNote}
        allNotes={userNotes}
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
        viewMode={prefs.viewMode}
        onChangeViewMode={setViewMode}
        studyRecallMode={studyRecallMode}
        onToggleStudyRecall={() => setStudyRecallMode((prev) => !prev)}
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
            window.setTimeout(() => void handlePrintNote(targetNoteId), 140);
          } else {
            void handlePrintNote(targetNoteId);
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
            notes={userNotes}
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
            initialSection={appSettingsSection}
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
            onClose={() => {
              setAppSettingsOpen(false);
              setAppSettingsSection('appearance');
            }}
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
            copies={copies}
            onRestoreCopy={(parsed) => setBackupModal({ kind: 'confirm', parsed })}
            update={update}
            onImportProject={readOnly ? undefined : () => handleTriggerImportProject()}
            onImportVault={handleTriggerImport}
            driveStatus={driveStatus}
            supabaseStatus={supabaseStatus}
            onOpenDesktopSync={() => setDesktopSyncOpen(true)}
            onOpenAiStudio={() => {
              setAppSettingsOpen(false);
              setAppSettingsSection('appearance');
              handleOpenAiStudio('chat');
            }}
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
