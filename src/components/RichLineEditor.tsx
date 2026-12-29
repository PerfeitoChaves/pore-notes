import {
  forwardRef,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type ClipboardEvent as ReactClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type SyntheticEvent,
} from 'react';
import { renderLiveInlineHtml } from '../lib/markdown';
import { characters } from '../lib/motion/typedText';

/**
 * The editable line exposes the same small surface the block editor used on its
 * <textarea>: `value`, `selectionStart/End`, `setSelectionRange`, `select`.
 * Offsets are always in raw Markdown characters.
 */
export type LineEditorElement = HTMLDivElement & {
  value: string;
  selectionStart: number;
  selectionEnd: number;
  readOnly: boolean;
  setSelectionRange: (start: number, end: number) => void;
  select: () => void;
  /** Splits the line at the given raw range, closing/reopening inline markup on each side. */
  splitAt: (start: number, end: number) => { before: string; after: string };
  /** With the caret at the end of a mark closed by `close`, moves it out of the mark. False anywhere else. */
  leaveMark: (close: string) => boolean;
  /** Puts the caret at the character under a screen point; false if the point is outside the line. */
  placeCaretAtPoint: (x: number, y: number) => boolean;
};

export function isLineEditorElement(el: unknown): el is LineEditorElement {
  return el instanceof HTMLElement && el.dataset.richLine === '1';
}

/** Line-level Markdown marker (`# `, `- `, `1. `, `- [ ] `, `> `) at the start of a line. */
export const LINE_PREFIX_RE = /^(?:#{1,4}\s+|\s*[-*]\s+\[[ xX]\]\s*|\s*[-*+]\s+|\s*\d+\.\s+|\s*>\s?)/;

const escapeAttr = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

const tok = (raw: string) => `<span class="md-tok">${escapeAttr(raw)}</span>`;

/** Empty, text-less hint: keeps textContent equal to the raw line. */
const hint = (label: string) => `<span class="md-live-ph" data-ph="${label}"></span>`;

interface PrefixRender {
  re: RegExp;
  lineClass: (m: RegExpMatchArray) => string;
  marker: (m: RegExpMatchArray) => string;
  placeholder: (m: RegExpMatchArray) => string;
}

/**
 * Block markers are hidden like inline tokens: "# " shows as a heading, "- " as a
 * bullet, "- [ ] " as a clickable box, "> " as a quote bar. Backspace at the start
 * of the line removes the marker (handled by the block editor).
 */
const PREFIXES: PrefixRender[] = [
  {
    re: /^(#{1,4})\s+/,
    lineClass: (m) => `block-rendered-heading block-rendered-h${m[1].length}`,
    marker: (m) => tok(m[0]),
    placeholder: (m) => (m[1].length === 1 ? 'Título' : m[1].length === 2 ? 'Subtítulo' : 'Título menor'),
  },
  {
    re: /^\s*[-*]\s+\[([ xX])\]\s*/,
    lineClass: (m) => `rich-line--task${m[1] === ' ' ? '' : ' rich-line--task-done'}`,
    marker: (m) =>
      `<span class="md-live-check" data-checked="${m[1] === ' ' ? '0' : '1'}" title="Marcar / desmarcar">${tok(m[0])}</span>`,
    placeholder: () => 'Tarefa',
  },
  {
    re: /^\s*[-*+]\s+/,
    lineClass: () => 'rich-line--list',
    marker: (m) => `<span class="md-live-bullet">${tok(m[0])}</span>`,
    placeholder: () => 'Item da lista',
  },
  {
    re: /^\s*(\d+)\.\s+/,
    lineClass: () => 'rich-line--list',
    marker: (m) => `<span class="md-live-ol" data-n="${m[1]}.">${tok(m[0])}</span>`,
    placeholder: () => 'Item da lista',
  },
  {
    re: /^\s*>\s?/,
    lineClass: () => 'rich-line--quote',
    marker: (m) => tok(m[0]),
    placeholder: () => 'Citação',
  },
];

function getLineClass(text: string): string {
  if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(text)) {
    return '';
  }
  for (const pre of PREFIXES) {
    const m = text.match(pre.re);
    if (m) return pre.lineClass(m);
  }
  return '';
}

function renderLine(text: string): { html: string; lineClass: string } {
  if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(text)) {
    return { html: `<span class="md-live-prefix">${escapeAttr(text)}</span>`, lineClass: '' };
  }
  for (const pre of PREFIXES) {
    const m = text.match(pre.re);
    if (m) {
      const rest = text.slice(m[0].length);
      return {
        // With no text yet the marker stays a (transparent) text node: the caret needs a
        // real text node to sit in, or Chrome types the first letters before the marker.
        html: rest
          ? `${pre.marker(m)}${renderLiveInlineHtml(rest)}`
          : `${pre.marker(m).replace('class="md-tok"', 'class="md-live-ghost"')}${hint(pre.placeholder(m))}`,
        lineClass: pre.lineClass(m),
      };
    }
  }
  return { html: renderLiveInlineHtml(text), lineClass: '' };
}

