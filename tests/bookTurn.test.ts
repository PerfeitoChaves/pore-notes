import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { PageTurner, type Leaf, type Sheet, type TurnedBy } from '../src/lib/bookTurn.ts';

const WIDTH = 400;
/** How far a finger goes for a leaf to turn whole: its edge follows it onwards, its crease back. */
const REACH = { 1: 860, [-1]: 430 };
/** The last of a turn goes on out of sight: past the left edge of the screen. */
const SEEN = 0.94;

/** Time that only passes when a test says so, and the frames asked for in it. */
let now = 0;
let frames = new Map<number, (t: number) => void>();
let asked = 0;
const real = { performance: globalThis.performance, document: globalThis.document };

beforeEach(() => {
  now = 0;
  frames = new Map();
  Object.assign(globalThis, {
    requestAnimationFrame: (draw: (t: number) => void) => (frames.set(++asked, draw), asked),
    cancelAnimationFrame: (id: number) => frames.delete(id),
    document: { documentElement: { dataset: {} } },
  });
  Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true, writable: true });
});
afterEach(() => {
  Object.defineProperty(globalThis, 'performance', { value: real.performance, configurable: true, writable: true });
  Object.assign(globalThis, { document: real.document });
});

/** The next frame, so many ms from now. */
function frame(after: number): void {
  now += after;
  const due = [...frames.values()];
  frames.clear();
  for (const draw of due) draw(now);
}
/** Lets time pass, a frame every 8 ms, while `going` says so. */
function pass(ms: number, going = () => true): void {
  for (const end = now + ms; now < end && going(); ) frame(8);
}

interface FakeSheet extends Sheet {
  name: string;
}
function sheetOf(name: string): FakeSheet {
  const classes = new Set<string>();
  return {
    name,
    dir: 1,
    scroller: { scrollLeft: 0 },
    el: { style: { transform: '' }, classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) } },
  } as unknown as FakeSheet;
}

/** A book of files with so many pages each, open on one of them. */
function bookOf(pages: number[], { file = 0, page = 0, folds = true, double = true } = {}) {
  const files = pages.map((_, i) => sheetOf(`file ${i}`));
  const copy = sheetOf('double');
  /** Each picture of the leaf: what lies beside the page on screen, and how far the leaf has gone. */
  const drawn: Array<{ other: string; way: 1 | -1; turned: number; at: number; page: number }> = [];
  const told: string[] = [];
  const book = {
    files, copy, drawn, told, file, page, double,
    /** How many leaves of the book have been turned, the one in the air by its part. */
    gone: () => drawn.map(({ way, turned, page: p }) => p + (way === 1 ? turned : turned - 1)),
    turner: null as unknown as PageTurner,
  };
  const leaf: Leaf = {
    reach: (way) => REACH[way],
    seen: SEEN,
    draw: (other, way, turned) => {
      told.push('draw');
      const before = pages.slice(0, book.file).reduce((sum, n) => sum + n, 0);
      drawn.push({ other: (other as FakeSheet).name, way, turned, at: other.scroller.scrollLeft / WIDTH, page: before + book.page });
    },
    clear: () => told.push('clear'),
  };
  book.turner = new PageTurner({
    sheet: () => files[book.file],
    neighbour: (way) => {
      const next = files[book.file + way];
      if (next) next.scroller.scrollLeft = way === 1 ? 0 : (pages[book.file + way] - 1) * WIDTH;
      return next ?? null;
    },
    double: () => (book.double ? copy : null),
    leaf: () => (folds ? leaf : null),
    page: () => book.page,
    pageCount: () => pages[book.file],
    width: () => WIDTH,
    bookDir: () => 1,
    shift: () => {},
    landed: (way, crossed, by: TurnedBy) => {
      told.push(`landed ${way}${crossed ? ' in another file' : ''} by the ${by}`);
      if (crossed) {
        book.file += way;
        book.page = way === 1 ? 0 : pages[book.file] - 1;
      } else book.page += way;
    },
    settled: () => told.push('settled'),
  });
  return book;
}
const near = (got: number, want: number, by = 1e-6) => assert.ok(Math.abs(got - want) <= by, `${got} is not ${want}`);

