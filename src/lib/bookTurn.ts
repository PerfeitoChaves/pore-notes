/**
 * Turning pages. The page follows the finger one to one, keeps the finger's
 * speed when let go, and can be caught again halfway. Inside a chapter file
 * that is a scroll of its frame; from one file to the next, the two frames
 * slide side by side, so a reader cannot tell where files begin and end.
 *
 * For who prefers paper the page is a leaf that folds over instead. That takes
 * two pages on screen at once: a frame of the next file shows one of them when
 * the turn goes there, and otherwise a second copy of this file does.
 *
 * Distances here are in "forward" pixels: positive goes on through the book,
 * whichever way the book reads.
 */
import { stretch } from './motion/expand.ts';
import { motionMode } from './motion/runtime.ts';
import { SNAPPY_RESPONSE_SCALE, springMotion, type SpringMotion } from './motion/spring.ts';

/** A chapter file laid out in its frame. */
export interface Sheet {
  /** What slides when a turn crosses into another file. */
  el: HTMLElement;
  /** The frame's scrolling element. */
  scroller: Element;
  /** 1 when its pages run to the right, -1 to the left. */
  dir: 1 | -1;
}

/** Who asked for a turn: the reader, or the voice that reads aloud to them. */
export type TurnedBy = 'reader' | 'voice';

/** A page that turns as a leaf folding over. How it looks is not known here. */
export interface Leaf {
  /** How far the finger goes for the leaf to turn whole, onwards (1) or back (-1), px. */
  reach: (way: 1 | -1) => number;
  /** How much of a turn is seen, 0 to 1: past that the leaf has left the screen, and nobody waits for the rest. */
  seen: number;
  /**
   * Shows the leaf `turned` this much: 0 lies on its page, 1 has gone over. Onwards the page on
   * screen is the leaf, and `other` what is under it. Back it is the other way round.
   */
  draw: (other: Sheet, way: 1 | -1, turned: number) => void;
  /** Leaves nothing of it on screen. */
  clear: () => void;
}

export interface TurnHost {
  sheet: () => Sheet | null;
  /** The file before or after this one, once it is laid out and waiting. */
  neighbour: (way: 1 | -1) => Sheet | null;
  /** How leaves fold, when pages turn that way. */
  leaf: () => Leaf | null;
  /** The second copy of this file, once it is laid out page for page like the first. */
  double: () => Sheet | null;
  page: () => number;
  pageCount: () => number;
  width: () => number;
  /** 1 when the next file comes from the right. */
  bookDir: () => 1 | -1;
  /** Moves what is drawn over the page (pins, the ribbon) along with it. */
  shift: (px: number) => void;
  /** The page `way` of this one is now the page being read. */
  landed: (way: 1 | -1, crossed: boolean, by: TurnedBy) => void;
  /** Everything is still again. */
  settled: () => void;
}

/** A page flicked faster than this (px/ms) turns, however short the way. */
const FLICK = 0.3;
/** How far ahead (ms) a released page is thrown before choosing where it lands. */
const THROW = 160;
/** No bounce, and still within half a second: the next tap may already be on its way. */
const TURN = { damping: 1, response: 0.32 };
/** A leaf takes this long to go all the way over, s. */
const LEAF = 0.46;
/** The most a turn goes on from one frame to the next, ms. On a phone that stumbles it waits, or it would never be seen. */
const STUMBLE = 50;

/**
 * Paper has some weight: a leaf gathers speed before it flies, and lies down without a knock. Let go
 * by a finger it goes on at the finger's speed `v0` (in times what is left to go, a second). It is
 * down on time, unlike a spring, which would take as long again over the last few px.
 */
