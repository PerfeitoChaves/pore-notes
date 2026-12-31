import { useEffect, type RefObject } from 'react';

/**
 * A finger has no hover: what it chose by a tap stays chosen after it is lifted, until it taps
 * somewhere else.
 */
export function useTapOutside(ref: RefObject<HTMLElement | null>, active: boolean, onOutside: () => void) {
  useEffect(() => {
    if (!active) return;
    const tapped = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' && !ref.current?.contains(e.target as Node)) onOutside();
    };
    document.addEventListener('pointerdown', tapped, true);
    return () => document.removeEventListener('pointerdown', tapped, true);
  }, [ref, active, onOutside]);
}
