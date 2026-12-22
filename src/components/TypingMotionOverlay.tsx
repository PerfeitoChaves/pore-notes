import { useEffect, useRef, useState } from 'react';
import { getCaretViewportMetrics, isSupportedTextEntry } from '../lib/caretCoords';

import type { MotionLevel, ThemeMode, TypingAnimationStyle } from '../types/note';

interface TypingMotionOverlayProps {
  enabled: boolean;
  styleMode?: TypingAnimationStyle;
  theme?: ThemeMode;
  motionLevel?: MotionLevel;
}

interface CaretPrevState {
  el: HTMLElement | null;
  x: number;
  y: number;
  height: number;
  visible: boolean;
}

interface SyncCaretOptions {
  instant?: boolean;
  fromInput?: boolean;
  printable?: boolean;
}

const POOL_SIZE = 3;
const NAV_OR_EDIT_KEYS = new Set([
  'Backspace',
  'Delete',
  'Enter',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);

/**
 * Global GPU-accelerated typing motion overlay inspired by HyperOS fluid physics.
 * Renders a fast gliding monochrome caret, subtle horizontal comet motion wake,
 * and keystroke micro-spring pulse without interfering with native IME/dead-key composition.
 */
export function TypingMotionOverlay({
  enabled,
  styleMode = 'comet',
  theme,
  motionLevel = 'fluid',
}: TypingMotionOverlayProps) {
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const caretRef = useRef<HTMLDivElement>(null);
  const caretBarRef = useRef<HTMLSpanElement>(null);
  const wakeRefs = useRef<(HTMLDivElement | null)[]>([]);
  const sparkRefs = useRef<(HTMLDivElement | null)[]>([]);

  const styledInputRef = useRef<HTMLElement | null>(null);
  const prevStateRef = useRef<CaretPrevState>({
    el: null,
    x: 0,
    y: 0,
    height: 18,
    visible: false,
  });
  const idleTimerRef = useRef<number | null>(null);
  const wakeIndexRef = useRef(0);
  const sparkIndexRef = useRef(0);
  const lastInputStampRef = useRef(0);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReducedMotion(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const motionAllowed = motionLevel !== 'minimal' && motionLevel !== 'calm';
  const active = enabled && !reducedMotion && motionAllowed;

  useEffect(() => {
    const clearStyledInput = () => {
      if (styledInputRef.current) {
        styledInputRef.current.classList.remove('pore-smooth-caret-active');
        styledInputRef.current = null;
      }
    };

    const clearIdleTimer = () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
    };

    if (!active) {
      clearStyledInput();
      clearIdleTimer();
      prevStateRef.current.visible = false;
      prevStateRef.current.el = null;
      return;
    }

    let rafToken: number | null = null;
    let followToken: number | null = null;

    const schedulePostCommitSync = (instant = false) => {
      if (rafToken !== null) window.cancelAnimationFrame(rafToken);
      rafToken = window.requestAnimationFrame(() => {
        rafToken = null;
        if (performance.now() - lastInputStampRef.current < 16) return;
        syncCaret({ instant });
      });
    };

    const hideCaret = () => {
      clearStyledInput();
      clearIdleTimer();
      const caretEl = caretRef.current;
      if (caretEl) {
        caretEl.style.transition = 'opacity 70ms ease';
        caretEl.style.opacity = '0';
      }
      caretBarRef.current?.classList.remove('is-idle');
      prevStateRef.current.visible = false;
    };

    const restartIdleBreath = () => {
      clearIdleTimer();
      const barEl = caretBarRef.current;
      if (!barEl) return;
      barEl.classList.remove('is-idle');
      idleTimerRef.current = window.setTimeout(() => {
        caretBarRef.current?.classList.add('is-idle');
      }, 520);
    };

    const spawnCometWake = (prevX: number, nextX: number, y: number, height: number) => {
      const dx = nextX - prevX;
      if (Math.abs(dx) < 2.5 || Math.abs(dx) > 68) return;
      const wakeEl = wakeRefs.current[wakeIndexRef.current % POOL_SIZE];
      wakeIndexRef.current += 1;
      if (!wakeEl) return;

      const trailWidth = Math.min(46, Math.abs(dx) + 2);
      const left = dx >= 0 ? nextX - trailWidth : nextX;
      wakeEl.dataset.dir = dx >= 0 ? 'fwd' : 'back';
      wakeEl.style.left = `${left.toFixed(2)}px`;
      wakeEl.style.top = `${(y + height * 0.14).toFixed(2)}px`;
      wakeEl.style.width = `${trailWidth.toFixed(2)}px`;
      wakeEl.style.height = `${Math.max(10, height * 0.72).toFixed(2)}px`;

      wakeEl.animate?.(
        [
          { opacity: 0.42, transform: 'scaleX(1)' },
          { opacity: 0, transform: 'scaleX(0.1)' },
        ],
        {
          duration: 95,
          easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
          fill: 'forwards',
        },
      );
    };

    const triggerKeystrokePulse = (prevX: number, nextX: number, y: number, height: number) => {
      const barEl = caretBarRef.current;
      barEl?.animate?.(
        [
          { transform: 'scaleY(1.16) scaleX(1.12)' },
          { transform: 'scaleY(0.96) scaleX(0.98)' },
          { transform: 'scaleY(1) scaleX(1)' },
        ],
        {
          duration: 105,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        },
      );

      const dx = nextX - prevX;
      if (Math.abs(dx) < 2 || Math.abs(dx) > 44) return;
      const sparkEl = sparkRefs.current[sparkIndexRef.current % POOL_SIZE];
      sparkIndexRef.current += 1;
      if (!sparkEl) return;

      const sparkX = dx >= 0 ? nextX - Math.min(8, Math.abs(dx) * 0.52) : nextX;
      const sparkY = y + height - 2;
      sparkEl.style.left = `${sparkX.toFixed(2)}px`;
      sparkEl.style.top = `${sparkY.toFixed(2)}px`;
      sparkEl.animate?.(
        [
          { opacity: 0.45, transform: 'translate3d(0, 2px, 0) scale(0.7)' },
          { opacity: 0, transform: 'translate3d(0, -1px, 0) scale(1.35)' },
        ],
        {
          duration: 110,
          easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
          fill: 'forwards',
        },
      );
    };

    const syncCaret = (opts: SyncCaretOptions = {}) => {
      const activeEl = document.activeElement;
      if (!isSupportedTextEntry(activeEl)) {
        hideCaret();
        return;
      }

      const metrics = getCaretViewportMetrics(activeEl);
      if (!metrics) {
        hideCaret();
        return;
      }

      if (styledInputRef.current !== activeEl) {
        clearStyledInput();
        activeEl.classList.add('pore-smooth-caret-active');
        styledInputRef.current = activeEl;
      }

      const caretEl = caretRef.current;
      if (!caretEl) return;

      const prev = prevStateRef.current;
      const sameSurface =
        prev.visible &&
        (prev.el === activeEl ||
          (Boolean(prev.el?.closest('.editor-stage')) && Boolean(activeEl.closest('.editor-stage'))));
      const dist = Math.hypot(metrics.x - prev.x, metrics.y - prev.y);
      const shouldGlide = !opts.instant && sameSurface && dist <= 160;

      caretEl.style.transition = shouldGlide
        ? 'transform 68ms cubic-bezier(0.2, 0.92, 0.28, 1), height 85ms cubic-bezier(0.2, 0.92, 0.28, 1), opacity 80ms ease'
        : 'opacity 80ms ease';
      caretEl.style.transform = `translate3d(${metrics.x.toFixed(2)}px, ${metrics.y.toFixed(2)}px, 0)`;
      caretEl.style.height = `${metrics.height}px`;
      caretEl.style.opacity = '1';

      restartIdleBreath();

      if (opts.fromInput && shouldGlide && styleMode === 'comet') {
        const dy = Math.abs(metrics.y - prev.y);
        if (dy <= 6) {
          spawnCometWake(prev.x, metrics.x, metrics.y, metrics.height);
        }
        if (opts.printable) {
          triggerKeystrokePulse(prev.x, metrics.x, metrics.y, metrics.height);
        }
      }

      prevStateRef.current = {
        el: activeEl,
        x: metrics.x,
        y: metrics.y,
        height: metrics.height,
        visible: true,
      };
    };

    /* A field focused while its panel is still opening keeps moving after the first
       measure, so the caret stays with it until it has had time to settle. */
    const followFocusedField = () => {
      if (followToken !== null) window.cancelAnimationFrame(followToken);
      const field = document.activeElement;
      if (!isSupportedTextEntry(field)) return;
      const until = performance.now() + 900;
      let { left, top } = field.getBoundingClientRect();
      const step = () => {
        followToken = null;
        if (document.activeElement !== field || performance.now() > until) return;
        const next = field.getBoundingClientRect();
        if (next.left !== left || next.top !== top) {
          ({ left, top } = next);
          syncCaret({ instant: true });
        }
        followToken = window.requestAnimationFrame(step);
      };
      followToken = window.requestAnimationFrame(step);
    };

    const handleFocusIn = () => {
      syncCaret({ instant: true });
      schedulePostCommitSync(true);
      followFocusedField();
    };

    const handleFocusOut = () => {
      window.requestAnimationFrame(() => {
        if (!isSupportedTextEntry(document.activeElement)) {
          hideCaret();
        }
      });
    };

    const handleInput = (e: Event) => {
      lastInputStampRef.current = performance.now();
      const inputEv = typeof InputEvent !== 'undefined' && e instanceof InputEvent ? e : null;
      const printable = Boolean(
        inputEv &&
          typeof inputEv.data === 'string' &&
          inputEv.data.length > 0 &&
          inputEv.data.length <= 4 &&
          !inputEv.isComposing,
      );
      syncCaret({ fromInput: true, printable });
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (NAV_OR_EDIT_KEYS.has(e.key)) {
        schedulePostCommitSync(false);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (NAV_OR_EDIT_KEYS.has(e.key)) {
        syncCaret();
      }
    };

    const handlePointerUp = () => {
      syncCaret();
      schedulePostCommitSync(false);
    };

    const handleSelectionChange = () => {
      if (performance.now() - lastInputStampRef.current < 16) return;
      syncCaret();
    };

    const handleScroll = () => {
      syncCaret({ instant: true });
    };

    const handleResize = () => {
      syncCaret({ instant: true });
    };

    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', handleFocusOut, true);
    document.addEventListener('input', handleInput, true);
    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('keyup', handleKeyUp, true);
    document.addEventListener('pointerup', handlePointerUp, true);
    document.addEventListener('selectionchange', handleSelectionChange);
    document.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);

    if (isSupportedTextEntry(document.activeElement)) {
      syncCaret({ instant: true });
    }

    return () => {
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleFocusOut, true);
      document.removeEventListener('input', handleInput, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('keyup', handleKeyUp, true);
      document.removeEventListener('pointerup', handlePointerUp, true);
      document.removeEventListener('selectionchange', handleSelectionChange);
      document.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
      if (rafToken !== null) window.cancelAnimationFrame(rafToken);
      if (followToken !== null) window.cancelAnimationFrame(followToken);
      clearIdleTimer();
      clearStyledInput();
    };
  }, [active, styleMode]);

  if (!active) return null;

  return (
    <div className="pore-typing-overlay" data-page-theme={theme} aria-hidden="true">
      {[0, 1, 2].map((idx) => (
        <div
          key={`wake-${idx}`}
          ref={(el) => {
            wakeRefs.current[idx] = el;
          }}
          className="pore-typing-wake"
        />
      ))}
      {[0, 1, 2].map((idx) => (
        <div
          key={`spark-${idx}`}
          ref={(el) => {
            sparkRefs.current[idx] = el;
          }}
          className="pore-typing-spark"
        />
      ))}
      <div ref={caretRef} className="pore-typing-caret">
        <span ref={caretBarRef} className="pore-typing-caret-bar" />
      </div>
    </div>
  );
}
