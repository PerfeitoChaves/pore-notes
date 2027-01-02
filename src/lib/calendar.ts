/**
 * Unified calendar: its own events/tasks (stored as JSON in a `calendar` page), plus the events of
 * every Agenda page and the habits of every Routine page, read and written in place (no copies).
 */
import type { Note } from '../types/note';
import { withMirror } from './calendarMirror';
import { HOLIDAY_SOURCE_ID, holidaysBetween } from './holidays';
import {
  getNotePageType,
  makePageItemId,
  parseAgendaData,
  parseRoutineData,
  type AgendaData,
  type RoutineData,
} from './pageTypes';

/* ───────────────────────────── Types ───────────────────────────── */

export type CalItemKind = 'event' | 'task';
export type RepeatFreq = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface RepeatRule {
  freq: RepeatFreq;
  /** Every N days/weeks/months/years (quarterly = monthly ×3, semiannual = monthly ×6). */
  interval: number;
  /** Weekly: weekdays (0 = domingo). Empty/absent = the start date's weekday. */
  byWeekday?: number[];
  /** Monthly: same day number, or the same "nth weekday" (e.g. 2ª terça; last = -1). */
  monthlyBy?: 'monthday' | 'weekday';
  /** Last allowed date (inclusive), YYYY-MM-DD. */
  until?: string;
  /** Total number of occurrences. */
  count?: number;
}

export interface CalItem {
  id: string;
  /** iCalendar UID, kept for items imported from .ics files or subscriptions. */
  uid?: string;
  kind: CalItemKind;
  title: string;
  calendarId: string;
  /** Start day, YYYY-MM-DD. */
  date: string;
  /** Last day for multi-day all-day items (inclusive). */
  endDate?: string;
  allDay: boolean;
  start?: string; // HH:mm
  /** HH:mm. Before `start`, it is on the next day (22:00–02:00). */
  end?: string;
  location?: string;
  /** Address line under the place name, when picked from suggestions. */
  locationAddress?: string;
  /** Coordinates of the picked place (for the map link). */
  geo?: { lat: number; lon: number };
  notes?: string;
  color?: string;
  /** `preset:<id>` (gradient), `media:<id>` (uploaded image) or an https image URL. */
  cover?: string;
  /** Contact ids taking part. */
  people?: string[];
  /** Related link (meeting, ticket, document…). */
  link?: string;
  /** The event's own page in the Google calendar it comes from, which is where it can be changed. */
  origin?: string;
  /**
   * Minutes before the start to remind. All-day items count from 09:00 of the day
   * (0 = no dia às 9h, 1440 = 1 dia antes às 9h).
   */
  reminders?: number[];
  repeat?: RepeatRule;
  /** Single (non-repeating) task done. */
  done?: boolean;
  /** Occurrence dates done, for repeating tasks. */
  doneDates?: string[];
  /** Occurrence dates removed from a series. */
  exdates?: string[];
  /** Per-occurrence changes of a series, keyed by the occurrence's original date. */
  overrides?: Record<string, OccurrenceOverride>;
  createdAt: number;
  updatedAt: number;
}

/** Fields one occurrence of a series may change. '' / null / [] mean "cleared for this one". */
export const OVERRIDE_FIELDS = [
  'title',
  'date',
  'allDay',
  'start',
  'end',
  'location',
  'locationAddress',
  'geo',
  'notes',
  'color',
  'cover',
  'people',
  'link',
] as const;
export type OverrideField = (typeof OVERRIDE_FIELDS)[number];
export type OccurrenceOverride = {
  [K in OverrideField]?: CalItem[K] | '' | null;
};

export type EditScope = 'one' | 'following' | 'all';

export interface NativeCalendar {
  id: string;
  name: string;
  color: string;
  /** Read-only calendar mirrored from an iCal link (Google, Proton, Outlook…). */
  subscription?: CalendarSubscription;
  /** Read-only calendar of the person's Google account: its id there. Each device reads its events (`calendarMirror`). */
  google?: string;
}

/** What is in it comes from elsewhere, and can only be changed there. */
export const isMirror = (calendar: NativeCalendar | undefined) => Boolean(calendar?.subscription || calendar?.google);

export interface CalendarSubscription {
  url: string;
  fetchedAt?: number;
  error?: string;
}

export interface CalContact {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  color: string;
}

export interface CalendarSettings {
  /** 0 = domingo, 1 = segunda. */
  weekStartsOn: 0 | 1;
  /** Hidden source ids (native:<id>, agenda:<noteId>, routine:<noteId>). */
  hiddenSources: string[];
  /** Colours picked for Agenda/Routine pages. */
  sourceColors: Record<string, string>;
}

export interface CalendarData {
  v: 1;
  calendars: NativeCalendar[];
  items: CalItem[];
  contacts: CalContact[];
  goals: CalGoal[];
  settings: CalendarSettings;
}

export type GoalPeriod = 'week' | 'month' | 'quarter' | 'semester' | 'year';

/** How a goal's progress is counted. */
export type GoalTrack =
  | { kind: 'manual' }
  /** Every task of this calendar completed inside the period. */
  | { kind: 'tasks' }
  /** Completions of one (usually repeating) task of this calendar. */
  | { kind: 'item'; itemId: string }
  /** Days a routine habit was checked. */
  | { kind: 'habit'; noteId: string; habitId: string };

export interface CalGoal {
  id: string;
  title: string;
  period: GoalPeriod;
  /** First day of the period it belongs to. */
  start: string;
  target: number;
  unit?: string;
  /** Manual progress (used when track.kind = manual). */
  progress: number;
  track: GoalTrack;
  color: string;
  createdAt: number;
  updatedAt: number;
}

export type SourceKind = 'native' | 'agenda' | 'routine' | 'holiday';

export interface CalendarSourceInfo {
  id: string;
  kind: SourceKind;
  name: string;
  color: string;
  hidden: boolean;
  /** Agenda/Routine page that owns the data. */
  noteId?: string;
  /** Native calendar id. */
  calendarId?: string;
  /** Mirrored from an iCal link: shown, never edited here. */
  readOnly?: boolean;
}

/** One concrete appearance of an item on a day. */
export interface CalOccurrence {
  key: string;
  sourceId: string;
  sourceKind: SourceKind;
  itemId: string;
  kind: CalItemKind | 'habit';
  title: string;
  notes?: string;
  location?: string;
  cover?: string;
  link?: string;
  people?: string[];
  /** Occurrence start day. */
  date: string;
  /** Occurrence last day (same as date unless multi-day). */
  endDate: string;
  allDay: boolean;
  start?: string;
  end?: string;
  color: string;
  done: boolean;
  /** Whether it can be marked done (tasks, habits, agenda events). */
  checkable: boolean;
  recurring: boolean;
  /** Original date of this occurrence inside its series (= date unless moved). */
  seriesDate: string;
  /** Can be dragged to another day/time. */
  movable: boolean;
  noteId?: string;
}

/* ───────────────────────────── Colours ───────────────────────────── */

export const CALENDAR_COLORS: { id: string; label: string; value: string }[] = [
  { id: 'grafite', label: 'Grafite', value: '#5f6368' },
  { id: 'tomate', label: 'Tomate', value: '#d93025' },
  { id: 'tangerina', label: 'Tangerina', value: '#f4511e' },
  { id: 'banana', label: 'Banana', value: '#e8a800' },
  { id: 'salvia', label: 'Sálvia', value: '#33b679' },
  { id: 'manjericao', label: 'Manjericão', value: '#0b8043' },
  { id: 'pavao', label: 'Pavão', value: '#2b6cb0' },
  { id: 'mirtilo', label: 'Mirtilo', value: '#3f51b5' },
  { id: 'lavanda', label: 'Lavanda', value: '#7986cb' },
  { id: 'uva', label: 'Uva', value: '#8e24aa' },
  { id: 'flamingo', label: 'Flamingo', value: '#e67c73' },
];

const VALID_COLOR = /^#[0-9a-f]{6}$/i;
const AGENDA_DEFAULT_COLOR = '#2b6cb0';
const ROUTINE_DEFAULT_COLOR = '#33b679';
const HOLIDAY_DEFAULT_COLOR = '#616161';

/* ───────────────────────────── Dates ───────────────────────────── */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && ISO_DATE.test(value) && !Number.isNaN(parseIso(value).getTime());
}

export function isHHMM(value: unknown): value is string {
  return typeof value === 'string' && HHMM.test(value);
}

