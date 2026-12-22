import { useEffect, useRef, useState } from 'react';
import { springsOn } from '../lib/motion/runtime';

/** On phones dialogs are sheets with the whole screen to fall through, so they stay a little longer. */
const SHEET_EXIT_MS = 340;

/**
 * Tracks mount + enter/exit stages for interruptible HyperOS-style transitions.
 */
export function usePresence(
  open: boolean,
  exitMs = 210,
): { mounted: boolean; stage: 'enter' | 'exit' } {
  const [mounted, setMounted] = useState(open);
  // Always start from the hidden stage, also when mounted already open (a
  // lazily loaded dialog, a toast rendered on demand), so the entrance plays.
  const [stage, setStage] = useState<'enter' | 'exit'>('exit');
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
      }, springsOn() && window.innerWidth < 768 ? Math.max(exitMs, SHEET_EXIT_MS) : exitMs);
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
 * Preserves the last non-null value while a modal or toast runs its exit animation.
 */
export function useLatestValue<T>(value: T | null): T | null {
  const ref = useRef<T | null>(value);
  if (value !== null) {
    ref.current = value;
  }
  return value ?? ref.current;
}
