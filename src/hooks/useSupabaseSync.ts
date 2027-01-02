import { useCallback, useEffect, useRef, useState } from 'react';
import { logDiagnostic } from '../lib/diagnostics';
import type { SyncAdapter, SyncResult } from '../lib/driveSync';
import { STUDY_UPDATED_EVENT, type StudyUpdateSource } from '../lib/studySystem';
import {
  ensureSupabaseSession,
  loadSupabaseConfig,
  loadSupabaseSession,
  loadSupabaseState,
  subscribeSupabaseRealtime,
  SupabaseAuthError,
  SupabaseConfigError,
  syncWithSupabase,
  type RealtimeSubscription,
  type RefusedPage,
} from '../lib/supabaseSync';
import type { Note, WorkspaceCategory, WorkspaceFolder } from '../types/note';

export type SupabasePhase = 'off' | 'idle' | 'syncing' | 'error' | 'needs-auth';

export interface SupabaseStatus {
  phase: SupabasePhase;
  lastSyncAt?: number;
  lastError?: string;
  lastResult?: SyncResult;
  accountEmail?: string;
  realtimeConnected: boolean;
  /** What the cloud did not take: this device has the only copy of it as it is now. */
  refused?: RefusedPage[];
  /** Local edits not yet sent to Supabase. */
  pending?: boolean;
}

const ACTIVE_POLL_MS = 25_000;
const IDLE_POLL_MS = 60_000;
/** With the live connection open, asking is only for what it may have missed. */
const LIVE_POLL_MS = 5 * 60_000;
const EDIT_DEBOUNCE_MS = 1_200;
const MAX_EDIT_WAIT_MS = 5_000;
const REALTIME_PULL_DEBOUNCE_MS = 450;
const FOCUS_SYNC_COOLDOWN_MS = 2_000;

function initialStatus(): SupabaseStatus {
  const s = loadSupabaseState();
  const cfg = loadSupabaseConfig();
  if (!s.enabled || !cfg) {
    return { phase: 'off', realtimeConnected: false };
  }
  const hasSession = Boolean(loadSupabaseSession());
  return {
    phase: hasSession ? 'idle' : 'needs-auth',
    lastSyncAt: s.lastSyncAt,
    lastError: s.lastError,
    accountEmail: s.accountEmail,
    refused: Object.values(s.refused ?? {}),
    realtimeConnected: false,
  };
}

/**
 * Keeps text pages, folders, categories and study progress in real-time sync with Supabase:
 * - Debounced push (~1.2s after edits, max 5s wait, flush on tab close).
 * - Supabase Realtime WebSocket subscription for instant remote updates, plus light
 *   periodic fallback polling and focus/visibility/online pull.
 * - Never touches binary media (images/PDFs/EPUBs/audio stay in IndexedDB & Google Drive).
 */
