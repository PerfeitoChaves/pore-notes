/**
 * iCalendar (.ics, RFC 5545) import and export for the calendar page.
 * Covers what Google Agenda, Proton Calendar, Outlook and Apple Calendar exchange in practice:
 * timed and all-day events, RRULE (daily/weekly/monthly/yearly), EXDATE, moved/cancelled
 * occurrences (RECURRENCE-ID), VALARM reminders, LOCATION, DESCRIPTION and URL.
 */
import { downloadBlob } from './mediaStore';
import {
  addDays,
  ALL_DAY_REMINDER_HOUR,
  buildOverride,
  hhmmOf,
  makeIcsItemId,
  minutesOf,
  parseIso,
  resolveOccurrence,
  toIso,
  weekday,
  type CalendarData,
  type CalItem,
  type OccurrenceOverride,
  type RepeatRule,
} from './calendar';

const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/* ───────────────────────────── Export ───────────────────────────── */

export function escapeText(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

/** Folds a content line at 75 octets (UTF-8 safe). */
function fold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = '';
  let size = 0;
  for (const ch of line) {
    const len = new TextEncoder().encode(ch).length;
    if (size + len > (parts.length ? 74 : 75)) {
      parts.push(current);
      current = '';
      size = 0;
    }
    current += ch;
    size += len;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

function localZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

const compactDate = (iso: string) => iso.replace(/-/g, '');
const compactTime = (hhmm: string) => `${hhmm.replace(':', '')}00`;

export function utcStamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function nthOfMonth(iso: string): number {
  const d = parseIso(iso);
  const n = Math.ceil(d.getDate() / 7);
  const last = d.getDate() + 7 > new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return last && n >= 4 ? -1 : n;
}

function rruleOf(item: CalItem, tz: string): string | null {
  const rule = item.repeat;
  if (!rule) return null;
  const parts = [`FREQ=${rule.freq.toUpperCase()}`];
  if (rule.interval > 1) parts.push(`INTERVAL=${rule.interval}`);
  if (rule.freq === 'weekly') {
    const days = rule.byWeekday?.length ? rule.byWeekday : [weekday(item.date)];
    parts.push(`BYDAY=${days.map((d) => DAY_CODES[d]).join(',')}`);
  }
  if (rule.freq === 'monthly') {
    if (rule.monthlyBy === 'weekday') parts.push(`BYDAY=${nthOfMonth(item.date)}${DAY_CODES[weekday(item.date)]}`);
    else parts.push(`BYMONTHDAY=${parseIso(item.date).getDate()}`);
  }
  if (rule.count) parts.push(`COUNT=${rule.count}`);
  else if (rule.until) {
    if (item.allDay) parts.push(`UNTIL=${compactDate(rule.until)}`);
    else {
      // UNTIL must be UTC when DTSTART has a TZID: last second of that local day.
      const end = parseIso(rule.until);
      end.setHours(23, 59, 59, 0);
      parts.push(`UNTIL=${utcStamp(end.getTime())}`);
    }
  }
  void tz;
  return `RRULE:${parts.join(';')}`;
}

function alarmLines(item: CalItem): string[] {
  const out: string[] = [];
  for (const minutes of item.reminders ?? []) {
    // All-day reminders fire at 09:00, relative to the day's 00:00 start.
    const offset = item.allDay ? ALL_DAY_REMINDER_HOUR * 60 - minutes : -minutes;
    const abs = Math.abs(offset);
    const dur = `${abs >= 1440 && abs % 1440 === 0 ? `P${abs / 1440}D` : `PT${abs}M`}`;
    out.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escapeText(item.title || 'Lembrete')}`, `TRIGGER:${offset < 0 ? '-' : ''}${dur}`, 'END:VALARM');
  }
  return out;
}

function timeLines(prefix: 'DTSTART' | 'DTEND' | 'RECURRENCE-ID', date: string, time: string | undefined, allDay: boolean, tz: string): string {
  return allDay || !time ? `${prefix};VALUE=DATE:${compactDate(date)}` : `${prefix};TZID=${tz}:${compactDate(date)}T${compactTime(time)}`;
}

function eventLines(item: CalItem, tz: string, stamp: string, recurrenceId?: { date: string; series: CalItem }): string[] {
  const lines = ['BEGIN:VEVENT', `UID:${item.uid ?? `${item.id}@pore`}`, `DTSTAMP:${stamp}`];
  if (recurrenceId) lines.push(timeLines('RECURRENCE-ID', recurrenceId.date, recurrenceId.series.start, recurrenceId.series.allDay, tz));
  lines.push(timeLines('DTSTART', item.date, item.start, item.allDay, tz));
  if (item.allDay) lines.push(`DTEND;VALUE=DATE:${compactDate(addDays(item.endDate ?? item.date, 1))}`);
  else if (item.end) {
    const nextDay = !item.endDate && item.start && item.end < item.start;
    const last = nextDay ? addDays(item.date, 1) : (item.endDate ?? item.date);
    lines.push(timeLines('DTEND', last, item.end, false, tz));
  }
  lines.push(`SUMMARY:${escapeText(item.title || 'Sem título')}`);
  if (!recurrenceId) {
    const rrule = rruleOf(item, tz);
    if (rrule) lines.push(rrule);
    for (const ex of item.exdates ?? []) lines.push(timeLines('EXDATE' as 'DTSTART', ex, item.start, item.allDay, tz).replace(/^DTSTART/, 'EXDATE'));
  }
  if (item.location) lines.push(`LOCATION:${escapeText([item.location, item.locationAddress].filter(Boolean).join(', '))}`);
  if (item.geo) lines.push(`GEO:${item.geo.lat};${item.geo.lon}`);
  if (item.notes) lines.push(`DESCRIPTION:${escapeText(item.notes)}`);
  if (item.link) lines.push(`URL:${item.link}`);
  if (item.kind === 'task') {
    lines.push('X-PORE-KIND:TASK');
    if (item.done) lines.push('X-PORE-DONE:TRUE');
  }
  if (item.color) lines.push(`X-PORE-COLOR:${item.color}`);
  lines.push(...alarmLines(item), 'END:VEVENT');
  return lines;
}

/** One .ics document with the native items of the given calendars (all when omitted). */
export function exportIcs(data: CalendarData, calendarIds?: string[], name = 'pore.'): string {
  const tz = localZone();
  const stamp = utcStamp(Date.now());
  const wanted = calendarIds ? new Set(calendarIds) : null;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//pore.//Calendario//PT-BR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(name)}`,
    `X-WR-TIMEZONE:${tz}`,
  ];
  for (const item of data.items) {
    if (wanted && !wanted.has(item.calendarId)) continue;
    lines.push(...eventLines(item, tz, stamp));
    for (const seriesDate of Object.keys(item.overrides ?? {})) {
      const view = resolveOccurrence(item, seriesDate);
      lines.push(...eventLines({ ...view, uid: item.uid ?? `${item.id}@pore`, repeat: undefined }, tz, stamp, { date: seriesDate, series: item }));
    }
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/* ───────────────────────────── Import ───────────────────────────── */

interface Prop {
  name: string;
  params: Record<string, string>;
  value: string;
}

interface Component {
  type: string;
  props: Prop[];
  children: Component[];
}

function unescapeText(value: string): string {
  return value.replace(/\\([\\;,nN])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));
}

function parseLine(line: string): Prop | null {
  // name *(";" param) ":" value — params may hold quoted strings with ':' or ';'.
  let i = 0;
  let inQuote = false;
  let colon = -1;
  for (; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuote = !inQuote;
    else if (ch === ':' && !inQuote) {
      colon = i;
      break;
    }
  }
  if (colon < 0) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const segments: string[] = [];
  let buf = '';
  inQuote = false;
  for (const ch of head) {
    if (ch === '"') inQuote = !inQuote;
    if (ch === ';' && !inQuote) {
      segments.push(buf);
      buf = '';
    } else buf += ch;
  }
  segments.push(buf);
  const [name, ...rest] = segments;
  const params: Record<string, string> = {};
  for (const p of rest) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name: name.toUpperCase(), params, value };
}

function parseComponents(text: string): Component {
  const lines = text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
  const root: Component = { type: 'ROOT', props: [], children: [] };
  const stack: Component[] = [root];
  for (const raw of lines) {
    if (!raw.trim()) continue;
    const prop = parseLine(raw);
    if (!prop) continue;
    if (prop.name === 'BEGIN') {
      const comp: Component = { type: prop.value.trim().toUpperCase(), props: [], children: [] };
      stack[stack.length - 1].children.push(comp);
      stack.push(comp);
    } else if (prop.name === 'END') {
      if (stack.length > 1) stack.pop();
    } else stack[stack.length - 1].props.push(prop);
  }
  return root;
}

const get = (c: Component, name: string) => c.props.find((p) => p.name === name);

/** Converts a wall-clock time in an IANA zone to a local Date. */
function zonedToLocal(y: number, mo: number, d: number, h: number, mi: number, tz: string): Date {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
    const offsetAt = (ms: number) => {
      const parts = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
      const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute));
      return asUtc - ms;
    };
    let ms = guess - offsetAt(guess);
    ms = guess - offsetAt(ms);
    return new Date(ms);
  } catch {
    return new Date(y, mo - 1, d, h, mi);
  }
}

