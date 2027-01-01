/**
 * Spring physics for the app's fluid motion.
 *
 * A spring is described the way HyperOS (Folme) and SwiftUI describe one:
 * - `damping` is the damping ratio. 1 comes to rest without overshooting;
 *   lower values overshoot and swing back (0.6 is a visible bounce).
 * - `response` is the time, in seconds, of one swing of the undamped spring.
 *   Lower is stiffer and quicker.
 *
 * Progress runs from 0 (start) to 1 (rest). An initial velocity, in progress
 * units per second, lets an interrupted motion or a flick of the finger hand
 * its speed on to the next animation instead of starting again from rest.
 *
 * The same equations feed both CSS (as `linear()` easings, written into
 * styles/app/motion.css) and the JavaScript animations, so the two always agree.
 */

export interface SpringSpec {
  /** Damping ratio. 1 settles without overshoot; below 1 it bounces. */
  damping: number;
  /** Seconds per swing of the undamped spring. */
  response: number;
}

export interface SpringCurve {
  /** CSS `linear()` easing that traces the spring from 0 to 1. */
  easing: string;
  /** Milliseconds until the spring is at rest within the tolerance. */
  duration: number;
}

export interface SpringMotion {
  /** Progress at `t` seconds (0 at the start, 1 at rest). */
  position: (t: number) => number;
  /** Progress per second at `t` seconds. */
  velocity: (t: number) => number;
}

export type SpringName =
  | 'pop'
  | 'menu'
  | 'move'
  | 'settle'
  | 'page'
  | 'handoff'
  | 'glide'
  | 'lead'
  | 'trail'
  | 'bounce'
  | 'press'
  | 'release'
  | 'exit'
  | 'edge'
  | 'letter'
  | 'reveal';

/**
 * The app's springs, one per job. The numbers are HyperOS's own, as measured
 * by the open-source miuix library (compose-miuix-ui), so the app moves like
 * the system around it.
 */
export const SPRINGS: Readonly<Record<SpringName, SpringSpec>> = {
  /** Dialogs opening in the middle of the screen: a 1.5% overshoot. */
  pop: { damping: 0.8, response: 0.3 },
  /** Menus and popovers unrolling from their anchor. */
  menu: { damping: 0.82, response: 0.33 },
  /** Panels, sheets, drawers and list items travelling: barely any overshoot. */
  move: { damping: 0.9, response: 0.38 },
  /** A sheet or drawer let go by the finger, falling back into place. */
  settle: { damping: 0.85, response: 0.4 },
  /** A page growing out of what opened it, and going back into it. */
  page: { damping: 0.95, response: 0.4 },
  /** A page let go in the middle of a back gesture: long, no overshoot. */
  handoff: { damping: 1, response: 0.52 },
  /** Segmented thumbs sliding between options. */
  glide: { damping: 0.95, response: 0.35 },
  /** The leading edge of a stretching indicator: it runs ahead. */
  lead: { damping: 0.7, response: 0.4 },
  /** The trailing edge of a stretching indicator: softer, so it catches up. */
  trail: { damping: 0.75, response: 0.5 },
  /** Switch knobs and check marks: a visible bounce. */
  bounce: { damping: 0.6, response: 0.346 },
  /** Pressing down: fast and without overshoot. */
  press: { damping: 0.99, response: 0.15 },
  /** Springing back up after a press. */
  release: { damping: 0.8, response: 0.257 },
  /** Leaving: quick and without overshoot. */
  exit: { damping: 0.95, response: 0.2 },
  /** Content pulled past its end, coming back. */
  edge: { damping: 1, response: 0.4 },
  /** A typed letter growing in: over before the next key, or typing would feel late. */
  letter: { damping: 0.72, response: 0.17 },
  /**
   * The theme's circular reveal: an even sweep with no bounce. Its slow tail
   * runs past the screen's corners (the circle aims 12% beyond them).
   */
  reveal: { damping: 1, response: 0.5 },
};

/** "Rápida" keeps the same shapes on stiffer springs. */
export const SNAPPY_RESPONSE_SCALE = 0.72;

/** Springs written into styles/app/motion.css as `--motion-<name>` and `--motion-<name>-dur`. */
export const CSS_SPRINGS: readonly SpringName[] = [
  'pop',
  'menu',
  'move',
  'glide',
  'lead',
  'trail',
  'bounce',
  'press',
  'release',
  'exit',
  'letter',
];

export function scaleSpring(spec: SpringSpec, factor: number): SpringSpec {
  const safeFactor = Number.isFinite(factor) && factor > 0 ? factor : 1;
  return { damping: spec.damping, response: spec.response * safeFactor };
}

/**
 * Closed-form solution of a unit-mass spring released at progress 0 towards
 * 1 with velocity `v0` (progress per second).
 */
