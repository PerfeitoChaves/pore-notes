/**
 * The person's Google calendars as the calendar page has them, only to read. What Google answers is
 * written as an .ics first, so that repetitions, changed days and time zones are all read in one place,
 * whoever they come from.
 */
import type { CalendarData, CalItem, NativeCalendar } from './calendar';
import { hashText } from './driveShared';
import { escapeText, parseIcs, utcStamp } from './ics';

export interface GoogleWhen {
  /** Of a whole day. */
  date?: string;
  dateTime?: string;
  timeZone?: string;
}

/** An event as Google's API answers it, with what the app asks of it. */
export interface GoogleEvent {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  location?: string;
  start?: GoogleWhen;
  /** The first moment after it: for whole days, the day after the last. */
  end?: GoogleWhen;
  recurrence?: string[];
  /** One day of this series, which was changed or cancelled. */
  recurringEventId?: string;
  originalStartTime?: GoogleWhen;
  htmlLink?: string;
  hangoutLink?: string;
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
  eventType?: string;
  attendees?: { self?: boolean; responseStatus?: string }[];
}

export interface GoogleCalendarInfo {
  id: string;
  name: string;
  color: string;
}

/** An invitation pastes pages of text in here. The rest is a tap away, in the event's page at Google. */
const NOTES_LIMIT = 1000;

/** It came from the network and goes into a link: only a page of Google's calendar will do. */
const isEventPage = (url: string) => /^https:\/\/(www|calendar)\.google\.com\/calendar\//.test(url);

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

const decoded = (text: string) => text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (whole, dec?: string, hex?: string, name?: string) => {
  if (name) return ENTITIES[name.toLowerCase()] ?? whole;
  const code = parseInt(dec ?? hex ?? '', dec ? 10 : 16);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
});

/**
 * Google keeps the text of an event as it was pasted: plain, or with the markup of a page. It is read
 * once from end to end, as a browser does, so what is taken out never joins the rest into a new tag.
 */
function plainText(text: string): string {
  let out = '';
  let link: { url: string; from: number } | null = null;
  for (let at = 0; at < text.length; ) {
    const open = text.indexOf('<', at);
    const close = open < 0 ? -1 : text.indexOf('>', open);
    if (close < 0) {
      out += decoded(text.slice(at));
      break;
    }
    const inside = text.slice(open + 1, close);
    const tag = /^\/?[a-z][^\s/]*/i.exec(inside)?.[0].toLowerCase();
    // A "<" of the text, as in "2 < 3".
    out += decoded(text.slice(at, tag ? open : open + 1));
    at = tag ? close + 1 : open + 1;
    if (tag === 'li') out += '\n• ';
    else if (tag && /^(br|\/(p|div|ul|ol|h\d))$/.test(tag)) out += '\n';
    else if (tag === 'a') {
      const url = /\shref="([^"]*)"/i.exec(inside)?.[1];
      link = url ? { url: decoded(url), from: out.length } : null;
    } else if (tag === '/a' && link) {
      if (!out.includes(link.url, link.from)) out += ` (${link.url})`;
      link = null;
    }
  }
  return out
    .replace(/[ \t\u00a0]+\n/g, '\n')
    .replace(/\n{2,}(?=• )/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const shorten = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text);

function moment(name: string, when: GoogleWhen): string {
  if (when.date) return `${name};VALUE=DATE:${when.date.replace(/-/g, '')}`;
  return `${name}:${utcStamp(Date.parse(when.dateTime ?? ''))}`;
}

const WEEK = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** The weekdays of a rule are those of the zone it was made in, where late on a Monday may be a Tuesday here. */
function ruleHere(rule: string, { dateTime, timeZone }: GoogleWhen): string {
  if (!dateTime || !timeZone || !rule.includes('FREQ=WEEKLY')) return rule;
  const start = new Date(dateTime);
  const there = start.toLocaleDateString('en-US', { weekday: 'short', timeZone }).slice(0, 2).toUpperCase();
  const ahead = start.getDay() - WEEK.indexOf(there) + 7;
  return rule.replace(/BYDAY=([A-Z,]+)/, (_, days: string) =>
    `BYDAY=${days.split(',').map((day) => WEEK[(WEEK.indexOf(day) + ahead) % 7]).join(',')}`);
}

