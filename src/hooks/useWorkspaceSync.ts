import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDriveSync, type DrivePhase, type DriveStatus } from './useDriveSync';
import { useSupabaseSync, type SupabaseStatus } from './useSupabaseSync';
import type { SyncAdapter } from '../lib/driveSync';
import { getSafeActivityNoteLabel, recordActivity } from '../lib/activityLog';
import {
  getSavedMirrorDirectory,
  isManagedDesktopServerSession,
  syncWorkspaceToDirectory,
} from '../lib/desktopSync';
import { drainQuickCaptures, hasVaultFailure, whenWritesSettled } from '../lib/persistence';
import {
  formatRelativeTime,
  normalizeNote,
  normalizeWorkspaceStructure,
} from '../lib/storage';
import {
  VERSION_CONFLICTS_EVENT,
  deleteVersionSnapshot,
  listPendingDriveConflicts,
  saveNoteVersionSnapshot,
  type DecodedVersionSnapshot,
} from '../lib/versionHistory';
import type {
  Note,
  PageType,
  UserPrefs,
  WorkspaceCategory,
  WorkspaceFolder,
  WorkspaceStructure,
} from '../types/note';

interface UseWorkspaceSyncOptions {
  readOnly: boolean;
  notes: Note[];
  folders: WorkspaceFolder[];
  categories: WorkspaceCategory[];
  prefs: UserPrefs;
  unlockedIds: Set<string>;
  getBackupSnapshot: () => Promise<{ notes: Note[]; structure: WorkspaceStructure }>;
  applyRemoteChanges: SyncAdapter['apply'];
  savedMark: NonNullable<SyncAdapter['savedMark']>;
  createNewNote: (
    opts?: {
      pageType?: PageType;
      title?: string;
      icon?: string;
      content?: string;
      folderId?: string | null;
      categoryId?: string | null;
    },
    id?: string,
  ) => Note | null;
  updateNote: (id: string, patch: Partial<Note>) => void;
  pushFallbackHistorySnap: (target: { id: string; title: string; content: string }) => void;
  showFeedback: (message: string, durationMs?: number) => void;
}

export interface ConflictToastState {
  count: number;
  noteId: string | null;
  message: string;
}

export interface UseWorkspaceSyncResult {
  vaultFailed: boolean;
  mirrorWarning: string;
  lastSyncedAt: number | null;
  lastSyncCount: number | null;
  refreshMirrorConnection: () => Promise<void>;
  handleSyncDirectoryNow: () => Promise<{
    ok: boolean;
    writtenCount: number;
    preserved?: boolean;
    syncedAt?: number;
    error?: string;
  }>;
  driveStatus: DriveStatus;
  driveSyncNow: (opts?: { interactive?: boolean; forceFull?: boolean }) => Promise<boolean>;
  refreshDrive: () => void;
  supabaseStatus: SupabaseStatus;
  supabaseSyncNow: () => Promise<boolean>;
  refreshSupabase: () => void;
  cloudPhase: DrivePhase;
  cloudPending: boolean;
  driveCloudTitle: string;
  pendingDriveConflicts: DecodedVersionSnapshot[];
  conflictModalOpen: boolean;
  conflictModalNoteId: string | null;
  openConflictResolver: (noteId?: string) => void;
  closeConflictResolver: () => void;
  conflictToast: ConflictToastState | null;
  dismissConflictToast: () => void;
  handleResolveDriveConflict: (resolution: {
    snapshotId: string;
    noteId: string;
    choice: 'local' | 'cloud' | 'merge';
    title: string;
    content: string;
  }) => Promise<void>;
}

/**
 * Coordinates workspace persistence and synchronization side-effects:
 * - Native vault health indicator and managed desktop heartbeat
 * - Local folder mirror auto-sync and quick-capture draining
 * - Google Drive incremental sync adapter and visual conflict resolution queue
 */
