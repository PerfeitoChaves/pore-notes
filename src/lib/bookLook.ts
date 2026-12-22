/**
 * What a book means by its own styling. The reader replaces the text font,
 * the spacing and the alignment with the ones the person chose, but some of
 * the book's choices say something: a wider gap is a change of scene, a
 * centred line is a dedication, a second typeface is a text message or a
 * letter. Those are marked here, and the reader's stylesheet leaves them be.
 */

interface Styling {
  face: string;
  align: string;
  /** Space before and after, in ems of the element's own text. */
  before: number;
  after: number;
}

export const FACE_ATTR = 'data-pore-face';
export const ALIGN_ATTR = 'data-pore-align';
export const SPACE_ATTR = 'data-pore-space';

const firstFace = (family: string) =>
  (family.split(',')[0] ?? '').trim().replace(/^['"]|['"]$/g, '').toLowerCase();

/** The value that covers the most text. */
export function mostCommon<T>(tally: ReadonlyMap<T, number>): T | undefined {
  let best: T | undefined;
  let most = -1;
  for (const [value, chars] of tally) {
    if (chars > most) {
      best = value;
      most = chars;
    }
  }
  return best;
}

const add = <T>(tally: Map<T, number>, value: T, chars: number) =>
  tally.set(value, (tally.get(value) ?? 0) + chars);

/** How much wider than usual (in ems) a gap must be to be read as a pause. */
const PAUSE = 0.7;

/**
 * Marks the chapter's elements. Call it while the reader's own stylesheet is
 * off, so only the book speaks. `ownFaces` are the reader's fonts.
 */
export function noteBookStyling(doc: Document, ownFaces: readonly string[]): void {
  const win = doc.defaultView;
  if (!win || !doc.body) return;
  const own = new Set(ownFaces.map((f) => f.toLowerCase()));
  const embedded = new Set<string>();
  doc.fonts?.forEach((f) => {
    const face = firstFace(f.family);
    if (!own.has(face)) embedded.add(face);
  });

  // Paragraphs of one class look alike: read each kind once.
  const seen = new Map<string, Styling>();
  const read = (el: Element): Styling => {
    const parent = el.parentElement;
    const key = [
      el.localName,
      el.getAttribute('class'),
      el.getAttribute('style'),
      el.getAttribute('align'),
      parent?.localName,
      parent?.getAttribute('class'),
      parent?.parentElement?.getAttribute('class'),
    ].join('|');
    let styling = seen.get(key);
    if (!styling) {
      const css = win.getComputedStyle(el);
      const size = parseFloat(css.fontSize) || 16;
      styling = {
        face: firstFace(css.fontFamily),
        align: css.textAlign,
        before: (parseFloat(css.marginTop) || 0) / size,
        after: (parseFloat(css.marginBottom) || 0) / size,
      };
      seen.set(key, styling);
    }
    return styling;
  };

  const faces = new Map<string, number>();
  const aligns = new Map<string, number>();
  const befores = new Map<number, number>();
  const afters = new Map<number, number>();
  const all: Array<{ el: Element; styling: Styling; paragraph: boolean }> = [];
  for (const el of Array.from(doc.body.querySelectorAll('*'))) {
    if (el.closest('svg')) continue;
    const styling = read(el);
    let chars = 0;
    for (const n of Array.from(el.childNodes)) if (n.nodeType === 3) chars += (n.nodeValue ?? '').trim().length;
    if (chars > 0) add(faces, styling.face, chars);
    const paragraph = el.localName === 'p';
    if (paragraph) {
      const length = (el.textContent ?? '').trim().length;
      add(aligns, styling.align, length);
      add(befores, Math.round(styling.before * 10) / 10, length);
      add(afters, Math.round(styling.after * 10) / 10, length);
    }
    all.push({ el, styling, paragraph });
  }
  const mainFace = mostCommon(faces);
  const usualAlign = mostCommon(aligns);
  const usualBefore = mostCommon(befores) ?? 0;
  const usualAfter = mostCommon(afters) ?? 0;

  for (const { el, styling, paragraph } of all) {
    if (styling.face !== mainFace && embedded.has(styling.face)) el.setAttribute(FACE_ATTR, '');
    // Set apart from the running text, or in a table cell, where justifying only opens gaps.
    const apart = styling.align !== usualAlign && styling.align !== 'justify';
    if (/center|right/.test(styling.align) || apart || (styling.align !== 'justify' && el.closest('td, th'))) {
      el.setAttribute(ALIGN_ATTR, '');
    }
    if (!paragraph) continue;
    const space = [
      styling.before >= usualBefore + PAUSE ? 'before' : '',
      styling.after >= usualAfter + PAUSE ? 'after' : '',
    ].filter(Boolean);
    if (space.length > 0) el.setAttribute(SPACE_ATTR, space.join(' '));
  }
}
