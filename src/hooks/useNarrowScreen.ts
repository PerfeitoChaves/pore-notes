import { useSyncExternalStore } from 'react';

const QUERY = '(max-width: 760px)';

function onChange(changed: () => void): () => void {
  const media = window.matchMedia(QUERY);
  media.addEventListener('change', changed);
  return () => media.removeEventListener('change', changed);
}

/** Whether what sits beside the page on a wide screen has no room there. The width is the one of `calendar.css`. */
export const useNarrowScreen = () => useSyncExternalStore(onChange, () => window.matchMedia(QUERY).matches);