function leafMotion(v0: number, share: number): SpringMotion {
  const pace = motionMode() === 'snappy' ? SNAPPY_RESPONSE_SCALE : 1;
  // Thrown harder than this it could only get there by coming back.
  const time = Math.min(LEAF * pace * (0.6 + 0.4 * Math.min(1, share)), v0 > 0 ? 4 / v0 : Infinity);
  // Its speed is (1 - s)²·(u + k·s), with s the share of the time gone by: `u` at first, none at the end.
  const u = v0 * time;
  const k = 12 - 4 * u;
  return {
    position: (t) => {
      const s = Math.min(1, t / time);
      return s * (u + s * ((k - 2 * u) / 2 + s * ((u - 2 * k) / 3 + (s * k) / 4)));
    },
    velocity: (t) => {
      const s = Math.min(1, t / time);
      return ((1 - s) * (1 - s) * (u + k * s)) / time;
    },
  };
}

export class PageTurner {
  private host: TurnHost;
  private offset = 0;
  private raf = 0;
  private goal = 0;
  private running = false;
  private held = false;
  /** Whose the turn in progress is: it may land only once the other has moved on. */
  private by: TurnedBy = 'reader';
  private shown: Sheet | null = null;
  /** What a leaf would uncover on each side of this page. Decided once, for as long as the page is on the move. */
  private sides: { leaf: Leaf; next: Sheet | null; prev: Sheet | null } | null = null;
  /** The side a leaf is being shown on. */
  private side: 1 | -1 | 0 = 0;
  /** How fast the page moves by itself, px a second. */
  private speed = 0;
  /** The leaf under the finger was at rest when it was taken, and not caught on its way. */
  private fresh = true;

  constructor(host: TurnHost) {
    this.host = host;
  }

  /** A turn is in progress: moving by itself or under the finger. */
  get busy(): boolean {
    return this.running || this.held;
  }

  private canMove(way: 1 | -1): 'page' | 'file' | null {
    const page = this.host.page() + way;
    if (page >= 0 && page < this.host.pageCount()) return 'page';
    return this.host.neighbour(way) ? 'file' : null;
  }

  /** What a leaf turned that way has beside it; none when the page slides. */
  private beside(way: 1 | -1): Sheet | null {
    if (!this.sides) {
      const leaf = this.host.leaf();
      if (!leaf) return null;
      const side = (to: 1 | -1) => {
        const kind = this.canMove(to);
        return kind === 'page' ? this.host.double() : kind === 'file' ? this.host.neighbour(to) : null;
      };
      this.sides = { leaf, next: side(1), prev: side(-1) };
    }
    return way === 1 ? this.sides.next : this.sides.prev;
  }

  /** How far the page goes for a whole turn that way. */
  private reach(way: 1 | -1): number {
    return this.beside(way) ? this.sides!.leaf.reach(way) : this.host.width();
  }

  /** How much of that is made out of sight: the end of the way there, and the start of the way back. */
  private unseen(way: 1 | -1): number {
    return this.beside(way) ? (1 - this.sides!.leaf.seen) * this.reach(way) : 0;
  }

  private fold(sheet: Sheet, other: Sheet, way: 1 | -1, offset: number): void {
    const { leaf } = this.sides!;
    const width = this.host.width();
    const page = this.host.page();
    if (this.side !== way) {
      this.side = way;
      sheet.el.style.transform = '';
      sheet.scroller.scrollLeft = sheet.dir * page * width;
      this.host.shift(0);
      // The other file is already open at its nearest page.
      if (this.canMove(way) === 'page') other.scroller.scrollLeft = other.dir * (page + way) * width;
    }
    const share = Math.min(1, Math.abs(offset) / leaf.reach(way));
    leaf.draw(other, way, way === 1 ? share : 1 - share);
  }

  private putLeafDown(): void {
    if (this.side !== 0) this.sides?.leaf.clear();
    this.side = 0;
    this.sides = null;
  }

