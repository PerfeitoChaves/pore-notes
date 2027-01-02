import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { redactNoteTitleInActivityLog } from '../lib/activityLog';
import { logDiagnostic } from '../lib/diagnostics';
import { loadDriveState, noteHash, structureHash, type SyncAdapter } from '../lib/driveSync';
import { normalizeNote, normalizeWorkspaceStructure } from '../lib/storage';
import { commitWorkspaceChange, storedMark, trackPendingWrite } from '../lib/persistence';
import { markRestoredNotes } from '../lib/supabaseSync';
import type { StoredMediaRecord } from '../lib/mediaStore';
import type { StoredVersionSnapshot } from '../lib/versionHistory';
import type { SessionNoteKey } from '../lib/noteLock';
import type { ImportedVaultResult } from '../lib/vaultImporter';
import type { PlannedProjectImport } from '../lib/projectArchive';
import {
  planSampleNotebook,
  type SampleNotebookBundle,
  type SampleNotebookPlan,
} from '../data/sampleNotebooks';
import {
  clearAllMediaBlobUrls,
  downloadBlob,
  getMediaRecord,
  decryptNoteMediaRecordsToPlain,
  deleteMediaRecordsByIds,
  deleteOrphanMediaForNotes,
  encryptNoteMediaRecords,
  listMediaIds,
  lockMediaWithPage,
  putRawMediaRecords,
  readMediaHeads,
  reencryptNoteMediaRecords,
  revokeNoteMediaBlobUrls,
} from '../lib/mediaStore';
import { extractAllMediaIdsFromText, mediaInUse, replaceMediaIds } from '../lib/mediaRefs';
import {
  decryptNoteVersionSnapshotsToPlain,
  encryptNoteVersionSnapshots,
  listFilesOfLockedVersions,
  reencryptNoteVersionSnapshots,
} from '../lib/versionHistory';
import {
  clearAllSessionKeys,
  clearPinAttempts,
  clearSessionKey,
  createLockedNoteSession,
  decryptNotePayload,
  encryptBytesWithSessionKey,
  encryptWithSessionKey,
  getActiveSessionKey,
  getPinLockoutRemainingMs,
  hasActiveSessionKey,
  inferSecretMode,
  isValidSecret,
  recordFailedPinAttempt,
  setActiveSessionKey,
} from '../lib/noteLock';
import type { NotePlace } from '../lib/explorer';
import { MEDIA_LIBRARY_TITLE } from '../lib/mediaLibrary';
import {
  SYSTEM_MEDIA_LIBRARY_NOTE_ID,
  createDefaultPageContent,
  exportPageToMarkdown,
  getNotePageType,
  getNoteSearchableText,
  isMediaLibraryNote,
  isSystemNote,
} from '../lib/pageTypes';
import { matchesSearch } from '../lib/search';
import {
  createCategory,
  createFolder,
  createNote,
  exportNoteAsMarkdown,
  extractAllNoteTags,
  getArchivedFolderIdSet,
  getDescendantIds,
  getFolderDescendantIds,
  isNoteEffectivelyArchived,
  loadNotes,
  loadWorkspaceStructure,
  normalizeWikiTarget,
  parseImportedMarkdown,
  rewriteWikiLinksInNote,
  saveNotes,
  saveWorkspaceStructure,
} from '../lib/storage';
import {
  deleteVersionSnapshotsForNotes,
  saveNoteVersionSnapshot,
} from '../lib/versionHistory';
import type {
  LockSecretMode,
  Note,
  NoteLockPayload,
  PageType,
  SaveState,
  WorkspaceCategory,
  WorkspaceFolder,
  WorkspaceStructure,
} from '../types/note';

interface DeletedSnapshot {
  notes: { id: string; title: string; prevPinned: boolean; prevTrashedAt?: number }[];
  restoreActiveId: string | null;
}

const ACTIVE_NOTE_STORAGE_KEY = 'pore.active.v1';
const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

function sortNotes(list: Note[]): Note[] {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });
}

