/**
 * Turning pages. The page follows the finger one to one, keeps the finger's
 * speed when let go, and can be caught again halfway. Inside a chapter file
 * that is a scroll of its frame; from one file to the next, the two frames
 * slide side by side, so a reader cannot tell where files begin and end.
 *
 * Distances here are in "forward" pixels: positive goes on through the book,
 * whichever way the book reads.
 */
import { stretch } from './motion/expand.ts';
import { motionMode } from './motion/runtime.ts';
import { springMotion } from './motion/spring.ts';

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

export interface TurnHost {
  sheet: () => Sheet | null;
  /** The file before or after this one, once it is laid out and waiting. */
  neighbour: (way: 1 | -1) => Sheet | null;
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

  private paint(offset: number): void {
    this.offset = offset;
    const sheet = this.host.sheet();
    if (!sheet) return;
    const width = this.host.width();
    const rest = this.host.page() * width;
    const way: 1 | -1 = offset > 0 ? 1 : -1;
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
    const left = this.offset - way * this.host.width();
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
    this.offset = left;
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
    if (this.running && Math.abs(this.goal - this.offset) < this.host.width() / 2) this.rebase();
    this.stop();
    this.held = true;
  }

  /** How far the page already was from its place when the finger took it. */
  get grip(): number {
    return this.offset;
  }

  drag(offset: number): void {
    const width = this.host.width();
    this.paint(Math.max(-width, Math.min(width, offset)));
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
    this.animateTo(way * width, speed * 1000);
    if (way !== 0) return { turned: way, wanted: way };
    return { turned: 0, wanted: past !== 0 && !this.canMove(past) ? past : 0 };
  }

  /** Turns one page; false when there is no page that way (yet). */
  turn(way: 1 | -1, animate: boolean, by: TurnedBy = 'reader'): boolean {
    const overtaken = this.running;
    this.rebase();
    const width = this.host.width();
    if (!this.canMove(way)) {
      this.paint(0);
      if (overtaken) this.host.settled();
      return false;
    }
    this.by = by;
    // Tapping faster than pages can turn: only the last one is still seen moving.
    if (Math.abs(this.offset) > width) this.offset = -way * width * 0.35;
    if (!animate) {
      this.offset = way * width;
      this.finish(way);
      return true;
    }
    this.animateTo(way * width, 0);
    return true;
  }

  private finish(way: 1 | -1 | 0): void {
    this.running = false;
    if (way !== 0) this.land(way);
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
    const motion = springMotion(TURN, span === 0 ? 0 : speed / span);
    this.goal = goal;
    this.running = true;
    const startedAt = performance.now();
    const step = (now: number) => {
      const t = Math.max(0, now - startedAt) / 1000;
      const p = calm ? 1 - Math.pow(1 - Math.min(1, t / 0.24), 3) : motion.position(t);
      const at = from + span * p;
      // A hard flick would carry the page past its place and show a sliver of the next.
      const over = span > 0 ? at >= goal : at <= goal;
      if (over || Math.abs(goal - at) < 1 || t > 1.5) {
        this.finish(way);
        return;
      }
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
