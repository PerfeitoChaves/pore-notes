/** Brazilian national holidays and widely observed dates, computed per year (no network). */

export interface Holiday {
  date: string;
  name: string;
  /** national = feriado nacional; optional = ponto facultativo; observance = data comemorativa. */
  kind: 'national' | 'optional' | 'observance';
}

function iso(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function shift(y: number, m: number, d: number, days: number): string {
  const dt = new Date(y, m - 1, d + days);
  return iso(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
}

/** Easter Sunday (Gregorian), anonymous algorithm. */
export function easterSunday(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { month, day };
}

/** nth weekday (0 = domingo) of a month. */
function nthWeekday(year: number, month: number, weekday: number, n: number): string {
  const first = new Date(year, month - 1, 1).getDay();
  const day = 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
  return iso(year, month, day);
}

const cache = new Map<number, Holiday[]>();

export function brazilHolidays(year: number): Holiday[] {
  const hit = cache.get(year);
  if (hit) return hit;
  const { month: em, day: ed } = easterSunday(year);
  const list: Holiday[] = [
    { date: iso(year, 1, 1), name: 'Confraternização Universal', kind: 'national' },
    { date: shift(year, em, ed, -48), name: 'Carnaval', kind: 'optional' },
    { date: shift(year, em, ed, -47), name: 'Carnaval', kind: 'optional' },
    { date: shift(year, em, ed, -46), name: 'Quarta-feira de Cinzas', kind: 'optional' },
    { date: shift(year, em, ed, -2), name: 'Sexta-feira Santa', kind: 'national' },
    { date: iso(year, em, ed), name: 'Páscoa', kind: 'observance' },
    { date: iso(year, 4, 21), name: 'Tiradentes', kind: 'national' },
    { date: iso(year, 5, 1), name: 'Dia do Trabalho', kind: 'national' },
    { date: nthWeekday(year, 5, 0, 2), name: 'Dia das Mães', kind: 'observance' },
    { date: iso(year, 6, 12), name: 'Dia dos Namorados', kind: 'observance' },
    { date: shift(year, em, ed, 60), name: 'Corpus Christi', kind: 'optional' },
    { date: nthWeekday(year, 8, 0, 2), name: 'Dia dos Pais', kind: 'observance' },
    { date: iso(year, 9, 7), name: 'Independência do Brasil', kind: 'national' },
    { date: iso(year, 10, 12), name: 'Nossa Senhora Aparecida', kind: 'national' },
    { date: iso(year, 10, 15), name: 'Dia do Professor', kind: 'observance' },
    { date: iso(year, 10, 28), name: 'Dia do Servidor Público', kind: 'optional' },
    { date: iso(year, 11, 2), name: 'Finados', kind: 'national' },
    { date: iso(year, 11, 15), name: 'Proclamação da República', kind: 'national' },
    { date: iso(year, 12, 24), name: 'Véspera de Natal', kind: 'optional' },
    { date: iso(year, 12, 25), name: 'Natal', kind: 'national' },
    { date: iso(year, 12, 31), name: 'Véspera de Ano-Novo', kind: 'optional' },
  ];
  // National holiday since 2024 (Lei 14.759/2023).
  if (year >= 2024) list.push({ date: iso(year, 11, 20), name: 'Dia da Consciência Negra', kind: 'national' });
  list.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  cache.set(year, list);
  return list;
}

export function holidaysBetween(from: string, to: string): Holiday[] {
  const out: Holiday[] = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
    for (const h of brazilHolidays(y)) if (h.date >= from && h.date <= to) out.push(h);
  }
  return out;
}

export const HOLIDAY_SOURCE_ID = 'holiday:br';
