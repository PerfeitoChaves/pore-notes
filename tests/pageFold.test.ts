import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  alongOf,
  creaseOf,
  flipOf,
  heldAt,
  reachOf,
  sideOf,
  times,
  undo,
  type Hold,
  type Matrix,
  type Paper,
  type Point,
} from '../src/lib/pageFold.ts';

const PHONE: Paper = { width: 387, height: 861, leaf: 387 };
const DESK: Paper = { width: 1020, height: 723, leaf: 1020 };
/** A book open on two pages: only the one on the right is lifted. */
const OPEN: Paper = { width: 1580, height: 960, leaf: 790 };
const PAPERS = [PHONE, DESK, OPEN];

const holdsOf = ({ height }: Paper): Hold[] =>
  [0, 0.3, 0.8, 1].flatMap((row) => [-1, -0.4, 0, 0.35, 1].map((lean) => ({ row: row * height, lean })));
const STEPS = Array.from({ length: 41 }, (_, i) => i / 40);

const area = (points: Point[]) =>
  Math.abs(points.reduce((sum, [x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length];
    return sum + x * ny - nx * y;
  }, 0)) / 2;
const move = ([a, b, c, d, e, f]: Matrix, [x, y]: Point): Point => [a * x + c * y + e, b * x + d * y + f];
const pageOf = ({ width, height }: Paper) => ({ x: 0, y: 0, width, height });
const leafOf = ({ width, height, leaf }: Paper): Point[] => [
  [width - leaf, 0], [width, 0], [width, height], [width - leaf, height],
];
const near = (got: number, want: number, by = 0.01, what = '') =>
  assert.ok(Math.abs(got - want) <= by, `${what} ${got} is not ${want}`);

describe('A leaf that turns', () => {
  it('lies whole on its page before, and has left it after', () => {
    for (const paper of PAPERS) {
      for (const hold of holdsOf(paper)) {
        assert.equal(area(sideOf(pageOf(paper), creaseOf(paper, 0, hold), 1)), 0);
        const over = creaseOf(paper, 1, hold);
        const corners = leafOf(paper).map((corner) => move(flipOf(over), corner));
        if (paper.leaf === paper.width) {
          near(area(sideOf(pageOf(paper), over, 1)), paper.width * paper.height, 1);
          assert.ok(corners.every(([x]) => x <= 0), 'nothing of it is left in sight');
        } else {
          // In an open book it lies on the page across the spine, corner on corner.
          near(area(sideOf(pageOf(paper), over, 1)), paper.leaf * paper.height, 1);
          assert.deepEqual(corners.map(([x, y]) => [Math.round(x), Math.round(y)]), [
            [790, 0], [0, 0], [0, 960], [790, 960],
          ]);
        }
      }
    }
  });

  it('has its edge under the finger that pulls it', () => {
    for (const paper of [PHONE, OPEN]) {
      for (const pulled of [12, 60, 140, 250, 380]) {
        const at = (lean: number) =>
          move(flipOf(creaseOf(paper, pulled / reachOf(paper, 1), { row: 500, lean })), [paper.width, 500]);
        const [x, y] = at(0);
        near(paper.width - x, pulled);
        near(y, 500);
        for (const lean of [-1, 0.4, 1]) near(paper.width - at(lean)[0], pulled, pulled * 0.1);
      }
    }
  });

  it('comes back with its crease under the finger', () => {
    const crease = (pulled: number) => creaseOf(PHONE, 1 - pulled / reachOf(PHONE, -1), { row: 500, lean: 0 }).at;
    for (const pulled of [0, 40, 120, 300]) near(crease(pulled + 30) - crease(pulled), 30);
    assert.ok(crease(60) > 25 && crease(60) <= 60, 'just behind it');
  });

  it('lifts first the corner it is pulled by', () => {
    const lifted = (lean: number, y: number) => {
      const { cos, sin, at } = creaseOf(PHONE, 0.12, { row: 430, lean });
      return (PHONE.width - 1) * cos + y * sin - at;
    };
    assert.ok(lifted(0.6, 860) > lifted(0.6, 0) + 60, 'from below, the lower one');
    assert.ok(lifted(-0.6, 0) > lifted(-0.6, 860) + 60, 'from above, the upper one');
  });

  it('goes by the corner nearest to the hand, and sooner the more that pulls it up', () => {
    const lean = (row: number, up = 0) => heldAt(PHONE, row, up).lean;
    assert.ok(lean(780) > 0.5 && lean(780) <= 1, 'held low');
    assert.ok(lean(80) < -0.5 && lean(80) >= -1, 'held high');
    near(lean(PHONE.height / 2), 0);
    assert.ok(lean(560, 60) > lean(620) + 0.1, 'pulled up');
    assert.ok(lean(680, -60) < lean(620) - 0.1, 'pulled down');
    assert.deepEqual([lean(0, 861), lean(861, -861)], [1, -1]);
    assert.equal(heldAt(PHONE, 560, 60).row, 560, 'it is under the finger that it folds, wherever that began');
  });

  it('never tears off its spine', () => {
    for (const paper of PAPERS) {
      for (const hold of holdsOf(paper)) {
        for (const turned of STEPS) {
          const { cos, sin, at } = creaseOf(paper, turned, hold);
          // Once its roll is past the spine there is nothing of it left to tear.
          if (at < 0) continue;
          for (const y of [0, paper.height]) {
            assert.ok((paper.width - paper.leaf) * cos + y * sin <= at + 1e-6, `${paper.width} at ${turned}`);
          }
        }
      }
    }
  });

  it('only ever goes on: what was lifted stays lifted', () => {
    for (const paper of PAPERS) {
      for (const hold of holdsOf(paper)) {
        for (const x of [0.02, 0.3, 0.6, 0.98]) {
          for (const y of [0.02, 0.5, 0.98]) {
            let was = -Infinity;
            for (const turned of STEPS) {
              const { cos, sin, at } = creaseOf(paper, turned, hold);
              const past = x * paper.width * cos + y * paper.height * sin - at;
              if (was > 0) assert.ok(past > 0, `${x},${y} of ${paper.width} fell back at ${turned}`);
              was = past;
            }
          }
        }
      }
    }
  });
});

