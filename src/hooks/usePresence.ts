import { useEffect, useRef, useState } from 'react';
import { readMotionMs } from '../lib/motion';

const BASE_FAST_MS = 200;

/**
 * Scales a hard-coded exit duration by the user's motion setting, so the
 * element unmounts when its CSS exit transition actually ends (shorter on
 * "snappy", immediately on "minimal" or with reduced motion).
 */
function scaledExitMs(ms: number): number {
  return Math.round(ms * (readMotionMs('--dur-fast', BASE_FAST_MS) / BASE_FAST_MS));
}

/**
 * Tracks mount + enter/exit stages for interruptible HyperOS-style transitions.
 */
export function usePresence(
  open: boolean,
  exitMs = 210,
): { mounted: boolean; stage: 'enter' | 'exit' } {
  const [mounted, setMounted] = useState(open);
  const [stage, setStage] = useState<'enter' | 'exit'>(open ? 'enter' : 'exit');
  const exitTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (open) {
      setMounted(true);
      setStage('exit');
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = window.requestAnimationFrame(() => {
          setStage('enter');
          rafRef.current = null;
        });
      });
    } else if (mounted) {
      setStage('exit');
      exitTimerRef.current = window.setTimeout(() => {
        setMounted(false);
        exitTimerRef.current = null;
      }, scaledExitMs(exitMs));
    }

    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [open, exitMs, mounted]);

  return { mounted, stage };
}

/**
 * Lighter presence for small menus/popovers that already animate in with a
 * CSS keyframe: they mount instantly and, when closed, stay mounted for a short
 * exit animation (`data-closing`) before unmounting.
 *
 * Usage: `const menu = useExitPresence(open);` then render when
 * `menu.mounted` and put `data-closing={menu.closing || undefined}` on it.
 */
export function useExitPresence(
  open: boolean,
  exitMs = 120,
): { mounted: boolean; closing: boolean } {
  const { shown, closing } = useExitPresenceKey(open ? true : null, exitMs);
  return { mounted: shown !== null, closing };
}

/**
 * Same as `useExitPresence`, for menus driven by a key such as
 * `openMenu: 'add' | 'more' | null`. `shown` keeps the last key while its
 * menu plays the exit animation; switching straight from one menu to another
 * swaps them without an exit.
 */
export function useExitPresenceKey<T>(
  current: T | null,
  exitMs = 120,
): { shown: T | null; closing: boolean } {
  const [last, setLast] = useState<T | null>(current);
  const [closingState, setClosingState] = useState<T | null>(null);

  // Derived during render (React's "store previous value" pattern) so the
  // closing menu stays in the DOM without unmounting for even one frame.
  let closingKey = closingState;
  if (current !== last) {
    const next = current === null && last !== null && scaledExitMs(exitMs) > 0 ? last : null;
    setLast(current);
    setClosingState(next);
    closingKey = next;
  }

  useEffect(() => {
    if (closingKey === null) return;
    const timer = window.setTimeout(() => setClosingState(null), scaledExitMs(exitMs));
    return () => window.clearTimeout(timer);
  }, [closingKey, exitMs]);

  return {
    shown: current ?? closingKey,
    closing: current === null && closingKey !== null,
  };
}

/**
 * Preserves the last non-null value while a modal or toast runs its exit animation.
 */
export function useLatestValue<T>(value: T | null): T | null {
  const ref = useRef<T | null>(value);
  if (value !== null) {
    ref.current = value;
  }
  return value ?? ref.current;
}
