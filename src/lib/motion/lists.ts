/**
 * Lists that flow: when an item is added, removed, reordered or moved to
 * another list, the others glide to their new places instead of jumping.
 *
 * Nothing is needed in the components. The lists are named here, and one
 * observer sees React change them and, before the screen is painted, sends
 * each item from where it was to where it now belongs. The same observer gives
 * menus a way out: React drops them at once, so they are put back for the
 * instant they take to shrink away.
 */
import { springMotion, type SpringSpec } from './spring.ts';
import { recentTap, springSpec, springTiming, springsOn } from './runtime.ts';

/** Containers whose direct children flow. */
const LISTS = [
  '.checklist-sections',
  '.checklist-items-body',
  '.kanban-board',
  '.kanban-cards',
  '.matrix-item-list',
  '.agenda-event-list',
  '.routine-rows',
  '.routine-pillar-list',
  '.day-list',
  '.day-main',
  '.sidebar-list',
  '.sidebar-section',
  '.ws-tree-children',
  '.ws-note-branch',
  '.workspace-tabs-scroll',
  '.folder-card-grid',
  '.folder-sub-grid',
  '.books-grid',
  '.books-reading-cards',
  '.gallery-grid',
  '.files-list:not(.files-explorer-list)',
  '.ev-gallery-grid',
  '.ev-folds',
  '.ev-sections',
  '.ev-section',
  '.ev-list',
  '.ev-vendor',
  '.ev-missing',
  '.ev-budget',
  '.ev-kanban-col',
  '.ev-table-guests',
  '.ev-table-grid',
  '.fin-flat-list',
  '.fin-subs-grid',
  '.fin-cards-grid',
  '.fin-vcards-grid',
].join(', ');

/** Menus that React unmounts at once, without a leaving stage of their own. */
const MENUS =
  '.ctx-menu, .cascade-menu, .fmt-popover, .sidebar-new-popover, .sidebar-move-popover, .slash-menu, .wiki-ac-menu, .selection-popover, .page-quick-menu, .ai-page-popover, .canvas-hud, .group-action-bar, .link-hover-card, .note-outline-popover, .mobile-sheet-backdrop, .ev-inline-popover, .cal-create-menu, .cal-combo-list, .cal-cover-picker, .db-col-popover, .page-cover-gallery-popover';

/** Popovers that become full-width bottom sheets on phones (<= 767px). */
const MOBILE_SHEET_MENUS =
  '.is-mobile-sheet, .ws-row-popover, .fmt-popover, .pomodoro-popover, .page-cover-gallery-popover, .db-col-popover';

function isMobileSheet(el: Element): boolean {
  return (
    el.classList.contains('is-mobile-sheet') ||
    (typeof window !== 'undefined' && window.innerWidth <= 767 && el.matches(MOBILE_SHEET_MENUS))
  );
}

/** Beyond this, moving everything costs more than it explains. */
const MAX_ITEMS = 160;
/** A handful of new or gone items get their own motion; a whole new set does not. */
const MAX_CHANGED = 8;

interface Place {
  x: number;
  y: number;
  w: number;
  h: number;
}

const places = new WeakMap<Element, Place>();
const known = new WeakSet<Element>();

/** An item on its way home, so a second change can pick it up mid-air. */
interface Flight {
  animation: Animation;
  dx: number;
  dy: number;
  spec: SpringSpec;
  v0: number;
}
const flights = new WeakMap<Element, Flight>();

const isItem = (el: Element): el is HTMLElement =>
  el instanceof HTMLElement && !el.hasAttribute('data-ghost');

function items(list: Element): HTMLElement[] {
  return Array.from(list.children).filter(isItem);
}

/** Layout position inside the list: transforms and scrolling do not touch it. */
function placeOf(el: HTMLElement, list: HTMLElement): Place {
  const own = el.offsetParent === list;
  return {
    x: el.offsetLeft - (own ? 0 : list.offsetLeft),
    y: el.offsetTop - (own ? 0 : list.offsetTop),
    w: el.offsetWidth,
    h: el.offsetHeight,
  };
}

/** Where the list's content starts on the screen, scrolled or not. */
function contentOrigin(list: HTMLElement): { x: number; y: number } {
  const box = list.getBoundingClientRect();
  return { x: box.left - list.scrollLeft, y: box.top - list.scrollTop };
}

function remember(list: HTMLElement): void {
  if (list.childElementCount > MAX_ITEMS) return;
  for (const el of items(list)) places.set(el, placeOf(el, list));
}

const sizes =
  typeof ResizeObserver === 'undefined'
    ? null
    : new ResizeObserver((entries) => {
        for (const { target } of entries) {
          if (target instanceof HTMLElement && target.isConnected) remember(target);
        }
      });

