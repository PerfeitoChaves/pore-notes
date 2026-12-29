/**
 * What the app does under the finger: things sink when pressed, a soft light
 * wakes up where they were touched (and spills onto their neighbours), and
 * content pulled past its end stretches and springs back.
 */
import { pressScale, stretch } from './expand.ts';
import { settleTime, springMotion } from './spring.ts';
import { springSpec, springTiming, springsOn } from './runtime.ts';

/* ───────────────────────── Press ───────────────────────── */

const PRESSABLE = [
  'button',
  'summary',
  '[role="button"]',
  '[role="menuitem"]',
  '[role="menuitemradio"]',
  '[role="menuitemcheckbox"]',
  '[data-opens]',
  '.task-checkbox',
].join(', ');

/** Rows whose own buttons are pressed on their own, text being typed, and drawing surfaces. */
const NOT_PRESSABLE = 'canvas, .day-row, .day-workout, .md-wikilink, .pore-switch, [data-no-press]';

/** Controls that share one piece of glass: the light crosses from one to the next. */
const LIT_GROUP = [
  '.app-rail-group',
  '.mobile-bottom-nav',
  '.segmented-control',
  '.format-toolbar',
  '.picker-tabs',
  '.ctx-menu',
  '.cascade-menu',
  '.fmt-popover',
].join(', ');

/** A finger that is about to scroll should not make a row flinch. */
const TOUCH_DELAY_MS = 55;
/** Even the quickest tap is seen going down before it comes up. */
const MIN_PRESS_MS = 90;
const SLOP = 9;

interface Press {
  el: HTMLElement;
  id: number;
  x: number;
  y: number;
  touch: boolean;
  timer: number;
  downAt: number;
}

let press: Press | null = null;
let glow: HTMLElement | null = null;
let glowFade: Animation | null = null;
/** What the light is on. */
let litRegion: HTMLElement | null = null;

function scaleNow(el: HTMLElement): number {
  const value = parseFloat(getComputedStyle(el).scale);
  return Number.isFinite(value) ? value : 1;
}

function sink(p: Press): void {
  p.downAt = performance.now();
  const to = p.el.matches('.task-checkbox, .spec-check-box, .routine-check, .ev-check, .fin-pay-toggle, .cal-check-dot')
    ? 0.85
    : pressScale(p.el.offsetWidth, p.el.offsetHeight);
  p.el.animate([{ scale: scaleNow(p.el) }, { scale: to }], {
    ...springTiming('press'),
    fill: 'forwards',
    id: 'press',
  });
  light(p);
}

function rise(el: HTMLElement): void {
  const from = scaleNow(el);
  for (const animation of el.getAnimations()) if (animation.id === 'press') animation.cancel();
  if (from !== 1) el.animate([{ scale: from }, { scale: 1 }], springTiming('release'));
}

/** One light for the whole app, clipped to the piece of glass being touched. */
function light(p: Press): void {
  const region = p.el.closest<HTMLElement>(LIT_GROUP) ?? p.el;
  const box = region.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return;
  if (!glow) {
    glow = document.createElement('div');
    glow.className = 'touch-light';
    glow.setAttribute('aria-hidden', 'true');
    glow.append(document.createElement('span'));
  }
  litRegion = region;
  if (!glow.isConnected) document.body.append(glow);
  const radius = getComputedStyle(region).borderRadius;
  // Bare text has no shape of its own: a light cut to its box would read as selected text.
  const bare = region === p.el && parseFloat(radius) === 0;
  const [padX, padY] = bare ? [8, 4] : [0, 0];
  Object.assign(glow.style, {
    left: `${box.left - padX}px`,
    top: `${box.top - padY}px`,
    width: `${box.width + padX * 2}px`,
    height: `${box.height + padY * 2}px`,
    borderRadius: bare ? '9px' : radius,
  });
  moveLight(p.x, p.y);
  glowFade?.cancel();
  glowFade = glow.animate([{ opacity: 0 }, { opacity: 1 }], {
    ...springTiming('press'),
    fill: 'forwards',
  });
  (glow.firstElementChild as HTMLElement).animate(
    [{ scale: '0.4' }, { scale: '1' }],
    springTiming('move'),
  );
}

function moveLight(x: number, y: number): void {
  const spot = glow?.firstElementChild;
  if (!glow || !(spot instanceof HTMLElement)) return;
  spot.style.translate = `${x - parseFloat(glow.style.left)}px ${y - parseFloat(glow.style.top)}px`;
}

function dimLight(): void {
  if (!glow || !glowFade) return;
  const from = Number(getComputedStyle(glow).opacity);
  glowFade.cancel();
  glowFade = glow.animate([{ opacity: from }, { opacity: 0 }], { duration: 420, easing: 'ease-out' });
  watchLight(glowFade);
}