/** Local-midnight Date for YYYY-MM-DD. */
export function parseIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function toIso(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayIso(): string {
  return toIso(new Date());
}

export function addDays(iso: string, days: number): string {
  const d = parseIso(iso);
  d.setDate(d.getDate() + days);
  return toIso(d);
}

export function addMonths(iso: string, months: number): string {
  const d = parseIso(iso);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return toIso(d);
}

/** Whole days from a to b (b − a). */
export function diffDays(a: string, b: string): number {
  return Math.round((parseIso(b).getTime() - parseIso(a).getTime()) / 86_400_000);
}

export function weekday(iso: string): number {
  return parseIso(iso).getDay();
}

export function startOfWeek(iso: string, weekStartsOn: 0 | 1): string {
  const wd = weekday(iso);
  const back = (wd - weekStartsOn + 7) % 7;
  return addDays(iso, -back);
}

export function startOfMonth(iso: string): string {
  return `${iso.slice(0, 7)}-01`;
}

export function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function hhmmOf(minutes: number): string {
  const clamped = Math.max(0, Math.min(24 * 60 - 1, Math.round(minutes)));
  return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
}

/** The clock at so many minutes from midnight, going round to the next day. */
export function clockAt(minutes: number): string {
  return hhmmOf(((Math.round(minutes) % 1440) + 1440) % 1440);
}

/** Minutes from start to end. An end that is not after the start is on the next day. */
export function timedLength(start: string, end: string): number {
  const length = minutesOf(end) - minutesOf(start);
  return length > 0 ? length : length + 1440;
}

export const WEEKDAY_SHORT = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
export const WEEKDAY_LONG = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
export const MONTH_LONG = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];
export const MONTH_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export function formatLongDate(iso: string): string {
  const d = parseIso(iso);
  return `${WEEKDAY_LONG[d.getDay()]}, ${d.getDate()} de ${MONTH_LONG[d.getMonth()]}`;
}

/** 1–5 for "nth weekday of the month"; -1 when it is also the last one. */
function nthWeekdayOf(iso: string): { n: number; isLast: boolean } {
  const d = parseIso(iso);
  const n = Math.ceil(d.getDate() / 7);
  const isLast = d.getDate() + 7 > daysInMonth(d.getFullYear(), d.getMonth());
  return { n, isLast };
}

function nthWeekdayDate(year: number, monthIndex: number, wd: number, n: number): string | null {
  if (n === -1) {
    const last = daysInMonth(year, monthIndex);
    const lastWd = new Date(year, monthIndex, last).getDay();
    return toIso(new Date(year, monthIndex, last - ((lastWd - wd + 7) % 7)));
  }
  const firstWd = new Date(year, monthIndex, 1).getDay();
  const day = 1 + ((wd - firstWd + 7) % 7) + (n - 1) * 7;
  if (day > daysInMonth(year, monthIndex)) return null;
  return toIso(new Date(year, monthIndex, day));
}

/* ───────────────────────────── Recurrence ───────────────────────────── */

const MAX_STEPS = 20_000;

/**
 * Start dates of a series that fall in [from, to] (inclusive). Items spanning several days are
 * handled by the caller using their length.
 */
export function expandRepeat(startIso: string, rule: RepeatRule, from: string, to: string): string[] {
  const out: string[] = [];
  const interval = Math.max(1, Math.floor(rule.interval || 1));
  const until = rule.until && isIsoDate(rule.until) ? rule.until : null;
  const limit = until && until < to ? until : to;
  const count = rule.count && rule.count > 0 ? Math.floor(rule.count) : null;
  let produced = 0;
  const push = (iso: string): boolean => {
    if (iso < startIso) return true;
    if (until && iso > until) return false;
    if (count !== null && produced >= count) return false;
    produced += 1;
    if (iso > limit) return false;
    if (iso >= from) out.push(iso);
    return true;
  };

  if (rule.freq === 'daily') {
    let cursor = startIso;
    // Without a count we can jump straight to the first occurrence near `from`.
    if (count === null && from > startIso) {
      const skip = Math.floor(diffDays(startIso, from) / interval) * interval;
      cursor = addDays(startIso, skip);
    }
    for (let i = 0; i < MAX_STEPS && cursor <= limit; i += 1) {
      if (!push(cursor)) break;
      cursor = addDays(cursor, interval);
    }
    return out;
  }

  if (rule.freq === 'weekly') {
    const days = (rule.byWeekday && rule.byWeekday.length > 0 ? rule.byWeekday : [weekday(startIso)])
      .filter((d) => d >= 0 && d <= 6)
      .sort((a, b) => a - b);
    let weekStart = startOfWeek(startIso, 0);
    if (count === null && from > startIso) {
      const weeks = Math.floor(diffDays(weekStart, startOfWeek(from, 0)) / 7);
      weekStart = addDays(weekStart, Math.floor(weeks / interval) * interval * 7);
    }
    for (let i = 0; i < MAX_STEPS && weekStart <= limit; i += 1) {
      for (const d of days) {
        const iso = addDays(weekStart, d);
        if (iso < startIso) continue;
        if (!push(iso)) return out;
      }
      weekStart = addDays(weekStart, interval * 7);
    }
    return out;
  }

  if (rule.freq === 'monthly') {
    const start = parseIso(startIso);
    const { n, isLast } = nthWeekdayOf(startIso);
    const byWeekday = rule.monthlyBy === 'weekday';
    let k = 0;
    if (count === null && from > startIso) {
      const f = parseIso(from);
      const months = (f.getFullYear() - start.getFullYear()) * 12 + (f.getMonth() - start.getMonth());
      k = Math.max(0, Math.floor(months / interval) - 1) * interval;
    }
    for (let i = 0; i < MAX_STEPS; i += 1, k += interval) {
      const y = start.getFullYear() + Math.floor((start.getMonth() + k) / 12);
      const m = (start.getMonth() + k) % 12;
      if (`${y}-${String(m + 1).padStart(2, '0')}-01` > limit) break;
      let iso: string | null;
      if (byWeekday) {
        iso = nthWeekdayDate(y, m, start.getDay(), isLast && n >= 4 ? -1 : n);
      } else {
        iso = start.getDate() <= daysInMonth(y, m) ? toIso(new Date(y, m, start.getDate())) : null;
      }
      if (iso && !push(iso)) break;
    }
    return out;
  }

  // yearly
  const start = parseIso(startIso);
  let k = 0;
  if (count === null && from > startIso) {
    const years = parseIso(from).getFullYear() - start.getFullYear();
    k = Math.max(0, Math.floor(years / interval) - 1) * interval;
  }
  for (let i = 0; i < MAX_STEPS; i += 1, k += interval) {
    const y = start.getFullYear() + k;
    if (`${y}-01-01` > limit) break;
    const valid = start.getDate() <= daysInMonth(y, start.getMonth());
    if (valid && !push(toIso(new Date(y, start.getMonth(), start.getDate())))) break;
  }
  return out;
}

export function describeRepeat(rule: RepeatRule | undefined, startIso: string): string {
  if (!rule) return 'Não se repete';
  const n = Math.max(1, rule.interval || 1);
  let base: string;
  if (rule.freq === 'daily') base = n === 1 ? 'Todos os dias' : `A cada ${n} dias`;
  else if (rule.freq === 'weekly') {
    const days = (rule.byWeekday?.length ? rule.byWeekday : [weekday(startIso)]).slice().sort();
    const isWeekdays = days.join(',') === '1,2,3,4,5';
    const names = isWeekdays ? 'dias úteis' : days.map((d) => WEEKDAY_SHORT[d]).join(', ');
    base = n === 1 ? `Semanal: ${names}` : `A cada ${n} semanas: ${names}`;
  } else if (rule.freq === 'monthly') {
    const label =
      n === 1 ? 'Mensal' : n === 3 ? 'Trimestral' : n === 6 ? 'Semestral' : `A cada ${n} meses`;
    if (rule.monthlyBy === 'weekday') {
      const { n: nth, isLast } = nthWeekdayOf(startIso);
      const ord = isLast && nth >= 4 ? 'última' : `${nth}ª`;
      base = `${label} (${ord} ${WEEKDAY_SHORT[weekday(startIso)]})`;
    } else {
      base = `${label} (dia ${parseIso(startIso).getDate()})`;
    }
  } else {
    const d = parseIso(startIso);
    base = `${n === 1 ? 'Anual' : `A cada ${n} anos`} (${d.getDate()} de ${MONTH_SHORT[d.getMonth()]})`;
  }
  if (rule.until) base += ` · até ${parseIso(rule.until).toLocaleDateString('pt-BR')}`;
  else if (rule.count) base += ` · ${rule.count}×`;
  return base;
}

/* ───────────────────────────── Data (native) ───────────────────────────── */

export const DEFAULT_CALENDAR_ID = 'principal';

