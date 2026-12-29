/**
 * The fluid motion runtime: which motion level is on, spring animations that
 * can be interrupted mid-flight without a jump (they hand over their current
 * position and speed), and where the last tap happened so things can grow
 * out of the spot the user touched.
 */
import { dialogStartScale } from './expand.ts';
import {
  SNAPPY_RESPONSE_SCALE,
  SPRINGS,
  scaleSpring,
  springCurve,
  springMotion,
  type SpringCurve,
  type SpringName,
  type SpringSpec,
} from './spring.ts';

export type MotionMode = 'fluid' | 'snappy' | 'calm' | 'off';

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** The motion level in force: the user's setting, overridden by the system's reduced motion. */
export function motionMode(): MotionMode {
  if (typeof document === 'undefined' || prefersReducedMotion()) return 'off';
  const level = document.documentElement.dataset.motion;
  if (level === 'minimal') return 'off';
  if (level === 'calm') return 'calm';
  if (level === 'snappy') return 'snappy';
  return 'fluid';
}

/** True when springs drive the motion (Fluida or Rápida). */
export function springsOn(): boolean {
  const mode = motionMode();
  return mode === 'fluid' || mode === 'snappy';
}

export function springSpec(name: SpringName): SpringSpec {
  const base = SPRINGS[name];
  return motionMode() === 'snappy' ? scaleSpring(base, SNAPPY_RESPONSE_SCALE) : base;
}

let linearEasing: boolean | null = null;
function supportsLinearEasing(): boolean {
  if (linearEasing === null) {
    linearEasing =
      typeof CSS !== 'undefined' &&
      typeof CSS.supports === 'function' &&
      CSS.supports('animation-timing-function', 'linear(0, 1)');
  }
  return linearEasing;
}

const FALLBACK_EASING = 'cubic-bezier(0.2, 0, 0, 1)';
const curves = new Map<string, SpringCurve>();

/** Quantised so similar flicks share a cached curve. */
function quantise(v0: number): number {
  return Math.round(Math.max(-60, Math.min(60, v0)) * 20) / 20;
}

/**
 * The easing and duration for a named spring at the current motion level,
 * optionally launched with a speed (progress units per second).
 */
export function springTiming(name: SpringName, velocity = 0): SpringCurve {
  const spec = springSpec(name);
  const v0 = quantise(velocity);
  const key = `${spec.damping}:${spec.response}:${v0}`;
  let curve = curves.get(key);
  if (!curve) {
    curve = springCurve(spec, { v0 });
    if (curves.size > 240) curves.clear();
    curves.set(key, curve);
  }
  if (!supportsLinearEasing()) {
    return { easing: FALLBACK_EASING, duration: Math.min(curve.duration, 420) };
  }
  return curve;
}

/* ───────────────────────── Tracked spring translations ───────────────────────── */

type Axis = 'x' | 'y';

interface Track {
  animation: Animation;
  axis: Axis;
  from: number;
  to: number;
  spec: SpringSpec;
  v0: number;
}

const tracks = new WeakMap<Element, Track>();

function translateValue(axis: Axis, px: number): string {
  return axis === 'x' ? `${px}px 0px` : `0px ${px}px`;
}

/**
 * Where a spring-driven translation on `el` is right now (px from its resting
 * place) and how fast it is moving (px/s). Both are 0 when nothing runs.
 */
export function translationNow(el: Element): { offset: number; velocity: number } {
  const track = tracks.get(el);
  if (!track) return { offset: 0, velocity: 0 };
  const state = track.animation.playState;
  if (state !== 'running' && state !== 'paused') return { offset: 0, velocity: 0 };
  const ms = Number(track.animation.currentTime ?? 0);
  const t = Math.max(0, ms / 1000);
  const motion = springMotion(track.spec, track.v0);
  const span = track.to - track.from;
  return {
    offset: track.from + span * motion.position(t),
    velocity: span * motion.velocity(t),
  };
}

export interface SpringTranslateOptions {
  /** Starting speed in px/s, e.g. from an interrupted animation or a flick. */
  velocity?: number;
  onFinish?: () => void;
}

/**
 * Moves `el` along one axis from `from` to `to` px (relative to where layout
 * puts it) on a spring, replacing any spring already moving it.
 */
