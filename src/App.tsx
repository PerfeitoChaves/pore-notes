import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react';
import { BlockEditor, type EditorCommandHandle } from './components/BlockEditor';
import { CommandPalette } from './components/CommandPalette';
import { EditorPane } from './components/EditorPane';
import { EmojiPicker } from './components/EmojiPicker';
import { FolderOverview } from './components/FolderOverview';
import { FooterBar } from './components/FooterBar';
import {
  FormatToolbar,
  type InlineFormatAction,
  type InsertBlockAction,
} from './components/FormatToolbar';
import { GifPicker } from './components/GifPicker';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ExitFocusIcon,
  PlusIcon,
  TrashIcon,
} from './components/Icons';
import { MarkdownPreview } from './components/MarkdownPreview';
import { MediaInsertModal, type MediaInsertResult, type MediaModalKind } from './components/MediaInsertModal';
import { MyDayView, countMyDayPendingItems } from './components/MyDayView';
import { PinLockView } from './components/PinLockView';
import { PinModal, type PinModalMode } from './components/PinModal';
import { PageTypeModal } from './components/PageTypeModal';
import { AgendaPage } from './components/pages/AgendaPage';
import { CanvasPage } from './components/pages/CanvasPage';
import { ChecklistPage } from './components/pages/ChecklistPage';
import { KanbanPage } from './components/pages/KanbanPage';
import { MatrixPage } from './components/pages/MatrixPage';
import { RoutinePage } from './components/pages/RoutinePage';
import { StreamPage } from './components/pages/StreamPage';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { UndoToast } from './components/UndoToast';
import { useNotes } from './hooks/useNotes';
import { usePrefs } from './hooks/usePrefs';
import { usePwaInstall } from './hooks/usePwaInstall';
import {
  createAttachmentBlock,
  createAudioBlock,
  createImageBlock,
  createLinkCardBlock,
  createVideoBlock,
} from './lib/blocks';
import { toggleChecklistLine } from './lib/markdown';
import {
  createDefaultPageContent,
  exportPageToMarkdown,
  getNotePageType,
  getPageTypeMeta,
} from './lib/pageTypes';
import {
  exportNoteAsMarkdown,
  exportWorkspaceBackup,
  getDaysSinceBackup,
  getDescendantIds,
  getFolderPath,
  getNoteAncestors,
  markBackupExported,
  parseWorkspaceBackup,
} from './lib/storage';

/** Show the backup reminder once the last export is at least this old. */
const BACKUP_REMINDER_DAYS = 7;
const HOUR_MS = 60 * 60 * 1000;
import type { Note, PageType, UserPrefs, WorkspaceStructure } from './types/note';

type PageCreateTarget =
  | { kind: 'root' }
  | { kind: 'subpage'; parentId: string }
  | { kind: 'folder'; folderId: string }
  | { kind: 'category'; categoryId: string; folderId: string | null };

