import {
  useEffect,
  useMemo,
  useSyncExternalStore,
  type Dispatch,
  type SetStateAction,
} from 'react';
import {
  canHandleBack,
  closeTopBackLayer,
  hasBackLayer,
  nextBackStep,
  subscribeBackLayers,
  type BackOverlay,
  type BackState,
} from '../lib/backNavigation';
import { cancelPeek, peekBack } from '../lib/motion/pages';
import { getNotePageType } from '../lib/pageTypes';
import { parsePlace, type PlaceHistory } from '../lib/placeHistory';
import { isNativeAndroid, reportNativeBackHandling } from '../lib/poreNative';
import type { LibraryScreen, Note, SideView } from '../types/note';

/** For stores App reads but need not re-render for. */
const subscribeNothing = () => () => {};

interface UseAppShortcutsAndBackOptions {
  readOnly: boolean;
  notes: Note[];
  activeNote: Note | null;
  activeFolderId: string | null;
  myDayOpen: boolean;
  libraryScreen: LibraryScreen | null;
  isMobileScreen: boolean;
  sidebarOpen: boolean;
  focusMode: boolean;
  openTabs: Note[];
  navHistory: PlaceHistory;
  validBackIndex: number;
  stageMotionKey: string;
  // Overlay state
  reviewerOpen: boolean;
  aiStudioOpen: boolean;
  imageStudioOpen: boolean;
  workspaceSearchOpen: boolean;
  graphOpen: boolean;
  appSettingsOpen: boolean;
  pageQuickMenuOpen: boolean;
  pageSettingsOpen: boolean;
  desktopSyncOpen: boolean;
  historyOpen: boolean;
  findBarOpen: boolean;
  backupModalOpen: boolean;
  projectTransferModalOpen: boolean;
  conflictModalOpen: boolean;
  paletteOpen: boolean;
  pageCreateOpen: boolean;
  pinModalOpen: boolean;
  emojiPickerOpen: boolean;
  gifPickerOpen: boolean;
  mediaModalOpen: boolean;
  studyPdfOpen: boolean;
  secondaryPaneOpen: boolean;
  // Predicates & actions
  isNoteLocked: (note: Note | null | undefined) => boolean;
  flushSave: () => void;
  showFeedback: (message: string, durationMs?: number) => void;
  handleCreateNote: () => void;
  handleOpenCalendar: () => void;
  handleOpenFinances: () => void;
  handleOpenEvents?: () => void;
  handleCloseTab: (id: string) => void;
  handleSelectNote: (id: string) => void;
  reopenTab: () => void;
  handleGlobalUndo: () => void;
  handleGlobalRedo: () => void;
  handleNavBack: () => void;
  handleNavForward: () => void;
  handleToggleSidebar: () => void;
  handleSelectSideView: (view: SideView, opts?: { keepOpen?: boolean }) => void;
  toggleReadWrite: () => void;
  toggleFocusMode: () => void;
  handleThemeToggle: () => void;
  onToggleAiStudio: () => void;
  // Setters
  setFocusMode: Dispatch<SetStateAction<boolean>>;
  setSidebarOpen: (open: boolean) => void;
  setActiveFolderId: Dispatch<SetStateAction<string | null>>;
  setMyDayOpen: Dispatch<SetStateAction<boolean>>;
  setLibraryScreen: Dispatch<SetStateAction<LibraryScreen | null>>;
  setPaletteOpen: Dispatch<SetStateAction<boolean>>;
  setAppSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setWorkspaceSearchOpen: Dispatch<SetStateAction<boolean>>;
  setFindBar: Dispatch<SetStateAction<{ open: boolean; replace: boolean }>>;
  setOutlineOpen: Dispatch<SetStateAction<boolean>>;
  setHistoryTargetId: Dispatch<SetStateAction<string | null>>;
  setHistoryOpen: Dispatch<SetStateAction<boolean>>;
  setPageQuickMenu: (next: null) => void;
  setPageSettingsAnchor: Dispatch<
    SetStateAction<{ noteId: string; initialTab?: 'general' | 'links' | 'share' } | null>
  >;
  setDesktopSyncOpen: Dispatch<SetStateAction<boolean>>;
  setGraphOpen: Dispatch<SetStateAction<boolean>>;
  setReviewerOpen: Dispatch<SetStateAction<boolean>>;
  setImageStudioTarget: (next: null) => void;
  setBackupModal: (next: null) => void;
  setPageCreateTarget: (next: null) => void;
  setPinModal: (next: null) => void;
  setEmojiPickerOpenFalse: () => void;
  setGifPickerOpen: Dispatch<SetStateAction<boolean>>;
  setMediaModalKind: (next: null | 'link') => void;
  setStudyPdfTarget: (next: null) => void;
  setSecondaryNoteId: Dispatch<SetStateAction<string | null>>;
  setStudyRecallMode: Dispatch<SetStateAction<boolean>>;
}