  private paint(offset: number): void {
    this.offset = offset;
    const sheet = this.host.sheet();
    if (!sheet) return;
    const width = this.host.width();
    const rest = this.host.page() * width;
    const way: 1 | -1 = offset > 0 ? 1 : -1;
    const beside = offset === 0 ? null : this.beside(way);
    if (beside) {
      this.fold(sheet, beside, way, offset);
      return;
    }
    if (offset === 0) this.putLeafDown();
    else if (this.side !== 0) {
      this.sides?.leaf.clear();
      this.side = 0;
    }
    const kind = offset === 0 ? 'page' : this.canMove(way);
    const other = kind === 'file' ? this.host.neighbour(way) : null;
    if (this.shown && this.shown !== other) {
      this.shown.el.classList.remove('is-passing');
      this.shown.el.style.transform = '';
      this.shown = null;
    }
    if (kind === 'page') {
      sheet.el.style.transform = '';
      sheet.scroller.scrollLeft = sheet.dir * (rest + offset);
      this.host.shift(-sheet.dir * offset);
      return;
    }
    const side = this.host.bookDir();
    sheet.scroller.scrollLeft = sheet.dir * rest;
    // Past the covers there is nothing to show: the page gives a little and comes back.
    const moved = other ? offset : way * stretch(Math.abs(offset), width);
    sheet.el.style.transform = `translate3d(${-side * moved}px, 0, 0)`;
    this.host.shift(-side * moved);
    if (other) {
      this.shown = other;
      other.el.classList.add('is-passing');
      other.el.style.transform = `translate3d(${side * (way * width - moved)}px, 0, 0)`;
    }
  }

  /** The page being moved to becomes the page; what is left of the way is kept. */
  private land(way: 1 | -1): void {
    const crossed = this.canMove(way) === 'file';
    const was = this.reach(this.offset > 0 ? 1 : -1);
    const left = this.offset / was - way;
    this.putLeafDown();
    if (crossed) {
      const sheet = this.host.sheet();
      if (sheet) sheet.el.style.transform = '';
      if (this.shown) {
        this.shown.el.classList.remove('is-passing');
        this.shown.el.style.transform = '';
        this.shown = null;
      }
    }
    this.host.landed(way, crossed, this.by);
    // A leaf has not as far to go on one side of the page as on the other: what is kept is its share.
    const reach = Math.abs(left) < 1e-6 ? 0 : this.reach(left > 0 ? 1 : -1);
    this.offset = left * reach;
    this.speed *= reach / was;
  }

  private stop(): void {
    cancelAnimationFrame(this.raf);
    this.running = false;
  }

  /** Ends whatever is moving, at once and in place. */
  cancel(): void {
    this.stop();
    this.held = false;
    if (this.offset !== 0) this.paint(0);
    else this.putLeafDown();
  }

  /** Ends a turn still in flight at once, on the page it was going to. */
  arrive(): void {
    if (!this.running) return;
    this.stop();
    this.finish(this.goal === 0 ? 0 : this.goal > 0 ? 1 : -1);
  }

  /** Lands a turn still in flight, keeping the page where it is on screen. */
  private rebase(): void {
    if (!this.running) return;
    this.stop();
    if (this.goal !== 0) this.land(this.goal > 0 ? 1 : -1);
  }

  /** The finger takes hold of the page, even in mid-turn. */
  grab(): void {
    if (this.running && this.goal !== 0 && this.offset / this.goal > 0.5) this.rebase();
    this.stop();
    this.held = true;
    this.fresh = this.offset === 0;
  }

  /** How far the page already was from its place when the finger took it. */
  get grip(): number {
    return this.offset;
  }

  drag(offset: number): void {
    // Put down and lifted on the other side: that is another leaf.
    if (offset * this.offset <= 0) this.fresh = true;
    // One that comes back starts right at the edge of the screen, or a finger would pull at nothing.
    const at = offset < 0 && this.fresh ? offset - this.unseen(-1) : offset;
    const most = this.reach(at > 0 ? 1 : -1);
    this.paint(Math.max(-most, Math.min(most, at)));
  }

