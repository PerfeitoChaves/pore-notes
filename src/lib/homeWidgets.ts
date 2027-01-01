/**
 * What the phone's home screen shows, and what comes back from it.
 *
 * The widgets draw with the app closed. So the app leaves them the days ahead already worked out,
 * and the phone only picks the one it is in. What is ticked or spent there waits in a line on the
 * phone, and enters the pages when the app opens (see hooks/useHomeWidgets.ts).
 */
import type { MyDaySection, Note } from '../types/note';
import { addDays, collectCalendarPageItems, toggleCalendarItemInContent, toggleRoutineHabitDone, WEEKDAY_LONG, WEEKDAY_SHORT, MONTH_LONG, weekday, type CalendarDayItem } from './calendar';
import { diffDaysIso, getEffectiveEventStatus, parseEventsData, type EventData } from './events';
import { computeEventReadiness } from './eventsAnalytics';
import {
  addFinanceItems,
  createDefaultFinancesData,
  createQuickFinanceItem,
  FINANCE_CATEGORIES,
  formatMoney,
  getOccurrencesForMonth,
  getOccurrencesInRange,
  isValidIsoDate,
  MAX_AMOUNT_CENTS,
  overdueSince,
  parseFinancesData,
  parseIsoDateParts,
  serializeFinancesData,
  type CurrencyCode,
  type FinanceCategory,
  type FinancesData,
} from './finances';
import { financeBadgeKey } from './financeBadge';
import { getDailyCashflowSeries } from './financesAnalytics';
import { getNotePageType, parseAgendaData, parseChecklistData, parseMatrixData, parseRoutineData } from './pageTypes';
import { plural } from './plural';
import { collectWorkspaceStudyCards } from './studySystem';
import type { WidgetTheme } from './widgetTheme';

/** Days that the home screen can turn by itself, with the app closed. */
export const WIDGET_DAYS = 14;
/** Months of charges that the calendar of subscriptions can leaf through. */
export const WIDGET_MONTHS = 6;
const MAX_ROWS = 24;
const MAX_BILLS = 8;
const MAX_CHARGES = 40;

export interface WidgetDayRow {
  title: string;
  /** Said at the end of the line: its hour, or where it comes from. */
  hint: string;
  done: boolean;
  late?: true;
  /** What ticking it changes. The phone only keeps it and hands it back. Without it there is no box. */
  tick?: string;
}

export interface WidgetDay {
  date: string;
  label: string;
  rows: WidgetDayRow[];
  event?: { title: string; big: string; unit: string; ready: number };
  bills: { total: string; rows: { name: string; when: string; amount: string; late?: true }[]; more: number };
  /** The line of the month, each day from 0 (its lowest) to 1000. */
  balance?: { amount: string; end: string; month: string; points: number[]; today: number };
  spentCents: number;
  /** What came in from the first of its month up to it. */
  earnedCents: number;
}

export interface WidgetMonth {
  key: string;
  title: string;
  year: number;
  /** Weekday of its first day, 0 = domingo. */
  first: number;
  length: number;
  total: string;
  /** `icon` tells the app which picture to draw (lib/badgePicture.ts) and the phone under which name it is kept. */
  rows: { day: number; name: string; amount: string; icon: string }[];
}

export interface WidgetCategory {
  id: FinanceCategory;
  label: string;
  /** What it is called under its icon, where its name does not fit. */
  short?: string;
}

interface WidgetAccount {
  id: string;
  name: string;
}

export interface WidgetPacket {
  v: 1;
  days: WidgetDay[];
  months: WidgetMonth[];
  expense: {
    /** `locked`: there are pages of Finanças, all with a PIN or closed to edits. */
    state: 'open' | 'locked' | 'none';
    noteId?: string;
    currency: CurrencyCode;
    categories: WidgetCategory[];
    accounts: WidgetAccount[];
  };
  /** It goes into the same page as the expenses. */
  income: { categories: WidgetCategory[]; accounts: WidgetAccount[] };
  /** The colours of the app. Without them the widgets have their own, light or dark as the phone is. */
  theme?: WidgetTheme;
}

