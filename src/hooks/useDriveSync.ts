import { useCallback, useEffect, useRef, useState } from 'react';
import {
  checkDriveAuthReady,
  DriveAuthError,
  ensureDriveAccessToken,
  hasValidDriveToken,
  loadDriveState,
  signInWithGoogle,
  syncWithDrive,
  type SyncAdapter,
  type SyncResult,
} from '../lib/driveSync';
import { logDiagnostic } from '../lib/diagnostics';
import type { StuckFile } from '../lib/driveFiles';
import { STUDY_UPDATED_EVENT, type StudyUpdateSource } from '../lib/studySystem';
import type { Note, WorkspaceCategory, WorkspaceFolder } from '../types/note';

export type DrivePhase = 'off' | 'idle' | 'syncing' | 'error' | 'needs-auth';

export interface DriveStatus {
  phase: DrivePhase;
  lastSyncAt?: number;
  lastError?: string;
  lastResult?: SyncResult;
  accountEmail?: string;
  backendAvailable?: boolean;
  /** Local edits not yet on Drive (set by an edit, cleared by a sync that sent it). */
  pending?: boolean;
  /** The files that the last sync could not send or bring. */
  stuck: StuckFile[];
}

const ACTIVE_POLL_MS = 10_000;
const IDLE_POLL_MS = 35_000;
const EDIT_DEBOUNCE_MS = 1_500;
const MAX_EDIT_WAIT_MS = 6_000;
const FOCUS_SYNC_COOLDOWN_MS = 2_000;

const stuckFiles = () => Object.values(loadDriveState().stuck ?? {});

function initialStatus(): DriveStatus {
  const s = loadDriveState();
  if (!s.enabled) return { phase: 'off', stuck: [] };
  const likelyReady = hasValidDriveToken() || s.authMode === 'backend' || s.authMode === 'android';
  return {
    phase: likelyReady ? 'idle' : 'needs-auth',
    lastSyncAt: s.lastSyncAt,
    lastError: s.lastError,
    accountEmail: s.accountEmail,
    stuck: stuckFiles(),
  };
}

/**
 * Keeps notes, folders, categories, study progress and media in near-real-time sync with Google Drive:
 * - Fast local push (~1.5s after edits, max 6s during continuous typing, flush on tab hide/close).
 * - Lightweight incremental pull via Drive Changes API every 10s while focused (35s unfocused),
 *   plus immediate sync on window focus, tab visibility and network reconnect.
 * - Automatic silent token renewal via local backend refresh_token when available.
 */
