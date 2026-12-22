/**
 * The chapters a reader sees, as opposed to the files a book is split into.
 * Some books hold one chapter per file; others (most Project Gutenberg ones)
 * pack fifty chapters into each. Everything the reader says about "this
 * chapter" (its pages, the time left, the next one) goes through here.
 */
import { estimateCurrentBookPage, type BookLocation } from './bookData.ts';

export interface TocLike {
  label: string;
  spineIndex: number;
  fragment: string;
  depth: number;
}

export interface BookChapter {
  label: string;
  spineIndex: number;
  /** The element it starts at inside the file, or '' for the file's start. */
  fragment: string;
  /** Where it starts inside the file, as a share of the file's text (0 … 1). */
  fraction: number;
  /** Its entry in the table of contents. */
  tocIndex: number;
}

/** Length of a run of markup text as it reads: entities count once, white space collapses. */
function readLength(run: string): number {
  if (!run) return 0;
  return run.replace(/&#?\w+;/g, 'x').replace(/\s+/g, ' ').length;
}

/**
 * Where elements sit inside a chapter file, as a share of its text. Reads the
 * markup as a string: parsing every file of a book just to number its contents
 * would take seconds on a phone.
 */
export function anchorFractions(markup: string, ids: Iterable<string>): Map<string, number> {
  const wanted = new Set(ids);
  const found = new Map<string, number>();
  if (wanted.size === 0) return found;
  const bodyAt = markup.search(/<body[\s>]/i);
  const tag = /<(?:!--[\s\S]*?--|(script|style)\b[\s\S]*?<\/\1\s*|[^>]*)>/gi;
  tag.lastIndex = Math.max(0, bodyAt);
  let read = 0;
  let from = tag.lastIndex;
  for (let m = tag.exec(markup); m; m = tag.exec(markup)) {
    read += readLength(markup.slice(from, m.index));
    from = tag.lastIndex;
    if (found.size === wanted.size || m[0][1] === '/' || m[0][1] === '!') continue;
    for (const attr of m[0].matchAll(/\s(?:xml:)?(?:id|name)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
      const id = attr[1] ?? attr[2] ?? '';
      if (wanted.has(id) && !found.has(id)) found.set(id, read);
    }
  }
  read += readLength(markup.slice(from));
  for (const [id, at] of found) found.set(id, read > 0 ? Math.min(1, at / read) : 0);
  return found;
}

/**
 * How deep the table of contents goes before it stops naming chapters and
 * starts naming their sections ("3.1", "3.2"). A book split into files says so
 * itself: what starts a file is a chapter. One kept in a couple of files does
 * not, so there every entry counts.
 */
export function chapterDepth(toc: readonly TocLike[]): number {
  const deepest = toc.reduce((max, e) => Math.max(max, e.depth), 0);
  const firstDepths = new Map<number, number>();
  for (const e of toc) if (!firstDepths.has(e.spineIndex)) firstDepths.set(e.spineIndex, e.depth);
  if (firstDepths.size <= 2) return deepest;
  return Math.max(...firstDepths.values());
}

/**
 * The chapters of the book in reading order. A part's title and its first
 * chapter often point at the same spot; the more specific name wins.
 */
export function bookChapters(toc: readonly TocLike[], fractions: readonly number[]): BookChapter[] {
  const depth = chapterDepth(toc);
  const out: BookChapter[] = [];
  toc.forEach((entry, tocIndex) => {
    if (entry.depth > depth) return;
    const chapter: BookChapter = {
      label: entry.label,
      spineIndex: entry.spineIndex,
      fragment: entry.fragment,
      fraction: entry.fragment ? (fractions[tocIndex] ?? 0) : 0,
      tocIndex,
    };
    const last = out[out.length - 1];
    if (last && last.spineIndex === chapter.spineIndex && Math.abs(last.fraction - chapter.fraction) < 1e-6) {
      out[out.length - 1] = chapter;
    } else {
      out.push(chapter);
    }
  });
  return out.sort((a, b) => a.spineIndex - b.spineIndex || a.fraction - b.fraction);
}

/** The chapter a place belongs to: the last one starting at or before it, or -1 before the first. */
export function chapterAt(chapters: readonly BookChapter[], place: BookLocation): number {
  let found = -1;
  for (let i = 0; i < chapters.length; i++) {
    const c = chapters[i];
    if (c.spineIndex > place.spineIndex) break;
    if (c.spineIndex === place.spineIndex && c.fraction > place.fraction + 1e-6) break;
    found = i;
  }
  return found;
}

/**
 * The pages of a chapter inside its file, given the page each chapter of that
 * file starts on. `end` is one past the last page.
 */
export function chapterPages(
  starts: readonly number[],
  page: number,
  pageCount: number,
): { index: number; start: number; end: number } {
  let index = -1;
  for (let i = 0; i < starts.length; i++) if (starts[i] <= page) index = i;
  const start = index >= 0 ? starts[index] : 0;
  // A chapter that starts halfway down a page shares it with the one before.
  const next = starts[index + 1];
  const end = next === undefined ? pageCount : Math.max(start + 1, next);
  return { index, start, end: Math.max(end, page + 1) };
}

/** "3 de 12 no capítulo", for one page or the two of a spread. */
export function chapterPageLabel(first: number, last: number, total: number): string {
  const safeTotal = Math.max(1, total);
  const a = Math.min(safeTotal, Math.max(1, first));
  const b = Math.min(safeTotal, Math.max(a, last));
  if (safeTotal === 1) return 'Página única';
  if (b >= safeTotal) return 'Última página do capítulo';
  return `${a === b ? a : `${a}–${b}`} de ${safeTotal} no capítulo`;
}

/** A page of the printed edition, where the file says it starts. */
export interface PrintPage {
  number: number;
  spineIndex: number;
  fraction: number;
}

export interface PageCounter {
  /** The page a place is on, and the last page of the book. */
  at: (place: BookLocation) => { page: number; total: number };
  /** True when these are the pages of the printed book, not an estimate. */
  printed: boolean;
}

/**
 * Numbers the book's pages. Many books carry the page breaks of their printed
 * edition; those numbers match a friend's copy and a citation. Without them
 * the pages are estimated from the length of the text, the same on any screen.
 */
export function pageCounter(
  weights: number[],
  spineCount: number,
  pages: readonly PrintPage[] = [],
): PageCounter {
  const inOrder = pages
    .filter((p) => Number.isInteger(p.number) && p.number > 0)
    .sort((a, b) => a.spineIndex - b.spineIndex || a.fraction - b.fraction);
  const rising = inOrder.every((p, i) => i === 0 || p.number >= inOrder[i - 1].number);
  const last = inOrder[inOrder.length - 1];
  // A handful of pages, or numbers that jump about, are not a whole edition.
  if (!last || inOrder.length < 10 || !rising || inOrder.length < last.number * 0.5) {
    return { at: (place) => estimateCurrentBookPage(weights, spineCount, place), printed: false };
  }
  return {
    at: (place) => {
      let lo = 0;
      let hi = inOrder.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        const p = inOrder[mid];
        const after =
          p.spineIndex > place.spineIndex ||
          (p.spineIndex === place.spineIndex && p.fraction > place.fraction + 1e-6);
        if (after) hi = mid;
        else lo = mid + 1;
      }
      // Before the first numbered page there are only the cover and the front matter.
      return { page: lo > 0 ? inOrder[lo - 1].number : 1, total: last.number };
    },
    printed: true,
  };
}