export type WidgetEntry =
  | { id: string; kind: 'tick'; tick: string; done: boolean }
  | {
      id: string;
      kind: 'expense' | 'income';
      cents: number;
      name: string;
      category: string;
      accountId?: string;
      noteId?: string;
      date: string;
    };

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/* ───────────────────────────── Ticks ───────────────────────────── */

type TickKind = 'agenda' | 'calendar' | 'habit' | 'matrix' | 'checklist';
/** kind, page, item, and the day (or, in a checklist, the section) it belongs to. */
type Tick = [TickKind, string, string, string];

const tickOf = (note: Note, kind: TickKind, itemId: string, where = ''): { tick?: string } =>
  note.lockedEdit ? {} : { tick: JSON.stringify([kind, note.id, itemId, where] satisfies Tick) };

function readTick(raw: string): Tick | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length === 4 && parsed.every((p) => typeof p === 'string') ? (parsed as Tick) : null;
  } catch {
    return null;
  }
}

/** The page with that item done (or not), or null when it already is so, or is gone. */
function setDone(content: string, [kind, , itemId, where]: Tick, done: boolean): string | null {
  const change = <T extends { id: string; done: boolean }>(items: T[]): T[] | null =>
    items.some((i) => i.id === itemId && i.done !== done) ? items.map((i) => (i.id === itemId ? { ...i, done } : i)) : null;

  if (kind === 'agenda') {
    const events = change(parseAgendaData(content).events);
    return events && JSON.stringify({ events });
  }
  if (kind === 'matrix') {
    const items = change(parseMatrixData(content).items);
    return items && JSON.stringify({ items });
  }
  if (kind === 'checklist') {
    let changed = false;
    const sections = parseChecklistData(content).sections.map((section) => {
      const items = section.id === where ? change(section.items) : null;
      if (!items) return section;
      changed = true;
      return { ...section, items };
    });
    return changed ? JSON.stringify({ sections }) : null;
  }
  if (kind === 'habit') {
    const routine = parseRoutineData(content);
    if (!routine.habits.some((h) => h.id === itemId) || (routine.habitLogs[where] ?? []).includes(itemId) === done) return null;
    return JSON.stringify(toggleRoutineHabitDone(routine, itemId, where));
  }
  if (kind === 'calendar' && isValidIsoDate(where)) {
    const item = collectCalendarPageItems([{ content, pageType: 'calendar', id: '', title: '' } as Note], new Set(), where, where)
      .find((i) => i.itemId === itemId && i.seriesDate === where);
    return item && item.done !== done ? toggleCalendarItemInContent(content, itemId, where) : null;
  }
  return null;
}

/* ───────────────────────────── Meu Dia ───────────────────────────── */

type Placed = WidgetDayRow & { at: string };