function adopt(root: Element): void {
  const lists = Array.from(root.querySelectorAll(LISTS));
  if (root.matches(LISTS)) lists.push(root);
  for (const list of lists) {
    if (known.has(list) || !(list instanceof HTMLElement)) continue;
    known.add(list);
    sizes?.observe(list);
  }
}

/** Sends `el` home from `dx, dy` px away, keeping the speed of any flight it was on. */
function glide(el: HTMLElement, dx: number, dy: number): void {
  const flight = flights.get(el);
  let fromX = dx;
  let fromY = dy;
  let v0 = 0;
  if (flight && flight.animation.playState === 'running') {
    const t = Number(flight.animation.currentTime ?? 0) / 1000;
    const motion = springMotion(flight.spec, flight.v0);
    const left = 1 - motion.position(t);
    const speed = motion.velocity(t);
    fromX += flight.dx * left;
    fromY += flight.dy * left;
    const square = fromX * fromX + fromY * fromY;
    // The part of the old speed that points at the new destination.
    if (square > 1) v0 = (speed * (flight.dx * fromX + flight.dy * fromY)) / square;
    flight.animation.cancel();
  }
  if (Math.abs(fromX) < 0.5 && Math.abs(fromY) < 0.5) return;
  const timing = springTiming('move', v0);
  const animation = el.animate(
    [{ translate: `${fromX}px ${fromY}px` }, { translate: '0px 0px' }],
    timing,
  );
  flights.set(el, { animation, dx: fromX, dy: fromY, spec: springSpec('move'), v0 });
}

function appear(el: HTMLElement): void {
  el.animate([{ scale: '0.9' }, { scale: '1' }], springTiming('pop'));
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'linear' });
}

/** Holds a dropped item where it was while it shrinks away. */
function vanish(el: HTMLElement, list: HTMLElement): void {
  const place = places.get(el);
  if (!place || place.w === 0) return;
  if (getComputedStyle(list).position === 'static') return;
  el.dataset.ghost = 'true';
  el.inert = true;
  Object.assign(el.style, {
    position: 'absolute',
    left: `${place.x}px`,
    top: `${place.y}px`,
    width: `${place.w}px`,
    height: `${place.h}px`,
    margin: '0',
    animation: 'none',
    pointerEvents: 'none',
  });
  list.append(el);
  leave(el, 0.9);
}

function leave(el: HTMLElement, scale: number, done: () => void = () => el.remove()): void {
  const { easing, duration } = springTiming('exit');
  el.animate([{ scale: '1' }, { scale: String(scale) }], { easing, duration, fill: 'forwards' });
  const fade = el.animate([{ opacity: getComputedStyle(el).opacity }, { opacity: 0 }], {
    duration: 150,
    easing: 'linear',
    fill: 'forwards',
  });
  fade.addEventListener('finish', done);
  fade.addEventListener('cancel', done);
}

/** A menu that is a sheet on phones leaves the way it came: down. */
function fall(el: HTMLElement): void {
  const from = getComputedStyle(el).translate;
  const motion = el.animate(
    [{ translate: from === 'none' ? '0px 0px' : from }, { translate: `0px ${el.offsetHeight + 24}px` }],
    { ...springTiming('move'), fill: 'forwards' },
  );
  motion.addEventListener('finish', () => el.remove());
  motion.addEventListener('cancel', () => el.remove());
}

/** Points a menu that just opened at what opened it, so it rises from there. */
function aim(menu: HTMLElement): void {
  menu.style.animation = 'none';
  const box = menu.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) {
    menu.style.animation = '';
    return;
  }
  const tap = recentTap();
  let fy = 0;
  if (tap) {
    const fx = Math.min(1, Math.max(0, (tap.x - box.left) / box.width));
    fy = tap.y > box.top + box.height / 2 ? 1 : 0;
    menu.style.transformOrigin = `${fx * 100}% ${fy * 100}%`;
  } else {
    const parts = getComputedStyle(menu).transformOrigin.split(/\s+/);
    const oy = parseFloat(parts[1] ?? '0');
    fy = Number.isFinite(oy) && oy > box.height / 2 ? 1 : 0;
  }
  menu.style.setProperty('--menu-dx', '0px');
  menu.style.setProperty('--menu-dy', fy ? '6px' : '-6px');
  // Apply origin & direction vars BEFORE restarting the entrance animation so frame 0 starts cleanly.
  menu.style.animation = '';
}

/** Identifies an item across lists: a card dragged to another column is a new element to React. */
function idOf(el: Element): string | null {
  return el.getAttribute('data-item') ?? null;
}