/**
 * The light belongs to what it shines on. It floats above everything so it is
 * never cut off, so when that thing leaves, or a sheet or a page slides over
 * it, the light has to be told to go.
 */
function watchLight(fading: Animation): void {
  if (fading !== glowFade || fading.playState !== 'running' || !glow || !litRegion) return;
  const spot = glow.firstElementChild?.getBoundingClientRect();
  const box = glow.getBoundingClientRect();
  if (!spot) return;
  const x = Math.min(box.right - 1, Math.max(box.left + 1, spot.left + spot.width / 2));
  const y = Math.min(box.bottom - 1, Math.max(box.top + 1, spot.top + spot.height / 2));
  const seen = document.elementFromPoint(x, y);
  if (!seen || !litRegion.contains(seen)) {
    const from = Number(getComputedStyle(glow).opacity);
    fading.cancel();
    glowFade = glow.animate([{ opacity: from }, { opacity: 0 }], { duration: 70 });
    return;
  }
  requestAnimationFrame(() => watchLight(fading));
}

function release(cancelled: boolean): void {
  const p = press;
  if (!p) return;
  press = null;
  if (p.timer) {
    window.clearTimeout(p.timer);
    p.timer = 0;
    // The tap was over before the press began: show it anyway, unless it became a scroll.
    if (cancelled) return;
    sink(p);
  }
  const wait = cancelled ? 0 : Math.max(0, MIN_PRESS_MS - (performance.now() - p.downAt));
  window.setTimeout(() => {
    rise(p.el);
    if (!press) dimLight();
  }, wait);
}

function onDown(e: PointerEvent): void {
  if (press) release(true);
  if (!e.isPrimary || e.button !== 0 || !springsOn() || !(e.target instanceof Element)) return;
  const el = e.target.closest<HTMLElement>(PRESSABLE);
  if (!el || el.matches(NOT_PRESSABLE) || el.closest('[inert]')) return;
  if (el instanceof HTMLButtonElement && el.disabled) return;
  // A field inside a clickable row takes the tap for itself.
  const field = e.target.closest('input:not(.task-checkbox), textarea, select, [contenteditable="true"]');
  if (field && el.contains(field)) return;
  const touch = e.pointerType !== 'mouse';
  press = { el, id: e.pointerId, x: e.clientX, y: e.clientY, touch, timer: 0, downAt: 0 };
  if (!touch) {
    sink(press);
    return;
  }
  const mine = press;
  mine.timer = window.setTimeout(() => {
    mine.timer = 0;
    if (press === mine) sink(mine);
  }, TOUCH_DELAY_MS);
}

function onMove(e: PointerEvent): void {
  if (!press || e.pointerId !== press.id) return;
  if (press.timer && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP) {
    release(true);
    return;
  }
  if (!press.timer) moveLight(e.clientX, e.clientY);
}

/* ───────────────────────── Stretching past the end ───────────────────────── */

/** Surfaces that follow the finger on their own terms. */
const NO_STRETCH = 'canvas, textarea, [data-no-stretch], .stage-ghost';
/** Slower than this at the end, a fling just stops. */
const MIN_BOUNCE = 350;

interface Pull {
  scroller: HTMLElement;
  range: number;
  /** Finger position where the end was reached, or null while it still scrolls. */
  startY: number | null;
  edge: 1 | -1;
  lastY: number;
  offset: number;
}

let pull: Pull | null = null;
let touching = false;
let touchEndedAt = 0;
let lastScroll: { el: Element; top: number; t: number; v: number } | null = null;
const bounces = new WeakMap<HTMLElement, Animation>();

/** What stretches: the nearest thing that scrolls or, when it all fits, the page's own scroller. */
function scrollerOf(target: EventTarget | null): HTMLElement | null {
  let el = target instanceof Element ? target : null;
  let page: HTMLElement | null = null;
  if (el?.closest(NO_STRETCH)) return null;
  while (el && el !== document.body) {
    if (el instanceof HTMLElement && el.clientHeight > 0) {
      const overflow = getComputedStyle(el).overflowY;
      if (overflow === 'auto' || overflow === 'scroll') {
        if (el.scrollHeight > el.clientHeight + 1) return el;
        if (el.clientHeight > window.innerHeight * 0.4) page ??= el;
      }
    }
    el = el.parentElement;
  }
  return page;
}

const atTop = (el: HTMLElement) => el.scrollTop <= 0;
const atBottom = (el: HTMLElement) => el.scrollTop + el.clientHeight >= el.scrollHeight - 1;

/** The view moves with its content, and is cut where it would cover what sits next to it. */
function stretched(offset: number): { translate: string; clipPath: string } {
  const y = Math.round(offset * 100) / 100;
  return {
    translate: `0px ${y}px`,
    clipPath: `inset(${Math.max(0, -y)}px 0px ${Math.max(0, y)}px 0px)`,
  };
}