export function springTranslate(
  el: HTMLElement,
  axis: Axis,
  from: number,
  to: number,
  name: SpringName,
  options: SpringTranslateOptions = {},
): Animation | null {
  if (typeof el.animate !== 'function') return null;
  tracks.get(el)?.animation.cancel();
  const span = to - from;
  const v0 = span !== 0 && options.velocity ? quantise(options.velocity / span) : 0;
  const timing = springTiming(name, v0);
  const animation = el.animate(
    [{ translate: translateValue(axis, from) }, { translate: translateValue(axis, to) }],
    { duration: timing.duration, easing: timing.easing },
  );
  const track: Track = { animation, axis, from, to, spec: springSpec(name), v0 };
  tracks.set(el, track);
  animation.addEventListener('finish', () => {
    if (tracks.get(el) === track) tracks.delete(el);
    options.onFinish?.();
  });
  return animation;
}

/** A plain fade, kept apart from the springs so opacity never overshoots. */
export function fade(el: HTMLElement, from: number, to: number, ms: number): Animation | null {
  if (typeof el.animate !== 'function') return null;
  return el.animate([{ opacity: from }, { opacity: to }], {
    duration: ms,
    easing: to > from ? 'cubic-bezier(0.2, 0, 0, 1)' : 'cubic-bezier(0.4, 0, 1, 1)',
  });
}

/* ───────────────────────── Page and panel choreography ───────────────────────── */

export type StageEntrance = 'launch' | 'screen' | 'swap';

/**
 * Brings a page in when there is no other page to come from (that is
 * lib/motion/pages.ts): on launch it rises a little, an unlocked page also
 * settles up from 98.5% scale, and the same page in another view cross-fades.
 */
export function animateStageEntrance(el: HTMLElement, kind: StageEntrance): void {
  if (!springsOn() || typeof el.animate !== 'function') return;
  if (kind === 'swap') {
    fade(el, 0, 1, 160);
    return;
  }
  springTranslate(el, 'y', kind === 'launch' ? 18 : 14, 0, 'move');
  if (kind === 'screen') el.animate([{ scale: '0.985' }, { scale: '1' }], springTiming('pop'));
  fade(el, 0, 1, kind === 'launch' ? 340 : 220);
}

let lastPanelWidth = 0;

function panelWidth(panel: HTMLElement): number {
  const measured = panel.getBoundingClientRect().width;
  if (measured > 0) {
    lastPanelWidth = measured;
    return measured;
  }
  const fromVar = parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue('--sidebar-width'),
  );
  if (Number.isFinite(fromVar) && fromVar > 0) return fromVar;
  return lastPanelWidth > 0 ? lastPanelWidth : 0;
}

/**
 * Desktop side panel: layout changes at once, then the panel and the page
 * spring from where they were (FLIP), so no frame re-lays out the page.
 * Closing keeps the panel drawn (data-leaving) until it has slid away. A
 * toggle in mid-flight picks up the current position and speed.
 */
export function animatePanelToggle(stage: HTMLElement, open: boolean): void {
  const panel = stage.querySelector<HTMLElement>(':scope > .sidebar');
  const page = stage.querySelector<HTMLElement>(':scope > main');
  if (!panel || !page) return;
  // A panel that is leaving keeps its width (see .sidebar--closed[data-leaving]). Marked before
  // measuring, or it would measure as the sliver it has already collapsed to.
  if (!open) panel.dataset.leaving = 'true';
  const width = panelWidth(panel);
  if (!springsOn() || width <= 0) {
    delete panel.dataset.leaving;
    return;
  }
  const { offset, velocity } = translationNow(page);
  if (open) {
    delete panel.dataset.leaving;
    const from = offset - width;
    springTranslate(page, 'x', from, 0, 'move', { velocity });
    springTranslate(panel, 'x', from, 0, 'move', { velocity });
    return;
  }
  const from = offset + width;
  springTranslate(page, 'x', from, 0, 'move', { velocity });
  springTranslate(panel, 'x', from - width, -width, 'move', {
    velocity,
    onFinish: () => {
      if (panel.classList.contains('sidebar--closed')) delete panel.dataset.leaving;
    },
  });
}

/**
 * Content that replaces other content in the same place (side panel views):
 * it slides in from the direction the user moved and fades up.
 */
export function animateSwap(elements: Iterable<HTMLElement>, direction: 1 | -1): void {
  if (!springsOn()) return;
  for (const el of elements) {
    springTranslate(el, 'y', 14 * direction, 0, 'glide');
    fade(el, 0, 1, 200);
  }
}