/** The lines of each day. Pages are read once, whatever the number of days. */
function buildRows(notes: Note[], dates: string[], nowMs: number, hidden: ReadonlySet<MyDaySection>): WidgetDayRow[][] {
  const today = dates[0];
  const days = new Map(dates.map((date) => [date, { clock: [] as Placed[], late: new Map<string, WidgetDayRow>(), habits: [] as WidgetDayRow[] }]));
  const open: WidgetDayRow[] = [];
  const later: WidgetDayRow[] = [];

  for (const note of notes) {
    const type = getNotePageType(note);
    if (type === 'agenda' && !hidden.has('agenda')) {
      for (const e of parseAgendaData(note.content).events) {
        days.get(e.date)?.clock.push({ at: e.startTime, title: e.title, hint: e.startTime, done: e.done, ...tickOf(note, 'agenda', e.id) });
      }
    } else if (type === 'routine' && !hidden.has('routine')) {
      const routine = parseRoutineData(note.content);
      for (const [date, day] of days) {
        const dow = weekday(date) as (typeof routine.habits)[number]['days'][number];
        const log = new Set(routine.habitLogs[date] ?? []);
        for (const h of routine.habits) {
          if (h.days.length > 0 && !h.days.includes(dow)) continue;
          const row = { title: h.title, hint: h.time ?? 'Rotina', done: log.has(h.id), ...tickOf(note, 'habit', h.id, date) };
          if (h.time) day.clock.push({ ...row, at: h.time });
          else day.habits.push(row);
        }
        const split = routine.splits.find((s) => s.days.includes(dow));
        if (split && !routine.workoutLogs.some((l) => l.date === date)) {
          day.habits.push({ title: split.name, hint: 'Treino', done: false });
        }
      }
    } else if (type === 'matrix' && !hidden.has('matrix')) {
      for (const i of parseMatrixData(note.content).items) {
        if (i.quadrant === 'do' && !i.done) open.push({ title: i.text, hint: 'Fazer agora', done: false, ...tickOf(note, 'matrix', i.id) });
      }
    } else if (type === 'checklist' && !hidden.has('highlights')) {
      for (const section of parseChecklistData(note.content).sections) {
        for (const i of section.items) {
          if (i.priority && !i.done) {
            later.push({ title: i.text, hint: section.title.trim() || 'Checklist', done: false, ...tickOf(note, 'checklist', i.id, section.id) });
          }
        }
      }
    }
  }

  const byId = new Map(notes.map((n) => [n.id, n]));
  const calendarTick = (i: CalendarDayItem) => (i.kind === 'task' ? tickOf(byId.get(i.noteId)!, 'calendar', i.itemId, i.seriesDate) : {});
  for (const i of collectCalendarPageItems(notes, new Set(), addDays(today, -30), dates[dates.length - 1])) {
    const title = i.title.trim() || (i.kind === 'task' ? 'Tarefa' : 'Compromisso');
    const hour = i.allDay ? undefined : i.start;
    if (!hidden.has('agenda')) {
      // What lasts all day comes after the hours and before the rest.
      days.get(i.date)?.clock.push({ at: hour ?? '99', title, hint: hour ?? 'Hoje', done: i.done, ...calendarTick(i) });
    }
    if (i.kind !== 'task' || i.done || hidden.has('overdue')) continue;
    for (const [date, day] of days) {
      if (i.date >= date || i.date < addDays(date, -30)) continue;
      // They come by date: of a task that repeats, the last day it was left undone stays.
      const key = `${i.noteId} ${i.itemId}`;
      day.late.delete(key);
      day.late.set(key, { title, hint: 'Atrasada', done: false, late: true, ...calendarTick(i) });
    }
  }

  const cards = hidden.has('study') ? [] : collectWorkspaceStudyCards(notes, new Set());
  return [...days].map(([date, { clock, late, habits }]) => {
    const until = date === today ? nowMs : new Date(`${date}T23:59:59`).getTime();
    const due = cards.filter((c) => !c.srs || c.srs.dueAt <= until).length;
    const rows: WidgetDayRow[] = [
      ...clock.sort((a, b) => a.at.localeCompare(b.at)).map(({ at: _, ...row }) => row),
      ...[...late.values()].reverse(),
      ...habits,
      ...open,
      ...later,
      ...(due > 0 ? [{ title: `Revisar ${plural(due, 'flashcard', 'flashcards')}`, hint: 'Estudos', done: false }] : []),
    ];
    return [...rows.filter((r) => !r.done), ...rows.filter((r) => r.done)].slice(0, MAX_ROWS);
  });
}

/* ───────────────────────────── Money ───────────────────────────── */

interface MoneyPage {
  note: Note;
  data: FinancesData;
}

/** A sum for each currency there is, in one line. */
function sumUp(parts: { cents: number; currency: CurrencyCode }[], fallback: CurrencyCode): string {
  const sums = new Map<CurrencyCode, number>();
  for (const { cents, currency } of parts) sums.set(currency, (sums.get(currency) ?? 0) + cents);
  if (sums.size === 0) sums.set(fallback, 0);
  return [...sums].map(([currency, cents]) => formatMoney(cents, currency)).join(' + ');
}