export function createDefaultCalendarData(): CalendarData {
  return {
    v: 1,
    calendars: [
      { id: DEFAULT_CALENDAR_ID, name: 'Pessoal', color: '#3f51b5' },
      { id: 'trabalho', name: 'Trabalho', color: '#0b8043' },
    ],
    items: [],
    contacts: [],
    goals: [],
    settings: { weekStartsOn: 0, hiddenSources: [], sourceColors: {} },
  };
}

/* ───────────────────────────── Reminders ───────────────────────────── */

export const ALL_DAY_REMINDER_HOUR = 9;

export const TIMED_REMINDER_PRESETS = [0, 5, 10, 15, 30, 60, 120, 1440, 2880, 10_080];
export const ALL_DAY_REMINDER_PRESETS = [0, 1440, 2880, 10_080];

export function reminderLabel(minutes: number, allDay: boolean): string {
  if (allDay) {
    if (minutes === 0) return `No dia, às ${ALL_DAY_REMINDER_HOUR}h`;
    if (minutes % 10_080 === 0) return `${minutes / 10_080 === 1 ? '1 semana' : `${minutes / 10_080} semanas`} antes, às ${ALL_DAY_REMINDER_HOUR}h`;
    if (minutes % 1440 === 0) return `${minutes / 1440 === 1 ? '1 dia' : `${minutes / 1440} dias`} antes, às ${ALL_DAY_REMINDER_HOUR}h`;
    return `${minutes} min antes das ${ALL_DAY_REMINDER_HOUR}h`;
  }
  if (minutes === 0) return 'Na hora';
  if (minutes % 10_080 === 0) return `${minutes / 10_080 === 1 ? '1 semana' : `${minutes / 10_080} semanas`} antes`;
  if (minutes % 1440 === 0) return `${minutes / 1440 === 1 ? '1 dia' : `${minutes / 1440} dias`} antes`;
  if (minutes % 60 === 0) return `${minutes / 60 === 1 ? '1 hora' : `${minutes / 60} horas`} antes`;
  return `${minutes} min antes`;
}

/** Local time (ms) a reminder fires for an occurrence starting on `date`. */
export function reminderTime(date: string, start: string | undefined, allDay: boolean, minutes: number): number {
  const d = parseIso(date);
  const [h, m] = allDay || !start ? [ALL_DAY_REMINDER_HOUR, 0] : start.split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d.getTime() - minutes * 60_000;
}

export interface DueReminder {
  key: string;
  noteId: string;
  itemId: string;
  seriesDate: string;
  date: string;
  title: string;
  body: string;
  at: number;
}

/** Reminders of every readable calendar page that fire inside (sinceMs, untilMs]. */
export function dueReminders(notes: Note[], unlockedIds: Set<string>, sinceMs: number, untilMs: number): DueReminder[] {
  const out: DueReminder[] = [];
  const from = toIso(new Date(sinceMs));
  for (const note of notes) {
    if (!isReadable(note, unlockedIds) || getNotePageType(note) !== 'calendar') continue;
    const data = parseCalendarData(note.content);
    const furthest = Math.max(-1, ...data.items.flatMap((i) => i.reminders ?? []));
    if (furthest < 0) continue;
    // Imported events may ring weeks ahead: look as far as the longest reminder.
    const to = addDays(toIso(new Date(untilMs)), Math.ceil(furthest / 1440) + 1);
    const byId = new Map(data.items.map((i) => [i.id, i]));
    const sources: CalendarSourceInfo[] = data.calendars.map((c) => ({
      id: `native:${c.id}`,
      kind: 'native',
      name: c.name,
      color: c.color,
      hidden: false,
      calendarId: c.id,
      noteId: note.id,
    }));
    for (const occ of collectOccurrences(data, sources, [], from, to)) {
      const item = byId.get(occ.itemId);
      if (!item?.reminders?.length || occ.done) continue;
      for (const minutes of item.reminders) {
        const at = reminderTime(occ.date, occ.start, occ.allDay, minutes);
        if (at <= sinceMs || at > untilMs) continue;
        const when = occ.allDay || !occ.start ? formatLongDate(occ.date) : `${formatLongDate(occ.date)} · ${occ.start}${occ.end ? `–${occ.end}` : ''}`;
        out.push({
          // The time is part of the key: an event moved after it rang rings again.
          key: `${note.id}|${occ.itemId}|${occ.seriesDate}|${minutes}|${at}`,
          noteId: note.id,
          itemId: occ.itemId,
          seriesDate: occ.seriesDate,
          date: occ.date,
          title: occ.title || (occ.kind === 'task' ? 'Tarefa' : 'Evento'),
          body: [when, occ.location].filter(Boolean).join(' · '),
          at,
        });
      }
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/* ───────────────────────────── Periods & goals ───────────────────────────── */

export const GOAL_PERIODS: { value: GoalPeriod; label: string; noun: string }[] = [
  { value: 'week', label: 'Semana', noun: 'da semana' },
  { value: 'month', label: 'Mês', noun: 'do mês' },
  { value: 'quarter', label: 'Trimestre', noun: 'do trimestre' },
  { value: 'semester', label: 'Semestre', noun: 'do semestre' },
  { value: 'year', label: 'Ano', noun: 'do ano' },
];

const PERIOD_MONTHS: Record<Exclude<GoalPeriod, 'week'>, number> = { month: 1, quarter: 3, semester: 6, year: 12 };

/** First and last day of the period of `kind` that contains `iso`. */
export function periodRange(kind: GoalPeriod, iso: string, weekStartsOn: 0 | 1 = 0): { from: string; to: string } {
  if (kind === 'week') {
    const from = startOfWeek(iso, weekStartsOn);
    return { from, to: addDays(from, 6) };
  }
  const d = parseIso(iso);
  const months = PERIOD_MONTHS[kind];
  const firstMonth = Math.floor(d.getMonth() / months) * months;
  const from = toIso(new Date(d.getFullYear(), firstMonth, 1));
  return { from, to: addDays(addMonths(from, months), -1) };
}

export function stepPeriod(kind: GoalPeriod, iso: string, dir: number): string {
  if (kind === 'week') return addDays(iso, 7 * dir);
  return addMonths(periodRange(kind, iso).from, PERIOD_MONTHS[kind] * dir);
}

export function periodLabel(kind: GoalPeriod, from: string): string {
  const d = parseIso(from);
  const y = d.getFullYear();
  switch (kind) {
    case 'week': {
      const end = parseIso(addDays(from, 6));
      return d.getMonth() === end.getMonth()
        ? `semana de ${d.getDate()} a ${end.getDate()} de ${MONTH_SHORT[d.getMonth()]}`
        : `semana de ${d.getDate()} ${MONTH_SHORT[d.getMonth()]} a ${end.getDate()} ${MONTH_SHORT[end.getMonth()]}`;
    }
    case 'month':
      return `${MONTH_LONG[d.getMonth()]} de ${y}`;
    case 'quarter':
      return `${Math.floor(d.getMonth() / 3) + 1}º trimestre de ${y}`;
    case 'semester':
      return `${d.getMonth() < 6 ? 1 : 2}º semestre de ${y}`;
    case 'year':
      return String(y);
  }
}

function normalizeGoal(raw: unknown, weekStartsOn: 0 | 1): CalGoal | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.title !== 'string' || !isIsoDate(r.start)) return null;
  const period = GOAL_PERIODS.some((p) => p.value === r.period) ? (r.period as GoalPeriod) : 'month';
  const t = (r.track ?? {}) as Record<string, unknown>;
  let track: GoalTrack = { kind: 'manual' };
  if (t.kind === 'tasks') track = { kind: 'tasks' };
  else if (t.kind === 'item' && typeof t.itemId === 'string') track = { kind: 'item', itemId: t.itemId };
  else if (t.kind === 'habit' && typeof t.noteId === 'string' && typeof t.habitId === 'string') {
    track = { kind: 'habit', noteId: t.noteId, habitId: t.habitId };
  }
  const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
  const goal: CalGoal = {
    id: r.id,
    title: r.title.slice(0, 200),
    period,
    start: periodRange(period, r.start, weekStartsOn).from,
    target: Math.max(1, Math.min(1_000_000, Math.round(num(r.target, 1)))),
    progress: Math.max(0, Math.min(1_000_000, num(r.progress, 0))),
    track,
    color: typeof r.color === 'string' && VALID_COLOR.test(r.color) ? r.color : '#3f51b5',
    createdAt: num(r.createdAt, Date.now()),
    updatedAt: num(r.updatedAt, Date.now()),
  };
  if (typeof r.unit === 'string' && r.unit.trim()) goal.unit = r.unit.trim().slice(0, 40);
  return goal;
}

export function createGoal(period: GoalPeriod, anyDayInPeriod: string, weekStartsOn: 0 | 1, color: string): CalGoal {
  const now = Date.now();
  return {
    id: makePageItemId('meta'),
    title: '',
    period,
    start: periodRange(period, anyDayInPeriod, weekStartsOn).from,
    target: 10,
    progress: 0,
    track: { kind: 'manual' },
    color,
    createdAt: now,
    updatedAt: now,
  };
}

/** Current count of a goal inside its own period. */
export function goalProgress(goal: CalGoal, data: CalendarData, allNotes: Note[], weekStartsOn: 0 | 1 = 0): number {
  const { from, to } = periodRange(goal.period, goal.start, weekStartsOn);
  const inRange = (d: string) => d >= from && d <= to;
  const countItem = (item: CalItem) => {
    if (item.kind !== 'task') return 0;
    if (!item.repeat) return item.done && inRange(item.date) ? 1 : 0;
    return (item.doneDates ?? []).filter(inRange).length;
  };
  switch (goal.track.kind) {
    case 'manual':
      return goal.progress;
    case 'tasks':
      return data.items.reduce((n, item) => n + countItem(item), 0);
    case 'item': {
      const id = goal.track.itemId;
      const item = data.items.find((i) => i.id === id);
      return item ? countItem(item) : 0;
    }
    case 'habit': {
      const { noteId, habitId } = goal.track;
      const note = allNotes.find((n) => n.id === noteId);
      if (!note) return 0;
      const routine = parseRoutineData(note.content);
      return Object.entries(routine.habitLogs).filter(([d, ids]) => inRange(d) && ids.includes(habitId)).length;
    }
  }
}

export interface DayCompletion {
  total: number;
  done: number;
}

/** Checkable occurrences per day (tasks, habits, agenda events) and how many were done. */
export function completionByDay(occurrences: CalOccurrence[]): Map<string, DayCompletion> {
  const map = new Map<string, DayCompletion>();
  for (const occ of occurrences) {
    if (!occ.checkable) continue;
    const entry = map.get(occ.date) ?? { total: 0, done: 0 };
    entry.total += 1;
    if (occ.done) entry.done += 1;
    map.set(occ.date, entry);
  }
  return map;
}

/** Streaks of days where everything was done; days without anything don't break them. */
export function completionStreaks(map: Map<string, DayCompletion>, from: string, today: string): { current: number; best: number } {
  let best = 0;
  let run = 0;
  for (let d = from; d <= today; d = addDays(d, 1)) {
    const c = map.get(d);
    if (!c || c.total === 0) continue;
    if (c.done === c.total) {
      run += 1;
      best = Math.max(best, run);
    } else if (d !== today) run = 0;
  }
  return { current: run, best };
}

function normalizeRepeat(raw: unknown): RepeatRule | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (r.freq !== 'daily' && r.freq !== 'weekly' && r.freq !== 'monthly' && r.freq !== 'yearly') {
    return undefined;
  }
  const rule: RepeatRule = {
    freq: r.freq,
    interval: typeof r.interval === 'number' && r.interval >= 1 ? Math.min(999, Math.floor(r.interval)) : 1,
  };
  if (Array.isArray(r.byWeekday)) {
    const days = [...new Set(r.byWeekday.filter((d): d is number => typeof d === 'number' && d >= 0 && d <= 6))];
    if (days.length) rule.byWeekday = days.sort((a, b) => a - b);
  }
  if (r.monthlyBy === 'weekday' || r.monthlyBy === 'monthday') rule.monthlyBy = r.monthlyBy;
  if (isIsoDate(r.until)) rule.until = r.until;
  if (typeof r.count === 'number' && r.count >= 1) rule.count = Math.min(9999, Math.floor(r.count));
  return rule;
}