export function useDriveSync(
  adapter: SyncAdapter,
  notes: Note[],
  folders: WorkspaceFolder[],
  categories: WorkspaceCategory[],
  readOnly: boolean,
  mediaOnly = false,
  notesSynced = true,
) {
  const [status, setStatus] = useState<DriveStatus>(initialStatus);
  const adapterRef = useRef(adapter);
  adapterRef.current = adapter;
  const mediaOnlyRef = useRef(mediaOnly);
  mediaOnlyRef.current = mediaOnly;
  const notesSyncedRef = useRef(notesSynced);
  notesSyncedRef.current = notesSynced;
  const statusRef = useRef(status);
  statusRef.current = status;

  const dirtyRef = useRef(false);
  const suppressNextLocalEffectRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const maxWaitTimerRef = useRef<number | null>(null);
  const lastSyncStartedAtRef = useRef(0);

  const clearEditTimers = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (maxWaitTimerRef.current !== null) {
      window.clearTimeout(maxWaitTimerRef.current);
      maxWaitTimerRef.current = null;
    }
  }, []);

  const wrappedAdapterRef = useRef<SyncAdapter>({
    getSnapshot: () => adapterRef.current.getSnapshot(),
    apply: async (changes) => {
      suppressNextLocalEffectRef.current = true;
      try {
        await adapterRef.current.apply(changes);
      } catch (error) {
        suppressNextLocalEffectRef.current = false;
        throw error;
      }
    },
    keepConflictCopy: (note, meta) => adapterRef.current.keepConflictCopy(note, meta),
    savedMark: () => adapterRef.current.savedMark?.() ?? { notes: 0, workspace: 0 },
    normalize: (raw) => adapterRef.current.normalize(raw),
    normalizeStructure: (raw) => adapterRef.current.normalizeStructure(raw),
  });

  const run = useCallback(
    async (opts: { interactive?: boolean; forceFull?: boolean } = {}): Promise<boolean> => {
      if (readOnly) return false;
      const state = loadDriveState();
      if (!state.enabled) {
        setStatus((s) => ({ phase: 'off', backendAvailable: s.backendAvailable, stuck: [] }));
        return false;
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setStatus((s) => ({
          ...s,
          phase: 'error',
          lastError: 'Sem internet: sincroniza assim que a conexão voltar.',
        }));
        return false;
      }

      try {
        await ensureDriveAccessToken();
      } catch (authErr) {
        if (!(authErr instanceof DriveAuthError)) {
          const message = authErr instanceof Error ? authErr.message : 'Falha temporária na sessão do Google.';
          logDiagnostic('warn', 'auth', message);
          setStatus((s) => ({ ...s, phase: 'error', lastError: message }));
          return false;
        }
        if (!opts.interactive) {
          logDiagnostic('warn', 'auth', `Precisa reconectar: ${authErr.message}`);
          setStatus((s) => ({ ...s, phase: 'needs-auth', lastError: authErr.message }));
          return false;
        }
        try {
          await signInWithGoogle();
          setStatus((s) => ({ ...s, accountEmail: loadDriveState().accountEmail }));
        } catch (err) {
          logDiagnostic('error', 'auth', `Login com o Google falhou: ${err instanceof Error ? err.message : String(err)}`);
          setStatus((s) => ({
            ...s,
            phase: 'needs-auth',
            lastError: err instanceof Error ? err.message : String(err),
          }));
          return false;
        }
      }

      clearEditTimers();
      dirtyRef.current = false;
      lastSyncStartedAtRef.current = Date.now();
      setStatus((s) => ({ ...s, phase: 'syncing' }));

      try {
        const result = await syncWithDrive(wrappedAdapterRef.current, {
          forceFull: opts.forceFull,
          mediaOnly: mediaOnlyRef.current,
          notesSynced: notesSyncedRef.current,
        });
        // Only syncs that moved something: a quiet poll every 10s would bury the rest.
        if (result.uploaded || result.downloaded || result.deletedLocal || result.deletedRemote || result.conflicts) {
          logDiagnostic(
            result.conflicts ? 'warn' : 'info',
            'sync',
            `Sync: ${result.uploaded} enviadas, ${result.downloaded} recebidas, ` +
              `${result.deletedLocal + result.deletedRemote} removidas, ${result.conflicts} conflitos`,
          );
        }
        const latestState = loadDriveState();
        setStatus((s) => ({
          phase: 'idle',
          lastSyncAt: latestState.lastSyncAt ?? Date.now(),
          lastResult: result,
          accountEmail: latestState.accountEmail ?? s.accountEmail,
          backendAvailable: s.backendAvailable,
          // Edits made while this sync ran still wait for the next one.
          pending: dirtyRef.current,
          stuck: stuckFiles(),
        }));
        return true;
      } catch (err) {
        // What this sync was sending did not land: push it again with the next edit or pause.
        if (statusRef.current.pending) dirtyRef.current = true;
        const message = err instanceof Error ? err.message : 'Falha ao sincronizar.';
        logDiagnostic(err instanceof DriveAuthError ? 'warn' : 'error', 'sync', message);
        setStatus((s) => ({
          ...s,
          phase: err instanceof DriveAuthError ? 'needs-auth' : 'error',
          lastError: message,
          stuck: stuckFiles(),
        }));
        return false;
      }
    },
    [readOnly, clearEditTimers],
  );

  const bootstrapAuthAndSync = useCallback(async () => {
    if (readOnly) return;
    const state = loadDriveState();
    const info = await checkDriveAuthReady();
    if (!state.enabled) {
      setStatus({ phase: 'off', backendAvailable: info.backendAvailable, stuck: [] });
      return;
    }
    setStatus((s) => ({
      ...s,
      phase: info.ready ? (s.phase === 'syncing' ? 'syncing' : 'idle') : 'needs-auth',
      accountEmail: info.accountEmail ?? state.accountEmail ?? s.accountEmail,
      backendAvailable: info.backendAvailable,
    }));
    if (info.ready) {
      void run();
    }
  }, [readOnly, run]);

  const refresh = useCallback(() => {
    setStatus((s) => ({ ...initialStatus(), backendAvailable: s.backendAvailable }));
    void bootstrapAuthAndSync();
  }, [bootstrapAuthAndSync]);

  // Initial auth probe on mount (silently restores backend refresh_token session).
  useEffect(() => {
    void bootstrapAuthAndSync();
  }, [bootstrapAuthAndSync]);

  // Adaptive incremental poll + focus + visibility + pagehide flush + online reconnect.
  const enabled = status.phase !== 'off';
  useEffect(() => {
    if (!enabled || readOnly) return;

    let pollTimer: number | null = null;
    let disposed = false;

    const scheduleNextPoll = () => {
      if (disposed) return;
      if (pollTimer !== null) {
        window.clearTimeout(pollTimer);
        pollTimer = null;
      }
      if (document.visibilityState === 'hidden') return;
      const delay = document.hasFocus() ? ACTIVE_POLL_MS : IDLE_POLL_MS;
      pollTimer = window.setTimeout(() => {
        if (disposed) return;
        if (document.visibilityState === 'visible' && statusRef.current.phase !== 'needs-auth') {
          void run().finally(() => scheduleNextPoll());
        } else {
          scheduleNextPoll();
        }
      }, delay);
    };

    scheduleNextPoll();

    const triggerImmediateSync = () => {
      if (statusRef.current.phase === 'needs-auth') return;
      if (Date.now() - lastSyncStartedAtRef.current < FOCUS_SYNC_COOLDOWN_MS) {
        scheduleNextPoll();
        return;
      }
      void run().finally(() => scheduleNextPoll());
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerImmediateSync();
      } else {
        if (pollTimer !== null) {
          window.clearTimeout(pollTimer);
          pollTimer = null;
        }
        if (dirtyRef.current && statusRef.current.phase !== 'needs-auth') {
          void run();
        }
      }
    };

    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        triggerImmediateSync();
      }
    };

    const onBlur = () => {
      scheduleNextPoll();
    };

    const onOnline = () => {
      void run().finally(() => scheduleNextPoll());
    };

    const onPageHide = () => {
      if (dirtyRef.current && statusRef.current.phase !== 'needs-auth') {
        void run();
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);
    window.addEventListener('online', onOnline);
    window.addEventListener('pagehide', onPageHide);

    return () => {
      disposed = true;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [enabled, readOnly, run]);

  // Fast push after local edits (debounced 1.5s, max wait 6s).
  const schedulePush = useCallback(() => {
    if (!enabled || readOnly || statusRef.current.phase === 'needs-auth') return;

    dirtyRef.current = true;
    if (!statusRef.current.pending) setStatus((s) => (s.pending ? s : { ...s, pending: true }));

    const flush = () => {
      clearEditTimers();
      void run();
    };

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(flush, EDIT_DEBOUNCE_MS);

    if (maxWaitTimerRef.current === null) {
      maxWaitTimerRef.current = window.setTimeout(flush, MAX_EDIT_WAIT_MS);
    }
  }, [enabled, readOnly, run, clearEditTimers]);

  // Notes, folders or categories changed.
  const firstRenderRef = useRef(true);
  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    if (suppressNextLocalEffectRef.current) {
      suppressNextLocalEffectRef.current = false;
      return;
    }
    schedulePush();
  }, [notes, folders, categories, schedulePush]);

  // Study progress changed here (a card graded, a session logged, the goal edited).
  useEffect(() => {
    const onStudy = (e: Event) => {
      const source = (e as CustomEvent<{ source?: StudyUpdateSource }>).detail?.source ?? 'data';
      if (source === 'data') schedulePush();
    };
    window.addEventListener(STUDY_UPDATED_EVENT, onStudy);
    return () => window.removeEventListener(STUDY_UPDATED_EVENT, onStudy);
  }, [schedulePush]);

  useEffect(() => () => clearEditTimers(), [clearEditTimers]);

  return { status, syncNow: run, refresh };
}
