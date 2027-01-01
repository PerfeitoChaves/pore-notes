/** What the drawings of an event are made of. Pure functions, no browser. */
import { addDaysIso, diffDaysIso, type EventGuest, type EventVendorPayment } from './events.ts';

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** About as many points as the line has, whatever the distance: closer than that it is all steps. */
const POINTS = 48;

export interface LinePayment {
  id: string;
  name: string;
  amountCents: number;
  late: boolean;
}

export interface MoneyPoint {
  from: string;
  to: string;
  /** From 0 to 1 along the line. */
  at: number;
  /** All that went out by the end of it. */
  totalCents: number;
  /** What goes out in it. */
  payments: LinePayment[];
}

export interface MoneyLine {
  points: MoneyPoint[];
  /** Which point ends today, or -1 when the line is all in the past. */
  today: number;
  /** Which point has the day of the event, or -1 without a date. */
  event: number;
  paidCents: number;
  lateCents: number;
  endCents: number;
  months: { at: number; label: string; strong?: boolean }[];
}

interface PaymentRow {
  vendorName: string;
  payment: EventVendorPayment;
}

const maxIso = (list: string[]) => list.reduce((a, b) => (b > a ? b : a));
const minIso = (list: string[]) => list.reduce((a, b) => (b < a ? b : a));

/**
 * The money of an event as one line that goes up: until today it is what was really paid, and from
 * there on what is still to be paid, first of all what is late.
 */
export function moneyLine(rows: readonly PaymentRow[], todayIso: string, eventDate: string): MoneyLine | null {
  if (rows.length === 0) return null;

  const entries = rows.map(({ vendorName, payment: p }) => {
    const late = !p.paid && p.dueDate < todayIso;
    const paidOn = p.paidDate ?? p.dueDate;
    return {
      date: p.paid ? minIso([paidOn, todayIso]) : late ? addDaysIso(todayIso, 1) : p.dueDate,
      // Today's bill is not paid yet: it is on the side of what is to come.
      open: !p.paid,
      payment: { id: p.id, name: `${p.label} de ${vendorName}`, amountCents: p.amountCents, late },
    };
  });
  const dates = entries.map((e) => (e.open && e.date <= todayIso ? addDaysIso(todayIso, 1) : e.date));

  const ends = eventDate ? [...dates, eventDate] : dates;
  const end = maxIso(ends);
  const first = addDaysIso(minIso(end > todayIso ? [...dates, todayIso] : dates), -1);
  const step = Math.max(1, Math.ceil(diffDaysIso(first, end) / POINTS));

  // Counted from today, so that a point ends exactly on it.
  const anchor = end > todayIso ? todayIso : end;
  const stops: string[] = [];
  for (let day = anchor; ; day = addDaysIso(day, -step)) {
    stops.unshift(day);
    if (day <= first) break;
  }
  for (let day = addDaysIso(anchor, step); anchor < end; day = addDaysIso(day, step)) {
    stops.push(day < end ? day : end);
    if (day >= end) break;
  }

  const start = stops[0];
  const days = Math.max(1, diffDaysIso(start, end));
  const place = (iso: string) => diffDaysIso(start, iso) / days;
  let total = 0;
  const points = stops.map((to, i): MoneyPoint => {
    const from = i === 0 ? to : addDaysIso(stops[i - 1], 1);
    const payments = entries.filter((_, k) => dates[k] >= from && dates[k] <= to).map((e) => e.payment);
    total += payments.reduce((sum, p) => sum + p.amountCents, 0);
    return { from, to, at: place(to), totalCents: total, payments };
  });

  const months: MoneyLine['months'] = [];
  for (let day = `${addDaysIso(start, 31).slice(0, 7)}-01`; day < end; day = `${addDaysIso(day, 31).slice(0, 7)}-01`) {
    if (day < start) continue;
    const month = Number(day.slice(5, 7)) - 1;
    months.push({ at: place(day), label: month === 0 ? day.slice(0, 4) : MONTHS[month] });
  }
  if (eventDate) {
    months.push({ at: place(eventDate), label: `${Number(eventDate.slice(8))} ${MONTHS[Number(eventDate.slice(5, 7)) - 1]}`, strong: true });
    months.sort((a, b) => a.at - b.at);
  }

  const sum = (test: (e: (typeof entries)[number]) => boolean) => entries.filter(test).reduce((all, e) => all + e.payment.amountCents, 0);
  return {
    points,
    today: end > todayIso ? stops.indexOf(todayIso) : -1,
    event: eventDate ? points.findIndex((p) => p.to >= eventDate) : -1,
    paidCents: sum((e) => !e.open),
    lateCents: sum((e) => e.payment.late),
    endCents: total,
    months,
  };
}

