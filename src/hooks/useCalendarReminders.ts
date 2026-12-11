import { useEffect, useRef } from 'react';
import { dueReminders, parseCalendarData, type DueReminder } from '../lib/calendar';
import { getNotePageType } from '../lib/pageTypes';
import {
  ensureNativeNotificationPermission,
  isNativeAndroid,
  setNativeReminderGroup,
  showNativeReminderNotification,
} from '../lib/poreNative';
import type { Note } from '../types/note';

const FIRED_KEY = 'pore.calendar.fired.v1';
/** Reminder keys handed to Android's AlarmManager: the native side posts those. */
const NATIVE_SCHEDULED_KEY = 'pore.calendar.nativeScheduled.v1';
const LAST_CHECK_KEY = 'pore.calendar.lastCheck.v1';
const TICK_MS = 20_000;
/** Reminders missed while the app was closed are still shown if they are this recent. */
const GRACE_MS = 15 * 60_000;
const SCHEDULE_HORIZON_MS = 7 * 86_400_000;

function readFired(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(FIRED_KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as Record<string, number>) : {};
  } catch {
    return {};
  }
}

function writeFired(fired: Record<string, number>) {
  const cutoff = Date.now() - 3 * 86_400_000;
  const kept = Object.fromEntries(Object.entries(fired).filter(([, at]) => at > cutoff));
  try {
    localStorage.setItem(FIRED_KEY, JSON.stringify(kept));
  } catch {
    /* ignore */
  }
}

function readNativeScheduled(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(NATIVE_SCHEDULED_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string') : []);
  } catch {
    return new Set();
  }
}

/**
 * Keeps keys from earlier syncs too: a reminder whose alarm already fired drops out
 * of the next sync, but the JS tick must still know Android posted it.
 */
function rememberNativeScheduled(keys: string[]) {
  const merged = [...new Set([...keys, ...readNativeScheduled()])].slice(0, 400);
  try {
    localStorage.setItem(NATIVE_SCHEDULED_KEY, JSON.stringify(merged));
  } catch {
    /* ignore */
  }
}

function readLastCheck(now: number): number {
  const stored = Number(localStorage.getItem(LAST_CHECK_KEY));
  return Number.isFinite(stored) && stored > now - GRACE_MS && stored <= now ? stored : now - GRACE_MS;
}

/**
 * Shows calendar reminders: native Android notification + AlarmManager schedule on mobile,
 * browser Notification API when allowed on desktop/web, otherwise an in-app message.
 */
export function useCalendarReminders(
  notes: Note[],
  unlockedIds: Set<string>,
  onOpen: (noteId: string, itemId: string, date: string) => void,
  onInAppNotice: (message: string) => void,
) {
  const latest = useRef({ notes, unlockedIds, onOpen, onInAppNotice });
  latest.current = { notes, unlockedIds, onOpen, onInAppNotice };
  const requestedNativePermRef = useRef(false);

  // Sync upcoming 7-day reminders to Android AlarmManager whenever calendar items change
  useEffect(() => {
    if (!isNativeAndroid()) return;
    const hasAnyReminders = notes.some(
      (n) =>
        !n.trashedAt &&
        !n.archived &&
        (!n.lock || unlockedIds.has(n.id)) &&
        getNotePageType(n) === 'calendar' &&
        parseCalendarData(n.content).items.some((it) => Boolean(it.reminders?.length)),
    );
    if (hasAnyReminders && !requestedNativePermRef.current) {
      requestedNativePermRef.current = true;
      void ensureNativeNotificationPermission();
    }

    const timer = window.setTimeout(() => {
      const now = Date.now();
      const upcoming = dueReminders(notes, unlockedIds, now, now + SCHEDULE_HORIZON_MS);
      void setNativeReminderGroup(
        'calendar',
        upcoming.map((r) => ({
          id: r.key,
          triggerAtMs: r.at,
          title: r.title,
          body: r.body,
          noteId: r.noteId,
          itemId: r.itemId,
          date: r.seriesDate,
        })),
      ).then(rememberNativeScheduled);
    }, 900);

    return () => window.clearTimeout(timer);
  }, [notes, unlockedIds]);

  useEffect(() => {
    const show = async (r: DueReminder) => {
      const { onOpen: open, onInAppNotice: notice } = latest.current;
      if (isNativeAndroid()) {
        const sent = await showNativeReminderNotification({
          id: r.key,
          title: r.title,
          body: r.body,
          noteId: r.noteId,
          itemId: r.itemId,
          date: r.seriesDate,
        });
        if (sent) return;
      }
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          const n = new Notification(r.title, {
            body: r.body,
            tag: r.key,
            icon: new URL('icon-192.png', document.baseURI).href,
          });
          n.onclick = () => {
            window.focus();
            open(r.noteId, r.itemId, r.seriesDate);
            n.close();
          };
          return;
        } catch {
          /* some platforms only allow notifications from a service worker */
        }
      }
      notice(`Lembrete: ${r.title}${r.body ? ` — ${r.body}` : ''}`);
    };

    const check = () => {
      const now = Date.now();
      const since = readLastCheck(now);
      localStorage.setItem(LAST_CHECK_KEY, String(now));
      const { notes: n, unlockedIds: u } = latest.current;
      const due = dueReminders(n, u, since, now);
      if (!due.length) return;
      const fired = readFired();
      const nativeScheduled = isNativeAndroid() ? readNativeScheduled() : new Set<string>();
      for (const r of due) {
        if (fired[r.key]) continue;
        fired[r.key] = now;
        // Android already posts alarms it accepted; posting again would ring twice
        // and bring back a notification the user dismissed.
        if (nativeScheduled.has(r.key)) continue;
        void show(r);
      }
      writeFired(fired);
    };

    check();
    const id = window.setInterval(check, TICK_MS);
    const onVisible = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
}
