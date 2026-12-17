import { useBackLayer } from '../hooks/useBackLayer';

/**
 * Registers a back layer for as long as it is mounted. Render it inside a popup or form
 * whose visibility depends on where it sits in the tree (a tab, a mode, one item of a
 * list), so Android's back closes it only while it is on screen.
 */
export function BackLayer({ onBack }: { onBack: () => void }) {
  useBackLayer(true, onBack);
  return null;
}
