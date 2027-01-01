/**
 * Typing that moves: letters grow out of the caret in the accent colour and
 * cool to the ink, deleted ones shrink away, the caret glides, and the lines
 * below slide when one is added, removed or wraps.
 *
 * The text itself is never touched. Wrapping letters in elements would break
 * accents, the spell checker and Android keyboards, so the new letter is hidden
 * where it stands (with the CSS Custom Highlight API) while a copy of it moves
 * on top. Plain fields cannot hide a single letter, so there the copy only
 * lights up the real one.
 */
import { getCaretViewportMetrics, getTextControlSpanRects, isSupportedTextEntry } from '../caretCoords.ts';
import { springTiming } from './runtime.ts';
import { characters, follow, textChange } from './typedText.ts';

const HIDDEN = 'pore-typing';
/** Marks the field whose own caret is hidden while ours is drawn. */
const DRAWN = 'data-caret-drawn';
/** More than this at once was pasted or corrected, not typed. */
const MAX_LETTERS = 12;
/** A longer Markdown page costs too much to measure on every key. */
const MAX_FIELD = 20_000;
const POOL = 3;

type Line = HTMLDivElement;
type Field = HTMLInputElement | HTMLTextAreaElement;

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Letter {
  el: HTMLElement;
  line: Line;
  at: number;
  text: string;
}

export interface TypingMotionOptions {
  /** Covers the window: draws over plain fields, wherever they are. */
  fieldHost: HTMLElement;
  /** Letters, the trail and the pulse; without it, only the caret glides. */
  letters: boolean;
}

const isLine = (el: Element | null): el is Line =>
  el instanceof HTMLDivElement && el.dataset.richLine === '1' && el.isContentEditable;

const isHiddenText = (node: Text) => Boolean(node.parentElement?.closest('.md-tok, .md-live-ghost'));

/** The text of a line between two offsets, or null where it is not on show. */
function rangeIn(line: Line, at: number, length: number): Range | null {
  const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
  let start = 0;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const end = start + node.data.length;
    if (at >= start && at + length <= end) {
      if (isHiddenText(node)) return null;
      const range = document.createRange();
      range.setStart(node, at - start);
      range.setEnd(node, at - start + length);
      return range;
    }
    start = end;
  }
  return null;
}

function caretOffset(line: Line): number {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !line.contains(selection.focusNode)) return line.textContent?.length ?? 0;
  const range = document.createRange();
  range.selectNodeContents(line);
  range.setEnd(selection.focusNode!, selection.focusOffset);
  return range.toString().length;
}

/** The caret of a line. `aim` is the height on screen of what was asked for (a click, the End key). */
function caretInLine(line: Line, aim: number | null): Box | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount || !selection.isCollapsed) return null;
  const caret = selection.getRangeAt(0);
  if (!line.contains(caret.startContainer)) return null;

  const rect = Array.from(caret.getClientRects()).find((r) => r.height > 0);
  if (rect) {
    // Where a line wraps, the same offset is both the end of one row and the start of the next.
    if (aim !== null && caret.startContainer instanceof Text && caret.startOffset > 0) {
      const last = document.createRange();
      last.setStart(caret.startContainer, caret.startOffset - 1);
      last.setEnd(caret.startContainer, caret.startOffset);
      const end = last.getBoundingClientRect();
      const onThatRow = aim >= end.top - 2 && aim <= end.bottom + 2;
      if (end.height > 0 && onThatRow && end.bottom <= rect.top + 2) {
        return { x: end.right, y: end.top, width: 0, height: end.height };
      }
    }
    return { x: rect.left, y: rect.top, width: 0, height: rect.height };
  }
  // Right after a mark (see RichLineEditor) there is an empty image, as tall as a caret.
  const before = caret.startContainer.childNodes[caret.startOffset - 1];
  if (before instanceof HTMLImageElement) {
    const { left, top, height } = before.getBoundingClientRect();
    if (height > 0) return { x: left, y: top, width: 0, height };
  }
  // An empty line has no text to measure.
  const box = line.getBoundingClientRect();
  if (box.height === 0) return null;
  const style = getComputedStyle(line);
  const size = parseFloat(style.fontSize) || 16;
  const height = size * 1.2;
  const row = parseFloat(style.lineHeight) || height;
  return {
    x: box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
    y: box.top + parseFloat(style.paddingTop) + (row - height) / 2,
    width: 0,
    height,
  };
}

