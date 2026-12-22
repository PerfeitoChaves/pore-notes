/**
 * How pages replace each other, as one continuous shot: a page grows out of
 * the card, row or icon that opened it, and goes back into it when it closes.
 *
 * The page that leaves is React's own old DOM node, picked up after React lets
 * go of it and kept on screen (inert) until the motion ends. Every transition
 * is a single number, `p`: 0 is "back in its source", 1 is "fully open". So a
 * page caught halfway knows where it is and how fast it moves, and turning
 * back simply continues from there.
 *
 * Openers say what they open with `data-opens="note:<id>"`, `folder:<id>` or
 * `screen:<name>`. A value that starts with "*" opens a page whose id is not
 * known beforehand ("*new", "*calendar").
 */
import { expandFrame, ramp, type Box } from './expand.ts';
import { springMotion, settleTime, type SpringName } from './spring.ts';
import { springSpec, springsOn } from './runtime.ts';

/* ───────────────────────── Names ───────────────────────── */

/** The stage key ("stage:note:<id>:note:edit") without the parts that are only views of the page. */
export function pageIdOf(stageKey: string | null): string | null {
  if (!stageKey) return null;
  const [, kind, id] = stageKey.split(':');
  if (kind === 'note' || kind === 'locked') return `note:${id}`;
  if (kind === 'folder') return `folder:${id}`;
  if (kind === 'library') return `screen:${id}`;
  if (kind === 'myday') return 'screen:myday';
  return null;
}

/* ───────────────────────── What was clicked ───────────────────────── */

interface Opener {
  opens: string;
  box: Box;
  radius: number;
  /** Tabs sit side by side, so their pages do too. */
  tab: { index: number; from: number } | null;
  /** A breadcrumb: the page it opens is the one this page sits in. */
  up: boolean;
  /** Which one it is, among the things that open the same page. */
  nth: number;
  at: number;
}

let lastOpener: Opener | null = null;
const OPENER_LIFE_MS = 1500;