interface TextSlot {
  node: Text;
  start: number;
  end: number;
  /** Not shown as content (markup token or ghost marker): ignored when finding the line edges. */
  hidden: boolean;
  /** The caret may sit here (ghost markers yes, display:none tokens no). */
  caretable: boolean;
}

function collectSlots(root: HTMLElement): TextSlot[] {
  const slots: TextSlot[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let pos = 0;
  let node = walker.nextNode() as Text | null;
  while (node) {
    const len = node.data.length;
    const inTok = Boolean(node.parentElement?.closest('.md-tok'));
    const hidden = inTok || Boolean(node.parentElement?.closest('.md-live-ghost'));
    slots.push({ node, start: pos, end: pos + len, hidden, caretable: !inTok });
    pos += len;
    node = walker.nextNode() as Text | null;
  }
  return slots;
}

/** DOM point → raw offset. */
function pointToOffset(root: HTMLElement, container: Node, offset: number): number {
  if (container.nodeType === Node.TEXT_NODE) {
    let pos = 0;
    for (const slot of collectSlots(root)) {
      if (slot.node === container) return pos + offset;
      pos = slot.end;
    }
    return pos;
  }
  // Element container: count text before the child at `offset`.
  const range = document.createRange();
  range.selectNodeContents(root);
  try {
    range.setEnd(container, offset);
  } catch {
    return 0;
  }
  // Range#toString concatenates every Text node, hidden tokens included.
  return range.toString().length;
}

/** Raw offset → a caret point inside visible text (never inside a hidden token). */
function offsetToPoint(root: HTMLElement, offset: number): { node: Node; offset: number } {
  const slots = collectSlots(root);
  const visible = slots.filter((s) => !s.hidden && s.end > s.start);
  if (visible.length === 0) {
    const ghost = [...slots].reverse().find((sl) => sl.caretable);
    return ghost ? { node: ghost.node, offset: ghost.node.data.length } : { node: root, offset: 0 };
  }
  const inside = visible.find((s) => offset >= s.start && offset <= s.end);
  if (inside) return { node: inside.node, offset: offset - inside.start };
  const after = visible.find((s) => s.start >= offset);
  if (after) return { node: after.node, offset: 0 };
  const last = visible[visible.length - 1];
  return { node: last.node, offset: last.node.data.length };
}

function readRawSelection(root: HTMLElement): { start: number; end: number } | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  const a = pointToOffset(root, range.startContainer, range.startOffset);
  const b = pointToOffset(root, range.endContainer, range.endOffset);
  return { start: Math.min(a, b), end: Math.max(a, b) };
}

interface MarkSpan {
  el: Element;
  outerStart: number;
  innerStart: number;
  innerEnd: number;
  outerEnd: number;
  open: string;
  close: string;
}