/** The place everything is drawn in. Inside a page it scrolls, and is cut off, with the page. */
function createLayer() {
  const root = document.createElement('div');
  root.className = 'pore-typing-layer';
  root.setAttribute('aria-hidden', 'true');
  const add = (className: string, parent: HTMLElement = root) => {
    const el = document.createElement('div');
    el.className = className;
    parent.append(el);
    return el;
  };
  const wakes = Array.from({ length: POOL }, () => add('pore-typing-wake'));
  const sparks = Array.from({ length: POOL }, () => add('pore-typing-spark'));
  const caret = add('pore-typing-caret');
  const bar = add('pore-typing-caret-bar', caret);
  return { root, wakes, sparks, caret, bar };
}

/** Everything about how a character looks, so its copy is the same character. */
function dress(el: HTMLElement, like: Element, height: number): void {
  const style = getComputedStyle(like);
  Object.assign(el.style, {
    color: style.color,
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    fontWeight: style.fontWeight,
    fontStyle: style.fontStyle,
    fontVariant: style.fontVariant,
    fontFeatureSettings: style.fontFeatureSettings,
    letterSpacing: style.letterSpacing,
    textTransform: style.textTransform,
    lineHeight: `${height}px`,
  });
  // The page has its own accent, which the layer over the whole window does not see.
  el.style.setProperty('--letter-light', style.getPropertyValue('--icon-accent'));
}

