import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MutableRefObject,
} from 'react';
import { useBackLayer } from '../../hooks/useBackLayer';
import { BackLayer } from '../BackLayer';
import { useFollowToday, useTodayIso } from '../../hooks/useTodayIso';
import {
  ROUTINE_PILLARS,
  computeWorkoutVolume,
  makePageItemId,
  parseRoutineData,
  type RoutineData,
  type RoutineHabit,
  type RoutinePillar,
  type WeekdayIndex,
  type WorkoutExercise,
  type WorkoutExerciseRecord,
  type WorkoutSessionLog,
  type WorkoutSplit,
} from '../../lib/pageTypes';
import type { Note } from '../../types/note';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  DumbbellIcon,
  EditIcon,
  FilePlusIcon,
  MoreHorizontalIcon,
  PlusIcon,
  TimerIcon,
  TrashIcon,
  TrophyIcon,
  VolumeIcon,
  VolumeOffIcon,
} from '../Icons';
import { SubpageFooterStrip, useNoteJsonState } from './useNoteJsonState';

interface RoutinePageProps {
  note: Note;
  childSubpages: Note[];
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  onCreateSubpage: () => void;
  onSelectNote: (id: string) => void;
}

type RoutineTab = 'today' | 'gym' | 'history';

const WEEKDAY_SHORT: { idx: WeekdayIndex; short: string; letter: string }[] = [
  { idx: 0, short: 'Dom', letter: 'D' },
  { idx: 1, short: 'Seg', letter: 'S' },
  { idx: 2, short: 'Ter', letter: 'T' },
  { idx: 3, short: 'Qua', letter: 'Q' },
  { idx: 4, short: 'Qui', letter: 'Q' },
  { idx: 5, short: 'Sex', letter: 'S' },
  { idx: 6, short: 'Sáb', letter: 'S' },
];

function parseIsoLocal(iso: string): Date {
  const parts = iso.split('-').map((n) => Number.parseInt(n, 10));
  const y = parts[0] || 2026;
  const m = parts[1] || 1;
  const d = parts[2] || 1;
  return new Date(y, m - 1, d);
}

function formatIsoLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function shiftIsoDays(iso: string, delta: number): string {
  const d = parseIsoLocal(iso);
  d.setDate(d.getDate() + delta);
  return formatIsoLocal(d);
}

function getWeekDates(centerIso: string): string[] {
  const center = parseIsoLocal(centerIso);
  const sunday = new Date(
    center.getFullYear(),
    center.getMonth(),
    center.getDate() - center.getDay(),
  );
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(
      sunday.getFullYear(),
      sunday.getMonth(),
      sunday.getDate() + i,
    );
    return formatIsoLocal(d);
  });
}

function getLastNDays(endIso: string, count: number): string[] {
  const end = parseIsoLocal(endIso);
  const res: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(end.getFullYear(), end.getMonth(), end.getDate() - i);
    res.push(formatIsoLocal(d));
  }
  return res;
}