/**
 * Owns global keyboard shortcuts (capture-phase tab shortcuts, workspace keybindings,
 * Escape dismissal cascade) and Android predictive back navigation state.
 */
export function useAppShortcutsAndBack({
  readOnly,
  notes,
  activeNote,
  activeFolderId,
  myDayOpen,
  libraryScreen,
  isMobileScreen,
  sidebarOpen,
  focusMode,
  openTabs,
  navHistory,
  validBackIndex,
  stageMotionKey,
  reviewerOpen,
  aiStudioOpen,
  imageStudioOpen,
  workspaceSearchOpen,
  graphOpen,
  appSettingsOpen,
  pageQuickMenuOpen,
  pageSettingsOpen,
  desktopSyncOpen,
  historyOpen,
  findBarOpen,
  backupModalOpen,
  projectTransferModalOpen,
  conflictModalOpen,
  paletteOpen,
  pageCreateOpen,
  pinModalOpen,
  emojiPickerOpen,
  gifPickerOpen,
  mediaModalOpen,
  studyPdfOpen,
  secondaryPaneOpen,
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
  onToggleAiStudio,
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
  setEmojiPickerOpenFalse,
  setGifPickerOpen,
  setMediaModalKind,
  setStudyPdfTarget,
  setSecondaryNoteId,
  setStudyRecallMode,
}: UseAppShortcutsAndBackOptions): void {
  const noteOnScreen = Boolean(activeNote) && !activeFolderId && !myDayOpen;

  // Page and tab shortcuts, read before any field sees the key: Ctrl+Tab must switch pages
  // even from inside a code block, which would otherwise indent. In a normal browser tab
  // Chrome keeps Ctrl+T, Ctrl+W, Ctrl+N and Ctrl+Tab for itself; the desktop app and
  // Android get them, and Alt+N / Alt+W stay as aliases.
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
        key === 'tab'
          ? e.shiftKey
            ? -1
            : 1
          : !e.shiftKey && key === 'pagedown'
            ? 1
            : !e.shiftKey && key === 'pageup'
              ? -1
              : 0;
      let target: string | undefined;
      if (step !== 0) {
        stop();
        if (openTabs.length === 0) return;
        const current =
          activeNote && noteOnScreen ? openTabs.findIndex((t) => t.id === activeNote.id) : -1;
        const next =
          current === -1
            ? step > 0
              ? 0
              : openTabs.length - 1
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

      if (e.altKey && !mod && !e.shiftKey && key === 'f') {
        e.preventDefault();
        handleOpenFinances();
        return;
      }

      if (e.altKey && !mod && !e.shiftKey && key === 'e' && handleOpenEvents) {
        e.preventDefault();
        handleOpenEvents();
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

      if (mod && e.shiftKey && !e.altKey && key === 'r') {
        if (activeNote && !isNoteLocked(activeNote) && getNotePageType(activeNote) === 'note') {
          e.preventDefault();
          setStudyRecallMode((prev) => !prev);
          return;
        }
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
        } else if (
          activeNote &&
          !isNoteLocked(activeNote) &&
          getNotePageType(activeNote) === 'book'
        ) {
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
          !!t &&
          (t.tagName === 'INPUT' ||
            t.tagName === 'TEXTAREA' ||
            t.tagName === 'SELECT' ||
            t.isContentEditable);
        if (
          !inField &&
          noteOnScreen &&
          activeNote &&
          !isNoteLocked(activeNote) &&
          getNotePageType(activeNote) === 'note'
        ) {
          e.preventDefault();
          window.dispatchEvent(
            new CustomEvent('pore:select-all', { detail: { noteId: activeNote.id } }),
          );
          return;
        }
      }

      if (mod && !e.shiftKey && !e.altKey && key === 'h') {
        if (
          !readOnly &&
          activeNote &&
          !isNoteLocked(activeNote) &&
          getNotePageType(activeNote) === 'note'
        ) {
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

      if (mod && e.shiftKey && !e.altKey && key === 'c' && !imageStudioOpen) {
        e.preventDefault();
        handleGlobalRedo();
        return;
      }

      if (mod && !e.altKey && !imageStudioOpen) {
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

      if (mod && e.shiftKey && !e.altKey && key === 'a') {
        e.preventDefault();
        onToggleAiStudio();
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
        // Modals that manage their own Escape + busy guard handle themselves above.
        if (conflictModalOpen || projectTransferModalOpen || aiStudioOpen) {
          return;
        }
        if (reviewerOpen) {
          e.preventDefault();
          setReviewerOpen(false);
        } else if (imageStudioOpen) {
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
        } else if (pageQuickMenuOpen) {
          e.preventDefault();
          setPageQuickMenu(null);
        } else if (pageSettingsOpen) {
          e.preventDefault();
          setPageSettingsAnchor(null);
        } else if (desktopSyncOpen) {
          e.preventDefault();
          setDesktopSyncOpen(false);
        } else if (historyOpen) {
          e.preventDefault();
          setHistoryOpen(false);
        } else if (findBarOpen) {
          e.preventDefault();
          setFindBar((prev) => ({ ...prev, open: false }));
        } else if (backupModalOpen) {
          e.preventDefault();
          setBackupModal(null);
        } else if (paletteOpen) {
          e.preventDefault();
          setPaletteOpen(false);
        } else if (pageCreateOpen) {
          e.preventDefault();
          setPageCreateTarget(null);
        } else if (pinModalOpen) {
          e.preventDefault();
          setPinModal(null);
        } else if (emojiPickerOpen) {
          e.preventDefault();
          setEmojiPickerOpenFalse();
        } else if (gifPickerOpen) {
          e.preventDefault();
          setGifPickerOpen(false);
        } else if (mediaModalOpen) {
          e.preventDefault();
          setMediaModalKind(null);
        } else if (focusMode) {
          e.preventDefault();
          setFocusMode(false);
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [
    activeFolderId,
    activeNote,
    aiStudioOpen,
    appSettingsOpen,
    backupModalOpen,
    conflictModalOpen,
    desktopSyncOpen,
    emojiPickerOpen,
    findBarOpen,
    focusMode,
    gifPickerOpen,
    graphOpen,
    handleCloseTab,
    handleCreateNote,
    handleGlobalRedo,
    handleGlobalUndo,
    handleNavBack,
    handleNavForward,
    handleOpenCalendar,
    handleOpenEvents,
    handleOpenFinances,
    handleSelectSideView,
    handleThemeToggle,
    handleToggleSidebar,
    historyOpen,
    imageStudioOpen,
    isMobileScreen,
    isNoteLocked,
    libraryScreen,
    mediaModalOpen,
    myDayOpen,
    noteOnScreen,
    onToggleAiStudio,
    pageCreateOpen,
    pageQuickMenuOpen,
    pageSettingsOpen,
    paletteOpen,
    pinModalOpen,
    projectTransferModalOpen,
    readOnly,
    reopenTab,
    reviewerOpen,
    setActiveFolderId,
    setAppSettingsOpen,
    setBackupModal,
    setDesktopSyncOpen,
    setEmojiPickerOpenFalse,
    setFindBar,
    setFocusMode,
    setGifPickerOpen,
    setGraphOpen,
    setHistoryOpen,
    setHistoryTargetId,
    setImageStudioTarget,
    setLibraryScreen,
    setMediaModalKind,
    setMyDayOpen,
    setOutlineOpen,
    setPageCreateTarget,
    setPageQuickMenu,
    setPageSettingsAnchor,
    setPaletteOpen,
    setPinModal,
    setReviewerOpen,
    setStudyRecallMode,
    setWorkspaceSearchOpen,
    toggleFocusMode,
    toggleReadWrite,
    workspaceSearchOpen,
  ]);

  // Everything Android's back can undo, in one place. The handler below walks
  // it, and the native side hears whether there is anything at all: only then
  // does it take the gesture, so at the root the system plays its predictive
  // back-to-home animation.
  const backLayerOpen = useSyncExternalStore(
    isNativeAndroid() ? subscribeBackLayers : subscribeNothing,
    hasBackLayer,
  );
  const backState = useMemo<BackState>(
    () => ({
      open: {
        layer: backLayerOpen,
        reviewer: reviewerOpen,
        imageStudio: imageStudioOpen,
        workspaceSearch: workspaceSearchOpen,
        graph: graphOpen,
        appSettings: appSettingsOpen,
        pageQuickMenu: pageQuickMenuOpen,
        pageSettings: pageSettingsOpen,
        desktopSync: desktopSyncOpen,
        versionHistory: historyOpen,
        findBar: findBarOpen,
        backup: backupModalOpen,
        palette: paletteOpen,
        pageCreate: pageCreateOpen,
        pinModal: pinModalOpen,
        emojiPicker: emojiPickerOpen,
        gifPicker: gifPickerOpen,
        mediaModal: mediaModalOpen,
        drawer: isMobileScreen && sidebarOpen,
        studyPdf: studyPdfOpen,
        secondaryPane: secondaryPaneOpen,
        focusMode,
      },
      historyBack: validBackIndex >= 0,
    }),
    [
      backLayerOpen,
      reviewerOpen,
      imageStudioOpen,
      workspaceSearchOpen,
      graphOpen,
      appSettingsOpen,
      pageQuickMenuOpen,
      pageSettingsOpen,
      desktopSyncOpen,
      historyOpen,
      findBarOpen,
      backupModalOpen,
      paletteOpen,
      pageCreateOpen,
      pinModalOpen,
      emojiPickerOpen,
      gifPickerOpen,
      mediaModalOpen,
      isMobileScreen,
      sidebarOpen,
      studyPdfOpen,
      secondaryPaneOpen,
      focusMode,
      validBackIndex,
    ],
  );

  useEffect(() => {
    const closeOverlay = (overlay: BackOverlay) => {
      switch (overlay) {
        case 'layer':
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
          setEmojiPickerOpenFalse();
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
      const step = nextBackStep({
        ...backState,
        open: { ...backState.open, layer: hasBackLayer() },
      });
      if (!step) return;
      e.preventDefault();
      if (step.kind === 'overlay') {
        closeOverlay(step.overlay);
        return;
      }
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      handleNavBack();
    };

    window.addEventListener('pore:android-back', handleAndroidBack);
    return () => window.removeEventListener('pore:android-back', handleAndroidBack);
  }, [
    backState,
    handleNavBack,
    setAppSettingsOpen,
    setBackupModal,
    setDesktopSyncOpen,
    setEmojiPickerOpenFalse,
    setFindBar,
    setFocusMode,
    setGifPickerOpen,
    setGraphOpen,
    setHistoryOpen,
    setImageStudioTarget,
    setMediaModalKind,
    setPageCreateTarget,
    setPageQuickMenu,
    setPageSettingsAnchor,
    setPaletteOpen,
    setPinModal,
    setReviewerOpen,
    setSecondaryNoteId,
    setSidebarOpen,
    setStudyPdfTarget,
    setWorkspaceSearchOpen,
  ]);

  // While the finger is still down on Android's back gesture, the page follows it and shows
  // where back leads. Letting go arrives as `pore:android-back`, above.
  useEffect(() => {
    const onProgress = (e: Event) => {
      const progress = (e as CustomEvent<number>).detail;
      const step = nextBackStep({
        ...backState,
        open: { ...backState.open, layer: hasBackLayer() },
      });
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
}