/** Every rendered wrapper whose first and last children are hidden tokens (`**x**`, `{cor:a}x{/cor}`…). */
function collectMarkSpans(root: HTMLElement): MarkSpan[] {
  const spans: MarkSpan[] = [];
  const rawStartOf = (node: Node) => {
    const range = document.createRange();
    range.selectNodeContents(root);
    range.setEndBefore(node);
    return range.toString().length;
  };
  root.querySelectorAll('*').forEach((el) => {
    const first = el.firstElementChild;
    const last = el.lastElementChild;
    if (
      !first ||
      !last ||
      first === last ||
      !first.classList.contains('md-tok') ||
      !last.classList.contains('md-tok') ||
      el.firstChild !== first ||
      el.lastChild !== last
    ) {
      return;
    }
    const outerStart = rawStartOf(el);
    const open = first.textContent ?? '';
    const close = last.textContent ?? '';
    const outerEnd = outerStart + (el.textContent ?? '').length;
    spans.push({
      el,
      outerStart,
      innerStart: outerStart + open.length,
      innerEnd: outerEnd - close.length,
      outerEnd,
      open,
      close,
    });
  });
  return spans;
}

/**
 * Splits a line at [start, end) without breaking inline markup: a split inside
 * `{cor:azul}abc|def{/cor}` gives `{cor:azul}abc{/cor}` + `{cor:azul}def{/cor}`.
 */
function splitBalanced(root: HTMLElement, value: string, start: number, end: number): { before: string; after: string } {
  const spans = collectMarkSpans(root);
  // A cut right inside a wrapper's edge moves outside it, so no empty wrapper is left behind.
  const toEdge = (pos: number) => {
    for (let changed = true; changed; ) {
      changed = false;
      for (const s of spans) {
        if (pos === s.innerStart && pos > s.outerStart) {
          pos = s.outerStart;
          changed = true;
        } else if (pos === s.innerEnd && pos < s.outerEnd) {
          pos = s.outerEnd;
          changed = true;
        }
      }
    }
    return pos;
  };
  const cutA = toEdge(start);
  const cutB = Math.max(cutA, toEdge(end));
  const closing = spans
    .filter((s) => s.innerStart < cutA && cutA < s.innerEnd)
    .sort((a, b) => b.outerStart - a.outerStart); // innermost first
  const reopening = spans
    .filter((s) => s.innerStart < cutB && cutB < s.innerEnd)
    .sort((a, b) => a.outerStart - b.outerStart); // outermost first
  return {
    before: value.slice(0, cutA) + closing.map((s) => s.close).join(''),
    after: reopening.map((s) => s.open).join('') + value.slice(cutB),
  };
}

/**
 * With the marks hidden, "last letter in bold" and "first one after the bold"
 * are the same place on screen, and the browser always types in the bold. An
 * empty image between the two is the only thing that makes them two places: it
 * adds nothing to the text, and keyboards that compose words respect it. It is
 * there only while the caret stands right after a mark.
 */
const AFTER_MARK = 'md-after';

const getAfterMark = (root: HTMLElement) => root.querySelector(`.${AFTER_MARK}`);

function putCaretAfterMark(mark: Element) {
  const gate = document.createElement('img');
  gate.className = AFTER_MARK;
  gate.alt = '';
  mark.after(gate);
  const range = document.createRange();
  range.setStartAfter(gate);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}

/** True while the caret stands right after a mark, out of it. */
function isAfterMark(root: HTMLElement): boolean {
  const gate = getAfterMark(root);
  const sel = window.getSelection();
  if (!gate || !sel?.isCollapsed || !sel.focusNode || !root.contains(sel.focusNode)) return false;
  const between = document.createRange();
  between.setStartAfter(gate);
  if (between.comparePoint(sel.focusNode, sel.focusOffset) < 0) return false;
  between.setEnd(sel.focusNode, sel.focusOffset);
  return between.toString() === '';
}

/** From the end of a mark, the offset out of it and of any other that ends there too. */
function outOfMarks(spans: MarkSpan[], offset: number): number {
  const mark = spans.find((s) => s.innerEnd === offset);
  return mark ? outOfMarks(spans, mark.outerEnd) : offset;
}

/** Raw characters before/after the caret that are all hidden tokens count as the line edge. */
function normalizeOffset(root: HTMLElement, offset: number, length: number): number {
  const slots = collectSlots(root);
  const visibleBefore = slots.some((s) => !s.hidden && s.start < offset);
  if (!visibleBefore) return 0;
  const visibleAfter = slots.some((s) => !s.hidden && s.end > offset);
  if (!visibleAfter) return length;
  return offset;
}

