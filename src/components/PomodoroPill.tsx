import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useBackLayer } from '../hooks/useBackLayer';
import { showNativeReminderNotification } from '../lib/poreNative';
import {
  STUDY_UPDATED_EVENT,
  formatStudyDuration,
  getStudyMetricsSummary,
  recordStudySession,
  setDailyStudyGoalMin,
  type StudyMetricsSummary,
} from '../lib/studySystem';
import {
  getStudyTimerState,
  pauseStudyTimer,
  resetStudyTimer,
  selectStudyTimerPreset,
  setStudyTimerMode,
  setStudyTimerSubject,
  startStudyTimer,
  subscribeStudyTimer,
  takeStudyTimerCompletion,
  takeStudyTimerProgress,
  timerElapsedSec,
  type StudyTimerResult,
} from '../lib/studyTimer';
import {
  CheckIcon,
  GraduationCapIcon,
  TimerIcon,
} from './Icons';
import { SegmentedControl } from './SegmentedControl';

interface PomodoroPillProps {
  defaultSubject?: string;
  folderId?: string | null;
  noteId?: string | null;
  /** On a phone the panel is a sheet of the screen, so it cannot live inside the header: its blur would hold it there. */
  asSheet?: boolean;
  onNotify?: (msg: string) => void;
}

const PRESETS = [
  { id: 'focus-25', label: 'Foco 25m', minutes: 25, isBreak: false },
  { id: 'focus-50', label: 'Deep 50m', minutes: 50, isBreak: false },
  { id: 'focus-15', label: 'Sprint 15m', minutes: 15, isBreak: false },
  { id: 'break-5', label: 'Pausa 5m', minutes: 5, isBreak: true },
  { id: 'break-10', label: 'Pausa 10m', minutes: 10, isBreak: true },
];

const GOAL_CHOICES = [45, 90, 120, 180, 240];

function playSoftChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.18);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.46);
  } catch {
    // ignore Web Audio failure in restricted contexts
  }
}