export function App() {
  const {
    notes,
    activeNotes,
    archivedNotes,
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
    searchQuery,
    setSearchQuery,
    selectedTag,
    setSelectedTag,
    saveState,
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
    archiveNote,
    archiveNotesBatch,
    unarchiveNote,
    undoDelete,
    dismissDeleted,
    togglePin,
    togglePinBatch,
    exportNotesBatch,
    duplicateNote,
    importNote,
    createWorkspaceFolder,
    renameWorkspaceFolder,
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
  } = useNotes();

  const {
    prefs,
    focusMode,
    setFocusMode,
    toggleFocusMode,
    toggleTheme,
    setFont,
    stepFontSize,
    setViewMode,
    toggleReadWrite,
    setSidebarOpen,
    toggleSidebar,
    setAutoLockMinutes,
    applyPrefs,
  } = usePrefs();

  const {
    canInstall: pwaCanInstall,
    isInstalled: pwaInstalled,
    promptInstall,
  } = usePwaInstall();

  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [myDayOpen, setMyDayOpen] = useState(false);
  const [backupConfirmPending, setBackupConfirmPending] = useState<{
    notes: Note[];
    structure: WorkspaceStructure;
    prefs: UserPrefs;
  } | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [emojiPicker, setEmojiPicker] = useState<{
    open: boolean;
    mode: 'insert' | 'icon';
    initialTab: 'static' | 'animated';
  }>({ open: false, mode: 'insert', initialTab: 'static' });
  const [gifPickerOpen, setGifPickerOpen] = useState(false);
  const [mediaModalKind, setMediaModalKind] = useState<MediaModalKind | null>(null);
  const [pinModal, setPinModal] = useState<{ noteId: string; mode: PinModalMode } | null>(null);
  const [pageCreateTarget, setPageCreateTarget] = useState<PageCreateTarget | null>(null);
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
  const [isNarrowScreen, setIsNarrowScreen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 900 : false,
  );

  const typingTimerRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const archiveTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const editorHandleRef = useRef<EditorCommandHandle>(null);

  useEffect(() => {
    const handleResize = () => {
      setIsNarrowScreen(window.innerWidth < 900);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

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

  const showFeedback = useCallback((message: string) => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    dismissArchived();
    setPinToastNoteId(null);
    setFeedbackToast(message);
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedbackToast(null);
      feedbackTimerRef.current = null;
    }, 2600);
  }, [dismissArchived]);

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
      queueArchiveToast({
        kind: 'note',
        ids: [id],
        message: `Nota "${title}" arquivada`,
      });
    },
    [archiveNote, notes, queueArchiveToast],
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

  const myDayPendingCount = useMemo(
    () => countMyDayPendingItems(activeNotes, unlockedIds),
    [activeNotes, unlockedIds],
  );

  const handleOpenMyDay = useCallback(() => {
    setActiveFolderId(null);
    setMyDayOpen(true);
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  }, [setSidebarOpen]);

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

  const handleExportBackup = useCallback(async () => {
    const snap = await getBackupSnapshot();
    exportWorkspaceBackup(snap.notes, snap.structure, prefs);
    markBackupExported();
    setDaysSinceBackup(0);
    showFeedback('Backup completo (.json) exportado');
  }, [getBackupSnapshot, prefs, showFeedback]);

  const handleTriggerImportBackup = useCallback(() => {
    backupInputRef.current?.click();
  }, []);

  const handleBackupFileChange = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const raw = await file.text();
        const parsed = parseWorkspaceBackup(raw);
        if (!parsed) {
          showFeedback('Arquivo de backup inválido');
          return;
        }
        setBackupConfirmPending(parsed);
      } catch {
        showFeedback('Falha ao ler arquivo de backup');
      }
    },
    [showFeedback],
  );

  const confirmRestoreBackup = useCallback(() => {
    if (!backupConfirmPending) return;
    restoreWorkspaceBackup({
      notes: backupConfirmPending.notes,
      structure: backupConfirmPending.structure,
    });
    applyPrefs(backupConfirmPending.prefs);
    setActiveFolderId(null);
    setMyDayOpen(false);
    setBackupConfirmPending(null);
    showFeedback('Backup restaurado com sucesso');
  }, [applyPrefs, backupConfirmPending, restoreWorkspaceBackup, showFeedback]);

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
      if (pageType === 'note' && prefs.viewMode === 'read') {
        setViewMode('blocks');
      }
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
      createNewNote({
        title: clean,
        pageType: 'note',
        content: '',
      });
      setActiveFolderId(null);
      setMyDayOpen(false);
      if (prefs.viewMode === 'read') {
        setViewMode('blocks');
      }
      showFeedback(`Página "${clean}" criada`);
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
      if (pageType === 'note' && prefs.viewMode === 'read') {
        setViewMode('blocks');
      }
      setFocusTitleToken((prev) => prev + 1);
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setSidebarOpen(false);
      }
    },
    [createSubpage, prefs.viewMode, setSidebarOpen, setViewMode],
  );

  const handleCreateSubpage = useCallback(
    (parentId?: string) => {
      const targetParentId = parentId ?? activeNote?.id;
      if (!targetParentId) {
        handleCreateNote();
        return;
      }
      setPageCreateTarget({ kind: 'subpage', parentId: targetParentId });
    },
    [activeNote?.id, handleCreateNote],
  );

  const handleSelectNote = useCallback(
    (id: string) => {
      setMyDayOpen(false);
      setActiveFolderId(null);
      setActiveNoteId(id);
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        setSidebarOpen(false);
      }
    },
    [setActiveNoteId, setSidebarOpen],
  );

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
      setSidebarCreatePrompt((prev) => ({ kind, token: (prev?.token ?? 0) + 1 }));
    },
    [focusMode, prefs.sidebarOpen, setFocusMode, setSidebarOpen],
  );

  const handleToggleSidebar = useCallback(() => {
    if (focusMode) {
      setFocusMode(false);
      setSidebarOpen(true);
      return;
    }
    toggleSidebar();
  }, [focusMode, setFocusMode, setSidebarOpen, toggleSidebar]);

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
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const raw = await file.text();
        importNote(file.name, raw);
        setActiveFolderId(null);
        setMyDayOpen(false);
        if (prefs.viewMode === 'read') {
          setViewMode('blocks');
        }
        showFeedback('Nota importada');
      } catch {
        showFeedback('Falha ao ler o arquivo');
      }
    },
    [importNote, prefs.viewMode, setViewMode, showFeedback],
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
      if (!prefs.sidebarOpen) {
        setSidebarOpen(true);
      }
      if (focusMode) {
        setFocusMode(false);
      }
    },
    [setSelectedTag, prefs.sidebarOpen, setSidebarOpen, focusMode, setFocusMode],
  );

  const handleFormatInline = useCallback(
    (action: InlineFormatAction) => {
      if (prefs.viewMode === 'read') {
        setViewMode('blocks');
      }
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
      if (prefs.viewMode === 'read') {
        setViewMode('blocks');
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
      if (prefs.viewMode === 'read') {
        setViewMode('blocks');
      }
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

  // Global keyboard shortcuts
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (mod && !e.altKey && !e.shiftKey && key === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }

      if (e.altKey && !mod && !e.shiftKey && key === 'n') {
        e.preventDefault();
        handleCreateNote();
        return;
      }

      if (e.altKey && !mod && !e.shiftKey && key === 'h') {
        e.preventDefault();
        setMyDayOpen((prev) => {
          const next = !prev;
          if (next) setActiveFolderId(null);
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
        toggleTheme();
        return;
      }

      if (mod && e.shiftKey && !e.altKey && key === 'k' && activeNote && !isNoteLocked(activeNote)) {
        e.preventDefault();
        setMediaModalKind('link');
        return;
      }

      if (e.key === 'Escape') {
        if (backupConfirmPending) {
          e.preventDefault();
          setBackupConfirmPending(null);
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
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [
    activeNote,
    isNoteLocked,
    backupConfirmPending,
    paletteOpen,
    pageCreateTarget,
    pinModal,
    emojiPicker.open,
    gifPickerOpen,
    mediaModalKind,
    focusMode,
    handleCreateNote,
    handleToggleSidebar,
    toggleReadWrite,
    toggleFocusMode,
    toggleTheme,
    setFocusMode,
  ]);

  const activeFolder = useMemo(
    () =>
      activeFolderId
        ? activeFolders.find((f) => f.id === activeFolderId) ?? null
        : null,
    [activeFolderId, activeFolders],
  );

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
  const activePageType = getNotePageType(activeNote);
  const childSubpages = useMemo(() => {
    if (!activeNote) return [];
    return activeNotes.filter((n) => n.parentId === activeNote.id);
  }, [activeNotes, activeNote]);
  const pageCreateHeading = useMemo(() => {
    if (!pageCreateTarget) return undefined;
    if (pageCreateTarget.kind === 'root') return 'Nova página';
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

  const effectiveSidebarOpen = prefs.sidebarOpen && !focusMode;
  const effectiveViewMode =
    isNarrowScreen && prefs.viewMode === 'split' ? 'blocks' : prefs.viewMode;

  const workspaceClass = [
    'workspace',
    isTyping && !focusMode ? 'workspace--typing' : '',
    focusMode ? 'workspace--focus' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const toastMessage = lastDeleted
    ? lastDeleted.notes.length === 1
      ? `Nota "${lastDeleted.notes[0].title.trim() || 'Sem título'}" excluída`
      : `${lastDeleted.notes.length} notas excluídas`
    : lastArchived
      ? lastArchived.message
      : feedbackToast;

  return (
    <div className="app-shell">
      <Sidebar
        open={effectiveSidebarOpen}
        notes={filteredNotes}
        allNotes={activeNotes}
        archivedNotes={archivedNotes}
        folders={activeFolders}
        archivedFolders={archivedFolders}
        categories={categories}
        activeNoteId={activeNoteId}
        activeFolderId={activeFolderId}
        myDayOpen={myDayOpen}
        myDayPendingCount={myDayPendingCount}
        autoLockMinutes={prefs.autoLockMinutes}
        unlockedProtectedCount={unlockedProtectedCount}
        pwaCanInstall={pwaCanInstall}
        pwaInstalled={pwaInstalled}
        unlockedIds={unlockedIds}
        searchQuery={searchQuery}
        selectedTag={selectedTag}
        createPromptTrigger={sidebarCreatePrompt}
        onOpenMyDay={handleOpenMyDay}
        onExportBackup={() => void handleExportBackup()}
        onImportBackup={handleTriggerImportBackup}
        onChangeAutoLockMinutes={setAutoLockMinutes}
        onLockAll={handleLockAllWithFeedback}
        onInstallPwa={handleInstallPwa}
        onSearchChange={setSearchQuery}
        onSelectTag={setSelectedTag}
        onSelectNote={handleSelectNote}
        onSelectFolder={handleSelectFolder}
        onCreateNote={handleCreatePageOfType}
        onOpenCreatePageInFolder={(folderId) =>
          setPageCreateTarget({ kind: 'folder', folderId })
        }
        onOpenCreatePageInCategory={(categoryId, folderId) =>
          setPageCreateTarget({ kind: 'category', categoryId, folderId })
        }
        onCreateSubpage={(parentId) => handleCreateSubpage(parentId)}
        onTogglePin={togglePin}
        onDeleteNote={deleteNote}
        onArchiveNote={handleArchiveNoteWithUndo}
        onUnarchiveNote={handleUnarchiveNote}
        onLockNote={handleLockNoteWithFeedback}
        onOpenPinModalForNote={(id, mode) => setPinModal({ noteId: id, mode })}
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
        onToggleFolderCollapse={toggleWorkspaceFolderCollapse}
        onMoveFolder={moveWorkspaceFolder}
        onDeleteFolder={handleDeleteWorkspaceFolder}
        onArchiveFolder={handleArchiveFolderWithUndo}
        onUnarchiveFolder={handleUnarchiveFolder}
        onCreateCategory={(name, folderId) => createWorkspaceCategory(name, folderId)}
        onRenameCategory={renameWorkspaceCategory}
        onToggleCategoryCollapse={toggleWorkspaceCategoryCollapse}
        onMoveCategory={moveWorkspaceCategory}
        onDeleteCategory={handleDeleteWorkspaceCategory}
        onMoveNote={moveNoteToContainer}
        onCloseMobile={() => setSidebarOpen(false)}
      />

      <main className={workspaceClass} onMouseMove={handleMouseMoveWorkspace}>
        {focusMode && (
          <button
            type="button"
            className="focus-exit-pill"
            onClick={() => setFocusMode(false)}
            title="Sair do modo foco (Esc)"
          >
            <ExitFocusIcon size={13} />
            <span>Esc</span>
          </button>
        )}

        <TopBar
          sidebarOpen={effectiveSidebarOpen}
          saveState={saveState}
          backupDueDays={
            notes.length > 0 && daysSinceBackup >= BACKUP_REMINDER_DAYS ? daysSinceBackup : null
          }
          viewMode={effectiveViewMode}
          theme={prefs.theme}
          focusMode={focusMode}
          hasActiveNote={Boolean(activeNote)}
          activeNote={activeNote}
          ancestors={ancestors}
          folderPath={folderPath}
          category={activeCategory}
          activeFolder={activeFolder}
          myDayOpen={myDayOpen}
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
          onToggleTheme={toggleTheme}
          onLockNow={() => activeNote && handleLockNoteWithFeedback(activeNote.id)}
          onLockAll={handleLockAllWithFeedback}
          onOpenPinModal={(mode) => {
            if (activeNote) setPinModal({ noteId: activeNote.id, mode });
          }}
          onOpenPalette={() => setPaletteOpen(true)}
          onExportBackup={() => void handleExportBackup()}
        />

        {!myDayOpen && !activeFolder && activeNote && activeArchived && (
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
                <span>Excluir</span>
              </button>
            </div>
          </div>
        )}

        {!myDayOpen &&
          !activeFolder &&
          activeNote &&
          !activeLocked &&
          activePageType === 'note' &&
          effectiveViewMode !== 'read' && (
            <FormatToolbar
              font={prefs.font}
              fontSize={prefs.fontSize}
              onChangeFont={setFont}
              onStepFontSize={stepFontSize}
              onFormatInline={handleFormatInline}
              onInsertBlock={handleInsertBlock}
            />
          )}

        {myDayOpen ? (
          <MyDayView
            notes={activeNotes}
            unlockedIds={unlockedIds}
            onSelectNote={handleSelectNote}
            onUpdateNoteContent={(id, content) => updateNote(id, { content })}
            onCreateQuickNote={handleCreateNote}
            onOpenPalette={() => setPaletteOpen(true)}
            onNotify={showFeedback}
          />
        ) : activeFolder ? (
          <FolderOverview
            folder={activeFolder}
            allFolders={activeFolders}
            allCategories={categories}
            allNotes={activeNotes}
            unlockedIds={unlockedIds}
            onRenameFolder={renameWorkspaceFolder}
            onSelectFolder={handleSelectFolder}
            onSelectNote={handleSelectNote}
            onCreatePageInFolder={(pageType, folderId, categoryId) =>
              handleCreatePageOfType(pageType, folderId, categoryId)
            }
            onOpenCreatePageInCategory={(categoryId, folderId) =>
              setPageCreateTarget({ kind: 'category', categoryId, folderId })
            }
            onCreateSubfolder={(name, parentId) => createWorkspaceFolder(name, parentId)}
            onCreateCategory={(name, folderId) => createWorkspaceCategory(name, folderId)}
            onToggleCategoryCollapse={toggleWorkspaceCategoryCollapse}
            onToggleNotePin={togglePin}
            onArchiveNote={handleArchiveNoteWithUndo}
            onDeleteNote={deleteNote}
            onArchiveFolder={handleArchiveFolderWithUndo}
            onDeleteFolder={handleDeleteWorkspaceFolder}
          />
        ) : !activeNote ? (
          <section className="empty-state">
            <p className="empty-state-title">
              {activeNotes.length === 0
                ? 'Sua página em branco espera por você.'
                : 'Nenhuma nota selecionada.'}
            </p>
            <button
              type="button"
              className="primary-mono-btn"
              onClick={handleCreateNote}
            >
              <PlusIcon size={15} />
              <span>Nova nota</span>
            </button>
            <span className="kbd-hint">Alt+N</span>
          </section>
        ) : activeLocked ? (
          <PinLockView
            noteId={activeNote.id}
            noteTitle={activeNote.title}
            noteIcon={activeNote.icon}
            onUnlock={(pin) => unlockNote(activeNote.id, pin)}
          />
        ) : activePageType === 'agenda' ? (
          <AgendaPage
            note={activeNote}
            childSubpages={childSubpages}
            onUpdateTitle={(title) => updateNote(activeNote.id, { title })}
            onUpdateContent={(content) => updateNote(activeNote.id, { content })}
            onCreateSubpage={() => handleCreateSubpage(activeNote.id)}
            onSelectNote={handleSelectNote}
          />
        ) : activePageType === 'kanban' ? (
          <KanbanPage
            note={activeNote}
            allNotes={notes}
            childSubpages={childSubpages}
            onUpdateTitle={(title) => updateNote(activeNote.id, { title })}
            onUpdateContent={(content) => updateNote(activeNote.id, { content })}
            onCreateSubpage={() => handleCreateSubpage(activeNote.id)}
            onSelectNote={handleSelectNote}
            onCreateLinkedNote={handleCreateLinkedNote}
          />
        ) : activePageType === 'matrix' ? (
          <MatrixPage
            note={activeNote}
            childSubpages={childSubpages}
            onUpdateTitle={(title) => updateNote(activeNote.id, { title })}
            onUpdateContent={(content) => updateNote(activeNote.id, { content })}
            onCreateSubpage={() => handleCreateSubpage(activeNote.id)}
            onSelectNote={handleSelectNote}
          />
        ) : activePageType === 'checklist' ? (
          <ChecklistPage
            note={activeNote}
            allNotes={notes}
            childSubpages={childSubpages}
            onUpdateTitle={(title) => updateNote(activeNote.id, { title })}
            onUpdateContent={(content) => updateNote(activeNote.id, { content })}
            onCreateSubpage={() => handleCreateSubpage(activeNote.id)}
            onSelectNote={handleSelectNote}
            onCreateLinkedNote={handleCreateLinkedNote}
          />
        ) : activePageType === 'routine' ? (
          <RoutinePage
            note={activeNote}
            childSubpages={childSubpages}
            onUpdateTitle={(title) => updateNote(activeNote.id, { title })}
            onUpdateContent={(content) => updateNote(activeNote.id, { content })}
            onCreateSubpage={() => handleCreateSubpage(activeNote.id)}
            onSelectNote={handleSelectNote}
          />
        ) : activePageType === 'stream' ? (
          <StreamPage
            note={activeNote}
            onUpdateTitle={(title) => updateNote(activeNote.id, { title })}
            onUpdateContent={(content) => updateNote(activeNote.id, { content })}
            onCreateSubpage={() => handleCreateSubpage(activeNote.id)}
          />
        ) : activePageType === 'canvas' ? (
          <CanvasPage
            note={activeNote}
            onUpdateTitle={(title) => updateNote(activeNote.id, { title })}
            onUpdateContent={(content) => updateNote(activeNote.id, { content })}
            onCreateSubpage={() => handleCreateSubpage(activeNote.id)}
          />
        ) : (
          <>
            {effectiveViewMode === 'split' ? (
              <div className="editor-stage editor-stage--split">
                <div className="split-grid">
                  <div className="split-pane split-pane--left">
                    <EditorPane
                      ref={editorHandleRef}
                      note={activeNote}
                      font={prefs.font}
                      fontSize={prefs.fontSize}
                      focusTitleToken={focusTitleToken}
                      onUpdateTitle={(title) => updateNote(activeNote.id, { title })}
                      onUpdateContent={(content) => updateNote(activeNote.id, { content })}
                      onTypingActivity={handleTypingActivity}
                      onNotify={showFeedback}
                    />
                  </div>
                  <div className="split-pane">
                    <MarkdownPreview
                      note={activeNote}
                      allNotes={notes}
                      font={prefs.font}
                      fontSize={prefs.fontSize}
                      onToggleTask={handleToggleTask}
                      onSelectTag={handleSelectTagFromPreview}
                      onSelectNote={handleSelectNote}
                      onCreateLinkedNote={handleCreateLinkedNote}
                      onOpenNewNote={handleOpenAsNewNote}
                    />
                  </div>
                </div>
              </div>
            ) : effectiveViewMode === 'read' ? (
              <div className="editor-stage">
                <MarkdownPreview
                  note={activeNote}
                  allNotes={notes}
                  font={prefs.font}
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
                  font={prefs.font}
                  fontSize={prefs.fontSize}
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
                  font={prefs.font}
                  fontSize={prefs.fontSize}
                  focusTitleToken={focusTitleToken}
                  onUpdateTitle={(title) => updateNote(activeNote.id, { title })}
                  onUpdateContent={(content) => updateNote(activeNote.id, { content })}
                  onOpenIconPicker={() =>
                    setEmojiPicker({ open: true, mode: 'icon', initialTab: 'static' })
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

            <FooterBar
              note={activeNote}
              font={prefs.font}
              fontSize={prefs.fontSize}
              onChangeFont={setFont}
              onStepFontSize={stepFontSize}
              onCopyMarkdown={handleCopyMarkdown}
              onExportMarkdown={handleExportNote}
            />
          </>
        )}
      </main>

      <CommandPalette
        open={paletteOpen}
        notes={activeNotes}
        folders={activeFolders}
        categories={categories}
        activeNote={activeNote}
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
        onToggleTheme={toggleTheme}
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
          duplicateNote(id);
        }}
        onExportNote={handleExportNote}
        onImportNote={handleTriggerImport}
        onDeleteNote={deleteNote}
        onOpenMyDay={handleOpenMyDay}
        onExportBackup={() => void handleExportBackup()}
        onImportBackup={handleTriggerImportBackup}
        pwaCanInstall={pwaCanInstall}
        onInstallPwa={handleInstallPwa}
      />

      <PageTypeModal
        open={pageCreateTarget !== null}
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
        onClose={() => setPageCreateTarget(null)}
      />

      <PinModal
        mode={pinModal?.mode ?? null}
        noteTitle={pinModalNote?.title ?? ''}
        subpageCount={pinModalSubpageCount}
        onSetPin={async (pin, includeSubpages) => {
          if (!pinModal) return;
          const targetId = pinModal.noteId;
          await setPinForNote(targetId, pin, includeSubpages);
          showFeedback('PIN de 4 dígitos configurado');
          setPinToastNoteId(targetId);
        }}
        onChangePin={async (curPin, nextPin) => {
          if (!pinModal) return false;
          const ok = await changePinForNote(pinModal.noteId, curPin, nextPin);
          if (ok) showFeedback('PIN alterado');
          return ok;
        }}
        onRemovePin={async (curPin) => {
          if (!pinModal) return false;
          const ok = await removePinForNote(pinModal.noteId, curPin);
          if (ok) showFeedback('Proteção por PIN removida');
          return ok;
        }}
        onClose={() => setPinModal(null)}
      />

      <EmojiPicker
        open={emojiPicker.open}
        initialTab={emojiPicker.initialTab}
        allowClear={emojiPicker.mode === 'icon' && Boolean(activeNote?.icon)}
        onSelect={(val) => {
          if (emojiPicker.mode === 'icon' && activeNote) {
            updateNote(activeNote.id, { icon: val });
          } else {
            editorHandleRef.current?.insertText(val);
          }
        }}
        onClear={() => {
          if (activeNote) {
            updateNote(activeNote.id, { icon: '' });
          }
        }}
        onClose={() => setEmojiPicker((prev) => ({ ...prev, open: false }))}
      />

      <GifPicker
        open={gifPickerOpen}
        onSelect={(url, alt) => editorHandleRef.current?.insertGif(url, alt)}
        onClose={() => setGifPickerOpen(false)}
      />

      <MediaInsertModal
        kind={mediaModalKind}
        onInsert={handleMediaInsert}
        onClose={() => setMediaModalKind(null)}
      />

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
        ref={fileInputRef}
        type="file"
        accept=".md,.markdown,.txt"
        hidden
        onChange={handleImportFileChange}
      />
      <input
        ref={backupInputRef}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => void handleBackupFileChange(e)}
      />

      {backupConfirmPending && (
        <div
          className="palette-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Restaurar backup"
          onClick={() => setBackupConfirmPending(null)}
        >
          <div className="backup-confirm-modal" onClick={(e) => e.stopPropagation()}>
            <h2 className="backup-confirm-title">Restaurar backup do espaço?</h2>
            <p className="backup-confirm-desc">
              Isso substituirá o espaço atual por{' '}
              <strong>{backupConfirmPending.notes.length}</strong>{' '}
              {backupConfirmPending.notes.length === 1 ? 'página' : 'páginas'} e{' '}
              <strong>{backupConfirmPending.structure.folders.length}</strong>{' '}
              {backupConfirmPending.structure.folders.length === 1 ? 'pasta' : 'pastas'}.
              Faça um backup antes se desejar preservar o estado atual.
            </p>
            <div className="backup-confirm-actions">
              <button
                type="button"
                className="spec-chip"
                onClick={() => setBackupConfirmPending(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="primary-mono-btn"
                onClick={confirmRestoreBackup}
              >
                Restaurar backup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default App;
