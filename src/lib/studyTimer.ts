/**
 * Study timer store (Pomodoro + net-hours stopwatch).
 *
 * Time is measured from timestamps, not by counting interval ticks, so a background
 * tab (throttled timers) or a phone with the screen off still gets the right time.
 * The state lives outside React and in localStorage: every timer button shows the same
 * session, and switching pages or reloading the app doesn't lose it. A finished
 * Pomodoro is handed out exactly once by takeCompletion().
 */

export type StudyTimerMode = 'pomodoro' | 'stopwatch';

export interface StudyTimerState {
  mode: StudyTimerMode;
  durationSec: number;
  isBreak: boolean;
  running: boolean;
  /** When the current running stretch started (ms); null while paused. */
  runStartedAt: number | null;
  /** Seconds already counted before the current stretch, per mode. */
  accumulatedSec: Record<StudyTimerMode, number>;
  /** When each mode's current session first started (ms). */
  sessionStartedAt: Record<StudyTimerMode, number | null>;
  subject: string;
  subjectPinned: boolean;
  folderId: string | null;
  noteId: string | null;
}

export interface StudyTimerResult {
  mode: StudyTimerMode;
  minutes: number;
  isBreak: boolean;
  startedAt: number;
  subject: string;
  folderId: string | null;
  noteId: string | null;
}

const STORAGE_KEY = 'pore.study.timer.v1';

const DEFAULT_STATE: StudyTimerState = {
  mode: 'pomodoro',
  durationSec: 25 * 60,
  isBreak: false,
  running: false,
  runStartedAt: null,
  accumulatedSec: { pomodoro: 0, stopwatch: 0 },
  sessionStartedAt: { pomodoro: null, stopwatch: null },
  subject: 'Estudo Geral',
  subjectPinned: false,
  folderId: null,
  noteId: null,
};

function load(): StudyTimerState {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    if (!raw) return DEFAULT_STATE;
    const p = JSON.parse(raw) as Partial<StudyTimerState>;
    const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
    const mode: StudyTimerMode = p.mode === 'stopwatch' ? 'stopwatch' : 'pomodoro';
    const running = p.running === true && typeof p.runStartedAt === 'number';
    return {
      mode,
      durationSec: Math.max(60, num(p.durationSec, DEFAULT_STATE.durationSec)),
      isBreak: p.isBreak === true,
      running,
      runStartedAt: running ? (p.runStartedAt as number) : null,
      accumulatedSec: {
        pomodoro: Math.max(0, num(p.accumulatedSec?.pomodoro, 0)),
        stopwatch: Math.max(0, num(p.accumulatedSec?.stopwatch, 0)),
      },
      sessionStartedAt: {
        pomodoro: typeof p.sessionStartedAt?.pomodoro === 'number' ? p.sessionStartedAt.pomodoro : null,
        stopwatch: typeof p.sessionStartedAt?.stopwatch === 'number' ? p.sessionStartedAt.stopwatch : null,
      },
      subject: typeof p.subject === 'string' && p.subject.trim() ? p.subject : DEFAULT_STATE.subject,
      subjectPinned: p.subjectPinned === true,
      folderId: typeof p.folderId === 'string' ? p.folderId : null,
      noteId: typeof p.noteId === 'string' ? p.noteId : null,
    };
  } catch {
    return DEFAULT_STATE;
  }
}

let state: StudyTimerState = load();
const listeners = new Set<() => void>();

function commit(next: StudyTimerState): void {
  state = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota / private mode
  }
  listeners.forEach((l) => l());
}