const isDeclined = (event: GoogleEvent) => event.attendees?.some((who) => who.self && who.responseStatus === 'declined') ?? false;

/** Where the person works from that day is not something to go to. */
const isWanted = (event: GoogleEvent) =>
  event.status !== 'cancelled' && event.eventType !== 'workingLocation' && !isDeclined(event) && Boolean(event.start);

function eventLines(event: GoogleEvent, series: ReadonlySet<string>): string[] {
  const ofSeries = event.recurringEventId && series.has(event.recurringEventId) ? event.recurringEventId : null;
  const wanted = isWanted(event);
  if (!wanted && !ofSeries) return [];
  const lines = ['BEGIN:VEVENT', `UID:${ofSeries ?? event.id}`];
  if (ofSeries && event.originalStartTime) lines.push(moment('RECURRENCE-ID', event.originalStartTime));
  if (!wanted) return [...lines, 'STATUS:CANCELLED', 'END:VEVENT'];

  lines.push(moment('DTSTART', event.start!));
  if (event.end) lines.push(moment('DTEND', event.end));
  lines.push(`SUMMARY:${escapeText((event.summary ?? '').replace(/\s+/g, ' '))}`);
  for (const rule of event.recurrence ?? []) if (/^(RRULE|EXDATE)[:;][^\r\n]*$/.test(rule)) lines.push(ruleHere(rule, event.start!));
  if (event.location) lines.push(`LOCATION:${escapeText(event.location.replace(/\s+/g, ' '))}`);
  const notes = event.description && shorten(plainText(event.description), NOTES_LIMIT);
  if (notes) lines.push(`DESCRIPTION:${escapeText(notes)}`);
  const call = event.hangoutLink ?? event.conferenceData?.entryPoints?.find((way) => way.entryPointType === 'video')?.uri;
  if (call) lines.push(`URL:${call.replace(/\s/g, '')}`);
  return [...lines, 'END:VEVENT'];
}

/** What the page calls a calendar of Google's. The same in every page and on every device. */
const calendarIdOf = (googleId: string) => `google-${hashText(googleId)}`;

export function itemsFromGoogle(events: GoogleEvent[], googleId: string): CalItem[] {
  const calendarId = calendarIdOf(googleId);
  const byId = new Map(events.map((event) => [event.id, event]));
  const series = new Set(events.filter((event) => event.recurrence?.length && isWanted(event)).map((event) => event.id));
  const text = ['BEGIN:VCALENDAR', ...events.flatMap((event) => eventLines(event, series)), 'END:VCALENDAR'].join('\r\n');
  return parseIcs(text, calendarId).items.map((item) => {
    // Alone, a day of a series that did not come has the day in its name too.
    const event = byId.get(item.uid ?? '') ?? byId.get((item.uid ?? '').replace(/#[^#]*$/, ''));
    const origin = event?.htmlLink && isEventPage(event.htmlLink) ? { origin: event.htmlLink } : {};
    return { ...item, ...origin, id: `google-${hashText(`${calendarId} ${item.uid}`)}` };
  });
}

/** The page following these calendars of Google's, and no other. */
export function followGoogle(data: CalendarData, chosen: GoogleCalendarInfo[]): CalendarData {
  const wanted = new Set(chosen.map((c) => c.id));
  const followed = new Set(data.calendars.map((c) => c.google));
  const gone = new Set(data.calendars.filter((c) => c.google && !wanted.has(c.google)).map((c) => `native:${c.id}`));
  const fresh = chosen.filter((c) => !followed.has(c.id)).map(({ id, name, color }): NativeCalendar => ({
    id: calendarIdOf(id), name: name.slice(0, 80), color, google: id,
  }));
  return {
    ...data,
    calendars: [...data.calendars.filter((c) => !gone.has(`native:${c.id}`)), ...fresh],
    settings: { ...data.settings, hiddenSources: data.settings.hiddenSources.filter((source) => !gone.has(source)) },
  };
}
