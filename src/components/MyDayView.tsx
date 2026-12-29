import '../styles/finances.css';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useTodayIso } from '../hooks/useTodayIso';
import {
  addDays as calAddDays,
  collectCalendarPageItems,
  toggleCalendarItemInContent,
  type CalendarDayItem,
} from '../lib/calendar';
import {
  collectUpcomingFinances,
  formatMoney,
  formatMoneyParts,
  formatShortDateLabelPt,
  toggleFinanceOccurrencePaidInContent,
  type CurrencyCode,
} from '../lib/finances';
import {
  collectUpcomingEvents,
  formatCountdownLabel,
  formatEventShortDatePt,
} from '../lib/events';
import {
  getNotePageType,
  getTodayIso,
  makePageItemId,
  parseAgendaData,
  parseChecklistData,
  parseKanbanData,
  parseMatrixData,
  parseRoutineData,
  type WeekdayIndex,
  type WorkoutSessionLog,
} from '../lib/pageTypes';
import {
  STUDY_UPDATED_EVENT,
  collectWorkspaceStudyCards,
  formatStudyDuration,
  getStudyMetricsSummary,
  isCardDue,
  type StudyMetricsSummary,
} from '../lib/studySystem';
import { formatDuration } from '../lib/bookData';
import { describeDay, formatClock, minutesOf, type DayBlock } from '../lib/dayField';
import { listReadingNow } from '../lib/bookLinks';
import type { MyDaySection, Note } from '../types/note';
import { BookCover } from './BookCover';
import { DayField } from './DayField';
import { FinanceBadge } from './FinanceBadge';
import { CalendarGridIcon, CheckIcon, FlashcardsIcon, LockIcon, PlusIcon } from './Icons';

interface MyDayViewProps {
  notes: Note[];
  unlockedIds: Set<string>;
  onSelectNote: (id: string) => void;
  onUpdateNoteContent: (id: string, content: string) => void;
  onCreateQuickNote: () => void;
  onOpenCalendar?: () => void;
  onOpenFinances?: (noteId?: string) => void;
  onOpenEvents?: (noteId?: string) => void;
  onOpenBooks?: () => void;
  onOpenStudyDeck?: () => void;
  onNotify?: (msg: string) => void;
  /** Cards the user turned off in Settings. */
  hiddenSections?: readonly MyDaySection[];
}

const WEEKDAYS_PT = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
];

const MONTHS_PT = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

function parseIsoLocal(iso: string): Date {
  const parts = iso.split('-').map((n) => Number.parseInt(n, 10));
  return new Date(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1);
}

function formatFullDatePt(iso: string): string {
  const d = parseIsoLocal(iso);
  return `${WEEKDAYS_PT[d.getDay()]}, ${d.getDate()} de ${MONTHS_PT[d.getMonth()]}`;
}

/**
 * Counts today's remaining unchecked Agenda, Routine, Matrix ('do'), and priority Checklist items.
 */
export function countMyDayPendingItems(notes: Note[], unlockedIds: Set<string>): number {
  const todayIso = getTodayIso();
  const todayDow = parseIsoLocal(todayIso).getDay() as WeekdayIndex;
  let pending = 0;

  for (const n of notes) {
    if (n.archived) continue;
    if (n.lock && !unlockedIds.has(n.id)) continue;
    const pType = getNotePageType(n);

    if (pType === 'agenda') {
      const ag = parseAgendaData(n.content);
      pending += ag.events.filter((e) => e.date === todayIso && !e.done).length;
    } else if (pType === 'routine') {
      const rt = parseRoutineData(n.content);
      const doneSet = new Set(rt.habitLogs[todayIso] ?? []);
      for (const h of rt.habits) {
        if ((h.days.length === 0 || h.days.includes(todayDow)) && !doneSet.has(h.id)) {
          pending += 1;
        }
      }
    } else if (pType === 'matrix') {
      const mx = parseMatrixData(n.content);
      pending += mx.items.filter((it) => it.quadrant === 'do' && !it.done).length;
    } else if (pType === 'checklist') {
      const chk = parseChecklistData(n.content);
      for (const sec of chk.sections) {
        pending += sec.items.filter((it) => it.priority && !it.done).length;
      }
    }
  }

  return pending;
}

