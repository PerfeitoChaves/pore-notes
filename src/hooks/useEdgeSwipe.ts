import { useEffect, useRef } from 'react';
import { drawerDragStarts } from '../lib/backNavigation';
import { springTiming, springsOn } from '../lib/motion/runtime';

interface UseEdgeSwipeOptions {
  enabled: boolean;
  /**
   * Whether a swipe from the left edge pulls the closed drawer out. Off in
   * the Android app, where that edge is the system back gesture. Dragging an
   * open drawer shut works either way.
   */
  openFromEdge: boolean;
  sidebarOpen: boolean;
  onOpenSidebar: () => void;
  onCloseSidebar: () => void;
}

/** Travel, in px, before the gesture commits to an axis. */
const AXIS_LOCK = 8;
/** How far past fully open the drawer can be pulled, at most. */
const OVERDRAG = 56;
/** Seconds of momentum added when deciding where a flick lands. */
const PROJECTION = 0.2;

/** Rubber band: the further it is pulled, the harder it resists. */
function rubberBand(distance: number, dimension: number): number {
  return (1 - 1 / ((distance * 0.55) / dimension + 1)) * dimension;
}

/**
 * Touches that belong to something else: typing fields, sliders, and
 * anything that scrolls sideways itself.
 */
function ownsHorizontalTouch(target: EventTarget | null): boolean {
  let el = target instanceof Element ? target : null;
  if (
    el?.closest(
      'input, textarea, select, [contenteditable="true"], [data-no-drawer-swipe], [role="dialog"], [aria-modal="true"], .ctx-menu, canvas',
    )
  ) {
    return true;
  }
  while (el && el !== document.body) {
    if (el instanceof HTMLElement && el.scrollWidth > el.clientWidth + 1) {
      const overflow = getComputedStyle(el).overflowX;
      if (overflow === 'auto' || overflow === 'scroll') return true;
    }
    el = el.parentElement;
  }
  return false;
}

function translateXOf(el: HTMLElement): number {
  const transform = getComputedStyle(el).transform;
  if (!transform || transform === 'none' || typeof DOMMatrixReadOnly === 'undefined') return 0;
  return new DOMMatrixReadOnly(transform).m41;
}

interface Gesture {
  startX: number;
  startY: number;
  /** Drawer position when the finger landed (0 = open, -width = closed). */
  base: number;
  width: number;
  axis: 'x' | 'none' | null;
  x: number;
  samples: { x: number; t: number }[];
  panel: HTMLElement;
  backdrop: HTMLElement | null;
  wasOpen: boolean;
}

/**
 * Phones (< 768px): the notes drawer follows the finger. Swipe in from the
 * left edge to pull it out (not in the Android app, see `openFromEdge`), or
 * drag it (or the dimmed page) back to close.
 * On release it lands where the flick was heading, on a spring that starts
 * at the finger's speed. Vertical scrolling is left alone.
 */
