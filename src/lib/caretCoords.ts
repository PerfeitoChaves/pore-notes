export interface CaretViewportMetrics {
  x: number;
  y: number;
  height: number;
}

const SUPPORTED_INPUT_TYPES = new Set(['text', 'search', 'url', 'tel']);

const COPIED_STYLE_PROPS = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'fontVariant',
  'letterSpacing',
  'wordSpacing',
  'textIndent',
  'textTransform',
  'textAlign',
  'direction',
  'tabSize',
  'lineHeight',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
] as const;

interface MirrorNodes {
  mirrorEl: HTMLDivElement;
  beforeNode: Text;
  markerSpan: HTMLSpanElement;
}

let cachedMirror: MirrorNodes | null = null;

function ensureMirrorNodes(): MirrorNodes | null {
  if (typeof document === 'undefined' || !document.body) return null;
  if (cachedMirror && cachedMirror.mirrorEl.isConnected) {
    return cachedMirror;
  }

  const mirrorEl = document.createElement('div');
  mirrorEl.setAttribute('aria-hidden', 'true');
  mirrorEl.dataset.poreCaretMirror = 'true';
  Object.assign(mirrorEl.style, {
    position: 'fixed',
    top: '-9999px',
    left: '-9999px',
    visibility: 'hidden',
    pointerEvents: 'none',
    boxSizing: 'border-box',
    border: '0',
    margin: '0',
    overflow: 'hidden',
    contain: 'layout style',
  });

  const beforeNode = document.createTextNode('');
  const markerSpan = document.createElement('span');
  markerSpan.textContent = '\u200b';
  mirrorEl.append(beforeNode, markerSpan);
  document.body.appendChild(mirrorEl);

  cachedMirror = { mirrorEl, beforeNode, markerSpan };
  return cachedMirror;
}

/**
 * Checks whether the given DOM element is an editable text input/textarea
 * compatible with the GPU typing animation overlay.
 */
export function isSupportedTextEntry(
  el: Element | null,
): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) {
    return !el.readOnly && !el.disabled;
  }
  if (el instanceof HTMLInputElement) {
    if (el.readOnly || el.disabled) return false;
    const inputType = (el.type || 'text').toLowerCase();
    return SUPPORTED_INPUT_TYPES.has(inputType);
  }
  return false;
}

/**
 * The box inside a field's border, from the corner of the field. `clientLeft`
 * and its siblings will not do for an `<input>`: there Chrome counts the
 * padding as border, and everything would be drawn that far from the text.
 */
function insideBorder(el: HTMLInputElement | HTMLTextAreaElement, style: CSSStyleDeclaration) {
  if (el instanceof HTMLTextAreaElement) {
    return { left: el.clientLeft, top: el.clientTop, width: el.clientWidth, height: el.clientHeight };
  }
  const left = parseFloat(style.borderLeftWidth) || 0;
  const top = parseFloat(style.borderTopWidth) || 0;
  return {
    left,
    top,
    width: el.offsetWidth - left - (parseFloat(style.borderRightWidth) || 0),
    height: el.offsetHeight - top - (parseFloat(style.borderBottomWidth) || 0),
  };
}

/**
 * Computes viewport coordinates `(x, y, height)` for the active collapsed caret
 * inside a focused `<input>` or `<textarea>` using a reusable offscreen mirror.
 */
