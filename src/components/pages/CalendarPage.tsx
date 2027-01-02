import { ModalPresence } from '../ModalPresence';
import '../../styles/calendar.css';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { Note } from '../../types/note';
import { useBackLayer } from '../../hooks/useBackLayer';
import { useNarrowScreen } from '../../hooks/useNarrowScreen';
import { usePresence } from '../../hooks/usePresence';
import { getMirror, onMirror, withMirror } from '../../lib/calendarMirror';
import { getGoogleCalendarLink, onGoogleCalendarLink, readGoogleCalendars } from '../../lib/googleCalendar';
import { canReadGoogle } from '../../lib/googleService';
import { followGoogle, type GoogleCalendarInfo } from '../../lib/googleEvents';
import {
  addDays,
  clockAt,
  addMonths,
  CALENDAR_COLORS,
  collectOccurrences,
  createCalItem,
  DEFAULT_CALENDAR_ID,
  describeRepeat,
  diffDays,
  formatLongDate,
  hhmmOf,
  isMirror,
  layoutTimedDay,
  listSources,
  minutesOf,
  timedLength,
  MONTH_LONG,
  MONTH_SHORT,
  parseCalendarData,
  parseIso,
  startOfMonth,
  startOfWeek,
  toggleAgendaEventDone,
  toggleRoutineHabitDone,
  todayIso,
  updateAgendaEvent,
  weekday,
  WEEKDAY_SHORT,
  type CalContact,
  type CalendarData,
  type CalendarSourceInfo,
  type CalItem,
  type CalOccurrence,
  deleteRecurring,
  editRecurring,
  resolveOccurrence,
  type EditScope,
  createGoal,
  goalProgress,
  periodLabel,
  periodRange,
  stepPeriod,
  type CalGoal,
  type GoalPeriod,
  replaceCalendarItems,
} from '../../lib/calendar';
import { GoalEditor, type GoalTrackOption } from '../calendar/GoalEditor';
import { GoogleCalendarDialog } from '../calendar/GoogleCalendarDialog';
import { ImportDialog, SubscribeDialog } from '../calendar/IcsDialogs';
import { downloadText, exportIcs, mergeImported, parseIcs, slugForFile, type IcsImport } from '../../lib/ics';
import { fetchIcsFeed } from '../../lib/icsFeed';
import { GoalRow, PeriodView, type GoalWithProgress } from '../calendar/PeriodView';
import { getNotePageType, makePageItemId, parseAgendaData, parseRoutineData } from '../../lib/pageTypes';
import { onRowKey } from '../../lib/rowKeys';
import { useContextMenu, type MenuEntry } from '../ContextMenu';
import {
  CalendarGridIcon,
  CheckIcon,
  DownloadIcon,
  RepeatIcon,
  UploadIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  EditIcon,
  ExternalLinkIcon,
  LinkIcon,
  MapPinIcon,
  PlusIcon,
  SidebarIcon,
  TrashIcon,
} from '../Icons';
import { AvatarStack, Avatar, CoverView } from '../calendar/CalendarBits';
import { ContactEditor } from '../calendar/ContactEditor';
import { ScopeDialog, type ScopeRequest } from '../calendar/ScopeDialog';
import { AVATAR_COLORS, EventEditor } from '../calendar/EventEditor';
import { SegmentedControl } from '../SegmentedControl';
import { useNoteJsonState } from './useNoteJsonState';

type CalView = 'day' | '4day' | 'week' | 'month' | 'quarter' | 'semester' | 'year' | 'list';
type LongView = 'quarter' | 'semester' | 'year';
const ALL_VIEWS: CalView[] = ['day', '4day', 'week', 'month', 'quarter', 'semester', 'year', 'list'];

function isLongView(view: CalView): view is LongView {
  return view === 'quarter' || view === 'semester' || view === 'year';
}

/** Views without an hour grid (creating there makes all-day items). */
function isDayless(view: CalView): boolean {
  return view === 'month' || view === 'list' || isLongView(view);
}

const VIEW_KEY = 'pore.calendar.view.v1';
const RAIL_KEY = 'pore.calendar.rail.v1';
const HOUR_H = 48;
const SNAP = 15;
const LIST_DAYS = 60;
const MONTH_CHIPS = 3;

interface CalendarPageProps {
  note: Note;
  allNotes: Note[];
  unlockedIds: Set<string>;
  readOnly: boolean;
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  onUpdateNoteContent: (noteId: string, content: string) => void;
  onSelectNote: (id: string) => void;
  /** Jump to a date and open one item (from search). */
  focusRequest?: { itemId: string; date: string; token: number } | null;
}

interface EditorState {
  item: CalItem;
  isNew: boolean;
  source: 'native' | 'agenda';
  noteId?: string;
  /** Original date of the opened occurrence, for repeating items. */
  seriesDate?: string;
  /** Item of a subscribed (read-only) calendar. */
  readOnly?: boolean;
}

function readView(): CalView {
  try {
    const v = localStorage.getItem(VIEW_KEY);
    if (v && (ALL_VIEWS as string[]).includes(v)) return v as CalView;
  } catch {
    /* ignore */
  }
  // Seven columns are too narrow to read on a phone; four days fit.
  if (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 767px)').matches) return '4day';
  return 'week';
}

function rangeOf(view: CalView, cursor: string, weekStartsOn: 0 | 1): { from: string; to: string } {
  switch (view) {
    case 'day':
      return { from: cursor, to: cursor };
    case '4day':
      return { from: cursor, to: addDays(cursor, 3) };
    case 'week': {
      const from = startOfWeek(cursor, weekStartsOn);
      return { from, to: addDays(from, 6) };
    }
    case 'month': {
      const from = startOfWeek(startOfMonth(cursor), weekStartsOn);
      return { from, to: addDays(from, 41) };
    }
    case 'list':
      return { from: cursor, to: addDays(cursor, LIST_DAYS - 1) };
    case 'quarter':
    case 'semester':
    case 'year':
      return periodRange(view, cursor, weekStartsOn);
  }
}

function stepView(view: CalView, cursor: string, dir: 1 | -1): string {
  switch (view) {
    case 'day':
      return addDays(cursor, dir);
    case '4day':
      return addDays(cursor, 4 * dir);
    case 'week':
      return addDays(cursor, 7 * dir);
    case 'month':
      return addMonths(startOfMonth(cursor), dir);
    case 'list':
      return addDays(cursor, 30 * dir);
    case 'quarter':
    case 'semester':
    case 'year':
      return stepPeriod(view, cursor, dir);
  }
}

function periodTitle(view: CalView, from: string, to: string, cursor: string): string {
  if (view === 'day') return formatLongDate(cursor);
  if (isLongView(view)) return periodLabel(view, from);
  if (view === 'month') {
    const d = parseIso(cursor);
    return `${MONTH_LONG[d.getMonth()]} de ${d.getFullYear()}`;
  }
  const a = parseIso(from);
  const b = parseIso(to);
  if (a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear()) {
    return `${MONTH_LONG[a.getMonth()]} de ${a.getFullYear()}`;
  }
  if (a.getFullYear() === b.getFullYear()) {
    return `${MONTH_SHORT[a.getMonth()]} – ${MONTH_SHORT[b.getMonth()]} de ${b.getFullYear()}`;
  }
  return `${MONTH_SHORT[a.getMonth()]} de ${a.getFullYear()} – ${MONTH_SHORT[b.getMonth()]} de ${b.getFullYear()}`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

function timeLabel(occ: CalOccurrence): string {
  if (occ.allDay || !occ.start) return 'Dia inteiro';
  return occ.end ? `${occ.start} – ${occ.end}` : occ.start;
}

/* ───────────────────────────── Chip drag (month / all-day rows) ───────────────────────────── */

interface ChipDrag {
  occ: CalOccurrence;
  x: number;
  y: number;
  moved: boolean;
  overDate: string | null;
}

function dateUnder(x: number, y: number): string | null {
  const el = document.elementFromPoint(x, y);
  const cell = el?.closest<HTMLElement>('[data-cal-date]');
  return cell?.dataset.calDate ?? null;
}

/* ───────────────────────────── Occurrence chip ───────────────────────────── */

function OccChip({
  occ,
  compact,
  dragging,
  onOpen,
  onToggle,
  onPointerDown,
  onContextMenu,
}: {
  occ: CalOccurrence;
  compact?: boolean;
  dragging?: boolean;
  onOpen: () => void;
  onToggle: () => void;
  onPointerDown?: (e: ReactPointerEvent) => void;
  onContextMenu: (e: React.MouseEvent) => void;
}) {
  const solid = occ.allDay;
  return (
    <div
      className={`cal-chip${solid ? ' cal-chip--solid' : ''}${occ.done ? ' is-done' : ''}${dragging ? ' is-dragging' : ''}${compact ? ' cal-chip--compact' : ''}`}
      style={{ '--cal-color': occ.color } as React.CSSProperties}
      title={`${occ.title || 'Sem título'} · ${timeLabel(occ)}`}
      onPointerDown={onPointerDown}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      onContextMenu={onContextMenu}
    >
      {occ.checkable ? (
        <button
          type="button"
          className={`cal-check-dot${occ.done ? ' is-on' : ''}`}
          aria-label={occ.done ? 'Marcar como não feito' : 'Marcar como feito'}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onToggle();
          }}
        >
          {occ.done && <CheckIcon size={12} />}
        </button>
      ) : (
        !solid && <span className="cal-chip-dot" aria-hidden="true" />
      )}
      {!solid && occ.start && <span className="cal-chip-time">{occ.start}</span>}
      {/* The whole chip opens it. This is its button for the keyboard. */}
      <button type="button" className="cal-chip-title">{occ.title || 'Sem título'}</button>
    </div>
  );
}

/* ───────────────────────────── Time grid (day / 4 days / week) ───────────────────────────── */

type GridDrag =
  | { mode: 'create'; date: string; startMin: number; curMin: number }
  | {
      mode: 'move';
      occ: CalOccurrence;
      grabOffset: number;
      duration: number;
      curDate: string;
      curStart: number;
      x: number;
      y: number;
      moved: boolean;
    }
  | { mode: 'resize'; occ: CalOccurrence; startMin: number; curEnd: number };

function minuteAt(column: HTMLElement, clientY: number): number {
  const rect = column.getBoundingClientRect();
  const raw = ((clientY - rect.top) / HOUR_H) * 60;
  return Math.max(0, Math.min(24 * 60 - SNAP, Math.floor(raw / SNAP) * SNAP));
}