export function isValidCover(value: string): boolean {
  return /^preset:[a-z0-9-]+$/.test(value) || /^media:[a-zA-Z0-9_-]+$/.test(value) || /^https:\/\/\S+$/i.test(value);
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = parts[0].charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : '';
  return (first + last).toUpperCase();
}

export function mapUrlOf(item: { location?: string; locationAddress?: string; geo?: { lat: number; lon: number } }): string | null {
  if (item.geo) {
    return `https://www.openstreetmap.org/?mlat=${item.geo.lat}&mlon=${item.geo.lon}#map=17/${item.geo.lat}/${item.geo.lon}`;
  }
  const q = [item.location, item.locationAddress].filter(Boolean).join(', ');
  return q ? `https://www.openstreetmap.org/search?query=${encodeURIComponent(q)}` : null;
}

function normalizeContact(raw: unknown): CalContact | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.name !== 'string' || !r.name.trim()) return null;
  const contact: CalContact = {
    id: r.id,
    name: r.name.trim().slice(0, 120),
    color: typeof r.color === 'string' && VALID_COLOR.test(r.color) ? r.color : '#5f6368',
  };
  if (typeof r.email === 'string' && r.email.includes('@')) contact.email = r.email.trim().slice(0, 200);
  if (typeof r.phone === 'string' && r.phone.trim()) contact.phone = r.phone.trim().slice(0, 40);
  return contact;
}

function normalizeItem(raw: unknown, calendarIds: Set<string>): CalItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !isIsoDate(r.date)) return null;
  const allDay = r.allDay !== false || !isHHMM(r.start);
  const item: CalItem = {
    id: r.id,
    kind: r.kind === 'task' ? 'task' : 'event',
    title: typeof r.title === 'string' ? r.title.slice(0, 300) : '',
    calendarId:
      typeof r.calendarId === 'string' && calendarIds.has(r.calendarId) ? r.calendarId : DEFAULT_CALENDAR_ID,
    date: r.date,
    allDay,
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
    updatedAt: typeof r.updatedAt === 'number' ? r.updatedAt : Date.now(),
  };
  if (isIsoDate(r.endDate) && r.endDate > r.date) item.endDate = r.endDate;
  if (!allDay) {
    item.start = r.start as string;
    if (isHHMM(r.end) && r.end !== item.start) item.end = r.end;
  }
  if (typeof r.location === 'string' && r.location.trim()) item.location = r.location.slice(0, 300);
  if (item.location && typeof r.locationAddress === 'string' && r.locationAddress.trim()) {
    item.locationAddress = r.locationAddress.slice(0, 300);
  }
  if (item.location && r.geo && typeof r.geo === 'object') {
    const g = r.geo as Record<string, unknown>;
    if (typeof g.lat === 'number' && typeof g.lon === 'number' && Math.abs(g.lat) <= 90 && Math.abs(g.lon) <= 180) {
      item.geo = { lat: g.lat, lon: g.lon };
    }
  }
  if (typeof r.cover === 'string' && isValidCover(r.cover)) item.cover = r.cover;
  if (Array.isArray(r.people)) {
    const people = [...new Set(r.people.filter((x): x is string => typeof x === 'string'))];
    if (people.length) item.people = people.slice(0, 100);
  }
  if (typeof r.link === 'string' && /^https?:\/\//i.test(r.link.trim())) item.link = r.link.trim().slice(0, 2000);
  if (typeof r.uid === 'string' && r.uid.trim()) item.uid = r.uid.trim().slice(0, 500);
  if (typeof r.notes === 'string' && r.notes.trim()) item.notes = r.notes.slice(0, 20_000);
  if (typeof r.color === 'string' && VALID_COLOR.test(r.color)) item.color = r.color;
  if (Array.isArray(r.reminders)) {
    const mins = [
      ...new Set(
        r.reminders.filter((m): m is number => typeof m === 'number' && Number.isFinite(m) && m >= 0 && m <= 40_320).map(Math.round),
      ),
    ].sort((a, b) => a - b);
    if (mins.length) item.reminders = mins.slice(0, 8);
  }
  const repeat = normalizeRepeat(r.repeat);
  if (repeat) item.repeat = repeat;
  if (r.done === true) item.done = true;
  if (Array.isArray(r.doneDates)) item.doneDates = r.doneDates.filter(isIsoDate);
  if (Array.isArray(r.exdates)) item.exdates = r.exdates.filter(isIsoDate);
  if (item.repeat && r.overrides && typeof r.overrides === 'object') {
    const overrides: Record<string, OccurrenceOverride> = {};
    for (const [key, raw] of Object.entries(r.overrides as Record<string, unknown>)) {
      if (!isIsoDate(key) || !raw || typeof raw !== 'object') continue;
      const ov = normalizeOverride(raw as Record<string, unknown>);
      if (Object.keys(ov).length) overrides[key] = ov;
    }
    if (Object.keys(overrides).length) item.overrides = overrides;
  }
  return item;
}