export function useSupabaseSync(
  adapter: SyncAdapter,
  notes: Note[],
  folders: WorkspaceFolder[],
  categories: WorkspaceCategory[],
  readOnly: boolean,
) {
  const [status, setStatus] = useState<SupabaseStatus>(initialStatus);
  const adapterRef = useRef(adapter);
  adapterRef.current = adapter;
  const statusRef = useRef(status);
  statusRef.current = status;

  const dirtyRef = useRef(false);
  const suppressNextLocalEffectRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const maxWaitTimerRef = useRef<number | null>(null);
  const realtimePullTimerRef = useRef<number | null>(null);
  const lastSyncStartedAtRef = useRef(0);
  const realtimeSubRef = useRef<RealtimeSubscription | null>(null);
  const [sessionEpoch, setSessionEpoch] = useState(0);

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
      } catch (err) {
        suppressNextLocalEffectRef.current = false;
        throw err;
      }
    },
    keepConflictCopy: (note, meta) => adapterRef.current.keepConflictCopy(note, meta),
    savedMark: () => adapterRef.current.savedMark?.() ?? { notes: 0, workspace: 0 },
    normalize: (raw) => adapterRef.current.normalize(raw),
    normalizeStructure: (raw) => adapterRef.current.normalizeStructure(raw),
  });

  const run = useCallback(async (): Promise<boolean> => {
    if (readOnly) return false;
    const state = loadSupabaseState();
    const cfg = loadSupabaseConfig();
    if (!state.enabled || !cfg) {
      setStatus({ phase: 'off', realtimeConnected: false });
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

    clearEditTimers();
    dirtyRef.current = false;
    lastSyncStartedAtRef.current = Date.now();
    setStatus((s) => ({ ...s, phase: 'syncing' }));

    try {
      const { session } = await ensureSupabaseSession();
      realtimeSubRef.current?.updateToken(session.accessToken);

      const result = await syncWithSupabase(wrappedAdapterRef.current);
      if (
        result.uploaded ||
        result.downloaded ||
        result.deletedLocal ||
        result.deletedRemote ||
        result.conflicts
      ) {
        logDiagnostic(
          result.conflicts ? 'warn' : 'info',
          'sync',
          `Supabase (textos): ${result.uploaded} enviadas, ${result.downloaded} recebidas, ` +
            `${result.deletedLocal + result.deletedRemote} removidas, ${result.conflicts} conflitos`,
        );
      }

      const latest = loadSupabaseState();
      setStatus((s) => ({
        ...s,
        phase: 'idle',
        lastSyncAt: latest.lastSyncAt ?? Date.now(),
        lastError: undefined,
        lastResult: result,
        refused: Object.values(latest.refused ?? {}),
        accountEmail: latest.accountEmail ?? session.email ?? s.accountEmail,
        pending: dirtyRef.current,
      }));
      return true;
    } catch (err) {
      if (statusRef.current.pending) dirtyRef.current = true;
      const isAuth = err instanceof SupabaseAuthError || err instanceof SupabaseConfigError;
      const message = err instanceof Error ? err.message : 'Falha ao sincronizar com o Supabase.';
      logDiagnostic(isAuth ? 'warn' : 'error', 'sync', `Supabase: ${message}`);
      setStatus((s) => ({
        ...s,
        phase: isAuth ? 'needs-auth' : 'error',
        lastError: message,
      }));
      return false;
    }
  }, [readOnly, clearEditTimers]);

  const refresh = useCallback(() => {
    setStatus(initialStatus());
    setSessionEpoch((e) => e + 1);
    const st = loadSupabaseState();
    if (st.enabled && loadSupabaseConfig() && loadSupabaseSession()) {
      void run();
    }
  }, [run]);

  // Initial pull on mount when already connected
  useEffect(() => {
    if (readOnly) return;
    if (loadSupabaseState().enabled && loadSupabaseConfig() && loadSupabaseSession()) {
      void run();
    }
  }, [readOnly, run]);

  const enabled = status.phase !== 'off';
  const needsAuth = status.phase === 'needs-auth';

  // Realtime WebSocket subscription for instant cross-device text sync
  useEffect(() => {
    if (!enabled || readOnly || needsAuth) {
      realtimeSubRef.current?.close();
      realtimeSubRef.current = null;
      return;
    }
    const cfg = loadSupabaseConfig();
    const session = loadSupabaseSession();
    if (!cfg || !session) return;

    const sub = subscribeSupabaseRealtime(
      cfg,
      session,
      () => {
        if (realtimePullTimerRef.current !== null) {
          window.clearTimeout(realtimePullTimerRef.current);
        }
        realtimePullTimerRef.current = window.setTimeout(() => {
          realtimePullTimerRef.current = null;
          if (statusRef.current.phase !== 'needs-auth') {
            void run();
          }
        }, REALTIME_PULL_DEBOUNCE_MS);
      },
      (connected) => {
        setStatus((s) => (s.realtimeConnected === connected ? s : { ...s, realtimeConnected: connected }));
      },
    );
    realtimeSubRef.current = sub;

    return () => {
      if (realtimePullTimerRef.current !== null) {
        window.clearTimeout(realtimePullTimerRef.current);
        realtimePullTimerRef.current = null;
      }
      sub.close();
      if (realtimeSubRef.current === sub) {
        realtimeSubRef.current = null;
      }
    };
  }, [enabled, readOnly, needsAuth, sessionEpoch, run]);

  // Light fallback poll + focus + visibility + online reconnect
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
      const delay = statusRef.current.realtimeConnected
        ? LIVE_POLL_MS
        : document.hasFocus()
          ? ACTIVE_POLL_MS
          : IDLE_POLL_MS;
      pollTimer = window.setTimeout(() => {
        if (disposed) return;
        if (document.visibilityState === 'visible' && statusRef.current.phase !== 'needs-auth') {
          void run().finally(() => scheduleNextPoll());
        } else {
          scheduleNextPoll();
        }
      }, delay);
    };

    const syncIfCooledDown = () => {
      if (statusRef.current.phase === 'needs-auth') return;
      if (Date.now() - lastSyncStartedAtRef.current < FOCUS_SYNC_COOLDOWN_MS && !dirtyRef.current) {
        return;
      }
      void run().finally(() => scheduleNextPoll());
    };

    const onFocus = () => syncIfCooledDown();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncIfCooledDown();
      } else if (dirtyRef.current && statusRef.current.phase !== 'needs-auth') {
        void run();
      }
    };
    const onPageHide = () => {
      if (dirtyRef.current && statusRef.current.phase !== 'needs-auth') {
        void run();
      }
    };
    const onOnline = () => {
      if (statusRef.current.phase !== 'needs-auth') {
        void run().finally(() => scheduleNextPoll());
      }
    };

    scheduleNextPoll();
    window.addEventListener('focus', onFocus);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      disposed = true;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [enabled, readOnly, run]);

  const schedulePush = useCallback(() => {
    dirtyRef.current = true;
    setStatus((s) => (s.pending ? s : { ...s, pending: true }));

    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      if (statusRef.current.phase !== 'needs-auth') {
        void run();
      }
    }, EDIT_DEBOUNCE_MS);

    if (maxWaitTimerRef.current === null) {
      maxWaitTimerRef.current = window.setTimeout(() => {
        maxWaitTimerRef.current = null;
        if (dirtyRef.current && statusRef.current.phase !== 'needs-auth') {
          void run();
        }
      }, MAX_EDIT_WAIT_MS);
    }
  }, [run]);

  // Debounced push on local text / structure edits
  const mountedRef = useRef(false);
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    if (!enabled || readOnly) return;
    if (suppressNextLocalEffectRef.current) {
      suppressNextLocalEffectRef.current = false;
      return;
    }
    schedulePush();
  }, [notes, folders, categories, enabled, readOnly, schedulePush]);

  // Push study progress updates (SRS flashcards & reading progress)
  useEffect(() => {
    if (!enabled || readOnly) return;
    const onStudyUpdated = (event: Event) => {
      const source = (event as CustomEvent<StudyUpdateSource | undefined>).detail;
      if (source === 'sync') return;
      schedulePush();
    };
    window.addEventListener(STUDY_UPDATED_EVENT, onStudyUpdated);
    return () => window.removeEventListener(STUDY_UPDATED_EVENT, onStudyUpdated);
  }, [enabled, readOnly, schedulePush]);

  useEffect(() => () => clearEditTimers(), [clearEditTimers]);

  return { status, syncNow: run, refresh };
}
