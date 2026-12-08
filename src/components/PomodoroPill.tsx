import { useEffect, useRef, useState } from 'react';
import { showNativeReminderNotification } from '../lib/poreNative';
import {
  STUDY_UPDATED_EVENT,
  formatStudyDuration,
  getStudyMetricsSummary,
  recordStudySession,
  setDailyStudyGoalMin,
  type StudyMetricsSummary,
} from '../lib/studySystem';
import { CheckIcon, GraduationCapIcon, PomodoroTimerIcon } from './Icons';
import { SegmentedControl } from './SegmentedControl';

interface PomodoroPillProps {
  defaultSubject?: string;
  folderId?: string | null;
  noteId?: string | null;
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
  onNotify,
}: PomodoroPillProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'pomodoro' | 'stopwatch'>('pomodoro');
  const [durationSec, setDurationSec] = useState(25 * 60);
  const [remainingSec, setRemainingSec] = useState(25 * 60);
  const [elapsedStopwatchSec, setElapsedStopwatchSec] = useState(0);
  const [isBreakPreset, setIsBreakPreset] = useState(false);
  const [running, setRunning] = useState(false);
  const [subject, setSubject] = useState(defaultSubject);
  const [subjectPinned, setSubjectPinned] = useState(false);
  const [metrics, setMetrics] = useState<StudyMetricsSummary>(() => getStudyMetricsSummary());

  const sessionStartRef = useRef<number>(Date.now());
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!subjectPinned && !running && defaultSubject.trim()) {
      setSubject(defaultSubject.trim());
    }
  }, [defaultSubject, running, subjectPinned]);

  useEffect(() => {
    const sync = () => setMetrics(getStudyMetricsSummary());
    window.addEventListener(STUDY_UPDATED_EVENT, sync);
    return () => window.removeEventListener(STUDY_UPDATED_EVENT, sync);
  }, []);

  useEffect(() => {
    if (!open) return;
    setMetrics(getStudyMetricsSummary());
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [open]);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      if (mode === 'stopwatch') {
        setElapsedStopwatchSec((s) => s + 1);
      } else {
        setRemainingSec((prev) => {
          if (prev <= 1) {
            window.clearInterval(id);
            setRunning(false);
            playSoftChime();
            const mins = Math.max(1, Math.round(durationSec / 60));
            const cleanSubj = subject.trim() || defaultSubject || 'Estudo Geral';
            if (!isBreakPreset) {
              recordStudySession({
                startedAt: sessionStartRef.current,
                durationMin: mins,
                subject: cleanSubj,
                folderId,
                noteId,
                mode: 'pomodoro',
              });
              onNotify?.(`+${mins}m registrados em "${cleanSubj}"`);
              void showNativeReminderNotification({
                id: `pomo_${Date.now()}`,
                title: 'Sessão de estudo concluída!',
                body: `+${mins} min líquidos registrados em ${cleanSubj}. Hora de uma breve pausa.`,
                noteId: noteId ?? '',
                itemId: '',
                date: '',
              });
            } else {
              onNotify?.('Pausa concluída · Pronto para voltar ao foco');
            }
            return durationSec;
          }
          return prev - 1;
        });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [defaultSubject, durationSec, folderId, isBreakPreset, mode, noteId, onNotify, running, subject]);

  const toggleStartPause = () => {
    if (!running) {
      if (
        (mode === 'pomodoro' && remainingSec === durationSec) ||
        (mode === 'stopwatch' && elapsedStopwatchSec === 0)
      ) {
        sessionStartRef.current = Date.now();
      }
      setRunning(true);
    } else {
      setRunning(false);
    }
  };

  const finishPartialOrStopwatch = () => {
    const studiedSec =
      mode === 'stopwatch' ? elapsedStopwatchSec : Math.max(0, durationSec - remainingSec);
    const mins = Math.round(studiedSec / 60);
    setRunning(false);
    if (mins >= 1 && !(mode === 'pomodoro' && isBreakPreset)) {
      const cleanSubj = subject.trim() || defaultSubject || 'Estudo Geral';
      recordStudySession({
        startedAt: sessionStartRef.current,
        durationMin: mins,
        subject: cleanSubj,
        folderId,
        noteId,
        mode,
      });
      onNotify?.(`+${mins}m líquidos salvos em "${cleanSubj}"`);
    }
    if (mode === 'stopwatch') setElapsedStopwatchSec(0);
    else setRemainingSec(durationSec);
  };

  const selectPreset = (minutes: number, isBreak: boolean) => {
    const secs = minutes * 60;
    setMode('pomodoro');
    setIsBreakPreset(isBreak);
    setDurationSec(secs);
    setRemainingSec(secs);
    sessionStartRef.current = Date.now();
    setRunning(true);
  };

  const activeSec = mode === 'stopwatch' ? elapsedStopwatchSec : remainingSec;
  const hasProgress =
    running ||
    (mode === 'pomodoro' && remainingSec !== durationSec) ||
    (mode === 'stopwatch' && elapsedStopwatchSec > 0);
  const studiedSoFarSec =
    mode === 'stopwatch' ? elapsedStopwatchSec : Math.max(0, durationSec - remainingSec);
  const canLogManual = studiedSoFarSec >= 60 && !(mode === 'pomodoro' && isBreakPreset);

  const goalPct = Math.min(
    100,
    Math.round((metrics.todayMinutes / Math.max(15, metrics.dailyGoalMin)) * 100),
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
        <PomodoroTimerIcon size={13} />
        {hasProgress && <span className="pomodoro-time">{formatClock(activeSec)}</span>}
      </button>

      {open && (
        <div
          className="fmt-popover pomodoro-popover study-timer-popover"
          role="dialog"
          aria-label="Timer e métricas de estudo"
        >
          <div className="study-timer-head">
            <span className="fmt-popover-title">
              <GraduationCapIcon size={13} />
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
              setRunning(false);
              setMode(next);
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
              onChange={(e) => {
                setSubject(e.target.value);
                setSubjectPinned(true);
              }}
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
                onClick={finishPartialOrStopwatch}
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
                setRunning(false);
                if (mode === 'stopwatch') setElapsedStopwatchSec(0);
                else setRemainingSec(durationSec);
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
      )}
    </div>
  );
}
