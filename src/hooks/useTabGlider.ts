import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';

interface GliderState {
  left: number;
  width: number;
  ready: boolean;
  animate: boolean;
}

/**
 * Measures the active `.is-active` tab button inside a scrollable tab rail
 * and returns styles for a sliding spring underline indicator.
 */
export function useTabGlider(
  containerRef: RefObject<HTMLElement | null>,
  activeKey: string,
  extraDep?: unknown,
): { ready: boolean; style: CSSProperties } {
  const hasMeasuredRef = useRef(false);
  const [state, setState] = useState<GliderState>({
    left: 0,
    width: 0,
    ready: false,
    animate: false,
  });

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    const measure = () => {
      if (cancelled || !containerRef.current) return;
      const activeEl = containerRef.current.querySelector<HTMLElement>('.is-active');
      if (!activeEl) {
        setState((prev) => (prev.ready ? { ...prev, ready: false } : prev));
        return;
      }
      const nextLeft = activeEl.offsetLeft;
      const nextWidth = activeEl.offsetWidth;
      const animate = hasMeasuredRef.current;
      hasMeasuredRef.current = true;
      setState((prev) => {
        if (prev.ready && prev.left === nextLeft && prev.width === nextWidth && prev.animate === animate) {
          return prev;
        }
        return { left: nextLeft, width: nextWidth, ready: true, animate };
      });
    };

    measure();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(container);
    const activeEl = container.querySelector<HTMLElement>('.is-active');
    if (activeEl) ro?.observe(activeEl);

    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(measure);
    }

    return () => {
      cancelled = true;
      ro?.disconnect();
    };
  }, [containerRef, activeKey, extraDep]);

  const style: CSSProperties = state.ready
    ? {
        transform: `translateX(${state.left}px)`,
        width: `${state.width}px`,
        opacity: 1,
        ...(state.animate ? {} : { transition: 'none' }),
      }
    : {
        opacity: 0,
        transition: 'none',
      };

  return { ready: state.ready, style };
}
