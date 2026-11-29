import { flushSync } from 'react-dom';

interface ViewTransitionLike {
  ready: Promise<void>;
}

type DocumentWithTransition = Document & {
  startViewTransition?: (cb: () => void) => ViewTransitionLike;
};

/**
 * Triggers a circular reveal View Transition when switching themes (HyperOS-style),
 * falling back cleanly when unsupported or when reduced motion is preferred.
 */
export function runThemeTransition(
  toggleTheme: () => void,
  origin?: { x: number; y: number },
): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    toggleTheme();
    return;
  }

  const prefersReduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const doc = document as DocumentWithTransition;
  if (prefersReduced || typeof doc.startViewTransition !== 'function') {
    toggleTheme();
    return;
  }

  const x = origin?.x ?? Math.round(window.innerWidth * 0.85);
  const y = origin?.y ?? 24;
  const maxRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y),
  );

  try {
    const transition = doc.startViewTransition(() => {
      flushSync(() => {
        toggleTheme();
      });
    });

    void transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${Math.ceil(maxRadius)}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 420,
            easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
            pseudoElement: '::view-transition-new(root)',
          },
        );
      })
      .catch(() => {
        // Ignore cancelled transitions
      });
  } catch {
    toggleTheme();
  }
}
