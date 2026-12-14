import { flushSync } from 'react-dom';

interface ViewTransitionLike {
  ready: Promise<void>;
}

type DocumentWithTransition = Document & {
  startViewTransition?: (cb: () => void) => ViewTransitionLike;
};

/**
 * Switches the theme with a short crossfade (the browser's own View
 * Transition), or at once when motion is reduced, turned off in settings, or
 * unsupported. `origin` is accepted for callers that pass where the click was.
 */
export function runThemeTransition(
  toggleTheme: () => void,
  _origin?: { x: number; y: number },
): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    toggleTheme();
    return;
  }

  const prefersReduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const motionOff = document.documentElement.dataset.motion === 'minimal';

  const doc = document as DocumentWithTransition;
  if (prefersReduced || motionOff || typeof doc.startViewTransition !== 'function') {
    toggleTheme();
    return;
  }

  try {
    const transition = doc.startViewTransition(() => {
      flushSync(() => {
        toggleTheme();
      });
    });
    void transition.ready.catch(() => {
      // A cancelled transition still switched the theme.
    });
  } catch {
    toggleTheme();
  }
}