function TimeGrid({
  days,
  occurrences,
  today,
  readOnly,
  chipDrag,
  onChipPointerDown,
  onCreate,
  onOpen,
  onToggle,
  onMove,
  onResize,
  onOccMenu,
  onSlotMenu,
  onGoDay,
  peopleOf,
}: {
  peopleOf: (ids: string[] | undefined) => CalContact[];
  days: string[];
  occurrences: CalOccurrence[];
  today: string;
  readOnly: boolean;
  chipDrag: ChipDrag | null;
  onChipPointerDown: (e: ReactPointerEvent, occ: CalOccurrence) => void;
  onCreate: (date: string, startMin: number | null, endMin?: number) => void;
  onOpen: (occ: CalOccurrence) => void;
  onToggle: (occ: CalOccurrence) => void;
  onMove: (occ: CalOccurrence, date: string, startMin: number | null) => void;
  onResize: (occ: CalOccurrence, endMin: number) => void;
  onOccMenu: (e: React.MouseEvent, occ: CalOccurrence) => void;
  onSlotMenu: (e: React.MouseEvent, date: string, startMin: number | null) => void;
  onGoDay: (date: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<GridDrag | null>(null);
  const dragRef = useRef<GridDrag | null>(null);
  dragRef.current = drag;
  const [nowMin, setNowMin] = useState(() => {
    const n = new Date();
    return n.getHours() * 60 + n.getMinutes();
  });

  useEffect(() => {
    const id = window.setInterval(() => {
      const n = new Date();
      setNowMin(n.getHours() * 60 + n.getMinutes());
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Scroll to ~1h before now (or 7h) once.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const target = days.includes(today) ? Math.max(0, nowMin - 90) : 7 * 60;
    el.scrollTop = (target / 60) * HOUR_H;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const byDay = useMemo(() => {
    const map = new Map<string, { allDay: CalOccurrence[]; timed: CalOccurrence[] }>();
    for (const d of days) map.set(d, { allDay: [], timed: [] });
    for (const occ of occurrences) {
      if (occ.allDay || !occ.start) {
        for (const d of days) {
          if (d >= occ.date && d <= occ.endDate) map.get(d)?.allDay.push(occ);
        }
      } else {
        map.get(occ.date)?.timed.push(occ);
      }
    }
    return map;
  }, [days, occurrences]);

  const columnUnder = (x: number, y: number): HTMLElement | null => {
    const el = document.elementFromPoint(x, y);
    return el?.closest<HTMLElement>('[data-cal-col]') ?? null;
  };

  const handleColumnPointerDown = (e: ReactPointerEvent<HTMLDivElement>, date: string) => {
    if (e.button !== 0 || readOnly) return;
    if ((e.target as HTMLElement).closest('.cal-block')) return;
    const min = minuteAt(e.currentTarget, e.clientY);
    (e.currentTarget.parentElement as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ mode: 'create', date, startMin: min, curMin: min });
  };

  const handleBlockPointerDown = (e: ReactPointerEvent<HTMLDivElement>, occ: CalOccurrence) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const column = (e.currentTarget as HTMLElement).closest<HTMLElement>('[data-cal-col]');
    if (!column) return;
    const startMin = minutesOf(occ.start as string);
    // Past midnight there is nothing to hold: the block ends with its day.
    const endMin = Math.min(1440, startMin + (occ.end ? timedLength(occ.start as string, occ.end) : 60));
    const isResize = (e.target as HTMLElement).classList.contains('cal-block-resize');
    (column.parentElement as HTMLElement).setPointerCapture(e.pointerId);
    if (isResize && occ.movable && !readOnly) {
      setDrag({ mode: 'resize', occ, startMin, curEnd: endMin });
      return;
    }
    setDrag({
      mode: 'move',
      occ,
      grabOffset: minuteAt(column, e.clientY) - startMin,
      duration: Math.max(SNAP, endMin - startMin),
      curDate: occ.date,
      curStart: startMin,
      x: e.clientX,
      y: e.clientY,
      moved: false,
    });
  };

  const handlePointerMove = (e: ReactPointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    if (d.mode === 'create') {
      const col = columnUnder(e.clientX, e.clientY);
      const target = col?.dataset.calCol === d.date ? col : document.querySelector<HTMLElement>(`[data-cal-col="${d.date}"]`);
      if (!target) return;
      const min = minuteAt(target, e.clientY);
      if (min !== d.curMin) setDrag({ ...d, curMin: min });
      return;
    }
    if (d.mode === 'resize') {
      const target = document.querySelector<HTMLElement>(`[data-cal-col="${d.occ.date}"]`);
      if (!target) return;
      const min = Math.max(d.startMin + SNAP, minuteAt(target, e.clientY) + SNAP);
      if (min !== d.curEnd) setDrag({ ...d, curEnd: Math.min(24 * 60, min) });
      return;
    }
    const moved = d.moved || Math.abs(e.clientX - d.x) > 4 || Math.abs(e.clientY - d.y) > 4;
    if (!moved) return;
    if (!d.occ.movable || readOnly) {
      if (!d.moved) setDrag({ ...d, moved: true });
      return;
    }
    const col = columnUnder(e.clientX, e.clientY);
    if (!col?.dataset.calCol) {
      if (!d.moved) setDrag({ ...d, moved: true });
      return;
    }
    const start = Math.max(0, Math.min(24 * 60 - d.duration, minuteAt(col, e.clientY) - d.grabOffset));
    const snapped = Math.round(start / SNAP) * SNAP;
    if (snapped !== d.curStart || col.dataset.calCol !== d.curDate || !d.moved) {
      setDrag({ ...d, moved: true, curStart: snapped, curDate: col.dataset.calCol });
    }
  };

  const handlePointerUp = () => {
    const d = dragRef.current;
    setDrag(null);
    if (!d) return;
    if (d.mode === 'create') {
      const a = Math.min(d.startMin, d.curMin);
      const b = Math.max(d.startMin, d.curMin) + SNAP;
      onCreate(d.date, a, b - a <= SNAP ? a + 60 : b);
      return;
    }
    if (d.mode === 'resize') {
      onResize(d.occ, d.curEnd);
      return;
    }
    if (!d.moved) {
      onOpen(d.occ);
      return;
    }
    if (!d.occ.movable || readOnly) return;
    if (d.curDate !== d.occ.date || d.curStart !== minutesOf(d.occ.start as string)) {
      onMove(d.occ, d.curDate, d.curStart);
    }
  };

  const hours = Array.from({ length: 24 }, (_, h) => h);
  const allDayMax = Math.max(0, ...days.map((d) => byDay.get(d)?.allDay.length ?? 0));

  return (
    <div className="cal-grid" style={{ '--cal-days': days.length } as React.CSSProperties}>
      <div className="cal-grid-head">
        <div className="cal-grid-gutter" />
        {days.map((d) => {
          const dt = parseIso(d);
          return (
            <button
              key={d}
              type="button"
              className={`cal-grid-dayhead${d === today ? ' is-today' : ''}`}
              onClick={() => onGoDay(d)}
              title={formatLongDate(d)}
            >
              <span className="cal-grid-wd">{WEEKDAY_SHORT[dt.getDay()]}</span>
              <span className="cal-grid-dnum">{dt.getDate()}</span>
            </button>
          );
        })}
      </div>

      <div className="cal-grid-allday">
        <div className="cal-grid-gutter cal-grid-gutter--label">{allDayMax > 0 ? 'dia todo' : ''}</div>
        {days.map((d) => (
          <div
            key={d}
            className={`cal-allday-cell${chipDrag?.moved && chipDrag.overDate === d ? ' is-drop' : ''}`}
            data-cal-date={d}
            onClick={(e) => {
              if (e.target === e.currentTarget && !readOnly) onCreate(d, null);
            }}
            onContextMenu={(e) => {
              if (e.target === e.currentTarget) onSlotMenu(e, d, null);
            }}
          >
            {byDay.get(d)?.allDay.map((occ) => (
              <OccChip
                key={occ.key}
                occ={occ}
                compact
                dragging={chipDrag?.moved && chipDrag.occ.key === occ.key}
                onOpen={() => onOpen(occ)}
                onToggle={() => onToggle(occ)}
                onPointerDown={(e) => onChipPointerDown(e, occ)}
                onContextMenu={(e) => onOccMenu(e, occ)}
              />
            ))}
          </div>
        ))}
      </div>

      <div
        ref={scrollRef}
        className="cal-grid-scroll"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => setDrag(null)}
      >
        <div className="cal-grid-body" style={{ height: 24 * HOUR_H }}>
          <div className="cal-grid-gutter cal-grid-hours">
            {hours.map((h) => (
              <span key={h} className="cal-grid-hour" style={{ top: h * HOUR_H }}>
                {h === 0 ? '' : `${String(h).padStart(2, '0')}:00`}
              </span>
            ))}
          </div>
          {days.map((d) => {
            const placed = layoutTimedDay(byDay.get(d)?.timed ?? []);
            const createGhost = drag?.mode === 'create' && drag.date === d ? drag : null;
            const moveGhost =
              drag?.mode === 'move' && drag.moved && drag.curDate === d && drag.occ.movable
                ? drag
                : null;
            return (
              <div
                key={d}
                className={`cal-grid-col${d === today ? ' is-today' : ''}${weekday(d) === 0 || weekday(d) === 6 ? ' is-weekend' : ''}`}
                data-cal-col={d}
                onPointerDown={(e) => handleColumnPointerDown(e, d)}
                onContextMenu={(e) => {
                  if ((e.target as HTMLElement).closest('.cal-block')) return;
                  onSlotMenu(e, d, minuteAt(e.currentTarget, e.clientY));
                }}
              >
                {hours.map((h) => (
                  <div key={h} className="cal-grid-line" style={{ top: h * HOUR_H }} />
                ))}
                {placed.map((p) => {
                  const isMoving =
                    drag?.mode === 'move' && drag.moved && drag.occ.key === p.occ.key && p.occ.movable;
                  const resizing = drag?.mode === 'resize' && drag.occ.key === p.occ.key ? drag : null;
                  const endMin = resizing ? resizing.curEnd : p.endMin;
                  const height = Math.max(18, ((endMin - p.startMin) / 60) * HOUR_H - 2);
                  const short = height < 34;
                  return (
                    <div
                      key={p.occ.key}
                      className={`cal-block${p.occ.done ? ' is-done' : ''}${isMoving ? ' is-source' : ''}${short ? ' is-short' : ''}${p.occ.kind === 'habit' ? ' is-habit' : ''}`}
                      style={
                        {
                          '--cal-color': p.occ.color,
                          top: (p.startMin / 60) * HOUR_H + 1,
                          height,
                          left: `calc(${(p.col / p.cols) * 100}% + 1px)`,
                          width: `calc(${(1 / p.cols) * 100}% - 3px)`,
                        } as React.CSSProperties
                      }
                      onPointerDown={(e) => handleBlockPointerDown(e, p.occ)}
                      onContextMenu={(e) => onOccMenu(e, p.occ)}
                      title={`${p.occ.title || 'Sem título'} · ${p.occ.start}${p.occ.end ? `–${p.occ.end}` : ''}`}
                    >
                      {p.occ.cover && height >= 72 && <CoverView cover={p.occ.cover} className="cal-block-cover" />}
                      <div className="cal-block-row">
                        {p.occ.checkable && (
                          <button
                            type="button"
                            className={`cal-check-dot${p.occ.done ? ' is-on' : ''}`}
                            aria-label={p.occ.done ? 'Marcar como não feito' : 'Marcar como feito'}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggle(p.occ);
                            }}
                          >
                            {p.occ.done && <CheckIcon size={12} />}
                          </button>
                        )}
                        {/* The pointer opens and drags the whole block. This is its button for the keyboard. */}
                        <button
                          type="button"
                          className="cal-block-title"
                          aria-label={`${p.occ.title || 'Sem título'}, ${p.occ.start}${p.occ.end ? ` até ${p.occ.end}` : ''}`}
                          onClick={(e) => e.detail === 0 && onOpen(p.occ)}
                        >
                          {p.occ.title || 'Sem título'}
                        </button>
                        {short && <span className="cal-block-time">{p.occ.start}</span>}
                      </div>
                      {!short && (
                        <span className="cal-block-time">
                          {p.occ.start}
                          {resizing ? ` – ${hhmmOf(endMin)}` : p.occ.end ? ` – ${p.occ.end}` : ''}
                          {p.occ.location ? ` · ${p.occ.location}` : ''}
                        </span>
                      )}
                      {p.occ.people && height >= 58 && (
                        <span className="cal-block-people">
                          <AvatarStack contacts={peopleOf(p.occ.people)} size={16} max={4} />
                        </span>
                      )}
                      {p.occ.movable && !readOnly && (
                        <span className="cal-block-resize" aria-hidden="true" />
                      )}
                    </div>
                  );
                })}
                {moveGhost && (
                  <div
                    className="cal-block cal-block--ghost"
                    style={
                      {
                        '--cal-color': moveGhost.occ.color,
                        top: (moveGhost.curStart / 60) * HOUR_H + 1,
                        height: Math.max(18, (moveGhost.duration / 60) * HOUR_H - 2),
                        left: 1,
                        right: 2,
                      } as React.CSSProperties
                    }
                  >
                    <span className="cal-block-title">{moveGhost.occ.title || 'Sem título'}</span>
                    <span className="cal-block-time">
                      {hhmmOf(moveGhost.curStart)} – {hhmmOf(moveGhost.curStart + moveGhost.duration)}
                    </span>
                  </div>
                )}
                {createGhost && (
                  <div
                    className="cal-block cal-block--new"
                    style={{
                      top: (Math.min(createGhost.startMin, createGhost.curMin) / 60) * HOUR_H + 1,
                      height:
                        ((Math.abs(createGhost.curMin - createGhost.startMin) + SNAP) / 60) * HOUR_H - 2,
                      left: 1,
                      right: 2,
                    }}
                  >
                    <span className="cal-block-time">
                      {hhmmOf(Math.min(createGhost.startMin, createGhost.curMin))} –{' '}
                      {hhmmOf(Math.max(createGhost.startMin, createGhost.curMin) + SNAP)}
                    </span>
                  </div>
                )}
                {d === today && (
                  <div className="cal-now" style={{ top: (nowMin / 60) * HOUR_H }} aria-hidden="true" />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────────── Month grid ───────────────────────────── */

function MonthGrid({
  from,
  cursor,
  today,
  weekStartsOn,
  occurrences,
  readOnly,
  chipDrag,
  onChipPointerDown,
  onCreate,
  onOpen,
  onToggle,
  onOccMenu,
  onSlotMenu,
  onGoDay,
}: {
  from: string;
  cursor: string;
  today: string;
  weekStartsOn: 0 | 1;
  occurrences: CalOccurrence[];
  readOnly: boolean;
  chipDrag: ChipDrag | null;
  onChipPointerDown: (e: ReactPointerEvent, occ: CalOccurrence) => void;
  onCreate: (date: string, startMin: number | null) => void;
  onOpen: (occ: CalOccurrence) => void;
  onToggle: (occ: CalOccurrence) => void;
  onOccMenu: (e: React.MouseEvent, occ: CalOccurrence) => void;
  onSlotMenu: (e: React.MouseEvent, date: string, startMin: number | null) => void;
  onGoDay: (date: string) => void;
}) {
  const days = useMemo(() => daysBetween(from, addDays(from, 41)), [from]);
  const month = parseIso(cursor).getMonth();
  const byDay = useMemo(() => {
    const map = new Map<string, CalOccurrence[]>();
    for (const occ of occurrences) {
      for (let d = occ.date; d <= occ.endDate && d <= days[days.length - 1]; d = addDays(d, 1)) {
        if (d < from) continue;
        const list = map.get(d) ?? [];
        list.push(occ);
        map.set(d, list);
      }
    }
    return map;
  }, [occurrences, days, from]);
  const weekdays = Array.from({ length: 7 }, (_, i) => (i + weekStartsOn) % 7);

  return (
    <div className="cal-month">
      <div className="cal-month-head">
        {weekdays.map((wd) => (
          <span key={wd}>{WEEKDAY_SHORT[wd]}</span>
        ))}
      </div>
      <div className="cal-month-grid">
        {days.map((d) => {
          const dt = parseIso(d);
          const items = byDay.get(d) ?? [];
          const extra = items.length - MONTH_CHIPS;
          return (
            <div
              key={d}
              className={`cal-month-cell${dt.getMonth() !== month ? ' is-other' : ''}${d === today ? ' is-today' : ''}${chipDrag?.moved && chipDrag.overDate === d ? ' is-drop' : ''}`}
              data-cal-date={d}
              onClick={(e) => {
                if (e.target === e.currentTarget && !readOnly) onCreate(d, null);
              }}
              onContextMenu={(e) => {
                if ((e.target as HTMLElement).closest('.cal-chip')) return;
                onSlotMenu(e, d, null);
              }}
            >
              <button type="button" className="cal-month-dnum" onClick={() => onGoDay(d)}>
                {dt.getDate() === 1 ? `${dt.getDate()} ${MONTH_SHORT[dt.getMonth()]}` : dt.getDate()}
              </button>
              {items.slice(0, extra > 0 ? MONTH_CHIPS - 1 : MONTH_CHIPS).map((occ) => (
                <OccChip
                  key={occ.key}
                  occ={occ}
                  compact
                  dragging={chipDrag?.moved && chipDrag.occ.key === occ.key}
                  onOpen={() => onOpen(occ)}
                  onToggle={() => onToggle(occ)}
                  onPointerDown={(e) => onChipPointerDown(e, occ)}
                  onContextMenu={(e) => onOccMenu(e, occ)}
                />
              ))}
              {extra > 0 && (
                <button type="button" className="cal-month-more" onClick={() => onGoDay(d)}>
                  +{extra + 1} mais
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ───────────────────────────── List (agenda) ───────────────────────────── */

function ListView({
  occurrences,
  overdue,
  today,
  sourcesById,
  peopleOf,
  onOpen,
  onToggle,
  onOccMenu,
  onGoDay,
}: {
  occurrences: CalOccurrence[];
  overdue: CalOccurrence[];
  today: string;
  sourcesById: Map<string, CalendarSourceInfo>;
  peopleOf: (ids: string[] | undefined) => CalContact[];
  onOpen: (occ: CalOccurrence) => void;
  onToggle: (occ: CalOccurrence) => void;
  onOccMenu: (e: React.MouseEvent, occ: CalOccurrence) => void;
  onGoDay: (date: string) => void;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, CalOccurrence[]>();
    for (const occ of occurrences) {
      const list = map.get(occ.date) ?? [];
      list.push(occ);
      map.set(occ.date, list);
    }
    return [...map.entries()];
  }, [occurrences]);

  const row = (occ: CalOccurrence, showDate = false) => (
    <div
      key={occ.key}
      className={`cal-list-row${occ.done ? ' is-done' : ''}`}
      role="button"
      tabIndex={0}
      onClick={() => onOpen(occ)}
      onKeyDown={(e) => onRowKey(e, () => onOpen(occ))}
      onContextMenu={(e) => onOccMenu(e, occ)}
    >
      <span className="cal-list-time">
        {showDate ? `${parseIso(occ.date).getDate()} ${MONTH_SHORT[parseIso(occ.date).getMonth()]}` : timeLabel(occ)}
      </span>
      {occ.checkable ? (
        <button
          type="button"
          className={`cal-check-dot${occ.done ? ' is-on' : ''}`}
          style={{ '--cal-color': occ.color } as React.CSSProperties}
          aria-label={occ.done ? 'Marcar como não feito' : 'Marcar como feito'}
          onClick={(e) => {
            e.stopPropagation();
            onToggle(occ);
          }}
        >
          {occ.done && <CheckIcon size={12} />}
        </button>
      ) : (
        <span className="cal-list-dot" style={{ background: occ.color }} aria-hidden="true" />
      )}
      {occ.cover && <CoverView cover={occ.cover} className="cal-list-cover" />}
      <span className="cal-list-main">
        <span className="cal-list-title">{occ.title || 'Sem título'}</span>
        {(occ.location || occ.link) && (
          <span className="cal-list-sub">
            {occ.location && (
              <span className="cal-list-meta">
                <MapPinIcon size={12} />
                {occ.location}
              </span>
            )}
            {occ.link && (
              <a
                className="cal-list-meta cal-list-link"
                href={occ.link}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
              >
                <LinkIcon size={12} />
                {occ.link.replace(/^https?:\/\/(www\.)?/, '').split('/')[0]}
              </a>
            )}
          </span>
        )}
      </span>
      <AvatarStack contacts={peopleOf(occ.people)} size={22} />
      <span className="cal-list-source">{sourcesById.get(occ.sourceId)?.name}</span>
    </div>
  );

  return (
    <div className="cal-list">
      {overdue.length > 0 && (
        <section className="cal-list-group cal-list-group--overdue">
          <h3 className="cal-list-day">
            <span className="cal-list-dnum">!</span>
            <span>Atrasadas · {overdue.length}</span>
          </h3>
          {overdue.map((o) => row(o, true))}
        </section>
      )}
      {groups.length === 0 && overdue.length === 0 && (
        <p className="cal-empty">Nada agendado nos próximos {LIST_DAYS} dias.</p>
      )}
      {groups.map(([date, items]) => {
        const dt = parseIso(date);
        return (
          <section key={date} className={`cal-list-group${date === today ? ' is-today' : ''}`}>
            <h3 className="cal-list-day">
              <button type="button" className="cal-list-dnum" onClick={() => onGoDay(date)}>
                {dt.getDate()}
              </button>
              <span>
                {date === today ? 'Hoje · ' : date === addDays(today, 1) ? 'Amanhã · ' : ''}
                {WEEKDAY_SHORT[dt.getDay()]}, {MONTH_SHORT[dt.getMonth()]}
              </span>
            </h3>
            {items.map((o) => row(o))}
          </section>
        );
      })}
    </div>
  );
}

/* ───────────────────────────── Mini month ───────────────────────────── */

function MiniMonth({
  cursor,
  selectedFrom,
  selectedTo,
  today,
  weekStartsOn,
  busy,
  onPick,
}: {
  cursor: string;
  selectedFrom: string;
  selectedTo: string;
  today: string;
  weekStartsOn: 0 | 1;
  busy: Set<string>;
  onPick: (date: string) => void;
}) {
  const [month, setMonth] = useState(() => startOfMonth(cursor));
  useEffect(() => setMonth(startOfMonth(cursor)), [cursor]);
  const from = startOfWeek(month, weekStartsOn);
  const days = daysBetween(from, addDays(from, 41));
  const m = parseIso(month);
  return (
    <div className="cal-mini">
      <div className="cal-mini-head">
        <span>
          {MONTH_LONG[m.getMonth()]} {m.getFullYear()}
        </span>
        <button type="button" className="icon-btn" onClick={() => setMonth(addMonths(month, -1))} aria-label="Mês anterior">
          <ChevronLeftIcon size={14} />
        </button>
        <button type="button" className="icon-btn" onClick={() => setMonth(addMonths(month, 1))} aria-label="Próximo mês">
          <ChevronRightIcon size={14} />
        </button>
      </div>
      <div className="cal-mini-grid">
        {Array.from({ length: 7 }, (_, i) => (i + weekStartsOn) % 7).map((wd) => (
          <span key={`h${wd}`} className="cal-mini-wd">
            {WEEKDAY_SHORT[wd].charAt(0).toUpperCase()}
          </span>
        ))}
        {days.map((d) => {
          const dt = parseIso(d);
          const inRange = d >= selectedFrom && d <= selectedTo;
          return (
            <button
              key={d}
              type="button"
              className={`cal-mini-day${dt.getMonth() !== m.getMonth() ? ' is-other' : ''}${d === today ? ' is-today' : ''}${inRange ? ' is-range' : ''}${busy.has(d) ? ' has-items' : ''}`}
              onClick={() => onPick(d)}
              aria-label={formatLongDate(d)}
            >
              {dt.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ───────────────────────────── Page ───────────────────────────── */

const GoogleMark = ({ size = 14 }: { size?: number }) => <img src="/google-g.svg" alt="" width={size} height={size} />;

const clock = (ms: number) => new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export function CalendarPage({
  note,
  allNotes,
  unlockedIds,
  readOnly,
  onUpdateTitle,
  onUpdateContent,
  onUpdateNoteContent,
  onSelectNote,
  focusRequest,
}: CalendarPageProps) {
  const [page, commit] = useNoteJsonState<CalendarData>(
    note.id,
    note.content,
    parseCalendarData,
    onUpdateContent,
  );
  const googleEvents = useSyncExternalStore(onMirror, getMirror);
  const googleLink = useSyncExternalStore(onGoogleCalendarLink, getGoogleCalendarLink);
  /** The page with the events of Google's calendars. What is saved is always made from the page alone. */
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `withMirror` reads `googleEvents`
  const data = useMemo(() => withMirror(page), [page, googleEvents]);
  const ctx = useContextMenu();
  const [view, setViewState] = useState<CalView>(readView);
  const [today, setToday] = useState(todayIso);
  const [cursor, setCursor] = useState(todayIso);
  const narrow = useNarrowScreen();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [railPinned, setRailPinned] = useState(() => {
    try {
      return localStorage.getItem(RAIL_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [contactEditor, setContactEditor] = useState<{ contact: CalContact; isNew: boolean } | null>(null);
  const [createMenu, setCreateMenu] = useState(false);
  const [goalEditor, setGoalEditor] = useState<{ goal: CalGoal; isNew: boolean } | null>(null);
  const [subscribeOpen, setSubscribeOpen] = useState(false);
  /** When it was opened: again right after closing, it starts anew. */
  const [googleOpen, setGoogleOpen] = useState(0);
  const [pendingImport, setPendingImport] = useState<{ fileName: string; parsed: IcsImport } | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [newCalName, setNewCalName] = useState<string | null>(null);
  /** The panel beside the days. On a phone it comes over them, when it is asked for. */
  const drawer = usePresence(narrow && drawerOpen);
  const railOpen = narrow ? drawer.mounted : railPinned;
  const closeDrawer = () => setDrawerOpen(false);
  useBackLayer(narrow && drawerOpen, closeDrawer);
  // Android's back closes the create menu and cancels the new calendar's name, like Escape,
  // before it can leave the page. Both live in the rail, so they count only while it is open.
  useBackLayer(createMenu && railOpen && !readOnly, () => setCreateMenu(false));
  useBackLayer(newCalName !== null && railOpen, () => setNewCalName(null));
  const [chipDrag, setChipDrag] = useState<ChipDrag | null>(null);
  const chipDragRef = useRef<ChipDrag | null>(null);
  chipDragRef.current = chipDrag;

  useEffect(() => {
    const id = window.setInterval(() => setToday(todayIso()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const setView = useCallback((v: CalView) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* ignore */
    }
  }, []);

  const toggleRail = () => {
    if (narrow) {
      setDrawerOpen((open) => !open);
      return;
    }
    setRailPinned((open) => {
      try {
        localStorage.setItem(RAIL_KEY, open ? '0' : '1');
      } catch {
        /* ignore */
      }
      return !open;
    });
  };

  const weekStartsOn = data.settings.weekStartsOn;
  const { from, to } = rangeOf(view, cursor, weekStartsOn);
  const sources = useMemo(
    () => listSources(note, data, allNotes, unlockedIds),
    [note, data, allNotes, unlockedIds],
  );
  const sourcesById = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);
  const occurrences = useMemo(
    () => collectOccurrences(data, sources, allNotes, from, to),
    [data, sources, allNotes, from, to],
  );
  const overdue = useMemo(() => {
    if (view !== 'list' || cursor > today) return [];
    return collectOccurrences(data, sources, allNotes, addDays(today, -60), addDays(today, -1)).filter(
      (o) => !o.done && o.checkable && o.kind !== 'habit',
    );
  }, [view, cursor, today, data, sources, allNotes]);
  const miniFrom = startOfWeek(startOfMonth(cursor), weekStartsOn);
  const miniBusy = useMemo(() => {
    const occ = collectOccurrences(data, sources, allNotes, miniFrom, addDays(miniFrom, 41));
    return new Set(occ.filter((o) => o.kind !== 'habit').map((o) => o.date));
  }, [data, sources, allNotes, miniFrom]);

  /* ── goals ── */

  const goalsWithProgress = useMemo<GoalWithProgress[]>(
    () => data.goals.map((goal) => ({ goal, value: goalProgress(goal, data, allNotes, weekStartsOn) })),
    [data, allNotes, weekStartsOn],
  );
  const PERIOD_ORDER: Record<GoalPeriod, number> = { year: 0, semester: 1, quarter: 2, month: 3, week: 4 };
  const byPeriod = (a: GoalWithProgress, b: GoalWithProgress) =>
    PERIOD_ORDER[a.goal.period] - PERIOD_ORDER[b.goal.period] || a.goal.createdAt - b.goal.createdAt;
  /** Goals whose period contains the date the user is looking at. */
  const activeGoals = useMemo(
    () =>
      goalsWithProgress
        .filter(({ goal }) => {
          const r = periodRange(goal.period, goal.start, weekStartsOn);
          return r.from <= cursor && cursor <= r.to;
        })
        .sort(byPeriod),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [goalsWithProgress, cursor, weekStartsOn],
  );
  /** Goals whose whole period sits inside the long view's range. */
  const periodGoals = useMemo(
    () =>
      goalsWithProgress
        .filter(({ goal }) => {
          const r = periodRange(goal.period, goal.start, weekStartsOn);
          return r.from >= from && r.to <= to;
        })
        .sort(byPeriod),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [goalsWithProgress, from, to, weekStartsOn],
  );
  const trackOptions = useMemo<GoalTrackOption[]>(() => {
    const out: GoalTrackOption[] = data.items
      .filter((i) => i.kind === 'task' && i.repeat)
      .map((i) => ({
        value: `item:${i.id}`,
        label: `Tarefa: ${i.title || 'Sem título'}`,
        track: { kind: 'item', itemId: i.id },
      }));
    for (const n of allNotes) {
      if (n.trashedAt || n.archived || (n.lock && !unlockedIds.has(n.id))) continue;
      if (getNotePageType(n) !== 'routine') continue;
      for (const h of parseRoutineData(n.content).habits) {
        out.push({
          value: `habit:${n.id}:${h.id}`,
          label: `Hábito: ${h.title}${n.title.trim() ? ` (${n.title.trim()})` : ''}`,
          track: { kind: 'habit', noteId: n.id, habitId: h.id },
        });
      }
    }
    return out;
  }, [data.items, allNotes, unlockedIds]);

  const defaultGoalPeriod: GoalPeriod = isLongView(view) ? view : view === 'week' || view === '4day' || view === 'day' ? 'week' : 'month';
  const openNewGoal = useCallback(
    (period: GoalPeriod) => {
      if (readOnly) return;
      const color = CALENDAR_COLORS[data.goals.length % CALENDAR_COLORS.length].value;
      setGoalEditor({ goal: createGoal(period, cursor, weekStartsOn, color), isNew: true });
    },
    [readOnly, data.goals.length, cursor, weekStartsOn],
  );
  const saveGoal = (goal: CalGoal) => {
    commit((prev) => ({
      ...prev,
      goals: prev.goals.some((g) => g.id === goal.id) ? prev.goals.map((g) => (g.id === goal.id ? goal : g)) : [...prev.goals, goal],
    }));
    setGoalEditor(null);
  };
  const deleteGoal = (id: string) => {
    commit((prev) => ({ ...prev, goals: prev.goals.filter((g) => g.id !== id) }));
    setGoalEditor(null);
  };
  const bumpGoal = (goal: CalGoal, delta: number) => {
    if (readOnly || goal.track.kind !== 'manual') return;
    commit((prev) => ({
      ...prev,
      goals: prev.goals.map((g) =>
        g.id === goal.id ? { ...g, progress: Math.max(0, g.progress + delta), updatedAt: Date.now() } : g,
      ),
    }));
  };
  const repeatGoalNextPeriod = (goal: CalGoal) => {
    const next = periodRange(goal.period, stepPeriod(goal.period, goal.start, 1), weekStartsOn).from;
    const now = Date.now();
    commit((prev) => ({
      ...prev,
      goals: [...prev.goals, { ...goal, id: makePageItemId('meta'), start: next, progress: 0, createdAt: now, updatedAt: now }],
    }));
  };
  const goalMenu = (e: React.MouseEvent, goal: CalGoal) =>
    ctx(() =>
      [
        { kind: 'label', label: `${goal.title || 'Meta'} · ${periodLabel(goal.period, goal.start)}` },
        { label: 'Editar meta', icon: <EditIcon size={14} />, onSelect: () => setGoalEditor({ goal, isNew: false }) },
        goal.track.kind === 'manual' && !readOnly && { label: 'Marcar +1', icon: <PlusIcon size={14} />, onSelect: () => bumpGoal(goal, 1) },
        !readOnly && {
          label: 'Repetir no próximo período',
          icon: <CopyIcon size={14} />,
          onSelect: () => repeatGoalNextPeriod(goal),
        },
        { label: 'Ver o período', icon: <CalendarGridIcon size={14} />, onSelect: () => {
          setCursor(goal.start);
          setView(goal.period === 'week' ? 'week' : goal.period === 'month' ? 'month' : goal.period);
        } },
        { kind: 'separator' },
        !readOnly && { label: 'Excluir meta', icon: <TrashIcon size={14} />, danger: true, onSelect: () => deleteGoal(goal.id) },
      ].filter(Boolean) as MenuEntry[],
    )(e);

  /* ── mutations ── */

  const nativeCalendars = data.calendars;

  const [scopeRequest, setScopeRequest] = useState<ScopeRequest | null>(null);
  const askScope = useCallback(
    (title: string, confirmLabel: string, allowOne = true, danger = false) =>
      new Promise<EditScope | null>((resolve) =>
        setScopeRequest({
          title,
          confirmLabel,
          allowOne,
          danger,
          resolve: (scope) => {
            setScopeRequest(null);
            resolve(scope);
          },
        }),
      ),
    [],
  );

  const openCreate = useCallback(
    (date: string, startMin: number | null, endMin?: number, kind: 'event' | 'task' = 'event') => {
      if (readOnly) return;
      const visibleNative = sources.find((s) => s.kind === 'native' && !s.hidden && !s.readOnly);
      const item = createCalItem({
        date,
        kind,
        calendarId: visibleNative?.calendarId ?? DEFAULT_CALENDAR_ID,
        allDay: startMin === null,
        start: startMin === null ? undefined : hhmmOf(startMin),
        end: startMin === null ? undefined : hhmmOf(endMin ?? startMin + 60),
      });
      setEditor({ item, isNew: true, source: 'native' });
    },
    [readOnly, sources],
  );

  const updateOtherNote = useCallback(
    (noteId: string, transform: (content: string) => string) => {
      const target = allNotes.find((n) => n.id === noteId);
      if (!target || readOnly) return;
      onUpdateNoteContent(noteId, transform(target.content));
    },
    [allNotes, onUpdateNoteContent, readOnly],
  );

  const openOccurrence = useCallback(
    (occ: CalOccurrence) => {
      if (occ.sourceKind === 'native') {
        const item = data.items.find((i) => i.id === occ.itemId);
        if (!item) return;
        const readOnlyItem = Boolean(sourcesById.get(occ.sourceId)?.readOnly);
        if (item.repeat) {
          const view = resolveOccurrence(item, occ.seriesDate);
          if (item.kind === 'task') view.done = (item.doneDates ?? []).includes(occ.seriesDate);
          setEditor({ item: view, isNew: false, source: 'native', seriesDate: occ.seriesDate, readOnly: readOnlyItem });
        } else setEditor({ item, isNew: false, source: 'native', readOnly: readOnlyItem });
        return;
      }
      if (occ.sourceKind === 'agenda' && occ.noteId) {
        const target = allNotes.find((n) => n.id === occ.noteId);
        const ev = target ? parseAgendaData(target.content).events.find((e) => e.id === occ.itemId) : null;
        if (!ev) return;
        setEditor({
          isNew: false,
          source: 'agenda',
          noteId: occ.noteId,
          item: createCalItem({
            id: ev.id,
            date: ev.date,
            title: ev.title,
            notes: ev.notes,
            allDay: false,
            start: ev.startTime,
            end: ev.endTime ?? hhmmOf(minutesOf(ev.startTime) + 60),
          }),
        });
        return;
      }
      if (occ.sourceKind === 'holiday') {
        setCursor(occ.date);
        setView('day');
        return;
      }
      if (occ.noteId) onSelectNote(occ.noteId);
    },
    [data.items, allNotes, onSelectNote, setView, sourcesById],
  );

  const toggleDone = useCallback(
    (occ: CalOccurrence) => {
      if (readOnly || !occ.checkable) return;
      if (occ.sourceKind === 'native') {
        commit((prev) => ({
          ...prev,
          items: prev.items.map((i) => {
            if (i.id !== occ.itemId) return i;
            if (!i.repeat) return { ...i, done: !i.done, updatedAt: Date.now() };
            const set = new Set(i.doneDates ?? []);
            if (set.has(occ.seriesDate)) set.delete(occ.seriesDate);
            else set.add(occ.seriesDate);
            return { ...i, doneDates: [...set].sort(), updatedAt: Date.now() };
          }),
        }));
        return;
      }
      if (!occ.noteId) return;
      if (occ.sourceKind === 'agenda') {
        updateOtherNote(occ.noteId, (c) => JSON.stringify(toggleAgendaEventDone(parseAgendaData(c), occ.itemId)));
      } else {
        updateOtherNote(occ.noteId, (c) =>
          JSON.stringify(toggleRoutineHabitDone(parseRoutineData(c), occ.itemId, occ.date)),
        );
      }
    },
    [commit, readOnly, updateOtherNote],
  );

  const moveOccurrence = useCallback(
    (occ: CalOccurrence, date: string, startMin: number | null) => {
      if (readOnly || !occ.movable) return;
      if (occ.sourceKind === 'native' && occ.recurring) {
        const series = data.items.find((i) => i.id === occ.itemId);
        if (!series) return;
        const view = resolveOccurrence(series, occ.seriesDate);
        const edited: CalItem = { ...view, date };
        if (view.endDate) edited.endDate = addDays(date, diffDays(view.date, view.endDate));
        if (startMin !== null && !view.allDay && view.start) {
          edited.start = hhmmOf(startMin);
          edited.end = clockAt(startMin + (view.end ? timedLength(view.start, view.end) : 60));
        }
        void askScope('Mover evento recorrente', 'Mover').then((scope) => {
          if (!scope) return;
          commit((prev) => ({ ...prev, items: editRecurring(prev.items, occ.itemId, occ.seriesDate, edited, scope) }));
        });
        return;
      }
      if (occ.sourceKind === 'native') {
        commit((prev) => ({
          ...prev,
          items: prev.items.map((i) => {
            if (i.id !== occ.itemId) return i;
            const shift = diffDays(i.date, date);
            const next: CalItem = {
              ...i,
              date,
              endDate: i.endDate ? addDays(i.endDate, shift) : undefined,
              updatedAt: Date.now(),
            };
            if (startMin !== null && !i.allDay && i.start) {
              next.start = hhmmOf(startMin);
              next.end = clockAt(startMin + (i.end ? timedLength(i.start, i.end) : 60));
            }
            return next;
          }),
        }));
        return;
      }
      if (occ.sourceKind === 'agenda' && occ.noteId) {
        updateOtherNote(occ.noteId, (c) => {
          const agenda = parseAgendaData(c);
          const ev = agenda.events.find((e) => e.id === occ.itemId);
          if (!ev) return c;
          const patch: Parameters<typeof updateAgendaEvent>[2] = { date };
          if (startMin !== null) {
            patch.startTime = hhmmOf(startMin);
            patch.endTime = ev.endTime ? clockAt(startMin + timedLength(ev.startTime, ev.endTime)) : undefined;
          }
          return JSON.stringify(updateAgendaEvent(agenda, occ.itemId, patch));
        });
      }
    },
    [commit, readOnly, updateOtherNote, data.items, askScope],
  );

  const resizeOccurrence = useCallback(
    (occ: CalOccurrence, endMin: number) => {
      if (readOnly || !occ.movable) return;
      const end = hhmmOf(Math.min(24 * 60 - 1, endMin));
      if (occ.sourceKind === 'native' && occ.recurring) {
        const series = data.items.find((i) => i.id === occ.itemId);
        if (!series) return;
        const edited: CalItem = { ...resolveOccurrence(series, occ.seriesDate), end };
        void askScope('Alterar duração do evento recorrente', 'Alterar').then((scope) => {
          if (!scope) return;
          commit((prev) => ({ ...prev, items: editRecurring(prev.items, occ.itemId, occ.seriesDate, edited, scope) }));
        });
        return;
      }
      if (occ.sourceKind === 'native') {
        commit((prev) => ({
          ...prev,
          items: prev.items.map((i) => (i.id === occ.itemId ? { ...i, end, updatedAt: Date.now() } : i)),
        }));
      } else if (occ.sourceKind === 'agenda' && occ.noteId) {
        updateOtherNote(occ.noteId, (c) =>
          JSON.stringify(updateAgendaEvent(parseAgendaData(c), occ.itemId, { endTime: end })),
        );
      }
    },
    [commit, readOnly, updateOtherNote, data.items, askScope],
  );

  const deleteOccurrence = useCallback(
    (occ: CalOccurrence, scope: EditScope) => {
      if (readOnly) return;
      if (occ.sourceKind === 'native') {
        commit((prev) => ({ ...prev, items: deleteRecurring(prev.items, occ.itemId, occ.seriesDate, scope) }));
      } else if (occ.sourceKind === 'agenda' && occ.noteId) {
        updateOtherNote(occ.noteId, (c) => {
          const agenda = parseAgendaData(c);
          return JSON.stringify({ ...agenda, events: agenda.events.filter((e) => e.id !== occ.itemId) });
        });
      }
      setEditor(null);
    },
    [commit, readOnly, updateOtherNote],
  );

  const duplicateOccurrence = useCallback(
    (occ: CalOccurrence) => {
      if (readOnly || occ.sourceKind !== 'native') return;
      const series = data.items.find((i) => i.id === occ.itemId);
      if (!series) return;
      commit((prev) => {
        const item = series.repeat ? resolveOccurrence(series, occ.seriesDate) : series;
        const now = Date.now();
        const copy: CalItem = {
          ...item,
          id: makePageItemId('cal'),
          uid: undefined,
          origin: undefined,
          calendarId: isMirror(prev.calendars.find((c) => c.id === item.calendarId)) ? DEFAULT_CALENDAR_ID : item.calendarId,
          title: item.title ? `${item.title} (cópia)` : '',
          repeat: undefined,
          done: false,
          doneDates: undefined,
          exdates: undefined,
          overrides: undefined,
          createdAt: now,
          updatedAt: now,
        };
        return { ...prev, items: [...prev.items, copy] };
      });
    },
    [commit, readOnly, data.items],
  );

  const setItemColor = useCallback(
    (occ: CalOccurrence, color: string | undefined) => {
      if (readOnly) return;
      if (occ.sourceKind === 'native') {
        commit((prev) => ({
          ...prev,
          items: prev.items.map((i) => (i.id === occ.itemId ? { ...i, color, updatedAt: Date.now() } : i)),
        }));
      }
    },
    [commit, readOnly],
  );

  const saveEditor = useCallback(
    (item: CalItem, newContacts: CalContact[] = []) => {
      if (!editor || readOnly) return;
      const series = editor.seriesDate ? data.items.find((i) => i.id === item.id) : undefined;
      if (editor.source === 'native' && !editor.isNew && editor.seriesDate && series?.repeat) {
        const seriesDate = editor.seriesDate;
        const ruleChanged = JSON.stringify(series.repeat) !== JSON.stringify(item.repeat ?? null);
        void askScope('Editar evento recorrente', 'Salvar', !ruleChanged).then((scope) => {
          if (!scope) return;
          commit((prev) => ({
            ...prev,
            contacts: newContacts.length ? [...prev.contacts, ...newContacts] : prev.contacts,
            items: editRecurring(prev.items, item.id, seriesDate, item, scope),
          }));
          setEditor(null);
        });
        return;
      }
      if (editor.source === 'native') {
        commit((prev) => ({
          ...prev,
          contacts: newContacts.length ? [...prev.contacts, ...newContacts] : prev.contacts,
          items: editor.isNew ? [...prev.items, item] : prev.items.map((i) => (i.id === item.id ? item : i)),
        }));
      } else if (editor.noteId) {
        updateOtherNote(editor.noteId, (c) =>
          JSON.stringify(
            updateAgendaEvent(parseAgendaData(c), item.id, {
              title: item.title,
              notes: item.notes,
              date: item.date,
              startTime: item.start ?? '09:00',
              endTime: item.end,
            }),
          ),
        );
      }
      setEditor(null);
    },
    [editor, commit, readOnly, updateOtherNote, data.items, askScope],
  );

  /* ── sources ── */

  const toggleSource = (id: string) =>
    commit((prev) => {
      const hidden = new Set(prev.settings.hiddenSources);
      if (hidden.has(id)) hidden.delete(id);
      else hidden.add(id);
      return { ...prev, settings: { ...prev.settings, hiddenSources: [...hidden] } };
    });

  const setSourceColor = (source: CalendarSourceInfo, color: string) =>
    commit((prev) =>
      source.kind === 'native'
        ? { ...prev, calendars: prev.calendars.map((c) => (c.id === source.calendarId ? { ...c, color } : c)) }
        : { ...prev, settings: { ...prev.settings, sourceColors: { ...prev.settings.sourceColors, [source.id]: color } } },
    );

  const addCalendar = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    const used = new Set(data.calendars.map((c) => c.color));
    const color = CALENDAR_COLORS.find((c) => !used.has(c.value))?.value ?? CALENDAR_COLORS[0].value;
    commit((prev) => ({
      ...prev,
      calendars: [...prev.calendars, { id: makePageItemId('agenda'), name: clean.slice(0, 80), color }],
    }));
  };

  const renameCalendar = (id: string) => {
    const cal = data.calendars.find((c) => c.id === id);
    if (!cal) return;
    setNewCalName(null);
    setRenaming({ id, name: cal.name });
  };
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  // Android's back cancels the rename (in the rail), like Escape.
  useBackLayer(renaming !== null && railOpen, () => setRenaming(null));
  const commitRename = () => {
    if (!renaming) return;
    const name = renaming.name.trim();
    if (name) {
      commit((prev) => ({
        ...prev,
        calendars: prev.calendars.map((c) => (c.id === renaming.id ? { ...c, name: name.slice(0, 80) } : c)),
      }));
    }
    setRenaming(null);
  };

  const removeCalendar = (id: string) => {
    if (id === DEFAULT_CALENDAR_ID) return;
    commit((prev) => ({
      ...prev,
      calendars: prev.calendars.filter((c) => c.id !== id),
      items: prev.items.map((i) => (i.calendarId === id ? { ...i, calendarId: DEFAULT_CALENDAR_ID } : i)),
      settings: {
        ...prev.settings,
        hiddenSources: prev.settings.hiddenSources.filter((s) => s !== `native:${id}`),
      },
    }));
  };

  /* ── .ics: import, export, subscriptions ── */

  const exportCalendars = (calendarIds?: string[]) => {
    const names = calendarIds?.map((id) => data.calendars.find((c) => c.id === id)?.name).filter(Boolean) as string[] | undefined;
    const label = names?.length === 1 ? names[0] : note.title.trim() || 'Calendário';
    downloadText(`${slugForFile(label)}.ics`, exportIcs(data, calendarIds, label));
  };

  const pickImportFile = () => importInputRef.current?.click();
  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setPendingImport({ fileName: file.name, parsed: parseIcs(text, DEFAULT_CALENDAR_ID) });
  };
  const confirmImport = (target: { calendarId: string } | { newName: string }) => {
    if (!pendingImport) return;
    const { parsed } = pendingImport;
    commit((prev) => {
      let calendars = prev.calendars;
      let calendarId: string;
      if ('newName' in target) {
        const used = new Set(prev.calendars.map((c) => c.color));
        calendarId = makePageItemId('agenda');
        calendars = [
          ...prev.calendars,
          {
            id: calendarId,
            name: target.newName.slice(0, 80),
            color: CALENDAR_COLORS.find((c) => !used.has(c.value))?.value ?? CALENDAR_COLORS[0].value,
          },
        ];
      } else calendarId = target.calendarId;
      const incoming = parsed.items.map((i) => ({ ...i, calendarId }));
      return { ...prev, calendars, items: mergeImported(prev.items, incoming, calendarId).items };
    });
    setPendingImport(null);
  };

  const refreshingRef = useRef(new Set<string>());
  const refreshTriedRef = useRef(new Map<string, number>());
  const refreshSubscription = useCallback(
    async (calendarId: string, url: string): Promise<string | null> => {
      if (refreshingRef.current.has(calendarId)) return null;
      refreshingRef.current.add(calendarId);
      refreshTriedRef.current.set(calendarId, Date.now());
      try {
        const text = await fetchIcsFeed(url);
        const parsed = parseIcs(text, calendarId);
        commit((prev) => ({
          ...prev,
          calendars: prev.calendars.map((c) =>
            c.id === calendarId && c.subscription ? { ...c, subscription: { url: c.subscription.url, fetchedAt: Date.now() } } : c,
          ),
          items: replaceCalendarItems(prev.items, parsed.items, calendarId),
        }));
        return null;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Falha ao atualizar a agenda.';
        commit((prev) => ({
          ...prev,
          calendars: prev.calendars.map((c) =>
            c.id === calendarId && c.subscription ? { ...c, subscription: { ...c.subscription, error: message } } : c,
          ),
        }));
        return message;
      } finally {
        refreshingRef.current.delete(calendarId);
      }
    },
    [commit],
  );

  // Refresh subscribed calendars older than 30 minutes, now and every 10 minutes while open.
  const subsRef = useRef(data.calendars);
  subsRef.current = data.calendars;
  useEffect(() => {
    if (readOnly) return;
    const tick = () => {
      for (const c of subsRef.current) {
        if (!c.subscription) continue;
        if (c.subscription.fetchedAt && Date.now() - c.subscription.fetchedAt < 30 * 60_000) continue;
        // A failed download saves its error, which renders the page and lands here again:
        // without this pause an offline calendar would retry in a tight loop.
        if (Date.now() - (refreshTriedRef.current.get(c.id) ?? 0) < 9 * 60_000) continue;
        void refreshSubscription(c.id, c.subscription.url);
      }
    };
    tick();
    const id = window.setInterval(tick, 10 * 60_000);
    return () => window.clearInterval(id);
  }, [readOnly, refreshSubscription]);

  const subscribe = async (url: string, name: string): Promise<string | null> => {
    let text: string;
    try {
      text = await fetchIcsFeed(url);
    } catch (err) {
      return err instanceof Error ? err.message : 'Falha ao baixar a agenda.';
    }
    const calendarId = makePageItemId('agenda');
    const parsed = parseIcs(text, calendarId);
    commit((prev) => {
      const used = new Set(prev.calendars.map((c) => c.color));
      return {
        ...prev,
        calendars: [
          ...prev.calendars,
          {
            id: calendarId,
            name: (name || parsed.name || 'Agenda assinada').slice(0, 80),
            color: CALENDAR_COLORS.find((c) => !used.has(c.value))?.value ?? CALENDAR_COLORS[0].value,
            subscription: { url, fetchedAt: Date.now() },
          },
        ],
        items: [...prev.items, ...parsed.items],
      };
    });
    setSubscribeOpen(false);
    return null;
  };

  const unsubscribe = (id: string) =>
    commit((prev) => ({
      ...prev,
      calendars: prev.calendars.filter((c) => c.id !== id),
      items: prev.items.filter((i) => i.calendarId !== id),
      settings: { ...prev.settings, hiddenSources: prev.settings.hiddenSources.filter((s) => s !== `native:${id}`) },
    }));

  const googleCalendars = useMemo(
    () => page.calendars.flatMap((c): GoogleCalendarInfo[] => (c.google ? [{ id: c.google, name: c.name, color: c.color }] : [])),
    [page.calendars],
  );
  const follow = (chosen: GoogleCalendarInfo[]) => {
    commit((prev) => followGoogle(prev, chosen));
    setGoogleOpen(0);
  };
  const googleProblem = (googleId: string | undefined): string | null => {
    if (!googleId) return null;
    if (!googleLink) return 'não conectado neste aparelho';
    if (googleLink.missing?.includes(googleId)) return `não está na conta ${googleLink.email ?? 'conectada neste aparelho'}`;
    return googleLink.problem ?? null;
  };

  const addCalendarMenu = (e: React.MouseEvent) =>
    ctx(() => [
      { label: 'Nova agenda', icon: <PlusIcon size={14} />, onSelect: () => setNewCalName('') },
      canReadGoogle() && { label: 'Google Agenda…', icon: <GoogleMark />, onSelect: () => setGoogleOpen(Date.now()) },
      { label: 'Assinar agenda por link (Google, Proton…)', icon: <LinkIcon size={14} />, onSelect: () => setSubscribeOpen(true) },
      { label: 'Importar arquivo .ics…', icon: <UploadIcon size={14} />, onSelect: pickImportFile },
      { kind: 'separator' },
      { label: 'Exportar tudo (.ics)', icon: <DownloadIcon size={14} />, onSelect: () => exportCalendars() },
    ])(e);

  /* ── chip drag (month + all-day) ── */

  const handleChipPointerDown = useCallback(
    (e: ReactPointerEvent, occ: CalOccurrence) => {
      if (e.button !== 0 || readOnly || !occ.movable) return;
      e.stopPropagation();
      setChipDrag({ occ, x: e.clientX, y: e.clientY, moved: false, overDate: occ.date });
    },
    [readOnly],
  );

  useEffect(() => {
    if (!chipDrag) return;
    const onMove = (e: PointerEvent) => {
      const d = chipDragRef.current;
      if (!d) return;
      const moved = d.moved || Math.abs(e.clientX - d.x) > 4 || Math.abs(e.clientY - d.y) > 4;
      if (!moved) return;
      const over = dateUnder(e.clientX, e.clientY);
      if (!d.moved || over !== d.overDate) setChipDrag({ ...d, moved: true, overDate: over });
    };
    const onUp = () => {
      const d = chipDragRef.current;
      setChipDrag(null);
      if (!d || !d.moved || !d.overDate || d.overDate === d.occ.date) return;
      moveOccurrence(d.occ, d.overDate, null);
      // Swallow the click that follows the drag.
      const swallow = (ev: MouseEvent) => {
        ev.stopPropagation();
        ev.preventDefault();
      };
      window.addEventListener('click', swallow, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener('click', swallow, true), 0);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chipDrag !== null, moveOccurrence]);

  /* ── menus ── */

  const occMenu = useCallback(
    (occ: CalOccurrence): MenuEntry[] => {
      const source = sourcesById.get(occ.sourceId);
      const entries: (MenuEntry | false)[] = [
        { kind: 'label', label: `${occ.title || 'Sem título'} · ${timeLabel(occ)}` },
        occ.sourceKind === 'holiday' && { kind: 'label', label: occ.notes ?? 'Feriado' },
        occ.sourceKind !== 'holiday' && {
          label: occ.kind === 'habit' ? 'Abrir rotina' : 'Abrir',
          icon: occ.kind === 'habit' ? <ExternalLinkIcon size={14} /> : <EditIcon size={14} />,
          onSelect: () => openOccurrence(occ),
        },
        occ.checkable &&
          !readOnly && {
            label: occ.done ? 'Marcar como não feito' : 'Marcar como feito',
            icon: <CheckIcon size={14} />,
            onSelect: () => toggleDone(occ),
          },
        occ.sourceKind !== 'native' &&
          occ.kind !== 'habit' &&
          Boolean(occ.noteId) && {
            label: `Abrir página “${source?.name ?? 'Agenda'}”`,
            icon: <ExternalLinkIcon size={14} />,
            onSelect: () => onSelectNote(occ.noteId as string),
          },
        { kind: 'separator' },
        {
          label: 'Ir para o dia',
          onSelect: () => {
            setCursor(occ.date);
            setView('day');
          },
        },
        occ.sourceKind === 'native' &&
          !readOnly && {
            label: source?.readOnly ? 'Copiar para Pessoal' : 'Duplicar',
            icon: <CopyIcon size={14} />,
            onSelect: () => duplicateOccurrence(occ),
          },
        occ.sourceKind === 'native' &&
          !source?.readOnly &&
          !readOnly && {
            label: 'Cor',
            submenu: [
              { label: 'Cor da agenda', checked: !data.items.find((i) => i.id === occ.itemId)?.color, onSelect: () => setItemColor(occ, undefined) },
              { kind: 'separator' },
              ...CALENDAR_COLORS.map((c) => ({
                label: c.label,
                icon: <span className="cal-menu-swatch" style={{ background: c.value }} />,
                checked: data.items.find((i) => i.id === occ.itemId)?.color === c.value,
                onSelect: () => setItemColor(occ, c.value),
              })),
            ],
          },
        occ.recurring && occ.sourceKind === 'native' && { kind: 'label', label: describeRepeat(data.items.find((i) => i.id === occ.itemId)?.repeat, occ.date) },
        { kind: 'separator' },
        occ.sourceKind !== 'routine' &&
          occ.sourceKind !== 'holiday' &&
          !source?.readOnly &&
          !readOnly &&
          (occ.recurring
            ? {
                label: 'Excluir',
                icon: <TrashIcon size={14} />,
                danger: true,
                submenu: [
                  { label: 'Só este', danger: true, onSelect: () => deleteOccurrence(occ, 'one') },
                  ...(occ.sourceKind === 'native'
                    ? [{ label: 'Este e os seguintes', danger: true, onSelect: () => deleteOccurrence(occ, 'following') }]
                    : []),
                  { label: 'Todos os eventos', danger: true, onSelect: () => deleteOccurrence(occ, 'all') },
                ],
              }
            : {
                label: 'Excluir',
                icon: <TrashIcon size={14} />,
                danger: true,
                onSelect: () => deleteOccurrence(occ, 'all'),
              }),
      ];
      return entries.filter(Boolean) as MenuEntry[];
    },
    [sourcesById, openOccurrence, toggleDone, readOnly, onSelectNote, setView, duplicateOccurrence, data.items, setItemColor, deleteOccurrence],
  );

  const handleOccMenu = (e: React.MouseEvent, occ: CalOccurrence) => ctx(() => occMenu(occ))(e);

  const handleSlotMenu = (e: React.MouseEvent, date: string, startMin: number | null) =>
    ctx(() => [
      { kind: 'label', label: `${formatLongDate(date)}${startMin !== null ? ` · ${hhmmOf(startMin)}` : ''}` },
      !readOnly && {
        label: startMin !== null ? `Novo evento às ${hhmmOf(startMin)}` : 'Novo evento',
        icon: <PlusIcon size={14} />,
        shortcut: 'C',
        onSelect: () => openCreate(date, startMin),
      },
      !readOnly && {
        label: 'Nova tarefa',
        icon: <CheckIcon size={14} />,
        onSelect: () => openCreate(date, null, undefined, 'task'),
      },
      !readOnly && {
        label: 'Evento de dia inteiro',
        onSelect: () => openCreate(date, null),
      },
      { kind: 'separator' },
      {
        label: 'Ver este dia',
        onSelect: () => {
          setCursor(date);
          setView('day');
        },
      },
      date !== today && { label: 'Ir para hoje', shortcut: 'T', onSelect: () => setCursor(todayIso()) },
    ])(e);

  const sourceMenu = (source: CalendarSourceInfo): MenuEntry[] =>
    [
      { label: source.hidden ? 'Mostrar' : 'Ocultar', onSelect: () => toggleSource(source.id) },
      {
        label: 'Mostrar só esta',
        onSelect: () =>
          commit((prev) => ({
            ...prev,
            settings: { ...prev.settings, hiddenSources: sources.filter((s) => s.id !== source.id).map((s) => s.id) },
          })),
      },
      { kind: 'separator' },
      {
        label: 'Cor',
        submenu: CALENDAR_COLORS.map((c) => ({
          label: c.label,
          icon: <span className="cal-menu-swatch" style={{ background: c.value }} />,
          checked: source.color === c.value,
          onSelect: () => setSourceColor(source, c.value),
        })),
      },
      source.kind === 'native' && { label: 'Renomear', icon: <EditIcon size={14} />, onSelect: () => renameCalendar(source.calendarId as string) },
      source.kind === 'native' && {
        label: 'Exportar (.ics)',
        icon: <DownloadIcon size={14} />,
        onSelect: () => exportCalendars([source.calendarId as string]),
      },
      source.readOnly && {
        label: 'Atualizar agora',
        icon: <RepeatIcon size={14} />,
        onSelect: () => {
          const cal = data.calendars.find((c) => c.id === source.calendarId);
          if (cal?.subscription) void refreshSubscription(cal.id, cal.subscription.url);
          // How it goes shows in the row.
          if (cal?.google) void readGoogleCalendars([cal.google]).catch(() => {});
        },
      },
      canReadGoogle() &&
        Boolean(data.calendars.find((c) => c.id === source.calendarId)?.google) && {
          label: 'Escolher agendas do Google…',
          icon: <GoogleMark />,
          onSelect: () => setGoogleOpen(Date.now()),
        },
      source.readOnly && {
        label: 'Tirar deste calendário',
        icon: <TrashIcon size={14} />,
        danger: true,
        onSelect: () => unsubscribe(source.calendarId as string),
      },
      source.kind !== 'native' &&
        Boolean(source.noteId) && { label: 'Abrir página', icon: <ExternalLinkIcon size={14} />, onSelect: () => onSelectNote(source.noteId as string) },
      source.kind === 'native' &&
        !source.readOnly &&
        source.calendarId !== DEFAULT_CALENDAR_ID && { kind: 'separator' },
      source.kind === 'native' &&
        !source.readOnly &&
        source.calendarId !== DEFAULT_CALENDAR_ID && {
          label: 'Remover agenda (itens vão para Pessoal)',
          icon: <TrashIcon size={14} />,
          danger: true,
          onSelect: () => removeCalendar(source.calendarId as string),
        },
    ].filter(Boolean) as MenuEntry[];

  /* ── focus from search ── */

  const handledFocusRef = useRef<number | null>(null);
  useEffect(() => {
    if (!focusRequest || handledFocusRef.current === focusRequest.token) return;
    handledFocusRef.current = focusRequest.token;
    setCursor(focusRequest.date);
    if (view === 'list' || isLongView(view)) setView('day');
    const item = data.items.find((i) => i.id === focusRequest.itemId);
    const readOnlyItem = isMirror(data.calendars.find((c) => c.id === item?.calendarId));
    if (item?.repeat) {
      setEditor({ item: resolveOccurrence(item, focusRequest.date), isNew: false, source: 'native', seriesDate: focusRequest.date, readOnly: readOnlyItem });
    } else if (item) setEditor({ item, isNew: false, source: 'native', readOnly: readOnlyItem });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest?.token]);

  /* ── contacts ── */

  const contactsById = useMemo(() => new Map(data.contacts.map((c) => [c.id, c])), [data.contacts]);
  const peopleOf = useCallback(
    (ids: string[] | undefined) => (ids ?? []).map((id) => contactsById.get(id)).filter((c): c is CalContact => Boolean(c)),
    [contactsById],
  );

  const saveContact = (contact: CalContact) => {
    commit((prev) => ({
      ...prev,
      contacts: prev.contacts.some((c) => c.id === contact.id)
        ? prev.contacts.map((c) => (c.id === contact.id ? contact : c))
        : [...prev.contacts, contact],
    }));
    setContactEditor(null);
  };

  const deleteContact = (id: string) => {
    commit((prev) => ({
      ...prev,
      contacts: prev.contacts.filter((c) => c.id !== id),
      items: prev.items.map((i) => {
        if (!i.people?.includes(id)) return i;
        const people = i.people.filter((x) => x !== id);
        return { ...i, people: people.length ? people : undefined };
      }),
    }));
    setContactEditor(null);
  };

  const newContact = () =>
    setContactEditor({
      isNew: true,
      contact: { id: makePageItemId('pessoa'), name: '', color: AVATAR_COLORS[data.contacts.length % AVATAR_COLORS.length] },
    });

  const contactMenu = (c: CalContact): MenuEntry[] =>
    [
      { kind: 'label', label: c.name },
      { label: 'Editar contato', icon: <EditIcon size={14} />, onSelect: () => setContactEditor({ contact: c, isNew: false }) },
      c.email &&
        /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(c.email.trim()) && {
          label: 'Enviar e-mail',
          icon: <ExternalLinkIcon size={14} />,
          onSelect: () => window.open(`mailto:${c.email!.trim()}`, '_self'),
        },
      c.email && { label: 'Copiar e-mail', icon: <CopyIcon size={14} />, onSelect: () => void navigator.clipboard?.writeText(c.email as string) },
      { kind: 'separator' },
      !readOnly && { label: 'Excluir contato', icon: <TrashIcon size={14} />, danger: true, onSelect: () => deleteContact(c.id) },
    ].filter(Boolean) as MenuEntry[];

  /* ── keyboard ── */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editor || contactEditor || goalEditor || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      // Any open dialog/menu (palette, settings, context menu) keeps the keys.
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      const k = e.key.toLowerCase();
      const map: Record<string, () => void> = {
        t: () => setCursor(todayIso()),
        d: () => setView('day'),
        x: () => setView('4day'),
        w: () => setView('week'),
        s: () => setView('week'),
        m: () => setView('month'),
        a: () => setView('list'),
        q: () => setView('quarter'),
        h: () => setView('semester'),
        y: () => setView('year'),
        g: () => openNewGoal(defaultGoalPeriod),
        c: () => openCreate(cursor, isDayless(view) ? null : 9 * 60),
        arrowleft: () => setCursor((c) => stepView(view, c, -1)),
        j: () => setCursor((c) => stepView(view, c, 1)),
        arrowright: () => setCursor((c) => stepView(view, c, 1)),
        k: () => setCursor((c) => stepView(view, c, -1)),
      };
      const fn = map[k];
      if (fn) {
        e.preventDefault();
        fn();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editor, contactEditor, goalEditor, view, cursor, openCreate, setView, openNewGoal, defaultGoalPeriod]);

  const days = isDayless(view) ? [] : daysBetween(from, to);
  const nativeSources = sources.filter((s) => s.kind === 'native');
  const pageSources = sources.filter((s) => s.kind !== 'native');

  const sourceTitle = (s: CalendarSourceInfo): string => {
    if (s.kind === 'agenda') return 'Página Agenda';
    if (s.kind === 'routine') return 'Página de rotina (hábitos)';
    if (s.kind === 'holiday') return 'Feriados nacionais, pontos facultativos e datas comemorativas';
    const calendar = data.calendars.find((c) => c.id === s.calendarId);
    if (calendar?.google) {
      const problem = googleProblem(calendar.google);
      if (problem) return `Google Agenda: ${problem}`;
      return googleLink?.readAt ? `Google Agenda (somente leitura) · atualizada às ${clock(googleLink.readAt)}` : 'Google Agenda (somente leitura)';
    }
    const sub = calendar?.subscription;
    if (!sub) return 'Agenda deste calendário';
    if (sub.error) return `Agenda assinada — erro ao atualizar: ${sub.error}`;
    return sub.fetchedAt
      ? `Agenda assinada (somente leitura) · atualizada às ${clock(sub.fetchedAt)}`
      : 'Agenda assinada (somente leitura)';
  };

  const sourceFails = (s: CalendarSourceInfo) => {
    const calendar = data.calendars.find((c) => c.id === s.calendarId);
    return Boolean(calendar?.subscription?.error || googleProblem(calendar?.google));
  };

  const sourceRow = (s: CalendarSourceInfo) =>
    renaming && s.calendarId === renaming.id ? (
      <input
        key={s.id}
        className="cal-input cal-source-rename"
        autoFocus
        value={renaming.name}
        onChange={(e) => setRenaming({ ...renaming, name: e.target.value })}
        onBlur={commitRename}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commitRename();
          if (e.key === 'Escape') setRenaming(null);
        }}
      />
    ) : (
      <label
        key={s.id}
        className={`cal-source${s.hidden ? ' is-hidden' : ''}`}
        onContextMenu={ctx(() => sourceMenu(s))}
        title={sourceTitle(s)}
      >
        <input type="checkbox" checked={!s.hidden} onChange={() => toggleSource(s.id)} />
        <span className="cal-source-box" style={{ '--cal-color': s.color } as React.CSSProperties}>
          {!s.hidden && <CheckIcon size={12} />}
        </span>
        <span className="cal-source-name">{s.name}</span>
        {s.readOnly && (
          <span
            className={`cal-source-sub${sourceFails(s) ? ' is-error' : ''}`}
            aria-hidden="true"
          >
            {sourceFails(s) ? '!' : data.calendars.find((c) => c.id === s.calendarId)?.google ? <GoogleMark size={12} /> : <LinkIcon size={12} />}
          </span>
        )}
      </label>
    );

  return (
    <div className={`cal-page${railOpen ? '' : ' is-rail-closed'}`}>
      <header className="cal-toolbar">
        <button type="button" className="icon-btn" onClick={toggleRail} aria-label={(narrow ? drawerOpen : railPinned) ? 'Esconder painel do calendário' : 'Mostrar painel do calendário'} title="Painel do calendário">
          <SidebarIcon size={16} />
        </button>
        <input
          type="text"
          className="cal-title-input"
          value={note.title}
          placeholder="Calendário"
          onChange={(e) => onUpdateTitle(e.target.value)}
          aria-label="Título do calendário"
          readOnly={readOnly}
        />
        <button type="button" className="spec-ghost-btn" onClick={() => setCursor(todayIso())} title="Hoje (T)">
          Hoje
        </button>
        <div className="cal-nav">
          <button type="button" className="icon-btn" onClick={() => setCursor((c) => stepView(view, c, -1))} aria-label="Anterior" title="Anterior (←)">
            <ChevronLeftIcon size={16} />
          </button>
          <button type="button" className="icon-btn" onClick={() => setCursor((c) => stepView(view, c, 1))} aria-label="Próximo" title="Próximo (→)">
            <ChevronRightIcon size={16} />
          </button>
        </div>
        <h2 className="cal-period">{capitalize(periodTitle(view, from, to, cursor))}</h2>
        <span className="cal-toolbar-spacer" />
        <SegmentedControl<CalView>
          options={[
            { value: 'day', label: 'Dia' },
            { value: '4day', label: '4 dias' },
            { value: 'week', label: 'Semana' },
            { value: 'month', label: 'Mês' },
            { value: 'quarter', label: 'Trimestre' },
            { value: 'semester', label: 'Semestre' },
            { value: 'year', label: 'Ano' },
            { value: 'list', label: 'Agenda' },
          ]}
          value={view}
          onChange={setView}
          ariaLabel="Visão do calendário"
        />
      </header>

      <div className="cal-body">
        {narrow && drawer.mounted && <div className="cal-rail-scrim" data-motion={drawer.stage} onClick={closeDrawer} />}
        {railOpen && (
          <aside className="cal-rail" data-motion={narrow ? drawer.stage : undefined} aria-label="Agendas">
            {!readOnly && (
              <div className="cal-create">
                <button type="button" className="cal-create-btn" onClick={() => openCreate(cursor, isDayless(view) ? null : 9 * 60)} title="Criar (C)">
                  <PlusIcon size={16} />
                  Criar
                </button>
                <button
                  type="button"
                  className="cal-create-more"
                  aria-label="Mais opções de criação"
                  aria-expanded={createMenu}
                  onClick={() => setCreateMenu((o) => !o)}
                >
                  <ChevronRightIcon size={12} />
                </button>
                {createMenu && (
                  <div className="cal-create-menu" onMouseLeave={() => setCreateMenu(false)}>
                    <button type="button" onClick={() => { setCreateMenu(false); openCreate(cursor, 9 * 60); }}>Evento</button>
                    <button type="button" onClick={() => { setCreateMenu(false); openCreate(cursor, null, undefined, 'task'); }}>Tarefa</button>
                    <button type="button" onClick={() => { setCreateMenu(false); openCreate(cursor, null); }}>Evento de dia inteiro</button>
                    <button type="button" onClick={() => { setCreateMenu(false); openNewGoal(defaultGoalPeriod); }}>Meta</button>
                  </div>
                )}
              </div>
            )}

            <MiniMonth
              cursor={cursor}
              selectedFrom={isLongView(view) ? cursor : view === 'month' ? startOfMonth(cursor) : from}
              selectedTo={
                isLongView(view) || view === 'list'
                  ? isLongView(view)
                    ? cursor
                    : from
                  : view === 'month'
                    ? addDays(addMonths(startOfMonth(cursor), 1), -1)
                    : to
              }
              today={today}
              weekStartsOn={weekStartsOn}
              busy={miniBusy}
              onPick={(d) => {
                setCursor(d);
                closeDrawer();
              }}
            />

            <div className="cal-sources">
              <div className="cal-sources-head">
                <span>Minhas agendas</span>
                {!readOnly && (
                  <button type="button" className="icon-btn" onClick={addCalendarMenu} aria-label="Adicionar agenda" title="Nova agenda, assinar por link ou importar">
                    <PlusIcon size={14} />
                  </button>
                )}
              </div>
              {nativeSources.map(sourceRow)}
              {newCalName !== null && (
                <input
                  className="cal-input cal-source-rename"
                  autoFocus
                  placeholder="Nome da agenda"
                  value={newCalName}
                  onChange={(e) => setNewCalName(e.target.value)}
                  onBlur={() => {
                    addCalendar(newCalName);
                    setNewCalName(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      addCalendar(newCalName);
                      setNewCalName(null);
                    }
                    if (e.key === 'Escape') setNewCalName(null);
                  }}
                />
              )}
              {!readOnly && canReadGoogle() && (googleCalendars.length === 0 || !googleLink || googleLink.expired) && (
                <button type="button" className="cal-google-add" onClick={() => setGoogleOpen(Date.now())}>
                  <GoogleMark />
                  <span>{googleCalendars.length === 0 ? 'Trazer do Google Agenda' : googleLink ? 'Conectar o Google de novo' : 'Conectar o Google aqui'}</span>
                </button>
              )}
              {pageSources.length > 0 && (
                <>
                  <div className="cal-sources-head">
                    <span>Outras agendas</span>
                  </div>
                  {pageSources.map(sourceRow)}
                </>
              )}
            </div>

            <div className="cal-sources">
              <div className="cal-sources-head">
                <span>Metas</span>
                {!readOnly && (
                  <button type="button" className="icon-btn" onClick={() => openNewGoal(defaultGoalPeriod)} aria-label="Nova meta" title="Nova meta (G)">
                    <PlusIcon size={14} />
                  </button>
                )}
              </div>
              {activeGoals.length === 0 ? (
                <p className="cal-rail-empty">Metas da semana, do mês, do trimestre ou do ano aparecem aqui.</p>
              ) : (
                activeGoals.map((g) => (
                  <GoalRow
                    key={g.goal.id}
                    entry={g}
                    compact
                    readOnly={readOnly}
                    onOpen={(goal) => setGoalEditor({ goal, isNew: false })}
                    onBump={bumpGoal}
                    onMenu={goalMenu}
                  />
                ))
              )}
            </div>

            <div className="cal-sources">
              <div className="cal-sources-head">
                <span>Pessoas</span>
                {!readOnly && (
                  <button type="button" className="icon-btn" onClick={newContact} aria-label="Novo contato" title="Novo contato">
                    <PlusIcon size={14} />
                  </button>
                )}
              </div>
              {data.contacts.length === 0 ? (
                <p className="cal-rail-empty">Adicione pessoas aqui ou direto num evento.</p>
              ) : (
                data.contacts
                  .slice()
                  .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
                  .map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className="cal-contact-row"
                      onClick={() => setContactEditor({ contact: c, isNew: false })}
                      onContextMenu={ctx(() => contactMenu(c))}
                    >
                      <Avatar contact={c} size={22} />
                      <span className="cal-source-name">{c.name}</span>
                    </button>
                  ))
              )}
            </div>

            <div className="cal-rail-foot">
              <label className="cal-rail-setting">
                Semana começa
                <select
                  className="cal-input"
                  value={weekStartsOn}
                  onChange={(e) =>
                    commit((prev) => ({
                      ...prev,
                      settings: { ...prev.settings, weekStartsOn: e.target.value === '1' ? 1 : 0 },
                    }))
                  }
                >
                  <option value={0}>no domingo</option>
                  <option value={1}>na segunda</option>
                </select>
              </label>
              <p className="cal-rail-hint">
                Atalhos: <kbd>T</kbd> hoje · <kbd>D</kbd> <kbd>X</kbd> <kbd>W</kbd> <kbd>M</kbd> <kbd>Q</kbd> <kbd>H</kbd> <kbd>Y</kbd> <kbd>A</kbd> visões ·{' '}
                <kbd>←</kbd>
                <kbd>→</kbd> navegar · <kbd>C</kbd> criar · <kbd>G</kbd> meta
              </p>
            </div>
          </aside>
        )}

        <main className="cal-main">
          {isLongView(view) ? (
            <PeriodView
              kind={view}
              from={from}
              to={to}
              today={today}
              weekStartsOn={weekStartsOn}
              occurrences={occurrences}
              goals={periodGoals}
              readOnly={readOnly}
              onGoDay={(d) => {
                setCursor(d);
                setView('day');
              }}
              onGoMonth={(d) => {
                setCursor(d);
                setView('month');
              }}
              onOpenGoal={(goal) => setGoalEditor({ goal, isNew: false })}
              onNewGoal={openNewGoal}
              onBumpGoal={bumpGoal}
              onGoalMenu={goalMenu}
            />
          ) : view === 'month' ? (
            <MonthGrid
              from={from}
              cursor={cursor}
              today={today}
              weekStartsOn={weekStartsOn}
              occurrences={occurrences}
              readOnly={readOnly}
              chipDrag={chipDrag}
              onChipPointerDown={handleChipPointerDown}
              onCreate={(d, m) => openCreate(d, m)}
              onOpen={openOccurrence}
              onToggle={toggleDone}
              onOccMenu={handleOccMenu}
              onSlotMenu={handleSlotMenu}
              onGoDay={(d) => {
                setCursor(d);
                setView('day');
              }}
            />
          ) : view === 'list' ? (
            <ListView
              occurrences={occurrences}
              overdue={overdue}
              today={today}
              sourcesById={sourcesById}
              peopleOf={peopleOf}
              onOpen={openOccurrence}
              onToggle={toggleDone}
              onOccMenu={handleOccMenu}
              onGoDay={(d) => {
                setCursor(d);
                setView('day');
              }}
            />
          ) : (
            <TimeGrid
              key={`${view}-${from}`}
              days={days}
              occurrences={occurrences}
              today={today}
              readOnly={readOnly}
              chipDrag={chipDrag}
              onChipPointerDown={handleChipPointerDown}
              onCreate={(d, a, b) => openCreate(d, a, b)}
              onOpen={openOccurrence}
              onToggle={toggleDone}
              onMove={moveOccurrence}
              onResize={resizeOccurrence}
              peopleOf={peopleOf}
              onOccMenu={handleOccMenu}
              onSlotMenu={handleSlotMenu}
              onGoDay={(d) => {
                setCursor(d);
                setView('day');
              }}
            />
          )}
        </main>
      </div>

      <ModalPresence value={contactEditor}>
        {(ce) => (
          <ContactEditor
            key={ce.contact.id}
            contact={ce.contact}
            isNew={ce.isNew}
            eventCount={data.items.filter((i) => i.people?.includes(ce.contact.id)).length}
            onSave={saveContact}
            onDelete={readOnly ? undefined : () => deleteContact(ce.contact.id)}
            onClose={() => setContactEditor(null)}
          />
        )}
      </ModalPresence>

      <ModalPresence value={editor}>
        {(ed) => (
          <EventEditor
            key={ed.item.id}
            item={ed.item}
            isNew={ed.isNew}
            calendars={ed.readOnly ? nativeCalendars : nativeCalendars.filter((c) => !isMirror(c))}
            contacts={data.contacts}
            ownerNoteId={note.id}
            limited={ed.source === 'agenda' ? 'agenda' : null}
            readOnlyNote={ed.readOnly ? 'Mude no app de onde ele vem.' : undefined}
            onSave={saveEditor}
            onDuplicate={
              readOnly || ed.source !== 'native'
                ? undefined
                : (draft, newContacts) => {
                    if (newContacts.length) {
                      commit((prev) => ({ ...prev, contacts: [...prev.contacts, ...newContacts] }));
                    }
                    const now = Date.now();
                    setEditor({
                      isNew: true,
                      source: 'native',
                      item: {
                        ...draft,
                        id: makePageItemId('cal'),
                        uid: undefined,
                        origin: undefined,
                        calendarId: ed.readOnly ? DEFAULT_CALENDAR_ID : draft.calendarId,
                        title: draft.title ? `${draft.title} (cópia)` : '',
                        done: false,
                        doneDates: undefined,
                        exdates: undefined,
                        overrides: undefined,
                        createdAt: now,
                        updatedAt: now,
                      },
                    });
                  }
            }
            onDelete={
              readOnly
                ? undefined
                : () => {
                    const series = ed.source === 'native' ? data.items.find((i) => i.id === ed.item.id) : undefined;
                    if (series?.repeat && ed.seriesDate) {
                      const seriesDate = ed.seriesDate;
                      void askScope('Excluir evento recorrente', 'Excluir', true, true).then((scope) => {
                        if (!scope) return;
                        commit((prev) => ({ ...prev, items: deleteRecurring(prev.items, series.id, seriesDate, scope) }));
                        setEditor(null);
                      });
                      return;
                    }
                    const occ = occurrences.find((o) => o.itemId === ed.item.id);
                    if (occ) deleteOccurrence(occ, 'all');
                    else if (ed.source === 'native') {
                      commit((prev) => ({ ...prev, items: prev.items.filter((i) => i.id !== ed.item.id) }));
                      setEditor(null);
                    }
                  }
            }
            onClose={() => setEditor(null)}
          />
        )}
      </ModalPresence>
      <ModalPresence value={goalEditor}>
        {(ge) => (
          <GoalEditor
            key={ge.goal.id}
            goal={ge.goal}
            isNew={ge.isNew}
            weekStartsOn={weekStartsOn}
            trackOptions={trackOptions}
            onSave={saveGoal}
            onDelete={readOnly ? undefined : () => deleteGoal(ge.goal.id)}
            onClose={() => setGoalEditor(null)}
          />
        )}
      </ModalPresence>
      <ModalPresence value={scopeRequest}>
        {(req) => <ScopeDialog request={req} />}
      </ModalPresence>
      <ModalPresence value={googleOpen}>
        {(opened) => <GoogleCalendarDialog key={opened} followed={googleCalendars} onFollow={follow} onClose={() => setGoogleOpen(0)} />}
      </ModalPresence>
      <ModalPresence value={subscribeOpen}>
        {() => <SubscribeDialog onSubscribe={subscribe} onClose={() => setSubscribeOpen(false)} />}
      </ModalPresence>
      <ModalPresence value={pendingImport}>
        {(imp) => (
          <ImportDialog
            fileName={imp.fileName}
            calendarName={imp.parsed.name}
            count={imp.parsed.items.length}
            skipped={imp.parsed.skipped}
            calendars={data.calendars}
            onImport={confirmImport}
            onClose={() => setPendingImport(null)}
          />
        )}
      </ModalPresence>
      <input
        ref={importInputRef}
        type="file"
        accept=".ics,text/calendar"
        hidden
        onChange={(e) => {
          void handleImportFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </div>
  );
}
