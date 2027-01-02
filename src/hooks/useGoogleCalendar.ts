import { useEffect, useMemo, useRef } from 'react';
import { parseCalendarData } from '../lib/calendar';
import { getMirror } from '../lib/calendarMirror';
import {
  getGoogleCalendarLink,
  onGoogleCalendarLink,
  readGoogleCalendars,
  restoreGoogleCalendar,
} from '../lib/googleCalendar';
import { canReadGoogle } from '../lib/googleService';
import { getNotePageType } from '../lib/pageTypes';
import type { Note } from '../types/note';

const EVERY_MS = 10 * 60_000;
/** Who comes back to the app may have just changed something at Google. */
const ON_RETURN_MS = 2 * 60_000;

/** The calendars at Google that some page follows, in one text: it only changes when they do. */
function followedIn(notes: Note[], unlockedIds: Set<string>): string {
  const ids = notes
    .filter((n) => !n.trashedAt && getNotePageType(n) === 'calendar' && !(n.lock && !unlockedIds.has(n.id)) && n.content.includes('"google"'))
    .flatMap((n) => parseCalendarData(n.content).calendars.flatMap((c) => c.google ?? []));
  return [...new Set(ids)].sort().join('\n');
}

/**
 * Keeps the Google calendars of every page up to date while the app is open.
 * `onExpired`: Google wants the person to say yes again, and until then nothing new comes.
 */
export function useGoogleCalendar(notes: Note[], unlockedIds: Set<string>, onExpired: () => void): void {
  const followed = useMemo(() => followedIn(notes, unlockedIds), [notes, unlockedIds]);

  useEffect(() => {
    void restoreGoogleCalendar();
  }, []);

  const tell = useRef(onExpired);
  tell.current = onExpired;
  useEffect(() => {
    let was = Boolean(getGoogleCalendarLink()?.expired);
    return onGoogleCalendarLink(() => {
      const is = Boolean(getGoogleCalendarLink()?.expired);
      if (is && !was) tell.current();
      was = is;
    });
  }, []);

  const reading = useRef(false);
  const failedAt = useRef(0);
  useEffect(() => {
    if (!followed || !canReadGoogle()) return;
    const ids = followed.split('\n');
    const read = async (every: number) => {
      const link = getGoogleCalendarLink();
      if (!link || link.expired || reading.current || document.visibilityState === 'hidden') return;
      const isNew = ids.some((id) => !getMirror().has(id) && !link.missing?.includes(id));
      if (Date.now() - failedAt.current < every || (!isNew && Date.now() - (link.readAt ?? 0) < every)) return;
      reading.current = true;
      try {
        await readGoogleCalendars(ids, { lettingGo: true });
      } catch {
        // The calendar page says why, and it is tried again.
        failedAt.current = Date.now();
      } finally {
        reading.current = false;
      }
    };
    const onReturn = () => void read(ON_RETURN_MS);
    void restoreGoogleCalendar().then(() => read(EVERY_MS));
    // Connected just now: what the page already follows comes at once.
    const offLink = onGoogleCalendarLink(() => void read(EVERY_MS));
    const timer = window.setInterval(() => void read(EVERY_MS), 60_000);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      offLink();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [followed]);
}
