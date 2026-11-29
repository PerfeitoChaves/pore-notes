/**
 * Small helpers that keep layout-heavy UI transitions smooth.
 *
 * Toggling the sidebar re-renders most of the app (sidebar tree, editor,
 * toolbars). If that render runs synchronously, the first frames of the CSS
 * width transition are dropped and the panel visibly "hitches". To avoid that
 * we flip the sidebar's class on the DOM right away (so the browser starts the
 * CSS transition on the very next frame) and let React catch up inside a
 * low-priority transition, which renders in small slices between frames.
 * React later commits the same class name, so the DOM stays consistent.
 */
export function primeSidebarOpenState(open: boolean): void {
  if (typeof document === 'undefined') return;
  const aside = document.querySelector<HTMLElement>('aside.sidebar');
  if (!aside) return;
  aside.classList.toggle('sidebar--closed', !open);
  aside.setAttribute('aria-hidden', open ? 'false' : 'true');
}

/**
 * Reads a duration token (e.g. `--dur-fast`) from the root element, in ms, so
 * JS timers follow the user's motion setting (normal / snappy / minimal) and
 * the system "reduce motion" preference instead of hard-coded numbers.
 */
export function readMotionMs(token: string, fallback: number): number {
  if (typeof window === 'undefined') return fallback;
  if (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return 0;
  }
  const raw = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) return fallback;
  return raw.endsWith('ms') ? value : raw.endsWith('s') ? value * 1000 : value;
}