export function startTypingMotion({ fieldHost, letters: withLetters }: TypingMotionOptions): () => void {
  const layer = createLayer();
  const hidden =
    withLetters && typeof Highlight !== 'undefined' && typeof CSS !== 'undefined' && CSS.highlights
      ? new Highlight()
      : null;
  if (hidden) CSS.highlights.set(HIDDEN, hidden);

  const letters = new Set<Letter>();
  let shown: { field: HTMLElement; host: HTMLElement; box: Box } | null = null;
  let aim: number | null = null;
  let frame = 0;
  let idle = 0;
  let follower = 0;
  let turn = 0;
  let typedAt = 0;
  /** The field as it was before the edits of this frame. */
  let before: {
    field: HTMLElement;
    text: string;
    typed: boolean;
    last: { text: string; box: Box; like: Element } | null;
    below: { el: HTMLElement; top: number } | null;
  } | null = null;

  const hostOf = (field: HTMLElement): HTMLElement => field.closest<HTMLElement>('.writing-column') ?? fieldHost;

  /** Screen to layer. The layer is 100 px wide, which tells how far its page is zoomed. */
  const local = (box: Box): Box => {
    const origin = layer.root.getBoundingClientRect();
    const zoom = origin.width / 100 || 1;
    return {
      x: (box.x - origin.left) / zoom,
      y: (box.y - origin.top) / zoom,
      width: box.width / zoom,
      height: box.height / zoom,
    };
  };

  const measure = (field: HTMLElement): Box | null => {
    if (isLine(field)) return caretInLine(field, aim);
    const caret = getCaretViewportMetrics(field as Field);
    return caret && { ...caret, width: 0 };
  };

  const hide = () => {
    if (!shown) return;
    shown.field.removeAttribute(DRAWN);
    shown = null;
    window.clearTimeout(idle);
    layer.caret.style.transition = 'opacity 70ms ease';
    layer.caret.style.opacity = '0';
    layer.bar.classList.remove('is-idle');
  };

  const breathe = () => {
    window.clearTimeout(idle);
    layer.bar.classList.remove('is-idle');
    idle = window.setTimeout(() => layer.bar.classList.add('is-idle'), 520);
  };

  /** A streak behind a caret that just moved along its row. */
  const streak = (from: Box, to: Box) => {
    const dx = to.x - from.x;
    if (Math.abs(dx) < 2.5 || Math.abs(dx) > 68) return;
    const wake = layer.wakes[turn % POOL];
    const width = Math.min(46, Math.abs(dx) + 2);
    wake.dataset.dir = dx >= 0 ? 'fwd' : 'back';
    Object.assign(wake.style, {
      left: `${dx >= 0 ? to.x - width : to.x}px`,
      top: `${to.y + to.height * 0.14}px`,
      width: `${width}px`,
      height: `${Math.max(10, to.height * 0.72)}px`,
    });
    wake.animate(
      [
        { opacity: 0.42, transform: 'scaleX(1)' },
        { opacity: 0, transform: 'scaleX(0.1)' },
      ],
      { duration: 95, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
    );
  };

  const pulse = (from: Box, to: Box) => {
    layer.bar.animate(
      [
        { transform: 'scaleY(1.16) scaleX(1.12)' },
        { transform: 'scaleY(0.96) scaleX(0.98)' },
        { transform: 'scaleY(1) scaleX(1)' },
      ],
      { duration: 105, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    );
    const dx = to.x - from.x;
    if (Math.abs(dx) < 2 || Math.abs(dx) > 44) return;
    const spark = layer.sparks[turn % POOL];
    spark.style.left = `${dx >= 0 ? to.x - Math.min(8, dx * 0.52) : to.x}px`;
    spark.style.top = `${to.y + to.height - 2}px`;
    spark.animate(
      [
        { opacity: 0.45, transform: 'translate3d(0, 2px, 0) scale(0.7)' },
        { opacity: 0, transform: 'translate3d(0, -1px, 0) scale(1.35)' },
      ],
      { duration: 110, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
    );
  };

  const place = (how: { instant?: boolean; typed?: boolean } = {}) => {
    const field = document.activeElement;
    if (!isLine(field) && !isSupportedTextEntry(field)) return hide();
    const seen = field.closest('.stage-ghost') ? null : measure(field);
    if (!seen) return hide();

    const host = hostOf(field);
    if (layer.root.parentElement !== host) {
      // What is still in the air belongs to the place being left.
      for (const el of Array.from(layer.root.querySelectorAll('.pore-letter'))) el.remove();
      letters.clear();
      host.append(layer.root);
    }
    if (shown?.field !== field) {
      shown?.field.removeAttribute(DRAWN);
      field.setAttribute(DRAWN, '');
    }
    const box = local(seen);
    const from = shown?.host === host ? shown.box : null;
    const far = from ? Math.hypot(box.x - from.x, box.y - from.y) : 0;
    // From the title to the first line, and from line to line, it travels; to another panel it does not.
    const together = shown?.field === field || host !== fieldHost;
    const glides = Boolean(from) && !how.instant && together && far <= 900;
    // Along the text it keeps up with the hand; between lines it may take its time.
    const time = far <= 60 ? 68 : 150;
    layer.caret.style.transition = glides
      ? `transform ${time}ms cubic-bezier(0.2, 0.92, 0.28, 1), height 85ms cubic-bezier(0.2, 0.92, 0.28, 1), opacity 80ms ease`
      : 'opacity 80ms ease';
    layer.caret.style.transform = `translate3d(${box.x.toFixed(2)}px, ${box.y.toFixed(2)}px, 0)`;
    layer.caret.style.height = `${box.height.toFixed(2)}px`;
    layer.caret.style.opacity = '1';
    if (from && glides && how.typed && withLetters && Math.abs(box.y - from.y) <= 6) {
      turn++;
      streak(from, box);
      pulse(from, box);
    }
    if (!how.instant || !from) breathe();
    shown = { field, host, box };
  };

  // --- Letters ---------------------------------------------------------------

  const draw = (text: string, box: Box, like: Element, kind: string): HTMLElement => {
    const el = document.createElement('span');
    el.className = `pore-letter pore-letter--${kind}`;
    el.textContent = text;
    const { x, y, height } = local(box);
    dress(el, like, height);
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    layer.root.append(el);
    return el;
  };

  const drop = (letter: Letter) => {
    letters.delete(letter);
    letter.el.remove();
  };

  /** Letters still growing follow the text: it may have moved, or been rewritten, under them. */
  const settle = () => {
    if (hidden?.size) hidden.clear();
    for (const letter of Array.from(letters)) {
      const range = letter.line.isConnected ? rangeIn(letter.line, letter.at, letter.text.length) : null;
      if (!range || range.toString() !== letter.text) {
        drop(letter);
        continue;
      }
      const { x, y } = local(range.getBoundingClientRect());
      letter.el.style.left = `${x}px`;
      letter.el.style.top = `${y}px`;
      hidden?.add(range);
    }
  };

  const growInLine = (line: Line, text: string, at: number) => {
    const range = rangeIn(line, at, text.length);
    const like = range?.startContainer.parentElement;
    const box = range?.getBoundingClientRect();
    if (!like || !box || box.width === 0) return;
    const letter: Letter = { el: draw(text, box, like, 'new'), line, at, text };
    letters.add(letter);
    letter.el.addEventListener('animationend', (e) => {
      if (e.animationName !== 'pore-letter-cool') return;
      drop(letter);
      settle();
    });
  };

  const lightInField = (field: Field, text: string, at: number) => {
    const span = getTextControlSpanRects(field, at, text.length)[0];
    const caret = getCaretViewportMetrics(field);
    if (!span || !caret) return;
    // A one-line field centres its text, so its height comes from the caret.
    const box =
      field instanceof HTMLInputElement
        ? { x: span.left, y: caret.y, width: span.width, height: caret.height }
        : { x: span.left, y: span.top, width: span.width, height: span.height };
    const el = draw(text, box, field, 'lit');
    el.addEventListener('animationend', () => el.remove());
  };

  const shrink = (gone: { text: string; box: Box; like: Element }) => {
    const el = draw(gone.text, gone.box, gone.like, 'gone');
    el.addEventListener('animationend', () => el.remove());
  };

  /** The character a backspace would take, while it is still there to measure. */
  const lastCharacter = (field: HTMLElement): NonNullable<typeof before>['last'] => {
    if (!isLine(field)) {
      const { value, selectionStart: at, selectionEnd: end } = field as Field;
      if (!at || at !== end || value.length > MAX_FIELD) return null;
      const last = characters(value.slice(Math.max(0, at - 16), at)).pop();
      const span = last?.text.trim() ? getTextControlSpanRects(field as Field, at - last.text.length, last.text.length)[0] : null;
      const caret = span && getCaretViewportMetrics(field as Field);
      if (!last || !span || !caret) return null;
      const oneLine = field instanceof HTMLInputElement;
      return {
        text: last.text,
        box: { x: span.left, y: oneLine ? caret.y : span.top, width: span.width, height: oneLine ? caret.height : span.height },
        like: field,
      };
    }
    if (!window.getSelection()?.isCollapsed) return null;
    const at = caretOffset(field);
    const last = characters((field.textContent ?? '').slice(Math.max(0, at - 16), at)).pop();
    const range = last?.text.trim() ? rangeIn(field, at - last.text.length, last.text.length) : null;
    const like = range?.startContainer.parentElement;
    return last && range && like ? { text: last.text, box: range.getBoundingClientRect(), like } : null;
  };

  // --- Lines -----------------------------------------------------------------

  /** What comes after a line: the other lines, then whatever is under the list, but not the empty space at the
      end. Sliding it would put it over the last line, and take its clicks. One at a time: a page may be long. */
  function* under(line: Element): Generator<HTMLElement> {
    const row = line.closest('.block-row');
    for (const above of [row, row?.closest('.block-list')]) {
      for (let next = above?.nextElementSibling; next; next = next.nextElementSibling) {
        if (!(next instanceof HTMLElement) || next === layer.root || next.matches('.writing-tail')) continue;
        if (next.offsetHeight > 0) yield next;
      }
    }
  }

  const pushLines = (line: Line, anchor: { el: HTMLElement; top: number }) => {
    const moved = anchor.el.isConnected ? anchor.el.offsetTop - anchor.top : 0;
    if (Math.abs(moved) < 2 || Math.abs(moved) > 400) return;
    const timing = springTiming('glide');
    for (const el of under(line)) {
      if (el.getBoundingClientRect().top > window.innerHeight + 40) break;
      // Added to any push still running, so quick Enters pile up smoothly.
      el.animate([{ translate: `0px ${-moved}px` }, { translate: '0px 0px' }], { ...timing, composite: 'add' });
    }
  };

  // --- Events ----------------------------------------------------------------

  const remember = (field: HTMLElement, typed: boolean) => {
    if (before) return;
    const next = isLine(field) ? (under(field).next().value as HTMLElement | undefined) : undefined;
    before = {
      field,
      text: isLine(field) ? (field.textContent ?? '') : (field as Field).value,
      typed,
      last: withLetters && typed ? lastCharacter(field) : null,
      below: next ? { el: next, top: next.offsetTop } : null,
    };
  };

  /** Runs right before the screen is painted, when React has already redrawn the line. */
  const catchUp = () => {
    frame = 0;
    const was = before;
    before = null;
    const field = document.activeElement;
    const typed = Boolean(was);
    place({ typed });
    if (!shown || !was) {
      settle();
      return;
    }
    if (was.below && isLine(field)) pushLines(field, was.below);

    const value = isLine(field) ? (field.textContent ?? '') : (field as Field).value;
    if (!withLetters || was.field !== field || !was.typed || value.length > MAX_FIELD) {
      settle();
      return;
    }
    const caret = isLine(field) ? caretOffset(field) : ((field as Field).selectionStart ?? value.length);
    const change = textChange(was.text, value, caret);
    if (change) {
      for (const letter of Array.from(letters)) {
        const at = letter.line === field ? follow(letter.at, change) : letter.at;
        if (at === null) drop(letter);
        else letter.at = at;
      }
    }
    if (change && change.inserted.length <= MAX_LETTERS) {
      for (const { text, at } of characters(change.inserted, change.at)) {
        if (!text.trim()) continue;
        if (!isLine(field)) lightInField(field as Field, text, at);
        else if (hidden) growInLine(field, text, at);
      }
    }
    settle();
    if (change && was.last && !change.inserted && change.removed === was.last.text) shrink(was.last);
  };

  const soon = () => {
    if (!frame) frame = requestAnimationFrame(catchUp);
  };

  const onBeforeInput = (e: InputEvent) => {
    const field = document.activeElement;
    if (!isLine(field) && !isSupportedTextEntry(field)) return;
    const type = e.inputType;
    remember(field, type.startsWith('delete') || (type.startsWith('insert') && !/Paste|Drop|Yank/.test(type)));
  };

  const onInput = () => {
    aim = null;
    typedAt = performance.now();
    soon();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const field = document.activeElement;
    if (e.key === 'Enter' || e.key === 'Backspace' || e.key === 'Delete') {
      // The block editor handles these itself when they join or split lines: no input event comes.
      if (isLine(field)) remember(field, true);
      soon();
      return;
    }
    if (e.key === 'End' && shown && isLine(field)) {
      const row = layer.caret.getBoundingClientRect();
      aim = row.top + row.height / 2;
      soon();
    } else if (/^(Arrow|Home|Page)/.test(e.key)) {
      aim = null;
      soon();
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    aim = e.clientY;
    place();
    soon();
  };

  /** A field focused while its panel is still opening moves for a while after the first measure. */
  const followOpening = (field: HTMLElement) => {
    cancelAnimationFrame(follower);
    const until = performance.now() + 900;
    let { left, top } = field.getBoundingClientRect();
    const step = () => {
      if (document.activeElement !== field || performance.now() > until) return;
      const now = field.getBoundingClientRect();
      if (now.left !== left || now.top !== top) {
        ({ left, top } = now);
        place({ instant: true });
      }
      follower = requestAnimationFrame(step);
    };
    follower = requestAnimationFrame(step);
  };

  const onFocusIn = () => {
    const field = document.activeElement;
    if (isLine(field)) {
      // Not at once: the caret is only put in its place after the focus.
      soon();
    } else if (isSupportedTextEntry(field)) {
      place({ instant: true });
      soon();
      followOpening(field);
    }
  };

  const onFocusOut = () => {
    requestAnimationFrame(() => {
      const field = document.activeElement;
      if (!isLine(field) && !isSupportedTextEntry(field)) hide();
    });
  };

  const onSelection = () => {
    // The letters just typed already moved the caret.
    if (!frame && performance.now() - typedAt > 16) place();
  };

  /** Scrolling carries the caret of a page along with it; over a plain field it has to be moved. */
  const onScroll = () => {
    if (shown && !isLine(shown.field)) place({ instant: true });
  };
  const onResize = () => {
    if (shown) place({ instant: true });
  };

  /** Catches what no event tells: an image that loads above, a panel that opens. */
  const drift = window.setInterval(() => {
    if (!shown || frame || document.hidden) return;
    const seen = shown.field.isConnected ? measure(shown.field) : null;
    if (!seen) return hide();
    const box = local(seen);
    if (Math.abs(box.x - shown.box.x) > 0.5 || Math.abs(box.y - shown.box.y) > 0.5) place({ instant: true });
  }, 400);

  const during = { capture: true } as const;
  document.addEventListener('focusin', onFocusIn, during);
  document.addEventListener('focusout', onFocusOut, during);
  document.addEventListener('beforeinput', onBeforeInput, during);
  document.addEventListener('input', onInput, during);
  document.addEventListener('compositionend', soon, during);
  document.addEventListener('keydown', onKeyDown, during);
  document.addEventListener('pointerup', onPointerUp, during);
  document.addEventListener('selectionchange', onSelection);
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  window.addEventListener('resize', onResize);
  place({ instant: true });

  return () => {
    document.removeEventListener('focusin', onFocusIn, during);
    document.removeEventListener('focusout', onFocusOut, during);
    document.removeEventListener('beforeinput', onBeforeInput, during);
    document.removeEventListener('input', onInput, during);
    document.removeEventListener('compositionend', soon, during);
    document.removeEventListener('keydown', onKeyDown, during);
    document.removeEventListener('pointerup', onPointerUp, during);
    document.removeEventListener('selectionchange', onSelection);
    document.removeEventListener('scroll', onScroll, during);
    window.removeEventListener('resize', onResize);
    cancelAnimationFrame(frame);
    cancelAnimationFrame(follower);
    window.clearInterval(drift);
    hide();
    if (hidden) CSS.highlights.delete(HIDDEN);
    layer.root.remove();
  };
}