function normalizeOverride(r: Record<string, unknown>): OccurrenceOverride {
  const ov: OccurrenceOverride = {};
  const str = (k: 'title' | 'location' | 'locationAddress' | 'notes' | 'cover' | 'link', max: number) => {
    if (typeof r[k] === 'string') ov[k] = (r[k] as string).slice(0, max);
  };
  str('title', 300);
  str('location', 300);
  str('locationAddress', 300);
  str('notes', 20_000);
  if (typeof r.cover === 'string' && (r.cover === '' || isValidCover(r.cover))) ov.cover = r.cover;
  if (typeof r.link === 'string' && (r.link === '' || /^https?:\/\//i.test(r.link))) ov.link = r.link.slice(0, 2000);
  if (isIsoDate(r.date)) ov.date = r.date;
  if (typeof r.allDay === 'boolean') ov.allDay = r.allDay;
  if (isHHMM(r.start)) ov.start = r.start;
  if (isHHMM(r.end) || r.end === '') ov.end = r.end as string;
  if (typeof r.color === 'string' && (r.color === '' || VALID_COLOR.test(r.color))) ov.color = r.color;
  if (r.geo === null) ov.geo = null;
  else if (r.geo && typeof r.geo === 'object') {
    const g = r.geo as Record<string, unknown>;
    if (typeof g.lat === 'number' && typeof g.lon === 'number') ov.geo = { lat: g.lat, lon: g.lon };
  }
  if (Array.isArray(r.people)) ov.people = r.people.filter((x): x is string => typeof x === 'string');
  return ov;
}

export function parseCalendarData(raw: string): CalendarData {
  const fallback = createDefaultCalendarData();
  if (!raw.trim()) return fallback;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const calendars = Array.isArray(parsed.calendars)
      ? (parsed.calendars as unknown[])
          .map((c) => {
            if (!c || typeof c !== 'object') return null;
            const cc = c as Record<string, unknown>;
            if (typeof cc.id !== 'string' || typeof cc.name !== 'string') return null;
            const cal: NativeCalendar = {
              id: cc.id,
              name: cc.name.slice(0, 80) || 'Agenda',
              color: typeof cc.color === 'string' && VALID_COLOR.test(cc.color) ? cc.color : '#3f51b5',
            };
            const sub = cc.subscription as Record<string, unknown> | undefined;
            if (sub && typeof sub.url === 'string' && /^(https?|webcal):\/\//i.test(sub.url)) {
              cal.subscription = { url: sub.url.slice(0, 2000) };
              if (typeof sub.fetchedAt === 'number') cal.subscription.fetchedAt = sub.fetchedAt;
              if (typeof sub.error === 'string' && sub.error) cal.subscription.error = sub.error.slice(0, 300);
            }
            if (typeof cc.google === 'string' && cc.google) cal.google = cc.google.slice(0, 300);
            return cal;
          })
          .filter((c): c is NativeCalendar => c !== null)
      : [];
    if (!calendars.some((c) => c.id === DEFAULT_CALENDAR_ID)) {
      calendars.unshift({ ...fallback.calendars[0] });
    }
    const ids = new Set(calendars.map((c) => c.id));
    const items = Array.isArray(parsed.items)
      ? (parsed.items as unknown[]).map((it) => normalizeItem(it, ids)).filter((it): it is CalItem => it !== null)
      : [];
    const rawSettings = (parsed.settings ?? {}) as Record<string, unknown>;
    const sourceColors: Record<string, string> = {};
    if (rawSettings.sourceColors && typeof rawSettings.sourceColors === 'object') {
      for (const [k, v] of Object.entries(rawSettings.sourceColors as Record<string, unknown>)) {
        if (typeof v === 'string' && VALID_COLOR.test(v)) sourceColors[k] = v;
      }
    }
    const contacts = Array.isArray(parsed.contacts)
      ? (parsed.contacts as unknown[]).map(normalizeContact).filter((c): c is CalContact => c !== null)
      : [];
    const contactIds = new Set(contacts.map((c) => c.id));
    for (const item of items) {
      if (item.people) {
        const kept = item.people.filter((id) => contactIds.has(id));
        if (kept.length) item.people = kept;
        else delete item.people;
      }
      for (const ov of Object.values(item.overrides ?? {})) {
        if (ov.people) ov.people = ov.people.filter((id) => contactIds.has(id));
      }
    }
    const weekStartsOn: 0 | 1 = rawSettings.weekStartsOn === 1 ? 1 : 0;
    const goals = Array.isArray(parsed.goals)
      ? (parsed.goals as unknown[]).map((g) => normalizeGoal(g, weekStartsOn)).filter((g): g is CalGoal => g !== null)
      : [];
    return {
      v: 1,
      calendars,
      items,
      contacts,
      goals,
      settings: {
        weekStartsOn,
        hiddenSources: Array.isArray(rawSettings.hiddenSources)
          ? rawSettings.hiddenSources.filter((s): s is string => typeof s === 'string')
          : [],
        sourceColors,
      },
    };
  } catch {
    return fallback;
  }
}

export function serializeCalendarData(data: CalendarData): string {
  return JSON.stringify(data);
}

export function makeIcsItemId(): string {
  return makePageItemId('cal');
}

export function createCalItem(partial: Partial<CalItem> & { date: string }): CalItem {
  const now = Date.now();
  return {
    id: makePageItemId('cal'),
    kind: 'event',
    title: '',
    calendarId: DEFAULT_CALENDAR_ID,
    allDay: false,
    start: '09:00',
    end: '10:00',
    createdAt: now,
    updatedAt: now,
    ...partial,
  };
}

/* ───────────────────────────── Sources ───────────────────────────── */

function isReadable(note: Note, unlockedIds: Set<string>): boolean {
  return !note.trashedAt && !note.archived && (!note.lock || unlockedIds.has(note.id));
}

export function listSources(
  calNote: Note,
  data: CalendarData,
  allNotes: Note[],
  unlockedIds: Set<string>,
): CalendarSourceInfo[] {
  const hidden = new Set(data.settings.hiddenSources);
  const sources: CalendarSourceInfo[] = data.calendars.map((c) => ({
    id: `native:${c.id}`,
    kind: 'native',
    name: c.name,
    color: c.color,
    hidden: hidden.has(`native:${c.id}`),
    calendarId: c.id,
    noteId: calNote.id,
    readOnly: isMirror(c),
  }));
  for (const note of allNotes) {
    if (!isReadable(note, unlockedIds)) continue;
    const type = getNotePageType(note);
    if (type !== 'agenda' && type !== 'routine') continue;
    const id = `${type}:${note.id}`;
    sources.push({
      id,
      kind: type,
      name: note.title.trim() || (type === 'agenda' ? 'Agenda sem título' : 'Rotina sem título'),
      color: data.settings.sourceColors[id] ?? (type === 'agenda' ? AGENDA_DEFAULT_COLOR : ROUTINE_DEFAULT_COLOR),
      hidden: hidden.has(id),
      noteId: note.id,
    });
  }
  sources.push({
    id: HOLIDAY_SOURCE_ID,
    kind: 'holiday',
    name: 'Feriados do Brasil',
    color: data.settings.sourceColors[HOLIDAY_SOURCE_ID] ?? HOLIDAY_DEFAULT_COLOR,
    hidden: hidden.has(HOLIDAY_SOURCE_ID),
  });
  return sources;
}

/** Every visible occurrence overlapping [from, to]. */
function occurrenceOf(
  item: CalItem,
  view: CalItem,
  seriesDate: string,
  source: CalendarSourceInfo,
  span: number,
): CalOccurrence {
  const date = view === item ? seriesDate : view.date;
  return {
    key: `${source.id}|${item.id}|${seriesDate}`,
    sourceId: source.id,
    sourceKind: 'native',
    itemId: item.id,
    kind: item.kind,
    title: view.title,
    notes: view.notes,
    location: view.location,
    cover: view.cover,
    link: view.link,
    people: view.people,
    date,
    endDate: addDays(date, span),
    allDay: view.allDay,
    start: view.start,
    end: view.end,
    color: view.color ?? source.color,
    done: item.repeat ? (item.doneDates ?? []).includes(seriesDate) : Boolean(item.done),
    checkable: item.kind === 'task' && !source.readOnly,
    recurring: Boolean(item.repeat),
    seriesDate,
    movable: !source.readOnly,
    noteId: source.noteId,
  };
}

/** The item as it appears on one occurrence of its series (overrides applied). */
export function resolveOccurrence(item: CalItem, seriesDate: string): CalItem {
  const span = item.endDate ? Math.max(0, diffDays(item.date, item.endDate)) : 0;
  const out: CalItem = { ...item, date: seriesDate, endDate: span ? addDays(seriesDate, span) : undefined };
  const ov = item.overrides?.[seriesDate];
  if (ov) {
    const bag = out as unknown as Record<string, unknown>;
    for (const field of OVERRIDE_FIELDS) {
      if (!(field in ov)) continue;
      const value = ov[field];
      if (value === '' || value === null || (Array.isArray(value) && value.length === 0)) delete bag[field];
      else bag[field] = value;
    }
    if (out.endDate || span) out.endDate = span ? addDays(out.date, span) : undefined;
  }
  if (out.allDay) {
    delete out.start;
    delete out.end;
  }
  return out;
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/** Differences between an occurrence as inherited from its series and as edited. */
export function buildOverride(series: CalItem, seriesDate: string, edited: CalItem): OccurrenceOverride {
  const inherited = { ...series, date: seriesDate } as unknown as Record<string, unknown>;
  const next = edited as unknown as Record<string, unknown>;
  const ov: Record<string, unknown> = {};
  for (const field of OVERRIDE_FIELDS) {
    const base = field === 'start' || field === 'end' ? (series.allDay ? undefined : inherited[field]) : inherited[field];
    const value = field === 'start' || field === 'end' ? (edited.allDay ? undefined : next[field]) : next[field];
    if (sameValue(base, value)) continue;
    if (value === undefined) ov[field] = field === 'geo' ? null : field === 'people' ? [] : '';
    else ov[field] = value;
  }
  return ov as OccurrenceOverride;
}

type DateShift = number | ((date: string) => string);
const shifted = (date: string, shift: DateShift) =>
  typeof shift === 'function' ? shift(date) : shift ? addDays(date, shift) : date;

function shiftDateKeys<T>(record: Record<string, T> | undefined, keep: (key: string) => boolean, shift: DateShift) {
  if (!record) return undefined;
  const out: Record<string, T> = {};
  for (const [key, value] of Object.entries(record)) if (keep(key)) out[shifted(key, shift)] = value;
  return Object.keys(out).length ? out : undefined;
}

function shiftDates(list: string[] | undefined, keep: (d: string) => boolean, shift: DateShift) {
  const out = (list ?? []).filter(keep).map((d) => shifted(d, shift));
  return out.length ? out.sort() : undefined;
}

/** Same days, whatever the end: an occurrence of one rule is an occurrence of the other. */
function samePattern(a: RepeatRule | undefined, b: RepeatRule | undefined): boolean {
  const pattern = (r: RepeatRule | undefined) =>
    r ? [r.freq, r.interval || 1, r.byWeekday ?? null, r.freq === 'monthly' ? (r.monthlyBy ?? 'monthday') : null] : null;
  return sameValue(pattern(a), pattern(b));
}

/** A weekly rule after its `from` day became the `to` day: "every Monday" moved to Tuesday. */
export function moveRepeatDay(rule: RepeatRule, from: string, to: string): RepeatRule {
  if (rule.freq !== 'weekly' || !rule.byWeekday?.length) return rule;
  const [a, b] = [weekday(from), weekday(to)];
  if (a === b || !rule.byWeekday.includes(a)) return rule;
  const days = new Set(rule.byWeekday.map((d) => (d === a ? b : d)));
  return { ...rule, byWeekday: [...days].sort((x, y) => x - y) };
}

/**
 * An occurrence changed on its own before (moved to Wednesday, say) shows those changes in the
 * editor. What this edit left alone is still only its own: it must not spread to the series.
 */
function splitOwnChanges(series: CalItem, seriesDate: string, edited: CalItem) {
  const own = series.overrides?.[seriesDate] as Record<string, unknown> | undefined;
  if (!own) return { edited, own: undefined };
  const shown = resolveOccurrence(series, seriesDate) as unknown as Record<string, unknown>;
  const inherited = resolveOccurrence({ ...series, overrides: undefined }, seriesDate) as unknown as Record<string, unknown>;
  const next = { ...edited } as unknown as Record<string, unknown>;
  const kept: Record<string, unknown> = {};
  for (const field of new Set([...Object.keys(own), 'endDate'])) {
    if (!sameValue(next[field], shown[field])) continue;
    next[field] = inherited[field];
    if (field in own) kept[field] = own[field];
  }
  return {
    edited: next as unknown as CalItem,
    own: Object.keys(kept).length ? (kept as OccurrenceOverride) : undefined,
  };
}

/** Applies an edit of one occurrence of a series with the chosen scope. */
export function editRecurring(
  items: CalItem[],
  itemId: string,
  seriesDate: string,
  edit: CalItem,
  scope: EditScope,
): CalItem[] {
  const series = items.find((i) => i.id === itemId);
  if (!series) return items;
  const now = Date.now();
  if (!series.repeat) return items.map((i) => (i.id === itemId ? { ...edit, id: itemId, updatedAt: now } : i));

  if (scope === 'one') {
    const edited = edit;
    const ov = buildOverride(series, seriesDate, edited);
    const overrides = { ...(series.overrides ?? {}) };
    if (Object.keys(ov).length) overrides[seriesDate] = ov;
    else delete overrides[seriesDate];
    const next: CalItem = { ...series, overrides: Object.keys(overrides).length ? overrides : undefined, updatedAt: now };
    if (edited.kind === 'task') {
      const done = new Set(series.doneDates ?? []);
      if (edited.done) done.add(seriesDate);
      else done.delete(seriesDate);
      next.doneDates = done.size ? [...done].sort() : undefined;
    }
    return items.map((i) => (i.id === itemId ? next : i));
  }

  const { edited, own } = splitOwnChanges(series, seriesDate, edit);
  const rule = series.repeat;
  const moved = diffDays(seriesDate, edited.date);
  // Moving an occurrence changes the weekday the series repeats on, unless the edit chose its own days.
  const movedRule = moveRepeatDay(rule, seriesDate, edited.date);
  const keptDays = samePattern(rule, edited.repeat);
  const ruleChanged = !keptDays && !samePattern(movedRule, edited.repeat);
  // In a series of several weekdays only the moved day goes to its new place; the others stay.
  const oneOfMany = !ruleChanged && movedRule !== rule && (rule.byWeekday?.length ?? 0) > 1;
  const withinWeek = weekday(edited.date) - weekday(seriesDate);
  const shift: DateShift = oneOfMany
    ? (d) => (weekday(d) === weekday(seriesDate) ? addDays(d, withinWeek) : d)
    : moved;
  let repeat = edited.repeat;
  if (repeat && keptDays) repeat = { ...repeat, byWeekday: movedRule.byWeekday };
  // An untouched end date follows the move, so the last occurrence is not cut off.
  if (repeat?.until && repeat.until === rule.until && !ruleChanged && !oneOfMany && moved !== 0) {
    repeat = { ...repeat, until: addDays(repeat.until, moved) };
  }
  if (repeat && !repeat.byWeekday) delete repeat.byWeekday;
  const restOf = (from: string) => (d: string) => d >= from && d !== seriesDate;
  const withOwn = (kept: Record<string, OccurrenceOverride> | undefined) =>
    own ? { ...kept, [shifted(seriesDate, shift)]: own } : kept;
  const earlier = expandRepeat(series.date, rule, series.date, addDays(seriesDate, -1)).length;

  if (scope === 'all' || earlier === 0) {
    let date = shifted(series.date, moved);
    if (oneOfMany) {
      // Start on the earliest of the first week's days, wherever the move left them.
      const first = expandRepeat(series.date, { ...rule, count: undefined, until: undefined }, series.date, addDays(startOfWeek(series.date, 0), 6));
      date = (first.length ? first : [series.date]).map((d) => shifted(d, shift)).sort()[0];
    }
    const span = edited.endDate ? diffDays(edited.date, edited.endDate) : 0;
    const next: CalItem = {
      ...edited,
      id: series.id,
      date,
      endDate: span > 0 ? addDays(date, span) : undefined,
      repeat,
      done: undefined,
      doneDates: shiftDates(series.doneDates, () => true, shift),
      exdates: ruleChanged ? undefined : shiftDates(series.exdates, () => true, shift),
      overrides: ruleChanged ? undefined : withOwn(shiftDateKeys(series.overrides, (k) => k !== seriesDate, shift)),
      createdAt: series.createdAt,
      updatedAt: now,
    };
    if (!next.repeat) {
      delete next.overrides;
      delete next.exdates;
      delete next.doneDates;
      next.date = edited.date;
      next.endDate = span > 0 ? addDays(edited.date, span) : undefined;
    }
    return items.map((i) => (i.id === itemId ? next : i));
  }

  // "Esta e as seguintes": end the old series the day before, start a new one here.
  const before = (d: string) => d < seriesDate;
  const old: CalItem = {
    ...series,
    repeat: { ...rule, until: addDays(seriesDate, -1), count: undefined },
    doneDates: shiftDates(series.doneDates, before, 0),
    exdates: shiftDates(series.exdates, before, 0),
    overrides: shiftDateKeys(series.overrides, before, 0),
    updatedAt: now,
  };
  if (repeat && rule.count && repeat.count === rule.count) {
    repeat = { ...repeat, count: Math.max(1, rule.count - earlier) };
  }
  const fresh: CalItem = {
    ...edited,
    id: makePageItemId('cal'),
    repeat,
    done: undefined,
    doneDates: repeat ? shiftDates(series.doneDates, restOf(seriesDate), shift) : undefined,
    exdates: repeat && !ruleChanged ? shiftDates(series.exdates, restOf(seriesDate), shift) : undefined,
    overrides: repeat && !ruleChanged ? withOwn(shiftDateKeys(series.overrides, restOf(seriesDate), shift)) : undefined,
    createdAt: now,
    updatedAt: now,
  };
  if (repeat && edited.done && edited.kind === 'task') fresh.doneDates = [...new Set([...(fresh.doneDates ?? []), edited.date])].sort();
  if (!repeat) fresh.done = Boolean(edited.done);
  return items.flatMap((i) => (i.id === itemId ? [old, fresh] : [i]));
}

/** Removes one occurrence, this and the following ones, or the whole series. */
export function deleteRecurring(items: CalItem[], itemId: string, seriesDate: string, scope: EditScope): CalItem[] {
  const series = items.find((i) => i.id === itemId);
  if (!series) return items;
  if (!series.repeat || scope === 'all' || (scope === 'following' && seriesDate <= series.date)) {
    return items.filter((i) => i.id !== itemId);
  }
  const now = Date.now();
  if (scope === 'one') {
    const overrides = shiftDateKeys(series.overrides, (k) => k !== seriesDate, 0);
    return items.map((i) =>
      i.id === itemId
        ? {
            ...series,
            exdates: [...new Set([...(series.exdates ?? []), seriesDate])].sort(),
            doneDates: shiftDates(series.doneDates, (d) => d !== seriesDate, 0),
            overrides,
            updatedAt: now,
          }
        : i,
    );
  }
  const before = (d: string) => d < seriesDate;
  return items.map((i) =>
    i.id === itemId
      ? {
          ...series,
          repeat: { ...series.repeat!, until: addDays(seriesDate, -1), count: undefined },
          doneDates: shiftDates(series.doneDates, before, 0),
          exdates: shiftDates(series.exdates, before, 0),
          overrides: shiftDateKeys(series.overrides, before, 0),
          updatedAt: now,
        }
      : i,
  );
}

export function collectOccurrences(
  data: CalendarData,
  sources: CalendarSourceInfo[],
  allNotes: Note[],
  from: string,
  to: string,
): CalOccurrence[] {
  const out: CalOccurrence[] = [];
  const byId = new Map(allNotes.map((n) => [n.id, n]));

  for (const source of sources) {
    if (source.hidden) continue;

    if (source.kind === 'native') {
      for (const item of data.items) {
        if (item.calendarId !== source.calendarId) continue;
        const span = item.endDate ? Math.max(0, diffDays(item.date, item.endDate)) : 0;
        if (!item.repeat) {
          if (item.date <= to && addDays(item.date, span) >= from) {
            out.push(occurrenceOf(item, item, item.date, source, span));
          }
          continue;
        }
        // Moved occurrences may land inside the range from outside it: widen the search.
        let reach = 0;
        for (const [key, ov] of Object.entries(item.overrides ?? {})) {
          if (ov.date) reach = Math.max(reach, Math.abs(diffDays(key, ov.date)));
        }
        const ex = new Set(item.exdates ?? []);
        for (const d of expandRepeat(item.date, item.repeat, addDays(from, -span - reach), addDays(to, reach))) {
          if (ex.has(d)) continue;
          const resolved = item.overrides?.[d] ? resolveOccurrence(item, d) : null;
          const date = resolved?.date ?? d;
          if (date > to || addDays(date, span) < from) continue;
          out.push(occurrenceOf(item, resolved ?? item, d, source, span));
        }
      }
      continue;
    }

    if (source.kind === 'holiday') {
      for (const h of holidaysBetween(from, to)) {
        out.push({
          key: `${source.id}|${h.date}|${h.name}`,
          sourceId: source.id,
          sourceKind: 'holiday',
          itemId: `${h.date}:${h.name}`,
          kind: 'event',
          title: h.kind === 'optional' ? `${h.name} (ponto facultativo)` : h.name,
          notes: h.kind === 'national' ? 'Feriado nacional' : h.kind === 'optional' ? 'Ponto facultativo' : 'Data comemorativa',
          date: h.date,
          endDate: h.date,
          allDay: true,
          color: source.color,
          done: false,
          checkable: false,
          recurring: false,
          seriesDate: h.date,
          movable: false,
        });
      }
      continue;
    }

    const note = source.noteId ? byId.get(source.noteId) : undefined;
    if (!note) continue;

    if (source.kind === 'agenda') {
      const agenda = parseAgendaData(note.content);
      for (const ev of agenda.events) {
        if (ev.date < from || ev.date > to) continue;
        out.push({
          key: `${source.id}|${ev.id}|${ev.date}`,
          sourceId: source.id,
          sourceKind: 'agenda',
          itemId: ev.id,
          kind: 'event',
          title: ev.title,
          notes: ev.notes,
          date: ev.date,
          endDate: ev.date,
          allDay: !isHHMM(ev.startTime),
          start: isHHMM(ev.startTime) ? ev.startTime : undefined,
          end: isHHMM(ev.endTime) ? ev.endTime : undefined,
          color: source.color,
          done: ev.done,
          checkable: true,
          recurring: false,
          seriesDate: ev.date,
          movable: true,
          noteId: note.id,
        });
      }
      continue;
    }

    // routine habits: weekly by weekday, done per day in habitLogs
    const routine = parseRoutineData(note.content);
    if (routine.habits.length === 0) continue;
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const wd = weekday(d);
      const doneIds = new Set(routine.habitLogs[d] ?? []);
      for (const habit of routine.habits) {
        if (!habit.days.includes(wd as never)) continue;
        const timed = isHHMM(habit.time);
        const end =
          timed && habit.durationMin ? hhmmOf(minutesOf(habit.time as string) + habit.durationMin) : undefined;
        out.push({
          key: `${source.id}|${habit.id}|${d}`,
          sourceId: source.id,
          sourceKind: 'routine',
          itemId: habit.id,
          kind: 'habit',
          title: habit.title,
          date: d,
          endDate: d,
          allDay: !timed,
          start: timed ? habit.time : undefined,
          end: end && end > (habit.time as string) ? end : undefined,
          color: source.color,
          done: doneIds.has(habit.id),
          checkable: true,
          recurring: true,
          seriesDate: d,
          movable: false,
          noteId: note.id,
        });
      }
    }
  }

  return out.sort(compareOccurrences);
}

export function compareOccurrences(a: CalOccurrence, b: CalOccurrence): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
  const sa = a.start ?? '';
  const sb = b.start ?? '';
  if (sa !== sb) return sa < sb ? -1 : 1;
  return a.title.localeCompare(b.title, 'pt-BR');
}

