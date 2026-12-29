/**
 * Phones: a dialog is a sheet, and a sheet follows the finger. Pull it down
 * by its header (or by its content, once that is scrolled to the top) and let
 * go: it falls back into place or leaves, whichever the throw was aiming at.
 */
import { stretch } from './expand.ts';
import { springTiming, springsOn } from './runtime.ts';

const SHEETS =
  '.picker-popover, .backup-confirm-modal, .palette-dialog, .page-settings-popover, .app-settings-modal, .page-quick-menu.is-mobile-sheet, .book-panel, .book-settings, .fin-modal, .ev-modal, .cal-sheet';
const BACKDROPS =
  '.palette-overlay, .picker-backdrop, .page-settings-backdrop, .mobile-sheet-backdrop, .ev-modal-backdrop, .cal-editor-backdrop';
/** Things that use a downward drag themselves. */
const OWN_DRAG =
  'input, textarea, select, canvas, [contenteditable="true"], [data-no-stretch], .image-studio-modal, .knowledge-graph-modal';

const AXIS_LOCK = 8;
/** Seconds of momentum added when deciding where a throw lands. */
const PROJECTION = 0.18;
/** Share of its own height a sheet must be heading past to leave. */
const LEAVE_AT = 0.42;

interface Drag {
  sheet: HTMLElement;
  backdrop: HTMLElement | null;
  height: number;
  startX: number;
  startY: number;
  y: number;
  active: boolean;
  samples: { y: number; t: number }[];
}

let drag: Drag | null = null;

/** True when nothing between the finger and the sheet can still scroll up. */
function restsAtTop(target: Element, sheet: HTMLElement): boolean {
  let el: Element | null = target;
  while (el && el !== sheet.parentElement) {
    if (el.scrollTop > 0) return false;
    if (el instanceof HTMLElement && el.scrollWidth > el.clientWidth + 1) {
      const overflow = getComputedStyle(el).overflowX;
      if (overflow === 'auto' || overflow === 'scroll') return false;
    }
    el = el.parentElement;
  }
  return true;
}

function place(d: Drag, y: number): void {
  d.y = y;
  d.sheet.style.translate = `0px ${y}px`;
  d.backdrop?.style.setProperty('--pulled', String(Math.min(1, Math.max(0, y) / d.height)));
}

function onStart(e: TouchEvent): void {
  drag = null;
  if (e.touches.length !== 1 || window.innerWidth >= 768 || !springsOn()) return;
  const target = e.target instanceof Element ? e.target : null;
  const sheet = target?.closest<HTMLElement>(SHEETS);
  if (!target || !sheet || sheet.dataset.motion === 'exit' || target.closest(OWN_DRAG)) return;
  if (!restsAtTop(target, sheet)) return;
  const touch = e.touches[0];
  const outer = sheet.parentElement?.closest<HTMLElement>(BACKDROPS);
  const before = sheet.previousElementSibling;
  drag = {
    sheet,
    backdrop: outer ?? (before instanceof HTMLElement && before.matches(BACKDROPS) ? before : null),
    height: sheet.offsetHeight,
    startX: touch.clientX,
    startY: touch.clientY,
    y: 0,
    active: false,
    samples: [{ y: touch.clientY, t: e.timeStamp }],
  };
  // Heard before the content's own rubber band, and only while a sheet is under the finger.
  window.addEventListener('touchmove', onMove, { passive: false, capture: true });
}

function stop(): void {
  window.removeEventListener('touchmove', onMove, { capture: true });
  drag = null;
}

function onMove(e: TouchEvent): void {
  const d = drag;
  if (!d || e.touches.length !== 1) return;
  const touch = e.touches[0];
  const dx = touch.clientX - d.startX;
  const dy = touch.clientY - d.startY;
  if (!d.active) {
    if (Math.abs(dx) < AXIS_LOCK && Math.abs(dy) < AXIS_LOCK) return;
    if (dy <= 0 || Math.abs(dx) > dy) {
      stop();
      return;
    }
    d.active = true;
    // A busy phone may tell of a whole pull in this one move: all of it counts.
    d.startY += AXIS_LOCK;
    d.sheet.style.transition = 'none';
    if (d.backdrop) d.backdrop.dataset.pulled = 'true';
  }
  e.preventDefault();
  const y = touch.clientY - d.startY;
  place(d, y >= 0 ? y : stretch(y, d.height * 0.3));
  d.samples.push({ y: touch.clientY, t: e.timeStamp });
  if (d.samples.length > 8) d.samples.shift();
}

function onEnd(): void {
  const d = drag;
  stop();
  if (!d?.active) return;
  const last = d.samples[d.samples.length - 1];
  const before = d.samples.slice(0, -1);
  // The last 90 ms, or further back when the finger was only heard of once in them.
  const first = before.find((s) => last.t - s.t <= 90) ?? before[before.length - 1];
  const velocity = last.t > first.t ? ((last.y - first.y) / (last.t - first.t)) * 1000 : 0;
  const leaves = d.y + velocity * PROJECTION > d.height * LEAVE_AT;
  const target = leaves ? d.height : 0;
  const span = target - d.y;
  const v0 = Math.abs(span) > 1 ? velocity / span : 0;
  const motion = d.sheet.animate(
    [{ translate: `0px ${d.y}px` }, { translate: `0px ${target}px` }],
    { ...springTiming(leaves ? 'move' : 'settle', v0), fill: 'forwards' },
  );
  if (d.backdrop) delete d.backdrop.dataset.pulled;
  const handBack = () => {
    d.sheet.style.translate = '';
    d.sheet.style.transition = '';
  };
  if (leaves) {
    // Closed the way Android's back closes it: the app decides what that means.
    const closed = !window.dispatchEvent(new CustomEvent('pore:android-back', { cancelable: true }));
    if (closed) return;
    motion.cancel();
    handBack();
    return;
  }
  motion.finished.then(
    () => {
      handBack();
      motion.cancel();
    },
    () => undefined,
  );
}

let installed = false;

export function installSheetMotion(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('touchstart', onStart, { passive: true });
  window.addEventListener('touchend', onEnd, { passive: true });
  window.addEventListener('touchcancel', onEnd, { passive: true });
}
