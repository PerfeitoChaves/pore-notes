import { useEffect, useRef } from 'react';
import { dueReminders, type DueReminder } from '../lib/calendar';
import type { Note } from '../types/note';

const FIRED_KEY = 'pore.calendar.fired.v1';
const LAST_CHECK_KEY = 'pore.calendar.lastCheck.v1';
const TICK_MS = 20_000;
/** Reminders missed while the app was closed are still shown if they are this recent. */
const GRACE_MS = 15 * 60_000;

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

function readLastCheck(now: number): number {
  const stored = Number(localStorage.getItem(LAST_CHECK_KEY));
  return Number.isFinite(stored) && stored > now - GRACE_MS && stored <= now ? stored : now - GRACE_MS;
}

/**
 * Shows calendar reminders: a system notification when allowed, otherwise an in-app message.
 * Works while any pore. tab is open; one tab per browser fires each reminder.
 */
export function useCalendarReminders(
  notes: Note[],
  unlockedIds: Set<string>,
  onOpen: (noteId: string, itemId: string, date: string) => void,
  onInAppNotice: (message: string) => void,
) {
  const latest = useRef({ notes, unlockedIds, onOpen, onInAppNotice });
  latest.current = { notes, unlockedIds, onOpen, onInAppNotice };

  useEffect(() => {
    const show = (r: DueReminder) => {
      const { onOpen: open, onInAppNotice: notice } = latest.current;
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          const n = new Notification(r.title, { body: r.body, tag: r.key, icon: new URL('icon-192.png', document.baseURI).href });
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
      for (const r of due) {
        if (fired[r.key]) continue;
        fired[r.key] = now;
        show(r);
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
