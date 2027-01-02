/** The connection with the person's Google calendar. What comes from there stays on this device (`calendarMirror`). */
import { setMirror, type Mirror } from './calendarMirror';
import { logDiagnostic } from './diagnostics';
import type { SignInOptions } from './driveSync';
import { itemsFromGoogle, type GoogleCalendarInfo, type GoogleEvent } from './googleEvents';
import { googleService, type GoogleLink } from './googleService';

export interface GoogleCalendarLink extends GoogleLink {
  /** When it was last read, whole. */
  readAt?: number;
  /** Calendars that a page follows and this account does not have. */
  missing?: string[];
}

const google = googleService<GoogleCalendarLink>({
  service: 'calendar',
  storageKey: 'pore.googleCalendar.v1',
  api: 'https://www.googleapis.com/calendar/v3',
  name: 'o Google Agenda',
  switchedOnAs: 'calendar-json.googleapis.com',
});

export const getGoogleCalendarLink = google.getLink;
export const onGoogleCalendarLink = google.onLink;

/* ───────────────────────── what was read, kept on this device ───────────────────────── */

async function inStore<T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open('pore-google-calendar', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('kv');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('kv', mode);
      const request = act(tx.objectStore('kv'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

let kept: Mirror = new Map();

async function keep(next: Mirror): Promise<void> {
  kept = next;
  setMirror(next);
  try {
    await inStore('readwrite', (store) => store.put(next, 'mirror'));
  } catch (err) {
    // It is read again the next time the app opens.
    logDiagnostic('warn', 'sync', `A agenda do Google não ficou guardada: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** What was read the last time, so that the calendar is there without internet too. */
export async function restoreGoogleCalendar(): Promise<void> {
  if (!google.getLink() || kept.size) return;
  const stored: unknown = await inStore('readonly', (store) => store.get('mirror')).catch(() => null);
  if (stored instanceof Map && google.getLink() && !kept.size) setMirror((kept = stored as Mirror));
}

/* ───────────────────────── in and out ───────────────────────── */

export const connectGoogleCalendar = (opts?: SignInOptions) => google.connect(opts);

/** Out of this device, with what was read. */
export async function disconnectGoogleCalendar(): Promise<void> {
  const leaving = google.disconnect();
  await keep(new Map());
  await leaving;
}

/* ───────────────────────── reading ───────────────────────── */

async function askAll<T>(path: string, params: Record<string, string>): Promise<T[] | null> {
  const all: T[] = [];
  let pageToken = '';
  do {
    const page = await google.ask<{ items?: T[]; nextPageToken?: string }>(path, pageToken ? { ...params, pageToken } : params);
    if (!page) return null;
    all.push(...(page.items ?? []));
    pageToken = page.nextPageToken ?? '';
  } while (pageToken);
  return all;
}

export interface GoogleCalendarChoice extends GoogleCalendarInfo {
  /** Worth bringing: it is what the person already sees at Google. */
  suggested: boolean;
}

interface CalendarEntry {
  id: string;
  summary?: string;
  summaryOverride?: string;
  backgroundColor?: string;
  primary?: boolean;
  selected?: boolean;
}

/** The pore. has the holidays of Brazil already, and twice they only get in the way. */
const isHolidays = (id: string) => id.includes('#holiday@');

export function listGoogleCalendars(): Promise<GoogleCalendarChoice[]> {
  return google.told(async () => {
    const entries = await askAll<CalendarEntry>('users/me/calendarList', {
      minAccessRole: 'reader',
      maxResults: '250',
      fields: 'nextPageToken,items(id,summary,summaryOverride,backgroundColor,primary,selected)',
    });
    return (entries ?? [])
      .map(({ id, summary, summaryOverride, backgroundColor, primary, selected }) => ({
        id,
        name: summaryOverride || summary || id,
        color: /^#[0-9a-f]{6}$/i.test(backgroundColor ?? '') ? (backgroundColor as string) : '#039be5',
        suggested: Boolean(primary || selected) && !isHolidays(id),
        primary: Boolean(primary),
      }))
      .sort((a, b) => Number(b.primary) - Number(a.primary) || Number(b.suggested) - Number(a.suggested) || a.name.localeCompare(b.name, 'pt-BR'));
  });
}

const EVENT_FIELDS = [
  'id', 'status', 'summary', 'description', 'location', 'start', 'end', 'recurrence', 'recurringEventId', 'originalStartTime',
  'htmlLink', 'hangoutLink', 'conferenceData/entryPoints(entryPointType,uri)', 'eventType', 'attendees(self,responseStatus)',
].join(',');

const eventsOf = (id: string) => askAll<GoogleEvent>(`calendars/${encodeURIComponent(id)}/events`, {
  // What repeats comes once, with its rule, and not a hundred times.
  singleEvents: 'false',
  timeMin: new Date(new Date().getFullYear() - 1, 0, 1).toISOString(),
  maxResults: '2500',
  // Of who was invited, only the person's own answer.
  maxAttendees: '1',
  fields: `nextPageToken,items(${EVENT_FIELDS})`,
});

/** Reads these calendars again. `lettingGo`: they are all that the pages follow, and the others can go. */
export function readGoogleCalendars(ids: string[], { lettingGo = false } = {}): Promise<void> {
  return google.told(async () => {
    const answers = await Promise.all(ids.map(async (id) => [id, await eventsOf(id)] as const));
    // Disconnected while it was being read.
    const link = google.getLink();
    if (!link) return;
    const next = new Map(lettingGo ? [] : kept);
    for (const [id, events] of answers) {
      if (events) next.set(id, itemsFromGoogle(events, id));
      else next.delete(id);
    }
    const missing = new Set(lettingGo ? [] : link.missing);
    for (const [id, events] of answers) missing[events ? 'delete' : 'add'](id);
    await keep(next);
    google.saveLink({ email: link.email, readAt: Date.now(), missing: [...missing] });
  });
}