function boxOf(rect: DOMRect): Box {
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

function radiusOf(el: Element): number {
  const value = parseFloat(getComputedStyle(el).borderTopLeftRadius);
  return Number.isFinite(value) ? value : 0;
}

function openerSelector(opens: string): string {
  return `[data-opens="${CSS.escape(opens)}"]`;
}

function rememberOpener(e: MouseEvent): void {
  const target = e.target instanceof Element ? e.target : null;
  const el = target?.closest<HTMLElement>('[data-opens]');
  if (!el) return;
  const opens = el.dataset.opens ?? '';
  const box =
    el instanceof HTMLCanvasElement
      ? { left: e.clientX - 12, top: e.clientY - 12, width: 24, height: 24 }
      : boxOf(el.getBoundingClientRect());
  const tabs = el.closest('[role="tablist"]');
  let tab: Opener['tab'] = null;
  if (tabs) {
    const all = Array.from(tabs.querySelectorAll<HTMLElement>('[data-opens]'));
    const from = all.findIndex((t) => t.closest('.is-active') !== null);
    tab = { index: all.indexOf(el), from };
  }
  const same = document.querySelectorAll(openerSelector(opens));
  lastOpener = {
    opens,
    box,
    radius: radiusOf(el),
    tab,
    up: el.closest('.breadcrumbs') !== null,
    nth: Array.from(same).indexOf(el),
    at: performance.now(),
  };
}

/* ───────────────────────── Shapes ───────────────────────── */

type Shape =
  | { kind: 'expand'; source: Box; radius: number }
  /** Sideways, one page over the other: history and tabs. `side` is where the upper page waits. */
  | { kind: 'slide'; side: 1 | -1 }
  /** No source on screen: up from slightly smaller, in the middle. */
  | { kind: 'zoom' };

interface Size {
  width: number;
  height: number;
}

const px = (v: number) => `${Math.round(v * 100) / 100}px`;

function upperFrame(shape: Shape, size: Size, p: number): Keyframe {
  if (shape.kind === 'slide') {
    return {
      transform: `translate(${px(Math.round((1 - p) * size.width * shape.side))}, 0px) scale(1)`,
      clipPath: `inset(0px 0px 0px 0px round ${px(28 * (1 - ramp(p, 0.6, 1)))})`,
      opacity: 1,
    };
  }
  if (shape.kind === 'zoom') {
    const scale = 0.88 + 0.12 * p;
    return {
      transform: `translate(${px((size.width * (1 - scale)) / 2)}, ${px((size.height * (1 - scale)) / 2)}) scale(${scale})`,
      clipPath: `inset(0px 0px 0px 0px round ${px(28 * (1 - ramp(p, 0.4, 1)))})`,
      opacity: ramp(p, 0, 0.55),
    };
  }
  const f = expandFrame(shape.source, shape.radius, size.width, size.height, p);
  return {
    transform: `translate(${px(f.x)}, ${px(f.y)}) scale(${f.scale})`,
    clipPath: `inset(0px ${px(f.cutX)} ${px(f.cutBottom)} ${px(f.cutX)} round ${px(f.radius)})`,
    opacity: f.opacity,
  };
}

/** The covered page makes room: a quarter of the way along on a slide, a step back otherwise. */
function lowerFrame(shape: Shape, size: Size, p: number): Keyframe {
  if (shape.kind === 'slide') {
    return { transform: `translate(${px(-0.25 * p * size.width * shape.side)}, 0px) scale(1)` };
  }
  const scale = 1 - 0.06 * p;
  return {
    transform: `translate(${px((size.width * (1 - scale)) / 2)}, ${px((size.height * (1 - scale)) / 2)}) scale(${scale})`,
  };
}

/* ───────────────────────── One run at a time ───────────────────────── */

interface Run {
  shape: Shape;
  upperId: string | null;
  lowerId: string | null;
  from: number;
  to: 0 | 1;
  v0: number;
  spring: SpringName;
  /** Its currentTime says how far along the run is. */
  clock: Animation;
  end: () => void;
}

let run: Run | null = null;

/** Where the running transition is, and how fast (p per second). */
function progressNow(): { p: number; velocity: number } | null {
  if (!run) return null;
  const t = Math.max(0, Number(run.clock.currentTime ?? 0) / 1000);
  const motion = springMotion(springSpec(run.spring), run.v0);
  const span = run.to - run.from;
  return { p: run.from + span * motion.position(t), velocity: span * motion.velocity(t) };
}

/* ───────────────────────── The page that leaves ───────────────────────── */

export interface LeavingPage {
  node: HTMLElement;
  box: DOMRect;
  scrolls: { el: Element; top: number; left: number }[];
  /** The workspace carries the page's own theme; the old page keeps the old one. */
  theme: { className: string; data: [string, string][]; style: string } | null;
}

/** Elements scrolled since the page opened (scroll does not bubble, so it is caught on the way down). */
const scrolled = new Set<Element>();

/** Past this many elements, laying the old page out again costs more than it is worth. */
const MAX_OLD_PAGE = 5000;

/** Call right before React replaces the page (getSnapshotBeforeUpdate). */
export function captureLeavingPage(node: HTMLElement): LeavingPage | null {
  if (!springsOn()) return null;
  const workspace = node.closest<HTMLElement>('.workspace');
  const scrolls = Array.from(scrolled)
    .filter((el) => node.contains(el))
    .map((el) => ({ el, top: el.scrollTop, left: el.scrollLeft }));
  scrolled.clear();
  return {
    node,
    box: node.getBoundingClientRect(),
    scrolls,
    theme: workspace && {
      className: workspace.className,
      data: Array.from(workspace.attributes)
        .filter((a) => a.name.startsWith('data-'))
        .map((a) => [a.name, a.value]),
      style: workspace.getAttribute('style') ?? '',
    },
  };
}

/** Frames and players would start over when their node moves, so a still box stands in for them. */
function freeze(node: HTMLElement): void {
  for (const el of Array.from(node.querySelectorAll('iframe, embed, object, video, audio'))) {
    const box = document.createElement('div');
    box.className = el.className;
    box.style.cssText = el.getAttribute('style') ?? '';
    el.replaceWith(box);
  }
}

/** Puts the old page back on screen as a picture of itself: no focus, no clicks, no animations. */
function mountGhost(leaving: LeavingPage, stage: HTMLElement): HTMLElement | null {
  const { node, box, scrolls, theme } = leaving;
  if (node.isConnected || box.width === 0 || box.height === 0) return null;
  if (node.getElementsByTagName('*').length > MAX_OLD_PAGE) return null;
  const origin = stage.getBoundingClientRect();
  const ghost = document.createElement('div');
  if (theme) {
    ghost.className = theme.className;
    for (const [name, value] of theme.data) ghost.setAttribute(name, value);
    ghost.style.cssText = theme.style;
  }
  ghost.classList.add('stage-ghost');
  ghost.inert = true;
  ghost.setAttribute('aria-hidden', 'true');
  // Sideways, the stage only moves when the side panel slides, and that motion starts it off
  // from exactly where it was: so the old page is already in place.
  ghost.style.left = '0px';
  ghost.style.top = px(box.top - origin.top);
  ghost.style.width = px(box.width);
  ghost.style.height = px(box.height);
  freeze(node);
  for (const animation of node.getAnimations?.() ?? []) animation.cancel();
  ghost.append(node);
  stage.append(ghost);
  for (const { el, top, left } of scrolls) {
    el.scrollTop = top;
    el.scrollLeft = left;
  }
  return ghost;
}

/**
 * The last pages that were covered, so the back gesture can show what is
 * behind before anything is decided. Only where such a gesture exists.
 */
const covered = new Map<string, LeavingPage>();
const COVERED_MAX = 3;

function keepCovered(id: string, page: LeavingPage): void {
  if (!window.matchMedia('(pointer: coarse)').matches) return;
  covered.delete(id);
  covered.set(id, page);
  const oldest = covered.keys().next().value;
  if (covered.size > COVERED_MAX && oldest !== undefined) covered.delete(oldest);
}

/* ───────────────────────── Where pages came from ───────────────────────── */

interface Origin {
  fromId: string;
  opens: string | null;
  nth: number;
  shape: Shape;
  /** Where each scrolled part of the page underneath was. */
  scrolls: { path: string; index: number; top: number }[];
}

/** Keyed by the page that was opened. */
const origins = new Map<string, Origin>();

function rememberScrolls(leaving: LeavingPage): Origin['scrolls'] {
  return leaving.scrolls.flatMap(({ el, top }) => {
    const name = el.classList[0];
    if (!name || top <= 0) return [];
    const path = `.${CSS.escape(name)}`;
    return [{ path, index: Array.from(leaving.node.querySelectorAll(path)).indexOf(el), top }];
  });
}

function visibleBox(el: Element, within: DOMRect): Box | null {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  const inside =
    rect.bottom > within.top &&
    rect.top < within.bottom &&
    rect.right > within.left &&
    rect.left < within.right;
  return inside ? boxOf(rect) : null;
}

/**
 * The thing on screen that opens a page, for the page to go back into: the
 * very one that was tapped if it is still there, else another that opens the
 * same page (on the page now showing first, then around it).
 */
function findOpener(origin: Origin, id: string, page: HTMLElement): { box: Box; el: HTMLElement } | null {
  const inPage = page.getBoundingClientRect();
  const screen = new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  // The "new page" button is not where a page lives: its row or card is.
  const names = origin.opens && origin.opens !== '*new' ? [origin.opens, id] : [id];
  for (const name of new Set(names)) {
    const all = Array.from(document.querySelectorAll<HTMLElement>(openerSelector(name)));
    let around: { box: Box; el: HTMLElement } | null = null;
    for (const el of [all[origin.nth], ...all]) {
      if (!el || el.closest('.stage-ghost, [role="tablist"], .breadcrumbs')) continue;
      const inside = page.contains(el);
      const box = visibleBox(el, inside ? inPage : screen);
      if (box && inside) return { box, el };
      if (box) around ??= { box, el };
    }
    if (around) return around;
  }
  return null;
}

function toStage(box: Box, stage: { left: number; top: number }): Box {
  return { ...box, left: box.left - stage.left, top: box.top - stage.top };
}

/* ───────────────────────── Playing ───────────────────────── */

/** Sent when pages stop moving, for whatever measures where things are on them. */
export const STAGE_REST = 'pore:stage-rest';

/** Whether pages are changing right now, so positions on them mean nothing yet. */
export function stageMoves(): boolean {
  return run !== null || peek !== null;
}

const FRAME_MS = 1000 / 60;

interface PlayOptions {
  shape: Shape;
  upper: HTMLElement | null;
  lower: HTMLElement | null;
  ghost: HTMLElement | null;
  stage: HTMLElement;
  size: Size;
  upperId: string | null;
  lowerId: string | null;
  from: number;
  to: 0 | 1;
  velocity: number;
  spring: SpringName;
  /** The card or icon the page lands in: it gives a little when it arrives. */
  landing?: HTMLElement | null;
}

function mountDim(stage: HTMLElement, width: number): HTMLElement {
  const dim = document.createElement('div');
  dim.className = 'stage-dim';
  dim.setAttribute('aria-hidden', 'true');
  dim.style.width = px(width);
  stage.append(dim);
  return dim;
}

function play(o: PlayOptions): void {
  const spec = springSpec(o.spring);
  const span = o.to - o.from;
  const v0 = Math.abs(span) > 0.001 ? Math.max(-40, Math.min(40, o.velocity / span)) : 0;
  const motion = springMotion(spec, v0);
  const duration = Math.max(FRAME_MS * 2, settleTime(spec, v0, 0.0015) * 1000);
  const steps = Math.ceil(duration / FRAME_MS);
  const at = Array.from({ length: steps + 1 }, (_, i) =>
    i === steps ? o.to : Math.min(1, Math.max(0, o.from + span * motion.position((duration * i) / steps / 1000))),
  );

  const dim = mountDim(o.stage, Math.max(o.size.width, o.ghost?.offsetWidth ?? 0));

  const options: KeyframeAnimationOptions = { duration, easing: 'linear', fill: 'both' };
  const animations: Animation[] = [
    dim.animate(
      at.map((p) => ({ opacity: p })),
      options,
    ),
  ];
  if (o.upper) {
    o.upper.dataset.stageLayer = 'upper';
    animations.push(
      o.upper.animate(
        at.map((p) => upperFrame(o.shape, o.size, p)),
        options,
      ),
    );
  }
  if (o.lower) {
    o.lower.dataset.stageLayer = 'lower';
    animations.push(
      o.lower.animate(
        at.map((p) => lowerFrame(o.shape, o.size, p)),
        options,
      ),
    );
  }
  o.stage.dataset.moving = o.shape.kind;

  const clock = animations[0];
  let ended = false;
  const mine: Run = {
    shape: o.shape,
    upperId: o.upperId,
    lowerId: o.lowerId,
    from: o.from,
    to: o.to,
    v0,
    spring: o.spring,
    clock,
    end: () => {
      if (ended) return;
      ended = true;
      for (const animation of animations) animation.cancel();
      dim.remove();
      o.ghost?.remove();
      for (const el of [o.upper, o.lower]) if (el) delete el.dataset.stageLayer;
      if (run === mine) {
        run = null;
        delete o.stage.dataset.moving;
        window.dispatchEvent(new Event(STAGE_REST));
      }
    },
  };
  run = mine;
  clock.addEventListener('finish', mine.end);

  if (o.landing && o.to === 0) {
    // By now the page is nearly in: the card takes the hit and springs back.
    const hit = at.findIndex((p) => p < 0.06);
    const bounce = springMotion(springSpec('bounce'));
    o.landing.animate(
      Array.from({ length: 24 }, (_, i) => ({ scale: String(0.96 + 0.04 * bounce.position(i / 40)) })),
      { duration: 575, delay: Math.max(0, hit) * FRAME_MS },
    );
  }
}

/* ───────────────────────── The back gesture, before it commits ───────────────────────── */

interface Peek {
  id: string;
  el: HTMLElement;
  stage: HTMLElement;
  size: Size;
  shape: Shape;
  p: number;
  behind: { id: string; ghost: HTMLElement; dim: HTMLElement } | null;
}

let peek: Peek | null = null;

function clearPeek(): void {
  if (!peek) return;
  const { el, stage, behind } = peek;
  for (const name of ['transform', 'clip-path', 'opacity']) el.style.removeProperty(name);
  delete el.dataset.stageLayer;
  behind?.ghost.remove();
  behind?.dim.remove();
  delete stage.dataset.moving;
  peek = null;
}

/**
 * The finger is pulling the page back (0 = untouched, 1 = as far as it goes).
 * `behindId` is the page back would return to: a picture of it shows
 * underneath if it is still at hand. Null keeps it covered.
 */
export function peekBack(progress: number, stageKey: string, behindId: string | null): void {
  if (!springsOn()) return;
  const id = pageIdOf(stageKey);
  const el = document.querySelector<HTMLElement>('.workspace-stage-split > .stage-motion-wrap');
  const stage = el?.parentElement;
  if (!id || !el || !stage) return;
  if (!peek || peek.el !== el) {
    run?.end();
    clearPeek();
    const size = { width: el.offsetWidth, height: el.offsetHeight };
    const page = behindId ? covered.get(behindId) : undefined;
    const ghost = page ? mountGhost(page, stage) : null;
    peek = {
      id,
      el,
      stage,
      size,
      shape: origins.get(id)?.shape ?? { kind: 'slide', side: 1 },
      p: 1,
      behind: ghost && behindId ? { id: behindId, ghost, dim: mountDim(stage, size.width) } : null,
    };
    el.dataset.stageLayer = 'upper';
    if (ghost) ghost.dataset.stageLayer = 'lower';
    stage.dataset.moving = ghost ? peek.shape.kind : 'peek';
  }
  const { shape, size, behind } = peek;
  // It gives, but does not go: past this point only letting go decides.
  peek.p = 1 - Math.min(1, Math.max(0, progress)) * 0.32;
  Object.assign(el.style, upperFrame(shape, size, peek.p));
  if (!behind) return;
  Object.assign(behind.ghost.style, lowerFrame(shape, size, peek.p));
  behind.dim.style.opacity = String(peek.p);
}

/** The finger went back to the edge: the page returns to its place. */
export function cancelPeek(): void {
  if (!peek) return;
  const { el, stage, size, shape, p, id, behind } = peek;
  clearPeek();
  if (!springsOn()) return;
  if (behind) stage.append(behind.ghost);
  play({
    shape,
    upper: el,
    lower: behind?.ghost ?? null,
    ghost: behind?.ghost ?? null,
    stage,
    size,
    upperId: id,
    lowerId: behind?.id ?? null,
    from: p,
    to: 1,
    velocity: 0,
    spring: 'handoff',
  });
}

/* ───────────────────────── Changing pages ───────────────────────── */

/** The page underneath was there all along: it does not draw itself in again. */
function skipEntrances(page: HTMLElement): void {
  for (const animation of page.getAnimations({ subtree: true })) {
    if (animation.effect?.getComputedTiming().endTime !== Infinity) animation.finish();
  }
}

export interface PageChange {
  from: string | null;
  to: string;
  leaving: LeavingPage | null;
  entering: HTMLElement;
  /** Set when the user moved through the history. */
  direction: 'back' | 'forward' | null;
}

/**
 * Plays the change from one page to another. Returns false when it has nothing
 * to say (the same page in another view, motion off), so the caller can do
 * something simpler.
 */
export function playPageChange({ from, to, leaving, entering, direction }: PageChange): boolean {
  const now = progressNow();
  const before = run;
  const pulled = peek;
  const stage = entering.parentElement;
  const fromId = pageIdOf(from);
  const toId = pageIdOf(to);
  if (!springsOn() || !stage || !fromId || !toId || fromId === toId) {
    run?.end();
    clearPeek();
    return false;
  }

  const opener = lastOpener && performance.now() - lastOpener.at < OPENER_LIFE_MS ? lastOpener : null;
  lastOpener = null;
  const known = origins.get(fromId);
  const tapped = opener && (opener.opens === toId || opener.opens.startsWith('*')) ? opener : null;
  const tab = tapped?.tab && tapped.tab.from >= 0 && tapped.tab.from !== tapped.tab.index ? tapped.tab : null;
  // Going back is going to the page this one came out of, however the user got there.
  const returning =
    !tab && direction !== 'forward' && (known?.fromId === toId || direction === 'back' || Boolean(tapped?.up));

  run?.end();
  clearPeek();
  const box = entering.getBoundingClientRect();
  const size = { width: box.width, height: box.height };
  if (size.width === 0 || size.height === 0) return false;

  if (returning && known?.fromId === toId) {
    for (const { path, index, top } of known.scrolls) {
      const el = entering.querySelectorAll(path)[index];
      if (el) el.scrollTop = top;
    }
  }
  if (returning) skipEntrances(entering);
  const ghost = leaving && mountGhost(leaving, stage);
  const stageBox = entering.getBoundingClientRect();

  // The page itself is back on screen, or its picture is about to be out of date.
  covered.delete(toId);
  if (leaving && !returning) keepCovered(fromId, leaving);

  if (returning) {
    const from = origins.get(fromId);
    origins.delete(fromId);
    let shape: Shape = { kind: 'slide', side: 1 };
    let landing: HTMLElement | null = null;
    if (from?.fromId === toId && from.shape.kind !== 'slide') {
      const target = findOpener(from, fromId, entering);
      shape = target
        ? { kind: 'expand', source: toStage(target.box, stageBox), radius: radiusOf(target.el) }
        : { kind: 'zoom' };
      landing = target?.el ?? null;
    } else if (from?.fromId === toId) {
      shape = from.shape;
    }
    // Turned back mid-flight (or let go of a back gesture): carry on from there.
    const caught = before && now && before.upperId === fromId ? now : null;
    play({
      shape: caught && before ? (shape.kind === before.shape.kind ? shape : before.shape) : shape,
      upper: ghost,
      lower: entering,
      ghost,
      stage,
      size,
      upperId: fromId,
      lowerId: toId,
      from: caught ? Math.min(1, caught.p) : (pulled?.p ?? 1),
      to: 0,
      velocity: caught?.velocity ?? 0,
      spring: 'page',
      landing,
    });
    return true;
  }

  let shape: Shape;
  if (tab) shape = { kind: 'slide', side: tab.index > tab.from ? 1 : -1 };
  else if (direction === 'forward') {
    // Forward reopens a page: from its card, if the page underneath shows it.
    const card = ghost?.querySelector<HTMLElement>(openerSelector(toId));
    const at = card && visibleBox(card, (ghost as HTMLElement).getBoundingClientRect());
    shape = at
      ? { kind: 'expand', source: toStage(at, stageBox), radius: radiusOf(card) }
      : { kind: 'slide', side: 1 };
  } else if (tapped) {
    const seen = leaving ? { left: leaving.box.left, top: stageBox.top } : stageBox;
    shape = { kind: 'expand', source: toStage(tapped.box, seen), radius: tapped.radius };
  } else shape = { kind: 'zoom' };
  // The user reopened a page that was still closing: it turns round where it is.
  const caught = before && now && before.to === 0 && before.upperId === toId ? now : null;
  if (!tab) {
    if (origins.size > 200) origins.clear();
    origins.set(toId, {
      fromId,
      opens: tapped?.opens ?? null,
      nth: tapped?.nth ?? 0,
      shape,
      scrolls: leaving ? rememberScrolls(leaving) : [],
    });
  }
  play({
    shape,
    upper: entering,
    lower: ghost,
    ghost,
    stage,
    size,
    upperId: toId,
    lowerId: fromId,
    from: caught ? Math.max(0, caught.p) : 0,
    to: 1,
    velocity: caught?.velocity ?? 0,
    spring: 'page',
  });
  return true;
}

let installed = false;

export function installPageMotion(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('click', rememberOpener, { capture: true, passive: true });
  document.addEventListener(
    'scroll',
    (e) => {
      if (e.target instanceof Element && !e.target.closest('.stage-ghost')) scrolled.add(e.target);
    },
    { capture: true, passive: true },
  );
}