export function subscribeStudyTimer(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getStudyTimerState(): StudyTimerState {
  return state;
}

/** Seconds counted in the current mode at `nowMs`. */
export function timerElapsedSec(s: StudyTimerState, nowMs = Date.now()): number {
  const live = s.running && s.runStartedAt != null ? Math.max(0, (nowMs - s.runStartedAt) / 1000) : 0;
  return s.accumulatedSec[s.mode] + live;
}

/** Freezes the running stretch into accumulatedSec. */
function paused(s: StudyTimerState, nowMs: number): StudyTimerState {
  if (!s.running) return s;
  return {
    ...s,
    running: false,
    runStartedAt: null,
    accumulatedSec: { ...s.accumulatedSec, [s.mode]: timerElapsedSec(s, nowMs) },
  };
}

function clearedMode(s: StudyTimerState, mode: StudyTimerMode): StudyTimerState {
  return {
    ...s,
    accumulatedSec: { ...s.accumulatedSec, [mode]: 0 },
    sessionStartedAt: { ...s.sessionStartedAt, [mode]: null },
  };
}

export function startStudyTimer(context: { folderId: string | null; noteId: string | null }, nowMs = Date.now()): void {
  if (state.running) return;
  const fresh = state.accumulatedSec[state.mode] === 0;
  commit({
    ...state,
    running: true,
    runStartedAt: nowMs,
    sessionStartedAt: {
      ...state.sessionStartedAt,
      [state.mode]: fresh || state.sessionStartedAt[state.mode] == null ? nowMs : state.sessionStartedAt[state.mode],
    },
    // The session belongs to where it started, not wherever the user is when it ends.
    ...(fresh ? { folderId: context.folderId, noteId: context.noteId } : {}),
  });
}

export function pauseStudyTimer(nowMs = Date.now()): void {
  commit(paused(state, nowMs));
}

export function resetStudyTimer(): void {
  commit(clearedMode({ ...state, running: false, runStartedAt: null }, state.mode));
}

export function setStudyTimerMode(mode: StudyTimerMode, nowMs = Date.now()): void {
  if (mode === state.mode) return;
  commit({ ...paused(state, nowMs), mode });
}

export function setStudyTimerSubject(subject: string, pinned: boolean): void {
  if (!pinned && (state.subjectPinned || state.running || state.subject === subject)) return;
  commit({ ...state, subject, subjectPinned: pinned || state.subjectPinned });
}

export function selectStudyTimerPreset(
  minutes: number,
  isBreak: boolean,
  context: { folderId: string | null; noteId: string | null },
  nowMs = Date.now(),
): void {
  commit({
    ...clearedMode({ ...state, running: false, runStartedAt: null }, 'pomodoro'),
    mode: 'pomodoro',
    durationSec: minutes * 60,
    isBreak,
  });
  startStudyTimer(context, nowMs);
}

function resultFor(s: StudyTimerState, seconds: number, nowMs: number): StudyTimerResult {
  return {
    mode: s.mode,
    minutes: Math.round(seconds / 60),
    isBreak: s.mode === 'pomodoro' && s.isBreak,
    startedAt: s.sessionStartedAt[s.mode] ?? nowMs - seconds * 1000,
    subject: s.subject.trim() || 'Estudo Geral',
    folderId: s.folderId,
    noteId: s.noteId,
  };
}

/**
 * If the running Pomodoro has reached its length, ends it and returns the finished
 * session — once: later calls (other timer buttons, a second tick) get null.
 */
export function takeStudyTimerCompletion(nowMs = Date.now()): StudyTimerResult | null {
  const s = state;
  if (s.mode !== 'pomodoro' || !s.running) return null;
  if (timerElapsedSec(s, nowMs) < s.durationSec) return null;
  const result = { ...resultFor(s, s.durationSec, nowMs), minutes: Math.max(1, Math.round(s.durationSec / 60)) };
  commit(clearedMode({ ...s, running: false, runStartedAt: null }, 'pomodoro'));
  return result;
}

/** Stops the current mode and returns what was studied so far (to save it), clearing it. */
export function takeStudyTimerProgress(nowMs = Date.now()): StudyTimerResult | null {
  const s = paused(state, nowMs);
  const seconds = s.mode === 'pomodoro' ? Math.min(s.durationSec, timerElapsedSec(s, nowMs)) : timerElapsedSec(s, nowMs);
  commit(clearedMode(s, s.mode));
  return seconds > 0 ? resultFor(s, seconds, nowMs) : null;
}