function buildBills(money: MoneyPage[], events: { note: Note; data: EventData }[], date: string, main: CurrencyCode): WidgetDay['bills'] {
  const end = addDays(date, 6);
  const due: { name: string; date: string; cents: number; currency: CurrencyCode }[] = [];
  const posted = new Set<string>();
  for (const { note, data } of money) {
    for (const i of data.items) if (i.active) posted.add(`${note.id}:${i.id}`);
    for (const occ of getOccurrencesInRange(data, overdueSince(date), end, date)) {
      if (occ.paid || occ.item.kind === 'income' || occ.item.kind === 'transfer') continue;
      due.push({ name: occ.item.name, date: occ.date, cents: occ.amountCents, currency: data.currency });
    }
  }
  for (const { data } of events) {
    if (getEffectiveEventStatus(data) === 'arquivado') continue;
    for (const v of data.vendors) {
      if (v.status === 'descartado') continue;
      for (const p of v.payments) {
        // One that was posted to Finanças is already asked for there.
        if (p.paid || p.dueDate > end || posted.has(`${p.linkedFinanceNoteId}:${p.linkedFinanceItemId}`)) continue;
        due.push({ name: `${v.vendorName} · ${p.label}`, date: p.dueDate, cents: p.amountCents, currency: data.currency });
      }
    }
  }
  due.sort((a, b) => a.date.localeCompare(b.date) || b.cents - a.cents);
  const when = (iso: string) => (iso < date ? 'Atrasada' : iso === date ? 'Hoje' : WEEKDAY_SHORT[weekday(iso)]);
  return {
    total: sumUp(due, main),
    rows: due.slice(0, MAX_BILLS).map((d) => ({
      name: d.name, when: when(d.date), amount: formatMoney(d.cents, d.currency), ...(d.date < date ? { late: true as const } : {}),
    })),
    more: Math.max(0, due.length - MAX_BILLS),
  };
}

function buildBalance({ data }: MoneyPage, date: string): WidgetDay['balance'] {
  const { year, monthIndex0, day } = parseIsoDateParts(date);
  const { points } = getDailyCashflowSeries(data, year, monthIndex0, date);
  const cents = points.map((p) => p.cumulativeBalanceCents);
  const low = Math.min(...cents);
  const range = Math.max(...cents) - low;
  return {
    amount: formatMoney(cents[day - 1], data.currency),
    end: formatMoney(cents[cents.length - 1], data.currency),
    month: MONTH_LONG[monthIndex0],
    points: cents.map((c) => (range === 0 ? 500 : Math.round(((c - low) / range) * 1000))),
    today: day - 1,
  };
}

function buildMonth(money: MoneyPage[], today: string, ahead: number, main: CurrencyCode): WidgetMonth {
  const now = parseIsoDateParts(today);
  const first = new Date(now.year, now.monthIndex0 + ahead, 1);
  const year = first.getFullYear();
  const month0 = first.getMonth();
  const charges = money
    .flatMap(({ data }) =>
      getOccurrencesForMonth(data, year, month0, today)
        .filter((o) => o.item.kind === 'subscription')
        .map((o) => ({ day: o.day, name: o.item.name, cents: o.amountCents, currency: data.currency, icon: financeBadgeKey(o.item) })))
    .sort((a, b) => a.day - b.day || b.cents - a.cents);
  return {
    key: `${year}-${String(month0 + 1).padStart(2, '0')}`,
    title: capital(MONTH_LONG[month0]),
    year,
    first: first.getDay(),
    length: new Date(year, month0 + 1, 0).getDate(),
    total: sumUp(charges, main),
    rows: charges.slice(0, MAX_CHARGES).map((c) => ({ day: c.day, name: c.name, amount: formatMoney(c.cents, c.currency), icon: c.icon })),
  };
}

type Flow = 'expense' | 'income';

/** In the order of who never used any. */
const USUAL: Record<Flow, FinanceCategory[]> = {
  expense: ['alimentacao', 'transporte', 'lazer', 'moradia', 'saude', 'outros'],
  income: ['salario', 'freelance', 'reembolso', 'investimentos'],
};
const SHORT: Partial<Record<FinanceCategory, string>> = { freelance: 'Freelance', reembolso: 'Pix' };

