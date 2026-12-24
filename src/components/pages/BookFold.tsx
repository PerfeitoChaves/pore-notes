import { useImperativeHandle, useRef, type CSSProperties, type ReactNode, type Ref, type RefObject } from 'react';
import type { Leaf, Sheet } from '../../lib/bookTurn';
import { ramp } from '../../lib/motion/expand';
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
} from '../../lib/pageFold';
import { foldTones } from '../../lib/pageLight';
import type { ReaderLight } from '../../lib/readerPrefs';

export interface FoldHandle {
  /** A leaf of the book as it is open now, ready to be turned. */
  lift: () => Leaf | null;
  /** A hand has it at this height of the page, and has pulled it so far up since; without one it goes by itself. */
  hold: (row?: number, up?: number) => void;
  /**
   * Folds a leaf where nobody sees it. What a phone never drew before it stops to learn, long enough
   * for a hand to feel: this way it has learnt by the time the first leaf is lifted.
   */
  rehearse: () => void;
}

/** Where a leaf that nobody touches is held, down the page: near the corner, as a right hand does it. */
const BY_ITSELF = 0.76;
/** What lies past the fold goes on this far under it, px: two edges side by side would let a thread of light by. */
const TUCK = 1.5;
/** How long the leaf takes to follow a hand that moved, ms. */
const FOLLOWS = 70;
/** Room left around the leaf for the shadow it throws, px. */
const AROUND = 60;
/**
 * What a turn has to draw, a frame each: how far it is, and the page beneath, to which the crease may
 * leave three, four or five corners. To a phone each of those is something else to learn.
 */
const REHEARSED: Array<[number, string]> = [
  [0.02, '0 0, 100% 0, 50% 100%'],
  [0.4, '0 0, 100% 0, 70% 100%, 30% 100%'],
  [0.97, '0 0, 100% 0, 100% 50%, 50% 100%, 0 50%'],
];

const moved = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];
const place = (el: HTMLElement, matrix: Matrix) => {
  el.style.transform = `matrix(${matrix.map((v) => v.toFixed(5)).join(',')})`;
};
const size = (el: HTMLElement, width: number, height: number) => {
  el.style.width = `${width}px`;
  el.style.height = `${height}px`;
};

/**
 * A leaf of the book folding over as it turns (lib/pageFold.ts knows its shape). Its pages are the
 * ones of the chapter, live: the one beneath is cut along the crease and laid over the other. Here,
 * over both, are only the back of the leaf and its shadows. They are painted once, when it is
 * lifted, and from then on only moved: that is what a phone can do sixty times a second.
 *
 * Open on two pages, a book shows what is printed on the back too: those are the `children`, laid
 * out as the pages are, and `back` opens one of them where it should be.
 */