export function getCaretViewportMetrics(
  el: HTMLInputElement | HTMLTextAreaElement,
): CaretViewportMetrics | null {
  if (!el.isConnected) return null;
  const selStart = el.selectionStart;
  const selEnd = el.selectionEnd;
  if (selStart === null || selEnd === null || selStart !== selEnd) {
    return null;
  }

  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;

  const nodes = ensureMirrorNodes();
  if (!nodes) return null;

  const { mirrorEl, beforeNode, markerSpan } = nodes;
  const computed = window.getComputedStyle(el);
  for (const prop of COPIED_STYLE_PROPS) {
    mirrorEl.style[prop] = computed[prop];
  }

  const inside = insideBorder(el, computed);
  const value = el.value;
  const pos = Math.max(0, Math.min(selStart, value.length));
  const fontSizePx = parseFloat(computed.fontSize) || 16;

  let x: number;
  let y: number;
  let height: number;

  if (el instanceof HTMLInputElement) {
    mirrorEl.style.whiteSpace = 'pre';
    mirrorEl.style.wordWrap = 'normal';
    mirrorEl.style.overflowWrap = 'normal';
    mirrorEl.style.wordBreak = 'normal';
    mirrorEl.style.width = 'auto';
    mirrorEl.style.minWidth = `${inside.width}px`;

    beforeNode.nodeValue = value.slice(0, pos);
    markerSpan.textContent = '\u200b';

    const mirrorRect = mirrorEl.getBoundingClientRect();
    const markerRect = markerSpan.getBoundingClientRect();

    x = rect.left + inside.left + (markerRect.left - mirrorRect.left) - el.scrollLeft;

    const padTop = parseFloat(computed.paddingTop) || 0;
    const padBottom = parseFloat(computed.paddingBottom) || 0;
    const contentTop = rect.top + inside.top + padTop;
    const contentHeight = Math.max(0, inside.height - padTop - padBottom);
    height = Math.round(
      Math.min(Math.max(fontSizePx * 1.24, 14), Math.max(14, inside.height - 2)),
    );
    y = contentTop + (contentHeight - height) / 2;
  } else {
    mirrorEl.style.whiteSpace = 'pre-wrap';
    mirrorEl.style.wordWrap = 'break-word';
    mirrorEl.style.overflowWrap = computed.overflowWrap || 'break-word';
    mirrorEl.style.wordBreak = computed.wordBreak || 'normal';
    mirrorEl.style.minWidth = '0';
    mirrorEl.style.width = `${inside.width}px`;

    beforeNode.nodeValue = value.slice(0, pos);
    if (pos >= value.length || value[pos] === '\n') {
      markerSpan.textContent = '\u200b';
    } else {
      markerSpan.textContent = value.slice(pos, pos + 64);
    }

    const mirrorRect = mirrorEl.getBoundingClientRect();
    const markerRect = markerSpan.getClientRects()[0] ?? markerSpan.getBoundingClientRect();
    const rawHeight = markerRect.height || fontSizePx * 1.24;
    height = Math.round(Math.max(14, Math.min(rawHeight, fontSizePx * 1.36)));

    x = rect.left + inside.left + (markerRect.left - mirrorRect.left) - el.scrollLeft;
    const rawY = rect.top + inside.top + (markerRect.top - mirrorRect.top) - el.scrollTop;
    y = rawY + (rawHeight - height) / 2;
  }

  if (
    x < rect.left - 3 ||
    x > rect.right + 3 ||
    y + height < rect.top - 2 ||
    y > rect.bottom + 2
  ) {
    return null;
  }

  return { x, y, height };
}

export interface TextSpanViewportRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface SpanMirrorNodes {
  mirrorEl: HTMLDivElement;
  beforeNode: Text;
  spanEl: HTMLSpanElement;
  spanTextNode: Text;
  afterNode: Text;
}

let cachedSpanMirror: SpanMirrorNodes | null = null;

function ensureSpanMirrorNodes(): SpanMirrorNodes | null {
  if (typeof document === 'undefined' || !document.body) return null;
  if (cachedSpanMirror && cachedSpanMirror.mirrorEl.isConnected) {
    return cachedSpanMirror;
  }

  const mirrorEl = document.createElement('div');
  mirrorEl.setAttribute('aria-hidden', 'true');
  mirrorEl.dataset.poreSpanMirror = 'true';
  Object.assign(mirrorEl.style, {
    position: 'fixed',
    top: '-9999px',
    left: '-9999px',
    visibility: 'hidden',
    pointerEvents: 'none',
    boxSizing: 'border-box',
    border: '0',
    margin: '0',
    overflow: 'hidden',
    contain: 'layout style',
  });

  const beforeNode = document.createTextNode('');
  const spanEl = document.createElement('span');
  const spanTextNode = document.createTextNode('');
  spanEl.appendChild(spanTextNode);
  const afterNode = document.createTextNode('');
  mirrorEl.append(beforeNode, spanEl, afterNode);
  document.body.appendChild(mirrorEl);

  cachedSpanMirror = { mirrorEl, beforeNode, spanEl, spanTextNode, afterNode };
  return cachedSpanMirror;
}

