import { useCallback, useEffect, useRef, useState } from 'react';
import { copyIsDue, newestCopy, type CopyFile, type CopyKind } from '../lib/autoCopies';
import type { RestorableBackup } from '../lib/backupArchive';
import { copyShelf } from '../lib/copyShelf';
import { logDiagnostic } from '../lib/diagnostics';
import type { Note, UserPrefs, WorkspaceStructure } from '../types/note';

const STATE_KEY = 'pore.copies.v1';
/** The app starts, syncs and shows the page before it makes the copy of the day. */
const FIRST_MS = 30_000;
const AGAIN_MS = 10 * 60_000;
const DAY_MS = 24 * 60 * 60_000;

/** Kept on the device. */
interface CopiesState {
  on: boolean;
  /** When all that is here was last known to be in a copy. */
  okAt?: number;
  digest?: string;
  /** How many files did not fit in the last one. */
  leftOut?: number;
  /** Why the last one was not made. */
  error?: string;
}

function loadState(): CopiesState {
  try {
    const kept = JSON.parse(localStorage.getItem(STATE_KEY) ?? '{}') as Partial<CopiesState> | null;
    return { ...kept, on: kept?.on !== false, okAt: typeof kept?.okAt === 'number' ? kept.okAt : undefined };
  } catch {
    return { on: true };
  }
}

export interface AutoCopies {
  on: boolean;
  setOn: (on: boolean) => void;
  device: 'pc' | 'phone';
  /** Null until it was looked at; false where this device has no place for the copies. */
  shelf: { folder: string; copies: CopyFile[] } | false | null;
  busy: boolean;
  leftOut: number;
  error?: string;
  copyNow: () => Promise<boolean>;
  open: (copy: CopyFile) => Promise<RestorableBackup>;
}

export function useAutoCopies({ readOnly, prefs, getBackupSnapshot }: {
  readOnly: boolean;
  prefs: UserPrefs;
  getBackupSnapshot: () => Promise<{ notes: Note[]; structure: WorkspaceStructure }>;
}) {
  const [place] = useState(copyShelf);
  const [state, setState] = useState(loadState);
  const [shelf, setShelf] = useState<AutoCopies['shelf']>(place ? null : false);
  const [busy, setBusy] = useState(false);
  const latest = useRef({ state, prefs, getBackupSnapshot });
  latest.current = { state, prefs, getBackupSnapshot };
  /** One copy at a time: the next waits for it. */
  const line = useRef<Promise<unknown>>(Promise.resolve());

  const change = useCallback((patch: Partial<CopiesState>) => {
    const next = { ...latest.current.state, ...patch };
    latest.current.state = next;
    setState(next);
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(next));
    } catch {
      // Without room for it, the copy is only made once more.
    }
  }, []);

  const look = useCallback(async () => {
    const seen = place ? await place.look().catch(() => null) : null;
    setShelf(seen ?? false);
    return seen;
  }, [place]);

  /** `force` makes one even when it would be the same as the last. */
  const make = useCallback((kind: CopyKind, force: boolean) => {
    const run = async () => {
      if (!place) return false;
      const seen = await look();
      if (!seen) return false;
      if (!force && !copyIsDue(seen.copies, new Date())) {
        change({ okAt: Date.now() });
        return false;
      }
      setBusy(true);
      try {
        const { makeCopy } = await import('../lib/makeCopy');
        const { notes, structure } = await latest.current.getBackupSnapshot();
        if (!force && notes.length === 0) return false;
        const made = await makeCopy({
          shelf: place,
          copies: seen.copies,
          kind,
          notes,
          structure,
          prefs: latest.current.prefs,
          unless: !force && newestCopy(seen.copies) ? latest.current.state.digest : undefined,
        });
        if (made) setShelf({ ...seen, copies: made.copies });
        if (kind === 'copia') {
          change({ okAt: Date.now(), error: undefined, ...(made ? { digest: made.digest, leftOut: made.leftOut } : {}) });
        }
        return Boolean(made);
      } catch (error) {
        const why = error instanceof Error && error.message ? error.message : 'Não foi possível fazer a cópia';
        logDiagnostic('error', 'save', `Cópia automática: ${why}`);
        change({ error: why });
        throw error;
      } finally {
        setBusy(false);
      }
    };
    const mine = line.current.then(run, run);
    line.current = mine.catch(() => {});
    return mine;
  }, [change, look, place]);

  // The window that confirms a restore says whether what is here is kept first.
  useEffect(() => void look(), [look]);

  const { on, okAt } = state;
  useEffect(() => {
    if (!place || readOnly || !on) return;
    const daily = () => {
      const last = latest.current.state.okAt;
      const today = new Date().toDateString();
      if (document.visibilityState !== 'visible' || (last && new Date(last).toDateString() === today)) return;
      void make('copia', false).catch(() => {});
    };
    const first = window.setTimeout(daily, FIRST_MS);
    const again = window.setInterval(daily, AGAIN_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(again);
    };
  }, [make, on, place, readOnly]);

  /** What is here now, before something else takes its place. Nothing to do where there are no copies. */
  const keepBefore = useCallback(async () => {
    if (!place || !latest.current.state.on || !(await place.look().catch(() => null))) return;
    try {
      await make('antes', true);
    } catch (error) {
      const why = error instanceof Error ? error.message : '';
      throw new Error(
        `Não deu para guardar o que está aqui agora${why ? ` (${why})` : ''}, então nada foi trocado. Para restaurar assim mesmo, desligue a cópia automática.`,
      );
    }
  }, [make, place]);

  const copies: AutoCopies | null = place && {
    on,
    setOn: (next) => change({ on: next, error: undefined }),
    device: place.device,
    shelf,
    busy,
    leftOut: state.leftOut ?? 0,
    error: state.error,
    copyNow: () => make('copia', true),
    open: async (copy) => (await import('../lib/makeCopy')).openCopy(place, copy),
  };

  return {
    copies,
    keepBefore,
    /** Whether all that was here this week is in a copy. */
    covered: Boolean(place && on && okAt && Date.now() - okAt < 7 * DAY_MS),
  };
}