export function useEdgeSwipe({
  enabled,
  openFromEdge,
  sidebarOpen,
  onOpenSidebar,
  onCloseSidebar,
}: UseEdgeSwipeOptions): void {
  // Read through a ref so an App re-render mid-drag does not reset the gesture.
  const latest = useRef({ openFromEdge, sidebarOpen, onOpenSidebar, onCloseSidebar });
  latest.current = { openFromEdge, sidebarOpen, onOpenSidebar, onCloseSidebar };

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    let gesture: Gesture | null = null;

    const place = (g: Gesture, x: number) => {
      g.x = x;
      g.panel.style.transform = `translateX(${x}px)`;
      if (g.backdrop) {
        g.backdrop.style.opacity = String(Math.min(1, Math.max(0, (x + g.width) / g.width)));
      }
    };

    const takeOver = (g: Gesture) => {
      // Freeze wherever any settle animation had got to, then drive it by hand.
      for (const animation of g.panel.getAnimations()) animation.cancel();
      g.panel.style.transition = 'none';
      // A closed drawer has no shadow; give it one while it is out.
      g.panel.style.boxShadow = 'var(--shadow-elevated)';
      if (g.backdrop) {
        for (const animation of g.backdrop.getAnimations()) animation.cancel();
        g.backdrop.style.transition = 'none';
        g.backdrop.style.visibility = 'visible';
      }
      place(g, g.base);
    };

    const handBack = (g: Gesture) => {
      g.panel.style.transition = '';
      g.panel.style.boxShadow = '';
      if (g.backdrop) {
        g.backdrop.style.transition = '';
        g.backdrop.style.visibility = '';
      }
    };

    const speed = (g: Gesture): number => {
      const last = g.samples[g.samples.length - 1];
      const before = g.samples.slice(0, -1);
      // The last 90 ms, or further back when the finger was only heard of once in them.
      const first = before.find((s) => last.t - s.t <= 90) ?? before[before.length - 1];
      const dt = last.t - first.t;
      return dt > 0 ? ((last.x - first.x) / dt) * 1000 : 0;
    };

    const settle = (g: Gesture) => {
      const velocity = speed(g);
      const open = g.x + velocity * PROJECTION > -g.width / 2;
      const target = open ? 0 : -g.width;
      const fromOpacity = Math.min(1, Math.max(0, (g.x + g.width) / g.width));
      const animated = springsOn();
      let landing: Animation | null = null;

      if (animated) {
        const span = target - g.x;
        const timing = springTiming('move', Math.abs(span) > 1 ? velocity / span : 0);
        landing = g.panel.animate(
          [{ transform: `translateX(${g.x}px)` }, { transform: `translateX(${target}px)` }],
          timing,
        );
        g.backdrop?.animate([{ opacity: fromOpacity }, { opacity: open ? 1 : 0 }], {
          duration: Math.min(timing.duration, 360),
          easing: 'cubic-bezier(0.2, 0, 0, 1)',
        });
      }

      // The spring now draws the drawer; the class React is about to set
      // holds the same resting place, so clearing the inline values is safe.
      g.panel.style.transform = '';
      if (g.backdrop) g.backdrop.style.opacity = '';

      if (open !== g.wasOpen) {
        if (open) latest.current.onOpenSidebar();
        else latest.current.onCloseSidebar();
      }

      if (landing) {
        landing.finished.then(
          () => handBack(g),
          () => undefined,
        );
      } else {
        window.requestAnimationFrame(() => handBack(g));
      }
    };

    const onMove = (e: TouchEvent) => {
      const g = gesture;
      if (!g || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const dx = touch.clientX - g.startX;
      const dy = touch.clientY - g.startY;

      if (g.axis === null) {
        if (Math.abs(dx) < AXIS_LOCK && Math.abs(dy) < AXIS_LOCK) return;
        const horizontal = Math.abs(dx) > Math.abs(dy) * 1.2;
        const towardsUseful = g.wasOpen || dx > 0;
        g.axis = horizontal && towardsUseful ? 'x' : 'none';
        if (g.axis === 'none') {
          window.removeEventListener('touchmove', onMove);
          gesture = null;
          return;
        }
        takeOver(g);
      }

      e.preventDefault();
      let x = g.base + dx;
      if (x > 0) x = rubberBand(x, OVERDRAG);
      if (x < -g.width) x = -g.width;
      place(g, x);
      g.samples.push({ x: touch.clientX, t: e.timeStamp });
      if (g.samples.length > 8) g.samples.shift();
    };

    const onStart = (e: TouchEvent) => {
      if (window.innerWidth >= 768 || e.touches.length !== 1) return;
      const panel = document.querySelector<HTMLElement>('.sidebar');
      if (!panel) return;
      const width = panel.offsetWidth;
      if (width <= 0) return;
      const touch = e.touches[0];
      const wasOpen = latest.current.sidebarOpen;
      if (!drawerDragStarts(wasOpen, touch.clientX, latest.current.openFromEdge)) return;
      if (ownsHorizontalTouch(e.target)) return;
      const base = Math.min(0, Math.max(-width, translateXOf(panel)));
      gesture = {
        startX: touch.clientX,
        startY: touch.clientY,
        base,
        width,
        axis: null,
        x: base,
        samples: [{ x: touch.clientX, t: e.timeStamp }],
        panel,
        backdrop: document.querySelector<HTMLElement>('.sidebar-backdrop'),
        wasOpen,
      };
      // Non-passive only while a drawer gesture is possible, so ordinary
      // scrolling never waits on this listener.
      window.addEventListener('touchmove', onMove, { passive: false });
    };

    const onEnd = () => {
      window.removeEventListener('touchmove', onMove);
      const g = gesture;
      gesture = null;
      if (g?.axis === 'x') settle(g);
    };

    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchend', onEnd, { passive: true });
    window.addEventListener('touchcancel', onEnd, { passive: true });

    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
      window.removeEventListener('touchmove', onMove);
      if (gesture?.axis === 'x') settle(gesture);
      gesture = null;
    };
  }, [enabled]);
}
