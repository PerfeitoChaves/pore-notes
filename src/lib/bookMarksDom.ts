/**
 * Draws a chapter's marks into its frame and turns selections back into text
 * offsets. Marks are inline <span>s around the marked text: wrapping only
 * splits text nodes, so the chapter's text (and so every offset) stays the
 * same, and the page layout does not move.
 */
import { collectText } from './epub.ts';
import { resolveAnchor, type BookMark } from './bookAnnotations.ts';

export const MARK_ATTR = 'data-pore-mark';
const TAG_CLASS = 'pore-mark-tag';

/** The text offset of a DOM point (as a selection or caret gives it). */
export function offsetOfPoint(
  collected: ReturnType<typeof collectText>,
  container: Node,
  offset: number,
): number {
  const { nodes, starts, text } = collected;
  if (container.nodeType === Node.TEXT_NODE) {
    const i = nodes.indexOf(container as Text);
    if (i >= 0) return starts[i] + Math.min(offset, (container as Text).length);
  }
  // An element boundary: the first text node at or after it.
  const doc = container.ownerDocument ?? (container as Document);
  try {
    const point = doc.createRange();
    point.setStart(container, offset);
    for (let i = 0; i < nodes.length; i++) {
      if (point.comparePoint(nodes[i], 0) >= 0) return starts[i];
    }
  } catch {
    return text.length;
  }
  return text.length;
}

/** A DOM range for text offsets, or null when they fall outside the text. */
export function rangeForOffsets(
  doc: Document,
  collected: ReturnType<typeof collectText>,
  start: number,
  end: number,
): Range | null {
  const { nodes, starts, text } = collected;
  if (!nodes.length || start < 0 || end > text.length || end < start) return null;
  const locate = (offset: number, preferNext: boolean) => {
    let lo = 0;
    let hi = nodes.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    // An offset on a block break belongs to the next node when starting.
    if (preferNext && offset >= starts[lo] + nodes[lo].length && lo + 1 < nodes.length) {
      return { node: nodes[lo + 1], offset: 0 };
    }
    return { node: nodes[lo], offset: Math.min(nodes[lo].length, Math.max(0, offset - starts[lo])) };
  };
  const a = locate(start, true);
  const b = locate(end, false);
  const range = doc.createRange();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  return range;
}

/** Removes every mark drawn earlier, leaving the book's own markup. */
export function clearMarks(doc: Document): void {
  for (const tag of Array.from(doc.querySelectorAll(`.${TAG_CLASS}`))) tag.remove();
  const parents = new Set<Node>();
  for (const span of Array.from(doc.querySelectorAll(`span[${MARK_ATTR}]`))) {
    const parent = span.parentNode;
    if (!parent) continue;
    while (span.firstChild) parent.insertBefore(span.firstChild, span);
    parent.removeChild(span);
    parents.add(parent);
  }
  for (const p of parents) p.normalize();
}

function wrapText(doc: Document, node: Text, from: number, to: number, mark: BookMark): HTMLElement | null {
  if (to <= from) return null;
  if (!node.nodeValue?.slice(from, to).trim()) return null;
  const parent = node.parentElement;
  // Text straight inside tables or SVG cannot take a <span>.
  if (!parent || parent.closest('svg') || /^(table|tbody|thead|tfoot|tr)$/i.test(parent.localName)) return null;
  let piece = node;
  if (from > 0) piece = piece.splitText(from);
  if (to - from < piece.length) piece.splitText(to - from);
  const span = doc.createElement('span');
  span.setAttribute(MARK_ATTR, mark.id);
  span.className = `pore-mark pore-mark--${mark.style} pore-mark--${mark.color}`;
  parent.insertBefore(span, piece);
  span.appendChild(piece);
  return span;
}

/**
 * Draws `marks` (all of the chapter shown) into the frame. Returns the ids of
 * marks whose passage could not be found.
 */