export function springMotion(spec: SpringSpec, v0 = 0): SpringMotion {
  const safeResponse = Number.isFinite(spec.response) ? Math.max(spec.response, 1e-3) : 0.4;
  const safeDamping = Number.isFinite(spec.damping) ? Math.max(spec.damping, 0) : 1;
  const safeV0 = Number.isFinite(v0) ? v0 : 0;
  const w0 = (2 * Math.PI) / safeResponse;
  const z = safeDamping;
  // y = progress - 1 starts at -1 with velocity v0 and decays to 0.
  const a = -1;

  if (Math.abs(z - 1) < 1e-6) {
    const b = safeV0 + w0 * a;
    return {
      position: (t) => {
        if (!Number.isFinite(t) || t <= 0) return 0;
        return 1 + Math.exp(-w0 * t) * (a + b * t);
      },
      velocity: (t) => {
        if (!Number.isFinite(t) || t <= 0) return safeV0;
        return Math.exp(-w0 * t) * (b - w0 * (a + b * t));
      },
    };
  }

  if (z < 1) {
    const wd = w0 * Math.sqrt(1 - z * z);
    const b = (safeV0 + z * w0 * a) / wd;
    return {
      position: (t) => {
        if (!Number.isFinite(t) || t <= 0) return 0;
        const e = Math.exp(-z * w0 * t);
        return 1 + e * (a * Math.cos(wd * t) + b * Math.sin(wd * t));
      },
      velocity: (t) => {
        if (!Number.isFinite(t) || t <= 0) return safeV0;
        const e = Math.exp(-z * w0 * t);
        const c = Math.cos(wd * t);
        const s = Math.sin(wd * t);
        return e * (-z * w0 * (a * c + b * s) + wd * (b * c - a * s));
      },
    };
  }

  const root = Math.sqrt(z * z - 1);
  const r1 = -w0 * (z - root);
  const r2 = -w0 * (z + root);
  const c2 = (safeV0 - r1 * a) / (r2 - r1);
  const c1 = a - c2;
  return {
    position: (t) => {
      if (!Number.isFinite(t) || t <= 0) return 0;
      return 1 + c1 * Math.exp(r1 * t) + c2 * Math.exp(r2 * t);
    },
    velocity: (t) => {
      if (!Number.isFinite(t) || t <= 0) return safeV0;
      return c1 * r1 * Math.exp(r1 * t) + c2 * r2 * Math.exp(r2 * t);
    },
  };
}

const MAX_SECONDS = 4;
const STEP = 1 / 1000;

/**
 * Seconds until the spring stays within `epsilon` of rest, both in position
 * and in speed (so a fast pass through 1 does not count as settled).
 */
export function settleTime(spec: SpringSpec, v0 = 0, epsilon = 0.001): number {
  const safeResponse = Number.isFinite(spec.response) ? Math.max(spec.response, 1e-3) : 0.4;
  const safeEps = Number.isFinite(epsilon) && epsilon > 0 ? epsilon : 0.001;
  const motion = springMotion(spec, v0);
  const w0 = (2 * Math.PI) / safeResponse;
  let last = 0;
  for (let t = 0; t <= MAX_SECONDS; t += STEP) {
    const off = Math.abs(1 - motion.position(t)) > safeEps;
    const moving = Math.abs(motion.velocity(t)) / w0 > safeEps;
    if (off || moving) {
      last = t;
    } else if (t - last > 0.5) {
      break;
    }
  }
  return Math.min(MAX_SECONDS, last + STEP);
}

type Point = [x: number, y: number];

/**
 * Drops points that a straight line between their neighbours already traces
 * within `tolerance` (Ramer–Douglas–Peucker on the vertical error, which is
 * what an easing's interpolation gets wrong).
 */
function simplify(points: Point[], tolerance: number): Point[] {
  if (points.length <= 2) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [start, end] = stack.pop()!;
    const [x0, y0] = points[start];
    const [x1, y1] = points[end];
    let worst = 0;
    let index = -1;
    for (let i = start + 1; i < end; i += 1) {
      const [x, y] = points[i];
      const dx = x1 - x0;
      const onLine = dx === 0 ? y0 : y0 + ((y1 - y0) * (x - x0)) / dx;
      const error = Math.abs(y - onLine);
      if (error > worst) {
        worst = error;
        index = i;
      }
    }
    if (index > 0 && worst > tolerance) {
      keep[index] = 1;
      stack.push([start, index], [index, end]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

function trim(value: number, digits: number): string {
  const text = value.toFixed(digits);
  return text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text;
}

function toLinear(points: Point[]): string {
  const last = points.length - 1;
  const parts = points.map(([x, y], i) => {
    if (i === 0) return '0';
    if (i === last) return '1';
    return `${trim(y, 4)} ${trim(x * 100, 2)}%`;
  });
  return `linear(${parts.join(', ')})`;
}

export interface SpringCurveOptions {
  /** Initial velocity in progress units per second. */
  v0?: number;
  /** How close to rest counts as settled. */
  epsilon?: number;
  /** Largest gap allowed between the easing and the true spring. */
  tolerance?: number;
}

/** Samples a spring into a CSS `linear()` easing and its duration. */
export function springCurve(spec: SpringSpec, options: SpringCurveOptions = {}): SpringCurve {
  const { v0 = 0, epsilon = 0.001, tolerance = 0.0025 } = options;
  const seconds = settleTime(spec, v0, epsilon);
  const motion = springMotion(spec, v0);
  const samples = Math.max(48, Math.ceil((seconds * 1000) / 4));
  const points: Point[] = [];
  for (let i = 0; i <= samples; i += 1) {
    const x = i / samples;
    points.push([x, i === samples ? 1 : motion.position(x * seconds)]);
  }
  return {
    easing: toLinear(simplify(points, tolerance)),
    duration: Math.max(1, Math.round(seconds * 1000)),
  };
}

/** CSS custom properties for every spring in `CSS_SPRINGS`. */
export function motionTokens(speed: 'fluid' | 'snappy'): Record<string, string> {
  const factor = speed === 'snappy' ? SNAPPY_RESPONSE_SCALE : 1;
  const tokens: Record<string, string> = {};
  for (const name of CSS_SPRINGS) {
    const curve = springCurve(scaleSpring(SPRINGS[name], factor));
    tokens[`--motion-${name}`] = curve.easing;
    tokens[`--motion-${name}-dur`] = `${curve.duration}ms`;
  }
  return tokens;
}
