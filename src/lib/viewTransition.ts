import { flushSync } from 'react-dom';
import { motionMode, springTiming, springsOn } from './motion/runtime';

interface ViewTransitionLike {
  ready: Promise<void>;
  finished: Promise<void>;
}

type DocumentWithTransition = Document & {
  startViewTransition?: (cb: () => void) => ViewTransitionLike;
};

let themeTransitionSeq = 0;

/**
 * Switches the theme through the browser's View Transition.
 *
 * - Fluida / Rápida, from a click: the new colours spread out of the button
 *   in a circle that grows on a spring until it covers the screen.
 * - Calma, or from the keyboard: a short crossfade.
 * - Nenhuma, reduced motion, or no View Transitions: at once.
 */
export function runThemeTransition(
  toggleTheme: () => void,
  origin?: { x: number; y: number },
): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    toggleTheme();
    return;
  }

  const doc = document as DocumentWithTransition;
  if (motionMode() === 'off' || typeof doc.startViewTransition !== 'function') {
    toggleTheme();
    return;
  }

  const root = document.documentElement;
  const seq = ++themeTransitionSeq;
  const reveal = Boolean(origin) && springsOn();
  if (reveal) root.classList.add('vt-reveal');
  else root.classList.remove('vt-reveal');

  try {
    const transition = doc.startViewTransition(() => {
      flushSync(() => {
        toggleTheme();
      });
    });

    if (reveal && origin) {
      const { x, y } = origin;
      // Aim past the farthest corner, so the screen is covered while the
      // spring is still moving rather than during its slow last stretch.
      const radius =
        Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)) * 1.12;
      void transition.ready
        .then(() => {
          const timing = springTiming('reveal');
          root.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${Math.ceil(radius)}px at ${x}px ${y}px)`,
              ],
            },
            { ...timing, pseudoElement: '::view-transition-new(root)' },
          );
        })
        .catch(() => {
          // A skipped transition still switched the theme.
        });
    } else {
      void transition.ready.catch(() => {
        // A cancelled transition still switched the theme.
      });
    }

    void transition.finished
      .catch(() => undefined)
      .then(() => {
        if (themeTransitionSeq === seq) {
          root.classList.remove('vt-reveal');
        }
      });
  } catch {
    if (themeTransitionSeq === seq) {
      root.classList.remove('vt-reveal');
    }
    toggleTheme();
  }
}
