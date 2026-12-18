import { useEffect, useLayoutEffect, useRef } from 'react';
import { openBackLayer } from '../lib/backNavigation';

/**
 * Counts this component as an open layer while `active`, so Android's back
 * calls `close` (the newest layer first) before the app or the system does
 * anything else. For layers App cannot see in its own state: menus, the
 * lightbox, editors inside pages.
 */
export function useBackLayer(active: boolean, close: () => void): void {
  // Back always runs the latest close, without re-registering the layer.
  const closeRef = useRef(close);
  useLayoutEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => (active ? openBackLayer(() => closeRef.current()) : undefined), [active]);
}
