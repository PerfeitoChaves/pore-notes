import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  decryptNoteContent,
  encryptNoteContent,
  isValidPin,
} from '../lib/noteLock';
import {
  createDefaultPageContent,
  exportPageToMarkdown,
  getNotePageType,
  getNoteSearchableText,
} from '../lib/pageTypes';
import {
  createCategory,
  createFolder,
  createNote,
  exportNoteAsMarkdown,
  extractTags,
  getArchivedFolderIdSet,
  getDescendantIds,
  getFolderDescendantIds,
  isNoteEffectivelyArchived,
  loadNotes,
  loadWorkspaceStructure,
  parseImportedMarkdown,
  saveNotes,
  saveWorkspaceStructure,
} from '../lib/storage';
import type {
  Note,
  NoteLockPayload,
  PageType,
  SaveState,
  WorkspaceCategory,
  WorkspaceFolder,
  WorkspaceStructure,
} from '../types/note';

interface DeletedSnapshot {
  notes: Note[];
  restoreActiveId: string | null;
}

const ACTIVE_NOTE_STORAGE_KEY = 'pore.active.v1';

function sortNotes(list: Note[]): Note[] {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });
}

function loadInitialActiveId(initialNotes: Note[]): string | null {
  try {
    const saved = localStorage.getItem(ACTIVE_NOTE_STORAGE_KEY);
    if (saved && initialNotes.some((n) => n.id === saved)) {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  const activeOnly = sortNotes(initialNotes.filter((n) => !n.archived));
  return activeOnly[0]?.id ?? sortNotes(initialNotes)[0]?.id ?? null;
}

export function useNotes() {
  const [notes, setNotes] = useState<Note[]>(() => loadNotes());
  const [initialWorkspace] = useState(() => loadWorkspaceStructure());
  const [folders, setFolders] = useState<WorkspaceFolder[]>(initialWorkspace.folders);
  const [categories, setCategories] = useState<WorkspaceCategory[]>(initialWorkspace.categories);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(() =>
    loadInitialActiveId(notes),
  );
  const [unlockedIds, setUnlockedIds] = useState<Set<string>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [noteSaveState, setSaveState] = useState<SaveState>('saved');
  // Folder/category writes fail independently of note writes (e.g. storage quota full),
  // so track them separately and surface either failure as an error.
  const [structureSaveFailed, setStructureSaveFailed] = useState(false);
  const saveState: SaveState = structureSaveFailed ? 'error' : noteSaveState;
  const [lastDeleted, setLastDeleted] = useState<DeletedSnapshot | null>(null);

  const latestNotesRef = useRef<Note[]>(notes);
  const latestFoldersRef = useRef<WorkspaceFolder[]>(folders);
  const latestCategoriesRef = useRef<WorkspaceCategory[]>(categories);
  const unlockedIdsRef = useRef<Set<string>>(unlockedIds);
  const unlockedPinsRef = useRef<Map<string, string>>(new Map());
  const encryptedLocksRef = useRef<Map<string, NoteLockPayload>>(new Map());
  const isFirstRenderRef = useRef(true);
  const isFirstStructureRenderRef = useRef(true);
  const hasPendingSaveRef = useRef(false);
  const hasPendingStructureSaveRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const noteSaveSeqRef = useRef(0);
  const noteWritesInFlightRef = useRef(0);
  const structureSaveSeqRef = useRef(0);
  const structureWritesInFlightRef = useRef(0);

  latestNotesRef.current = notes;
  latestFoldersRef.current = folders;
  latestCategoriesRef.current = categories;
  unlockedIdsRef.current = unlockedIds;

  // Seed encryptedLocksRef for initially locked notes
  useEffect(() => {
    for (const n of notes) {
      if (n.lock && !encryptedLocksRef.current.has(n.id)) {
        encryptedLocksRef.current.set(n.id, n.lock);
      }
    }
  }, [notes]);

  useEffect(() => {
    try {
      if (activeNoteId) {
        localStorage.setItem(ACTIVE_NOTE_STORAGE_KEY, activeNoteId);
      } else {
        localStorage.removeItem(ACTIVE_NOTE_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, [activeNoteId]);

  const serializeForStorage = useCallback((list: Note[]): Note[] => {
    return list.map((note) => {
      if (!note.lock) return note;
      const latestLock = encryptedLocksRef.current.get(note.id) ?? note.lock;
      return {
        ...note,
        content: '',
        lock: latestLock,
      };
    });
  }, []);

  /**
   * Writes notes to storage (async). On failure the save stays pending, so the next
   * edit, tab hide or unload retries it instead of silently dropping changes.
   * Only the newest write sets the status; results of older, superseded writes are ignored.
   */
  const persistNow = useCallback(
    (list: Note[], options?: { urgent?: boolean }) => {
      const seq = ++noteSaveSeqRef.current;
      hasPendingSaveRef.current = false;
      noteWritesInFlightRef.current += 1;
      void saveNotes(serializeForStorage(list), options).then((ok) => {
        noteWritesInFlightRef.current -= 1;
        if (seq !== noteSaveSeqRef.current) return;
        if (!ok) {
          hasPendingSaveRef.current = true;
          setSaveState('error');
          return;
        }
        // Never clear the pending flag on success: an edit made while this write was in
        // flight is still waiting for its debounced write, and a flush must still save it.
        if (!hasPendingSaveRef.current) setSaveState('saved');
      });
    },
    [serializeForStorage],
  );

  const persistStructureNow = useCallback(
    (structure: WorkspaceStructure, options?: { urgent?: boolean }) => {
      const seq = ++structureSaveSeqRef.current;
      hasPendingStructureSaveRef.current = false;
      structureWritesInFlightRef.current += 1;
      void saveWorkspaceStructure(structure, options).then((ok) => {
        structureWritesInFlightRef.current -= 1;
        if (seq !== structureSaveSeqRef.current) return;
        if (!ok) hasPendingStructureSaveRef.current = true;
        setStructureSaveFailed(!ok);
      });
    },
    [],
  );

  const getBackupSnapshot = useCallback(async (): Promise<{
    notes: Note[];
    structure: WorkspaceStructure;
  }> => {
    const snapshot = latestNotesRef.current;
    const unlockedWithPin = snapshot.filter(
      (n) => n.lock && unlockedIdsRef.current.has(n.id) && unlockedPinsRef.current.has(n.id),
    );
    if (unlockedWithPin.length > 0) {
      const results = await Promise.all(
        unlockedWithPin.map(async (n) => {
          const pin = unlockedPinsRef.current.get(n.id);
          if (!pin) return null;
          const payload = await encryptNoteContent(n.content, pin);
          return { id: n.id, payload };
        }),
      );
      for (const res of results) {
        if (res) {
          encryptedLocksRef.current.set(res.id, res.payload);
        }
      }
    }
    return {
      notes: serializeForStorage(latestNotesRef.current),
      structure: {
        folders: latestFoldersRef.current,
        categories: latestCategoriesRef.current,
      },
    };
  }, [serializeForStorage]);

  const restoreWorkspaceBackup = useCallback(
    (backup: { notes: Note[]; structure: WorkspaceStructure }) => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
        undoTimerRef.current = null;
      }
      hasPendingSaveRef.current = false;
      hasPendingStructureSaveRef.current = false;

      unlockedPinsRef.current.clear();
      encryptedLocksRef.current.clear();
      for (const n of backup.notes) {
        if (n.lock) {
          encryptedLocksRef.current.set(n.id, n.lock);
        }
      }

      setUnlockedIds(new Set());
      setLastDeleted(null);
      setSearchQuery('');
      setSelectedTag(null);

      setNotes(backup.notes);
      setFolders(backup.structure.folders);
      setCategories(backup.structure.categories);

      persistNow(backup.notes);
      persistStructureNow(backup.structure);

      const archFolderIds = getArchivedFolderIdSet(backup.structure.folders);
      const firstActive = sortNotes(
        backup.notes.filter(
          (n) =>
            !isNoteEffectivelyArchived(
              n,
              backup.structure.folders,
              backup.structure.categories,
              archFolderIds,
            ),
        ),
      )[0];
      setActiveNoteId(firstActive?.id ?? null);
    },
    [persistNow, persistStructureNow],
  );

  const flushSaveSync = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    // The page may be closing: an IndexedDB write still in flight might never commit,
    // so rewrite with `urgent`, which also leaves a synchronous snapshot behind.
    if (hasPendingSaveRef.current || noteWritesInFlightRef.current > 0) {
      persistNow(latestNotesRef.current, { urgent: true });
    }
    if (hasPendingStructureSaveRef.current || structureWritesInFlightRef.current > 0) {
      persistStructureNow(
        { folders: latestFoldersRef.current, categories: latestCategoriesRef.current },
        { urgent: true },
      );
    }
  }, [persistNow, persistStructureNow]);

  useEffect(() => {
    if (isFirstStructureRenderRef.current) {
      isFirstStructureRenderRef.current = false;
      return;
    }
    persistStructureNow({ folders, categories });
  }, [folders, categories, persistStructureNow]);

  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }

    hasPendingSaveRef.current = true;
    setSaveState('saving');

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }

    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      const snapshot = latestNotesRef.current;

      const unlockedWithPin = snapshot.filter(
        (n) => n.lock && unlockedIdsRef.current.has(n.id) && unlockedPinsRef.current.has(n.id),
      );

      if (unlockedWithPin.length === 0) {
        persistNow(snapshot);
        return;
      }

      void Promise.all(
        unlockedWithPin.map(async (n) => {
          const pin = unlockedPinsRef.current.get(n.id);
          if (!pin) return null;
          const payload = await encryptNoteContent(n.content, pin);
          return { id: n.id, payload };
        }),
      ).then((results) => {
        for (const res of results) {
          if (res) {
            encryptedLocksRef.current.set(res.id, res.payload);
          }
        }
        persistNow(latestNotesRef.current);
      }).catch(() => {
        // Encryption failed: keep the save pending and say so instead of hanging on "Salvando…".
        setSaveState('error');
      });
    }, 150);
  }, [notes, persistNow]);

  useEffect(() => {
    const handleBeforeUnload = () => flushSaveSync();
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushSaveSync();
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      flushSaveSync();
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
    };
  }, [flushSaveSync]);

  const isNoteProtected = useCallback((note: Note | null | undefined): boolean => {
    return Boolean(note?.lock);
  }, []);

  const isNoteLocked = useCallback(
    (note: Note | null | undefined): boolean => {
      if (!note?.lock) return false;
      return !unlockedIds.has(note.id);
    },
    [unlockedIds],
  );

  const sortedNotes = useMemo(() => sortNotes(notes), [notes]);

  const archivedFolderIdSet = useMemo(() => getArchivedFolderIdSet(folders), [folders]);

  const activeFolders = useMemo(
    () => folders.filter((f) => !archivedFolderIdSet.has(f.id)),
    [folders, archivedFolderIdSet],
  );

  const archivedFolders = useMemo(
    () =>
      folders
        .filter(
          (f) =>
            Boolean(f.archived) &&
            (!f.parentId || !archivedFolderIdSet.has(f.parentId)),
        )
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    [folders, archivedFolderIdSet],
  );

  const isNoteArchived = useCallback(
    (note: Note | null | undefined): boolean => {
      if (!note) return false;
      return isNoteEffectivelyArchived(note, folders, categories, archivedFolderIdSet);
    },
    [folders, categories, archivedFolderIdSet],
  );

  const activeNotes = useMemo(
    () =>
      sortedNotes.filter(
        (n) => !isNoteEffectivelyArchived(n, folders, categories, archivedFolderIdSet),
      ),
    [sortedNotes, folders, categories, archivedFolderIdSet],
  );

  const archivedNotes = useMemo(() => {
    const directlyArchivedIds = new Set(
      sortedNotes.filter((n) => Boolean(n.archived)).map((n) => n.id),
    );
    const catFolderMap = new Map(categories.map((c) => [c.id, c.folderId]));
    return sortedNotes.filter((n) => {
      if (!n.archived) return false;
      if (n.parentId && directlyArchivedIds.has(n.parentId)) return false;
      const effectiveFolderId =
        n.categoryId && catFolderMap.has(n.categoryId)
          ? catFolderMap.get(n.categoryId) ?? null
          : n.folderId ?? null;
      if (effectiveFolderId && archivedFolderIdSet.has(effectiveFolderId)) {
        return false;
      }
      return true;
    });
  }, [sortedNotes, categories, archivedFolderIdSet]);

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const note of activeNotes) {
      if (note.lock && !unlockedIds.has(note.id)) continue;
      if (getNotePageType(note) !== 'note') continue;
      const tags = extractTags(note.content);
      for (const tag of tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => {
        if (b[1] !== a[1]) return b[1] - a[1];
        return a[0].localeCompare(b[0], 'pt-BR');
      })
      .map(([tag]) => tag);
  }, [activeNotes, unlockedIds]);

  useEffect(() => {
    if (selectedTag && !allTags.includes(selectedTag)) {
      setSelectedTag(null);
    }
  }, [selectedTag, allTags]);

  const filteredNotes = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return activeNotes.filter((note) => {
      const locked = Boolean(note.lock) && !unlockedIds.has(note.id);
      if (selectedTag) {
        if (locked || getNotePageType(note) !== 'note') return false;
        const noteTags = extractTags(note.content);
        if (!noteTags.includes(selectedTag)) return false;
      }
      if (!query) return true;
      if (note.title.toLowerCase().includes(query)) return true;
      if (locked) return false;
      return getNoteSearchableText(note).toLowerCase().includes(query);
    });
  }, [activeNotes, searchQuery, selectedTag, unlockedIds]);

  const activeNote = useMemo(() => {
    if (!activeNoteId) return null;
    return notes.find((n) => n.id === activeNoteId) ?? null;
  }, [notes, activeNoteId]);

  const createNewNote = useCallback(
    (
      initial?: Partial<
        Pick<
          Note,
          'title' | 'content' | 'pageType' | 'pinned' | 'parentId' | 'folderId' | 'categoryId' | 'icon'
        >
      >,
    ) => {
      let resolvedFolderId = initial?.folderId;
      const resolvedCategoryId = initial?.categoryId ?? null;
      if (resolvedCategoryId && resolvedFolderId === undefined) {
        const cat = latestCategoriesRef.current.find((c) => c.id === resolvedCategoryId);
        resolvedFolderId = cat?.folderId ?? null;
      }

      const created = createNote({
        ...initial,
        folderId: resolvedFolderId ?? null,
        categoryId: resolvedCategoryId,
      });
      setNotes((prev) => [created, ...prev]);
      setActiveNoteId(created.id);
      setSearchQuery('');
      setSelectedTag(null);
      return created;
    },
    [],
  );

  const createSubpage = useCallback(
    (
      parentId: string,
      options?: { title?: string; linkInParent?: boolean; pageType?: PageType },
    ) => {
      const parentNote = latestNotesRef.current.find((n) => n.id === parentId);
      const pageType = options?.pageType ?? 'note';
      const subpage = createNote({
        title: options?.title ?? '',
        pageType,
        pinned: false,
        parentId,
        folderId: parentNote?.folderId ?? null,
        categoryId: parentNote?.categoryId ?? null,
        icon: '📄',
      });

      const parentPin = unlockedPinsRef.current.get(parentId);
      const shouldLink =
        (options?.linkInParent ?? true) && getNotePageType(parentNote) === 'note';
      const now = Date.now();

      setNotes((prev) => {
        const updated = shouldLink
          ? prev.map((note) => {
              if (note.id !== parentId) return note;
              const marker = `[[subpage:${subpage.id}]]`;
              const nextContent = note.content.trim()
                ? `${note.content.trimEnd()}\n\n${marker}`
                : marker;
              return { ...note, content: nextContent, updatedAt: now };
            })
          : prev;
        return [subpage, ...updated];
      });

      // Inherit parent PIN protection automatically when parent is protected & unlocked
      if (parentNote?.lock && parentPin) {
        const initialEncryptedText =
          pageType === 'note' ? '' : createDefaultPageContent(pageType);
        unlockedPinsRef.current.set(subpage.id, parentPin);
        setUnlockedIds((prev) => new Set([...prev, subpage.id]));
        void encryptNoteContent(initialEncryptedText, parentPin).then((lockPayload) => {
          encryptedLocksRef.current.set(subpage.id, lockPayload);
          setNotes((prev) =>
            prev.map((n) => (n.id === subpage.id ? { ...n, lock: lockPayload } : n)),
          );
        });
      }

      setActiveNoteId(subpage.id);
      setSearchQuery('');
      setSelectedTag(null);
      return subpage;
    },
    [],
  );

  const updateNote = useCallback(
    (
      id: string,
      patch: Partial<
        Pick<Note, 'title' | 'content' | 'pinned' | 'icon' | 'parentId' | 'folderId' | 'categoryId'>
      >,
    ) => {
      const nextPatch = { ...patch };
      if (patch.categoryId && patch.folderId === undefined) {
        const cat = latestCategoriesRef.current.find((c) => c.id === patch.categoryId);
        if (cat) {
          nextPatch.folderId = cat.folderId;
        }
      }
      const now = Date.now();
      setNotes((prev) =>
        prev.map((note) =>
          note.id === id
            ? {
                ...note,
                ...nextPatch,
                updatedAt: now,
              }
            : note,
        ),
      );
    },
    [],
  );

  const unlockNote = useCallback(async (id: string, pin: string): Promise<boolean> => {
    const target = latestNotesRef.current.find((n) => n.id === id);
    if (!target) return false;
    if (!target.lock) return true;

    const decrypted = await decryptNoteContent(target.lock, pin);
    if (decrypted === null) return false;

    encryptedLocksRef.current.set(id, target.lock);
    unlockedPinsRef.current.set(id, pin);
    setUnlockedIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    setNotes((prev) =>
      prev.map((n) => (n.id === id ? { ...n, content: decrypted } : n)),
    );
    return true;
  }, []);

  const lockNote = useCallback(
    async (id: string): Promise<number> => {
      const current = latestNotesRef.current;
      const byId = new Map(current.map((n) => [n.id, n]));
      const candidateIds = [id, ...getDescendantIds(current, id)];
      const lockIds = candidateIds.filter((cid) => Boolean(byId.get(cid)?.lock));
      if (lockIds.length === 0) return 0;

      for (const cid of lockIds) {
        const note = byId.get(cid);
        if (!note?.lock) continue;
        const pin = unlockedPinsRef.current.get(cid);
        if (pin) {
          const freshLock = await encryptNoteContent(note.content, pin);
          encryptedLocksRef.current.set(cid, freshLock);
        }
        unlockedPinsRef.current.delete(cid);
      }

      const lockIdSet = new Set(lockIds);
      setUnlockedIds((prev) => {
        const next = new Set(prev);
        for (const cid of lockIds) {
          next.delete(cid);
        }
        return next;
      });

      const nextList = latestNotesRef.current.map((n) => {
        if (!lockIdSet.has(n.id) || !n.lock) return n;
        const latestLock = encryptedLocksRef.current.get(n.id) ?? n.lock;
        return { ...n, content: '', lock: latestLock };
      });
      setNotes(nextList);
      persistNow(nextList);
      return lockIds.length;
    },
    [persistNow],
  );

  const lockAllNotes = useCallback(async (): Promise<void> => {
    const current = latestNotesRef.current;
    const toLock = current.filter((n) => n.lock && unlockedIdsRef.current.has(n.id));
    if (toLock.length === 0) return;

    for (const target of toLock) {
      const pin = unlockedPinsRef.current.get(target.id);
      if (pin) {
        const payload = await encryptNoteContent(target.content, pin);
        encryptedLocksRef.current.set(target.id, payload);
      }
      unlockedPinsRef.current.delete(target.id);
    }

    setUnlockedIds(new Set());
    const nextList = latestNotesRef.current.map((n) => {
      if (!n.lock) return n;
      const latestLock = encryptedLocksRef.current.get(n.id) ?? n.lock;
      return { ...n, content: '', lock: latestLock };
    });
    setNotes(nextList);
    persistNow(nextList);
  }, [persistNow]);

  const setPinForNote = useCallback(
    async (id: string, pin: string, includeSubpages = false): Promise<void> => {
      if (!isValidPin(pin)) {
        throw new Error('O PIN deve conter 4 dígitos.');
      }

      const current = latestNotesRef.current;
      const targetIds = [id, ...(includeSubpages ? getDescendantIds(current, id) : [])];
      const updates = new Map<string, NoteLockPayload>();
      const unlockedNew = new Set<string>(unlockedIdsRef.current);

      for (const targetId of targetIds) {
        const target = current.find((n) => n.id === targetId);
        if (!target) continue;
        // Skip descendants that are already locked and not unlocked in this session
        if (target.lock && !unlockedIdsRef.current.has(targetId)) {
          continue;
        }
        const payload = await encryptNoteContent(target.content, pin);
        encryptedLocksRef.current.set(targetId, payload);
        unlockedPinsRef.current.set(targetId, pin);
        unlockedNew.add(targetId);
        updates.set(targetId, payload);
      }

      setUnlockedIds(unlockedNew);
      const nextList = current.map((n) => {
        const payload = updates.get(n.id);
        return payload ? { ...n, lock: payload } : n;
      });
      setNotes(nextList);
      persistNow(nextList);
    },
    [persistNow],
  );

  const changePinForNote = useCallback(
    async (id: string, currentPin: string, newPin: string): Promise<boolean> => {
      if (!isValidPin(currentPin) || !isValidPin(newPin)) return false;
      const target = latestNotesRef.current.find((n) => n.id === id);
      if (!target?.lock) return false;

      let plainContent: string | null = null;
      const isUnlocked = unlockedIdsRef.current.has(id);
      if (isUnlocked && unlockedPinsRef.current.get(id) === currentPin) {
        plainContent = target.content;
      } else {
        plainContent = await decryptNoteContent(target.lock, currentPin);
      }

      if (plainContent === null) return false;

      const freshLock = await encryptNoteContent(plainContent, newPin);
      encryptedLocksRef.current.set(id, freshLock);
      if (isUnlocked) {
        unlockedPinsRef.current.set(id, newPin);
      }

      const nextList = latestNotesRef.current.map((n) =>
        n.id === id ? { ...n, lock: freshLock } : n,
      );
      setNotes(nextList);
      persistNow(nextList);
      return true;
    },
    [persistNow],
  );

  const removePinForNote = useCallback(
    async (id: string, currentPin: string): Promise<boolean> => {
      if (!isValidPin(currentPin)) return false;
      const target = latestNotesRef.current.find((n) => n.id === id);
      if (!target?.lock) return true;

      let plainContent: string | null = null;
      const isUnlocked = unlockedIdsRef.current.has(id);
      if (isUnlocked && unlockedPinsRef.current.get(id) === currentPin) {
        plainContent = target.content;
      } else {
        plainContent = await decryptNoteContent(target.lock, currentPin);
      }

      if (plainContent === null) return false;

      unlockedPinsRef.current.delete(id);
      encryptedLocksRef.current.delete(id);
      setUnlockedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });

      const nextList = latestNotesRef.current.map((n) =>
        n.id === id ? { ...n, content: plainContent, lock: undefined } : n,
      );
      setNotes(nextList);
      persistNow(nextList);
      return true;
    },
    [persistNow],
  );

  const deleteNotesBatch = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const toRemoveSet = new Set<string>(ids);
      for (const id of ids) {
        for (const descId of getDescendantIds(notes, id)) {
          toRemoveSet.add(descId);
        }
      }

      const removedNotes = notes.filter((n) => toRemoveSet.has(n.id));
      if (removedNotes.length === 0) return;

      const remaining = sortNotes(activeNotes.filter((n) => !toRemoveSet.has(n.id)));
      const wasActiveRemoved = activeNoteId !== null && toRemoveSet.has(activeNoteId);

      setNotes((prev) =>
        prev
          .filter((n) => !toRemoveSet.has(n.id))
          .map((n) => {
            let nextContent = n.content;
            for (const removedId of toRemoveSet) {
              const tokenRegex = new RegExp(`\\n?\\n?\\[\\[subpage:${removedId}\\]\\]`, 'g');
              nextContent = nextContent.replace(tokenRegex, '');
            }
            return nextContent !== n.content ? { ...n, content: nextContent.trim() } : n;
          }),
      );

      if (wasActiveRemoved) {
        setActiveNoteId(remaining[0]?.id ?? null);
      }

      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
      setLastDeleted({
        notes: removedNotes,
        restoreActiveId: wasActiveRemoved ? activeNoteId : null,
      });
      undoTimerRef.current = window.setTimeout(() => {
        setLastDeleted(null);
        undoTimerRef.current = null;
      }, 6000);
    },
    [notes, activeNotes, activeNoteId],
  );

  const deleteNote = useCallback(
    (id: string) => {
      deleteNotesBatch([id]);
    },
    [deleteNotesBatch],
  );

  const undoDelete = useCallback(() => {
    if (!lastDeleted || lastDeleted.notes.length === 0) return;
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }

    const restoredIds = new Set(lastDeleted.notes.map((n) => n.id));
    setNotes((prev) => {
      const existingIds = new Set(prev.map((n) => n.id));
      const missing = lastDeleted.notes.filter((n) => !existingIds.has(n.id));
      return [...missing, ...prev];
    });

    if (lastDeleted.restoreActiveId && restoredIds.has(lastDeleted.restoreActiveId)) {
      setActiveNoteId(lastDeleted.restoreActiveId);
    } else {
      setActiveNoteId(lastDeleted.notes[0].id);
    }
    setLastDeleted(null);
  }, [lastDeleted]);

  const dismissDeleted = useCallback(() => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setLastDeleted(null);
  }, []);

  const togglePin = useCallback((id: string) => {
    const now = Date.now();
    setNotes((prev) =>
      prev.map((note) =>
        note.id === id
          ? {
              ...note,
              pinned: !note.pinned,
              updatedAt: now,
            }
          : note,
      ),
    );
  }, []);

  const togglePinBatch = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const now = Date.now();
    setNotes((prev) => {
      const targets = prev.filter((n) => idSet.has(n.id));
      const shouldPin = targets.some((n) => !n.pinned);
      return prev.map((note) =>
        idSet.has(note.id) ? { ...note, pinned: shouldPin, updatedAt: now } : note,
      );
    });
  }, []);

  const exportNotesBatch = useCallback(
    (ids: string[]) => {
      const selected = notes.filter(
        (n) => ids.includes(n.id) && (!n.lock || unlockedIds.has(n.id)),
      );
      if (selected.length === 0) return;
      if (selected.length === 1) {
        exportNoteAsMarkdown(selected[0]);
        return;
      }
      const combined = selected
        .map((n) => `# ${n.title.trim() || 'Sem título'}\n\n${exportPageToMarkdown(n)}`)
        .join('\n\n---\n\n');
      const blob = new Blob([combined], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `pore-notas-${selected.length}.md`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
    [notes, unlockedIds],
  );

  const duplicateNote = useCallback(
    (id: string) => {
      const original = notes.find((n) => n.id === id);
      if (!original) return null;
      if (original.lock && !unlockedIds.has(id)) return null;

      const copyTitle = original.title.trim() ? `${original.title.trim()} (cópia)` : 'Sem título (cópia)';
      const copy = createNote({
        title: copyTitle,
        content: original.content,
        pageType: original.pageType,
        pinned: false,
        parentId: original.parentId,
        folderId: original.folderId ?? null,
        categoryId: original.categoryId ?? null,
        icon: original.icon,
      });
      setNotes((prev) => [copy, ...prev]);
      setActiveNoteId(copy.id);
      return copy;
    },
    [notes, unlockedIds],
  );

  const importNote = useCallback((filename: string, raw: string) => {
    const parsed = parseImportedMarkdown(filename, raw);
    const imported = createNote({
      title: parsed.title,
      content: parsed.content,
      pinned: false,
      parentId: null,
      folderId: null,
      categoryId: null,
    });
    setNotes((prev) => [imported, ...prev]);
    setActiveNoteId(imported.id);
    setSearchQuery('');
    setSelectedTag(null);
    return imported;
  }, []);

  /* ───────────── Workspace Folders & Categories ───────────── */

  const createWorkspaceFolder = useCallback(
    (name: string, parentId: string | null = null): WorkspaceFolder | null => {
      const clean = name.trim();
      if (!clean) return null;
      const validParent =
        parentId && latestFoldersRef.current.some((f) => f.id === parentId) ? parentId : null;
      const created = createFolder(clean, validParent);
      setFolders((prev) =>
        [
          ...prev.map((f) => (f.id === validParent ? { ...f, collapsed: false } : f)),
          created,
        ],
      );
      return created;
    },
    [],
  );

  const renameWorkspaceFolder = useCallback((id: string, name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setFolders((prev) => prev.map((f) => (f.id === id ? { ...f, name: clean } : f)));
  }, []);

  const toggleWorkspaceFolderCollapse = useCallback((id: string) => {
    setFolders((prev) =>
      prev.map((f) => (f.id === id ? { ...f, collapsed: !f.collapsed } : f)),
    );
  }, []);

  const moveWorkspaceFolder = useCallback((folderId: string, targetParentId: string | null) => {
    const current = latestFoldersRef.current;
    const targetFolder = current.find((f) => f.id === folderId);
    if (!targetFolder) return;
    if (targetParentId === folderId) return;
    if (targetParentId) {
      const descendants = new Set(getFolderDescendantIds(current, folderId));
      if (descendants.has(targetParentId)) return;
      if (!current.some((f) => f.id === targetParentId)) return;
    }
    setFolders((prev) =>
      prev.map((f) => {
        if (f.id === folderId) return { ...f, parentId: targetParentId };
        if (targetParentId && f.id === targetParentId) return { ...f, collapsed: false };
        return f;
      }),
    );
  }, []);

  const deleteWorkspaceFolder = useCallback((id: string) => {
    const target = latestFoldersRef.current.find((f) => f.id === id);
    if (!target) return;
    const nextParentId = target.parentId ?? null;
    const wasArchived = Boolean(target.archived);
    const childCatIds = new Set(
      latestCategoriesRef.current.filter((c) => c.folderId === id).map((c) => c.id),
    );

    setFolders((prev) =>
      prev
        .filter((f) => f.id !== id)
        .map((f) =>
          f.parentId === id
            ? { ...f, parentId: nextParentId, archived: wasArchived ? true : f.archived }
            : f,
        ),
    );
    setCategories((prev) =>
      prev.map((c) => (c.folderId === id ? { ...c, folderId: nextParentId } : c)),
    );
    setNotes((prev) =>
      prev.map((n) => {
        const inDirectFolder = n.folderId === id && !n.categoryId;
        const inMovedCat = Boolean(n.categoryId && childCatIds.has(n.categoryId));
        if (inDirectFolder || inMovedCat) {
          return {
            ...n,
            folderId: nextParentId,
            archived: wasArchived ? true : n.archived,
          };
        }
        return n;
      }),
    );
  }, []);

  const archiveNotesBatch = useCallback(
    (ids: string[]): string[] => {
      if (ids.length === 0) return [];
      const currentNotes = latestNotesRef.current;
      const toArchive = new Set<string>(ids);
      for (const id of ids) {
        for (const descId of getDescendantIds(currentNotes, id)) {
          toArchive.add(descId);
        }
      }
      const archivedIds = currentNotes.filter((n) => toArchive.has(n.id)).map((n) => n.id);
      if (archivedIds.length === 0) return [];

      setNotes((prev) =>
        prev.map((n) => (toArchive.has(n.id) ? { ...n, archived: true } : n)),
      );

      if (activeNoteId && toArchive.has(activeNoteId)) {
        const curFolders = latestFoldersRef.current;
        const curCats = latestCategoriesRef.current;
        const archFolders = getArchivedFolderIdSet(curFolders);
        const remainingActive = sortNotes(
          currentNotes.filter(
            (n) =>
              !toArchive.has(n.id) &&
              !isNoteEffectivelyArchived(n, curFolders, curCats, archFolders),
          ),
        );
        setActiveNoteId(remainingActive[0]?.id ?? null);
      }

      return archivedIds;
    },
    [activeNoteId],
  );

  const archiveNote = useCallback(
    (id: string): string[] => {
      return archiveNotesBatch([id]);
    },
    [archiveNotesBatch],
  );

  const unarchiveNote = useCallback((id: string) => {
    const currentNotes = latestNotesRef.current;
    const target = currentNotes.find((n) => n.id === id);
    if (!target) return;

    const currentFolders = latestFoldersRef.current;
    const currentCats = latestCategoriesRef.current;
    const archFolderIds = getArchivedFolderIdSet(currentFolders);

    const targetIds = new Set<string>([id, ...getDescendantIds(currentNotes, id)]);
    const parentNote = target.parentId
      ? currentNotes.find((n) => n.id === target.parentId) ?? null
      : null;
    const detachFromParent = Boolean(
      parentNote &&
        !targetIds.has(parentNote.id) &&
        isNoteEffectivelyArchived(parentNote, currentFolders, currentCats, archFolderIds),
    );

    const cat = target.categoryId
      ? currentCats.find((c) => c.id === target.categoryId) ?? null
      : null;
    const effectiveFolderId = cat ? cat.folderId : target.folderId ?? null;
    const detachFolder = Boolean(effectiveFolderId && archFolderIds.has(effectiveFolderId));

    setNotes((prev) =>
      prev.map((n) => {
        if (!targetIds.has(n.id)) return n;
        if (n.id === id) {
          return {
            ...n,
            archived: false,
            parentId: detachFromParent ? null : n.parentId,
            folderId: detachFolder ? null : n.folderId,
            categoryId: detachFolder ? null : n.categoryId,
          };
        }
        return {
          ...n,
          archived: false,
          folderId: detachFolder ? null : n.folderId,
          categoryId: detachFolder ? null : n.categoryId,
        };
      }),
    );

    setActiveNoteId(id);
  }, []);

  const archiveWorkspaceFolder = useCallback(
    (id: string) => {
      const currentFolders = latestFoldersRef.current;
      if (!currentFolders.some((f) => f.id === id)) return;
      const nextFolders = currentFolders.map((f) =>
        f.id === id ? { ...f, archived: true } : f,
      );
      setFolders(nextFolders);

      const nextArchivedFolders = getArchivedFolderIdSet(nextFolders);
      const currentNotes = latestNotesRef.current;
      const currentCats = latestCategoriesRef.current;
      if (activeNoteId) {
        const currentActive = currentNotes.find((n) => n.id === activeNoteId);
        if (
          currentActive &&
          isNoteEffectivelyArchived(currentActive, nextFolders, currentCats, nextArchivedFolders)
        ) {
          const remaining = sortNotes(
            currentNotes.filter(
              (n) =>
                !isNoteEffectivelyArchived(
                  n,
                  nextFolders,
                  currentCats,
                  nextArchivedFolders,
                ),
            ),
          );
          setActiveNoteId(remaining[0]?.id ?? null);
        }
      }
    },
    [activeNoteId],
  );

  const unarchiveWorkspaceFolder = useCallback((id: string) => {
    const currentFolders = latestFoldersRef.current;
    const target = currentFolders.find((f) => f.id === id);
    if (!target) return;
    const archIds = getArchivedFolderIdSet(currentFolders);
    const detachParent = Boolean(
      target.parentId && archIds.has(target.parentId) && target.parentId !== id,
    );
    setFolders((prev) =>
      prev.map((f) =>
        f.id === id
          ? {
              ...f,
              archived: false,
              parentId: detachParent ? null : f.parentId,
            }
          : f,
      ),
    );
  }, []);

  const createWorkspaceCategory = useCallback(
    (name: string, folderId: string | null = null): WorkspaceCategory | null => {
      const clean = name.trim();
      if (!clean) return null;
      const validFolder =
        folderId && latestFoldersRef.current.some((f) => f.id === folderId) ? folderId : null;
      const created = createCategory(clean, validFolder);
      setCategories((prev) => [...prev, created]);
      if (validFolder) {
        setFolders((prev) =>
          prev.map((f) => (f.id === validFolder ? { ...f, collapsed: false } : f)),
        );
      }
      return created;
    },
    [],
  );

  const renameWorkspaceCategory = useCallback((id: string, name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setCategories((prev) => prev.map((c) => (c.id === id ? { ...c, name: clean } : c)));
  }, []);

  const toggleWorkspaceCategoryCollapse = useCallback((id: string) => {
    setCategories((prev) =>
      prev.map((c) => (c.id === id ? { ...c, collapsed: !c.collapsed } : c)),
    );
  }, []);

  const moveWorkspaceCategory = useCallback(
    (categoryId: string, targetFolderId: string | null) => {
      const validTarget =
        targetFolderId && latestFoldersRef.current.some((f) => f.id === targetFolderId)
          ? targetFolderId
          : null;
      setCategories((prev) =>
        prev.map((c) => (c.id === categoryId ? { ...c, folderId: validTarget } : c)),
      );
      if (validTarget) {
        setFolders((prev) =>
          prev.map((f) => (f.id === validTarget ? { ...f, collapsed: false } : f)),
        );
      }
      setNotes((prev) =>
        prev.map((n) => (n.categoryId === categoryId ? { ...n, folderId: validTarget } : n)),
      );
    },
    [],
  );

  const deleteWorkspaceCategory = useCallback((id: string) => {
    const target = latestCategoriesRef.current.find((c) => c.id === id);
    if (!target) return;
    const inheritedFolderId = target.folderId ?? null;
    setCategories((prev) => prev.filter((c) => c.id !== id));
    setNotes((prev) =>
      prev.map((n) =>
        n.categoryId === id
          ? { ...n, categoryId: null, folderId: inheritedFolderId }
          : n,
      ),
    );
  }, []);

  const moveNoteToContainer = useCallback(
    (noteId: string, folderId: string | null, categoryId: string | null) => {
      const cat = categoryId
        ? latestCategoriesRef.current.find((c) => c.id === categoryId)
        : null;
      const validCatId = cat ? cat.id : null;
      const candidateFolderId = validCatId ? cat!.folderId : folderId;
      const validFolderId =
        candidateFolderId && latestFoldersRef.current.some((f) => f.id === candidateFolderId)
          ? candidateFolderId
          : null;

      const current = latestNotesRef.current;
      const descendantIds = new Set(getDescendantIds(current, noteId));

      setNotes((prev) =>
        prev.map((n) => {
          if (n.id === noteId) {
            return {
              ...n,
              parentId: null,
              folderId: validFolderId,
              categoryId: validCatId,
            };
          }
          if (descendantIds.has(n.id)) {
            return {
              ...n,
              folderId: validFolderId,
              categoryId: validCatId,
            };
          }
          return n;
        }),
      );

      if (validFolderId) {
        setFolders((prev) =>
          prev.map((f) => (f.id === validFolderId ? { ...f, collapsed: false } : f)),
        );
      }
      if (validCatId) {
        setCategories((prev) =>
          prev.map((c) => (c.id === validCatId ? { ...c, collapsed: false } : c)),
        );
      }
    },
    [],
  );

  const moveNotesBatchToContainer = useCallback(
    (noteIds: string[], folderId: string | null, categoryId: string | null) => {
      if (noteIds.length === 0) return;
      const cat = categoryId
        ? latestCategoriesRef.current.find((c) => c.id === categoryId)
        : null;
      const validCatId = cat ? cat.id : null;
      const candidateFolderId = validCatId ? cat!.folderId : folderId;
      const validFolderId =
        candidateFolderId && latestFoldersRef.current.some((f) => f.id === candidateFolderId)
          ? candidateFolderId
          : null;

      const current = latestNotesRef.current;
      const idSet = new Set(noteIds);
      const syncSet = new Set<string>(noteIds);
      for (const id of noteIds) {
        for (const descId of getDescendantIds(current, id)) {
          syncSet.add(descId);
        }
      }

      setNotes((prev) =>
        prev.map((n) => {
          if (!syncSet.has(n.id)) return n;
          if (idSet.has(n.id)) {
            const keepParent = Boolean(n.parentId && idSet.has(n.parentId));
            return {
              ...n,
              parentId: keepParent ? n.parentId : null,
              folderId: validFolderId,
              categoryId: validCatId,
            };
          }
          return {
            ...n,
            folderId: validFolderId,
            categoryId: validCatId,
          };
        }),
      );

      if (validFolderId) {
        setFolders((prev) =>
          prev.map((f) => (f.id === validFolderId ? { ...f, collapsed: false } : f)),
        );
      }
      if (validCatId) {
        setCategories((prev) =>
          prev.map((c) => (c.id === validCatId ? { ...c, collapsed: false } : c)),
        );
      }
    },
    [],
  );

  return {
    notes: sortedNotes,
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
    allTags,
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
  };
}