function flow(list: HTMLElement, removed: HTMLElement[], added: Set<Element>, gone: Map<string, DOMRect>): void {
  const now = items(list);
  if (now.length > MAX_ITEMS) return;
  const moves: (() => void)[] = [];
  const fresh: HTMLElement[] = [];
  const origin = contentOrigin(list);
  for (const el of now) {
    const before = places.get(el);
    const after = placeOf(el, list);
    places.set(el, after);
    if (after.w === 0) continue;
    if (before) {
      if (before.x !== after.x || before.y !== after.y) {
        moves.push(() => glide(el, before.x - after.x, before.y - after.y));
      }
    } else if (added.has(el)) {
      const id = idOf(el);
      const from = id ? gone.get(id) : undefined;
      if (from) {
        moves.push(() => glide(el, from.left - origin.x - after.x, from.top - origin.y - after.y));
        gone.delete(id!);
      } else {
        fresh.push(el);
      }
    }
  }
  for (const move of moves) move();
  if (fresh.length <= MAX_CHANGED) fresh.forEach(appear);
  if (removed.length <= MAX_CHANGED) removed.forEach((el) => vanish(el, list));
}

function onChange(records: MutationRecord[]): void {
  const touched = new Map<HTMLElement, { removed: HTMLElement[]; added: Set<Element> }>();
  const menus: { el: HTMLElement; parent: Node; next: Node | null }[] = [];
  const on = springsOn();

  for (const record of records) {
    const list = record.target;
    const flows = list instanceof HTMLElement && known.has(list);
    const entry = flows ? (touched.get(list) ?? { removed: [], added: new Set() }) : null;
    if (entry) touched.set(list as HTMLElement, entry);
    for (const node of Array.from(record.addedNodes)) {
      if (!(node instanceof HTMLElement) || node.closest('.stage-ghost') || node.hasAttribute('data-ghost')) continue;
      entry?.added.add(node);
      if (!node.isConnected) continue;
      adopt(node);
      if (on) {
        const menu = node.matches(MENUS) ? node : node.querySelector<HTMLElement>(':scope > .ctx-menu');
        if (menu && !isMobileSheet(menu) && !menu.classList.contains('mobile-sheet-backdrop')) aim(menu);
      }
    }
    for (const node of Array.from(record.removedNodes)) {
      if (!(node instanceof HTMLElement) || node.isConnected || node.hasAttribute('data-ghost')) continue;
      entry?.removed.push(node);
      if (on && list.isConnected && node.matches(`${MENUS}, .ctx-menu-layer`)) {
        menus.push({ el: node, parent: list, next: record.nextSibling });
      }
    }
  }
  if (!on) {
    for (const list of touched.keys()) remember(list);
    return;
  }

  // Lists around a changed one move too: closing a folder pulls up the next one.
  for (const list of Array.from(touched.keys())) {
    let parent = list.parentElement?.closest<HTMLElement>(LISTS);
    while (parent) {
      if (known.has(parent) && !touched.has(parent)) touched.set(parent, { removed: [], added: new Set() });
      parent = parent.parentElement?.closest<HTMLElement>(LISTS);
    }
  }

  const gone = new Map<string, DOMRect>();
  const arrivals = new Set<string>();
  for (const { added } of touched.values()) {
    for (const el of added) {
      const id = idOf(el);
      if (id) arrivals.add(id);
    }
  }
  for (const [list, change] of touched) {
    change.removed = change.removed.filter((el) => {
      const id = idOf(el);
      const place = places.get(el);
      if (!id || !place || !arrivals.has(id)) return true;
      const origin = contentOrigin(list);
      gone.set(id, new DOMRect(origin.x + place.x, origin.y + place.y, place.w, place.h));
      return false;
    });
  }
  for (const [list, { removed, added }] of touched) {
    if (list.isConnected && !list.closest('.stage-ghost')) flow(list, removed, added, gone);
  }

  for (const { el, parent, next } of menus) {
    el.dataset.ghost = 'true';
    el.inert = true;
    el.style.animation = 'none';
    el.style.pointerEvents = 'none';
    parent.insertBefore(el, next?.parentNode === parent ? next : null);
    if (isMobileSheet(el)) fall(el);
    else if (el.classList.contains('ctx-menu-layer')) {
      // The layer only holds the menus (one per open submenu): each shrinks on its own.
      for (const menu of Array.from(el.querySelectorAll<HTMLElement>('.ctx-menu'))) {
        menu.style.animation = 'none';
        leave(menu, 0.92, () => el.remove());
      }
    } else leave(el, el.classList.contains('mobile-sheet-backdrop') ? 1 : 0.92);
  }
}

let installed = false;

export function installListMotion(): void {
  if (installed || typeof MutationObserver === 'undefined') return;
  installed = true;
  adopt(document.body);
  new MutationObserver(onChange).observe(document.body, { childList: true, subtree: true });
}
