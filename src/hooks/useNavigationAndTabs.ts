import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import {
  NO_HISTORY,
  neighbour,
  parsePlace,
  visit,
  type PlaceHistory,
} from '../lib/placeHistory';
import type { LibraryScreen, Note, WorkspaceFolder } from '../types/note';

const LIBRARY_SCREENS: readonly string[] = ['books', 'gallery', 'files', 'cofre', 'finances', 'events', 'mail'] satisfies LibraryScreen[];

interface UseNavigationAndTabsOptions {
  activeNotes: Note[];
  folders: WorkspaceFolder[];
  activeNote: Note | null;
  activeNoteId: string | null;
  activeFolderId: string | null;
  myDayOpen: boolean;
  libraryScreen: LibraryScreen | null;
  setActiveNoteId: (id: string | null) => void;
  setActiveFolderId: Dispatch<SetStateAction<string | null>>;
  setMyDayOpen: Dispatch<SetStateAction<boolean>>;
  setLibraryScreen: Dispatch<SetStateAction<LibraryScreen | null>>;
  setSidebarOpen: (open: boolean) => void;
  handleOpenLibrary: (screen: LibraryScreen) => void;
  stageNavDirRef: MutableRefObject<{ dir: 'back' | 'forward'; at: number } | null>;
  showFeedback: (message: string, durationMs?: number) => void;
}

export function useNavigationAndTabs({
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
}: UseNavigationAndTabsOptions) {
  const [secondaryNoteId, setSecondaryNoteId] = useState<string | null>(null);
  const [secondaryPaneMode, setSecondaryPaneMode] = useState<'read' | 'edit'>('read');
  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [navHistory, setNavHistory] = useState<PlaceHistory>(NO_HISTORY);
  const isNavJumpRef = useRef(false);
  const prevActiveTabIdRef = useRef<string | null>(null);
  const closedTabs = useRef<string[]>([]);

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
    [setActiveFolderId, setActiveNoteId, setMyDayOpen, setSidebarOpen],
  );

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
      setLibraryScreen(LIBRARY_SCREENS.includes(id) ? (id as LibraryScreen) : null);
      setMyDayOpen(kind === 'screen');
      if (kind === 'note') setActiveNoteId(id);
    },
    [
      navHistory.stack,
      setActiveFolderId,
      setActiveNoteId,
      setLibraryScreen,
      setMyDayOpen,
      stageNavDirRef,
    ],
  );

  const handleNavBack = useCallback(
    () => goToPlaceAt(validBackIndex, 'back'),
    [goToPlaceAt, validBackIndex],
  );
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
    () => (secondaryNoteId ? activeNotes.find((n) => n.id === secondaryNoteId) ?? null : null),
    [activeNotes, secondaryNoteId],
  );

  const reopenTab = useCallback(() => {
    while (closedTabs.current.length) {
      const id = closedTabs.current.pop()!;
      if (activeNotes.some((note) => note.id === id) && !openTabIds.includes(id)) {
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
    [
      activeNoteId,
      handleSelectNote,
      openTabIds,
      secondaryNoteId,
      setActiveFolderId,
      setMyDayOpen,
    ],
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
      setOpenTabIds((prev) => (prev.includes(targetId) ? prev : [...prev.slice(-11), targetId]));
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

  return {
    openTabIds,
    setOpenTabIds,
    openTabs,
    secondaryNoteId,
    setSecondaryNoteId,
    secondaryNote,
    secondaryPaneMode,
    setSecondaryPaneMode,
    navHistory,
    place,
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
  };
}