  /**
   * Lets go after `moved` px, at `speed` px/ms (forward is positive). Tells
   * which way the page went, or which way it would have gone had there been
   * a page there.
   */
  release(moved: number, speed: number): { turned: 1 | -1 | 0; wanted: 1 | -1 | 0 } {
    this.held = false;
    this.by = 'reader';
    const width = this.host.width();
    const thrown = this.offset + speed * THROW;
    let way: 1 | -1 | 0 = 0;
    if (Math.abs(speed) > FLICK) {
      // Flicked back the way it came: the reader changed their mind.
      if (Math.sign(speed) === Math.sign(moved)) way = speed > 0 ? 1 : -1;
    } else if (Math.abs(thrown) > width / 2) {
      way = thrown > 0 ? 1 : -1;
    }
    const wanted = way;
    // Held back by the edge the page moves less than the finger did: a clear pull still counts.
    const past = wanted !== 0 ? wanted : Math.abs(moved) > width / 4 ? (moved > 0 ? 1 : -1) : 0;
    if (way !== 0 && !this.canMove(way)) way = 0;
    this.animateTo(way === 0 ? 0 : way * this.reach(way), speed * 1000);
    if (way !== 0) return { turned: way, wanted: way };
    return { turned: 0, wanted: past !== 0 && !this.canMove(past) ? past : 0 };
  }

  /** Turns one page; false when there is no page that way (yet). */
  turn(way: 1 | -1, animate: boolean, by: TurnedBy = 'reader'): boolean {
    const overtaken = this.running;
    this.rebase();
    if (!this.canMove(way)) {
      this.paint(0);
      if (overtaken) this.host.settled();
      return false;
    }
    this.by = by;
    // Tapping faster than pages can turn: only the last one is still seen moving.
    const back = this.reach(way === 1 ? -1 : 1);
    if (Math.abs(this.offset) > back) this.offset = -way * back * 0.35;
    if (!animate) {
      this.finish(way);
      return true;
    }
    if (this.offset === 0 && way === -1) this.offset = -this.unseen(-1);
    // A leaf still in the air is not stopped for the next one to start.
    this.animateTo(way * this.reach(way), overtaken && this.beside(way) ? this.speed : 0);
    return true;
  }

  private finish(way: 1 | -1 | 0): void {
    this.running = false;
    if (way !== 0) {
      this.offset = way * this.reach(way);
      this.land(way);
    }
    this.paint(0);
    this.host.settled();
  }

  private animateTo(goal: number, speed: number): void {
    const from = this.offset;
    const span = goal - from;
    const way: 1 | -1 | 0 = goal === 0 ? 0 : goal > 0 ? 1 : -1;
    const mode = motionMode();
    if (mode === 'off' || Math.abs(span) < 0.5) {
      this.finish(way);
      return;
    }
    const calm = mode === 'calm';
    const side = way !== 0 ? way : from > 0 ? 1 : -1;
    const motion = this.beside(side)
      ? leafMotion(speed / span, Math.abs(span) / this.reach(side))
      : springMotion(TURN, speed / span);
    const near = Math.max(1, way === 1 ? this.unseen(1) : 0);
    this.goal = goal;
    this.running = true;
    let last = performance.now();
    let t = 0;
    const step = (now: number) => {
      t += Math.min(STUMBLE, Math.max(0, now - last)) / 1000;
      last = now;
      const p = calm ? 1 - Math.pow(1 - Math.min(1, t / 0.24), 3) : motion.position(t);
      const at = from + span * p;
      // A hard flick would carry the page past its place and show a sliver of the next.
      const over = span > 0 ? at >= goal : at <= goal;
      if (over || Math.abs(goal - at) < near || t > 1.5) {
        this.finish(way);
        return;
      }
      this.speed = span * motion.velocity(t);
      this.paint(at);
      this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  }
}

/** The finger's speed over its last moments, px/ms. */
export class SpeedMeter {
  private points: Array<{ t: number; x: number }> = [];

  reset(t: number, x: number): void {
    this.points = [{ t, x }];
  }

  add(t: number, x: number): void {
    this.points.push({ t, x });
    while (this.points.length > 2 && t - this.points[0].t > 90) this.points.shift();
  }

  /** 0 when the finger rested before lifting. */
  speed(now: number): number {
    const first = this.points[0];
    const last = this.points[this.points.length - 1];
    if (!first || !last || now - last.t > 70 || last.t - first.t < 1) return 0;
    return (last.x - first.x) / (last.t - first.t);
  }
}
