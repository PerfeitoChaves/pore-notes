/**
 * The day drawn as dots on Meu Dia: one group per hour, one dot per quarter
 * hour. Pure functions, so the layout can be tested without a browser.
 */

export interface DayBlock {
  key: string;
  title: string;
  /** HH:MM */
  start: string;
  /** HH:MM; half an hour is assumed when missing. */
  end?: string;
  color?: string;
}

export interface DayDot {
  /** Minutes since midnight at the start of this quarter hour. */
  minute: number;
  past: boolean;
  now: boolean;
  block?: DayBlock;
}

export interface DayHour {
  hour: number;
  dots: DayDot[];
}

const SLOT = 15;
const ASSUMED_LENGTH = 30;
/** Nights are left out of the drawing unless something happens in them. */
const FIRST_HOUR = 6;

export function minutesOf(time: string | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(time ?? '');
  if (!m) return null;
  const total = Number(m[1]) * 60 + Number(m[2]);
  return total < 24 * 60 ? total : null;
}

export function formatClock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

function rangeOf(block: DayBlock): { from: number; to: number } | null {
  const from = minutesOf(block.start);
  if (from === null) return null;
  const end = minutesOf(block.end);
  // An end before the start is on the next day: the block runs to midnight here.
  if (end !== null && end < from) return { from, to: 24 * 60 };
  return { from, to: end !== null && end > from ? end : Math.min(from + ASSUMED_LENGTH, 24 * 60) };
}

export function buildDayField(blocks: readonly DayBlock[], nowMinutes: number): DayHour[] {
  const ranges = blocks.flatMap((block) => {
    const range = rangeOf(block);
    return range ? [{ block, ...range }] : [];
  });
  const first = Math.min(
    FIRST_HOUR,
    Math.floor(nowMinutes / 60),
    ...ranges.map((r) => Math.floor(r.from / 60)),
  );
  return Array.from({ length: 24 - first }, (_, i) => {
    const hour = first + i;
    return {
      hour,
      dots: Array.from({ length: 60 / SLOT }, (_unused, q) => {
        const minute = hour * 60 + q * SLOT;
        return {
          minute,
          past: minute + SLOT <= nowMinutes,
          now: nowMinutes >= minute && nowMinutes < minute + SLOT,
          block: ranges.find((r) => r.from < minute + SLOT && r.to > minute)?.block,
        };
      }),
    };
  });
}

/** One plain sentence on where the day stands: what is on now, or what comes next. */
export function describeDay(blocks: readonly DayBlock[], nowMinutes: number): string {
  const ranges = blocks
    .flatMap((block) => {
      const range = rangeOf(block);
      return range ? [{ block, ...range }] : [];
    })
    .sort((a, b) => a.from - b.from);
  if (ranges.length === 0) return 'Nada com hora marcada hoje.';
  const nameOf = (block: DayBlock) => block.title.trim() || 'Sem título';
  const current = ranges.find((r) => r.from <= nowMinutes && r.to > nowMinutes);
  if (current) {
    const until = minutesOf(current.block.end) ?? current.to % (24 * 60);
    return `Agora: ${nameOf(current.block)}, até ${formatClock(until)}.`;
  }
  const next = ranges.find((r) => r.from > nowMinutes);
  if (next) return `A seguir: ${nameOf(next.block)}, às ${formatClock(next.from)}.`;
  return 'Nada mais com hora marcada hoje.';
}
