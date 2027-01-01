/**
 * The way to an event drawn as dots, as the day is on Meu Dia: a dot is a week (a quarter of a
 * month) when the event is far, and a day when it is close. Pure functions, no browser.
 */
import { addDaysIso, addMonthsIso, diffDaysIso, formatEventShortDatePt } from './events.ts';
import { plural } from './plural.ts';

export interface RunUpMark {
  key: string;
  title: string;
  /** YYYY-MM-DD */
  date: string;
  done: boolean;
}

/** `late` is how many of the open marks were for a day before today. */
export interface RunUpDot {
  from: string;
  to: string;
  past: boolean;
  now: boolean;
  /** The day of the event is in it. */
  day: boolean;
  marks: RunUpMark[];
  late: number;
  state: 'free' | 'open' | 'late' | 'done';
}

export interface RunUpGroup {
  key: string;
  label: string;
  dots: RunUpDot[];
}

export interface RunUp {
  unit: 'week' | 'day';
  groups: RunUpGroup[];
}

const DOTS = 4;
/** Closer than this, a dot is a day. As many columns as Meu Dia has. */
const DAY_GROUPS = 18;
const MIN_MONTHS = 12;
const MAX_MONTHS = 24;
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

function isDate(iso: string): boolean {
  const next = addDaysIso(iso, 1);
  return next !== iso && addDaysIso(next, -1) === iso;
}

function monthsBetween(from: string, to: string): number {
  return (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
}

export function buildRunUp(eventDate: string, todayIso: string, marks: readonly RunUpMark[]): RunUp | null {
  if (!isDate(eventDate) || eventDate < todayIso) return null;

  const dotOf = (from: string, to: string): RunUpDot => {
    const here = marks.filter((m) => m.date >= from && m.date <= to);
    const open = here.filter((m) => !m.done);
    const late = open.filter((m) => m.date < todayIso).length;
    return {
      from,
      to,
      past: to < todayIso,
      now: from <= todayIso && todayIso <= to,
      day: from <= eventDate && eventDate <= to,
      marks: here,
      late,
      state: late ? 'late' : open.length ? 'open' : here.length ? 'done' : 'free',
    };
  };

  if (diffDaysIso(todayIso, eventDate) < DAY_GROUPS * DOTS) {
    const first = addDaysIso(eventDate, 1 - DAY_GROUPS * DOTS);
    return {
      unit: 'day',
      groups: Array.from({ length: DAY_GROUPS }, (_, g) => {
        const from = addDaysIso(first, g * DOTS);
        const last = g === DAY_GROUPS - 1;
        return {
          key: from,
          // One in three has room for its date; the last one is the event.
          label: last ? formatEventShortDatePt(eventDate).replace(' de ', ' ') : g % 3 === 0 && g < DAY_GROUPS - 2 ? formatEventShortDatePt(from).replace(' de ', ' ') : '',
          dots: Array.from({ length: DOTS }, (_unused, i) => dotOf(addDaysIso(from, i), addDaysIso(from, i))),
        };
      }),
    };
  }

  const eventMonth = `${eventDate.slice(0, 7)}-01`;
  if (monthsBetween(todayIso, eventMonth) >= MAX_MONTHS) return null;
  const earliest = marks.reduce((min, m) => (m.date < min ? m.date : min), todayIso);
  const count = Math.min(MAX_MONTHS, Math.max(MIN_MONTHS, monthsBetween(earliest, eventMonth) + 1));
  return {
    unit: 'week',
    groups: Array.from({ length: count }, (_, i) => {
      const start = addMonthsIso(eventMonth, i + 1 - count);
      const end = addDaysIso(addMonthsIso(start, 1), -1);
      const month = start.slice(0, 7);
      return {
        key: month,
        label: start === eventMonth
          ? `${Number(eventDate.slice(8))} ${MONTHS[Number(month.slice(5)) - 1]}`
          : month.endsWith('-01') ? month.slice(0, 4) : MONTHS[Number(month.slice(5)) - 1],
        dots: [['01', '08'], ['09', '15'], ['16', '23'], ['24', end.slice(8)]].map(([a, b]) => dotOf(`${month}-${a}`, `${month}-${b}`)),
      };
    }),
  };
}

/** The time left in months of the calendar, for when a number of days says little. Empty under a month. */
export function calendarSpan(fromIso: string, toIso: string): string {
  if (toIso <= fromIso) return '';
  let months = monthsBetween(fromIso, toIso);
  if (addMonthsIso(fromIso, months) > toIso) months -= 1;
  if (months < 1) return '';
  const days = diffDaysIso(addMonthsIso(fromIso, months), toIso);
  const years = Math.floor(months / 12);
  const parts = [
    years && plural(years, 'ano', 'anos'),
    months % 12 && plural(months % 12, 'mês', 'meses'),
    !years && days && plural(days, 'dia', 'dias'),
  ].filter(Boolean);
  return parts.join(' e ');
}

export function describeRunUp(run: RunUp): string {
  const dots = run.groups.flatMap((g) => g.dots);
  const late = dots.reduce((sum, d) => sum + d.late, 0);
  const open = dots.reduce((sum, d) => sum + d.marks.filter((m) => !m.done).length, 0) - late;
  const unit = run.unit === 'week' ? 'Cada ponto é uma semana até o dia.' : 'Cada ponto é um dia até o evento.';
  const said = [late && plural(late, 'prazo atrasado', 'prazos atrasados'), open && (late ? `${open} pela frente` : plural(open, 'prazo pela frente', 'prazos pela frente'))].filter(Boolean);
  return `${unit} ${said.length ? `${said.join(' e ')}.` : 'Nenhum prazo aberto.'}`;
}
