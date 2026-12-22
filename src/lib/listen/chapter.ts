/**
 * Reads a chapter file for the voice without putting it on the page: the
 * voice runs ahead of the reader, and goes on when the screen is off.
 */
import { noteBookStyling } from '../bookLook.ts';
import { buildChapter, type EpubBook, type EpubResources } from '../epub.ts';
import { blocksOf, isFrontMatter, linesOf, type Line } from './script.ts';
import { speechLang } from './spoken.ts';

export interface SpokenChapter {
  lines: Line[];
  /** Length of the chapter's text, to tell shares of it. */
  length: number;
  /** A page listeners skip, like the copyright notice. */
  skip: boolean;
}

export async function readChapterAloud(
  book: EpubBook,
  res: EpubResources,
  index: number,
  options: { faces: readonly string[]; contrast: boolean },
): Promise<SpokenChapter> {
  const chapter = buildChapter(book, res, index);
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  // Laid out, for only then does the browser say how the book is styled; just never seen.
  frame.style.cssText = 'position: fixed; left: -9999px; top: 0; width: 600px; height: 600px; visibility: hidden; border: 0';
  const loaded = new Promise<void>((resolve) => {
    frame.onload = () => resolve();
    window.setTimeout(resolve, 5000);
  });
  frame.srcdoc =
    `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src blob: data:; img-src blob: data:; media-src blob: data:">` +
    `<style>${chapter.bookStyles.replace(/<\/style/gi, '<\\/style')}</style></head><body></body></html>`;
  document.body.appendChild(frame);
  try {
    await loaded;
    const doc = frame.contentDocument;
    if (!doc?.body) return { lines: [], length: 0, skip: false };
    for (const [name, value] of Object.entries(chapter.htmlAttrs)) doc.documentElement.setAttribute(name, value);
    for (const [name, value] of Object.entries(chapter.bodyAttrs)) doc.body.setAttribute(name, value);
    doc.body.innerHTML = chapter.body;
    noteBookStyling(doc, options.faces);
    const { text, blocks } = blocksOf(doc);
    return {
      lines: linesOf(text, blocks, speechLang(book.language), options.contrast),
      length: text.length,
      skip: isFrontMatter(doc, text),
    };
  } finally {
    frame.remove();
  }
}