function formatShortDatePt(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}`;
}

function formatCountdown(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function isHabitScheduledOnDow(habit: RoutineHabit, dow: WeekdayIndex): boolean {
  return habit.days.length === 0 || habit.days.includes(dow);
}

function computeHabitStreak(
  habit: RoutineHabit,
  habitLogs: Record<string, string[]>,
  todayIso: string,
): number {
  let streak = 0;
  for (let offset = 0; offset < 180; offset++) {
    const iso = shiftIsoDays(todayIso, -offset);
    const dow = parseIsoLocal(iso).getDay() as WeekdayIndex;
    if (!isHabitScheduledOnDow(habit, dow)) continue;
    const doneIds = habitLogs[iso];
    const done = Boolean(doneIds && doneIds.includes(habit.id));
    if (done) {
      streak++;
    } else if (offset === 0) {
      continue;
    } else {
      break;
    }
  }
  return streak;
}

function toggleWeekdayInList(days: WeekdayIndex[], day: WeekdayIndex): WeekdayIndex[] {
  const next = days.includes(day)
    ? days.filter((d) => d !== day)
    : [...days, day];
  return next.sort((a, b) => a - b);
}

function normalizeExerciseKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function parsePositiveNum(raw: string): number {
  const m = String(raw).replace(',', '.').match(/\d+(?:\.\d+)?/);
  if (!m) return 0;
  const n = Number.parseFloat(m[0]);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function playSoftRestBeep(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const playTone = (freq: number, offset: number, dur: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + offset);
      gain.gain.setValueAtTime(0.001, ctx.currentTime + offset);
      gain.gain.exponentialRampToValueAtTime(0.07, ctx.currentTime + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + offset + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + offset);
      osc.stop(ctx.currentTime + offset + dur);
    };
    playTone(880, 0, 0.13);
    playTone(1174.66, 0.15, 0.16);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 500);
  } catch {
    // Ignore Web Audio errors in muted/headless environments
  }
}

/**
 * Isolated rest timer control so 1-second ticks never re-render workout inputs.
 */
function RestTimerControl({
  soundEnabled,
  onToggleSound,
  onComplete,
}: {
  soundEnabled: boolean;
  onToggleSound: () => void;
  onComplete?: () => void;
}) {
  const [presetSec, setPresetSec] = useState(90);
  const [remaining, setRemaining] = useState(90);
  const [running, setRunning] = useState(false);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setRemaining((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [running]);

  useEffect(() => {
    if (running && remaining === 0) {
      setRunning(false);
      setRemaining(presetSec);
      if (soundEnabled) {
        playSoftRestBeep();
      }
      onCompleteRef.current?.();
    }
  }, [running, remaining, presetSec, soundEnabled]);

  const handlePresetChange = (nextPreset: number) => {
    setPresetSec(nextPreset);
    setRunning(false);
    setRemaining(nextPreset);
  };

  return (
    <div className="routine-timer" aria-label="Temporizador de descanso">
      <select
        className="routine-timer-select"
        value={presetSec}
        onChange={(e) => handlePresetChange(Number.parseInt(e.target.value, 10))}
        aria-label="Tempo de descanso"
      >
        <option value={60}>60s</option>
        <option value={90}>90s</option>
        <option value={120}>120s</option>
        <option value={180}>180s</option>
      </select>
      <button
        type="button"
        className={`spec-chip routine-timer-btn${running ? ' is-running' : ''}`}
        onClick={() => {
          if (running) {
            setRunning(false);
          } else {
            if (remaining <= 0) setRemaining(presetSec);
            setRunning(true);
          }
        }}
      >
        <TimerIcon size={12} />
        <span className="routine-timer-clock">
          {running || remaining !== presetSec
            ? formatCountdown(remaining)
            : 'Descanso'}
        </span>
      </button>
      <button
        type="button"
        className={`ws-tree-act-btn${soundEnabled ? '' : ' is-muted'}`}
        title={soundEnabled ? 'Desativar bipe ao zerar descanso' : 'Ativar bipe ao zerar descanso'}
        aria-label={soundEnabled ? 'Silenciar alerta de descanso' : 'Ativar alerta de descanso'}
        onClick={onToggleSound}
      >
        {soundEnabled ? <VolumeIcon size={12} /> : <VolumeOffIcon size={12} />}
      </button>
      {(running || remaining !== presetSec) && (
        <button
          type="button"
          className="ws-tree-act-btn"
          title="Reiniciar descanso"
          aria-label="Reiniciar descanso"
          onClick={() => {
            setRunning(false);
            setRemaining(presetSec);
          }}
        >
          <CloseIcon size={10} />
        </button>
      )}
    </div>
  );
}

/**
 * Isolated workout session elapsed timer so 1-second updates stay local.
 */
function SessionDurationClock({
  running,
  resetToken,
  elapsedRef,
  onToggle,
}: {
  running: boolean;
  resetToken: number;
  elapsedRef: MutableRefObject<number>;
  onToggle: () => void;
}) {
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    setSeconds(0);
    elapsedRef.current = 0;
  }, [resetToken, elapsedRef]);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      setSeconds((prev) => {
        const next = prev + 1;
        elapsedRef.current = next;
        return next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [running, elapsedRef]);

  return (
    <button
      type="button"
      className={`spec-chip routine-session-clock${running ? ' is-running' : ''}`}
      onClick={onToggle}
      title={running ? 'Pausar cronômetro da sessão' : 'Iniciar cronômetro da sessão'}
      aria-label="Duração da sessão de treino"
    >
      <TimerIcon size={12} />
      <span>{formatCountdown(seconds)}</span>
    </button>
  );
}

export function RoutinePage({
  note,
  childSubpages,
  onUpdateTitle,
  onUpdateContent,
  onCreateSubpage,
  onSelectNote,
}: RoutinePageProps) {
  const [data, commit] = useNoteJsonState<RoutineData>(
    note.id,
    note.content,
    parseRoutineData,
    onUpdateContent,
  );

  const todayIso = useTodayIso();
  const [tab, setTab] = useState<RoutineTab>('today');
  const [selectedDate, setSelectedDate] = useState<string>(() => todayIso);
  useFollowToday(todayIso, selectedDate, setSelectedDate);
  const [areaFilter, setAreaFilter] = useState<'all' | RoutinePillar>('all');
  const [openMenu, setOpenMenu] = useState<'page' | 'area' | 'split' | null>(null);
  // Android's back closes the open menu, like Escape.
  useBackLayer(openMenu !== null, () => setOpenMenu(null));
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Habit create / edit states
  const [habitCreateOpen, setHabitCreateOpen] = useState(false);
  const [newHabitTitle, setNewHabitTitle] = useState('');
  const [newHabitPillar, setNewHabitPillar] = useState<RoutinePillar>('estudo');
  const [newHabitTime, setNewHabitTime] = useState('');
  const [newHabitDuration, setNewHabitDuration] = useState('');
  const [newHabitDays, setNewHabitDays] = useState<WeekdayIndex[]>([1, 2, 3, 4, 5]);
  const [editingHabitId, setEditingHabitId] = useState<string | null>(null);
  const [editHabitDraft, setEditHabitDraft] = useState<{
    title: string;
    pillar: RoutinePillar;
    time: string;
    durationMin: string;
    days: WeekdayIndex[];
  } | null>(null);

  // Gym split, quick check-in & exercise create states
  const [checkInSplitChoice, setCheckInSplitChoice] = useState<string>('auto');
  const [checkInNote, setCheckInNote] = useState('');
  const [splitCreateOpen, setSplitCreateOpen] = useState(false);
  const [newSplitName, setNewSplitName] = useState('');
  const [exerciseCreateOpen, setExerciseCreateOpen] = useState(false);
  const [newExName, setNewExName] = useState('');
  const [newExMuscle, setNewExMuscle] = useState('');
  const [newExSets, setNewExSets] = useState('3');
  const [newExReps, setNewExReps] = useState('10');
  const [sessionRunning, setSessionRunning] = useState(false);
  const [sessionResetToken, setSessionResetToken] = useState(0);
  const sessionElapsedRef = useRef(0);

  const pageMenuRef = useRef<HTMLDivElement>(null);
  const areaMenuRef = useRef<HTMLDivElement>(null);
  const splitMenuRef = useRef<HTMLDivElement>(null);
  const splitTitleInputRef = useRef<HTMLInputElement>(null);
  const noticeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setOpenMenu(null);
    setHabitCreateOpen(false);
    setEditingHabitId(null);
    setSplitCreateOpen(false);
    setExerciseCreateOpen(false);
    setCheckInSplitChoice('auto');
    setCheckInNote('');
    setSessionRunning(false);
    setSessionResetToken((t) => t + 1);
    setStatusNotice(null);
  }, [note.id]);

  useEffect(() => {
    if (!openMenu) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        pageMenuRef.current?.contains(target) ||
        areaMenuRef.current?.contains(target) ||
        splitMenuRef.current?.contains(target)
      ) {
        return;
      }
      setOpenMenu(null);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [openMenu]);

  const showNotice = (msg: string) => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    setStatusNotice(msg);
    noticeTimerRef.current = window.setTimeout(() => {
      setStatusNotice(null);
      noticeTimerRef.current = null;
    }, 2600);
  };

  /* ───────────── Derived Data ───────────── */

  const selectedDow = useMemo(
    () => parseIsoLocal(selectedDate).getDay() as WeekdayIndex,
    [selectedDate],
  );
  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);

  const dayHabits = useMemo(
    () => data.habits.filter((h) => isHabitScheduledOnDow(h, selectedDow)),
    [data.habits, selectedDow],
  );
  const doneSetForSelectedDay = useMemo(
    () => new Set(data.habitLogs[selectedDate] ?? []),
    [data.habitLogs, selectedDate],
  );

  const dayDoneCount = useMemo(
    () => dayHabits.filter((h) => doneSetForSelectedDay.has(h.id)).length,
    [dayHabits, doneSetForSelectedDay],
  );
  const dayPct =
    dayHabits.length === 0
      ? 0
      : Math.round((dayDoneCount / dayHabits.length) * 100);

  const todayDow = useMemo(
    () => parseIsoLocal(todayIso).getDay() as WeekdayIndex,
    [todayIso],
  );
  const todayHabits = useMemo(
    () => data.habits.filter((h) => isHabitScheduledOnDow(h, todayDow)),
    [data.habits, todayDow],
  );
  const todayDoneCount = useMemo(() => {
    const doneSet = new Set(data.habitLogs[todayIso] ?? []);
    return todayHabits.filter((h) => doneSet.has(h.id)).length;
  }, [data.habitLogs, todayHabits, todayIso]);

  const activeSplit = useMemo<WorkoutSplit | null>(
    () =>
      data.splits.find((s) => s.id === data.activeSplitId) ??
      data.splits[0] ??
      null,
    [data.splits, data.activeSplitId],
  );

  const activeSplitStats = useMemo(() => {
    if (!activeSplit) return { totalSets: 0, completedSets: 0, volumeKg: 0 };
    let totalSets = 0;
    let completedSets = 0;
    for (const ex of activeSplit.exercises) {
      totalSets += ex.sets.length;
      completedSets += ex.sets.filter((s) => s.done).length;
    }
    const volumeKg = computeWorkoutVolume(activeSplit.exercises);
    return { totalSets, completedSets, volumeKg };
  }, [activeSplit]);

  const scheduledSplitForDay = useMemo(
    () => data.splits.find((sp) => sp.days.includes(selectedDow)) ?? null,
    [data.splits, selectedDow],
  );

  const gymMode: 'simple' | 'detailed' =
    data.gymViewMode === 'detailed' ? 'detailed' : 'simple';

  const workoutDaysSet = useMemo(
    () => new Set(data.workoutLogs.map((l) => l.date)),
    [data.workoutLogs],
  );

  const logsForSelectedDate = useMemo(
    () => data.workoutLogs.filter((l) => l.date === selectedDate),
    [data.workoutLogs, selectedDate],
  );

  const resolvedCheckInSplitId = useMemo(() => {
    if (checkInSplitChoice === 'none') return 'none';
    if (
      checkInSplitChoice !== 'auto' &&
      data.splits.some((sp) => sp.id === checkInSplitChoice)
    ) {
      return checkInSplitChoice;
    }
    return scheduledSplitForDay?.id ?? activeSplit?.id ?? 'none';
  }, [checkInSplitChoice, data.splits, scheduledSplitForDay, activeSplit]);

  const weeklyGoal = data.weeklyWorkoutGoal ?? 4;
  const restSoundEnabled = data.restSoundEnabled ?? true;

  const currentWeekWorkouts = useMemo(
    () => getWeekDates(todayIso).filter((iso) => workoutDaysSet.has(iso)).length,
    [todayIso, workoutDaysSet],
  );

  const exerciseHistoryMap = useMemo(() => {
    const map = new Map<
      string,
      { lastWeightKg: number; lastReps: number; bestWeightKg: number }
    >();
    // workoutLogs are stored newest-first
    for (const log of data.workoutLogs) {
      if (!log.exerciseRecords) continue;
      for (const rec of log.exerciseRecords) {
        const key = normalizeExerciseKey(rec.exerciseName);
        if (!key) continue;
        const existing = map.get(key);
        if (!existing) {
          map.set(key, {
            lastWeightKg: rec.maxWeightKg,
            lastReps: rec.bestReps,
            bestWeightKg: rec.maxWeightKg,
          });
        } else {
          existing.bestWeightKg = Math.max(existing.bestWeightKg, rec.maxWeightKg);
        }
      }
    }
    return map;
  }, [data.workoutLogs]);

  const historyStats = useMemo(() => {
    const workoutDays = new Set(data.workoutLogs.map((l) => l.date));
    let overallStreak = 0;
    for (let offset = 0; offset < 90; offset++) {
      const iso = shiftIsoDays(todayIso, -offset);
      const hasDone =
        (data.habitLogs[iso]?.length ?? 0) > 0 || workoutDays.has(iso);
      if (hasDone) {
        overallStreak++;
      } else if (offset === 0) {
        continue;
      } else {
        break;
      }
    }

    const last7 = getLastNDays(todayIso, 7);
    let weekScheduled = 0;
    let weekDone = 0;
    const pillarTotals = new Map<RoutinePillar, { done: number; scheduled: number }>();
    for (const p of ROUTINE_PILLARS) {
      pillarTotals.set(p.id, { done: 0, scheduled: 0 });
    }

    for (const iso of last7) {
      const dow = parseIsoLocal(iso).getDay() as WeekdayIndex;
      const doneSet = new Set(data.habitLogs[iso] ?? []);
      for (const h of data.habits) {
        if (!isHabitScheduledOnDow(h, dow)) continue;
        weekScheduled++;
        const bucket = pillarTotals.get(h.pillar)!;
        bucket.scheduled++;
        if (doneSet.has(h.id)) {
          weekDone++;
          bucket.done++;
        }
      }
    }

    const totalVolumeKg = data.workoutLogs.reduce(
      (sum, log) => sum + log.totalVolumeKg,
      0,
    );

    const heatmap28 = getLastNDays(todayIso, 28).map((iso) => {
      const dow = parseIsoLocal(iso).getDay() as WeekdayIndex;
      const scheduled = data.habits.filter((h) => isHabitScheduledOnDow(h, dow));
      const doneSet = new Set(data.habitLogs[iso] ?? []);
      const doneCount = scheduled.filter((h) => doneSet.has(h.id)).length;
      const workoutsCount = data.workoutLogs.filter((l) => l.date === iso).length;
      const ratio =
        scheduled.length > 0
          ? doneCount / scheduled.length
          : workoutsCount > 0
            ? 1
            : 0;
      const boosted = workoutsCount > 0 ? Math.max(ratio, 0.75) : ratio;
      const level =
        boosted === 0 ? 0 : boosted < 0.45 ? 1 : boosted < 0.9 ? 2 : 3;
      return {
        iso,
        label: formatShortDatePt(iso),
        doneCount,
        scheduledCount: scheduled.length,
        workoutsCount,
        level,
      };
    });

    const pillarBalance = ROUTINE_PILLARS.map((p) => {
      const counts = pillarTotals.get(p.id)!;
      const pct =
        counts.scheduled === 0
          ? 0
          : Math.round((counts.done / counts.scheduled) * 100);
      return { ...p, ...counts, pct };
    });

    return {
      overallStreak,
      weekDone,
      weekScheduled,
      totalVolumeKg,
      heatmap28,
      pillarBalance,
    };
  }, [data.habits, data.habitLogs, data.workoutLogs, todayIso]);

  /* ───────────── Habit Actions ───────────── */

  const toggleHabitOnDate = (habitId: string, dateIso: string) => {
    commit((prev) => {
      const currentList = prev.habitLogs[dateIso] ?? [];
      const exists = currentList.includes(habitId);
      const nextList = exists
        ? currentList.filter((id) => id !== habitId)
        : [...currentList, habitId];
      const nextLogs = { ...prev.habitLogs };
      if (nextList.length === 0) {
        delete nextLogs[dateIso];
      } else {
        nextLogs[dateIso] = nextList;
      }
      return { ...prev, habitLogs: nextLogs };
    });
  };

  const handleCreateHabit = (e: FormEvent) => {
    e.preventDefault();
    const clean = newHabitTitle.trim();
    if (!clean) return;
    const durationNum = Number.parseInt(newHabitDuration, 10);
    const item: RoutineHabit = {
      id: makePageItemId('hab'),
      title: clean,
      pillar: newHabitPillar,
      time: /^\d{2}:\d{2}$/.test(newHabitTime) ? newHabitTime : undefined,
      durationMin:
        Number.isFinite(durationNum) && durationNum > 0 ? durationNum : undefined,
      days: newHabitDays.length > 0 ? newHabitDays : [0, 1, 2, 3, 4, 5, 6],
    };
    commit((prev) => ({
      ...prev,
      habits: [...prev.habits, item],
    }));
    setNewHabitTitle('');
    setNewHabitTime('');
    setNewHabitDuration('');
    setHabitCreateOpen(false);
  };

  const startEditHabit = (habit: RoutineHabit) => {
    setEditingHabitId(habit.id);
    setEditHabitDraft({
      title: habit.title,
      pillar: habit.pillar,
      time: habit.time ?? '',
      durationMin: habit.durationMin ? String(habit.durationMin) : '',
      days: habit.days,
    });
  };

  const saveEditHabit = (e: FormEvent) => {
    e.preventDefault();
    if (!editingHabitId || !editHabitDraft) return;
    const clean = editHabitDraft.title.trim();
    if (!clean) return;
    const durationNum = Number.parseInt(editHabitDraft.durationMin, 10);
    commit((prev) => ({
      ...prev,
      habits: prev.habits.map((h) =>
        h.id === editingHabitId
          ? {
              ...h,
              title: clean,
              pillar: editHabitDraft.pillar,
              time: /^\d{2}:\d{2}$/.test(editHabitDraft.time)
                ? editHabitDraft.time
                : undefined,
              durationMin:
                Number.isFinite(durationNum) && durationNum > 0
                  ? durationNum
                  : undefined,
              days:
                editHabitDraft.days.length > 0
                  ? editHabitDraft.days
                  : [0, 1, 2, 3, 4, 5, 6],
            }
          : h,
      ),
    }));
    setEditingHabitId(null);
    setEditHabitDraft(null);
  };

  const deleteHabit = (habitId: string) => {
    commit((prev) => {
      const nextLogs: Record<string, string[]> = {};
      for (const [k, arr] of Object.entries(prev.habitLogs)) {
        const filtered = arr.filter((id) => id !== habitId);
        if (filtered.length > 0) nextLogs[k] = filtered;
      }
      return {
        ...prev,
        habits: prev.habits.filter((h) => h.id !== habitId),
        habitLogs: nextLogs,
      };
    });
  };

  /* ───────────── Gym Split & Exercise Actions ───────────── */

  const handleCreateSplit = (e: FormEvent) => {
    e.preventDefault();
    const clean = newSplitName.trim();
    if (!clean) return;
    const created: WorkoutSplit = {
      id: makePageItemId('split'),
      name: clean,
      days: [],
      exercises: [],
    };
    commit((prev) => ({
      ...prev,
      splits: [...prev.splits, created],
      activeSplitId: created.id,
    }));
    setNewSplitName('');
    setSplitCreateOpen(false);
  };

  const updateActiveSplit = (updater: (split: WorkoutSplit) => WorkoutSplit) => {
    if (!activeSplit) return;
    const targetId = activeSplit.id;
    commit((prev) => ({
      ...prev,
      splits: prev.splits.map((sp) => (sp.id === targetId ? updater(sp) : sp)),
    }));
  };

  const deleteActiveSplit = () => {
    if (!activeSplit) return;
    const targetId = activeSplit.id;
    commit((prev) => {
      const nextSplits = prev.splits.filter((sp) => sp.id !== targetId);
      return {
        ...prev,
        splits: nextSplits,
        activeSplitId: nextSplits[0]?.id ?? '',
      };
    });
  };

  const resetActiveSplitSets = () => {
    updateActiveSplit((sp) => ({
      ...sp,
      exercises: sp.exercises.map((ex) => ({
        ...ex,
        sets: ex.sets.map((s) => ({ ...s, done: false })),
      })),
    }));
    showNotice('Séries desmarcadas para o próximo treino');
  };

  const handleAddExercise = (e: FormEvent) => {
    e.preventDefault();
    if (!activeSplit) return;
    const clean = newExName.trim();
    if (!clean) return;
    const setCount = Math.max(
      1,
      Math.min(12, Number.parseInt(newExSets, 10) || 3),
    );
    const repsVal = newExReps.trim() || '10';
    const created: WorkoutExercise = {
      id: makePageItemId('ex'),
      name: clean,
      muscle: newExMuscle.trim() || undefined,
      sets: Array.from({ length: setCount }, () => ({
        id: makePageItemId('set'),
        weight: '',
        reps: repsVal,
        done: false,
      })),
    };
    updateActiveSplit((sp) => ({
      ...sp,
      exercises: [...sp.exercises, created],
    }));
    setNewExName('');
    setNewExMuscle('');
    setNewExSets('3');
    setNewExReps('10');
    setExerciseCreateOpen(false);
  };

  const setGymViewMode = (mode: 'simple' | 'detailed') => {
    commit((prev) => ({ ...prev, gymViewMode: mode }));
  };

  const handleQuickCheckIn = (
    targetDateIso: string,
    splitIdOrNull?: string | null,
    noteText?: string,
  ) => {
    const resolvedSplit =
      splitIdOrNull === null
        ? null
        : splitIdOrNull !== undefined
          ? data.splits.find((sp) => sp.id === splitIdOrNull) ?? null
          : scheduledSplitForDay ?? activeSplit ?? null;

    const trimmedNote = noteText?.trim() || undefined;
    const logEntry: WorkoutSessionLog = {
      id: makePageItemId('wlog'),
      date: targetDateIso,
      splitId: resolvedSplit?.id ?? '',
      splitName: resolvedSplit?.name.trim() || 'Treino livre',
      totalSets: 0,
      completedSets: 0,
      totalVolumeKg: 0,
      notes: trimmedNote,
      mode: 'checkin',
    };

    const targetDow = parseIsoLocal(targetDateIso).getDay() as WeekdayIndex;

    commit((prev) => {
      const doneSet = new Set(prev.habitLogs[targetDateIso] ?? []);
      const matchingGymHabits = prev.habits.filter(
        (h) => h.pillar === 'academia' && isHabitScheduledOnDow(h, targetDow),
      );
      for (const gh of matchingGymHabits) {
        doneSet.add(gh.id);
      }

      const nextLogs = { ...prev.habitLogs };
      if (doneSet.size > 0) {
        nextLogs[targetDateIso] = Array.from(doneSet);
      }

      return {
        ...prev,
        activeSplitId: resolvedSplit?.id || prev.activeSplitId,
        habitLogs: nextLogs,
        workoutLogs: [logEntry, ...prev.workoutLogs],
      };
    });

    setCheckInNote('');
    showNotice(
      `Check-in registrado (${formatShortDatePt(targetDateIso)} · ${logEntry.splitName})`,
    );
  };

  const handleUndoCheckIn = (targetDateIso: string) => {
    const targetDow = parseIsoLocal(targetDateIso).getDay() as WeekdayIndex;

    commit((prev) => {
      const remainingLogs = prev.workoutLogs.filter(
        (l) => !(l.date === targetDateIso && l.mode === 'checkin'),
      );
      const stillHasWorkoutOnDate = remainingLogs.some(
        (l) => l.date === targetDateIso,
      );
      const nextHabitLogs = { ...prev.habitLogs };
      if (!stillHasWorkoutOnDate && nextHabitLogs[targetDateIso]) {
        const gymHabitIds = new Set(
          prev.habits
            .filter(
              (h) => h.pillar === 'academia' && isHabitScheduledOnDow(h, targetDow),
            )
            .map((h) => h.id),
        );
        const filtered = nextHabitLogs[targetDateIso].filter(
          (id) => !gymHabitIds.has(id),
        );
        if (filtered.length > 0) {
          nextHabitLogs[targetDateIso] = filtered;
        } else {
          delete nextHabitLogs[targetDateIso];
        }
      }

      return {
        ...prev,
        workoutLogs: remainingLogs,
        habitLogs: nextHabitLogs,
      };
    });

    setCheckInNote('');
    showNotice(`Check-in de ${formatShortDatePt(targetDateIso)} desfeito`);
  };

  const handleFinishWorkout = () => {
    if (!activeSplit) return;
    const { totalSets, completedSets, volumeKg } = activeSplitStats;
    const elapsedSec = sessionElapsedRef.current;
    const durationMin =
      elapsedSec >= 20 ? Math.max(1, Math.round(elapsedSec / 60)) : undefined;

    const exerciseRecords: WorkoutExerciseRecord[] = [];
    let newPrCount = 0;

    for (const ex of activeSplit.exercises) {
      const candidateSets = ex.sets.some((s) => s.done)
        ? ex.sets.filter((s) => s.done)
        : ex.sets;
      let maxWeightKg = 0;
      let bestReps = 0;
      let bestSetVolume = 0;
      for (const s of candidateSets) {
        const w = parsePositiveNum(s.weight);
        const r = parsePositiveNum(s.reps);
        const vol = w * r;
        if (w > maxWeightKg || (w === maxWeightKg && r > bestReps)) {
          maxWeightKg = w;
          bestReps = r;
        }
        if (vol > bestSetVolume) bestSetVolume = Math.round(vol);
      }
      if (maxWeightKg > 0 || bestReps > 0) {
        exerciseRecords.push({
          exerciseName: ex.name.trim() || 'Exercício',
          maxWeightKg,
          bestReps,
          bestSetVolume,
        });
        const prevHist = exerciseHistoryMap.get(normalizeExerciseKey(ex.name));
        if (prevHist && prevHist.bestWeightKg > 0 && maxWeightKg > prevHist.bestWeightKg) {
          newPrCount += 1;
        }
      }
    }

    const logEntry: WorkoutSessionLog = {
      id: makePageItemId('wlog'),
      date: todayIso,
      splitId: activeSplit.id,
      splitName: activeSplit.name.trim() || 'Treino',
      totalSets,
      completedSets,
      totalVolumeKg: volumeKg,
      durationMin,
      mode: 'detailed',
      exerciseRecords: exerciseRecords.length > 0 ? exerciseRecords : undefined,
    };

    commit((prev) => {
      const nextSplits = prev.splits.map((sp) =>
        sp.id === activeSplit.id
          ? {
              ...sp,
              exercises: sp.exercises.map((ex) => ({
                ...ex,
                sets: ex.sets.map((s) => ({ ...s, done: false })),
              })),
            }
          : sp,
      );

      // Auto-mark matching Academia habit for today when finishing a workout
      const todayHabitsDone = new Set(prev.habitLogs[todayIso] ?? []);
      const todayGymHabits = prev.habits.filter(
        (h) => h.pillar === 'academia' && isHabitScheduledOnDow(h, todayDow),
      );
      for (const gh of todayGymHabits) {
        todayHabitsDone.add(gh.id);
      }

      const nextLogs = { ...prev.habitLogs };
      if (todayHabitsDone.size > 0) {
        nextLogs[todayIso] = Array.from(todayHabitsDone);
      }

      return {
        ...prev,
        splits: nextSplits,
        habitLogs: nextLogs,
        workoutLogs: [logEntry, ...prev.workoutLogs],
      };
    });

    setSessionRunning(false);
    setSessionResetToken((t) => t + 1);
    const prText = newPrCount > 0 ? ` · ${newPrCount} novo(s) PR` : '';
    const durText = durationMin ? ` · ${durationMin} min` : '';
    showNotice(`Treino "${logEntry.splitName}" registrado (${volumeKg} kg${durText}${prText})`);
  };

  const deleteWorkoutLog = (logId: string) => {
    commit((prev) => ({
      ...prev,
      workoutLogs: prev.workoutLogs.filter((l) => l.id !== logId),
    }));
  };

  /* ───────────── Render ───────────── */

  const visiblePillars =
    areaFilter === 'all'
      ? ROUTINE_PILLARS
      : ROUTINE_PILLARS.filter((p) => p.id === areaFilter);

  const areaLabel =
    areaFilter === 'all'
      ? 'Área: Todas'
      : `Área: ${ROUTINE_PILLARS.find((p) => p.id === areaFilter)?.label ?? ''}`;

  return (
    <div className="spec-page-scroll">
      <div className="spec-page-container routine-container">
        <header className="spec-page-header routine-header">
          <div className="spec-page-title-row">
            <input
              type="text"
              className="spec-title-input"
              value={note.title}
              placeholder="Treinos & Rotina"
              onChange={(e) => onUpdateTitle(e.target.value)}
              aria-label="Título da rotina"
            />

            <div className="routine-header-right">
              <div
                className="segmented-control"
                role="tablist"
                aria-label="Seções de treinos e rotina"
              >
                {(
                  [
                    { id: 'today', label: 'Hoje' },
                    { id: 'gym', label: 'Academia' },
                    { id: 'history', label: 'Histórico' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === item.id}
                    className={`segmented-btn${tab === item.id ? ' segmented-btn--active' : ''}`}
                    onClick={() => setTab(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="cascade-wrap" ref={pageMenuRef}>
                <button
                  type="button"
                  className={`icon-btn${openMenu === 'page' ? ' icon-btn--active' : ''}`}
                  aria-label="Opções de Treinos & Rotina"
                  aria-expanded={openMenu === 'page'}
                  onClick={() =>
                    setOpenMenu((prev) => (prev === 'page' ? null : 'page'))
                  }
                >
                  <MoreHorizontalIcon size={16} />
                </button>

                {openMenu === 'page' && (
                  <div
                    className="cascade-menu cascade-menu--right cascade-menu--compact"
                    role="menu"
                    aria-label="Opções da página"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      className="cascade-item"
                      onClick={() => {
                        setOpenMenu(null);
                        onCreateSubpage();
                      }}
                    >
                      <FilePlusIcon size={13} />
                      <span>Criar subpágina</span>
                    </button>
                    {activeSplit && (
                      <button
                        type="button"
                        role="menuitem"
                        className="cascade-item"
                        onClick={() => {
                          setOpenMenu(null);
                          resetActiveSplitSets();
                        }}
                      >
                        <DumbbellIcon size={13} />
                        <span>Desmarcar séries</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="routine-subtitle-row">
            <span className="routine-subtitle">
              {todayDoneCount}/{todayHabits.length} rotinas hoje · {data.workoutLogs.length}{' '}
              {data.workoutLogs.length === 1 ? 'treino registrado' : 'treinos registrados'}
            </span>
            {statusNotice && (
              <span className="routine-status-notice" role="status">
                {statusNotice}
              </span>
            )}
          </div>
        </header>

        {/* ───────────── TAB 1: HOJE (ROTINAS) ───────────── */}
        {tab === 'today' && (
          <div className="routine-body">
            <div className="routine-week-bar">
              <button
                type="button"
                className="icon-btn"
                title="Semana anterior"
                aria-label="Semana anterior"
                onClick={() => setSelectedDate((d) => shiftIsoDays(d, -7))}
              >
                <ArrowLeftIcon size={14} />
              </button>

              <div className="routine-week-strip" role="tablist" aria-label="Dias da semana">
                {weekDates.map((iso) => {
                  const dateObj = parseIsoLocal(iso);
                  const dow = dateObj.getDay() as WeekdayIndex;
                  const meta = WEEKDAY_SHORT[dow];
                  const isSelected = iso === selectedDate;
                  const isToday = iso === todayIso;
                  const scheduledForIso = data.habits.filter((h) =>
                    isHabitScheduledOnDow(h, dow),
                  );
                  const doneForIso = new Set(data.habitLogs[iso] ?? []);
                  const doneCountIso = scheduledForIso.filter((h) =>
                    doneForIso.has(h.id),
                  ).length;
                  const allDone =
                    scheduledForIso.length > 0 &&
                    doneCountIso === scheduledForIso.length;
                  const partialDone = doneCountIso > 0 && !allDone;

                  return (
                    <button
                      key={iso}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      className={`routine-day-pill${isSelected ? ' is-active' : ''}${
                        isToday ? ' is-today' : ''
                      }`}
                      onClick={() => setSelectedDate(iso)}
                    >
                      <span className="routine-day-short">{meta.short}</span>
                      <span className="routine-day-num">{dateObj.getDate()}</span>
                      <span
                        className={`routine-day-dot${
                          allDone ? ' is-full' : partialDone ? ' is-partial' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                  );
                })}
              </div>

              <div className="routine-week-nav-right">
                {selectedDate !== todayIso && (
                  <button
                    type="button"
                    className="spec-chip"
                    onClick={() => setSelectedDate(todayIso)}
                  >
                    Hoje
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  title="Próxima semana"
                  aria-label="Próxima semana"
                  onClick={() => setSelectedDate((d) => shiftIsoDays(d, 7))}
                >
                  <ArrowRightIcon size={14} />
                </button>
              </div>
            </div>

            <div className="routine-controls-row">
              <div className="routine-progress-inline">
                <div className="checklist-progress-track" aria-hidden="true">
                  <div
                    className="checklist-progress-fill"
                    style={{ width: `${dayPct}%` }}
                  />
                </div>
                <span className="checklist-progress-label">
                  {dayDoneCount}/{dayHabits.length} · {dayPct}%
                </span>
              </div>

              <div className="routine-controls-actions">
                <div className="cascade-wrap" ref={areaMenuRef}>
                  <button
                    type="button"
                    className={`folder-type-trigger${
                      areaFilter !== 'all' ? ' is-filtered' : ''
                    }`}
                    aria-expanded={openMenu === 'area'}
                    aria-haspopup="menu"
                    onClick={() =>
                      setOpenMenu((prev) => (prev === 'area' ? null : 'area'))
                    }
                  >
                    <span>{areaLabel}</span>
                    <ChevronDownIcon size={11} />
                  </button>

                  {openMenu === 'area' && (
                    <div
                      className="cascade-menu cascade-menu--right cascade-menu--compact"
                      role="menu"
                      aria-label="Filtrar rotinas por área"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        className={`cascade-item${
                          areaFilter === 'all' ? ' is-selected' : ''
                        }`}
                        onClick={() => {
                          setAreaFilter('all');
                          setOpenMenu(null);
                        }}
                      >
                        <span className="cascade-item-check">
                          {areaFilter === 'all' && <CheckIcon size={11} />}
                        </span>
                        <span>Todas</span>
                      </button>
                      {ROUTINE_PILLARS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          role="menuitem"
                          className={`cascade-item${
                            areaFilter === p.id ? ' is-selected' : ''
                          }`}
                          onClick={() => {
                            setAreaFilter(p.id);
                            setOpenMenu(null);
                          }}
                        >
                          <span className="cascade-item-check">
                            {areaFilter === p.id && <CheckIcon size={11} />}
                          </span>
                          <span>{p.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className="primary-mono-btn routine-new-btn"
                  onClick={() => setHabitCreateOpen((prev) => !prev)}
                >
                  <PlusIcon size={13} />
                  <span>Nova rotina</span>
                </button>
              </div>
            </div>

            {habitCreateOpen && (
              <form className="routine-inline-panel" onSubmit={handleCreateHabit}>
                {/* Android's back closes these forms, like Cancelar, while they are on screen. */}
                <BackLayer onBack={() => setHabitCreateOpen(false)} />
                <div className="routine-form-grid">
                  <input
                    type="text"
                    autoFocus
                    className="routine-input routine-input--grow"
                    placeholder="Nome da rotina (ex: Revisar inglês, Musculação…)"
                    value={newHabitTitle}
                    onChange={(e) => setNewHabitTitle(e.target.value)}
                  />
                  <select
                    className="routine-select"
                    value={newHabitPillar}
                    onChange={(e) => setNewHabitPillar(e.target.value as RoutinePillar)}
                    aria-label="Área da rotina"
                  >
                    {ROUTINE_PILLARS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="time"
                    className="routine-input routine-input--sm"
                    value={newHabitTime}
                    onChange={(e) => setNewHabitTime(e.target.value)}
                    aria-label="Horário (opcional)"
                  />
                  <input
                    type="number"
                    min={1}
                    max={600}
                    className="routine-input routine-input--xs"
                    placeholder="Min"
                    value={newHabitDuration}
                    onChange={(e) => setNewHabitDuration(e.target.value)}
                    aria-label="Duração em minutos"
                  />
                </div>

                <div className="routine-form-foot">
                  <div className="routine-weekday-pills" aria-label="Dias da semana">
                    {WEEKDAY_SHORT.map((d) => {
                      const on = newHabitDays.includes(d.idx);
                      return (
                        <button
                          key={d.idx}
                          type="button"
                          className={`routine-wday-btn${on ? ' is-on' : ''}`}
                          onClick={() =>
                            setNewHabitDays((prev) => toggleWeekdayInList(prev, d.idx))
                          }
                          title={d.short}
                        >
                          {d.letter}
                        </button>
                      );
                    })}
                  </div>
                  <div className="routine-form-btns">
                    <button
                      type="button"
                      className="spec-chip"
                      onClick={() => setHabitCreateOpen(false)}
                    >
                      Cancelar
                    </button>
                    <button type="submit" className="primary-mono-btn routine-save-btn">
                      Adicionar
                    </button>
                  </div>
                </div>
              </form>
            )}

            <div className="routine-pillar-list">
              {visiblePillars.map((pillar) => {
                const habitsHere = dayHabits
                  .filter((h) => h.pillar === pillar.id)
                  .sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99'));
                const showGymShortcut =
                  pillar.id === 'academia' && scheduledSplitForDay !== null;

                if (habitsHere.length === 0 && !showGymShortcut && areaFilter === 'all') {
                  return null;
                }

                return (
                  <section key={pillar.id} className="routine-section">
                    <div className="folder-section-head">
                      <span>
                        {pillar.label} ({habitsHere.length})
                      </span>
                    </div>

                    {showGymShortcut && scheduledSplitForDay && (
                      <div className="routine-gym-shortcut">
                        <span className="routine-gym-shortcut-text">
                          <DumbbellIcon size={13} />
                          <span>
                            {logsForSelectedDate.length > 0 ? (
                              <>
                                Treino concluído:{' '}
                                <strong>{logsForSelectedDate[0].splitName}</strong>
                              </>
                            ) : (
                              <>
                                Treino previsto:{' '}
                                <strong>{scheduledSplitForDay.name}</strong>
                              </>
                            )}
                          </span>
                        </span>
                        <div className="routine-gym-shortcut-actions">
                          {logsForSelectedDate.length === 0 ? (
                            <>
                              <button
                                type="button"
                                className="primary-mono-btn routine-shortcut-checkin-btn"
                                onClick={() =>
                                  handleQuickCheckIn(
                                    selectedDate,
                                    scheduledSplitForDay.id,
                                  )
                                }
                              >
                                <CheckIcon size={12} />
                                <span>Check-in</span>
                              </button>
                              <button
                                type="button"
                                className="spec-chip"
                                onClick={() => {
                                  commit((prev) => ({
                                    ...prev,
                                    activeSplitId: scheduledSplitForDay.id,
                                    gymViewMode: 'detailed',
                                  }));
                                  setTab('gym');
                                }}
                              >
                                Séries
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="spec-chip"
                              onClick={() => {
                                commit((prev) => ({
                                  ...prev,
                                  activeSplitId: scheduledSplitForDay.id,
                                }));
                                setTab('gym');
                              }}
                            >
                              Abrir treino
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {habitsHere.length === 0 ? (
                      <div className="folder-cat-empty">
                        <span>Nenhuma rotina prevista para este dia em {pillar.label}.</span>
                      </div>
                    ) : (
                      <div className="routine-rows">
                        {habitsHere.map((habit) => {
                          const isDone = doneSetForSelectedDay.has(habit.id);
                          const streak = computeHabitStreak(habit, data.habitLogs, todayIso);
                          const isEditing =
                            editingHabitId === habit.id && editHabitDraft !== null;

                          if (isEditing && editHabitDraft) {
                            return (
                              <form
                                key={habit.id}
                                className="routine-inline-panel"
                                onSubmit={saveEditHabit}
                              >
                                <BackLayer
                                  onBack={() => {
                                    setEditingHabitId(null);
                                    setEditHabitDraft(null);
                                  }}
                                />
                                <div className="routine-form-grid">
                                  <input
                                    type="text"
                                    autoFocus
                                    className="routine-input routine-input--grow"
                                    value={editHabitDraft.title}
                                    onChange={(e) =>
                                      setEditHabitDraft({
                                        ...editHabitDraft,
                                        title: e.target.value,
                                      })
                                    }
                                  />
                                  <select
                                    className="routine-select"
                                    value={editHabitDraft.pillar}
                                    onChange={(e) =>
                                      setEditHabitDraft({
                                        ...editHabitDraft,
                                        pillar: e.target.value as RoutinePillar,
                                      })
                                    }
                                  >
                                    {ROUTINE_PILLARS.map((p) => (
                                      <option key={p.id} value={p.id}>
                                        {p.label}
                                      </option>
                                    ))}
                                  </select>
                                  <input
                                    type="time"
                                    className="routine-input routine-input--sm"
                                    value={editHabitDraft.time}
                                    onChange={(e) =>
                                      setEditHabitDraft({
                                        ...editHabitDraft,
                                        time: e.target.value,
                                      })
                                    }
                                  />
                                  <input
                                    type="number"
                                    min={1}
                                    max={600}
                                    placeholder="Min"
                                    className="routine-input routine-input--xs"
                                    value={editHabitDraft.durationMin}
                                    onChange={(e) =>
                                      setEditHabitDraft({
                                        ...editHabitDraft,
                                        durationMin: e.target.value,
                                      })
                                    }
                                  />
                                </div>
                                <div className="routine-form-foot">
                                  <div className="routine-weekday-pills">
                                    {WEEKDAY_SHORT.map((d) => {
                                      const on = editHabitDraft.days.includes(d.idx);
                                      return (
                                        <button
                                          key={d.idx}
                                          type="button"
                                          className={`routine-wday-btn${on ? ' is-on' : ''}`}
                                          onClick={() =>
                                            setEditHabitDraft({
                                              ...editHabitDraft,
                                              days: toggleWeekdayInList(
                                                editHabitDraft.days,
                                                d.idx,
                                              ),
                                            })
                                          }
                                        >
                                          {d.letter}
                                        </button>
                                      );
                                    })}
                                  </div>
                                  <div className="routine-form-btns">
                                    <button
                                      type="button"
                                      className="spec-chip"
                                      onClick={() => {
                                        setEditingHabitId(null);
                                        setEditHabitDraft(null);
                                      }}
                                    >
                                      Cancelar
                                    </button>
                                    <button
                                      type="submit"
                                      className="primary-mono-btn routine-save-btn"
                                    >
                                      Salvar
                                    </button>
                                  </div>
                                </div>
                              </form>
                            );
                          }

                          return (
                            <div
                              key={habit.id}
                              className={`routine-row${isDone ? ' is-done' : ''}`}
                            >
                              <button
                                type="button"
                                className={`routine-check${isDone ? ' is-checked' : ''}`}
                                aria-label={
                                  isDone
                                    ? `Desmarcar ${habit.title}`
                                    : `Concluir ${habit.title}`
                                }
                                aria-pressed={isDone}
                                onClick={() => toggleHabitOnDate(habit.id, selectedDate)}
                              >
                                {isDone && <CheckIcon size={11} />}
                              </button>

                              <span className="routine-row-title">{habit.title}</span>

                              <span className="routine-row-meta">
                                {habit.time && <span>{habit.time}</span>}
                                {habit.durationMin && <span>{habit.durationMin} min</span>}
                                {streak > 0 && (
                                  <span className="routine-streak-badge">{streak}d</span>
                                )}
                              </span>

                              <span className="routine-row-actions">
                                <button
                                  type="button"
                                  className="ws-tree-act-btn"
                                  title="Editar rotina"
                                  aria-label={`Editar ${habit.title}`}
                                  onClick={() => startEditHabit(habit)}
                                >
                                  <EditIcon size={11} />
                                </button>
                                <button
                                  type="button"
                                  className="ws-tree-act-btn"
                                  title="Excluir rotina"
                                  aria-label={`Excluir ${habit.title}`}
                                  onClick={() => deleteHabit(habit.id)}
                                >
                                  <TrashIcon size={11} />
                                </button>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })}

              {dayHabits.length === 0 && (
                <div className="folder-empty-box">
                  Nenhuma rotina cadastrada para este dia. Clique em <strong>+ Nova rotina</strong> acima para começar.
                </div>
              )}
            </div>
          </div>
        )}

        {/* ───────────── TAB 2: ACADEMIA (TREINOS) ───────────── */}
        {tab === 'gym' && (
          <div className="routine-body">
            <div className="routine-gym-top">
              <div
                className="segmented-control"
                role="tablist"
                aria-label="Modo de registro da academia"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={gymMode === 'simple'}
                  className={`segmented-btn${
                    gymMode === 'simple' ? ' segmented-btn--active' : ''
                  }`}
                  onClick={() => setGymViewMode('simple')}
                >
                  Check-in
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={gymMode === 'detailed'}
                  className={`segmented-btn${
                    gymMode === 'detailed' ? ' segmented-btn--active' : ''
                  }`}
                  onClick={() => setGymViewMode('detailed')}
                >
                  Detalhado
                </button>
              </div>
              <span className="routine-gym-mode-hint">
                {gymMode === 'simple'
                  ? 'Presença rápida · conclua o dia em 1 toque'
                  : 'Fichas, séries, cargas e cronômetro'}
              </span>
            </div>

            <div className="routine-goal-bar">
              <div className="routine-goal-info">
                <span>
                  Meta semanal: <strong>{currentWeekWorkouts}/{weeklyGoal}</strong> treinos
                </span>
                <div className="routine-goal-track" aria-hidden="true">
                  <div
                    className="routine-goal-fill"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((currentWeekWorkouts / Math.max(1, weeklyGoal)) * 100),
                      )}%`,
                    }}
                  />
                </div>
              </div>
              <div className="routine-goal-stepper" aria-label="Ajustar meta semanal de treinos">
                <button
                  type="button"
                  className="spec-icon-mini"
                  disabled={weeklyGoal <= 1}
                  onClick={() =>
                    commit((prev) => ({
                      ...prev,
                      weeklyWorkoutGoal: Math.max(1, (prev.weeklyWorkoutGoal ?? 4) - 1),
                    }))
                  }
                  title="Diminuir meta semanal"
                  aria-label="Diminuir meta semanal"
                >
                  −
                </button>
                <button
                  type="button"
                  className="spec-icon-mini"
                  disabled={weeklyGoal >= 7}
                  onClick={() =>
                    commit((prev) => ({
                      ...prev,
                      weeklyWorkoutGoal: Math.min(7, (prev.weeklyWorkoutGoal ?? 4) + 1),
                    }))
                  }
                  title="Aumentar meta semanal"
                  aria-label="Aumentar meta semanal"
                >
                  +
                </button>
              </div>
            </div>

            {gymMode === 'simple' ? (
              <>
                <div className="routine-week-bar">
                  <button
                    type="button"
                    className="icon-btn"
                    title="Semana anterior"
                    aria-label="Semana anterior"
                    onClick={() => setSelectedDate((d) => shiftIsoDays(d, -7))}
                  >
                    <ArrowLeftIcon size={14} />
                  </button>

                  <div
                    className="routine-week-strip"
                    role="tablist"
                    aria-label="Dias de treino da semana"
                  >
                    {weekDates.map((iso) => {
                      const dateObj = parseIsoLocal(iso);
                      const dow = dateObj.getDay() as WeekdayIndex;
                      const meta = WEEKDAY_SHORT[dow];
                      const isSelected = iso === selectedDate;
                      const isToday = iso === todayIso;
                      const hasWorkout = workoutDaysSet.has(iso);

                      return (
                        <button
                          key={iso}
                          type="button"
                          role="tab"
                          aria-selected={isSelected}
                          className={`routine-day-pill${
                            isSelected ? ' is-active' : ''
                          }${isToday ? ' is-today' : ''}`}
                          onClick={() => setSelectedDate(iso)}
                        >
                          <span className="routine-day-short">{meta.short}</span>
                          <span className="routine-day-num">{dateObj.getDate()}</span>
                          <span
                            className={`routine-day-dot${
                              hasWorkout ? ' is-full' : ''
                            }`}
                            aria-hidden="true"
                          />
                        </button>
                      );
                    })}
                  </div>

                  <div className="routine-week-nav-right">
                    {selectedDate !== todayIso && (
                      <button
                        type="button"
                        className="spec-chip"
                        onClick={() => setSelectedDate(todayIso)}
                      >
                        Hoje
                      </button>
                    )}
                    <button
                      type="button"
                      className="icon-btn"
                      title="Próxima semana"
                      aria-label="Próxima semana"
                      onClick={() => setSelectedDate((d) => shiftIsoDays(d, 7))}
                    >
                      <ArrowRightIcon size={14} />
                    </button>
                  </div>
                </div>

                {logsForSelectedDate.length > 0 ? (
                  (() => {
                    const latestLog = logsForSelectedDate[0];
                    const isCheckInLog = latestLog.mode === 'checkin';
                    return (
                      <div className="routine-checkin-card routine-checkin-card--done">
                        <div className="routine-checkin-head">
                          <span className="routine-checkin-badge">
                            <CheckIcon size={13} />
                            <span>Dia concluído</span>
                          </span>
                          <span className="routine-checkin-date-tag">
                            {WEEKDAY_SHORT[selectedDow].short},{' '}
                            {formatShortDatePt(selectedDate)}
                            {selectedDate === todayIso ? ' · Hoje' : ''}
                          </span>
                        </div>

                        <div className="routine-checkin-summary">
                          <div className="routine-checkin-title">
                            {latestLog.splitName}
                          </div>
                          <p className="routine-checkin-summary-meta">
                            {isCheckInLog ? (
                              <>
                                Check-in concluído
                                {latestLog.notes ? ` · ${latestLog.notes}` : ''}
                              </>
                            ) : (
                              <>
                                {latestLog.completedSets}/{latestLog.totalSets}{' '}
                                séries ·{' '}
                                {latestLog.totalVolumeKg.toLocaleString('pt-BR')}{' '}
                                kg registrados
                              </>
                            )}
                          </p>
                        </div>

                        <div className="routine-checkin-done-actions">
                          {isCheckInLog && (
                            <button
                              type="button"
                              className="spec-chip"
                              onClick={() => handleUndoCheckIn(selectedDate)}
                            >
                              Desfazer check-in
                            </button>
                          )}
                          <button
                            type="button"
                            className="spec-chip"
                            onClick={() => {
                              if (
                                latestLog.splitId &&
                                data.splits.some(
                                  (sp) => sp.id === latestLog.splitId,
                                )
                              ) {
                                commit((prev) => ({
                                  ...prev,
                                  activeSplitId: latestLog.splitId,
                                  gymViewMode: 'detailed',
                                }));
                              } else {
                                setGymViewMode('detailed');
                              }
                            }}
                          >
                            Editar séries (Detalhado)
                          </button>
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <div className="routine-checkin-card">
                    <div className="routine-checkin-head">
                      <span className="routine-checkin-date-tag">
                        {WEEKDAY_SHORT[selectedDow].short},{' '}
                        {formatShortDatePt(selectedDate)}
                        {selectedDate === todayIso ? ' · Hoje' : ''}
                      </span>
                      {scheduledSplitForDay && (
                        <span className="routine-checkin-hint">
                          Previsto: {scheduledSplitForDay.name}
                        </span>
                      )}
                    </div>

                    <div className="routine-checkin-question">
                      Qual treino você vai concluir?
                    </div>

                    <div
                      className="routine-checkin-splits"
                      role="radiogroup"
                      aria-label="Selecionar ficha do check-in"
                    >
                      {data.splits.map((sp) => {
                        const selected = resolvedCheckInSplitId === sp.id;
                        return (
                          <button
                            key={sp.id}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            className={`spec-chip${
                              selected ? ' spec-chip--active' : ''
                            }`}
                            onClick={() => setCheckInSplitChoice(sp.id)}
                          >
                            {sp.name}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        role="radio"
                        aria-checked={resolvedCheckInSplitId === 'none'}
                        className={`spec-chip${
                          resolvedCheckInSplitId === 'none'
                            ? ' spec-chip--active'
                            : ''
                        }`}
                        onClick={() => setCheckInSplitChoice('none')}
                      >
                        Treino livre
                      </button>
                    </div>

                    <input
                      type="text"
                      className="routine-input routine-checkin-note"
                      value={checkInNote}
                      onChange={(e) => setCheckInNote(e.target.value)}
                      placeholder="Nota rápida (opcional — ex.: 45 min, cardio leve)"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleQuickCheckIn(
                            selectedDate,
                            resolvedCheckInSplitId === 'none'
                              ? null
                              : resolvedCheckInSplitId,
                            checkInNote,
                          );
                        }
                      }}
                    />

                    <div className="routine-checkin-actions">
                      <button
                        type="button"
                        className="primary-mono-btn routine-checkin-btn"
                        onClick={() =>
                          handleQuickCheckIn(
                            selectedDate,
                            resolvedCheckInSplitId === 'none'
                              ? null
                              : resolvedCheckInSplitId,
                            checkInNote,
                          )
                        }
                      >
                        <CheckIcon size={14} />
                        <span>Fazer check-in</span>
                      </button>
                      <button
                        type="button"
                        className="spec-chip"
                        onClick={() => {
                          if (
                            resolvedCheckInSplitId !== 'none' &&
                            data.splits.some(
                              (sp) => sp.id === resolvedCheckInSplitId,
                            )
                          ) {
                            commit((prev) => ({
                              ...prev,
                              activeSplitId: resolvedCheckInSplitId,
                              gymViewMode: 'detailed',
                            }));
                          } else {
                            setGymViewMode('detailed');
                          }
                        }}
                      >
                        Abrir séries (Detalhado)
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="routine-split-bar">
              <div className="routine-split-tabs" role="tablist" aria-label="Fichas de treino">
                {data.splits.map((sp) => {
                  const isActive = activeSplit?.id === sp.id;
                  return (
                    <button
                      key={sp.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className={`spec-chip${isActive ? ' spec-chip--active' : ''}`}
                      onClick={() =>
                        commit((prev) => ({ ...prev, activeSplitId: sp.id }))
                      }
                    >
                      {sp.name}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="spec-chip routine-add-split-btn"
                  onClick={() => setSplitCreateOpen((prev) => !prev)}
                >
                  <PlusIcon size={12} />
                  <span>Ficha</span>
                </button>
              </div>

              {activeSplit && (
                <div className="cascade-wrap" ref={splitMenuRef}>
                  <button
                    type="button"
                    className={`icon-btn${openMenu === 'split' ? ' icon-btn--active' : ''}`}
                    aria-label="Opções da ficha"
                    aria-expanded={openMenu === 'split'}
                    onClick={() =>
                      setOpenMenu((prev) => (prev === 'split' ? null : 'split'))
                    }
                  >
                    <MoreHorizontalIcon size={15} />
                  </button>

                  {openMenu === 'split' && (
                    <div
                      className="cascade-menu cascade-menu--right cascade-menu--compact"
                      role="menu"
                      aria-label="Opções da ficha"
                    >
                      <button
                        type="button"
                        role="menuitem"
                        className="cascade-item"
                        onClick={() => {
                          setOpenMenu(null);
                          window.requestAnimationFrame(() => {
                            splitTitleInputRef.current?.focus();
                            splitTitleInputRef.current?.select();
                          });
                        }}
                      >
                        <EditIcon size={12} />
                        <span>Renomear ficha</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="cascade-item cascade-item--danger"
                        onClick={() => {
                          setOpenMenu(null);
                          deleteActiveSplit();
                        }}
                      >
                        <TrashIcon size={12} />
                        <span>Excluir ficha</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {splitCreateOpen && (
              <form className="folder-inline-create" onSubmit={handleCreateSplit}>
                <BackLayer onBack={() => setSplitCreateOpen(false)} />
                <input
                  type="text"
                  autoFocus
                  placeholder="Nome da ficha (ex: Treino D — Braços)…"
                  value={newSplitName}
                  onChange={(e) => setNewSplitName(e.target.value)}
                />
                <button type="submit" className="primary-mono-btn folder-inline-save">
                  Criar ficha
                </button>
                <button
                  type="button"
                  className="spec-chip"
                  onClick={() => setSplitCreateOpen(false)}
                >
                  Cancelar
                </button>
              </form>
            )}

            {!activeSplit ? (
              <div className="folder-empty-box">
                Nenhuma ficha de treino criada. Clique em <strong>+ Ficha</strong> acima para montar seu treino.
              </div>
            ) : (
              <>
                <div className="routine-session-bar">
                  <div className="routine-session-top">
                    <input
                      ref={splitTitleInputRef}
                      type="text"
                      className="routine-split-title-input"
                      value={activeSplit.name}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateActiveSplit((sp) => ({ ...sp, name: val }));
                      }}
                      aria-label="Nome da ficha de treino"
                    />
                    <div className="routine-weekday-pills" aria-label="Dias da ficha">
                      {WEEKDAY_SHORT.map((d) => {
                        const on = activeSplit.days.includes(d.idx);
                        return (
                          <button
                            key={d.idx}
                            type="button"
                            className={`routine-wday-btn${on ? ' is-on' : ''}`}
                            title={d.short}
                            onClick={() =>
                              updateActiveSplit((sp) => ({
                                ...sp,
                                days: toggleWeekdayInList(sp.days, d.idx),
                              }))
                            }
                          >
                            {d.letter}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="routine-session-bottom">
                    <div className="routine-session-metrics">
                      <span>
                        Séries: <strong>{activeSplitStats.completedSets}/{activeSplitStats.totalSets}</strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Volume: <strong>{activeSplitStats.volumeKg} kg</strong>
                      </span>
                      <SessionDurationClock
                        running={sessionRunning}
                        resetToken={sessionResetToken}
                        elapsedRef={sessionElapsedRef}
                        onToggle={() => setSessionRunning((prev) => !prev)}
                      />
                    </div>

                    <div className="routine-session-actions">
                      <RestTimerControl
                        soundEnabled={restSoundEnabled}
                        onToggleSound={() =>
                          commit((prev) => ({
                            ...prev,
                            restSoundEnabled: !(prev.restSoundEnabled ?? true),
                          }))
                        }
                        onComplete={() => showNotice('Descanso concluído — próxima série!')}
                      />
                      <button
                        type="button"
                        className="primary-mono-btn routine-finish-btn"
                        onClick={handleFinishWorkout}
                      >
                        <CheckIcon size={13} />
                        <span>Finalizar treino</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div className="routine-exercise-list">
                  {activeSplit.exercises.map((ex) => {
                    const exHist = exerciseHistoryMap.get(normalizeExerciseKey(ex.name));
                    const liveMaxDoneWeight = ex.sets.reduce((best, s) => {
                      if (!s.done) return best;
                      return Math.max(best, parsePositiveNum(s.weight));
                    }, 0);
                    const isNewLivePr =
                      liveMaxDoneWeight > 0 &&
                      Boolean(exHist) &&
                      liveMaxDoneWeight > exHist!.bestWeightKg;

                    return (
                    <div key={ex.id} className="routine-ex-card">
                      <div className="routine-ex-head">
                        <input
                          type="text"
                          className="routine-ex-name"
                          value={ex.name}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateActiveSplit((sp) => ({
                              ...sp,
                              exercises: sp.exercises.map((item) =>
                                item.id === ex.id ? { ...item, name: val } : item,
                              ),
                            }));
                          }}
                          aria-label="Nome do exercício"
                        />
                        <input
                          type="text"
                          className="routine-ex-muscle"
                          placeholder="Grupo"
                          value={ex.muscle ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            updateActiveSplit((sp) => ({
                              ...sp,
                              exercises: sp.exercises.map((item) =>
                                item.id === ex.id
                                  ? { ...item, muscle: val || undefined }
                                  : item,
                              ),
                            }));
                          }}
                          aria-label="Grupo muscular"
                        />
                        <button
                          type="button"
                          className="ws-tree-act-btn"
                          title="Excluir exercício"
                          aria-label={`Excluir exercício ${ex.name}`}
                          onClick={() =>
                            updateActiveSplit((sp) => ({
                              ...sp,
                              exercises: sp.exercises.filter((item) => item.id !== ex.id),
                            }))
                          }
                        >
                          <TrashIcon size={12} />
                        </button>
                      </div>

                      <input
                        type="text"
                        className="routine-ex-notes"
                        placeholder="Observação / técnica ou carga alvo…"
                        value={ex.notes ?? ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateActiveSplit((sp) => ({
                            ...sp,
                            exercises: sp.exercises.map((item) =>
                              item.id === ex.id
                                ? { ...item, notes: val || undefined }
                                : item,
                            ),
                          }));
                        }}
                      />

                      {(exHist || isNewLivePr) && (
                        <div className="routine-ex-history-row">
                          {exHist && exHist.lastWeightKg > 0 && (
                            <span className="routine-ex-history-chip">
                              Última: {exHist.lastWeightKg} kg
                              {exHist.lastReps > 0 ? ` × ${exHist.lastReps}` : ''}
                            </span>
                          )}
                          {exHist && exHist.bestWeightKg > 0 && (
                            <span className="routine-ex-history-chip">
                              PR: {exHist.bestWeightKg} kg
                            </span>
                          )}
                          {isNewLivePr && (
                            <span className="routine-pr-badge">
                              <TrophyIcon size={11} />
                              <span>Novo PR ({liveMaxDoneWeight} kg)</span>
                            </span>
                          )}
                        </div>
                      )}

                      <div className="routine-sets-table" role="table" aria-label={`Séries de ${ex.name}`}>
                        <div className="routine-sets-head" role="row">
                          <span>Série</span>
                          <span>Carga (kg)</span>
                          <span>Reps</span>
                          <span aria-label="Feito" />
                          <span aria-label="Remover" />
                        </div>

                        {ex.sets.map((setItem, sIdx) => (
                          <div
                            key={setItem.id}
                            role="row"
                            className={`routine-set-row${setItem.done ? ' is-done' : ''}`}
                          >
                            <span className="routine-set-num">{sIdx + 1}</span>
                            <input
                              type="text"
                              inputMode="decimal"
                              className="routine-set-input"
                              placeholder="0"
                              value={setItem.weight}
                              aria-label={`Carga da série ${sIdx + 1} de ${ex.name}`}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateActiveSplit((sp) => ({
                                  ...sp,
                                  exercises: sp.exercises.map((item) =>
                                    item.id === ex.id
                                      ? {
                                          ...item,
                                          sets: item.sets.map((s) =>
                                            s.id === setItem.id ? { ...s, weight: val } : s,
                                          ),
                                        }
                                      : item,
                                  ),
                                }));
                              }}
                            />
                            <input
                              type="text"
                              inputMode="numeric"
                              className="routine-set-input"
                              placeholder="0"
                              value={setItem.reps}
                              aria-label={`Repetições da série ${sIdx + 1} de ${ex.name}`}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateActiveSplit((sp) => ({
                                  ...sp,
                                  exercises: sp.exercises.map((item) =>
                                    item.id === ex.id
                                      ? {
                                          ...item,
                                          sets: item.sets.map((s) =>
                                            s.id === setItem.id ? { ...s, reps: val } : s,
                                          ),
                                        }
                                      : item,
                                  ),
                                }));
                              }}
                            />
                            <button
                              type="button"
                              className={`routine-check${setItem.done ? ' is-checked' : ''}`}
                              aria-label={`Concluir série ${sIdx + 1} de ${ex.name}`}
                              aria-pressed={setItem.done}
                              onClick={() => {
                                if (!setItem.done && !sessionRunning) {
                                  setSessionRunning(true);
                                }
                                updateActiveSplit((sp) => ({
                                  ...sp,
                                  exercises: sp.exercises.map((item) =>
                                    item.id === ex.id
                                      ? {
                                          ...item,
                                          sets: item.sets.map((s) =>
                                            s.id === setItem.id
                                              ? { ...s, done: !s.done }
                                              : s,
                                          ),
                                        }
                                      : item,
                                  ),
                                }));
                              }}
                            >
                              {setItem.done && <CheckIcon size={11} />}
                            </button>
                            <button
                              type="button"
                              className="ws-tree-act-btn"
                              title="Remover série"
                              aria-label={`Remover série ${sIdx + 1}`}
                              onClick={() =>
                                updateActiveSplit((sp) => ({
                                  ...sp,
                                  exercises: sp.exercises.map((item) =>
                                    item.id === ex.id
                                      ? {
                                          ...item,
                                          sets: item.sets.filter((s) => s.id !== setItem.id),
                                        }
                                      : item,
                                  ),
                                }))
                              }
                            >
                              <CloseIcon size={10} />
                            </button>
                          </div>
                        ))}
                      </div>

                      <button
                        type="button"
                        className="routine-add-set-btn"
                        onClick={() =>
                          updateActiveSplit((sp) => ({
                            ...sp,
                            exercises: sp.exercises.map((item) => {
                              if (item.id !== ex.id) return item;
                              const prevSet = item.sets[item.sets.length - 1];
                              return {
                                ...item,
                                sets: [
                                  ...item.sets,
                                  {
                                    id: makePageItemId('set'),
                                    weight: prevSet?.weight ?? '',
                                    reps: prevSet?.reps ?? '10',
                                    done: false,
                                  },
                                ],
                              };
                            }),
                          }))
                        }
                      >
                        <PlusIcon size={11} />
                        <span>Série</span>
                      </button>
                    </div>
                  );
                })}
                </div>

                {exerciseCreateOpen ? (
                  <form className="routine-inline-panel" onSubmit={handleAddExercise}>
                    <BackLayer onBack={() => setExerciseCreateOpen(false)} />
                    <div className="routine-form-grid">
                      <input
                        type="text"
                        autoFocus
                        className="routine-input routine-input--grow"
                        placeholder="Nome do exercício (ex: Crucifixo)…"
                        value={newExName}
                        onChange={(e) => setNewExName(e.target.value)}
                      />
                      <input
                        type="text"
                        className="routine-input routine-input--md"
                        placeholder="Grupo muscular"
                        value={newExMuscle}
                        onChange={(e) => setNewExMuscle(e.target.value)}
                      />
                      <input
                        type="number"
                        min={1}
                        max={12}
                        className="routine-input routine-input--xs"
                        placeholder="Séries"
                        value={newExSets}
                        onChange={(e) => setNewExSets(e.target.value)}
                        aria-label="Quantidade de séries"
                      />
                      <input
                        type="text"
                        className="routine-input routine-input--xs"
                        placeholder="Reps"
                        value={newExReps}
                        onChange={(e) => setNewExReps(e.target.value)}
                        aria-label="Repetições"
                      />
                    </div>
                    <div className="routine-form-btns">
                      <button
                        type="button"
                        className="spec-chip"
                        onClick={() => setExerciseCreateOpen(false)}
                      >
                        Cancelar
                      </button>
                      <button type="submit" className="primary-mono-btn routine-save-btn">
                        Adicionar exercício
                      </button>
                    </div>
                  </form>
                ) : (
                  <button
                    type="button"
                    className="spec-chip routine-add-ex-trigger"
                    onClick={() => setExerciseCreateOpen(true)}
                  >
                    <PlusIcon size={12} />
                    <span>Adicionar exercício</span>
                  </button>
                )}
              </>
            )}
              </>
            )}
          </div>
        )}

        {/* ───────────── TAB 3: HISTÓRICO & EVOLUÇÃO ───────────── */}
        {tab === 'history' && (
          <div className="routine-body">
            <div className="routine-kpi-grid">
              <div className="routine-kpi-card">
                <span className="routine-kpi-label">Sequência</span>
                <strong className="routine-kpi-val">
                  {historyStats.overallStreak}d
                </strong>
              </div>
              <div className="routine-kpi-card">
                <span className="routine-kpi-label">Treinos</span>
                <strong className="routine-kpi-val">
                  {data.workoutLogs.length}
                </strong>
              </div>
              <div className="routine-kpi-card">
                <span className="routine-kpi-label">Rotinas (7d)</span>
                <strong className="routine-kpi-val">
                  {historyStats.weekDone}/{historyStats.weekScheduled}
                </strong>
              </div>
              <div className="routine-kpi-card">
                <span className="routine-kpi-label">Volume total</span>
                <strong className="routine-kpi-val">
                  {historyStats.totalVolumeKg.toLocaleString('pt-BR')} kg
                </strong>
              </div>
            </div>

            <section className="routine-section">
              <div className="folder-section-head">
                <span>Consistência (últimos 28 dias)</span>
              </div>
              <div className="routine-heatmap" role="list" aria-label="Mapa de consistência de 28 dias">
                {historyStats.heatmap28.map((cell) => (
                  <div
                    key={cell.iso}
                    role="listitem"
                    className={`routine-heat-cell lv-${cell.level}`}
                    title={`${cell.label}: ${cell.doneCount}/${cell.scheduledCount} rotinas${
                      cell.workoutsCount > 0 ? ` · ${cell.workoutsCount} treino` : ''
                    }`}
                  />
                ))}
              </div>
            </section>

            <section className="routine-section">
              <div className="folder-section-head">
                <span>Equilíbrio por área (7 dias)</span>
              </div>
              <div className="routine-balance-list">
                {historyStats.pillarBalance.map((p) => (
                  <div key={p.id} className="routine-balance-row">
                    <span className="routine-balance-label">{p.label}</span>
                    <div className="checklist-progress-track" aria-hidden="true">
                      <div
                        className="checklist-progress-fill"
                        style={{ width: `${p.pct}%` }}
                      />
                    </div>
                    <span className="routine-balance-val">
                      {p.done}/{p.scheduled} ({p.pct}%)
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="routine-section">
              <div className="folder-section-head">
                <span>Sessões de treino registradas ({data.workoutLogs.length})</span>
              </div>
              {data.workoutLogs.length === 0 ? (
                <div className="folder-empty-box">
                  Nenhum treino registrado ainda. Na aba <strong>Academia</strong>, faça seu <strong>check-in</strong> ou finalize suas séries.
                </div>
              ) : (
                <div className="routine-log-list">
                  {data.workoutLogs.map((log) => (
                    <div key={log.id} className="routine-log-row">
                      <span className="routine-log-date">
                        {formatShortDatePt(log.date)}
                      </span>
                      <span className="routine-log-name">
                        {log.splitName}
                        {log.mode === 'checkin' && log.notes
                          ? ` · ${log.notes}`
                          : ''}
                      </span>
                      {log.mode === 'checkin' ? (
                        <span className="routine-log-checkin-pill">Check-in</span>
                      ) : (
                        <span className="routine-log-meta">
                          {log.completedSets}/{log.totalSets} séries ·{' '}
                          {log.totalVolumeKg.toLocaleString('pt-BR')} kg
                          {log.durationMin ? ` · ${log.durationMin} min` : ''}
                        </span>
                      )}
                      <button
                        type="button"
                        className="ws-tree-act-btn"
                        title="Excluir registro"
                        aria-label={`Excluir registro ${log.splitName}`}
                        onClick={() => deleteWorkoutLog(log.id)}
                      >
                        <TrashIcon size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        <SubpageFooterStrip
          subpages={childSubpages}
          onSelectNote={onSelectNote}
          onCreateSubpage={onCreateSubpage}
        />
      </div>
    </div>
  );
}
