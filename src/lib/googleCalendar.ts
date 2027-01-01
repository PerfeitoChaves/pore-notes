/**
 * The connection with the person's Google calendar: a permission of its own, apart from the Drive's, and
 * only to read. What comes from there stays on this device (`calendarMirror`), and each device connects.
 */
import { setMirror, type Mirror } from './calendarMirror';
import { logDiagnostic } from './diagnostics';
import { GoogleOffError, switchOnAt, type GoogleRefusal } from './driveShared';
import {
  askGoogleOnPc,
  backendFetch,
  canUseBackendOrigin,
  isAndroidDriveRuntime,
  PoreGoogleAuth,
  refusedOnAndroid,
  type SignInOptions,
} from './driveSync';
import { itemsFromGoogle, type GoogleCalendarInfo, type GoogleEvent } from './googleEvents';

const service = 'calendar';
const API = 'https://www.googleapis.com/calendar/v3';

/* ───────────────────────── how it stands ───────────────────────── */

export interface GoogleCalendarLink {
  email?: string;
  /** When it was last read, whole. */
  readAt?: number;
  /** Why it could not be read the last time. */
  problem?: string;
  /** Google wants the person to say yes again: nothing else comes until then. */
  expired?: boolean;
  /** Calendars that a page follows and this account does not have. */
  missing?: string[];
}

const LINK_KEY = 'pore.googleCalendar.v1';

function storedLink(): GoogleCalendarLink | null {
  try {
    const raw = JSON.parse(localStorage.getItem(LINK_KEY) ?? 'null') as unknown;
    return raw && typeof raw === 'object' ? (raw as GoogleCalendarLink) : null;
  } catch {
    return null;
  }
}

let link = storedLink();
const watchers = new Set<() => void>();

/** Null while this device is not connected. */
export const getGoogleCalendarLink = () => link;

export function onGoogleCalendarLink(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}

function saveLink(next: GoogleCalendarLink | null): void {
  link = next;
  if (next) localStorage.setItem(LINK_KEY, JSON.stringify(next));
  else localStorage.removeItem(LINK_KEY);
  for (const watcher of watchers) watcher();
}

/** In a browser with no app around it there is nowhere safe to keep the key. */
export const canReadGoogleCalendar = () => isAndroidDriveRuntime() || canUseBackendOrigin();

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
  if (!link || kept.size) return;
  const stored: unknown = await inStore('readonly', (store) => store.get('mirror')).catch(() => null);
  if (stored instanceof Map && link && !kept.size) setMirror((kept = stored as Mirror));
}

/* ───────────────────────── the key ───────────────────────── */

/** Google wants the person to say yes again. */
class ExpiredError extends Error {}

interface KeyAnswer {
  ok?: boolean;
  accessToken?: string;
  expiresAt?: number;
  needsAuth?: boolean;
  error?: string;
}

let key: { token: string; until: number } | null = null;
let asking: Promise<string> | null = null;

async function askForKey(forceRefresh: boolean): Promise<string> {
  const answer = isAndroidDriveRuntime()
    ? await PoreGoogleAuth.getToken({ service, forceRefresh })
    : await backendFetch('/__pore_google/token', { method: 'POST', body: JSON.stringify({ service, forceRefresh }) })
      .then((res) => res.json() as Promise<KeyAnswer>);
  if (answer.ok && answer.accessToken) {
    key = { token: answer.accessToken, until: answer.expiresAt ?? Date.now() + 50 * 60_000 };
    return key.token;
  }
  key = null;
  if (answer.needsAuth) throw new ExpiredError('O Google pede para você conectar a agenda de novo.');
  throw new Error(answer.error || 'O Google não respondeu.');
}

async function takeKey(forceRefresh: boolean): Promise<string> {
  if (!forceRefresh && key && key.until > Date.now() + 60_000) return key.token;
  asking ??= askForKey(forceRefresh).finally(() => {
    asking = null;
  });
  return asking;
}

/** Null when the account does not have it. */
async function ask<T>(path: string, params: Record<string, string>): Promise<T | null> {
  for (const forceRefresh of [false, true]) {
    const token = await takeKey(forceRefresh);
    const res = await fetch(`${API}/${path}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${token}` } })
      .catch(() => {
        throw new Error('Sem internet para falar com o Google.');
      });
    if (res.ok) return (await res.json()) as T;
    if (res.status === 404) return null;
    if (res.status === 403) {
      const { error } = (await res.json().catch(() => ({}))) as { error?: GoogleRefusal };
      const off = switchOnAt(error);
      if (off !== null) throw new GoogleOffError('o Google Agenda', 'calendar-json.googleapis.com', off);
    }
    if (res.status !== 401) throw new Error(`O Google respondeu com erro ${res.status}. Tente daqui a pouco.`);
  }
  throw new ExpiredError('O Google pede para você conectar a agenda de novo.');
}

async function askAll<T>(path: string, params: Record<string, string>): Promise<T[] | null> {
  const all: T[] = [];
  let pageToken = '';
  do {
    const page = await ask<{ items?: T[]; nextPageToken?: string }>(path, pageToken ? { ...params, pageToken } : params);
    if (!page) return null;
    all.push(...(page.items ?? []));
    pageToken = page.nextPageToken ?? '';
  } while (pageToken);
  return all;
}

/* ───────────────────────── in and out ───────────────────────── */

export async function connectGoogleCalendar(opts: SignInOptions = {}): Promise<void> {
  const { chooseAccount = false } = opts;
  const { accountEmail } = isAndroidDriveRuntime()
    ? await PoreGoogleAuth.connect({ service, chooseAccount }).catch(refusedOnAndroid)
    : await askGoogleOnPc({ ...opts, service });
  key = null;
  saveLink({ email: accountEmail ?? undefined });
}

/** Out of this device, with what was read. At Google and in the other devices nothing changes. */
export async function disconnectGoogleCalendar(): Promise<void> {
  key = null;
  saveLink(null);
  await keep(new Map());
  if (!canReadGoogleCalendar()) return;
  try {
    if (isAndroidDriveRuntime()) await PoreGoogleAuth.disconnect({ service });
    else await backendFetch('/__pore_google/disconnect', { method: 'POST', body: JSON.stringify({ service }), timeoutMs: 2500 });
  } catch (err) {
    logDiagnostic('warn', 'sync', `Agenda do Google ao desconectar: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/* ───────────────────────── reading ───────────────────────── */

/** Keeps how it went, for the screen to tell. */
async function told<T>(reading: () => Promise<T>): Promise<T> {
  try {
    return await reading();
  } catch (err) {
    const problem = err instanceof Error ? err.message : String(err);
    if (link) saveLink({ ...link, problem, expired: err instanceof ExpiredError });
    throw err;
  }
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
  return told(async () => {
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
  return told(async () => {
    const answers = await Promise.all(ids.map(async (id) => [id, await eventsOf(id)] as const));
    // Disconnected while it was being read.
    if (!link) return;
    const next = new Map(lettingGo ? [] : kept);
    for (const [id, events] of answers) {
      if (events) next.set(id, itemsFromGoogle(events, id));
      else next.delete(id);
    }
    const missing = new Set(lettingGo ? [] : link.missing);
    for (const [id, events] of answers) missing[events ? 'delete' : 'add'](id);
    await keep(next);
    saveLink({ email: link.email, readAt: Date.now(), missing: [...missing] });
  });
}
