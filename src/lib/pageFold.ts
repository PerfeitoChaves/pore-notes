/**
 * The shape of a leaf of paper as it is turned. It folds over along a straight
 * crease: what is past the crease has been lifted, and lies face down, mirrored,
 * over the rest. No DOM here, so it is easy to test: BookFold.tsx draws it.
 *
 * Everything is measured on the paper, in px from its top-left corner, for a
 * book whose leaves are lifted from the right. One that reads the other way is
 * this same picture in a mirror.
 */
import { ramp } from './motion/expand.ts';

export interface Paper {
  /** All that is seen of the book: a page, or the two it is open on. */
  width: number;
  height: number;
  /** How wide the leaf is that turns: from the spine to the right edge. */
  leaf: number;
}

/** How a hand holds the leaf. */
export interface Hold {
  /** The height it is held at, px. */
  row: number;
  /** Which corner goes first: the lower one (up to 1), the upper one (down to -1), or both (0). */
  lean: number;
}

/** What is past the line x·cos + y·sin = at has been lifted. */
export interface Crease {
  cos: number;
  sin: number;
  at: number;
}

export type Point = [number, number];
/** As in CSS: x·a + y·c + e, x·b + y·d + f. */
export type Matrix = [number, number, number, number, number, number];

/** The most a crease slopes, as px across for each px down. */
const STEEPEST = 0.3;
/** The share of a turn it takes the crease to slope as much as it will. */
const TILTED = 0.12;

/**
 * How a leaf goes when a hand has it at a `row` of the page, and has pulled it `up` since it took
 * hold, px. The corner nearest to where it was taken comes first, and the more it is pulled up the
 * sooner the lower one does.
 */
export function heldAt({ height }: Paper, row: number, up = 0): Hold {
  const low = (2 * (row + up)) / height - 1;
  return { row, lean: Math.max(-1, Math.min(1, low * 0.8 + (up / height) * 2.5)) };
}

/** Paper does not break where it folds: it goes round a roll this thick, px. */
export function rollOf({ leaf }: Paper): number {
  return Math.min(46, Math.max(20, leaf * 0.07));
}

/** How far the crease goes. A leaf with no page beside it goes on until even its roll is out of sight. */
const wayOf = (paper: Paper) => (paper.leaf < paper.width ? paper.leaf : paper.leaf + rollOf(paper));

/**
 * How far a finger goes, px, for a leaf to turn whole: onwards (1) or back (-1). Whoever turns a
 * leaf holds its edge, and that goes twice as far as the crease. But the edge of one that comes
 * back from beyond the spine is out of reach: it is brought in by its crease.
 */
export function reachOf(paper: Paper, way: 1 | -1): number {
  return way === -1 && paper.leaf === paper.width ? wayOf(paper) : 2 * wayOf(paper);
}

/** Where a leaf is folded when it is `turned` this much: 0 lies on its page, 1 has gone over. */
export function creaseOf(paper: Paper, turned: number, hold: Hold): Crease {
  const { width, height, leaf } = paper;
  const share = Math.min(1, Math.max(0, turned));
  const x = width - share * wayOf(paper);
  // The leaf is sewn in: a crease that crossed the spine would tear it off. So the less paper
  // there is left before the spine, the more upright the crease, and the leaf ends up straight.
  const left = Math.max(0, x - (width - leaf));
  const slope = hold.lean * Math.min(STEEPEST, left / height) * ramp(share, 0, TILTED);
  const cos = 1 / Math.hypot(1, slope);
  const sin = slope * cos;
  return { cos, sin, at: x * cos + hold.row * sin };
}

/** What of a box is past the crease (1), or still before it (-1), as the corners of a shape. */
export function sideOf(
  box: { x: number; y: number; width: number; height: number },
  { cos, sin, at }: Crease,
  side: 1 | -1,
): Point[] {
  const corners: Point[] = [
    [box.x, box.y],
    [box.x + box.width, box.y],
    [box.x + box.width, box.y + box.height],
    [box.x, box.y + box.height],
  ];
  const depth = ([x, y]: Point) => (x * cos + y * sin - at) * side;
  const kept: Point[] = [];
  corners.forEach((from, i) => {
    const to = corners[(i + 1) % corners.length];
    const [a, b] = [depth(from), depth(to)];
    if (a > 0) kept.push(from);
    if (a > 0 !== b > 0) {
      const share = a / (a - b);
      kept.push([from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share]);
    }
  });
  return kept.length > 2 ? kept : [];
}

/** Turns the paper past the crease face down, over the paper before it. */
export function flipOf({ cos, sin, at }: Crease): Matrix {
  const c2 = 2 * cos * cos - 1;
  const s2 = 2 * sin * cos;
  return [-c2, -s2, -s2, c2, 2 * at * cos, 2 * at * sin];
}

/** From the crease's own space to the paper's: x goes across the crease, and y along it. */
export function alongOf({ cos, sin, at }: Crease): Matrix {
  return [cos, sin, -sin, cos, at * cos, at * sin];
}

/** One after the other: first `b`, then `a`. */
export function times(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

/** What takes back a turn or a move. */
export function undo([a, b, c, d, e, f]: Matrix): Matrix {
  const size = a * d - b * c;
  return [d / size, -b / size, -c / size, a / size, (c * f - d * e) / size, (b * e - a * f) / size];
}