/* ───────────────────────── Where the user tapped ───────────────────────── */

let lastTap: { x: number; y: number; at: number } | null = null;
let lastKeyAt = 0;

/**
 * The last pointer press, if it is recent and no key was pressed since (so a
 * dialog opened from the keyboard does not fly in from an old click).
 */
export function recentTap(maxAgeMs = 1500): { x: number; y: number } | null {
  if (!lastTap) return null;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (now - lastTap.at > maxAgeMs || lastKeyAt > lastTap.at) return null;
  return { x: lastTap.x, y: lastTap.y };
}

/** Dialogs that grow out of the spot that opened them (and shrink back to it). */
const ORIGIN_PANELS = [
  '.palette-dialog',
  '.picker-popover',
  '.backup-confirm-modal',
  '.page-settings-popover',
  '.app-settings-modal',
  '.book-modal',
  '.knowledge-graph-modal:not(.galaxy-modal)',
  '.fin-modal',
  '.ev-modal',
  '.cal-sheet',
].join(', ');

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function placeOrigin(el: HTMLElement): void {
  if (!el.matches(ORIGIN_PANELS)) return;
  el.style.setProperty('--dialog-from', String(dialogStartScale(el.offsetWidth, el.offsetHeight)));
  const tap = springsOn() && window.innerWidth >= 768 ? recentTap() : null;
  if (!tap) {
    el.style.removeProperty('transform-origin');
    return;
  }
  // The panel is drawn shrunk around its centre while hidden; measure the
  // centre and the unscaled size so the origin lands on the real box.
  const rect = el.getBoundingClientRect();
  const width = el.offsetWidth;
  const height = el.offsetHeight;
  if (width === 0 || height === 0) return;
  const left = rect.left + rect.width / 2 - width / 2;
  const top = rect.top + rect.height / 2 - height / 2;
  // Far taps are pulled in, so the dialog travels a little, never across the screen.
  const x = clamp(tap.x - left, -width * 0.6, width * 1.6);
  const y = clamp(tap.y - top, -height * 0.6, height * 1.6);
  el.style.transformOrigin = `${Math.round(x)}px ${Math.round(y)}px`;
}

let installed = false;

/**
 * Starts listening for taps, and gives every dialog that uses usePresence
 * (data-motion="exit" → "enter") a transform-origin at the tap that opened it.
 */
export function installMotionRuntime(): void {
  if (installed || typeof window === 'undefined' || typeof document === 'undefined') return;
  installed = true;

  window.addEventListener(
    'pointerdown',
    (e) => {
      lastTap = { x: e.clientX, y: e.clientY, at: performance.now() };
    },
    { capture: true, passive: true },
  );
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Shift' && e.key !== 'Control' && e.key !== 'Alt' && e.key !== 'Meta') {
        lastKeyAt = performance.now();
      }
    },
    { capture: true, passive: true },
  );

  // Check marks bounce when ticked (only then: a page that opens with ticked
  // boxes stays still).
  const popCheck = (el: Element) => {
    if (!springsOn() || !(el instanceof HTMLElement) || typeof el.animate !== 'function') return;
    el.animate([{ scale: '0.7' }, { scale: '1' }], springTiming('bounce'));
  };
  document.addEventListener(
    'change',
    (e) => {
      const target = e.target;
      if (target instanceof HTMLInputElement && target.type === 'checkbox' && target.checked) {
        if (target.matches('.task-checkbox')) popCheck(target);
      }
    },
    true,
  );
  document.addEventListener(
    'click',
    (e) => {
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      const box = target.closest('.spec-check-box, .routine-check, .ev-check, .fin-pay-toggle, .cal-check-dot');
      if (!box) return;
      window.requestAnimationFrame(() => {
        if (
          box.classList.contains('spec-check-box--on') ||
          box.classList.contains('is-checked') ||
          box.classList.contains('is-paid') ||
          box.classList.contains('is-on')
        ) {
          popCheck(box);
        }
      });
    },
    true,
  );

  if (typeof MutationObserver === 'undefined') return;
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      const el = record.target;
      if (!(el instanceof HTMLElement) || el === document.documentElement) continue;
      if (record.oldValue === 'exit' && el.getAttribute('data-motion') === 'enter') {
        placeOrigin(el);
      }
    }
  });
  observer.observe(document.body, {
    subtree: true,
    attributes: true,
    attributeFilter: ['data-motion'],
    attributeOldValue: true,
  });
}