export interface GuestDot {
  /** Comes, has not answered, or a place nobody has yet. */
  state: 'yes' | 'wait' | 'free';
  /** Past the number of people expected. */
  over: boolean;
  /** Whose invitation it is, where a dot is one person. */
  guestId?: string;
}

export interface GuestField {
  dots: GuestDot[];
  /** How many people a dot stands for. */
  each: number;
  yes: number;
  wait: number;
  no: number;
  free: number;
  over: number;
}

const MAX_DOTS = 400;
type Invited = Pick<EventGuest, 'id' | 'rsvp' | 'adults' | 'children' | 'babies'>;
const peopleIn = (g: Invited) => g.adults + g.children + (g.babies ?? 0);

/** The people of the party as dots, those of one invitation next to each other. */
export function guestField(guests: readonly Invited[], expected: number): GuestField {
  const count = (rsvp: Invited['rsvp']) => guests.filter((g) => g.rsvp === rsvp).reduce((sum, g) => sum + peopleIn(g), 0);
  const yes = count('confirmado');
  const wait = count('pendente');
  const places = Math.max(expected, yes + wait);
  const free = places - yes - wait;
  const over = expected > 0 ? Math.max(0, yes + wait - expected) : 0;
  const each = Math.max(1, Math.ceil(places / MAX_DOTS));

  const people: Omit<GuestDot, 'over'>[] = [];
  if (each === 1) {
    for (const [rsvp, state] of [['confirmado', 'yes'], ['pendente', 'wait']] as const) {
      for (const g of guests) {
        if (g.rsvp === rsvp) for (let i = 0; i < peopleIn(g); i++) people.push({ state, guestId: g.id });
      }
    }
    for (let i = 0; i < free; i++) people.push({ state: 'free' });
  } else {
    // Rounded up, so that one answer is still a dot; the empty places give way.
    const some = (n: number) => Math.ceil(n / each);
    const total = Math.ceil(places / each);
    for (let i = 0; i < some(yes); i++) people.push({ state: 'yes' });
    for (let i = 0; i < some(wait); i++) people.push({ state: 'wait' });
    while (people.length < total) people.push({ state: 'free' });
  }

  const limit = over > 0 ? Math.ceil(expected / each) : Infinity;
  return { dots: people.map((p, i) => ({ ...p, over: i >= limit })), each, yes, wait, no: count('recusado'), free, over };
}

export interface BudgetBar<T> {
  row: T;
  /** The ceiling, what was contracted within it, and what went past it: percents of one same width. */
  planPct: number;
  spentPct: number;
  overPct: number;
}

/** The categories on one scale of money, so that a longer bar is always more money. */
export function budgetBars<T extends { plannedCents: number; contractedCents: number }>(rows: readonly T[]): BudgetBar<T>[] {
  const sizeOf = (row: T) => Math.max(row.plannedCents, row.contractedCents);
  const whole = Math.max(1, ...rows.map(sizeOf));
  return [...rows]
    .sort((a, b) => sizeOf(b) - sizeOf(a))
    .map((row) => {
      const within = row.plannedCents > 0 ? Math.min(row.contractedCents, row.plannedCents) : row.contractedCents;
      return {
        row,
        planPct: (row.plannedCents / whole) * 100,
        spentPct: (within / whole) * 100,
        overPct: ((row.contractedCents - within) / whole) * 100,
      };
    });
}