/** The end of the line is after everything in it, marks too. For a click or the End key. */
function settleAtLineEnd(el: LineEditorElement) {
  const sel = readRawSelection(el);
  const { length } = el.value;
  if (!sel || sel.start !== sel.end || sel.start === length) return;
  if (normalizeOffset(el, sel.start, length) === length) el.setSelectionRange(length, length);
}

/** Back from right after a mark to its last letter, where the arrow and Backspace keys go on from. */
function stepIntoMark(el: LineEditorElement) {
  const gate = getAfterMark(el);
  if (!gate) return;
  const at = pointToOffset(el, gate, 0);
  const letter = collectSlots(el).filter((s) => !s.hidden && s.end > s.start && s.end <= at).pop();
  gate.remove();
  if (letter) window.getSelection()?.collapse(letter.node, letter.node.data.length);
}

/**
 * The caret at the edge of a mark is on the side it came from: walking to the
 * end of a bold word goes on in bold, walking back to it from the text after
 * goes on out of it. At the end of the line, one more step to the right leaves
 * the mark. Returns true when the key is done.
 */
function crossMarkEdge(el: LineEditorElement, e: ReactKeyboardEvent): boolean {
  if (e.altKey) return false;
  if (e.key === 'ArrowLeft' && isAfterMark(el)) {
    stepIntoMark(el);
    return false;
  }
  const sel = readRawSelection(el);
  if (!sel || sel.start !== sel.end || e.shiftKey || e.ctrlKey || e.metaKey) return false;
  const at = sel.start;
  if (e.key === 'ArrowLeft') {
    const mark = collectMarkSpans(el).find(
      (s) => s.outerEnd < at && characters(el.value.slice(s.outerEnd, at), 0).length === 1,
    );
    if (mark) el.setSelectionRange(mark.outerEnd, mark.outerEnd);
    return Boolean(mark);
  }
  if (e.key === 'ArrowRight' && normalizeOffset(el, at, el.value.length) === el.value.length) {
    const out = outOfMarks(collectMarkSpans(el), at);
    if (out !== at) el.setSelectionRange(out, out);
    return out !== at;
  }
  return false;
}

interface RichLineEditorProps {
  value: string;
  placeholder?: string;
  spellCheck?: boolean;
  lang?: string;
  ariaLabel?: string;
  extraAttrs?: Record<string, string | boolean | undefined>;
  onChangeValue: (value: string) => void;
  onKeyDown: (e: ReactKeyboardEvent<LineEditorElement>) => void;
  onSelect: (e: SyntheticEvent<LineEditorElement>) => void;
  onFocus: () => void;
  onBlur: () => void;
}

/**
 * WYSIWYG line for the "Escrever" mode: shows colors, highlight, bold, fonts…
 * already applied while you type, but stores plain pore. Markdown underneath.
 */