interface WhenValue {
  date: string;
  time?: string;
  allDay: boolean;
}

function parseWhen(prop: Prop | undefined, fallbackTz?: string): WhenValue | null {
  if (!prop) return null;
  const v = prop.value.trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v);
  if (!m) return null;
  const [, y, mo, d, h, mi, , z] = m;
  if (prop.params.VALUE === 'DATE' || h === undefined) return { date: `${y}-${mo}-${d}`, allDay: true };
  let local: Date;
  if (z) local = new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi));
  else if (prop.params.TZID || fallbackTz) local = zonedToLocal(+y, +mo, +d, +h, +mi, prop.params.TZID ?? (fallbackTz as string));
  else local = new Date(+y, +mo - 1, +d, +h, +mi);
  return { date: toIso(local), time: hhmmOf(local.getHours() * 60 + local.getMinutes()), allDay: false };
}

function parseDuration(value: string): number {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim());
  if (!m) return 0;
  const [, sign, w, d, h, mi] = m;
  const total = (+(w ?? 0) * 7 + +(d ?? 0)) * 1440 + +(h ?? 0) * 60 + +(mi ?? 0);
  return sign === '-' ? -total : total;
}

function parseRrule(value: string, startDate: string, tz?: string): RepeatRule | undefined {
  const parts = Object.fromEntries(
    value.split(';').map((p) => {
      const [k, v] = p.split('=');
      return [k.toUpperCase(), v ?? ''];
    }),
  );
  const FREQS: Record<string, RepeatRule['freq']> = { DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly', YEARLY: 'yearly' };
  const freq = FREQS[(parts.FREQ ?? '').toUpperCase()];
  if (!freq) return undefined;
  const rule: RepeatRule = { freq, interval: Math.max(1, Math.min(999, Number(parts.INTERVAL) || 1)) };
  const byDay = (parts.BYDAY ?? '').split(',').filter(Boolean);
  if (freq === 'weekly' && byDay.length) {
    const days = byDay.map((code) => DAY_CODES.indexOf(code.slice(-2))).filter((d) => d >= 0);
    if (days.length) rule.byWeekday = [...new Set(days)].sort();
  }
  if (freq === 'monthly' && (byDay.some((c) => /^[+-]?\d/.test(c)) || parts.BYSETPOS)) rule.monthlyBy = 'weekday';
  else if (freq === 'monthly') rule.monthlyBy = 'monthday';
  if (parts.COUNT) rule.count = Math.max(1, Math.min(5000, Number(parts.COUNT) || 1));
  else if (parts.UNTIL) {
    const until = parseWhen({ name: 'UNTIL', params: {}, value: parts.UNTIL }, tz);
    if (until && until.date >= startDate) rule.until = until.date;
  }
  return rule;
}

function parseReminders(event: Component, allDay: boolean): number[] | undefined {
  const out: number[] = [];
  for (const alarm of event.children.filter((c) => c.type === 'VALARM')) {
    const trigger = get(alarm, 'TRIGGER');
    if (!trigger || trigger.params.VALUE === 'DATE-TIME' || trigger.params.RELATED === 'END') continue;
    const offset = parseDuration(trigger.value);
    const minutes = allDay ? ALL_DAY_REMINDER_HOUR * 60 - offset : -offset;
    if (minutes >= 0 && minutes <= 40_320) out.push(Math.round(minutes));
  }
  return out.length ? [...new Set(out)].sort((a, b) => a - b).slice(0, 8) : undefined;
}

export interface IcsImport {
  name?: string;
  items: CalItem[];
  /** Events skipped because they could not be read. */
  skipped: number;
}

/** Reads an .ics document into calendar items for `calendarId`. */
export function parseIcs(text: string, calendarId: string): IcsImport {
  const root = parseComponents(text);
  const cal = root.children.find((c) => c.type === 'VCALENDAR') ?? root;
  const name = get(cal, 'X-WR-CALNAME')?.value;
  const calTz = get(cal, 'X-WR-TIMEZONE')?.value;
  const events = cal.children.filter((c) => c.type === 'VEVENT');
  const masters = new Map<string, CalItem>();
  const exceptions: { uid: string; recurrence: WhenValue; event: Component }[] = [];
  const singles: CalItem[] = [];
  let skipped = 0;
  const now = Date.now();

  const toItem = (event: Component): CalItem | null => {
    const start = parseWhen(get(event, 'DTSTART'), calTz);
    if (!start) return null;
    const endProp = get(event, 'DTEND');
    let end = parseWhen(endProp, calTz);
    if (!end) {
      const dur = get(event, 'DURATION');
      if (dur && !start.allDay && start.time) {
        const total = minutesOf(start.time) + parseDuration(dur.value);
        end = { date: addDays(start.date, Math.floor(total / 1440)), time: hhmmOf(((total % 1440) + 1440) % 1440), allDay: false };
      } else if (dur && start.allDay) {
        end = { date: addDays(start.date, Math.max(1, Math.round(parseDuration(dur.value) / 1440))), allDay: true };
      }
    }
    const uid = get(event, 'UID')?.value.trim();
    const item: CalItem = {
      id: makeIcsItemId(),
      kind: get(event, 'X-PORE-KIND')?.value.trim().toUpperCase() === 'TASK' ? 'task' : 'event',
      title: unescapeText(get(event, 'SUMMARY')?.value ?? '').trim().slice(0, 300),
      calendarId,
      date: start.date,
      allDay: start.allDay,
      createdAt: now,
      updatedAt: now,
    };
    if (uid) item.uid = uid.slice(0, 500);
    if (start.allDay) {
      // DTEND is exclusive for all-day events.
      const last = end ? addDays(end.date, -1) : start.date;
      if (last > start.date) item.endDate = last;
    } else {
      item.start = start.time;
      if (end?.time) {
        const nextDay = end.date === addDays(start.date, 1) && end.time < (start.time as string);
        if (nextDay || (end.date === start.date && end.time > (start.time as string))) item.end = end.time;
        else if (end.date > start.date) item.end = '23:59';
      }
      if (!item.end) item.end = hhmmOf(Math.min(1439, minutesOf(start.time as string) + 60));
    }
    const location = get(event, 'LOCATION')?.value;
    if (location?.trim()) item.location = unescapeText(location).trim().slice(0, 300);
    const geo = get(event, 'GEO')?.value.split(';').map(Number);
    if (item.location && geo && geo.length === 2 && geo.every(Number.isFinite)) item.geo = { lat: geo[0], lon: geo[1] };
    const notes = get(event, 'DESCRIPTION')?.value;
    if (notes?.trim()) item.notes = unescapeText(notes).trim().slice(0, 20_000);
    const url = get(event, 'URL')?.value.trim();
    if (url && /^https?:\/\//i.test(url)) item.link = url.slice(0, 2000);
    const color = get(event, 'X-PORE-COLOR')?.value.trim();
    if (color && /^#[0-9a-f]{6}$/i.test(color)) item.color = color;
    if (get(event, 'X-PORE-DONE')?.value.trim().toUpperCase() === 'TRUE') item.done = true;
    const reminders = parseReminders(event, item.allDay);
    if (reminders) item.reminders = reminders;
    return item;
  };

  for (const event of events) {
    try {
      const recurrence = parseWhen(get(event, 'RECURRENCE-ID'), calTz);
      const uid = get(event, 'UID')?.value.trim() ?? '';
      if (recurrence) {
        exceptions.push({ uid, recurrence, event });
        continue;
      }
      if (get(event, 'STATUS')?.value.trim().toUpperCase() === 'CANCELLED') continue;
      const item = toItem(event);
      if (!item) {
        skipped += 1;
        continue;
      }
      const rrule = get(event, 'RRULE');
      if (rrule) {
        const rule = parseRrule(rrule.value, item.date, calTz);
        if (rule) item.repeat = rule;
      }
      if (item.repeat) {
        const exdates = event.props
          .filter((p) => p.name === 'EXDATE')
          .flatMap((p) => p.value.split(',').map((v) => parseWhen({ ...p, value: v }, calTz)?.date))
          .filter((d): d is string => Boolean(d));
        if (exdates.length) item.exdates = [...new Set(exdates)].sort();
        if (uid) masters.set(uid, item);
        else singles.push(item);
      } else singles.push(item);
    } catch {
      skipped += 1;
    }
  }

  // Moved / edited / cancelled occurrences of a series.
  for (const { uid, recurrence, event } of exceptions) {
    const master = masters.get(uid);
    if (!master) {
      const item = toItem(event);
      if (item && get(event, 'STATUS')?.value.trim().toUpperCase() !== 'CANCELLED') {
        // Several of these can share the series' UID; each needs its own to survive a refresh.
        item.uid = `${uid.slice(0, 480)}#${recurrence.date}`;
        singles.push(item);
      }
      continue;
    }
    const seriesDate = recurrence.date;
    if (get(event, 'STATUS')?.value.trim().toUpperCase() === 'CANCELLED') {
      master.exdates = [...new Set([...(master.exdates ?? []), seriesDate])].sort();
      continue;
    }
    const edited = toItem(event);
    if (!edited) continue;
    const ov: OccurrenceOverride = buildOverride(master, seriesDate, { ...edited, repeat: master.repeat });
    if (Object.keys(ov).length) master.overrides = { ...(master.overrides ?? {}), [seriesDate]: ov };
  }

  return { name: name ? unescapeText(name).trim().slice(0, 80) : undefined, items: [...masters.values(), ...singles], skipped };
}

/** Replaces items with the same UID in a calendar and adds the new ones. */
export function mergeImported(existing: CalItem[], incoming: CalItem[], calendarId: string): { items: CalItem[]; added: number; updated: number } {
  const byUid = new Map(incoming.filter((i) => i.uid).map((i) => [i.uid as string, i]));
  let updated = 0;
  const kept = existing.map((item) => {
    if (item.calendarId !== calendarId || !item.uid || !byUid.has(item.uid)) return item;
    const next = byUid.get(item.uid) as CalItem;
    byUid.delete(item.uid);
    updated += 1;
    // Keep local check marks (doneDates) of tasks.
    return { ...next, id: item.id, doneDates: item.doneDates ?? next.doneDates, done: item.done ?? next.done, createdAt: item.createdAt };
  });
  const fresh = incoming.filter((i) => !i.uid || byUid.has(i.uid));
  return { items: [...kept, ...fresh], added: fresh.length, updated };
}

export function downloadText(filename: string, text: string, type = 'text/calendar;charset=utf-8') {
  void downloadBlob(new Blob([text], { type }), filename);
}

export function slugForFile(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase() || 'calendario'
  );
}