export function paintMarks(doc: Document, marks: BookMark[]): string[] {
  clearMarks(doc);
  const body = doc.body;
  if (!body || marks.length === 0) return [];
  const missing: string[] = [];
  const resolved: Array<{ mark: BookMark; start: number; end: number }> = [];
  let cached = collectText(body);
  for (const mark of marks) {
    const at = resolveAnchor(cached.text, mark.start, mark.end, mark.quote);
    if (at) resolved.push({ mark, ...at });
    else missing.push(mark.id);
  }
  // Longer marks first, so a short mark inside a long one ends up innermost
  // and is the one a click finds.
  resolved.sort((a, b) => b.end - b.start - (a.end - a.start));
  let dirty = false;
  for (const { mark, start, end } of resolved) {
    // Earlier wraps split text nodes, so refresh only after a mark actually wrapped nodes.
    if (dirty) {
      cached = collectText(body);
      dirty = false;
    }
    const { nodes, starts } = cached;
    let last: HTMLElement | null = null;
    for (let i = 0; i < nodes.length; i++) {
      const s = starts[i];
      const e = s + nodes[i].length;
      if (e <= start) continue;
      if (s >= end) break;
      const span = wrapText(doc, nodes[i], Math.max(0, start - s), Math.min(nodes[i].length, end - s), mark);
      if (span) {
        last = span;
        dirty = true;
      }
    }
    if (last && (mark.note.trim() || mark.favorite)) {
      const tag = doc.createElement('span');
      tag.className = `${TAG_CLASS} pore-mark--${mark.color}`;
      tag.setAttribute(MARK_ATTR, mark.id);
      tag.setAttribute('data-tag', mark.favorite && mark.note.trim() ? 'both' : mark.favorite ? 'fav' : 'note');
      last.after(tag);
    }
  }
  return missing;
}

/** Briefly pulses a mark, after jumping to it. */
export function flashMark(doc: Document, id: string): void {
  const spans = Array.from(doc.querySelectorAll(`span[${MARK_ATTR}="${CSS.escape(id)}"]`));
  for (const s of spans) s.classList.add('is-flash');
  window.setTimeout(() => {
    for (const s of spans) s.classList.remove('is-flash');
  }, 1600);
}

/** Frame styles for marks, by colour and style. */
export function marksCss(colors: Record<string, string>, dark: boolean): string {
  const out: string[] = [
    `.pore-mark { cursor: pointer; border-radius: 2px; -webkit-box-decoration-break: clone; box-decoration-break: clone; transition: background-color 160ms ease, box-shadow 160ms ease; }`,
    `.pore-mark.is-flash { animation: pore-mark-flash 1.5s ease; }`,
    `@keyframes pore-mark-flash { 0%, 60% { box-shadow: 0 0 0 3px color-mix(in srgb, currentColor 22%, transparent); } 100% { box-shadow: none; } }`,
    `.pore-mark-tag { display: inline-block; position: relative; width: 0; height: 1em; vertical-align: top; cursor: pointer; text-indent: 0; }`,
    `.pore-mark-tag::after { position: absolute; left: 1px; top: -0.55em; font: 700 10px/1 system-ui, sans-serif; white-space: nowrap; }`,
    `.pore-mark-tag[data-tag="note"]::after { content: '✎'; }`,
    `.pore-mark-tag[data-tag="fav"]::after { content: '★'; }`,
    `.pore-mark-tag[data-tag="both"]::after { content: '★✎'; }`,
  ];
  const fill = dark ? 34 : 42;
  for (const [id, hex] of Object.entries(colors)) {
    out.push(
      `.pore-mark.pore-mark--highlight.pore-mark--${id} { background-color: color-mix(in srgb, ${hex} ${fill}%, transparent) !important; }`,
      `.pore-mark.pore-mark--underline.pore-mark--${id} { text-decoration: underline 2px ${hex} !important; text-underline-offset: 3px; text-decoration-skip-ink: none; }`,
      `.pore-mark.pore-mark--wavy.pore-mark--${id} { text-decoration: underline wavy 1.5px ${hex} !important; text-underline-offset: 3px; text-decoration-skip-ink: none; }`,
      `.pore-mark-tag.pore-mark--${id}::after { color: ${hex} !important; }`,
    );
  }
  return out.join('\n');
}
