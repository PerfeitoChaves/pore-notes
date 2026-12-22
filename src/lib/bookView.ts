/**
 * What the reader's page shows, in terms of the chapter's text. A place in a
 * book is kept as a text offset: unlike a page number it stays put when the
 * font grows, the phone turns or the book opens on another screen.
 */
import { countPages } from './readerPrefs.ts';
import { collectText } from './epub.ts';

export type ChapterText = ReturnType<typeof collectText>;

const texts = new WeakMap<Document, ChapterText>();

/** The chapter's text, read once; call `forgetText` after changing its nodes. */
export function chapterTextOf(doc: Document): ChapterText {
  let text = texts.get(doc);
  if (!text) {
    text = collectText(doc.body);
    texts.set(doc, text);
  }
  return text;
}

export function forgetText(doc: Document): void {
  texts.delete(doc);
}

const directions = new WeakMap<Document, 1 | -1>();

/** 1 when pages follow each other to the right, -1 in right-to-left chapters. */
export function pageDirection(doc: Document): 1 | -1 {
  let dir = directions.get(doc);
  if (!dir) {
    // The page scrolls the way the body reads, falling back to the root.
    dir = doc.body && doc.defaultView?.getComputedStyle(doc.body).direction === 'rtl' ? -1 : 1;
    // Asked on every frame of a turn, and it never changes once the chapter is there.
    if (doc.readyState !== 'loading') directions.set(doc, dir);
  }
  return dir;
}

const END_ID = 'pore-pages-end';

/**
 * Counts the chapter's pages and makes the last one a whole page. The browser
 * stops scrolling where the text's last column ends, a margin short of the
 * page (or half a spread), and the last page would sit off its place.
 */
export function squarePages(doc: Document, width: number): number {
  const scroller = doc.scrollingElement;
  if (!scroller || width <= 0) return 1;
  let end = doc.getElementById(END_ID);
  if (!end) {
    end = doc.createElement('div');
    end.id = END_ID;
    // Beside the body, not in it: the chapter's text and columns know nothing of it.
    doc.documentElement.appendChild(end);
  }
  end.style.cssText = 'display: none';
  const count = countPages(scroller.scrollWidth, width);
  const side = pageDirection(doc) === 1 ? 'left' : 'right';
  end.style.cssText = `position: absolute; top: 0; ${side}: ${count * width - 1}px; width: 1px; height: 1px`;
  return count;
}

/** Where a box sits along the row of pages, counted in steps of `step` px. */
export function stepOfRect(rect: DOMRect, scrollLeft: number, step: number, frameWidth: number, dir: 1 | -1): number {
  const along = dir === 1 ? rect.left + scrollLeft : frameWidth - (rect.right + scrollLeft);
  return Math.max(0, Math.floor((along + 1) / Math.max(1, step)));
}

/** The box of the character at `offset`, or of the first one after it that is drawn. */
export function rectAt(doc: Document, text: ChapterText, offset: number): DOMRect | null {
  const { nodes, starts } = text;
  if (nodes.length === 0) return null;
  let i = 0;
  let hi = nodes.length - 1;
  while (i < hi) {
    const mid = (i + hi + 1) >> 1;
    if (starts[mid] <= offset) i = mid;
    else hi = mid - 1;
  }
  const range = doc.createRange();
  // Hidden text (and the white space between blocks) has no box: look a little further.
  for (let tries = 0; i < nodes.length && tries < 60; i++, tries++) {
    const value = nodes[i].nodeValue ?? '';
    let at = Math.max(0, offset - starts[i]);
    while (at < value.length && /\s/.test(value[at])) at++;
    if (at >= value.length) continue;
    range.setStart(nodes[i], at);
    range.setEnd(nodes[i], at + 1);
    const rect = range.getClientRects()[0];
    if (rect) return rect;
  }
  return null;
}

/** The first text offset whose box passes `reached`; the text's length when none does. */
export function firstOffsetWhere(doc: Document, text: ChapterText, reached: (rect: DOMRect) => boolean): number {
  let lo = 0;
  let hi = text.text.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const rect = rectAt(doc, text, mid);
    if (rect && !reached(rect)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Where an element shows on the page. Books love empty anchors: those are where the text after them is. */
export function boxOfElement(el: Element | null | undefined): DOMRect | null {
  if (!el) return null;
  const own = el.getClientRects()[0];
  if (own && own.width > 0 && own.height > 0) return own;
  const doc = el.ownerDocument;
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  walker.currentNode = el;
  const range = doc.createRange();
  for (let n = walker.nextNode(), tries = 0; n && tries < 60; n = walker.nextNode(), tries++) {
    const at = (n.nodeValue ?? '').search(/\S/);
    if (at < 0) continue;
    range.setStart(n, at);
    range.setEnd(n, at + 1);
    const rect = range.getClientRects()[0];
    if (rect) return rect;
  }
  return own ?? null;
}

/** The first words from `offset` on, to name a bookmark. */
export function wordsFrom(text: ChapterText, offset: number, max = 90): string {
  let from = offset;
  // A page often starts in the middle of a word cut by a hyphen: name the next whole one.
  if (from > 0 && /\S/.test(text.text[from - 1] ?? '') && /\S/.test(text.text[from] ?? '')) {
    const space = text.text.slice(from, from + 40).search(/\s/);
    if (space > 0) from += space;
  }
  const clean = text.text.slice(from, from + max * 2).replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max).trimEnd()}…` : clean;
}