/* ───────────────────────────── Writes to other pages ───────────────────────────── */

export function toggleAgendaEventDone(agenda: AgendaData, eventId: string): AgendaData {
  return {
    ...agenda,
    events: agenda.events.map((e) => (e.id === eventId ? { ...e, done: !e.done } : e)),
  };
}

export function updateAgendaEvent(
  agenda: AgendaData,
  eventId: string,
  patch: { date?: string; startTime?: string; endTime?: string | undefined; title?: string; notes?: string },
): AgendaData {
  return {
    ...agenda,
    events: agenda.events.map((e) => (e.id === eventId ? { ...e, ...patch } : e)),
  };
}

export function toggleRoutineHabitDone(routine: RoutineData, habitId: string, date: string): RoutineData {
  const current = new Set(routine.habitLogs[date] ?? []);
  if (current.has(habitId)) current.delete(habitId);
  else current.add(habitId);
  const habitLogs = { ...routine.habitLogs };
  if (current.size === 0) delete habitLogs[date];
  else habitLogs[date] = [...current];
  return { ...routine, habitLogs };
}

/* ───────────────────────────── Timed layout ───────────────────────────── */

export interface PlacedOccurrence {
  occ: CalOccurrence;
  startMin: number;
  endMin: number;
  col: number;
  cols: number;
}