export function BookFold({
  ref,
  pages,
  spread,
  toLeft,
  light,
  dark,
  back,
  children,
}: {
  ref: Ref<FoldHandle>;
  /** Where the pages lie. The paper is larger than that on a wide screen: all the room there is. */
  pages: RefObject<HTMLElement | null>;
  /** The book is open on two pages, and only one of them is lifted. */
  spread: boolean;
  /** Whether the book reads to the left, and its leaves are lifted from there. */
  toLeft: () => boolean;
  light: ReaderLight;
  dark: boolean;
  back: (way: 1 | -1) => Sheet | null;
  children?: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const castRef = useRef<HTMLDivElement>(null);
  const nearRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<HTMLDivElement>(null);
  const leafRef = useRef<HTMLDivElement>(null);
  const printRef = useRef<HTMLDivElement>(null);
  const rollRef = useRef<HTMLDivElement>(null);
  const scrapRef = useRef<HTMLDivElement>(null);
  const bookRef = useRef({ toLeft, back });
  bookRef.current = { toLeft, back };

  useImperativeHandle(ref, () => {
    let hand: { row: number; up: number } | null = null;
    /** How the leaf is held on screen, on its way to how the hand has it. */
    let held: Hold = { row: 0, lean: 0 };
    let drawnAt = -Infinity;
    /** Leaves a rehearsal where it is, when there is one. */
    let enough = () => {};

    const lift = (): Leaf | null => {
      enough();
      const [root, cast, near, shadow, leaf, print, roll] = [rootRef, castRef, nearRef, shadowRef, leafRef, printRef, rollRef].map(
        (r) => r.current,
      );
      const wrap = pages.current;
      if (!root || !cast || !near || !shadow || !leaf || !print || !roll || !wrap || !root.clientWidth) return null;
      const mirrored = bookRef.current.toLeft();
      root.classList.toggle('is-mirrored', mirrored);
      const width = root.clientWidth;
      const height = root.clientHeight;
      const paper: Paper = { width, height, leaf: spread ? width / 2 : width };

      // Where on the paper the pages are.
      const seat = { x: 0, y: 0, width: wrap.offsetWidth, height: wrap.offsetHeight };
      for (let el: HTMLElement | null = wrap; el && el !== root.parentElement; el = el.offsetParent as HTMLElement | null) {
        seat.x += el.offsetLeft;
        seat.y += el.offsetTop;
      }
      // On the back it is all printed the other way round, for it to read well once the leaf is over.
      const over: Matrix = mirrored ? moved(seat.x, seat.y) : [-1, 0, 0, 1, width - seat.x, seat.y];
      if (mirrored) seat.x = width - seat.x - seat.width;

      // The parts that lie along the crease go past both its ends, however much it slopes.
      const past = 0.3 * width;
      const along = height + 2 * past;
      size(cast, Math.min(260, paper.leaf * 0.24), along);
      size(near, paper.leaf + AROUND, along);
      size(shadow, paper.leaf, height);
      size(leaf, paper.leaf, height);
      size(roll, paper.leaf + AROUND, along);
      size(print, seat.width, seat.height);
      const spine = moved(width - paper.leaf, 0);
      place(print, times(undo(spine), over));
      const whole = reachOf(paper, 1) / 2;
      /** The two sheets that show for as long as the leaf goes this way: the page beneath, and the one on its back. */
      let shown: { way: 1 | -1; beneath: Sheet; behind: Sheet | null } | null = null;
      const clear = () => {
        for (const sheet of [shown?.beneath, shown?.behind]) {
          sheet?.el.classList.remove('is-uncovered');
          if (sheet) sheet.el.style.clipPath = '';
        }
        shown = null;
        delete wrap.dataset.fold;
        root.classList.remove('is-folding');
      };

      return {
        reach: (way) => reachOf(paper, way),
        seen: paper.leaf / whole,
        draw: (other, way, turned) => {
          if (shown?.beneath.el !== other.el || shown.way !== way) {
            clear();
            shown = { way, beneath: other, behind: spread ? bookRef.current.back(way) : null };
            other.el.classList.add('is-uncovered');
            shown.behind?.el.classList.add('is-uncovered');
            wrap.dataset.fold = '';
            root.classList.add('is-folding');
          }
          const now = performance.now();
          const asked = heldAt(paper, hand ? seat.y + hand.row : height * BY_ITSELF, hand?.up);
          const share = now - drawnAt > 200 ? 1 : 1 - Math.exp((drawnAt - now) / FOLLOWS);
          held = { row: held.row + (asked.row - held.row) * share, lean: held.lean + (asked.lean - held.lean) * share };
          drawnAt = now;

          const crease = creaseOf(paper, turned, held);
          const gone = turned * whole;
          const cut = sideOf(seat, { ...crease, at: crease.at - Math.min(TUCK, gone) }, way);
          const corners = cut.map(([x, y]) => {
            const across = x - seat.x;
            return `${(mirrored ? seat.width - across : across).toFixed(2)}px ${(y - seat.y).toFixed(2)}px`;
          });
          other.el.style.clipPath = corners.length > 0 ? `polygon(${corners.join(',')})` : 'inset(100%)';

          const line = alongOf(crease);
          const before = times(line, moved(-paper.leaf - AROUND, -past));
          const face = times(undo(before), times(flipOf(crease), spine));
          place(cast, times(line, moved(-TUCK, -past)));
          place(near, before);
          place(shadow, face);
          place(leaf, face);
          // A narrow strip of paper bends as much as a wide one, in less room.
          const bend = 0.35 + 0.65 * ramp(gone, 0, 120);
          place(roll, times(times(undo(spine), line), [bend, 0, 0, 1, -TUCK, -past]));

          // As it leaves the page, or lies down on the one across, there is less and less to throw a shadow.
          const lifted = ramp(turned, 0, 0.05);
          const left = 1 - gone / paper.leaf;
          cast.style.opacity = (lifted * ramp(left, 0, 0.22)).toFixed(3);
          shadow.style.opacity = (spread ? lifted * ramp(left, 0, 0.2) : lifted).toFixed(3);
          roll.style.opacity = spread ? ramp(left, 0, 0.25).toFixed(3) : '1';
        },
        clear,
      };
    };

    return {
      lift,
      hold: (row, up = 0) => {
        hand = row === undefined ? null : { row, up };
      },
      rehearse: () => {
        const leaf = lift();
        const root = rootRef.current;
        const scrap = scrapRef.current;
        if (!leaf || !root || !scrap) return;
        const moments = [...REHEARSED];
        let raf = 0;
        enough = () => {
          enough = () => {};
          cancelAnimationFrame(raf);
          leaf.clear();
          root.classList.remove('is-rehearsing');
        };
        const next = () => {
          const moment = moments.shift();
          if (!moment) return enough();
          leaf.draw({ el: scrap, scroller: scrap, dir: 1 }, 1, moment[0]);
          scrap.style.clipPath = `polygon(${moment[1]})`;
          raf = requestAnimationFrame(next);
        };
        root.classList.add('is-rehearsing');
        // Not at once: what is done before a frame starts is painted over by the first thing done in it.
        raf = requestAnimationFrame(next);
      },
    };
  }, [pages, spread]);

  const { shade, gleam } = foldTones(light, dark);
  return (
    <div
      ref={rootRef}
      className="book-fold"
      style={{ '--fold-shade': shade.join(' '), '--fold-gleam': gleam.join(' ') } as CSSProperties}
      aria-hidden="true"
    >
      <div ref={scrapRef} className="book-fold-scrap">
        aaaa
      </div>
      <div ref={castRef} className="book-fold-cast" />
      <div ref={nearRef} className="book-fold-near">
        <div ref={shadowRef} className="book-fold-shadow" />
        <div ref={leafRef} className="book-fold-leaf">
          <div ref={printRef} className="book-fold-print">
            {children}
          </div>
          <div ref={rollRef} className="book-fold-roll" />
        </div>
      </div>
    </div>
  );
}