/** The categories of an expense or of an income, the ones most used in the last three months first. */
function rankCategories(data: FinancesData | undefined, today: string, flow: Flow): WidgetCategory[] {
  const usual = USUAL[flow];
  const since = addDays(today, -90);
  const uses = new Map<FinanceCategory, number>();
  for (const i of data?.items ?? []) {
    if (i.kind === flow && i.startDate >= since && i.startDate <= today) uses.set(i.category, (uses.get(i.category) ?? 0) + 1);
  }
  const place = (id: FinanceCategory) => (usual.includes(id) ? usual.indexOf(id) : usual.length);
  return FINANCE_CATEGORIES.filter((c) => c.flow === flow)
    .sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0) || place(a.id) - place(b.id))
    .map(({ id, label }) => ({ id, label, ...(SHORT[id] ? { short: SHORT[id] } : {}) }));
}

/** What was paid, or came in, from one day to the other, as it stands on the last one. */
const settledCents = (data: FinancesData | undefined, flow: Flow, from: string, to: string): number =>
  (data ? getOccurrencesInRange(data, from, to, to) : [])
    .filter((o) => o.item.kind === flow && o.paid)
    .reduce((sum, o) => sum + o.amountCents, 0);

/* ───────────────────────────── The packet ───────────────────────────── */

const DRAWN = new Set(['agenda', 'calendar', 'routine', 'matrix', 'checklist', 'flashcards', 'finances', 'events']);
export const isDrawnInWidgets = (note: Note) => DRAWN.has(getNotePageType(note));

/** A page with a PIN stays out even while it is open: the home screen has no PIN. */
const isShown = (n: Note) => !n.trashedAt && !n.archived && !n.lock;

export function buildWidgetPacket(
  notes: readonly Note[],
  todayIso: string,
  { hidden = [], nowMs = Date.now(), theme }: { hidden?: readonly MyDaySection[]; nowMs?: number; theme?: WidgetTheme } = {},
): WidgetPacket {
  const shown = notes.filter(isShown);
  const dates = Array.from({ length: WIDGET_DAYS }, (_, i) => addDays(todayIso, i));
  const rows = buildRows(shown, dates, nowMs, new Set(hidden));

  const money = shown.filter((n) => getNotePageType(n) === 'finances').map((note) => ({ note, data: parseFinancesData(note.content) }));
  const events = shown.filter((n) => getNotePageType(n) === 'events').map((note) => ({ note, data: parseEventsData(note.content) }));
  const target = money.find(({ note }) => !note.lockedEdit);
  const main = (target ?? money[0])?.data.currency ?? 'BRL';
  const accounts = (target?.data.accounts ?? []).filter((a) => !a.archived);
  const hasFinances = notes.some((n) => !n.trashedAt && !n.archived && getNotePageType(n) === 'finances');

  return {
    v: 1,
    days: dates.map((date, i) => {
      const next = events
        .filter(({ data }) => !['concluido', 'arquivado'].includes(getEffectiveEventStatus(data)) && isValidIsoDate(data.eventDate) && data.eventDate >= date)
        .sort((a, b) => a.data.eventDate.localeCompare(b.data.eventDate))[0];
      const left = next ? diffDaysIso(date, next.data.eventDate) : 0;
      return {
        date,
        label: `${capital(WEEKDAY_LONG[weekday(date)].replace('-feira', ''))}, ${Number(date.slice(8))} de ${MONTH_LONG[Number(date.slice(5, 7)) - 1]}`,
        rows: rows[i],
        ...(next
          ? {
              event: {
                title: next.note.title.trim() || 'Evento',
                big: left === 0 ? 'Hoje' : String(left),
                unit: left === 0 ? '' : left === 1 ? 'dia' : 'dias',
                ready: computeEventReadiness(next.data, date).score,
              },
            }
          : {}),
        bills: buildBills(money, events, date, main),
        ...(money.length > 0 ? { balance: buildBalance(money[0], date) } : {}),
        spentCents: settledCents(target?.data, 'expense', date, date),
        earnedCents: settledCents(target?.data, 'income', `${date.slice(0, 8)}01`, date),
      };
    }),
    months: Array.from({ length: WIDGET_MONTHS }, (_, i) => buildMonth(money, todayIso, i, main)),
    expense: {
      state: target ? 'open' : hasFinances ? 'locked' : 'none',
      ...(target ? { noteId: target.note.id } : {}),
      currency: main,
      categories: rankCategories(target?.data, todayIso, 'expense'),
      accounts: accounts.map(({ id, name }) => ({ id, name })),
    },
    income: {
      categories: rankCategories(target?.data, todayIso, 'income'),
      accounts: accounts.filter((a) => a.type !== 'credit').map(({ id, name }) => ({ id, name })),
    },
    ...(theme ? { theme } : {}),
  };
}