describe('A crease', () => {
  const crease = creaseOf(PHONE, 0.4, { row: 600, lean: 0.7 });

  it('parts a page in two, with nothing lost in between', () => {
    for (const paper of PAPERS) {
      const page = pageOf(paper);
      for (const hold of holdsOf(paper)) {
        for (const turned of STEPS) {
          const line = creaseOf(paper, turned, hold);
          near(area(sideOf(page, line, 1)) + area(sideOf(page, line, -1)), page.width * page.height, 1);
        }
      }
    }
  });

  it('parts a box anywhere on the page, not only the page', () => {
    const line = { cos: 1, sin: 0, at: 300 };
    assert.deepEqual(sideOf({ x: 100, y: 50, width: 400, height: 20 }, line, 1), [[300, 50], [500, 50], [500, 70], [300, 70]]);
    assert.deepEqual(sideOf({ x: 350, y: 0, width: 100, height: 20 }, line, -1), []);
  });

  it('is where the paper past it is mirrored', () => {
    const flip = flipOf(crease);
    const { cos, sin, at } = crease;
    for (const along of [-200, 0, 500]) {
      const on: Point = [at * cos - along * sin, at * sin + along * cos];
      move(flip, on).forEach((v, i) => near(v, on[i]));
    }
    const [x, y] = move(flip, move(flip, [350, 700]));
    near(x, 350);
    near(y, 700);
  });

  it('has a space of its own: across it, and along it', () => {
    const { cos, sin, at } = crease;
    const [x, y] = move(alongOf(crease), [25, 140]);
    near(x * cos + y * sin - at, 25);
    near(-x * sin + y * cos, 140);
  });

  it('is put together and taken apart in steps', () => {
    const here: Point = [31, -7];
    const along = alongOf(crease);
    const both = move(times(along, flipOf(crease)), here);
    move(along, move(flipOf(crease), here)).forEach((v, i) => near(both[i], v));
    move(times(undo(along), along), here).forEach((v, i) => near(v, here[i]));
  });
});
