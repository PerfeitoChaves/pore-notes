import { useEffect } from 'react';
import { openBackLayer } from '../lib/backNavigation';

/**
 * Counts this component as an open layer while `active`, so Android's back
 * closes it (with Escape) before the app or the system does anything else.
 * For layers App cannot see in its own state: context menus, the lightbox.
 */
export function useBackLayer(active: boolean): void {
  useEffect(() => (active ? openBackLayer() : undefined), [active]);
}