describe('Turning a leaf that folds', () => {
  it('lifts it with the finger, off the page after it', () => {
    const { turner, drawn, files, copy } = bookOf([4]);
    turner.grab();
    turner.drag(120);
    assert.deepEqual(drawn, [{ other: 'double', way: 1, turned: 120 / 860, at: 1, page: 0 }]);
    // The page itself stays where it is: it is folded over, not pushed away.
    assert.deepEqual([files[0].scroller.scrollLeft, files[0].el.style.transform], [0, '']);
    assert.equal(copy.el.style.transform, '');
  });

  it('puts it down again if the finger gives up', () => {
    const book = bookOf([4]);
    book.turner.grab();
    book.turner.drag(120);
    assert.deepEqual(book.turner.release(120, 0), { turned: 0, wanted: 0 });
    pass(2000);
    assert.equal(book.page, 0);
    assert.equal(book.turner.busy, false);
    const down = book.drawn.map((d) => d.turned);
    assert.ok(down.every((turned, i) => i === 0 || turned <= down[i - 1]), 'without going up again');
    assert.deepEqual(book.told.slice(-2), ['clear', 'settled']);
  });

  it('turns it whole, and only then is on the next page', () => {
    const book = bookOf([4]);
    assert.equal(book.turner.turn(1, true), true);
    pass(2000);
    const over = book.drawn.map((d) => d.turned);
    assert.ok(over.length > 20 && over.every((turned, i) => i === 0 || turned >= over[i - 1]), 'always onwards');
    near(over[0], 0, 0.02);
    // The last of its way it is out of sight already, and nobody waits for that.
    assert.ok(over.at(-1)! > 0.8 && over.at(-1)! < 1, `last seen at ${over.at(-1)}`);
    assert.deepEqual(book.told.filter((what) => what !== 'draw'), ['clear', 'landed 1 by the reader', 'settled']);
    assert.equal(book.page, 1);
    assert.equal(book.files[0].scroller.scrollLeft, WIDTH);
  });

  it('starts it gently, for paper has some weight, yet at once', () => {
    const book = bookOf([4]);
    book.turner.turn(1, true);
    pass(40);
    assert.ok(book.drawn.at(-1)!.turned > 0.015 && book.drawn.at(-1)!.turned < 0.06, `at ${book.drawn.at(-1)!.turned} after 40 ms`);
    pass(80);
    assert.ok(book.drawn.at(-1)!.turned > 0.2, `at ${book.drawn.at(-1)!.turned} after 120 ms`);
  });

  it('brings it back over the page when going back', () => {
    const book = bookOf([4], { page: 2 });
    book.turner.turn(-1, true);
    pass(2000);
    assert.ok(book.drawn.every((d) => d.way === -1 && d.at === 1), 'it is the page before that comes');
    const back = book.drawn.map((d) => d.turned);
    near(back[0], SEEN, 0.02);
    near(back.at(-1)!, 0, 0.02);
    assert.ok(back.every((turned, i) => i === 0 || turned <= back[i - 1]));
    assert.equal(book.page, 1);
  });

  it('shows it at once to a finger that pulls it back in, for nobody can tell it comes from further', () => {
    const { turner, drawn } = bookOf([4], { page: 2 });
    turner.grab();
    turner.drag(-1);
    near(drawn.at(-1)!.turned, SEEN - 1 / 430);
    turner.drag(-150);
    near(drawn.at(-1)!.turned, SEEN - 150 / 430);
    // And one that thinks better of it and pulls the next leaf has that one from its edge.
    turner.drag(30);
    assert.deepEqual([drawn.at(-1)!.way, drawn.at(-1)!.turned], [1, 30 / 860]);
  });

  it('is down and done within half a second, whichever way it went', () => {
    for (const way of [1, -1] as const) {
      const book = bookOf([4], { page: 1 });
      book.turner.turn(way, true);
      const from = now;
      pass(2000, () => book.turner.busy);
      assert.ok(now - from > 280 && now - from < 500, `${way}: ${now - from} ms`);
    }
    // One that was hardly lifted has less to fall.
    const book = bookOf([4]);
    book.turner.grab();
    book.turner.drag(60);
    book.turner.release(60, 0);
    const from = now;
    pass(2000, () => book.turner.busy);
    assert.ok(now - from < 340, `${now - from} ms`);
  });

  it('is seen all the way on a phone that stumbles, and no slower on a slow one', () => {
    for (const way of [1, -1] as const) {
      const { turner, drawn } = bookOf([4], { page: 1 });
      turner.turn(way, true);
      // Busy with something else before the first picture of it, and once more on the way.
      for (const after of [700, 16, 16, 16, 16, 400]) frame(after);
      pass(2000, () => turner.busy);
      const gone = drawn.map(({ turned }) => (way === 1 ? turned : 1 - turned / SEEN));
      assert.ok(gone.length > 5, `seen in ${gone.length} pictures`);
      gone.forEach((share, i) => assert.ok(share - (gone[i - 1] ?? 0) < 0.25, `jumps from ${gone[i - 1] ?? 0} to ${share}`));

      const slow = bookOf([4], { page: 1 });
      slow.turner.turn(way, true);
      const from = now;
      while (slow.turner.busy) frame(50);
      assert.ok(now - from <= 500, `${now - from} ms at 20 pictures a second`);
    }
  });

  it('flies as fast as it is thrown', () => {
    const took = (speed: number) => {
      const book = bookOf([4]);
      book.turner.grab();
      book.turner.drag(80);
      assert.deepEqual(book.turner.release(80, speed), { turned: 1, wanted: 1 });
      const from = now;
      const before = book.drawn.at(-1)!.turned;
      pass(16);
      near((book.drawn.at(-1)!.turned - before) / 16, speed / 860, speed / 860 / 4);
      pass(2000, () => book.turner.busy);
      const went = book.drawn.map((d) => d.turned);
      assert.ok(went.every((turned, i) => i === 0 || turned >= went[i - 1]));
      return now - from;
    };
    assert.ok(took(12) < took(3), 'and is over sooner');
  });

  it('goes on into the next file of the book, and back into the one before', () => {
    const on = bookOf([2, 3], { page: 1 });
    on.turner.turn(1, true, 'voice');
    pass(2000);
    assert.ok(on.drawn.length > 20 && on.drawn.every((d) => d.other === 'file 1' && d.at === 0));
    assert.deepEqual([on.file, on.page], [1, 0]);
    // Its sheet is the page on screen from then on: nothing of the leaf may be left on it.
    assert.ok(on.told.lastIndexOf('clear') < on.told.indexOf('landed 1 in another file by the voice'));

    const back = bookOf([2, 3], { file: 1 });
    back.turner.turn(-1, true);
    pass(2000);
    assert.ok(back.drawn.every((d) => d.other === 'file 0' && d.at === 1));
    assert.deepEqual([back.file, back.page], [0, 1]);
  });

  it('lets a finger catch it on its way without a jump', () => {
    for (const past of [0.3, 0.48, 0.7]) {
      const book = bookOf([4]);
      book.turner.turn(1, true);
      pass(2000, () => (book.drawn.at(-1)?.turned ?? 0) < past);
      const seen = book.drawn.at(-1)!;
      book.turner.grab();
      book.turner.drag(book.turner.grip);
      const held = book.drawn.at(-1)!;
      near(held.turned, seen.turned);
      if (past < 0.5) assert.deepEqual([held.way, held.at, book.page], [1, 1, 0]);
      // Past the middle it is the page after it that counts, and the leaf is one that could come back.
      else assert.deepEqual([held.way, held.at, book.page, book.files[0].scroller.scrollLeft], [-1, 0, 1, WIDTH]);
    }
  });

  it('turns one leaf after the other for who taps quickly', () => {
    const book = bookOf([3, 4]);
    for (let i = 0; i < 4; i++) {
      book.turner.turn(1, true);
      pass(170);
    }
    pass(2000);
    assert.deepEqual([book.file, book.page], [1, 1]);
    const gone = book.gone();
    assert.ok(gone.length > 60, 'the leaf is seen');
    gone.slice(1).forEach((at, i) => {
      assert.ok(at >= gone[i] - 1e-6, `from ${gone[i]} back to ${at}`);
      assert.ok(at - gone[i] < 0.12, `from ${gone[i]} to ${at} in one frame`);
    });
    // A leaf on the move is not stopped to start the next one.
    const from = gone.findIndex((at) => at > 0.3);
    const to = gone.findIndex((at) => at > 3.6);
    const slowest = Math.min(...gone.slice(from, to).map((at, i) => gone[from + i + 1] - at));
    assert.ok(slowest > 0.002, `almost stops: ${slowest} of a page in a frame`);
  });

  it('slides, as ever, when the page beside is not laid out twice', () => {
    for (const how of [{ double: false }, { folds: false }]) {
      const book = bookOf([4], how);
      book.turner.grab();
      book.turner.drag(100);
      assert.equal(book.files[0].scroller.scrollLeft, 100);
      book.turner.release(300, 1);
      pass(2000);
      assert.equal(book.page, 1);
      assert.deepEqual([book.files[0].scroller.scrollLeft, book.drawn.length], [WIDTH, 0]);
    }
  });

  it('gives a little at the covers, with no leaf to lift', () => {
    const book = bookOf([1]);
    book.turner.grab();
    book.turner.drag(150);
    assert.equal(book.drawn.length, 0);
    assert.match(book.files[0].el.style.transform, /^translate3d\(-\d/);
    assert.deepEqual(book.turner.release(150, 0), { turned: 0, wanted: 1 });
  });

  it('is put away at once when the page has to be laid out again', () => {
    const book = bookOf([4]);
    book.turner.turn(1, true);
    pass(120);
    book.turner.cancel();
    assert.equal(book.told.at(-1), 'clear');
    const { length } = book.drawn;
    pass(500);
    assert.deepEqual([book.page, book.drawn.length, book.turner.busy], [0, length, false]);
  });

  it('asks again for what lies beside the page after being put away', () => {
    const book = bookOf([4]);
    book.turner.turn(1, true);
    // Laid out anew before the leaf was seen: the copy there was is gone.
    book.turner.cancel();
    book.double = false;
    book.turner.turn(1, true);
    pass(2000);
    assert.deepEqual([book.page, book.drawn.length], [1, 0]);
  });
});
