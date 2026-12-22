/**
 * The geometry of a page that grows out of whatever opened it (a card, a row,
 * an icon) and shrinks back into it. No DOM here, so it is easy to test.
 *
 * `p` runs from 0 (the page is the size of its source) to 1 (it fills its
 * place). The page keeps its proportions: it is scaled as one picture and only
 * its outline is cut, so text never stretches. This follows the expansion
 * transition of miuix, the open-source HyperOS component library.
 */

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PageFrame {
  /** Where the page's top-left corner goes, in px from its resting place. */
  x: number;
  y: number;
  scale: number;
  /** How much to cut from each side, in the page's own (unscaled) px. */
  cutX: number;
  cutBottom: number;
  /** Corner radius of the cut, in the page's own px. */
  radius: number;
  opacity: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Smooth 0 → 1 while `p` crosses from `start` to `end`. */
export function ramp(p: number, start: number, end: number): number {
  const t = clamp01((p - start) / (end - start));
  return t * t * (3 - 2 * t);
}

/**
 * One axis of the outline: the near and far edge at `p`. A source inside the
 * page is centred before it fills the space, and neither edge ever moves back
 * over ground it already covered. A source outside it (a sidebar row, a rail
 * icon) has each edge travel straight to its place.
 */
function edges(start: number, end: number, size: number, rest: number): [number, number] {
  if (start < 0 || end > size) return [mix(0, start, rest), mix(size, end, rest)];
  const inset = Math.min(start, size - end);
  const lopsided = Math.pow(rest, 1 + 2 * ramp(1 - rest, 0, 1));
  return [
    inset * rest + (start - inset) * lopsided,
    size - inset * rest - (size - end - inset) * lopsided,
  ];
}

/** The page's outline at `p`, in px from the page's top-left corner. */
export function expandBounds(source: Box, width: number, height: number, p: number): Box {
  const q = clamp01(p);
  const rest = 1 - q;
  // The width runs slightly ahead of the height, which gives the corners room.
  const restX = rest * (1 - q * rest * rest);
  const [left, right] = edges(source.left, source.left + source.width, width, restX);
  const [top, bottom] = edges(source.top, source.top + source.height, height, rest);
  return { left, top, width: right - left, height: bottom - top };
}

/** Everything needed to draw the page at `p` of the way out of `source`. */
export function expandFrame(
  source: Box,
  sourceRadius: number,
  width: number,
  height: number,
  p: number,
  movingRadius = 28,
): PageFrame {
  const q = clamp01(p);
  const box = expandBounds(source, width, height, q);
  const scale = Math.max(box.width / width, box.height / height, 0.001);
  const cutX = Math.max(0, (width - box.width / scale) / 2);
  const cutBottom = Math.max(0, height - box.height / scale);
  const corner = mix(
    mix(sourceRadius, Math.max(sourceRadius, movingRadius), ramp(q, 0, 0.5)),
    0,
    ramp(q, 0.5, 1),
  );
  return {
    x: box.left - cutX * scale,
    y: box.top,
    scale,
    cutX,
    cutBottom,
    radius: corner / scale,
    opacity: ramp(q, 0, 0.24),
  };
}

/** Longest a finger can stretch content past its end, as a share of the view. */
export const MAX_STRETCH = 1 / 3;

/**
 * Rubber band: how far content follows a finger that has pulled `distance` px
 * past the end of a view `range` px tall. It starts at 1:1 and gets heavier,
 * up to a third of the view (HyperOS's own curve, x − x² + x³/3).
 */
export function stretch(distance: number, range: number): number {
  if (!(range > 0) || !Number.isFinite(distance)) return 0;
  const x = clamp01(Math.abs(distance) / range);
  return Math.sign(distance) * (x - x * x + (x * x * x) / 3) * range;
}

/**
 * How small something gets while it is pressed. Compact controls sink the
 * most; the bigger the surface, the less its edges should travel.
 */
export function pressScale(width: number, height: number): number {
  const side = Math.max(width, height);
  if (!(side > 0)) return 1;
  const sink = side <= 56 ? 0.1 : 0.06;
  const strength = 2 / (1 + Math.max(1, side / 160));
  return Math.round((1 - sink * strength) * 1000) / 1000;
}

/** The scale a centred dialog opens from: 60 px off its longer side, never under 80%. */
export function dialogStartScale(width: number, height: number): number {
  const side = Math.max(width, height);
  if (!(side > 0)) return 0.8;
  return Math.max(0.8, 1 - 60 / side);
}