function loadInitialActiveId(initialNotes: Note[]): string | null {
  try {
    const saved = localStorage.getItem(ACTIVE_NOTE_STORAGE_KEY);
    if (saved && initialNotes.some((n) => n.id === saved && !n.trashedAt && !isSystemNote(n))) {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  const activeOnly = sortNotes(initialNotes.filter((n) => !n.archived && !n.trashedAt && !isSystemNote(n)));
  return activeOnly[0]?.id ?? sortNotes(initialNotes.filter((n) => !n.trashedAt && !isSystemNote(n)))[0]?.id ?? null;
}

export function useNotes({ readOnly = false }: { readOnly?: boolean } = {}) {
  const [initialSetup] = useState(() => {
    const rawNotes = loadNotes();
    const now = Date.now();
    const expired = rawNotes.filter(
      (n) => typeof n.trashedAt === 'number' && now - n.trashedAt > TRASH_RETENTION_MS,
    );
    const expiredIds = new Set(expired.map((n) => n.id));
    const kept = expired.length > 0 ? rawNotes.filter((n) => !expiredIds.has(n.id)) : rawNotes;
    return { kept, expired, expiredIds };
  });

  const [notes, setNotes] = useState<Note[]>(initialSetup.kept);
  const [initialWorkspace] = useState(() => loadWorkspaceStructure());
  const [folders, setFolders] = useState<WorkspaceFolder[]>(initialWorkspace.folders);
  const [categories, setCategories] = useState<WorkspaceCategory[]>(initialWorkspace.categories);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(() =>
    loadInitialActiveId(initialSetup.kept),
  );
  const [unlockedIds, setUnlockedIds] = useState<Set<string>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [noteSaveState, setSaveState] = useState<SaveState>('saved');
  const [structureSaveFailed, setStructureSaveFailed] = useState(false);
  const saveState: SaveState = structureSaveFailed ? 'error' : noteSaveState;
  const [lastDeleted, setLastDeleted] = useState<DeletedSnapshot | null>(null);

  const latestNotesRef = useRef<Note[]>(notes);
  const latestFoldersRef = useRef<WorkspaceFolder[]>(folders);
  const latestCategoriesRef = useRef<WorkspaceCategory[]>(categories);
  const unlockedIdsRef = useRef<Set<string>>(unlockedIds);
  const encryptedSources = useRef(new WeakSet<Note>());
  const encryptedLocksRef = useRef<Map<string, NoteLockPayload>>(new Map());
  const pendingEncryptRef = useRef<Promise<boolean> | null>(null);
  const committedTitlesRef = useRef<Map<string, string>>(new Map());
  const lastSnapshotMetaRef = useRef<Map<string, { at: number; len: number; hash: number }>>(
    new Map(),
  );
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
  const canReadNote = useCallback((n: Note) => !n.lock || unlockedIdsRef.current.has(n.id), []);

  // Keep IDs until the deletion is durable. A failed save must leave attachments
  // and history available to the last version that can be reopened.
  const pendingCleanup = useRef(new Map(initialSetup.expired.map(n => [n.id, n])));
  const cleanupAfterSave = useCallback(async (saved: Note[]) => {
    const pending = pendingCleanup.current;
    if (!pending.size || latestNotesRef.current !== saved) return;
    for (const n of saved) pending.delete(n.id);
    if (!pending.size) return;
    const removed = new Map(pending);
    pending.clear();
    await deleteVersionSnapshotsForNotes(removed.keys());
    await deleteOrphanMediaForNotes([...removed.values()], saved, canReadNote,
      () => latestNotesRef.current === saved);
  }, [canReadNote]);

  useEffect(() => {
    for (const n of initialSetup.kept) {
      if (!lastSnapshotMetaRef.current.has(n.id)) {
        lastSnapshotMetaRef.current.set(n.id, {
          at: Date.now() - 120_000,
          len: n.content.length,
          hash: n.updatedAt,
        });
      }
    }
  }, [initialSetup]);

  // Seed encryptedLocksRef and committedTitlesRef on startup
  useEffect(() => {
    for (const n of notes) {
      if (n.lock && !encryptedLocksRef.current.has(n.id)) {
        encryptedLocksRef.current.set(n.id, n.lock);
      }
      if (!committedTitlesRef.current.has(n.id)) {
        const isLockedHidden = Boolean(n.lock?.hideTitle && !unlockedIdsRef.current.has(n.id));
        if (!isLockedHidden && n.title.trim()) {
          committedTitlesRef.current.set(n.id, n.title.trim());
        }
      }
    }
  }, [notes]);

  useEffect(() => {
    if (readOnly) return;
    try {
      if (activeNoteId) {
        localStorage.setItem(ACTIVE_NOTE_STORAGE_KEY, activeNoteId);
      } else {
        localStorage.removeItem(ACTIVE_NOTE_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, [activeNoteId, readOnly]);

  const serializedLocks = useRef(new WeakMap<Note, Note>());
  const serializeForStorage = useCallback((list: Note[]): Note[] => {
    return list.map((note) => {
      if (!note.lock) return note;
      const latestLock = encryptedLocksRef.current.get(note.id) ?? note.lock;
      const cached = serializedLocks.current.get(note);
      if (cached?.lock === latestLock) return cached;
      const stored = {
        ...note,
        content: '',
        ...(latestLock.hideTitle ? { title: '', icon: undefined } : {}),
        lock: latestLock,
      };
      serializedLocks.current.set(note, stored);
      return stored;
    });
  }, []);

  const persistNow = useCallback(
    (list: Note[], options?: { urgent?: boolean }) => {
      if (readOnly) return;
      const seq = ++noteSaveSeqRef.current;
      hasPendingSaveRef.current = false;
      noteWritesInFlightRef.current += 1;
      void saveNotes(serializeForStorage(list), options).then((ok) => {
        noteWritesInFlightRef.current -= 1;
        if (seq !== noteSaveSeqRef.current) return;
        if (!ok) {
          hasPendingSaveRef.current = true;
          setSaveState('error');
          logDiagnostic('error', 'save', 'Falha ao gravar as notas no armazenamento local');
          return;
        }
        if (!hasPendingSaveRef.current) {
          setSaveState('saved');
          void cleanupAfterSave(list);
          const now = Date.now();
          for (const note of list) {
            if (note.trashedAt || isMediaLibraryNote(note)) continue;
            if (note.lock && (!unlockedIdsRef.current.has(note.id) || !hasActiveSessionKey(note.id))) {
              continue;
            }
            const meta = lastSnapshotMetaRef.current.get(note.id);
            const lenDiff = meta ? Math.abs(note.content.length - meta.len) : note.content.length;
            const elapsed = meta ? now - meta.at : Infinity;
            if (
              (note.content.trim().length > 0 || note.title.trim().length > 0) &&
              ((!meta && note.content.length >= 24) ||
                (elapsed >= 60_000 && (lenDiff >= 16 || note.updatedAt !== meta?.hash)))
            ) {
              lastSnapshotMetaRef.current.set(note.id, {
                at: now,
                len: note.content.length,
                hash: note.updatedAt,
              });
              void saveNoteVersionSnapshot(note, 'auto');
            }
          }
        }
      });
    },
    [cleanupAfterSave, readOnly, serializeForStorage],
  );

  const expiredSaveStarted = useRef(false);
  useEffect(() => {
    if (readOnly || expiredSaveStarted.current || !initialSetup.expired.length) return;
    expiredSaveStarted.current = true;
    persistNow(initialSetup.kept);
  }, [initialSetup, persistNow, readOnly]);

  const persistStructureNow = useCallback(
    (structure: WorkspaceStructure, options?: { urgent?: boolean }) => {
      if (readOnly) return;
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
    [readOnly],
  );

  const getBackupSnapshot = useCallback(async (): Promise<{
    notes: Note[];
    structure: WorkspaceStructure;
  }> => {
    const snapshot = latestNotesRef.current;
    const structure = { folders: latestFoldersRef.current, categories: latestCategoriesRef.current };
    const notes = await Promise.all(serializeForStorage(snapshot).map(async (stored, i) => {
      const n = snapshot[i];
      if (!n.lock || !unlockedIdsRef.current.has(n.id) || encryptedSources.current.has(n)) return stored;
      const sk = getActiveSessionKey(n.id);
      if (!sk) throw new Error('Sessão encerrada durante a cópia. Tente novamente.');
      const lock = await encryptWithSessionKey({ content: n.content, title: n.title, icon: n.icon }, sk);
      return { ...stored, lock };
    }));
    return { notes, structure };
  }, [serializeForStorage]);

  const savedMark = useCallback(
    () =>
      storedMark({
        notes: hasPendingSaveRef.current || pendingEncryptRef.current !== null,
        workspace: hasPendingStructureSaveRef.current,
      }),
    [],
  );

  const restoreWorkspaceBackup = useCallback(
    async (backup: { notes: Note[]; structure: WorkspaceStructure; mediaRecords: StoredMediaRecord[] }) => {
      if (readOnly) throw new Error('Somente leitura.');
      const current = latestNotesRef.current;
      const folders = latestFoldersRef.current;
      const categories = latestCategoriesRef.current;
      await commitWorkspaceChange({
        notes: backup.notes, workspace: backup.structure, media: backup.mediaRecords, versions: [],
      }, () => latestNotesRef.current === current && latestFoldersRef.current === folders &&
        latestCategoriesRef.current === categories);
      markRestoredNotes(backup.notes.map((n) => n.id));
      // Invalidate any stale in-flight writeRecord callbacks started before restore.
      noteSaveSeqRef.current += 1;
      structureSaveSeqRef.current += 1;
      latestNotesRef.current = backup.notes;
      latestFoldersRef.current = backup.structure.folders;
      latestCategoriesRef.current = backup.structure.categories;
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
      pendingEncryptRef.current = null;
      pendingCleanup.current.clear();
      lastSnapshotMetaRef.current.clear();
      clearAllMediaBlobUrls();
      for (const old of current) if (old.lock) revokeNoteMediaBlobUrls(old.id);
      clearAllSessionKeys();
      encryptedLocksRef.current.clear();
      committedTitlesRef.current.clear();
      for (const n of backup.notes) {
        if (n.lock) {
          encryptedLocksRef.current.set(n.id, n.lock);
        } else if (n.title.trim()) {
          committedTitlesRef.current.set(n.id, n.title.trim());
        }
      }

      // Clean stale version snapshots for removed notes or notes whose lock key changed,
      // and drop media records orphaned by the replaced workspace.
      const restoredById = new Map(backup.notes.map((n) => [n.id, n]));
      const staleSnapshotNoteIds: string[] = [];
      for (const old of current) {
        const next = restoredById.get(old.id);
        if (!next || Boolean(old.lock) !== Boolean(next.lock) || old.lock?.salt !== next.lock?.salt) {
          staleSnapshotNoteIds.push(old.id);
        }
      }
      if (staleSnapshotNoteIds.length > 0) {
        await deleteVersionSnapshotsForNotes(staleSnapshotNoteIds);
      }
      try {
        const backupMediaIds = new Set(backup.mediaRecords.map((r) => r.id));
        const inUse = mediaInUse(backup.notes, (n) => !n.lock);
        const restoredNoteIds = new Set(backup.notes.map((n) => n.id));
        const heads = await readMediaHeads();
        const orphanIds: string[] = [];
        for (const [id, head] of heads) {
          if (backupMediaIds.has(id) || inUse.open.has(id) || inUse.locked.has(id)) continue;
          if (head.owner && restoredNoteIds.has(head.owner) && (backup.mediaRecords.length === 0 || inUse.silent.has(head.owner))) {
            continue;
          }
          if (!head.owner && inUse.silent.size > 0) continue;
          orphanIds.push(id);
        }
        if (orphanIds.length > 0) {
          await deleteMediaRecordsByIds(orphanIds);
        }
      } catch {
        // Best-effort cleanup of orphaned media after restore.
      }

      setUnlockedIds(new Set());
      setLastDeleted(null);
      setSearchQuery('');
      setSelectedTag(null);

      setNotes(backup.notes);
      setFolders(backup.structure.folders);
      setCategories(backup.structure.categories);

      setStructureSaveFailed(false);
      setSaveState('saved');

      const archFolderIds = getArchivedFolderIdSet(backup.structure.folders);
      const firstActive = sortNotes(
        backup.notes.filter(
          (n) =>
            !n.trashedAt &&
            !isSystemNote(n) &&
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
    [readOnly],
  );

  /** Merges notes and structure that arrived from cloud sync, keeping unlocked sessions when unchanged. */
  const applyRemoteChanges = useCallback<SyncAdapter['apply']>(
    async (changes) => {
      if (readOnly) throw new Error('Somente leitura.');
      const current = latestNotesRef.current;
      const folders = latestFoldersRef.current;
      const categories = latestCategoriesRef.current;
      const old = await getBackupSnapshot();
      const byId = new Map(old.notes.map(n => [n.id, n]));
      for (const [id, expected] of changes.expected) {
        const n = byId.get(id);
        if ((n ? noteHash(n, normalizeNote) : '') !== expected) {
          throw new Error('Edição local preservada. A sincronização será repetida.');
        }
      }
      if (changes.structure && structureHash(normalizeWorkspaceStructure(old.structure) ?? old.structure) !== changes.expectedStructure) {
        throw new Error('Pastas alteradas durante a sincronização. Tente novamente.');
      }
      const incoming = new Map(changes.upserts.map((n) => [n.id, n]));
      const removed = new Set(changes.deletes);
      for (const id of removed) byId.delete(id);
      for (const note of incoming.values()) byId.set(note.id, note);
      await commitWorkspaceChange({
        notes: [...byId.values()], workspace: changes.structure, media: [], versions: [],
      }, () => current === latestNotesRef.current && folders === latestFoldersRef.current &&
        categories === latestCategoriesRef.current);
      const relock: string[] = [];
      for (const n of changes.upserts) {
        if (n.lock) {
          encryptedLocksRef.current.set(n.id, n.lock);
          if (unlockedIdsRef.current.has(n.id)) relock.push(n.id);
        } else {
          encryptedLocksRef.current.delete(n.id);
          if (n.title.trim()) committedTitlesRef.current.set(n.id, n.title.trim());
        }
      }
      for (const id of [...relock, ...removed]) {
        clearSessionKey(id);
        revokeNoteMediaBlobUrls(id);
      }
      if (relock.length || removed.size) {
        const locked = (prev: Set<string>) => {
          const next = new Set(prev);
          for (const id of [...relock, ...removed]) next.delete(id);
          return next;
        };
        unlockedIdsRef.current = locked(unlockedIdsRef.current);
        setUnlockedIds(locked);
      }
      const merged = (prev: Note[]) => {
        const seen = new Set<string>();
        const next: Note[] = [];
        for (const n of prev) {
          if (removed.has(n.id)) continue;
          const r = incoming.get(n.id);
          seen.add(n.id);
          next.push(r ?? n);
        }
        for (const n of changes.upserts) if (!seen.has(n.id) && !removed.has(n.id)) next.push(n);
        return next;
      };
      // Right now, and not only when it is drawn: the sync goes on from what is here.
      latestNotesRef.current = merged(latestNotesRef.current);
      setNotes(merged);
      if (changes.structure) {
        const collapsedF = new Map(latestFoldersRef.current.map((f) => [f.id, f.collapsed]));
        const collapsedC = new Map(latestCategoriesRef.current.map((c) => [c.id, c.collapsed]));
        latestFoldersRef.current = changes.structure.folders.map((f) => ({ ...f, collapsed: collapsedF.get(f.id) ?? f.collapsed }));
        latestCategoriesRef.current = changes.structure.categories.map((c) => ({ ...c, collapsed: collapsedC.get(c.id) ?? c.collapsed }));
        setFolders(latestFoldersRef.current);
        setCategories(latestCategoriesRef.current);
      }
      setActiveNoteId((prevId) => (prevId && removed.has(prevId) ? null : prevId));
    },
    [readOnly, getBackupSnapshot],
  );

  const reloadFromStorage = useCallback(() => {
    const nextNotes = loadNotes();
    const nextStructure = loadWorkspaceStructure();

    const nextUnlocked = new Set<string>();
    const byId = new Map(latestNotesRef.current.map((n) => [n.id, n]));

    const mergedNotes = nextNotes.map((n) => {
      if (!n.lock) {
        if (unlockedIdsRef.current.has(n.id)) {
          clearSessionKey(n.id);
        }
        return n;
      }
      const prevEncrypted = encryptedLocksRef.current.get(n.id);
      const wasUnlocked = unlockedIdsRef.current.has(n.id);
      if (
        wasUnlocked &&
        hasActiveSessionKey(n.id) &&
        prevEncrypted &&
        prevEncrypted.ciphertext === n.lock.ciphertext
      ) {
        nextUnlocked.add(n.id);
        const existing = byId.get(n.id);
        if (existing) {
          return {
            ...n,
            content: existing.content,
            title: existing.title,
            icon: existing.icon,
          };
        }
      } else if (wasUnlocked) {
        clearSessionKey(n.id);
        revokeNoteMediaBlobUrls(n.id);
      }
      encryptedLocksRef.current.set(n.id, n.lock);
      return n;
    });

    setUnlockedIds(nextUnlocked);
    setNotes(mergedNotes);
    setFolders(nextStructure.folders);
    setCategories(nextStructure.categories);
    setActiveNoteId((prevId) => {
      if (prevId && mergedNotes.some((n) => n.id === prevId)) return prevId;
      return loadInitialActiveId(mergedNotes);
    });
  }, []);

  const flushSaveSync = useCallback(() => {
    if (readOnly) return;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (hasPendingSaveRef.current || noteWritesInFlightRef.current > 0) {
      const pending = pendingEncryptRef.current;
      if (!pending) {
        persistNow(latestNotesRef.current, { urgent: true });
      } else {
        // Never pair a newly edited timestamp with ciphertext from the previous edit.
        trackPendingWrite(pending.then(ok => {
          if (pendingEncryptRef.current !== pending) return;
          if (!ok) {
            setSaveState('error');
            logDiagnostic('error', 'save', 'Falha ao criptografar uma página protegida antes de gravar');
            return;
          }
          pendingEncryptRef.current = null;
          persistNow(latestNotesRef.current, { urgent: true });
        }));
      }
    }
    if (hasPendingStructureSaveRef.current || structureWritesInFlightRef.current > 0) {
      persistStructureNow(
        { folders: latestFoldersRef.current, categories: latestCategoriesRef.current },
        { urgent: true },
      );
    }
  }, [persistNow, persistStructureNow, readOnly]);

  useEffect(() => {
    if (isFirstStructureRenderRef.current) {
      isFirstStructureRenderRef.current = false;
      return;
    }
    if (readOnly) return;
    persistStructureNow({ folders, categories });
  }, [folders, categories, persistStructureNow, readOnly]);

  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    if (readOnly) return;

    hasPendingSaveRef.current = true;
    setSaveState('saving');

    // Reuse the last ciphertext for protected notes that did not change.
    const unlockedWithKey = notes.filter(n => n.lock && unlockedIdsRef.current.has(n.id)
      && hasActiveSessionKey(n.id) && !encryptedSources.current.has(n));
    if (unlockedWithKey.length > 0) {
      const encPromise = Promise.all(
        unlockedWithKey.map(async (n) => {
          const sk = getActiveSessionKey(n.id);
          if (!sk) return null;
          const payload = await encryptWithSessionKey(
            { content: n.content, title: n.title, icon: n.icon },
            sk,
          );
          return { id: n.id, payload };
        }),
      )
        .then((results) => {
          for (const res of results) {
            if (!res) continue;
            const source = notes.find(n => n.id === res.id);
            if (source && latestNotesRef.current.find(n => n.id === res.id) === source) {
              encryptedLocksRef.current.set(res.id, res.payload);
              encryptedSources.current.add(source);
            }
          }
          return true;
        })
        .catch(() => false);
      pendingEncryptRef.current = encPromise;
    } else {
      pendingEncryptRef.current = null;
    }

    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }

    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      const pendingEnc = pendingEncryptRef.current;
      if (!pendingEnc) {
        persistNow(latestNotesRef.current);
        return;
      }
      void pendingEnc.then((ok) => {
        if (pendingEncryptRef.current !== pendingEnc) return;
        if (!ok) {
          setSaveState('error');
          logDiagnostic('error', 'save', 'Falha ao criptografar uma página protegida antes de gravar');
          return;
        }
        pendingEncryptRef.current = null;
        persistNow(latestNotesRef.current);
      });
    }, 150);
  }, [notes, persistNow, readOnly]);

  // Debounced wiki-link rename propagation across unlocked notes
  useEffect(() => {
    if (readOnly) return;
    const timer = window.setTimeout(() => {
      const current = latestNotesRef.current;
      const renames: { oldTitle: string; newTitle: string }[] = [];

      for (const n of current) {
        if (n.trashedAt) continue;
        const isLockedHidden = Boolean(n.lock?.hideTitle && !unlockedIdsRef.current.has(n.id));
        if (isLockedHidden) continue;

        const curTitle = n.title.trim();
        const prevTitle = committedTitlesRef.current.get(n.id);
        if (curTitle) {
          if (prevTitle && normalizeWikiTarget(prevTitle) !== normalizeWikiTarget(curTitle)) {
            const oldKey = normalizeWikiTarget(prevTitle);
            const stillExists = current.some(
              (other) =>
                other.id !== n.id &&
                !other.trashedAt &&
                !(other.lock?.hideTitle && !unlockedIdsRef.current.has(other.id)) &&
                normalizeWikiTarget(other.title) === oldKey,
            );
            if (!stillExists) {
              renames.push({ oldTitle: prevTitle, newTitle: curTitle });
            }
          }
          committedTitlesRef.current.set(n.id, curTitle);
        }
      }

      if (renames.length === 0) return;

      let anyChanged = false;
      const nextNotes = current.map((candidate) => {
        if (candidate.lock && !unlockedIdsRef.current.has(candidate.id)) return candidate;
        let updatedContent = candidate.content;
        let changed = false;
        for (const r of renames) {
          const rewritten = rewriteWikiLinksInNote(
            { ...candidate, content: updatedContent },
            r.oldTitle,
            r.newTitle,
          );
          if (rewritten !== null) {
            updatedContent = rewritten;
            changed = true;
          }
        }
        if (changed) {
          anyChanged = true;
          return {
            ...candidate,
            content: updatedContent,
            updatedAt: Math.max(Date.now(), candidate.updatedAt + 1),
          };
        }
        return candidate;
      });

      if (anyChanged) {
        setNotes(nextNotes);
      }
    }, 500);

    return () => window.clearTimeout(timer);
  }, [notes, readOnly]);

  useEffect(() => {
    if (readOnly) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      flushSaveSync();
      if (pendingEncryptRef.current || hasPendingSaveRef.current || hasPendingStructureSaveRef.current) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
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
  }, [flushSaveSync, readOnly]);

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

  const isNoteTrashed = useCallback((note: Note | null | undefined): boolean => {
    return Boolean(note?.trashedAt);
  }, []);

  const sortedNotes = useMemo(() => sortNotes(notes), [notes]);

  const archivedFolderIdSet = useMemo(() => getArchivedFolderIdSet(folders), [folders]);

  const activeFolders = useMemo(
    () => folders.filter((f) => !archivedFolderIdSet.has(f.id)),
    [folders, archivedFolderIdSet],
  );

  /** Without those of an archived folder, which would show up as loose ones. */
  const activeCategories = useMemo(
    () => categories.filter((c) => !c.folderId || !archivedFolderIdSet.has(c.folderId)),
    [categories, archivedFolderIdSet],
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
      if (!note || note.trashedAt) return false;
      return isNoteEffectivelyArchived(note, folders, categories, archivedFolderIdSet);
    },
    [folders, categories, archivedFolderIdSet],
  );

  const activeNotes = useMemo(
    () =>
      sortedNotes.filter(
        (n) =>
          !n.trashedAt &&
          !isSystemNote(n) &&
          !isNoteEffectivelyArchived(n, folders, categories, archivedFolderIdSet),
      ),
    [sortedNotes, folders, categories, archivedFolderIdSet],
  );

  const archivedNotes = useMemo(() => {
    const directlyArchivedIds = new Set(
      sortedNotes.filter((n) => Boolean(n.archived) && !n.trashedAt && !isSystemNote(n)).map((n) => n.id),
    );
    const catFolderMap = new Map(categories.map((c) => [c.id, c.folderId]));
    return sortedNotes.filter((n) => {
      if (n.trashedAt || !n.archived || isSystemNote(n)) return false;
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

  const trashedNotes = useMemo(() => {
    const trashedIdSet = new Set(
      notes.filter((n) => Boolean(n.trashedAt) && !isSystemNote(n)).map((n) => n.id),
    );
    return notes
      .filter((n) => Boolean(n.trashedAt) && !isSystemNote(n) && (!n.parentId || !trashedIdSet.has(n.parentId)))
      .sort((a, b) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0));
  }, [notes]);

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const note of activeNotes) {
      if (note.lock && !unlockedIds.has(note.id)) continue;
      for (const tag of extractAllNoteTags(note)) {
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
    const query = searchQuery.trim();
    return activeNotes.filter((note) => {
      const locked = Boolean(note.lock) && !unlockedIds.has(note.id);
      if (selectedTag) {
        if (locked) return false;
        if (!extractAllNoteTags(note).includes(selectedTag)) return false;
      }
      if (!query) return true;
      const titleHidden = locked && Boolean(note.lock?.hideTitle);
      if (!titleHidden && matchesSearch(note.title, query)) return true;
      if (locked) return false;
      return matchesSearch(getNoteSearchableText(note), query);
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
          | 'title' | 'content' | 'pageType' | 'pageWidth' | 'pageTheme' | 'pageSheet'
          | 'pageCover' | 'pageFont' | 'lockedEdit' | 'pinned' | 'parentId' | 'folderId'
          | 'categoryId' | 'icon'
        >
      >,
      captureId?: string,
      options?: { activate?: boolean },
    ) => {
      if (readOnly) return null;
      let resolvedFolderId = initial?.folderId;
      const resolvedCategoryId = initial?.categoryId ?? null;
      if (resolvedCategoryId && resolvedFolderId === undefined) {
        const cat = latestCategoriesRef.current.find((c) => c.id === resolvedCategoryId);
        resolvedFolderId = cat?.folderId ?? null;
      }

      const rawCreated = createNote({
        ...initial,
        folderId: resolvedFolderId ?? null,
        categoryId: resolvedCategoryId,
      });
      if (captureId) rawCreated.id = captureId;
      const system = isSystemNote(rawCreated);
      const created: Note = system
        ? {
            ...rawCreated,
            folderId: null,
            categoryId: null,
            parentId: null,
            pinned: false,
          }
        : rawCreated;
      if (!system && created.title.trim()) {
        committedTitlesRef.current.set(created.id, created.title.trim());
      }
      setNotes((prev) => (captureId && prev.some((n) => n.id === captureId) ? [...prev] : [created, ...prev]));
      const shouldActivate = options?.activate ?? !system;
      if (shouldActivate) {
        setActiveNoteId(created.id);
        setSearchQuery('');
        setSelectedTag(null);
      }
      return created;
    },
    [readOnly],
  );

  const updateSystemMediaLibrary = useCallback(
    (transform: (prevContent: string) => string) => {
      if (readOnly) return;
      const now = Date.now();
      setNotes((prev) => {
        const existingIdx = prev.findIndex((n) => isMediaLibraryNote(n));
        if (existingIdx >= 0) {
          const existing = prev[existingIdx];
          const nextContent = transform(existing.content);
          if (nextContent === existing.content && !existing.trashedAt && !existing.archived) {
            return prev;
          }
          const updated: Note = {
            ...existing,
            content: nextContent,
            pageType: 'library',
            title: MEDIA_LIBRARY_TITLE,
            pinned: false,
            parentId: null,
            folderId: null,
            categoryId: null,
            archived: false,
            trashedAt: undefined,
            updatedAt: Math.max(now, existing.updatedAt + 1),
          };
          const next = [...prev];
          next[existingIdx] = updated;
          return next;
        }
        const nextContent = transform(JSON.stringify({ version: 1, refs: [] }));
        const created: Note = {
          ...createNote({
            pageType: 'library',
            title: MEDIA_LIBRARY_TITLE,
            content: nextContent,
            pinned: false,
            parentId: null,
            folderId: null,
            categoryId: null,
          }),
          id: SYSTEM_MEDIA_LIBRARY_NOTE_ID,
          createdAt: now,
          updatedAt: now,
        };
        return [created, ...prev];
      });
    },
    [readOnly],
  );

  const createSubpage = useCallback(
    (
      parentId: string,
      options?: { title?: string; linkInParent?: boolean; pageType?: PageType; activate?: boolean },
    ) => {
      if (readOnly) return null;
      const parentNote = latestNotesRef.current.find((n) => n.id === parentId);
      const parentSk = getActiveSessionKey(parentId);
      if (parentNote?.lock && !parentSk) {
        return null;
      }
      const pageType = options?.pageType ?? 'note';
      const subpage = createNote({
        title: options?.title ?? '',
        pageType,
        pinned: false,
        parentId,
        folderId: parentNote?.folderId ?? null,
        categoryId: parentNote?.categoryId ?? null,
        icon: ':icon:doc:',
      });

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

      // Inherit parent session key automatically when parent is protected & unlocked
      if (parentNote?.lock && parentSk) {
        const initialEncryptedText =
          pageType === 'note' ? '' : createDefaultPageContent(pageType);
        const childSk = { ...parentSk };
        setActiveSessionKey(subpage.id, childSk);
        setUnlockedIds((prev) => new Set([...prev, subpage.id]));
        void encryptWithSessionKey(
          { content: initialEncryptedText, title: subpage.title, icon: subpage.icon },
          childSk,
        ).then((lockPayload) => {
          encryptedLocksRef.current.set(subpage.id, lockPayload);
          setNotes((prev) =>
            prev.map((n) => (n.id === subpage.id ? { ...n, lock: lockPayload } : n)),
          );
        });
      }

      if (options?.activate !== false) {
        setActiveNoteId(subpage.id);
        setSearchQuery('');
        setSelectedTag(null);
      }
      return subpage;
    },
    [readOnly],
  );

  const updateNote = useCallback(
    (
      id: string,
      patch: Partial<
        Pick<
          Note,
          | 'title'
          | 'content'
          | 'pageWidth'
          | 'pageTheme'
          | 'pageSheet'
          | 'pageCover'
          | 'pageFont'
          | 'lockedEdit'
          | 'pinned'
          | 'icon'
          | 'parentId'
          | 'folderId'
          | 'categoryId'
        >
      >,
    ) => {
      if (readOnly) return;
      const nextPatch = { ...patch };
      if (patch.categoryId && patch.folderId === undefined) {
        const cat = latestCategoriesRef.current.find((c) => c.id === patch.categoryId);
        if (cat) {
          nextPatch.folderId = cat.folderId;
        }
      }
      const now = Date.now();
      const applyUpdate = (prev: Note[]) =>
        prev.map((note) =>
          note.id === id
            ? {
                ...note,
                ...nextPatch,
                updatedAt: now,
              }
            : note,
        );
      latestNotesRef.current = applyUpdate(latestNotesRef.current);
      hasPendingSaveRef.current = true;
      setNotes(applyUpdate);
    },
    [readOnly],
  );

  /** What is put in order when a page with a PIN opens. A change of its PIN waits for it. */
  const tidying = useRef<Promise<void>>(Promise.resolve());
  /**
   * What only the text and the key of an open page can put in order: the files it uses that were left
   * open here are locked with it, and its old versions say from now on which files they show.
   */
  const tidyOpenedNote = useCallback(async (page: Note, sk: SessionNoteKey) => {
    const others = latestNotesRef.current.filter((n) => n.id !== page.id);
    const pages = new Set(others.map((n) => n.id));
    const elsewhere = mediaInUse(others, canReadNote);
    const heads = await readMediaHeads([...mediaInUse([page], () => true).locked]);
    const strays = [...heads.values()].filter(({ id, owner, iv }) =>
      !iv && (owner === page.id || (!pages.has(owner) && !elsewhere.open.has(id) && !elsewhere.locked.has(id))));
    await lockMediaWithPage(strays.map((head) => head.id), page.id, sk);
    await listFilesOfLockedVersions(page.id, sk);
  }, [canReadNote]);

  const unlockNote = useCallback(
    async (id: string, secret: string): Promise<boolean> => {
      if (getPinLockoutRemainingMs(id) > 0) return false;
      const target = latestNotesRef.current.find((n) => n.id === id);
      if (!target) return false;
      if (!target.lock) return true;

      const res = await decryptNotePayload(target.lock, secret);
      if (!res) {
        recordFailedPinAttempt(id);
        return false;
      }

      clearPinAttempts(id);

      const restoredTitle = target.lock.hideTitle ? res.title ?? '' : target.title;
      const restoredIcon = target.lock.hideTitle ? res.icon || undefined : target.icon;

      let activeLock = target.lock;
      let migratedAt = target.updatedAt;
      if (res.needsMigration && !readOnly) {
        activeLock = await encryptWithSessionKey(
          { content: res.content, title: restoredTitle, icon: restoredIcon },
          res.sessionKey,
        );
        migratedAt = Math.max(Date.now(), target.updatedAt + 1);
        if (res.previousSessionKey) {
          const media: StoredMediaRecord[] = [];
          const versions: StoredVersionSnapshot[] = [];
          await reencryptNoteMediaRecords(id, res.previousSessionKey, res.sessionKey, media);
          await reencryptNoteVersionSnapshots(id, res.previousSessionKey, res.sessionKey, versions);
          if (media.length > 0 || versions.length > 0) {
            const snapshot = await getBackupSnapshot();
            const stored = snapshot.notes.map((n) =>
              n.id === id
                ? {
                    ...n,
                    content: '',
                    ...(activeLock.hideTitle ? { title: '', icon: undefined } : {}),
                    lock: activeLock,
                    updatedAt: migratedAt,
                  }
                : n,
            );
            await commitWorkspaceChange(
              { notes: stored, media, versions },
              () => latestNotesRef.current.some((n) => n.id === id && n.lock?.salt === target.lock?.salt),
            );
          }
        }
      }

      setActiveSessionKey(id, res.sessionKey);
      encryptedLocksRef.current.set(id, activeLock);

      if (restoredTitle.trim()) {
        committedTitlesRef.current.set(id, restoredTitle.trim());
      }

      setUnlockedIds((prev) => {
        const next = new Set(prev);
        next.add(id);
        return next;
      });
      const opened = {
        content: res.content,
        ...(target.lock.hideTitle ? { title: restoredTitle, icon: restoredIcon } : {}),
        lock: activeLock,
        ...(migratedAt !== target.updatedAt ? { updatedAt: migratedAt } : {}),
      };
      setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, ...opened } : n)));
      if (!readOnly) {
        // Nobody waits for it, and what it could not do is done the next time the page opens.
        tidying.current = tidying.current
          .then(() => tidyOpenedNote({ ...target, ...opened }, res.sessionKey))
          .catch((error) => logDiagnostic('warn', 'save', `Arquivos da página com PIN: ${String(error)}`));
      }
      return true;
    },
    [getBackupSnapshot, readOnly, tidyOpenedNote],
  );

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
        const sk = getActiveSessionKey(cid);
        if (sk && !readOnly) {
          const freshLock = await encryptWithSessionKey(
            { content: note.content, title: note.title, icon: note.icon },
            sk,
          );
          encryptedLocksRef.current.set(cid, freshLock);
        }
        clearSessionKey(cid);
        revokeNoteMediaBlobUrls(cid);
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
        return {
          ...n,
          content: '',
          ...(latestLock.hideTitle ? { title: '', icon: undefined } : {}),
          lock: latestLock,
        };
      });
      setNotes(nextList);
      if (!readOnly) persistNow(nextList);
      return lockIds.length;
    },
    [persistNow, readOnly],
  );

  const lockAllNotes = useCallback(async (): Promise<void> => {
    const current = latestNotesRef.current;
    const toLock = current.filter((n) => n.lock && unlockedIdsRef.current.has(n.id));
    if (toLock.length === 0) return;

    for (const target of toLock) {
      const sk = getActiveSessionKey(target.id);
      if (sk && !readOnly) {
        const payload = await encryptWithSessionKey(
          { content: target.content, title: target.title, icon: target.icon },
          sk,
        );
        encryptedLocksRef.current.set(target.id, payload);
      }
      clearSessionKey(target.id);
      revokeNoteMediaBlobUrls(target.id);
    }

    setUnlockedIds(new Set());
    const nextList = latestNotesRef.current.map((n) => {
      if (!n.lock) return n;
      const latestLock = encryptedLocksRef.current.get(n.id) ?? n.lock;
      return {
        ...n,
        content: '',
        ...(latestLock.hideTitle ? { title: '', icon: undefined } : {}),
        lock: latestLock,
      };
    });
    setNotes(nextList);
    if (!readOnly) persistNow(nextList);
  }, [persistNow, readOnly]);

  const commitProtection = useCallback(async (
    current: Note[], changed: Map<string, Note>, media: StoredMediaRecord[], versions: StoredVersionSnapshot[],
  ) => {
    const snapshot = await getBackupSnapshot();
    const stored = snapshot.notes.map(n => {
      const update = changed.get(n.id);
      if (!update?.lock) return update ?? n;
      return {
        ...update, content: '',
        ...(update.lock.hideTitle ? { title: '', icon: undefined } : {}),
      };
    });
    await commitWorkspaceChange({ notes: stored, media, versions }, () => latestNotesRef.current === current);
    const next = current.map(n => changed.get(n.id) ?? n);
    latestNotesRef.current = next;
    setNotes(next);
  }, [getBackupSnapshot]);

  const setPinForNote = useCallback(
    async (
      id: string,
      secret: string,
      options?: { mode?: LockSecretMode; includeSubpages?: boolean; hideTitle?: boolean },
    ): Promise<void> => {
      if (readOnly) return;
      const mode = options?.mode ?? inferSecretMode(secret);
      const includeSubpages = Boolean(options?.includeSubpages);
      const hideTitle = Boolean(options?.hideTitle);

      if (!isValidSecret(secret, mode)) {
        throw new Error('Segredo inválido para o modo de proteção escolhido.');
      }

      const current = latestNotesRef.current;
      const targetIds = [id, ...(includeSubpages ? getDescendantIds(current, id) : [])];
      const updates = new Map<string, Note>();
      const keys = new Map<string, SessionNoteKey>();
      const media: StoredMediaRecord[] = [];
      const versions: StoredVersionSnapshot[] = [];
      const unlockedNew = new Set<string>(unlockedIdsRef.current);

      for (const targetId of targetIds) {
        const target = current.find((n) => n.id === targetId);
        if (!target) continue;
        if (target.lock) continue; // Existing protected children retain their own key.
        const { payload, sessionKey } = await createLockedNoteSession(
          { content: target.content, title: target.title, icon: target.icon },
          secret,
          { mode, hideTitle },
        );
        keys.set(targetId, sessionKey);
        unlockedNew.add(targetId);
        updates.set(targetId, { ...target, lock: payload, updatedAt: Math.max(Date.now(), target.updatedAt + 1) });
        const snapMediaIds = await encryptNoteVersionSnapshots(targetId, sessionKey, versions);
        const allMediaIds = Array.from(
          new Set([...extractAllMediaIdsFromText(target.content + '\n' + (target.icon ?? '')), ...snapMediaIds]),
        );
        await encryptNoteMediaRecords(targetId, allMediaIds, sessionKey, media);
      }

      await commitProtection(current, updates, media, versions);
      for (const [targetId, sk] of keys) {
        setActiveSessionKey(targetId, sk);
        encryptedLocksRef.current.set(targetId, updates.get(targetId)!.lock!);
        if (hideTitle) {
          void redactNoteTitleInActivityLog(targetId);
        }
      }
      setUnlockedIds(unlockedNew);
    },
    [commitProtection, readOnly],
  );

  /**
   * A file still to come from Drive is locked with the PIN of now. It would come after the change, and
   * nothing would open it.
   */
  const refuseBeforeFilesCome = useCallback(async (text: string) => {
    const { enabled, remoteMedia = {}, mediaVersions = {} } = loadDriveState();
    if (!enabled) return;
    const locked = extractAllMediaIdsFromText(text).filter((id) => remoteMedia[id] && mediaVersions[id]?.rev !== 'plain');
    if (!locked.length) return;
    const here = await listMediaIds();
    if (!locked.every((id) => here.has(id))) {
      throw new Error('Um arquivo desta página ainda não chegou do Drive. Espere ele chegar, ou tire ele da página, antes de mexer no PIN.');
    }
  }, []);

  const changePinForNote = useCallback(
    async (
      id: string,
      currentSecret: string,
      newSecret: string,
      options?: { mode?: LockSecretMode; hideTitle?: boolean },
    ): Promise<boolean> => {
      if (readOnly) return false;
      if (getPinLockoutRemainingMs(id) > 0) return false;
      const target = latestNotesRef.current.find((n) => n.id === id);
      if (!target?.lock) return false;

      const newMode = options?.mode ?? inferSecretMode(newSecret);
      if (!isValidSecret(newSecret, newMode)) return false;

      const verified = await decryptNotePayload(target.lock, currentSecret);
      if (!verified) {
        recordFailedPinAttempt(id);
        return false;
      }
      clearPinAttempts(id);

      const isUnlocked = unlockedIdsRef.current.has(id);
      const effectiveContent = isUnlocked ? target.content : verified.content;
      const effectiveTitle = isUnlocked
        ? target.title
        : target.lock.hideTitle
          ? verified.title ?? ''
          : target.title;
      const effectiveIcon = isUnlocked
        ? target.icon
        : target.lock.hideTitle
          ? verified.icon || undefined
          : target.icon;
      const hideTitle = options?.hideTitle ?? Boolean(target.lock.hideTitle);
      await refuseBeforeFilesCome(effectiveContent + '\n' + (effectiveIcon ?? ''));
      await tidying.current;

      const { payload: freshLock, sessionKey: newSessionKey } = await createLockedNoteSession(
        { content: effectiveContent, title: effectiveTitle, icon: effectiveIcon },
        newSecret,
        { mode: newMode, hideTitle },
      );

      const current = latestNotesRef.current;
      if (!current.includes(target)) throw new Error('Página alterada. Tente novamente.');
      const media: StoredMediaRecord[] = [];
      const versions: StoredVersionSnapshot[] = [];
      const oldKey = verified.previousSessionKey ?? verified.sessionKey;
      await reencryptNoteMediaRecords(id, oldKey, newSessionKey, media);
      await reencryptNoteVersionSnapshots(id, oldKey, newSessionKey, versions);
      const updated = {
        ...target, title: hideTitle && !isUnlocked ? '' : effectiveTitle,
        icon: hideTitle && !isUnlocked ? undefined : effectiveIcon,
        updatedAt: Math.max(Date.now(), target.updatedAt + 1), lock: freshLock,
      };
      await commitProtection(current, new Map([[id, updated]]), media, versions);
      if (hideTitle) {
        void redactNoteTitleInActivityLog(id);
      }

      encryptedLocksRef.current.set(id, freshLock);
      if (isUnlocked) {
        setActiveSessionKey(id, newSessionKey);
      } else {
        clearSessionKey(id);
      }

      return true;
    },
    [commitProtection, readOnly, refuseBeforeFilesCome],
  );

  const removePinForNote = useCallback(
    async (id: string, currentSecret: string): Promise<boolean> => {
      if (readOnly) return false;
      if (getPinLockoutRemainingMs(id) > 0) return false;
      const target = latestNotesRef.current.find((n) => n.id === id);
      if (!target?.lock) return true;

      const verified = await decryptNotePayload(target.lock, currentSecret);
      if (!verified) {
        recordFailedPinAttempt(id);
        return false;
      }
      clearPinAttempts(id);

      const isUnlocked = unlockedIdsRef.current.has(id);
      const plainContent = isUnlocked ? target.content : verified.content;
      const plainTitle = isUnlocked
        ? target.title
        : target.lock.hideTitle
          ? verified.title ?? ''
          : target.title;
      const plainIcon = isUnlocked
        ? target.icon
        : target.lock.hideTitle
          ? verified.icon || undefined
          : target.icon;
      await refuseBeforeFilesCome(plainContent + '\n' + (plainIcon ?? ''));
      await tidying.current;

      const current = latestNotesRef.current;
      if (!current.includes(target)) throw new Error('Página alterada. Tente novamente.');
      const media: StoredMediaRecord[] = [];
      const versions: StoredVersionSnapshot[] = [];
      const oldKey = verified.previousSessionKey ?? verified.sessionKey;
      await decryptNoteMediaRecordsToPlain(id, oldKey, media);
      await decryptNoteVersionSnapshotsToPlain(id, oldKey, versions);
      const updated = { ...target, lock: undefined, title: plainTitle, content: plainContent,
        icon: plainIcon, updatedAt: Math.max(Date.now(), target.updatedAt + 1) };
      await commitProtection(current, new Map([[id, updated]]), media, versions);

      clearSessionKey(id);
      encryptedLocksRef.current.delete(id);
      setUnlockedIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      if (plainTitle.trim()) {
        committedTitlesRef.current.set(id, plainTitle.trim());
      }

      return true;
    },
    [commitProtection, readOnly, refuseBeforeFilesCome],
  );

  /** Soft-deletes notes (moves to 30-day Trash) with quick 6s Undo toast. */
  const deleteNotesBatch = useCallback(
    (ids: string[]) => {
      if (readOnly || ids.length === 0) return;
      const current = latestNotesRef.current;
      const toTrashSet = new Set<string>(ids);
      for (const id of ids) {
        for (const descId of getDescendantIds(current, id)) {
          toTrashSet.add(descId);
        }
      }

      const affected = current.filter((n) => toTrashSet.has(n.id) && !n.trashedAt);
      if (affected.length === 0) return;

      const now = Date.now();
      const remaining = sortNotes(activeNotes.filter((n) => !toTrashSet.has(n.id)));
      const wasActiveRemoved = activeNoteId !== null && toTrashSet.has(activeNoteId);

      setNotes((prev) =>
        prev.map((n) =>
          toTrashSet.has(n.id) && !n.trashedAt
            ? { ...n, trashedAt: now, pinned: false, updatedAt: Math.max(now, n.updatedAt + 1) }
            : n,
        ),
      );

      if (wasActiveRemoved) {
        setActiveNoteId(remaining[0]?.id ?? null);
      }

      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
      setLastDeleted({
        notes: affected.map((n) => ({
          id: n.id,
          title: n.title,
          prevPinned: n.pinned,
          prevTrashedAt: n.trashedAt,
        })),
        restoreActiveId: wasActiveRemoved ? activeNoteId : null,
      });
      undoTimerRef.current = window.setTimeout(() => {
        setLastDeleted(null);
        undoTimerRef.current = null;
      }, 6000);
    },
    [activeNotes, activeNoteId, readOnly],
  );

  const deleteNote = useCallback(
    (id: string) => {
      deleteNotesBatch([id]);
    },
    [deleteNotesBatch],
  );

  const undoDelete = useCallback(() => {
    if (readOnly || !lastDeleted || lastDeleted.notes.length === 0) return;
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }

    const now = Date.now();
    const byId = new Map(lastDeleted.notes.map((item) => [item.id, item]));
    setNotes((prev) =>
      prev.map((n) => {
        const snap = byId.get(n.id);
        if (!snap) return n;
        const copy = { ...n, pinned: snap.prevPinned, updatedAt: Math.max(now, n.updatedAt + 1) };
        if (snap.prevTrashedAt !== undefined) {
          copy.trashedAt = snap.prevTrashedAt;
        } else {
          delete copy.trashedAt;
        }
        return copy;
      }),
    );

    if (lastDeleted.restoreActiveId && byId.has(lastDeleted.restoreActiveId)) {
      setActiveNoteId(lastDeleted.restoreActiveId);
    } else {
      setActiveNoteId(lastDeleted.notes[0].id);
    }
    setLastDeleted(null);
  }, [lastDeleted, readOnly]);

  const dismissDeleted = useCallback(() => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setLastDeleted(null);
  }, []);

  const restoreNoteFromTrash = useCallback(
    (id: string) => {
      if (readOnly) return;
      const current = latestNotesRef.current;
      const target = current.find((n) => n.id === id);
      if (!target) return;

      const targetIds = new Set<string>([id, ...getDescendantIds(current, id)]);
      const parentNote = target.parentId
        ? current.find((n) => n.id === target.parentId) ?? null
        : null;
      const detachParent = Boolean(
        parentNote && !targetIds.has(parentNote.id) && parentNote.trashedAt,
      );

      const now = Date.now();
      setNotes((prev) =>
        prev.map((n) => {
          if (!targetIds.has(n.id)) return n;
          const next = { ...n, updatedAt: Math.max(now, n.updatedAt + 1) };
          delete next.trashedAt;
          if (n.id === id && detachParent) {
            next.parentId = null;
          }
          return next;
        }),
      );
      setActiveNoteId(id);
    },
    [readOnly],
  );

  const permanentlyDeleteNotesInternal = useCallback(
    (ids: string[]) => {
      if (readOnly || ids.length === 0) return;
      const current = latestNotesRef.current;
      const toRemoveSet = new Set<string>(ids);
      for (const id of ids) {
        for (const descId of getDescendantIds(current, id)) {
          toRemoveSet.add(descId);
        }
      }

      const removedNotes = current.filter((n) => toRemoveSet.has(n.id));
      if (removedNotes.length === 0) return;

      for (const rem of removedNotes) {
        clearSessionKey(rem.id);
        encryptedLocksRef.current.delete(rem.id);
        committedTitlesRef.current.delete(rem.id);
        revokeNoteMediaBlobUrls(rem.id);
      }

      setUnlockedIds((prev) => {
        const next = new Set(prev);
        for (const id of toRemoveSet) next.delete(id);
        return next;
      });

      const remainingList = current.filter((n) => !toRemoveSet.has(n.id));
      for (const note of removedNotes) pendingCleanup.current.set(note.id, note);

      const wasActiveRemoved = activeNoteId !== null && toRemoveSet.has(activeNoteId);
      const remainingActive = sortNotes(
        remainingList.filter(
          (n) =>
            !n.trashedAt &&
            !isSystemNote(n) &&
            !isNoteEffectivelyArchived(n, latestFoldersRef.current, latestCategoriesRef.current),
        ),
      );

      const now = Date.now();
      setNotes((prev) =>
        prev
          .filter((n) => !toRemoveSet.has(n.id))
          .map((n) => {
            if (n.lock && !unlockedIdsRef.current.has(n.id)) return n;
            let nextContent = n.content;
            for (const removedId of toRemoveSet) {
              const tokenRegex = new RegExp(`\\n?\\n?\\[\\[subpage:${removedId}\\]\\]`, 'g');
              nextContent = nextContent.replace(tokenRegex, '');
            }
            return nextContent !== n.content
              ? { ...n, content: nextContent.trim(), updatedAt: Math.max(now, n.updatedAt + 1) }
              : n;
          }),
      );

      if (wasActiveRemoved) {
        setActiveNoteId(remainingActive[0]?.id ?? null);
      }
    },
    [activeNoteId, readOnly],
  );

  const permanentlyDeleteNote = useCallback(
    (id: string) => {
      permanentlyDeleteNotesInternal([id]);
    },
    [permanentlyDeleteNotesInternal],
  );

  const emptyTrash = useCallback(() => {
    const ids = latestNotesRef.current.filter((n) => Boolean(n.trashedAt)).map((n) => n.id);
    if (ids.length > 0) {
      permanentlyDeleteNotesInternal(ids);
    }
  }, [permanentlyDeleteNotesInternal]);

  const togglePin = useCallback(
    (id: string) => {
      if (readOnly) return;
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
    },
    [readOnly],
  );

  const togglePinBatch = useCallback(
    (ids: string[]) => {
      if (readOnly || ids.length === 0) return;
      const idSet = new Set(ids);
      const now = Date.now();
      setNotes((prev) => {
        const targets = prev.filter((n) => idSet.has(n.id));
        const shouldPin = targets.some((n) => !n.pinned);
        return prev.map((note) =>
          idSet.has(note.id) ? { ...note, pinned: shouldPin, updatedAt: now } : note,
        );
      });
    },
    [readOnly],
  );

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
      void downloadBlob(blob, `pore-notas-${selected.length}.md`);
    },
    [notes, unlockedIds],
  );

  const duplicateNote = useCallback(
    async (id: string) => {
      if (readOnly) return null;
      const original = notes.find((n) => n.id === id);
      if (!original) return null;
      if (original.lock && !unlockedIds.has(id)) return null;

      const copyTitle = original.title.trim()
        ? `${original.title.trim()} (cópia)`
        : 'Sem título (cópia)';
      const copy = createNote({
        title: copyTitle,
        content: original.content,
        pageType: original.pageType,
        pageWidth: original.pageWidth,
        pageTheme: original.pageTheme,
        pageSheet: original.pageSheet,
        pageCover: original.pageCover,
        pageFont: original.pageFont,
        pinned: false,
        parentId: original.parentId,
        folderId: original.folderId ?? null,
        categoryId: original.categoryId ?? null,
        icon: original.icon,
      });
      const key = getActiveSessionKey(id);
      if (original.lock && !key) throw new Error('Desbloqueie a página antes de duplicar.');
      const media: StoredMediaRecord[] = [];
      const replacements = new Map<string, string>();
      for (const mediaId of extractAllMediaIdsFromText(copy.content + '\n' + (copy.icon ?? ''))) {
        if (!mediaId.startsWith('media_')) continue;
        const record = await getMediaRecord(mediaId);
        if (!record?.blob) throw new Error('Um anexo está indisponível. Cópia cancelada.');
        const nextId = 'media_' + crypto.randomUUID().replaceAll('-', '');
        replacements.set(mediaId, nextId);
        const item: StoredMediaRecord = {
          id: nextId, name: record.name, size: record.size, mime: record.mime,
          ownerNoteId: copy.id, createdAt: Date.now(),
        };
        if (original.lock && key) {
          item.encrypted = { noteId: copy.id, ...await encryptBytesWithSessionKey(await record.blob.arrayBuffer(), key) };
        } else item.blob = record.blob;
        media.push(item);
      }
      copy.content = replaceMediaIds(copy.content, replacements);
      copy.icon = copy.icon && replaceMediaIds(copy.icon, replacements);
      if (original.lock && key) {
        copy.lock = await encryptWithSessionKey(copy, key);
        copy.content = '';
        if (key.hideTitle) { copy.title = ''; copy.icon = undefined; }
      }
      if (original.lock || media.length) {
        const current = latestNotesRef.current;
        const snapshot = await getBackupSnapshot();
        await commitWorkspaceChange({ notes: [copy, ...snapshot.notes], media, versions: [] },
          () => current === latestNotesRef.current && current.includes(original) &&
            (!original.lock || key === getActiveSessionKey(id)));
      }
      setNotes((prev) => [copy, ...prev]);
      setActiveNoteId(copy.id);
      return copy;
    },
    [notes, readOnly, unlockedIds, getBackupSnapshot],
  );

  const importNote = useCallback(
    (filename: string, raw: string) => {
      if (readOnly) return null;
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
    },
    [readOnly],
  );

  const importVaultPayload = useCallback(
    (vault: ImportedVaultResult) => {
      if (readOnly || vault.notes.length === 0) return { noteCount: 0, folderCount: 0 };

      const tempToRealFolderId = new Map<string, string>();
      const createdFolders: WorkspaceFolder[] = [];
      const existingFolders = [...latestFoldersRef.current];

      for (const spec of vault.folders) {
        const parentId = spec.parentTempKey
          ? tempToRealFolderId.get(spec.parentTempKey) ?? null
          : null;
        const matchExisting = [...existingFolders, ...createdFolders].find(
          (f) =>
            !f.archived &&
            f.parentId === parentId &&
            f.name.trim().toLowerCase() === spec.name.trim().toLowerCase(),
        );
        if (matchExisting) {
          tempToRealFolderId.set(spec.tempKey, matchExisting.id);
        } else {
          const nf = createFolder(spec.name, parentId);
          createdFolders.push(nf);
          tempToRealFolderId.set(spec.tempKey, nf.id);
        }
      }

      if (createdFolders.length > 0) {
        setFolders((prev) => [...prev, ...createdFolders]);
      }

      const createdNotes: Note[] = vault.notes.map((spec) =>
        createNote({
          title: spec.title,
          content: spec.content,
          pageType: spec.pageType,
          pinned: false,
          parentId: null,
          folderId: spec.folderTempKey ? tempToRealFolderId.get(spec.folderTempKey) ?? null : null,
          categoryId: null,
          icon: spec.icon,
        }),
      );

      setNotes((prev) => [...createdNotes, ...prev]);
      if (createdNotes[0]) {
        setActiveNoteId(createdNotes[0].id);
      }
      setSearchQuery('');
      setSelectedTag(null);

      return { noteCount: createdNotes.length, folderCount: createdFolders.length };
    },
    [readOnly],
  );

  /**
   * Adds a ready-made study notebook inside its area folder (Estudos), creating
   * the area when missing, and opens its first page. When the area already
   * holds that subject nothing is added: the caller opens the existing folder.
   */
  const addSampleNotebook = useCallback(
    (bundle: SampleNotebookBundle): SampleNotebookPlan | null => {
      if (readOnly || bundle.notes.length === 0) return null;
      const plan = planSampleNotebook(bundle, latestFoldersRef.current);
      if (plan.kind === 'exists') return plan;
      const areaIds = new Set(plan.folders.map((f) => f.parentId).filter(Boolean));
      setFolders((prev) => [
        // Unfold the area so the new subject shows right away.
        ...prev.map((f) => (areaIds.has(f.id) ? { ...f, collapsed: false } : f)),
        ...plan.folders,
      ]);
      setCategories((prev) => [...prev, ...plan.categories]);
      setNotes((prev) => [...plan.notes, ...prev]);
      setActiveNoteId(plan.firstNoteId);
      setSearchQuery('');
      setSelectedTag(null);
      return plan;
    },
    [readOnly],
  );

  /**
   * Merges a validated, remapped Pore project archive into the current workspace without touching
   * existing folders or pages, storing bundled media first so references resolve immediately.
   */
  const importProjectPlan = useCallback(
    async (
      plan: PlannedProjectImport,
    ): Promise<{
      rootFolderId: string;
      rootFolderName: string;
      areaName?: string;
      folderCount: number;
      categoryCount: number;
      noteCount: number;
      mediaCount: number;
      firstNoteId: string | null;
    } | null> => {
      if (readOnly || plan.folders.length === 0) return null;
      if (plan.mediaRecords.length > 0) {
        await putRawMediaRecords(plan.mediaRecords);
      }
      const expandId = plan.expandFolderId;
      setFolders((prev) => [
        ...(expandId
          ? prev.map((f) => (f.id === expandId ? { ...f, collapsed: false } : f))
          : prev),
        ...plan.folders,
      ]);
      if (plan.categories.length > 0) {
        setCategories((prev) => [...prev, ...plan.categories]);
      }
      if (plan.notes.length > 0) {
        setNotes((prev) => [...plan.notes, ...prev]);
      }
      if (plan.firstNoteId) {
        setActiveNoteId(plan.firstNoteId);
      }
      setSearchQuery('');
      setSelectedTag(null);
      return {
        rootFolderId: plan.rootFolderId,
        rootFolderName: plan.rootFolderName,
        ...(plan.areaName ? { areaName: plan.areaName } : {}),
        folderCount: plan.folders.length,
        categoryCount: plan.categories.length,
        noteCount: plan.notes.length,
        mediaCount: plan.mediaRecords.length,
        firstNoteId: plan.firstNoteId,
      };
    },
    [readOnly],
  );

  /* ───────────── Workspace Folders & Categories ───────────── */

  const createWorkspaceFolder = useCallback(
    (name: string, parentId: string | null = null): WorkspaceFolder | null => {
      if (readOnly) return null;
      const clean = name.trim();
      if (!clean) return null;
      const validParent =
        parentId && latestFoldersRef.current.some((f) => f.id === parentId) ? parentId : null;
      const created = createFolder(clean, validParent);
      setFolders((prev) => [
        ...prev.map((f) => (f.id === validParent ? { ...f, collapsed: false } : f)),
        created,
      ]);
      return created;
    },
    [readOnly],
  );

  const renameWorkspaceFolder = useCallback(
    (id: string, name: string) => {
      if (readOnly) return;
      const clean = name.trim();
      if (!clean) return;
      setFolders((prev) => prev.map((f) => (f.id === id ? { ...f, name: clean } : f)));
    },
    [readOnly],
  );

  const updateWorkspaceFolderIcon = useCallback(
    (id: string, icon: string) => {
      if (readOnly) return;
      const clean = icon.trim();
      setFolders((prev) =>
        prev.map((f) => (f.id === id ? { ...f, icon: clean || undefined } : f)),
      );
    },
    [readOnly],
  );

  const toggleWorkspaceFolderCollapse = useCallback(
    (id: string) => {
      if (readOnly) return;
      setFolders((prev) =>
        prev.map((f) => (f.id === id ? { ...f, collapsed: !f.collapsed } : f)),
      );
    },
    [readOnly],
  );

  const moveWorkspaceFolder = useCallback(
    (folderId: string, targetParentId: string | null) => {
      if (readOnly) return;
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
    },
    [readOnly],
  );

  const deleteWorkspaceFolder = useCallback(
    (id: string) => {
      if (readOnly) return;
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
    },
    [readOnly],
  );

  const archiveNotesBatch = useCallback(
    (ids: string[]): string[] => {
      if (readOnly || ids.length === 0) return [];
      const currentNotes = latestNotesRef.current;
      const toArchive = new Set<string>(ids);
      for (const id of ids) {
        for (const descId of getDescendantIds(currentNotes, id)) {
          toArchive.add(descId);
        }
      }
      const archivedIds = currentNotes
        .filter((n) => toArchive.has(n.id) && !n.trashedAt)
        .map((n) => n.id);
      if (archivedIds.length === 0) return [];

      const now = Date.now();
      setNotes((prev) =>
        prev.map((n) =>
          toArchive.has(n.id) && !n.trashedAt
            ? { ...n, archived: true, updatedAt: Math.max(now, n.updatedAt + 1) }
            : n,
        ),
      );

      if (activeNoteId && toArchive.has(activeNoteId)) {
        const curFolders = latestFoldersRef.current;
        const curCats = latestCategoriesRef.current;
        const archFolders = getArchivedFolderIdSet(curFolders);
        const remainingActive = sortNotes(
          currentNotes.filter(
            (n) =>
              !n.trashedAt &&
              !toArchive.has(n.id) &&
              !isNoteEffectivelyArchived(n, curFolders, curCats, archFolders),
          ),
        );
        setActiveNoteId(remainingActive[0]?.id ?? null);
      }

      return archivedIds;
    },
    [activeNoteId, readOnly],
  );

  const archiveNote = useCallback(
    (id: string): string[] => {
      return archiveNotesBatch([id]);
    },
    [archiveNotesBatch],
  );

  const unarchiveNote = useCallback(
    (id: string) => {
      if (readOnly) return;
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

      const now = Date.now();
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
              updatedAt: Math.max(now, n.updatedAt + 1),
            };
          }
          return {
            ...n,
            archived: false,
            folderId: detachFolder ? null : n.folderId,
            categoryId: detachFolder ? null : n.categoryId,
            updatedAt: Math.max(now, n.updatedAt + 1),
          };
        }),
      );

      setActiveNoteId(id);
    },
    [readOnly],
  );

  const archiveWorkspaceFolder = useCallback(
    (id: string) => {
      if (readOnly) return;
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
                !n.trashedAt &&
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
    [activeNoteId, readOnly],
  );

  const unarchiveWorkspaceFolder = useCallback(
    (id: string) => {
      if (readOnly) return;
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
    },
    [readOnly],
  );

  const createWorkspaceCategory = useCallback(
    (name: string, folderId: string | null = null): WorkspaceCategory | null => {
      if (readOnly) return null;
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
    [readOnly],
  );

  const renameWorkspaceCategory = useCallback(
    (id: string, name: string) => {
      if (readOnly) return;
      const clean = name.trim();
      if (!clean) return;
      setCategories((prev) => prev.map((c) => (c.id === id ? { ...c, name: clean } : c)));
    },
    [readOnly],
  );

  const toggleWorkspaceCategoryCollapse = useCallback(
    (id: string) => {
      if (readOnly) return;
      setCategories((prev) =>
        prev.map((c) => (c.id === id ? { ...c, collapsed: !c.collapsed } : c)),
      );
    },
    [readOnly],
  );

  const moveWorkspaceCategory = useCallback(
    (categoryId: string, targetFolderId: string | null) => {
      if (readOnly) return;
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
      const now = Date.now();
      setNotes((prev) =>
        prev.map((n) =>
          n.categoryId === categoryId
            ? { ...n, folderId: validTarget, updatedAt: Math.max(now, n.updatedAt + 1) }
            : n,
        ),
      );
    },
    [readOnly],
  );

  const deleteWorkspaceCategory = useCallback(
    (id: string) => {
      if (readOnly) return;
      const target = latestCategoriesRef.current.find((c) => c.id === id);
      if (!target) return;
      const inheritedFolderId = target.folderId ?? null;
      setCategories((prev) => prev.filter((c) => c.id !== id));
      const now = Date.now();
      setNotes((prev) =>
        prev.map((n) =>
          n.categoryId === id
            ? {
                ...n,
                categoryId: null,
                folderId: inheritedFolderId,
                updatedAt: Math.max(now, n.updatedAt + 1),
              }
            : n,
        ),
      );
    },
    [readOnly],
  );

  const moveNoteToContainer = useCallback(
    (noteId: string, folderId: string | null, categoryId: string | null) => {
      if (readOnly) return;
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

      const now = Date.now();
      setNotes((prev) =>
        prev.map((n) => {
          if (n.id === noteId) {
            return {
              ...n,
              parentId: null,
              folderId: validFolderId,
              categoryId: validCatId,
              updatedAt: Math.max(now, n.updatedAt + 1),
            };
          }
          if (descendantIds.has(n.id)) {
            return {
              ...n,
              folderId: validFolderId,
              categoryId: validCatId,
              updatedAt: Math.max(now, n.updatedAt + 1),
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
    [readOnly],
  );

  const moveNotesBatchToContainer = useCallback(
    (noteIds: string[], folderId: string | null, categoryId: string | null) => {
      if (readOnly || noteIds.length === 0) return;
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

      // Dated like any other change: between two devices the newest one stays, and a move that
      // kept the old date lost to it.
      const now = Date.now();
      setNotes((prev) =>
        prev.map((n) => {
          if (!syncSet.has(n.id)) return n;
          const keepParent = !idSet.has(n.id) || Boolean(n.parentId && idSet.has(n.parentId));
          return {
            ...n,
            parentId: keepParent ? n.parentId : null,
            folderId: validFolderId,
            categoryId: validCatId,
            updatedAt: Math.max(now, n.updatedAt + 1),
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
    [readOnly],
  );

  /** Puts pages back where they were, under the same pages too. */
  const restoreNotePlaces = useCallback(
    (places: readonly NotePlace[]) => {
      if (readOnly || places.length === 0) return;
      // A folder or a category deleted since then cannot take them back: they end up loose instead.
      const folderIds = new Set(latestFoldersRef.current.map((f) => f.id));
      const categoryIds = new Set(latestCategoriesRef.current.map((c) => c.id));
      const byId = new Map(
        places.map((place) => [
          place.id,
          {
            ...place,
            folderId: place.folderId && folderIds.has(place.folderId) ? place.folderId : null,
            categoryId: place.categoryId && categoryIds.has(place.categoryId) ? place.categoryId : null,
          },
        ]),
      );
      const now = Date.now();
      setNotes((prev) =>
        prev.map((n) => {
          const place = byId.get(n.id);
          return place ? { ...n, ...place, updatedAt: Math.max(now, n.updatedAt + 1) } : n;
        }),
      );
    },
    [readOnly],
  );

  return {
    notes: sortedNotes,
    activeNotes,
    activeCategories,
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
    flushSave: flushSaveSync,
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
    importNote,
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
  };
}
