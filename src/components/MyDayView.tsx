import { useEffect, useMemo, useState } from 'react';
import { useTodayIso } from '../hooks/useTodayIso';
import {
  addDays as calAddDays,
  collectCalendarPageItems,
  toggleCalendarItemInContent,
  type CalendarDayItem,
} from '../lib/calendar';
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
import { listReadingNow } from '../lib/bookLinks';
import type { MyDaySection, Note } from '../types/note';
import { BookCover } from './BookCover';
import { EmptyStateArt } from './EmptyStateArt';
import {
  BookOpenIcon,
  CalendarGridIcon,
  CalendarIcon,
  CheckIcon,
  CommandIcon,
  DumbbellIcon,
  FlashcardsIcon,
  GraduationCapIcon,
  KanbanIcon,
  ListChecksIcon,
  LockIcon,
  PlusIcon,
  QuadrantIcon,
  RailTodayIcon,
} from './Icons';

interface MyDayViewProps {
  notes: Note[];
  unlockedIds: Set<string>;
  onSelectNote: (id: string) => void;
  onUpdateNoteContent: (id: string, content: string) => void;
  onCreateQuickNote: () => void;
  onOpenPalette: () => void;
  onOpenCalendar?: () => void;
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

export function MyDayView({
  notes,
  unlockedIds,
  onSelectNote,
  onUpdateNoteContent,
  onCreateQuickNote,
  onOpenPalette,
  onOpenCalendar,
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
    return { total: all.length, dueCount: due.length, preview: due.slice(0, 3) };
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

  const completionPct =
    summary.totalInteractive === 0
      ? 0
      : Math.round((summary.totalDone / summary.totalInteractive) * 100);

  return (
    <div className="spec-page">
      <div className="myday-view">
        <header className="myday-header">
          <div>
            <div className="folder-eyebrow">
              <RailTodayIcon size={13} />
              <span>VISÃO DIÁRIA</span>
            </div>
            <h1 className="myday-title">Meu Dia</h1>
            <p className="myday-subtitle">{formatFullDatePt(todayIso)}</p>
          </div>
          <div className="myday-header-actions">
            <button type="button" className="spec-chip" onClick={onOpenPalette}>
              <CommandIcon size={12} />
              <span>Buscar</span>
            </button>
            {onOpenCalendar && (
              <button type="button" className="spec-chip" onClick={onOpenCalendar} title="Abrir o calendário (Alt+C)">
                <CalendarGridIcon size={12} />
                <span>Calendário</span>
              </button>
            )}
            <button
              type="button"
              className="primary-mono-btn"
              onClick={onCreateQuickNote}
            >
              <PlusIcon size={14} />
              <span>Nova nota</span>
            </button>
          </div>
        </header>

        <div className="myday-kpis">
          <div className="routine-kpi-card">
            <span className="routine-kpi-label">Agenda hoje</span>
            <strong className="routine-kpi-val">{summary.dayRows.length}</strong>
          </div>
          <div className="routine-kpi-card">
            <span className="routine-kpi-label">Rotinas hoje</span>
            <strong className="routine-kpi-val">{summary.routineHabits.length}</strong>
          </div>
          <div className="routine-kpi-card">
            <span className="routine-kpi-label">Prioridades</span>
            <strong className="routine-kpi-val">
              {summary.matrixItems.length + summary.checklistItems.length + summary.kanbanCards.length}
            </strong>
          </div>
          <div className="routine-kpi-card">
            <span className="routine-kpi-label">Estudo hoje</span>
            <strong className="routine-kpi-val">
              {formatStudyDuration(studyMetrics.todayMinutes)}
            </strong>
          </div>
          <div className="routine-kpi-card">
            <span className="routine-kpi-label">Concluído</span>
            <strong className="routine-kpi-val">{completionPct}%</strong>
          </div>
        </div>

        {summary.lockedCount > 0 && (
          <div className="myday-privacy-note">
            <LockIcon size={12} />
            <span>
              {summary.lockedCount}{' '}
              {summary.lockedCount === 1
                ? 'página protegida por PIN oculta até ser desbloqueada.'
                : 'páginas protegidas por PIN ocultas até serem desbloqueadas.'}
            </span>
          </div>
        )}

        <div className="myday-grid">
          {shows('overdue') && summary.overdueTasks.length > 0 && (
            <section className="myday-card myday-card--overdue">
              <div className="myday-card-head">
                <span className="myday-card-title">
                  <CalendarGridIcon size={13} />
                  <span>Atrasadas</span>
                </span>
                <span className="ws-tree-count">{summary.overdueTasks.length}</span>
              </div>
              <div className="myday-list">
                {summary.overdueTasks.map((it) => (
                  <div key={it.key} className="myday-row">
                    <button
                      type="button"
                      className="routine-check"
                      onClick={() => toggleCalendarItem(it.noteId, it.itemId, it.seriesDate)}
                      aria-label={`Concluir tarefa ${it.title}`}
                    />
                    <span className="myday-time myday-time--late">{formatShortDatePt(it.date)}</span>
                    <span className="myday-row-text">{it.title || 'Sem título'}</span>
                    <button type="button" className="myday-source-chip" onClick={() => onSelectNote(it.noteId)}>
                      {it.noteTitle}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {shows('reading') && readingNow.length > 0 && (
            <section className="myday-card myday-card--reading">
              <div className="myday-card-head">
                <span className="myday-card-title">
                  <BookOpenIcon size={13} />
                  <span>Lendo agora</span>
                </span>
                <span className="myday-reading-head-right">
                  <span className="ws-tree-count">
                    {readingNow.length} {readingNow.length === 1 ? 'livro' : 'livros'}
                  </span>
                  {onOpenBooks && (
                    <button
                      type="button"
                      className="myday-head-link"
                      onClick={onOpenBooks}
                    >
                      Ver estante
                    </button>
                  )}
                </span>
              </div>
              <div className="myday-list">
                {readingNow.map((book) => (
                  <button
                    key={book.noteId}
                    type="button"
                    className="myday-row myday-reading-row"
                    onClick={() => onSelectNote(book.noteId)}
                    title={`Continuar ${book.title}`}
                  >
                    <BookCover
                      src={book.coverSrc}
                      title={book.title}
                      author={book.author}
                      size="xs"
                    />
                    <span className="myday-row-text">
                      {book.title}
                      {book.author && <span className="myday-row-sub"> · {book.author}</span>}
                    </span>
                    <span className="myday-reading-meter" aria-hidden="true">
                      <span style={{ width: `${Math.round(book.progress * 100)}%` }} />
                    </span>
                    <span className="myday-reading-meta">
                      {Math.round(book.progress * 100)}%
                      {book.secondsLeft !== null && ` · ${formatDuration(book.secondsLeft)}`}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {shows('study') && (
            <section className="myday-card myday-card--study">
              <div className="myday-card-head">
                <span className="myday-card-title">
                  <GraduationCapIcon size={13} />
                  <span>Estudos &amp; Repetição Espaçada</span>
                </span>
                <span className="ws-tree-count">
                  {studyCardsSummary.dueCount > 0
                    ? `${studyCardsSummary.dueCount} p/ revisar`
                    : studyMetrics.streakDays > 0
                      ? `${studyMetrics.streakDays}d ofensiva`
                      : 'Em dia'}
                </span>
              </div>
  
              <div className="myday-study-body">
                <div className="myday-study-stats">
                  <span>
                    Meta diária:{' '}
                    <strong>
                      {formatStudyDuration(studyMetrics.todayMinutes)} /{' '}
                      {formatStudyDuration(studyMetrics.dailyGoalMin)}
                    </strong>
                  </span>
                  <span>
                    7 dias: <strong>{formatStudyDuration(studyMetrics.weekMinutes)}</strong>
                  </span>
                  <span>
                    Acervo SRS: <strong>{studyCardsSummary.total} cartões</strong>
                  </span>
                </div>
  
                {studyCardsSummary.preview.length > 0 && (
                  <div className="myday-list">
                    {studyCardsSummary.preview.map((card) => (
                      <div key={card.key} className="myday-row">
                        <FlashcardsIcon size={12} />
                        <span className="myday-row-text">{card.front}</span>
                        <button
                          type="button"
                          className="myday-source-chip"
                          onClick={() => onSelectNote(card.noteId)}
                        >
                          {card.noteTitle}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
  
                {onOpenStudyDeck && (
                  <div className="myday-study-actions">
                    <button
                      type="button"
                      className="spec-primary-btn"
                      onClick={onOpenStudyDeck}
                    >
                      <FlashcardsIcon size={12} />
                      <span>
                        {studyCardsSummary.dueCount > 0
                          ? `Revisar ${studyCardsSummary.dueCount} flashcards agora`
                          : 'Abrir Deck de Estudos'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </section>
          )}

          {shows('agenda') && (
            <section className="myday-card">
              <div className="myday-card-head">
                <span className="myday-card-title">
                  <CalendarIcon size={13} />
                  <span>Agenda de hoje</span>
                </span>
                <span className="ws-tree-count">{summary.dayRows.length}</span>
              </div>
              {summary.dayRows.length === 0 ? (
                <div className="myday-empty myday-empty--illustrated">
                  <EmptyStateArt kind="calm-horizon" size={74} />
                  <span>Nenhum compromisso ou tarefa para hoje.</span>
                </div>
              ) : (
                <div className="myday-list">
                  {summary.dayRows.map((row) =>
                    row.source === 'agenda' ? (
                      <div
                        key={`a-${row.item.noteId}-${row.item.eventId}`}
                        className={`myday-row${row.item.done ? ' is-done' : ''}`}
                      >
                        <button
                          type="button"
                          className={`routine-check${row.item.done ? ' is-checked' : ''}`}
                          onClick={() => toggleAgendaEvent(row.item.noteId, row.item.eventId)}
                          aria-label={`Concluir compromisso ${row.item.title}`}
                        >
                          {row.item.done && <CheckIcon size={11} />}
                        </button>
                        <span className="myday-time">{row.item.startTime}</span>
                        <span className="myday-row-text">{row.item.title}</span>
                        <button type="button" className="myday-source-chip" onClick={() => onSelectNote(row.item.noteId)}>
                          {row.item.noteTitle}
                        </button>
                      </div>
                    ) : (
                      <div key={row.item.key} className={`myday-row${row.item.done ? ' is-done' : ''}`}>
                        {row.item.kind === 'task' ? (
                          <button
                            type="button"
                            className={`routine-check${row.item.done ? ' is-checked' : ''}`}
                            onClick={() => toggleCalendarItem(row.item.noteId, row.item.itemId, row.item.seriesDate)}
                            aria-label={`Concluir tarefa ${row.item.title}`}
                          >
                            {row.item.done && <CheckIcon size={11} />}
                          </button>
                        ) : (
                          <span className="myday-color-dot" style={{ background: row.item.color }} aria-hidden="true" />
                        )}
                        <span className="myday-time">{row.item.allDay || !row.item.start ? 'dia todo' : row.item.start}</span>
                        <span className="myday-row-text">
                          {row.item.title || 'Sem título'}
                          {row.item.location && <span className="myday-row-sub"> · {row.item.location}</span>}
                        </span>
                        <button type="button" className="myday-source-chip" onClick={() => onSelectNote(row.item.noteId)}>
                          {row.item.noteTitle}
                        </button>
                      </div>
                    ),
                  )}
                </div>
              )}
            </section>
          )}

          {shows('routine') && (
            <section className="myday-card">
              <div className="myday-card-head">
                <span className="myday-card-title">
                  <DumbbellIcon size={13} />
                  <span>Rotinas &amp; Treinos</span>
                </span>
                <span className="ws-tree-count">{summary.routineHabits.length}</span>
              </div>
  
              {summary.routineWorkouts.map((wk) => (
                <div key={wk.noteId} className="myday-workout-strip">
                  <span className="myday-workout-label">
                    {wk.completedToday ? (
                      <>Treino concluído: <strong>{wk.completedSplitName}</strong></>
                    ) : (
                      <>Previsto hoje: <strong>{wk.scheduledSplitName}</strong></>
                    )}
                  </span>
                  {wk.completedToday ? (
                    <button
                      type="button"
                      className="myday-source-chip"
                      onClick={() => onSelectNote(wk.noteId)}
                    >
                      Abrir
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="primary-mono-btn routine-shortcut-checkin-btn"
                      onClick={() =>
                        quickWorkoutCheckIn(
                          wk.noteId,
                          wk.scheduledSplitId,
                          wk.scheduledSplitName,
                        )
                      }
                    >
                      <CheckIcon size={12} />
                      <span>Check-in</span>
                    </button>
                  )}
                </div>
              ))}
  
              {summary.routineHabits.length === 0 ? (
                <p className="myday-empty">Nenhuma rotina prevista para hoje.</p>
              ) : (
                <div className="myday-list">
                  {summary.routineHabits.map((h) => (
                    <div key={`${h.noteId}-${h.habitId}`} className={`myday-row${h.done ? ' is-done' : ''}`}>
                      <button
                        type="button"
                        className={`routine-check${h.done ? ' is-checked' : ''}`}
                        onClick={() => toggleRoutineHabit(h.noteId, h.habitId)}
                        aria-label={`Concluir rotina ${h.title}`}
                      >
                        {h.done && <CheckIcon size={11} />}
                      </button>
                      {h.time && <span className="myday-time">{h.time}</span>}
                      <span className="myday-row-text">{h.title}</span>
                      <button
                        type="button"
                        className="myday-source-chip"
                        onClick={() => onSelectNote(h.noteId)}
                      >
                        {h.noteTitle}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {shows('matrix') && (
            <section className="myday-card">
              <div className="myday-card-head">
                <span className="myday-card-title">
                  <QuadrantIcon size={13} />
                  <span>Fazer agora (Matriz)</span>
                </span>
                <span className="ws-tree-count">{summary.matrixItems.length}</span>
              </div>
              {summary.matrixItems.length === 0 ? (
                <p className="myday-empty">Sem tarefas no quadrante Fazer agora.</p>
              ) : (
                <div className="myday-list">
                  {summary.matrixItems.map((it) => (
                    <div key={`${it.noteId}-${it.itemId}`} className={`myday-row${it.done ? ' is-done' : ''}`}>
                      <button
                        type="button"
                        className={`routine-check${it.done ? ' is-checked' : ''}`}
                        onClick={() => toggleMatrixItem(it.noteId, it.itemId)}
                        aria-label={`Concluir item ${it.text}`}
                      >
                        {it.done && <CheckIcon size={11} />}
                      </button>
                      <span className="myday-row-text">{it.text}</span>
                      <button
                        type="button"
                        className="myday-source-chip"
                        onClick={() => onSelectNote(it.noteId)}
                      >
                        {it.noteTitle}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {shows('highlights') && (
            <section className="myday-card">
              <div className="myday-card-head">
                <span className="myday-card-title">
                  <ListChecksIcon size={13} />
                  <span>Destaques (Checklists &amp; Kanban)</span>
                </span>
                <span className="ws-tree-count">
                  {summary.checklistItems.length + summary.kanbanCards.length}
                </span>
              </div>
              {summary.checklistItems.length === 0 && summary.kanbanCards.length === 0 ? (
                <p className="myday-empty">Nenhum item prioritário ou cartão de alta prioridade.</p>
              ) : (
                <div className="myday-list">
                  {summary.checklistItems.map((it) => (
                    <div key={`${it.noteId}-${it.itemId}`} className={`myday-row${it.done ? ' is-done' : ''}`}>
                      <button
                        type="button"
                        className={`routine-check${it.done ? ' is-checked' : ''}`}
                        onClick={() => toggleChecklistItem(it.noteId, it.secId, it.itemId)}
                        aria-label={`Concluir tarefa ${it.text}`}
                      >
                        {it.done && <CheckIcon size={11} />}
                      </button>
                      <span className="myday-row-text">{it.text}</span>
                      <button
                        type="button"
                        className="myday-source-chip"
                        onClick={() => onSelectNote(it.noteId)}
                      >
                        {it.noteTitle}
                      </button>
                    </div>
                  ))}
                  {summary.kanbanCards.map((c) => (
                    <div key={`${c.noteId}-${c.cardId}`} className="myday-row">
                      <span className="myday-kanban-icon" aria-hidden="true">
                        <KanbanIcon size={12} />
                      </span>
                      <span className="myday-row-text">
                        {c.title}
                        <span className="myday-submeta"> · {c.colTitle}</span>
                      </span>
                      <button
                        type="button"
                        className="myday-source-chip"
                        onClick={() => onSelectNote(c.noteId)}
                      >
                        {c.noteTitle}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