export const RichLineEditor = forwardRef<LineEditorElement | null, RichLineEditorProps>(
  function RichLineEditor(
    { value, placeholder, spellCheck, lang, ariaLabel, extraAttrs, onChangeValue, onKeyDown, onSelect, onFocus, onBlur },
    ref,
  ) {
    const elRef = useRef<LineEditorElement | null>(null);
    const renderedRef = useRef<string | null>(null);
    const composingRef = useRef(false);
    /** The End key was pressed and the caret has not moved yet. */
    const endKeyRef = useRef(false);
    const lastSelRef = useRef<{ start: number; end: number }>({ start: value.length, end: value.length });

    useImperativeHandle(ref, () => elRef.current as LineEditorElement, []);

    const attach = useCallback((node: HTMLDivElement | null) => {
      if (!node) {
        elRef.current = null;
        return;
      }
      const el = node as LineEditorElement;
      if (!Object.prototype.hasOwnProperty.call(el, 'value')) {
        const currentSel = () => {
          if (document.activeElement === el) {
            const live = readRawSelection(el);
            if (live) lastSelRef.current = live;
          }
          return lastSelRef.current;
        };
        Object.defineProperties(el, {
          value: { get: () => el.textContent ?? '', configurable: true },
          readOnly: { get: () => false, configurable: true },
          selectionStart: {
            get: () => {
              const len = (el.textContent ?? '').length;
              return Math.min(normalizeOffset(el, currentSel().start, len), len);
            },
            configurable: true,
          },
          selectionEnd: {
            get: () => {
              const len = (el.textContent ?? '').length;
              const sel = currentSel();
              if (sel.end === sel.start) {
                return Math.min(normalizeOffset(el, sel.start, len), len);
              }
              return Math.min(normalizeOffset(el, sel.end, len), len);
            },
            configurable: true,
          },
          setSelectionRange: {
            value: (start: number, end: number) => {
              lastSelRef.current = { start, end };
              getAfterMark(el)?.remove();
              const mark = start === end && collectMarkSpans(el).find((s) => s.outerEnd === start);
              if (mark) {
                putCaretAfterMark(mark.el);
                return;
              }
              const a = offsetToPoint(el, start);
              const b = offsetToPoint(el, end);
              const sel = window.getSelection();
              if (!sel) return;
              const range = document.createRange();
              range.setStart(a.node, a.offset);
              range.setEnd(b.node, b.offset);
              sel.removeAllRanges();
              sel.addRange(range);
            },
            configurable: true,
          },
          select: {
            value: () => {
              el.focus();
              el.setSelectionRange(0, (el.textContent ?? '').length);
            },
            configurable: true,
          },
          splitAt: {
            value: (start: number, end: number) =>
              splitBalanced(el, el.textContent ?? '', start, end),
            configurable: true,
          },
          leaveMark: {
            value: (close: string) => {
              const sel = readRawSelection(el);
              if (!sel || sel.start !== sel.end) return false;
              const spans = collectMarkSpans(el);
              let mark = spans.find((s) => s.innerEnd === sel.start);
              while (mark && mark.close !== close) {
                const { outerEnd } = mark;
                mark = spans.find((s) => s.innerEnd === outerEnd);
              }
              if (mark) el.setSelectionRange(mark.outerEnd, mark.outerEnd);
              return Boolean(mark);
            },
            configurable: true,
          },
          placeCaretAtPoint: {
            value: (x: number, y: number) => {
              const doc = document as Document & {
                caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
              };
              let node: Node | null = null;
              let offset = 0;
              const pos = doc.caretPositionFromPoint?.(x, y);
              if (pos) {
                node = pos.offsetNode;
                offset = pos.offset;
              } else {
                const range = document.caretRangeFromPoint?.(x, y);
                if (range) {
                  node = range.startContainer;
                  offset = range.startOffset;
                }
              }
              if (!node || !el.contains(node)) return false;
              const raw = pointToOffset(el, node, offset);
              el.setSelectionRange(raw, raw);
              settleAtLineEnd(el);
              return true;
            },
            configurable: true,
          },
        });
      }
      elRef.current = el;
    }, []);

    // Re-render the styled HTML whenever the raw value changes, keeping the caret.
    useLayoutEffect(() => {
      const el = elRef.current;
      if (!el || composingRef.current) return;
      if (renderedRef.current === value && el.textContent === value) return;
      const focused = document.activeElement === el;
      const sel = focused ? readRawSelection(el) : null;
      el.innerHTML = renderLine(value).html;
      renderedRef.current = value;
      if (focused && sel) {
        el.setSelectionRange(Math.min(sel.start, value.length), Math.min(sel.end, value.length));
      }
    }, [value]);

    const emitChange = () => {
      const el = elRef.current;
      if (!el) return;
      const next = el.textContent ?? '';
      const sel = readRawSelection(el);
      if (sel) lastSelRef.current = sel;
      if (next !== value) onChangeValue(next);
    };

    const replaceRangeWith = (text: string) => {
      const el = elRef.current;
      if (!el) return;
      const current = el.textContent ?? value;
      const start = Math.min(el.selectionStart, current.length);
      const end = Math.min(el.selectionEnd, current.length);
      const clean = text.replace(/\r\n?/g, '\n');
      const next = `${current.slice(0, start)}${clean}${current.slice(end)}`;
      const caret = start + clean.length;
      lastSelRef.current = { start: caret, end: caret };
      if (!clean.includes('\n')) {
        el.innerHTML = renderLine(next).html;
        renderedRef.current = next;
        el.setSelectionRange(caret, caret);
      }
      onChangeValue(next);
    };

    const handleBeforeInput = (e: InputEvent) => {
      const type = e.inputType;
      if (/^delete.*Backward$/.test(type) && elRef.current && isAfterMark(elRef.current)) {
        stepIntoMark(elRef.current);
        return;
      }
      if (type.startsWith('format')) {
        e.preventDefault();
        return;
      }
      if (type === 'insertParagraph' || type === 'insertLineBreak') {
        e.preventDefault();
        replaceRangeWith('\n');
        return;
      }
      if (type === 'insertFromDrop' || type === 'insertFromPaste') {
        const text = e.dataTransfer?.getData('text/plain');
        if (typeof text === 'string' && text.length > 0) {
          e.preventDefault();
          replaceRangeWith(text);
        }
      }
    };

    const beforeInputRef = useRef(handleBeforeInput);
    beforeInputRef.current = handleBeforeInput;

    useLayoutEffect(() => {
      const el = elRef.current;
      if (!el) return;
      const listener = (ev: Event) => beforeInputRef.current(ev as InputEvent);
      el.addEventListener('beforeinput', listener);
      return () => el.removeEventListener('beforeinput', listener);
    }, []);

    const handleCopy = (e: ReactClipboardEvent<HTMLDivElement>, cut: boolean) => {
      const el = elRef.current;
      if (!el) return;
      const sel = readRawSelection(el);
      if (!sel || sel.end <= sel.start) return;
      const current = el.textContent ?? value;
      e.preventDefault();
      e.clipboardData.setData('text/plain', current.slice(sel.start, sel.end));
      if (cut) {
        const next = `${current.slice(0, sel.start)}${current.slice(sel.end)}`;
        lastSelRef.current = { start: sel.start, end: sel.start };
        el.innerHTML = renderLine(next).html;
        renderedRef.current = next;
        el.setSelectionRange(sel.start, sel.start);
        onChangeValue(next);
      }
    };

    const settleEndKey = () => {
      if (endKeyRef.current && elRef.current && !composingRef.current) settleAtLineEnd(elRef.current);
      endKeyRef.current = false;
    };

    const lineClass = getLineClass(value);

    return (
      <div
        ref={attach}
        data-rich-line="1"
        className={`rich-line${lineClass ? ` ${lineClass}` : ''}`}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="false"
        aria-label={ariaLabel}
        data-placeholder={placeholder}
        data-empty={value === '' ? '1' : undefined}
        spellCheck={spellCheck}
        lang={lang}
        {...extraAttrs}
        onInput={() => {
          if (!composingRef.current) emitChange();
        }}
        onMouseDown={(e) => {
          // The task box is drawn by CSS on the hidden "- [ ] " marker: clicking it toggles.
          if (!(e.target instanceof Element) || !e.target.closest('.md-live-check')) return;
          e.preventDefault();
          const toggled = value.replace(/^(\s*[-*]\s+\[)([ xX])(\])/, (_m, a: string, mark: string, c: string) =>
            `${a}${mark === ' ' ? 'x' : ' '}${c}`,
          );
          if (toggled !== value) onChangeValue(toggled);
        }}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={() => {
          composingRef.current = false;
          emitChange();
        }}
        onKeyDown={(e) => {
          onKeyDown(e as ReactKeyboardEvent<LineEditorElement>);
          const el = elRef.current;
          if (!el || e.defaultPrevented || composingRef.current) return;
          endKeyRef.current = e.key === 'End' && !e.shiftKey;
          if (crossMarkEdge(el, e)) e.preventDefault();
        }}
        onKeyUp={(e) => {
          if (e.key === 'End') settleEndKey();
        }}
        onClick={() => {
          if (elRef.current && !composingRef.current) settleAtLineEnd(elRef.current);
        }}
        onSelect={(e) => {
          const el = elRef.current;
          if (el) {
            settleEndKey();
            if (!composingRef.current && !isAfterMark(el)) getAfterMark(el)?.remove();
            const sel = readRawSelection(el);
            if (sel) lastSelRef.current = sel;
          }
          onSelect(e as SyntheticEvent<LineEditorElement>);
        }}
        onCopy={(e) => handleCopy(e, false)}
        onCut={(e) => handleCopy(e, true)}
        onFocus={onFocus}
        onBlur={onBlur}
      />
    );
  },
);
