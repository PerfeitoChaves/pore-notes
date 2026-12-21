import { useEffect, useRef, useState } from 'react';
import { getTodayIso } from '../lib/pageTypes';

/**
 * Today's date (YYYY-MM-DD) that re-renders when the day changes — checked every
 * minute and whenever the app comes back to the foreground, so views and widgets
 * computed from "today" don't keep showing yesterday after midnight.
 */
export function useTodayIso(): string {
  const [today, setToday] = useState(getTodayIso);

  useEffect(() => {
    const check = () => {
      const next = getTodayIso();
      setToday((prev) => (prev === next ? prev : next));
    };
    const timer = window.setInterval(check, 60_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
    };
  }, []);

  return today;
}

/**
 * When the day rolls over, a date picker that was showing "today" moves to the new
 * today (one showing another day is left alone).
 */
export function useFollowToday(
  todayIso: string,
  selectedDate: string,
  setSelectedDate: (iso: string) => void,
): void {
  const prevTodayRef = useRef(todayIso);
  useEffect(() => {
    const prev = prevTodayRef.current;
    prevTodayRef.current = todayIso;
    if (prev !== todayIso && selectedDate === prev) setSelectedDate(todayIso);
  }, [todayIso, selectedDate, setSelectedDate]);
}