/** Side-by-side columns for overlapping timed items of one day. */
export function layoutTimedDay(items: CalOccurrence[]): PlacedOccurrence[] {
  const placed: PlacedOccurrence[] = items
    .filter((o) => !o.allDay && o.start)
    .map((occ) => {
      const startMin = minutesOf(occ.start as string);
      const length = occ.end ? timedLength(occ.start as string, occ.end) : 60;
      // What goes past midnight is drawn down to the end of its day.
      const endMin = Math.max(startMin + 15, Math.min(1440, startMin + length));
      return { occ, startMin, endMin, col: 0, cols: 1 };
    })
    .sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);

  let cluster: PlacedOccurrence[] = [];
  let clusterEnd = -1;
  const flush = () => {
    const colEnds: number[] = [];
    for (const p of cluster) {
      let col = colEnds.findIndex((end) => end <= p.startMin);
      if (col === -1) {
        col = colEnds.length;
        colEnds.push(p.endMin);
      } else {
        colEnds[col] = p.endMin;
      }
      p.col = col;
    }
    for (const p of cluster) p.cols = colEnds.length;
    cluster = [];
  };
  for (const p of placed) {
    if (cluster.length && p.startMin >= clusterEnd) {
      flush();
      clusterEnd = -1;
    }
    cluster.push(p);
    clusterEnd = Math.max(clusterEnd, p.endMin);
  }
  if (cluster.length) flush();
  return placed;
}

