import { useEffect, useRef, useState } from 'react';
import { PomodoroTimerIcon } from './Icons';

interface PomodoroPillProps {
  onNotify?: (msg: string) => void;
}

const PRESETS = [
  { id: 'focus-25', label: 'Foco 25m', minutes: 25 },
  { id: 'focus-50', label: 'Foco 50m', minutes: 50 },
  { id: 'break-5', label: 'Pausa 5m', minutes: 5 },
  { id: 'break-15', label: 'Pausa 15m', minutes: 15 },
];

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
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Minimalist Pomodoro focus timer integrated cleanly into the TopBar.
 */
export function PomodoroPill({ onNotify }: PomodoroPillProps) {
  const [open, setOpen] = useState(false);
  const [durationSec, setDurationSec] = useState(25 * 60);
  const [remainingSec, setRemainingSec] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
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
      setRemainingSec((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          setRunning(false);
          playSoftChime();
          onNotify?.('Sessão de foco concluída');
          return durationSec;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [durationSec, onNotify, running]);

  const selectPreset = (minutes: number) => {
    const secs = minutes * 60;
    setDurationSec(secs);
    setRemainingSec(secs);
    setRunning(true);
    setOpen(false);
  };

  return (
    <div ref={wrapRef} className="pomodoro-wrap">
      <button
        type="button"
        className={`pomodoro-pill${running ? ' is-running' : ''}`}
        onClick={() => setOpen((p) => !p)}
        title="Timer de Foco (Pomodoro)"
        aria-label="Timer de foco Pomodoro"
        aria-expanded={open}
      >
        <PomodoroTimerIcon size={13} />
        {(running || remainingSec !== durationSec) && (
          <span className="pomodoro-time">{formatClock(remainingSec)}</span>
        )}
      </button>

      {open && (
        <div className="fmt-popover pomodoro-popover" role="dialog" aria-label="Timer de foco">
          <div className="fmt-popover-title">Sessão de Foco</div>
          <div className="pomodoro-readout">{formatClock(remainingSec)}</div>
          <div className="pomodoro-controls">
            <button
              type="button"
              className="primary-mono-btn"
              onClick={() => setRunning((r) => !r)}
            >
              {running ? 'Pausar' : 'Iniciar'}
            </button>
            <button
              type="button"
              className="spec-ghost-btn"
              onClick={() => {
                setRunning(false);
                setRemainingSec(durationSec);
              }}
            >
              Zerar
            </button>
          </div>
          <div className="fmt-popover-divider" />
          <div className="pomodoro-presets">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`fmt-chip${durationSec === p.minutes * 60 ? ' is-active' : ''}`}
                onClick={() => selectPreset(p.minutes)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