function formatShortDatePt(iso: string): string {
  const d = parseIsoLocal(iso);
  return `${d.getDate()}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

interface TimelineRow {
  key: string;
  noteId: string;
  noteTitle: string;
  title: string;
  detail?: string;
  start?: string;
  end?: string;
  allDay?: boolean;
  color?: string;
  done: boolean;
  /** Missing for events and cards, which are not ticked off here. */
  toggle?: () => void;
}

function useNowMinutes(): number {
  const read = () => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  };
  const [now, setNow] = useState(read);
  useEffect(() => {
    const id = window.setInterval(() => setNow(read()), 15_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

export function MyDayView({
  notes,
  unlockedIds,
  onSelectNote,
  onUpdateNoteContent,
  onCreateQuickNote,
  onOpenCalendar,
  onOpenFinances,
  onOpenEvents,
  onOpenBooks,
  onOpenStudyDeck,
  onNotify,
  hiddenSections = [],
}: MyDayViewProps) {
  const shows = (section: MyDaySection) => !hiddenSections.includes(section);
  // Follows midnight: an app left open overnight shows the new day.
  const todayIso = useTodayIso();
  const [studyMetrics, setStudyMetrics] = useState<StudyMetricsSummary>(() =>
    getStudyMetricsSummary(),
  );
  const [studyTick, setStudyTick] = useState(0);

  useEffect(() => {
    const sync = () => {
      setStudyMetrics(getStudyMetricsSummary());
      setStudyTick((t) => t + 1);
    };
    window.addEventListener(STUDY_UPDATED_EVENT, sync);
    return () => window.removeEventListener(STUDY_UPDATED_EVENT, sync);
  }, []);

  const studyCardsSummary = useMemo(() => {
    void studyTick;
    const all = collectWorkspaceStudyCards(notes, unlockedIds);
    const due = all.filter((c) => isCardDue(c.srs));
    return { dueCount: due.length };
  }, [notes, studyTick, unlockedIds]);
  const readingNow = useMemo(
    () =>
      listReadingNow(
        notes.filter(
          (n) =>
            !n.archived &&
            !n.trashedAt &&
            getNotePageType(n) === 'book' &&
            (!n.lock || unlockedIds.has(n.id)),
        ),
        3,
      ),
    [notes, unlockedIds],
  );
  const financesOverview = useMemo(
    () => collectUpcomingFinances(notes, unlockedIds, todayIso, 7),
    [notes, unlockedIds, todayIso],
  );
  const eventsOverview = useMemo(
    () => collectUpcomingEvents(notes, unlockedIds, todayIso, 14),
    [notes, unlockedIds, todayIso],
  );
  const todayDow = useMemo(
    () => parseIsoLocal(todayIso).getDay() as WeekdayIndex,
    [todayIso],
  );

  const summary = useMemo(() => {
    const unlockedActive = notes.filter(
      (n) => !n.archived && (!n.lock || unlockedIds.has(n.id)),
    );
    const lockedCount = notes.filter(
      (n) => !n.archived && Boolean(n.lock) && !unlockedIds.has(n.id),
    ).length;

    const agendaItems: {
      noteId: string;
      noteTitle: string;
      eventId: string;
      startTime: string;
      endTime?: string;
      title: string;
      tag: string;
      done: boolean;
    }[] = [];

    const routineHabits: {
      noteId: string;
      noteTitle: string;
      habitId: string;
      title: string;
      time?: string;
      done: boolean;
    }[] = [];

    const routineWorkouts: {
      noteId: string;
      noteTitle: string;
      scheduledSplitId: string;
      scheduledSplitName: string;
      completedToday: boolean;
      completedSplitName?: string;
    }[] = [];

    const matrixItems: {
      noteId: string;
      noteTitle: string;
      itemId: string;
      text: string;
      done: boolean;
    }[] = [];

    const checklistItems: {
      noteId: string;
      noteTitle: string;
      secId: string;
      itemId: string;
      text: string;
      done: boolean;
    }[] = [];

    const kanbanCards: {
      noteId: string;
      noteTitle: string;
      colTitle: string;
      cardId: string;
      title: string;
      priority: string;
      dueDate?: string;
    }[] = [];

    for (const n of unlockedActive) {
      const pType = getNotePageType(n);
      const nTitle = n.title.trim() || 'Sem título';

      if (pType === 'agenda') {
        const ag = parseAgendaData(n.content);
        for (const evt of ag.events) {
          if (evt.date !== todayIso) continue;
          agendaItems.push({
            noteId: n.id,
            noteTitle: nTitle,
            eventId: evt.id,
            startTime: evt.startTime,
            endTime: evt.endTime,
            title: evt.title,
            tag: evt.tag,
            done: evt.done,
          });
        }
      } else if (pType === 'routine') {
        const rt = parseRoutineData(n.content);
        const doneSet = new Set(rt.habitLogs[todayIso] ?? []);
        for (const h of rt.habits) {
          if (h.days.length === 0 || h.days.includes(todayDow)) {
            routineHabits.push({
              noteId: n.id,
              noteTitle: nTitle,
              habitId: h.id,
              title: h.title,
              time: h.time,
              done: doneSet.has(h.id),
            });
          }
        }
        const scheduledSplit = rt.splits.find((sp) => sp.days.includes(todayDow));
        const todayLog = rt.workoutLogs.find((l) => l.date === todayIso);
        if (scheduledSplit || todayLog) {
          routineWorkouts.push({
            noteId: n.id,
            noteTitle: nTitle,
            scheduledSplitId: scheduledSplit?.id ?? rt.splits[0]?.id ?? '',
            scheduledSplitName: scheduledSplit?.name ?? rt.splits[0]?.name ?? 'Treino',
            completedToday: Boolean(todayLog),
            completedSplitName: todayLog?.splitName,
          });
        }
      } else if (pType === 'matrix') {
        const mx = parseMatrixData(n.content);
        for (const it of mx.items) {
          if (it.quadrant === 'do') {
            matrixItems.push({
              noteId: n.id,
              noteTitle: nTitle,
              itemId: it.id,
              text: it.text,
              done: it.done,
            });
          }
        }
      } else if (pType === 'checklist') {
        const chk = parseChecklistData(n.content);
        for (const sec of chk.sections) {
          for (const it of sec.items) {
            if (it.priority) {
              checklistItems.push({
                noteId: n.id,
                noteTitle: nTitle,
                secId: sec.id,
                itemId: it.id,
                text: it.text,
                done: it.done,
              });
            }
          }
        }
      } else if (pType === 'kanban') {
        const kb = parseKanbanData(n.content);
        kb.columns.forEach((col, colIdx) => {
          const isLast = colIdx === kb.columns.length - 1;
          if (isLast) return;
          for (const card of col.cards) {
            if (card.priority === 'high' || card.dueDate === todayIso) {
              kanbanCards.push({
                noteId: n.id,
                noteTitle: nTitle,
                colTitle: col.title,
                cardId: card.id,
                title: card.title,
                priority: card.priority,
                dueDate: card.dueDate,
              });
            }
          }
        });
      }
    }

    agendaItems.sort((a, b) => a.startTime.localeCompare(b.startTime));

    const calendarToday: CalendarDayItem[] = collectCalendarPageItems(notes, unlockedIds, todayIso, todayIso);
    const overdueTasks: CalendarDayItem[] = collectCalendarPageItems(
      notes,
      unlockedIds,
      calAddDays(todayIso, -30),
      calAddDays(todayIso, -1),
    ).filter((it) => it.kind === 'task' && !it.done);
    const calendarTasks = calendarToday.filter((it) => it.kind === 'task');

    type DayRow =
      | { source: 'agenda'; sortKey: string; item: (typeof agendaItems)[number] }
      | { source: 'calendar'; sortKey: string; item: CalendarDayItem };
    const dayRows: DayRow[] = [
      ...agendaItems.map((item) => ({ source: 'agenda' as const, sortKey: item.startTime, item })),
      ...calendarToday.map((item) => ({
        source: 'calendar' as const,
        sortKey: item.allDay || !item.start ? '00:00' : item.start,
        item,
      })),
    ].sort((a, b) => a.sortKey.localeCompare(b.sortKey));
    routineHabits.sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99'));
    matrixItems.sort((a, b) => Number(a.done) - Number(b.done));
    checklistItems.sort((a, b) => Number(a.done) - Number(b.done));

    const totalInteractive =
      calendarTasks.length +
      agendaItems.length +
      routineHabits.length +
      matrixItems.length +
      checklistItems.length;
    const totalDone =
      calendarTasks.filter((i) => i.done).length +
      agendaItems.filter((i) => i.done).length +
      routineHabits.filter((i) => i.done).length +
      matrixItems.filter((i) => i.done).length +
      checklistItems.filter((i) => i.done).length;

    return {
      lockedCount,
      agendaItems,
      dayRows,
      overdueTasks,
      routineHabits,
      routineWorkouts,
      matrixItems,
      checklistItems,
      kanbanCards,
      totalInteractive,
      totalDone,
      totalPending: totalInteractive - totalDone,
    };
  }, [notes, unlockedIds, todayIso, todayDow]);

  const toggleCalendarItem = (noteId: string, itemId: string, date: string) => {
    const target = notes.find((n) => n.id === noteId);
    if (!target) return;
    onUpdateNoteContent(noteId, toggleCalendarItemInContent(target.content, itemId, date));
  };

  const toggleFinancePaid = (noteId: string, itemId: string, date: string, title: string, wasPaid: boolean) => {
    const target = notes.find((n) => n.id === noteId);
    if (!target) return;
    onUpdateNoteContent(
      noteId,
      toggleFinanceOccurrencePaidInContent(target.content, itemId, date, todayIso),
    );
    if (!wasPaid) {
      onNotify?.(`Pago: ${title}`);
    }
  };

  const toggleAgendaEvent = (noteId: string, eventId: string) => {
    const target = notes.find((n) => n.id === noteId);
    if (!target) return;
    const ag = parseAgendaData(target.content);
    const next = {
      events: ag.events.map((e) => (e.id === eventId ? { ...e, done: !e.done } : e)),
    };
    onUpdateNoteContent(noteId, JSON.stringify(next));
  };

  const toggleRoutineHabit = (noteId: string, habitId: string) => {
    const target = notes.find((n) => n.id === noteId);
    if (!target) return;
    const rt = parseRoutineData(target.content);
    const daySet = new Set(rt.habitLogs[todayIso] ?? []);
    if (daySet.has(habitId)) daySet.delete(habitId);
    else daySet.add(habitId);
    const nextLogs = { ...rt.habitLogs };
    if (daySet.size > 0) nextLogs[todayIso] = Array.from(daySet);
    else delete nextLogs[todayIso];
    onUpdateNoteContent(noteId, JSON.stringify({ ...rt, habitLogs: nextLogs }));
  };

  const quickWorkoutCheckIn = (noteId: string, splitId: string, splitName: string) => {
    const target = notes.find((n) => n.id === noteId);
    if (!target) return;
    const rt = parseRoutineData(target.content);
    const logEntry: WorkoutSessionLog = {
      id: makePageItemId('wlog'),
      date: todayIso,
      splitId,
      splitName,
      totalSets: 0,
      completedSets: 0,
      totalVolumeKg: 0,
      mode: 'checkin',
    };
    const daySet = new Set(rt.habitLogs[todayIso] ?? []);
    for (const h of rt.habits) {
      if (
        h.pillar === 'academia' &&
        (h.days.length === 0 || h.days.includes(todayDow))
      ) {
        daySet.add(h.id);
      }
    }
    const nextLogs = { ...rt.habitLogs };
    if (daySet.size > 0) nextLogs[todayIso] = Array.from(daySet);

    onUpdateNoteContent(
      noteId,
      JSON.stringify({
        ...rt,
        habitLogs: nextLogs,
        workoutLogs: [logEntry, ...rt.workoutLogs],
      }),
    );
    onNotify?.(`Check-in concluído: ${splitName}`);
  };

  const toggleMatrixItem = (noteId: string, itemId: string) => {
    const target = notes.find((n) => n.id === noteId);
    if (!target) return;
    const mx = parseMatrixData(target.content);
    const next = {
      items: mx.items.map((it) => (it.id === itemId ? { ...it, done: !it.done } : it)),
    };
    onUpdateNoteContent(noteId, JSON.stringify(next));
  };

  const toggleChecklistItem = (noteId: string, secId: string, itemId: string) => {
    const target = notes.find((n) => n.id === noteId);
    if (!target) return;
    const chk = parseChecklistData(target.content);
    const next = {
      sections: chk.sections.map((sec) =>
        sec.id === secId
          ? {
              ...sec,
              items: sec.items.map((it) =>
                it.id === itemId ? { ...it, done: !it.done } : it,
              ),
            }
          : sec,
      ),
    };
    onUpdateNoteContent(noteId, JSON.stringify(next));
  };

  const nowMinutes = useNowMinutes();
  const [pointed, setPointed] = useState<string | null>(null);

  const timeline = useMemo<TimelineRow[]>(() => {
    const rows: TimelineRow[] = [];
    if (!hiddenSections.includes('agenda')) {
      for (const row of summary.dayRows) {
        if (row.source === 'agenda') {
          const it = row.item;
          rows.push({
            key: `a-${it.noteId}-${it.eventId}`,
            noteId: it.noteId,
            noteTitle: it.noteTitle,
            title: it.title,
            start: it.startTime,
            end: it.endTime,
            done: it.done,
            toggle: () => toggleAgendaEvent(it.noteId, it.eventId),
          });
        } else {
          const it = row.item;
          rows.push({
            key: it.key,
            noteId: it.noteId,
            noteTitle: it.noteTitle,
            title: it.title,
            detail: it.location,
            start: it.allDay ? undefined : it.start,
            end: it.end,
            allDay: it.allDay || !it.start,
            color: it.color,
            done: it.done,
            toggle:
              it.kind === 'task'
                ? () => toggleCalendarItem(it.noteId, it.itemId, it.seriesDate)
                : undefined,
          });
        }
      }
    }
    if (!hiddenSections.includes('routine')) {
      for (const h of summary.routineHabits) {
        if (!h.time) continue;
        rows.push({
          key: `h-${h.noteId}-${h.habitId}`,
          noteId: h.noteId,
          noteTitle: h.noteTitle,
          title: h.title,
          start: h.time,
          done: h.done,
          toggle: () => toggleRoutineHabit(h.noteId, h.habitId),
        });
      }
    }
    return rows.sort((a, b) => (a.start ?? '').localeCompare(b.start ?? ''));
    // The toggles read the notes of the render that built the row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary, hiddenSections]);

  const blocks = useMemo<DayBlock[]>(
    () =>
      timeline.flatMap((r) =>
        r.start ? [{ key: r.key, title: r.title, start: r.start, end: r.end, color: r.color }] : [],
      ),
    [timeline],
  );

  const loose: TimelineRow[] = [
    ...(shows('routine')
      ? summary.routineHabits
          .filter((h) => !h.time)
          .map((h) => ({
            key: `h-${h.noteId}-${h.habitId}`,
            noteId: h.noteId,
            noteTitle: h.noteTitle,
            title: h.title,
            done: h.done,
            toggle: () => toggleRoutineHabit(h.noteId, h.habitId),
          }))
      : []),
    ...(shows('matrix')
      ? summary.matrixItems.map((it) => ({
          key: `m-${it.noteId}-${it.itemId}`,
          noteId: it.noteId,
          noteTitle: it.noteTitle,
          title: it.text,
          done: it.done,
          toggle: () => toggleMatrixItem(it.noteId, it.itemId),
        }))
      : []),
    ...(shows('highlights')
      ? [
          ...summary.checklistItems.map((it) => ({
            key: `c-${it.noteId}-${it.itemId}`,
            noteId: it.noteId,
            noteTitle: it.noteTitle,
            title: it.text,
            done: it.done,
            toggle: () => toggleChecklistItem(it.noteId, it.secId, it.itemId),
          })),
          ...summary.kanbanCards.map((c) => ({
            key: `k-${c.noteId}-${c.cardId}`,
            noteId: c.noteId,
            noteTitle: c.noteTitle,
            title: c.title,
            detail: c.colTitle,
            done: false,
          })),
        ]
      : []),
  ].sort((a, b) => Number(a.done) - Number(b.done));

  const renderRow = (row: TimelineRow) => (
    <li
      key={row.key}
      data-opens={`note:${row.noteId}`}
      className={`day-row${row.done ? ' is-done' : ''}${row.key === pointed ? ' is-pointed' : ''}`}
      onMouseEnter={row.start ? () => setPointed(row.key) : undefined}
      onMouseLeave={row.start ? () => setPointed(null) : undefined}
    >
      {row.toggle ? (
        <button
          type="button"
          className={`routine-check${row.done ? ' is-checked' : ''}`}
          onClick={row.toggle}
          aria-pressed={row.done}
          aria-label={`Concluir ${row.title || 'item sem título'}`}
        >
          {row.done && <CheckIcon size={12} />}
        </button>
      ) : (
        <span
          className="day-row-dot"
          style={row.color ? ({ '--dot': row.color } as CSSProperties) : undefined}
          aria-hidden="true"
        />
      )}
      {(row.start || row.allDay) && (
        <span className="day-row-time">{row.start ?? 'dia todo'}</span>
      )}
      <span className="day-row-text">
        {row.title || 'Sem título'}
        {row.detail && <span className="day-row-detail">{row.detail}</span>}
      </span>
      <button type="button" className="day-row-source" onClick={() => onSelectNote(row.noteId)}>
        {row.noteTitle}
      </button>
    </li>
  );

  // The "now" line sits before the first row that has not started yet.
  const nowIndex = timeline.findIndex((r) => (minutesOf(r.start) ?? -1) > nowMinutes);
  const nowLine = (
    <li key="now" className="day-now" aria-hidden="true">
      <span>{formatClock(nowMinutes)}</span>
    </li>
  );

  const goalDots = Math.max(1, Math.round(studyMetrics.dailyGoalMin / 10));
  const studiedDots = Math.floor(studyMetrics.todayMinutes / 10);
  const showsToday = shows('agenda') || shows('routine');
  const showsLoose = shows('routine') || shows('matrix') || shows('highlights');
  const workouts = shows('routine') ? summary.routineWorkouts : [];
  const reading = shows('reading') ? readingNow : [];
  const showFinances = shows('finances') && financesOverview.pageCount > 0;
  const showEvents = shows('events') && eventsOverview.eventCount > 0;
  const financeCurrencies = (
    Object.entries(financesOverview.remainingByCurrency) as [CurrencyCode, number][]
  );
  const primaryFinanceCurrency: CurrencyCode = financeCurrencies[0]?.[0] ?? 'BRL';
  const primaryFinanceRemaining = financeCurrencies[0]?.[1] ?? 0;
  const primaryFinanceParts = formatMoneyParts(primaryFinanceRemaining, primaryFinanceCurrency);
  const hasAside = workouts.length > 0 || reading.length > 0 || showFinances || showEvents || shows('study');

  return (
    <div className="spec-page-scroll">
      <div className="myday-view">
        <header className="day-head">
          <div>
            <h1 className="day-title">{formatFullDatePt(todayIso)}</h1>
            <p className="day-lead">
              {showsToday && `${describeDay(blocks, nowMinutes)} `}
              {summary.totalPending > 0
                ? `${summary.totalPending} ${summary.totalPending === 1 ? 'item por fazer' : 'itens por fazer'}.`
                : summary.totalInteractive > 0 && 'Tudo feito por hoje.'}
            </p>
          </div>
          <div className="day-head-actions">
            {onOpenCalendar && (
              <button type="button" className="spec-ghost-btn" onClick={onOpenCalendar} title="Abrir o calendário (Alt+C)">
                <CalendarGridIcon size={14} />
                <span>Calendário</span>
              </button>
            )}
            <button type="button" className="spec-primary-btn" onClick={onCreateQuickNote}>
              <PlusIcon size={14} />
              <span>Nova nota</span>
            </button>
          </div>
        </header>

        {showsToday && (
          <DayField
            blocks={blocks}
            nowMinutes={nowMinutes}
            highlighted={pointed}
            onHighlight={setPointed}
            onSelect={(key) => {
              const row = timeline.find((r) => r.key === key);
              if (row) onSelectNote(row.noteId);
            }}
          />
        )}

        {summary.lockedCount > 0 && (
          <p className="day-locked">
            <LockIcon size={12} />
            <span>
              {summary.lockedCount}{' '}
              {summary.lockedCount === 1
                ? 'página protegida por PIN fica fora daqui até ser desbloqueada.'
                : 'páginas protegidas por PIN ficam fora daqui até serem desbloqueadas.'}
            </span>
          </p>
        )}

        <div className={`day-columns${hasAside ? '' : ' day-columns--single'}`}>
          <div className="day-main">
            {shows('overdue') && summary.overdueTasks.length > 0 && (
              <section className="day-section day-section--late">
                <h2>Atrasadas</h2>
                <ul className="day-list">
                  {summary.overdueTasks.map((it) => (
                    <li key={it.key} className="day-row" data-opens={`note:${it.noteId}`}>
                      <button
                        type="button"
                        className="routine-check"
                        onClick={() => toggleCalendarItem(it.noteId, it.itemId, it.seriesDate)}
                        aria-label={`Concluir tarefa ${it.title}`}
                      />
                      <span className="day-row-time">{formatShortDatePt(it.date)}</span>
                      <span className="day-row-text">{it.title || 'Sem título'}</span>
                      <button type="button" className="day-row-source" onClick={() => onSelectNote(it.noteId)}>
                        {it.noteTitle}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {showsToday && (
              <section className="day-section">
                <h2>Hoje</h2>
                {timeline.length === 0 ? (
                  <p className="day-empty">
                    O dia está livre. Eventos do calendário, das páginas Agenda e rotinas com horário aparecem aqui.
                  </p>
                ) : (
                  <ul className="day-list">
                    {timeline.map((row, i) => (i === nowIndex ? [nowLine, renderRow(row)] : renderRow(row)))}
                    {nowIndex === -1 && nowLine}
                  </ul>
                )}
              </section>
            )}

            {showsLoose && (
              <section className="day-section">
                <h2>Sem hora marcada</h2>
                {loose.length === 0 ? (
                  <p className="day-empty">
                    Marque um item de checklist como prioridade, ou um cartão do Kanban como alta, para ele aparecer aqui.
                  </p>
                ) : (
                  <ul className="day-list">{loose.map(renderRow)}</ul>
                )}
              </section>
            )}
          </div>

          {hasAside && (
            <aside className="day-aside">
              {showFinances && (
                <section className="day-section">
                  <h2>
                    Gastos & Assinaturas
                    {financesOverview.primaryNoteId && (
                      <button
                        type="button"
                        className="day-row-source"
                        data-opens="screen:finances"
                        onClick={() =>
                          onOpenFinances
                            ? onOpenFinances(financesOverview.primaryNoteId!)
                            : onSelectNote(financesOverview.primaryNoteId!)
                        }
                      >
                        Abrir
                      </button>
                    )}
                  </h2>

                  <div className="day-fin-header-total">
                    <span className="day-fin-amount">
                      {primaryFinanceParts.symbol}
                      {primaryFinanceCurrency === 'USD' ? '' : ' '}
                      {primaryFinanceParts.whole}
                      <span className="day-fin-amount-dec">{primaryFinanceParts.decimal}</span>
                    </span>
                    <span className="day-fin-sub">
                      {primaryFinanceRemaining > 0 ? 'restante no mês' : 'tudo pago no mês'}
                    </span>
                  </div>

                  {financesOverview.entries.length === 0 ? (
                    <p className="day-empty">Nenhuma cobrança nos próximos 7 dias.</p>
                  ) : (
                    <ul className="day-fin-list">
                      {financesOverview.entries.slice(0, 5).map((entry) => {
                        const occ = entry.occurrence;
                        const isOverdue = occ.status === 'overdue';
                        const dateText = formatShortDateLabelPt(occ.date, todayIso);
                        return (
                          <li
                            key={entry.key}
                            className={`day-fin-item${occ.paid ? ' is-paid' : ''}`}
                            data-opens="screen:finances"
                          >
                            <button
                              type="button"
                              className={`routine-check${occ.paid ? ' is-checked' : ''}`}
                              onClick={() =>
                                toggleFinancePaid(
                                  entry.noteId,
                                  occ.item.id,
                                  occ.date,
                                  occ.item.name,
                                  occ.paid,
                                )
                              }
                              aria-pressed={occ.paid}
                              aria-label={
                                occ.paid
                                  ? `Desmarcar ${occ.item.name} como paga`
                                  : `Marcar ${occ.item.name} como paga`
                              }
                            >
                              {occ.paid && <CheckIcon size={12} />}
                            </button>
                            <FinanceBadge item={occ.item} size="xs" />
                            <button
                              type="button"
                              className="day-fin-item-main"
                              onClick={() =>
                                onOpenFinances
                                  ? onOpenFinances(entry.noteId)
                                  : onSelectNote(entry.noteId)
                              }
                            >
                              <span className="day-fin-item-name">{occ.item.name}</span>
                              <span className={`day-fin-item-meta${isOverdue ? ' is-overdue' : ''}`}>
                                {isOverdue ? `Vencida · ${dateText}` : dateText}
                                {occ.installmentTotal
                                  ? ` · ${occ.installmentIndex}/${occ.installmentTotal}`
                                  : ''}
                              </span>
                            </button>
                            <span className="day-fin-item-val">
                              {formatMoney(occ.amountCents, entry.currency)}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              )}

              {showEvents && eventsOverview.primaryEvent && (
                <section className="day-section">
                  <h2>
                    Eventos &amp; Prazos
                    <button
                      type="button"
                      className="day-row-source"
                      data-opens="screen:events"
                      onClick={() =>
                        onOpenEvents
                          ? onOpenEvents(eventsOverview.primaryEvent!.noteId)
                          : onSelectNote(eventsOverview.primaryEvent!.noteId)
                      }
                    >
                      Abrir
                    </button>
                  </h2>

                  <div className="day-ev-head">
                    <span className="day-ev-countdown">
                      {formatCountdownLabel(eventsOverview.primaryEvent.countdownDays)}
                    </span>
                    <span className="day-ev-meta">
                      {eventsOverview.primaryEvent.title}
                      {eventsOverview.primaryEvent.venueName
                        ? ` · ${eventsOverview.primaryEvent.venueName}`
                        : ''}
                    </span>
                  </div>

                  {eventsOverview.entries.length === 0 ? (
                    <p className="day-empty">Sem prazos ou parcelas nos próximos 14 dias.</p>
                  ) : (
                    <ul className="day-ev-list">
                      {eventsOverview.entries.slice(0, 4).map((entry) => (
                        <li key={entry.key}>
                          <button
                            type="button"
                            className="day-ev-item"
                            data-opens="screen:events"
                            onClick={() =>
                              onOpenEvents
                                ? onOpenEvents(entry.noteId)
                                : onSelectNote(entry.noteId)
                            }
                          >
                            <span className="day-ev-item-main">
                              <span className="day-ev-item-name">{entry.title}</span>
                              <span className={`day-ev-item-meta${entry.overdue ? ' is-overdue' : ''}`}>
                                {entry.overdue
                                  ? `Atrasado · ${formatEventShortDatePt(entry.date)}`
                                  : formatEventShortDatePt(entry.date)}
                                {entry.subtitle ? ` · ${entry.subtitle}` : ''}
                              </span>
                            </span>
                            {entry.amountCents !== undefined && (
                              <span className="day-ev-item-val">
                                {formatMoney(entry.amountCents, entry.currency)}
                              </span>
                            )}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}

              {workouts.length > 0 && (
                <section className="day-section">
                  <h2>Treino</h2>
                  {workouts.map((wk) => (
                    <div key={wk.noteId} className="day-workout" data-opens={`note:${wk.noteId}`}>
                      <button type="button" className="day-workout-name" onClick={() => onSelectNote(wk.noteId)}>
                        {wk.completedToday ? wk.completedSplitName : wk.scheduledSplitName}
                      </button>
                      {wk.completedToday ? (
                        <span className="day-workout-done">
                          <CheckIcon size={12} /> Feito
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="spec-ghost-btn"
                          onClick={() => quickWorkoutCheckIn(wk.noteId, wk.scheduledSplitId, wk.scheduledSplitName)}
                        >
                          Fazer check-in
                        </button>
                      )}
                    </div>
                  ))}
                </section>
              )}

              {reading.length > 0 && (
                <section className="day-section">
                  <h2>
                    Lendo agora
                    {onOpenBooks && (
                      <button type="button" className="day-row-source" data-opens="screen:books" onClick={onOpenBooks}>
                        Ver estante
                      </button>
                    )}
                  </h2>
                  {reading.map((book) => (
                    <button
                      key={book.noteId}
                      type="button"
                      className="day-book"
                      data-opens={`note:${book.noteId}`}
                      onClick={() => onSelectNote(book.noteId)}
                      title={`Continuar ${book.title}`}
                    >
                      <BookCover src={book.coverSrc} title={book.title} author={book.author} size="xs" />
                      <span className="day-book-text">
                        <strong>{book.title}</strong>
                        {book.author && <span>{book.author}</span>}
                        <span className="day-book-meter" aria-hidden="true">
                          <span style={{ width: `${Math.round(book.progress * 100)}%` }} />
                        </span>
                        <span>
                          {Math.round(book.progress * 100)}%
                          {book.secondsLeft !== null && `, faltam ${formatDuration(book.secondsLeft)}`}
                        </span>
                      </span>
                    </button>
                  ))}
                </section>
              )}

              {shows('study') && (
                <section className="day-section">
                  <h2>Estudo</h2>
                  <div
                    className="day-goal"
                    role="img"
                    aria-label={`${formatStudyDuration(studyMetrics.todayMinutes)} de ${formatStudyDuration(studyMetrics.dailyGoalMin)} hoje`}
                  >
                    {Array.from({ length: Math.min(goalDots, 48) }, (_, i) => (
                      <span key={i} className={i < studiedDots ? 'is-full' : undefined} />
                    ))}
                  </div>
                  <p className="day-goal-text">
                    <strong>{formatStudyDuration(studyMetrics.todayMinutes)}</strong> de{' '}
                    {formatStudyDuration(studyMetrics.dailyGoalMin)} hoje, {formatStudyDuration(studyMetrics.weekMinutes)} em 7
                    dias.
                    {studyMetrics.streakDays > 1 && ` ${studyMetrics.streakDays} dias seguidos.`}
                  </p>
                  {onOpenStudyDeck && (
                    <button
                      type="button"
                      className={studyCardsSummary.dueCount > 0 ? 'spec-primary-btn' : 'spec-ghost-btn'}
                      onClick={onOpenStudyDeck}
                    >
                      <FlashcardsIcon size={14} />
                      <span>
                        {studyCardsSummary.dueCount > 0
                          ? `Revisar ${studyCardsSummary.dueCount} ${studyCardsSummary.dueCount === 1 ? 'cartão' : 'cartões'}`
                          : 'Abrir cartões'}
                      </span>
                    </button>
                  )}
                </section>
              )}
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}