/**
 * Computes clipped viewport bounding rectangles for a substring `[start, start + length)`
 * inside an `<input>` or `<textarea>` so inline underlines sit precisely under each flagged word.
 */
export function getTextControlSpanRects(
  el: HTMLInputElement | HTMLTextAreaElement,
  start: number,
  length: number,
): TextSpanViewportRect[] {
  if (!el.isConnected || length <= 0) return [];
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return [];

  const nodes = ensureSpanMirrorNodes();
  if (!nodes) return [];

  const { mirrorEl, beforeNode, spanEl, spanTextNode, afterNode } = nodes;
  const computed = window.getComputedStyle(el);
  for (const prop of COPIED_STYLE_PROPS) {
    mirrorEl.style[prop] = computed[prop];
  }

  const inside = insideBorder(el, computed);
  const value = el.value;
  const safeStart = Math.max(0, Math.min(start, value.length));
  const safeEnd = Math.max(safeStart, Math.min(safeStart + length, value.length));
  if (safeEnd <= safeStart) return [];

  if (el instanceof HTMLInputElement) {
    mirrorEl.style.whiteSpace = 'pre';
    mirrorEl.style.wordWrap = 'normal';
    mirrorEl.style.overflowWrap = 'normal';
    mirrorEl.style.wordBreak = 'normal';
    mirrorEl.style.width = 'auto';
    mirrorEl.style.minWidth = `${inside.width}px`;
  } else {
    mirrorEl.style.whiteSpace = 'pre-wrap';
    mirrorEl.style.wordWrap = 'break-word';
    mirrorEl.style.overflowWrap = computed.overflowWrap || 'break-word';
    mirrorEl.style.wordBreak = computed.wordBreak || 'normal';
    mirrorEl.style.minWidth = '0';
    mirrorEl.style.width = `${inside.width}px`;
  }

  beforeNode.nodeValue = value.slice(0, safeStart);
  spanTextNode.nodeValue = value.slice(safeStart, safeEnd);
  afterNode.nodeValue = value.slice(safeEnd, Math.min(value.length, safeEnd + 64));

  const mirrorRect = mirrorEl.getBoundingClientRect();
  const rawRects = Array.from(spanEl.getClientRects());
  if (rawRects.length === 0) return [];

  const viewLeft = rect.left + inside.left;
  const viewTop = rect.top + inside.top;
  const viewRight = viewLeft + inside.width;
  const viewBottom = viewTop + inside.height;

  const out: TextSpanViewportRect[] = [];
  for (const r of rawRects) {
    if (r.width <= 0.5 || r.height <= 0.5) continue;
    const rawL = viewLeft + (r.left - mirrorRect.left) - el.scrollLeft;
    const rawT = viewTop + (r.top - mirrorRect.top) - el.scrollTop;
    const rawR = rawL + r.width;
    const rawB = rawT + r.height;

    const clippedL = Math.max(viewLeft, rawL);
    const clippedT = Math.max(viewTop, rawT);
    const clippedR = Math.min(viewRight, rawR);
    const clippedB = Math.min(viewBottom, rawB);
    if (clippedR - clippedL < 2 || clippedB - clippedT < 2) continue;

    out.push({
      left: clippedL,
      top: clippedT,
      width: clippedR - clippedL,
      height: clippedB - clippedT,
    });
  }
  return out;
}