function formatClock(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Floating Study Timer (Pomodoro + Net Study Stopwatch + Subject Analytics) in the TopBar.
 */
export function PomodoroPill({
  defaultSubject = 'Estudo Geral',
  folderId = null,
  noteId = null,
  asSheet = false,
  onNotify,
}: PomodoroPillProps) {
  const [open, setOpen] = useState(false);
  // Android's back closes the timer popover.
  useBackLayer(open, () => setOpen(false));
  const [metrics, setMetrics] = useState<StudyMetricsSummary>(() => getStudyMetricsSummary());
  const timer = useSyncExternalStore(subscribeStudyTimer, getStudyTimerState);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const { mode, durationSec, isBreak: isBreakPreset, running, subject } = timer;

  const wrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const notifyRef = useRef(onNotify);
  notifyRef.current = onNotify;

  useEffect(() => {
    if (defaultSubject.trim()) setStudyTimerSubject(defaultSubject.trim(), false);
  }, [defaultSubject]);

  useEffect(() => {
    const sync = () => setMetrics(getStudyMetricsSummary());
    window.addEventListener(STUDY_UPDATED_EVENT, sync);
    return () => window.removeEventListener(STUDY_UPDATED_EVENT, sync);
  }, []);

  useEffect(() => {
    if (!open) return;
    setMetrics(getStudyMetricsSummary());
    const onOutside = (e: MouseEvent) => {
      const inside = [wrapRef, panelRef].some((ref) => ref.current?.contains(e.target as Node));
      if (!inside) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const saveResult = (r: StudyTimerResult, message: string) => {
    recordStudySession({
      startedAt: r.startedAt,
      durationMin: r.minutes,
      subject: r.subject,
      folderId: r.folderId,
      noteId: r.noteId,
      mode: r.mode,
    });
    notifyRef.current?.(message);
  };

  // Re-render the clock and finish the Pomodoro when its time is up. Runs right away
  // on mount too, so a session that ended while the app was closed is still saved.
  useEffect(() => {
    if (!running) return;
    const tick = () => {
      const t = Date.now();
      setNowMs(t);
      const done = takeStudyTimerCompletion(t);
      if (!done) return;
      playSoftChime();
      if (done.isBreak) {
        notifyRef.current?.('Pausa concluída · Pronto para voltar ao foco');
        return;
      }
      saveResult(done, `+${done.minutes}m registrados em "${done.subject}"`);
      void showNativeReminderNotification({
        id: `pomo_${t}`,
        title: 'Sessão de estudo concluída!',
        body: `+${done.minutes} min líquidos registrados em ${done.subject}. Hora de uma breve pausa.`,
        noteId: done.noteId ?? '',
        itemId: '',
        date: '',
      });
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [running]);

  const toggleStartPause = () => {
    if (running) pauseStudyTimer();
    else startStudyTimer({ folderId, noteId });
    setNowMs(Date.now());
  };

  const saveProgress = () => {
    const r = takeStudyTimerProgress();
    if (r && r.minutes >= 1 && !r.isBreak) {
      saveResult(r, `+${r.minutes}m líquidos salvos em "${r.subject}"`);
    }
    setNowMs(Date.now());
  };

  const selectPreset = (minutes: number, isBreak: boolean) => {
    // Switching presets mid-session used to throw the studied time away: keep it.
    if (mode === 'pomodoro' && !isBreakPreset && timerElapsedSec(timer) >= 60) {
      const r = takeStudyTimerProgress();
      if (r && r.minutes >= 1) saveResult(r, `+${r.minutes}m salvos em "${r.subject}" antes de trocar`);
    }
    selectStudyTimerPreset(minutes, isBreak, { folderId, noteId });
    setNowMs(Date.now());
  };

  const elapsedSec = Math.floor(timerElapsedSec(timer, nowMs));
  const remainingSec = Math.max(0, durationSec - elapsedSec);
  const activeSec = mode === 'stopwatch' ? elapsedSec : remainingSec;
  const hasProgress = running || timer.accumulatedSec[mode] > 0;
  const studiedSoFarSec = mode === 'stopwatch' ? elapsedSec : Math.min(durationSec, elapsedSec);
  const canLogManual = studiedSoFarSec >= 60 && !(mode === 'pomodoro' && isBreakPreset);

  const goalPct = Math.min(
    100,
    Math.round((metrics.todayMinutes / Math.max(15, metrics.dailyGoalMin)) * 100),
  );

  const panel = (
    <div
      ref={panelRef}
      className="fmt-popover pomodoro-popover study-timer-popover"
      role="dialog"
      aria-label="Timer e métricas de estudo"
    >
      <div className="study-timer-head">
        <span className="fmt-popover-title">
          <GraduationCapIcon size={14} />
          <span>Sessão de Estudo</span>
        </span>
        {metrics.streakDays > 0 && (
          <span className="study-streak-pill" title="Ofensiva de dias consecutivos estudando">
            {metrics.streakDays} {metrics.streakDays === 1 ? 'dia' : 'dias'} seguidos
          </span>
        )}
      </div>

      <SegmentedControl
        options={[
          { value: 'pomodoro' as const, label: 'Pomodoro' },
          { value: 'stopwatch' as const, label: 'Horas Líquidas' },
        ]}
        value={mode}
        onChange={(next) => {
          setStudyTimerMode(next);
          setNowMs(Date.now());
        }}
        ariaLabel="Modo do cronômetro de estudo"
        role="group"
      />

      <label className="study-subject-field">
        <span>Matéria / Tópico</span>
        <input
          type="text"
          value={subject}
          placeholder="Ex.: Algoritmos, Mestrado, Inglês…"
          onChange={(e) => setStudyTimerSubject(e.target.value, true)}
        />
      </label>

      <div className="pomodoro-readout">{formatClock(activeSec)}</div>

      <div className="pomodoro-controls">
        <button
          type="button"
          className="primary-mono-btn"
          onClick={toggleStartPause}
        >
          {running ? 'Pausar' : hasProgress ? 'Retomar' : 'Iniciar'}
        </button>
        {canLogManual && (
          <button
            type="button"
            className="spec-ghost-btn"
            onClick={saveProgress}
            title="Registrar minutos líquidos estudados"
          >
            <CheckIcon size={12} />
            <span>Salvar ({Math.round(studiedSoFarSec / 60)}m)</span>
          </button>
        )}
        <button
          type="button"
          className="spec-ghost-btn"
          onClick={() => {
            resetStudyTimer();
            setNowMs(Date.now());
          }}
        >
          Zerar
        </button>
      </div>

      {mode === 'pomodoro' && (
        <div className="pomodoro-presets">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`fmt-chip${
                durationSec === p.minutes * 60 && isBreakPreset === p.isBreak
                  ? ' is-active'
                  : ''
              }`}
              onClick={() => selectPreset(p.minutes, p.isBreak)}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}

      <div className="fmt-popover-divider" />

      <div className="study-metrics-box">
        <div className="study-goal-row">
          <span>
            Hoje: <strong>{formatStudyDuration(metrics.todayMinutes)}</strong> /{' '}
            {formatStudyDuration(metrics.dailyGoalMin)}
          </span>
          <span className="study-week-hint">
            7d: {formatStudyDuration(metrics.weekMinutes)}
          </span>
        </div>

        <div className="study-progress-track" aria-hidden="true">
          <span className="study-progress-fill" style={{ width: `${goalPct}%` }} />
        </div>

        <div className="study-goal-chips">
          <span>Meta:</span>
          {GOAL_CHOICES.map((g) => (
            <button
              key={g}
              type="button"
              className={`study-goal-chip${metrics.dailyGoalMin === g ? ' is-active' : ''}`}
              onClick={() => setDailyStudyGoalMin(g)}
            >
              {formatStudyDuration(g)}
            </button>
          ))}
        </div>

        {metrics.bySubject.length > 0 && (
          <div className="study-subject-breakdown">
            {metrics.bySubject.slice(0, 3).map((row) => (
              <div key={row.subject} className="study-subject-row">
                <span className="study-subject-name">{row.subject}</span>
                <span className="study-subject-min">{formatStudyDuration(row.minutes)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div ref={wrapRef} className="pomodoro-wrap">
      <button
        type="button"
        className={`pomodoro-pill${running ? ' is-running' : ''}`}
        onClick={() => setOpen((p) => !p)}
        title="Timer de Estudo (Pomodoro & Horas Líquidas)"
        aria-label="Timer de Estudo"
        aria-expanded={open}
      >
        <TimerIcon size={16} />
        {hasProgress && <span className="pomodoro-time">{formatClock(activeSec)}</span>}
      </button>

      {open && (asSheet ? createPortal(panel, document.body) : panel)}
    </div>
  );
}