export function useWorkspaceSync({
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
}: UseWorkspaceSyncOptions): UseWorkspaceSyncResult {
  const [mirrorConnected, setMirrorConnected] = useState(false);
  const [vaultFailed, setVaultFailed] = useState(hasVaultFailure);
  const [mirrorWarning, setMirrorWarning] = useState('');
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [lastSyncCount, setLastSyncCount] = useState<number | null>(null);
  const drainingCapturesRef = useRef(false);

  const [rawConflicts, setRawConflicts] = useState<DecodedVersionSnapshot[]>([]);
  const [conflictModalOpen, setConflictModalOpen] = useState(false);
  const [conflictModalNoteId, setConflictModalNoteId] = useState<string | null>(null);
  const [conflictToast, setConflictToast] = useState<ConflictToastState | null>(null);
  const conflictToastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const refresh = () => setVaultFailed(hasVaultFailure());
    refresh();
    window.addEventListener('pore:vault-status', refresh);
    return () => window.removeEventListener('pore:vault-status', refresh);
  }, []);

  useEffect(() => {
    return () => {
      if (conflictToastTimerRef.current !== null) {
        window.clearTimeout(conflictToastTimerRef.current);
      }
    };
  }, []);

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
    setMirrorWarning(
      !res.ok
        ? 'Falha ao espelhar na pasta'
        : res.preserved
          ? 'Arquivos externos preservados'
          : '',
    );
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
          createNewNote(
            {
              pageType: 'note',
              title,
              icon: ':icon:bolt:',
              content: rawContent,
            },
            item.id,
          );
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

  const driveAdapter = useMemo<SyncAdapter>(
    () => ({
      getSnapshot: getBackupSnapshot,
      apply: applyRemoteChanges,
      keepConflictCopy: async (note, meta) => {
        const reason = meta?.isSeed ? 'pre-restore' : 'drive-conflict';
        const saved = await saveNoteVersionSnapshot(note, reason, true, {
          conflictSide: meta?.side,
          noteUpdatedAt: note.updatedAt,
        });
        if (!saved) {
          throw new Error('Conflito pendente. Não foi possível preservar as duas versões.');
        }
      },
      savedMark,
      normalize: normalizeNote,
      normalizeStructure: normalizeWorkspaceStructure,
    }),
    [getBackupSnapshot, applyRemoteChanges, savedMark],
  );

  const {
    status: supabaseStatus,
    syncNow: supabaseSyncNow,
    refresh: refreshSupabase,
  } = useSupabaseSync(driveAdapter, notes, folders, categories, readOnly);

  const supabaseActive = supabaseStatus.phase !== 'off';
  // Since the app opened, and not some day: a page still on its way would leave its files with no owner.
  const supabaseNotesSynced =
    !supabaseActive || (supabaseStatus.phase === 'idle' && Boolean(supabaseStatus.lastResult));

  const {
    status: driveStatus,
    syncNow: driveSyncNow,
    refresh: refreshDrive,
  } = useDriveSync(driveAdapter, notes, folders, categories, readOnly, supabaseActive, supabaseNotesSynced);

  const drivePhaseRef = useRef(driveStatus.phase);
  drivePhaseRef.current = driveStatus.phase;
  const lastAutoMediaSyncRef = useRef(0);

  useEffect(() => {
    const onRequestMediaSync = (evt: Event) => {
      if (readOnly || drivePhaseRef.current === 'off') return;
      const detail = (evt as CustomEvent<{ manual?: boolean; mediaIds?: string[] }>).detail;
      if (detail?.manual) {
        lastAutoMediaSyncRef.current = Date.now();
        void driveSyncNow({ interactive: true, forceFull: true });
        return;
      }
      if (drivePhaseRef.current === 'needs-auth') return;
      const now = Date.now();
      if (now - lastAutoMediaSyncRef.current < 25_000) return;
      lastAutoMediaSyncRef.current = now;
      void driveSyncNow({ forceFull: true });
    };
    window.addEventListener('pore:request-media-sync', onRequestMediaSync);
    return () => window.removeEventListener('pore:request-media-sync', onRequestMediaSync);
  }, [driveSyncNow, readOnly]);

  const refreshPendingConflicts = useCallback(async () => {
    const list = await listPendingDriveConflicts();
    setRawConflicts(list);
    return list;
  }, []);

  useEffect(() => {
    void refreshPendingConflicts();
  }, [refreshPendingConflicts, unlockedIds, driveStatus.lastResult, supabaseStatus.lastResult]);

  useEffect(() => {
    const onChanged = () => {
      void refreshPendingConflicts();
    };
    window.addEventListener(VERSION_CONFLICTS_EVENT, onChanged);
    return () => window.removeEventListener(VERSION_CONFLICTS_EVENT, onChanged);
  }, [refreshPendingConflicts]);

  const pendingDriveConflicts = useMemo(() => {
    const existingIds = new Set(notes.filter((n) => !n.trashedAt).map((n) => n.id));
    return rawConflicts.filter((snap) => existingIds.has(snap.noteId));
  }, [notes, rawConflicts]);

  const dismissConflictToast = useCallback(() => {
    if (conflictToastTimerRef.current !== null) {
      window.clearTimeout(conflictToastTimerRef.current);
      conflictToastTimerRef.current = null;
    }
    setConflictToast(null);
  }, []);

  // Notify with an actionable "Comparar" toast when Drive or Supabase sync detects conflicting edits.
  const lastDriveResult = driveStatus.lastResult;
  const lastSupabaseResult = supabaseStatus.lastResult;
  useEffect(() => {
    const n = (lastDriveResult?.conflicts ?? 0) + (lastSupabaseResult?.conflicts ?? 0);
    if (n <= 0) return;
    let cancelled = false;
    void refreshPendingConflicts().then((latest) => {
      if (cancelled) return;
      const firstNoteId = latest[0]?.noteId ?? null;
      const message =
        n === 1
          ? 'Uma página mudou em dois aparelhos — compare as versões lado a lado.'
          : `${n} páginas mudaram em dois aparelhos — compare as versões lado a lado.`;
      if (conflictToastTimerRef.current !== null) {
        window.clearTimeout(conflictToastTimerRef.current);
      }
      setConflictToast({ count: n, noteId: firstNoteId, message });
      conflictToastTimerRef.current = window.setTimeout(() => {
        setConflictToast(null);
        conflictToastTimerRef.current = null;
      }, 10_000);
    });
    return () => {
      cancelled = true;
    };
  }, [lastDriveResult, lastSupabaseResult, refreshPendingConflicts]);

  const openConflictResolver = useCallback(
    (noteId?: string) => {
      dismissConflictToast();
      setConflictModalNoteId(noteId ?? null);
      setConflictModalOpen(true);
    },
    [dismissConflictToast],
  );

  const closeConflictResolver = useCallback(() => {
    setConflictModalOpen(false);
    setConflictModalNoteId(null);
  }, []);

  const handleResolveDriveConflict = useCallback(
    async (resolution: {
      snapshotId: string;
      noteId: string;
      choice: 'local' | 'cloud' | 'merge';
      title: string;
      content: string;
    }) => {
      const target = notes.find((n) => n.id === resolution.noteId);
      if (readOnly || !target) return;
      const changed = target.title !== resolution.title || target.content !== resolution.content;
      // The version not chosen is deleted below: never while the page cannot take the chosen one.
      if (changed && target.lockedEdit) {
        throw new Error(
          'A edição desta página está travada. Destrave e escolha de novo: as duas versões continuam guardadas.',
        );
      }
      if (changed) {
        pushFallbackHistorySnap(target);
        updateNote(target.id, {
          title: resolution.title,
          content: resolution.content,
        });
        // Wait for debounced save (~150ms) and in-flight IndexedDB writes before removing the backup copy.
        await new Promise<void>((resolve) => window.setTimeout(resolve, 220));
        await whenWritesSettled();
      }
      recordActivity({
        category: 'note',
        action:
          resolution.choice === 'merge'
            ? 'Conflito da nuvem resolvido (mesclado)'
            : resolution.choice === 'local'
              ? 'Conflito da nuvem resolvido (versão local mantida)'
              : 'Conflito da nuvem resolvido (versão da nuvem mantida)',
        noteId: target.id,
        noteTitle: getSafeActivityNoteLabel(target, unlockedIds),
      });
      await deleteVersionSnapshot(resolution.snapshotId);
      const remaining = await refreshPendingConflicts();
      const validIds = new Set(notes.filter((n) => !n.trashedAt).map((n) => n.id));
      const stillOpen = remaining.filter((item) => validIds.has(item.noteId));
      if (stillOpen.length === 0) {
        setConflictModalOpen(false);
        setConflictModalNoteId(null);
      }
      showFeedback(
        resolution.choice === 'merge'
          ? 'Conflito resolvido — versão mesclada salva'
          : resolution.choice === 'local'
            ? 'Conflito resolvido — versão deste aparelho mantida'
            : 'Conflito resolvido — versão da nuvem mantida',
      );
    },
    [
      notes,
      pushFallbackHistorySnap,
      readOnly,
      refreshPendingConflicts,
      showFeedback,
      unlockedIds,
      updateNote,
    ],
  );

  const cloudPhase = useMemo<DrivePhase>(() => {
    const phases = [supabaseStatus.phase, driveStatus.phase];
    if (phases.includes('syncing')) return 'syncing';
    if (phases.includes('needs-auth')) return 'needs-auth';
    if (phases.includes('error')) return 'error';
    if (phases.includes('idle')) return 'idle';
    return 'off';
  }, [supabaseStatus.phase, driveStatus.phase]);

  const cloudPending = Boolean(
    supabaseStatus.pending ||
      driveStatus.pending ||
      pendingDriveConflicts.length > 0 ||
      driveStatus.stuck.length > 0 ||
      supabaseStatus.refused?.length,
  );

  const driveCloudTitle = useMemo(() => {
    const segments: string[] = [];

    if (supabaseStatus.phase !== 'off') {
      const sbText =
        supabaseStatus.phase === 'syncing'
          ? 'Supabase (textos): sincronizando…'
          : supabaseStatus.phase === 'needs-auth'
            ? 'Supabase (textos): entre de novo para continuar'
            : supabaseStatus.phase === 'error'
              ? `Supabase (textos): ${supabaseStatus.lastError ?? 'erro'}`
              : supabaseStatus.pending
                ? 'Supabase (textos): alterações aguardando envio'
                : supabaseStatus.lastSyncAt
                  ? `Supabase (textos): sincronizado ${formatRelativeTime(supabaseStatus.lastSyncAt)}`
                  : 'Supabase (textos)';
      segments.push(sbText);
    }

    if (driveStatus.phase !== 'off' || supabaseStatus.phase === 'off') {
      const label = supabaseActive ? 'Google Drive (mídias)' : 'Google Drive';
      const driveText =
        driveStatus.phase === 'syncing'
          ? `Sincronizando com o ${label}…`
          : driveStatus.phase === 'needs-auth'
            ? `${label}: entre de novo para continuar`
            : driveStatus.phase === 'error'
              ? `${label}: ${driveStatus.lastError ?? 'erro'}`
              : driveStatus.pending
                ? `${label}: alterações aguardando envio`
                : driveStatus.lastSyncAt
                  ? `${label}: sincronizado ${formatRelativeTime(driveStatus.lastSyncAt)}`
                  : label;
      segments.push(driveText);
    }

    const conflicts = pendingDriveConflicts.length;
    const files = driveStatus.stuck.length;
    const refused = supabaseStatus.refused?.length ?? 0;
    if (conflicts) {
      segments.push(`${conflicts} ${conflicts === 1 ? 'conflito pendente' : 'conflitos pendentes'}`);
    }
    if (refused) {
      segments.push(`${refused} ${refused === 1 ? 'página não subiu' : 'páginas não subiram'}`);
    }
    if (files) {
      segments.push(`${files} ${files === 1 ? 'arquivo esperando' : 'arquivos esperando'}`);
    }
    return segments.join(' · ');
  }, [driveStatus, supabaseStatus, supabaseActive, pendingDriveConflicts.length]);

  return {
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
  };
}
