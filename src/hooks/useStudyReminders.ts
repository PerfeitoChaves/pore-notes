import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ensureNativeNotificationPermission,
  isNativeAndroid,
  setNativeReminderGroup,
} from '../lib/poreNative';
import {
  STUDY_REMINDER_ITEM_ID,
  STUDY_UPDATED_EVENT,
  collectWorkspaceStudyCards,
  getLocalIsoDate,
  getStudyReminderPrefs,
  planStudyReminders,
  studyReminderText,
  type StudyReviewCard,
} from '../lib/studySystem';
import type { Note } from '../types/note';

/** Day (YYYY-MM-DD) the desktop/web reminder last ran, shared by every tab. */
const FIRED_KEY = 'pore.study.reminderFired.v1';
const TICK_MS = 60_000;
const PLAN_DEBOUNCE_MS = 1_200;

/** Deck holding the most due reviews, so tapping the reminder lands on them. */
function deckWithMostDue(cards: StudyReviewCard[], at: number): string | null {
  const counts = new Map<string, number>();
  for (const c of cards) {
    if (c.source !== 'deck' || !c.srs || c.srs.dueAt > at) continue;
    counts.set(c.noteId, (counts.get(c.noteId) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [id, n] of counts) {
    if (n > bestCount) {
      best = id;
      bestCount = n;
    }
  }
  return best;
}

/**
 * Daily "time to review" reminder at the hour chosen in the flashcards page.
 * Android: scheduled with AlarmManager, so it shows even with the app closed.
 * Desktop/web: shown once a day while the app is open (notification or in-app message).
 */
export function useStudyReminders(
  notes: Note[],
  unlockedIds: Set<string>,
  enabled: boolean,
  onOpen: (deckNoteId: string | null) => void,
  onInAppNotice: (message: string) => void,
) {
  const latest = useRef({ notes, unlockedIds, onOpen, onInAppNotice });
  latest.current = { notes, unlockedIds, onOpen, onInAppNotice };
  const [planTick, setPlanTick] = useState(0);
  const bumpPlan = useCallback(() => setPlanTick((n) => n + 1), []);
  const askedPermissionRef = useRef(false);

  // Replan whenever progress, notes or the reminder setting change.
  useEffect(() => {
    const onStudy = () => bumpPlan();
    window.addEventListener(STUDY_UPDATED_EVENT, onStudy);
    return () => window.removeEventListener(STUDY_UPDATED_EVENT, onStudy);
  }, [bumpPlan]);

  // Android: hand the next reminders to AlarmManager.
  useEffect(() => {
    if (!enabled || !isNativeAndroid()) return;
    const timer = window.setTimeout(() => {
      const now = Date.now();
      const cards = collectWorkspaceStudyCards(notes, unlockedIds);
      const plan = planStudyReminders(cards, getStudyReminderPrefs(), now);
      if (plan.length > 0 && !askedPermissionRef.current) {
        askedPermissionRef.current = true;
        void ensureNativeNotificationPermission();
      }
      void setNativeReminderGroup(
        'study',
        plan.map((p) => {
          const { title, body } = studyReminderText(p.reviews);
          return {
            id: p.id,
            triggerAtMs: p.at,
            title,
            body,
            noteId: deckWithMostDue(cards, p.at) ?? STUDY_REMINDER_ITEM_ID,
            itemId: STUDY_REMINDER_ITEM_ID,
            date: p.dateIso,
          };
        }),
      );
    }, PLAN_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [enabled, notes, unlockedIds, planTick]);

  // Desktop/web: once a day, after the chosen hour, while the app is open.
  useEffect(() => {
    if (!enabled || isNativeAndroid()) return;

    const show = (reviews: number, deckId: string | null) => {
      const { title, body } = studyReminderText(reviews);
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          const n = new Notification(title, {
            body,
            tag: 'pore-study-reminder',
            icon: new URL('icon-192.png', document.baseURI).href,
          });
          n.onclick = () => {
            window.focus();
            latest.current.onOpen(deckId);
            n.close();
          };
          return;
        } catch {
          /* some platforms only allow notifications from a service worker */
        }
      }
      latest.current.onInAppNotice(`${title}: ${body}`);
    };

    const check = () => {
      const prefs = getStudyReminderPrefs();
      if (!prefs.enabled) return;
      const now = Date.now();
      const slot = new Date(now);
      slot.setHours(prefs.hour, 0, 0, 0);
      if (now < slot.getTime()) return;
      const today = getLocalIsoDate(now);
      try {
        if (localStorage.getItem(FIRED_KEY) === today) return;
        localStorage.setItem(FIRED_KEY, today);
      } catch {
        return;
      }
      const cards = collectWorkspaceStudyCards(latest.current.notes, latest.current.unlockedIds);
      const reviews = cards.filter((c) => c.srs && c.srs.dueAt <= now).length;
      if (reviews > 0) show(reviews, deckWithMostDue(cards, now));
    };

    const first = window.setTimeout(check, 4_000);
    const id = window.setInterval(check, TICK_MS);
    const onVisible = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled]);
}