/* ───────────────────────────── Page helpers ───────────────────────────── */

export function getCalendarExcerpt(raw: string): string {
  const data = parseCalendarData(raw);
  if (data.items.length === 0) return 'Calendário vazio';
  const count = `${data.items.length} ${data.items.length === 1 ? 'item' : 'itens'}`;
  const today = todayIso();
  let next: { date: string; start: string; title: string } | null = null;
  for (const item of data.items) {
    const found = nextOccurrence(item, today);
    if (!found) continue;
    const start = found.allDay ? '' : (found.start ?? '');
    if (!next || found.date < next.date || (found.date === next.date && start < next.start)) {
      next = { date: found.date, start, title: found.title };
    }
  }
  return next ? `${count} · próximo: ${next.title || 'Sem título'}` : count;
}

/** The first occurrence of an item from `today` on that is not done or deleted, within a year or so. */
function nextOccurrence(item: CalItem, today: string): CalItem | null {
  if (!item.repeat) return item.date >= today && !item.done ? item : null;
  let best: CalItem | null = null;
  const consider = (seriesDate: string) => {
    if (item.exdates?.includes(seriesDate) || item.doneDates?.includes(seriesDate)) return;
    const occ = resolveOccurrence(item, seriesDate);
    if (occ.date >= today && (!best || occ.date < best.date)) best = occ;
  };
  for (const date of Object.keys(item.overrides ?? {})) consider(date);
  for (const date of expandRepeat(item.date, item.repeat, today, addDays(today, 400))) {
    if (best && date > (best as CalItem).date) break;
    consider(date);
  }
  return best;
}

export function getCalendarSearchText(raw: string): string {
  const data = parseCalendarData(raw);
  const names = new Map(data.contacts.map((c) => [c.id, c.name]));
  return [
    ...data.items.map((i) =>
      [i.title, i.location, i.locationAddress, i.notes, i.link, ...(i.people ?? []).map((id) => names.get(id))]
        .filter(Boolean)
        .join(' '),
    ),
    ...data.goals.map((g) => g.title),
  ].join('\n');
}

export function exportCalendarToMarkdown(raw: string): string {
  const data = parseCalendarData(raw);
  if (data.items.length === 0) return '_Calendário vazio._';
  const calName = new Map(data.calendars.map((c) => [c.id, c.name]));
  return [...data.items]
    .sort((a, b) => (a.date === b.date ? (a.start ?? '').localeCompare(b.start ?? '') : a.date < b.date ? -1 : 1))
    .map((i) => {
      const when = i.allDay ? i.date + (i.endDate ? ` → ${i.endDate}` : '') : `${i.date} ${i.start}${i.end ? `–${i.end}` : ''}`;
      const box = i.kind === 'task' ? (i.done ? '[x] ' : '[ ] ') : '';
      const rep = i.repeat ? ` _(${describeRepeat(i.repeat, i.date)})_` : '';
      return `- ${box}**${i.title || 'Sem título'}** — ${when} · ${calName.get(i.calendarId) ?? ''}${rep}`;
    })
    .join('\n');
}

/* ───────────────────────────── Across calendar pages (Meu Dia) ───────────────────────────── */

export interface CalendarDayItem {
  key: string;
  noteId: string;
  noteTitle: string;
  itemId: string;
  kind: CalItemKind;
  title: string;
  date: string;
  allDay: boolean;
  start?: string;
  end?: string;
  location?: string;
  color: string;
  done: boolean;
  recurring: boolean;
  seriesDate: string;
}

/** Native events/tasks of every readable calendar page that fall in [from, to]. */
export function collectCalendarPageItems(
  notes: Note[],
  unlockedIds: Set<string>,
  from: string,
  to: string,
): CalendarDayItem[] {
  const out: CalendarDayItem[] = [];
  for (const note of notes) {
    if (note.trashedAt || note.archived || (note.lock && !unlockedIds.has(note.id))) continue;
    if (getNotePageType(note) !== 'calendar') continue;
    const data = withMirror(parseCalendarData(note.content));
    const hidden = new Set(data.settings.hiddenSources);
    const sources: CalendarSourceInfo[] = data.calendars
      .filter((c) => !hidden.has(`native:${c.id}`))
      .map((c) => ({ id: `native:${c.id}`, kind: 'native', name: c.name, color: c.color, hidden: false, calendarId: c.id, noteId: note.id }));
    for (const occ of collectOccurrences(data, sources, [], from, to)) {
      out.push({
        key: `${note.id}|${occ.key}`,
        noteId: note.id,
        noteTitle: note.title.trim() || 'Calendário',
        itemId: occ.itemId,
        kind: occ.kind === 'task' ? 'task' : 'event',
        title: occ.title,
        date: occ.date,
        allDay: occ.allDay,
        start: occ.start,
        end: occ.end,
        location: occ.location,
        color: occ.color,
        done: occ.done,
        recurring: occ.recurring,
        seriesDate: occ.seriesDate,
      });
    }
  }
  return out;
}

/** Puts a task for the whole day in the first calendar of the page that is the person's own and shows. */
export function addTaskToContent(
  raw: string,
  task: Pick<CalItem, 'title' | 'date' | 'notes' | 'link'>,
): { content: string; itemId: string } {
  const data = parseCalendarData(raw);
  const shown = data.calendars.find((c) => !isMirror(c) && !data.settings.hiddenSources.includes(`native:${c.id}`));
  const item = createCalItem({
    ...task, kind: 'task', calendarId: shown?.id ?? DEFAULT_CALENDAR_ID, allDay: true, start: undefined, end: undefined,
  });
  return { content: serializeCalendarData({ ...data, items: [...data.items, item] }), itemId: item.id };
}

/** Toggles a task occurrence (single or repeating) inside a calendar page's raw content. */
export function toggleCalendarItemInContent(raw: string, itemId: string, date: string): string {
  const data = parseCalendarData(raw);
  return serializeCalendarData({
    ...data,
    items: data.items.map((i) => {
      if (i.id !== itemId) return i;
      if (!i.repeat) return { ...i, done: !i.done, updatedAt: Date.now() };
      const set = new Set(i.doneDates ?? []);
      if (set.has(date)) set.delete(date);
      else set.add(date);
      return { ...i, doneDates: [...set].sort(), updatedAt: Date.now() };
    }),
  });
}

/** Replaces every item of a subscribed calendar with a fresh download, keeping local check marks. */
export function replaceCalendarItems(items: CalItem[], incoming: CalItem[], calendarId: string): CalItem[] {
  const previous = new Map(items.filter((i) => i.calendarId === calendarId && i.uid).map((i) => [i.uid as string, i]));
  const fresh = incoming.map((item) => {
    const old = item.uid ? previous.get(item.uid) : undefined;
    return old ? { ...item, id: old.id, doneDates: old.doneDates, done: old.done, createdAt: old.createdAt } : item;
  });
  return [...items.filter((i) => i.calendarId !== calendarId), ...fresh];
}