function settle(el: HTMLElement, from: number): void {
  el.style.translate = '';
  el.style.clipPath = '';
  if (Math.abs(from) < 0.5) return;
  const animation = el.animate([stretched(from), stretched(0)], springTiming('edge'));
  bounces.set(el, animation);
}

/** A fling that hits the end: pushed out by its own speed and pulled back. */
function bounce(el: HTMLElement, velocity: number): void {
  if (bounces.get(el)?.playState === 'running') return;
  const spec = springSpec('edge');
  const speed = Math.max(-4200, Math.min(4200, velocity));
  // Springs run from 0 to 1, so a push away from rest is a run of 1 px with that starting speed, less the run.
  const pushed = springMotion(spec, speed);
  const still = springMotion(spec, 0);
  const duration = settleTime(spec) * 1000;
  const frames = Array.from({ length: 31 }, (_, i) => {
    const t = (duration * i) / 30 / 1000;
    return stretched(i === 30 ? 0 : pushed.position(t) - still.position(t));
  });
  bounces.set(el, el.animate(frames, { duration, easing: 'linear' }));
}

function onTouchStart(e: TouchEvent): void {
  touching = true;
  pull = null;
  if (e.touches.length !== 1 || !springsOn()) return;
  const scroller = scrollerOf(e.target);
  if (!scroller) return;
  const y = e.touches[0].clientY;
  pull = { scroller, range: scroller.clientHeight, startY: null, edge: 1, lastY: y, offset: 0 };
}

function onTouchMove(e: TouchEvent): void {
  const p = pull;
  if (!p || e.touches.length !== 1) return;
  const y = e.touches[0].clientY;
  const dy = y - p.lastY;
  p.lastY = y;
  if (p.startY === null) {
    const edge = dy > 0 && atTop(p.scroller) ? 1 : dy < 0 && atBottom(p.scroller) ? -1 : 0;
    // Another gesture (a sheet, the drawer) may have taken this finger.
    if (edge === 0 || e.defaultPrevented) return;
    p.startY = y - dy;
    p.edge = edge;
    bounces.get(p.scroller)?.cancel();
  }
  if (e.defaultPrevented) {
    letGo(p);
    return;
  }
  const distance = (y - p.startY) * p.edge;
  if (distance <= 0) {
    letGo(p);
    p.startY = null;
    p.offset = 0;
    return;
  }
  p.offset = stretch(distance * p.edge, p.range);
  Object.assign(p.scroller.style, stretched(p.offset));
}

function letGo(p: Pull): void {
  if (p.offset !== 0) settle(p.scroller, p.offset);
  p.offset = 0;
}

function onTouchEnd(e: TouchEvent): void {
  if (e.touches.length > 0) return;
  touching = false;
  touchEndedAt = performance.now();
  if (pull) letGo(pull);
  pull = null;
}

function onScroll(e: Event): void {
  const el = e.target;
  if (!(el instanceof HTMLElement)) return;
  const t = performance.now();
  const top = el.scrollTop;
  const before = lastScroll?.el === el && t - lastScroll.t < 120 ? lastScroll : null;
  const v = before && t > before.t ? ((top - before.top) / (t - before.t)) * 1000 : 0;
  lastScroll = { el, top, t, v };
  // Only the momentum of a finger that has already let go bounces, never a jump made by code.
  if (touching || t - touchEndedAt > 3000 || !before || !springsOn()) return;
  const speed = Math.abs(v) > Math.abs(before.v) ? v : before.v;
  if (Math.abs(speed) < MIN_BOUNCE || el.closest(NO_STRETCH)) return;
  if ((speed < 0 && atTop(el)) || (speed > 0 && atBottom(el))) bounce(el, -speed);
}

let installed = false;

export function installTouchMotion(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const quiet = { capture: true, passive: true } as const;
  window.addEventListener('pointerdown', onDown, quiet);
  window.addEventListener('pointermove', onMove, quiet);
  window.addEventListener('pointerup', () => release(false), quiet);
  window.addEventListener('pointercancel', () => release(true), quiet);
  window.addEventListener('dragstart', () => release(true), quiet);
  window.addEventListener('blur', () => release(true));
  // Bubble phase: a gesture that claims the finger (preventDefault) is heard first.
  window.addEventListener('touchstart', onTouchStart, { passive: true });
  window.addEventListener('touchmove', onTouchMove, { passive: true });
  window.addEventListener('touchend', onTouchEnd, { passive: true });
  window.addEventListener('touchcancel', onTouchEnd, { passive: true });
  document.addEventListener('scroll', onScroll, quiet);
}