/* ───────────────────────────── What comes back ───────────────────────────── */

export interface AppliedEntries {
  /** The new text of each page that changed. */
  contents: Map<string, string>;
  /** The text of a page of Finanças to be made, when there is none. */
  newFinances?: string;
  /** Entries that need nothing more once the pages are saved. The others wait for a page to open. */
  settled: string[];
  ticks: number;
  expenses: number;
  incomes: number;
}

/**
 * Enters in the pages what was done on the home screen. An entry can arrive again, when the app was
 * closed before it could say that it had it: a tick says how it must be, not "the other way round",
 * and money keeps its id, so a second time changes nothing.
 */
export function applyWidgetEntries(
  notes: readonly Note[],
  entries: readonly WidgetEntry[],
  canWrite: (note: Note) => boolean,
): AppliedEntries {
  const result: AppliedEntries = { contents: new Map(), settled: [], ticks: 0, expenses: 0, incomes: 0 };
  const live = notes.filter((n) => !n.trashedAt);
  const textOf = (n: Note) => result.contents.get(n.id) ?? n.content;
  const books = live.filter((n) => !n.archived && getNotePageType(n) === 'finances');

  for (const entry of entries) {
    if (entry.kind === 'tick') {
      const tick = readTick(entry.tick);
      const note = tick && live.find((n) => n.id === tick[1]);
      if (note && !canWrite(note)) continue;
      const next = note ? setDone(textOf(note), tick, entry.done) : null;
      if (note && next !== null) {
        result.contents.set(note.id, next);
        result.ticks += 1;
      }
      result.settled.push(entry.id);
    } else if ((entry.kind === 'expense' || entry.kind === 'income') && Number.isInteger(entry.cents) && entry.cents > 0 && entry.cents <= MAX_AMOUNT_CENTS && isValidIsoDate(entry.date)) {
      const book = books.find((n) => n.id === entry.noteId && canWrite(n)) ?? books.find(canWrite);
      if (!book && books.length > 0) continue;
      const data = book ? parseFinancesData(textOf(book)) : result.newFinances ? parseFinancesData(result.newFinances) : createDefaultFinancesData();
      const isThere = books.some((n) => canWrite(n) && textOf(n).includes(entry.id) && parseFinancesData(textOf(n)).items.some((i) => i.id === entry.id));
      if (!isThere) {
        const category = FINANCE_CATEGORIES.find((c) => c.id === entry.category && c.flow === entry.kind);
        const name = entry.name.trim().slice(0, 80) || (category?.label ?? (entry.kind === 'income' ? 'Entrada' : 'Gasto'));
        // It came or went already, whatever the clock of this phone says now.
        const item = createQuickFinanceItem(data, { id: entry.id, name, amountCents: entry.cents, kind: entry.kind, date: entry.date, category: category?.id, accountId: entry.accountId }, entry.date);
        const added = addFinanceItems(data, [item]);
        if (added.added === 0) continue;
        const text = serializeFinancesData(added.data);
        if (book) result.contents.set(book.id, text);
        else result.newFinances = text;
        if (entry.kind === 'income') result.incomes += 1;
        else result.expenses += 1;
      }
      result.settled.push(entry.id);
    } else {
      result.settled.push(entry.id);
    }
  }
  return result;
}
