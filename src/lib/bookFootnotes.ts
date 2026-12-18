import type { EpubBook } from './epub.ts';
import { findZipKey, splitFragment } from './epubPaths.ts';

export interface ExtractedFootnote {
  label: string;
  text: string;
  target: string;
}

const NOTE_CLASS_RE = /\b(foot|end)?note(-?ref)?|fnref|noteref\b/i;
const NOTE_ROLE_RE = /\b(doc-)?noteref\b/i;
const BACKLINK_TEXT_RE = /^(?:↩|↑|←|\^|voltar|back|retornar)(?:\s*[\d*†‡§]+)?$/i;
const MARKER_ONLY_RE = /^\[?\(?(?:\d{1,3}[a-z]?|[a-z]|[*†‡§¶]+|(?:n\.?|nota)\s*\d{1,3})\)?\]?\.?$/i;

/**
 * True when short link text looks like a footnote or endnote marker
 * (e.g. "1", "12", "[4]", "(3)", "*", "†", "‡", "§", "a", "n. 2", "nota 1").
 */
export function looksLikeFootnoteLabel(text: string): boolean {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean || clean.length > 12) return false;
  return MARKER_ONLY_RE.test(clean);
}

/**
 * True when an EPUB link points to an internal fragment and carries semantic,
 * structural, or visual cues of being a footnote/endnote reference.
 */
export function isFootnoteLink(el: Element): boolean {
  const poreHref = el.getAttribute('data-pore-href') ?? '';
  const rawAttrHref = el.getAttribute('href') ?? '';
  const target = poreHref || (rawAttrHref !== '#' ? rawAttrHref : '');
  if (!target.includes('#') || !splitFragment(target).fragment) return false;

  const role = el.getAttribute('role') ?? '';
  const epubType =
    el.getAttribute('epub:type') ??
    (typeof el.getAttributeNS === 'function'
      ? el.getAttributeNS('http://www.idpf.org/2007/ops', 'type') ?? ''
      : '');
  if (NOTE_ROLE_RE.test(role) || NOTE_ROLE_RE.test(epubType)) return true;

  const cls = el.getAttribute('class') ?? '';
  if (NOTE_CLASS_RE.test(cls)) return true;

  if (typeof el.closest === 'function' && el.closest('sup')) return true;
  if (typeof el.querySelector === 'function' && el.querySelector('sup')) return true;

  return looksLikeFootnoteLabel(el.textContent ?? '');
}

const BLOCK_PARA_TAGS = new Set([
  'p',
  'div',
  'li',
  'blockquote',
  'dd',
  'dt',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
]);

function normalizeInlineText(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function collectNoteParagraphs(root: Element): string {
  const blocks: string[] = [];
  const children = Array.from(root.children ?? []);
  const hasBlockChild = children.some((c) => BLOCK_PARA_TAGS.has((c.localName ?? c.tagName ?? '').toLowerCase()));

  if (!hasBlockChild) {
    return normalizeInlineText(root.textContent ?? '');
  }

  let inlineBuf = '';
  const flushInline = () => {
    const clean = normalizeInlineText(inlineBuf);
    if (clean) blocks.push(clean);
    inlineBuf = '';
  };

  for (const node of Array.from(root.childNodes ?? [])) {
    if (node.nodeType === 3) {
      inlineBuf += node.nodeValue ?? '';
    } else if (node.nodeType === 1) {
      const childEl = node as Element;
      const tag = (childEl.localName ?? childEl.tagName ?? '').toLowerCase();
      if (BLOCK_PARA_TAGS.has(tag)) {
        flushInline();
        const inner = collectNoteParagraphs(childEl);
        if (inner) blocks.push(inner);
      } else {
        inlineBuf += ` ${childEl.textContent ?? ''}`;
      }
    }
  }
  flushInline();

  return blocks.join('\n\n').trim();
}

function deriveFootnoteLabel(fragment: string, rawText: string): string {
  const fragDigits = fragment.match(/\d{1,3}/)?.[0];
  const leading = rawText.match(/^\[?\(?(\d{1,3}|[*†‡§])\)?\]?(?:[.:]|\s)/)?.[1];
  if (leading) return leading;
  if (fragDigits) return fragDigits;
  return 'Nota';
}

function stripBacklinks(container: Element): void {
  if (typeof container.querySelectorAll !== 'function') return;
  const links = Array.from(container.querySelectorAll('a'));
  for (let i = 0; i < links.length; i++) {
    const a = links[i];
    const role = a.getAttribute('role') ?? '';
    const epubType =
      a.getAttribute('epub:type') ??
      (typeof a.getAttributeNS === 'function'
        ? a.getAttributeNS('http://www.idpf.org/2007/ops', 'type') ?? ''
        : '');
    const cls = a.getAttribute('class') ?? '';
    const txt = (a.textContent ?? '').replace(/\s+/g, ' ').trim();
    const isExplicitBacklink =
      /\bdoc-backlink\b/i.test(role) ||
      /\bbacklink\b/i.test(epubType) ||
      /\bbacklink\b/i.test(cls);
    const isTrailingNumberLink =
      i === links.length - 1 &&
      MARKER_ONLY_RE.test(txt) &&
      !a.nextSibling;
    if (isExplicitBacklink || BACKLINK_TEXT_RE.test(txt) || isTrailingNumberLink) {
      a.remove();
    }
  }
}

/**
 * Extracts a concise footnote or endnote from a DOM document at `#fragment`.
 * Returns null if the target is missing, empty, or looks like a whole section.
 */
export function extractFootnoteFromDoc(
  doc: Document,
  fragment: string,
): { label: string; text: string } | null {
  if (!fragment) return null;
  let target: Element | null = doc.getElementById?.(fragment) ?? null;
  if (!target && typeof doc.getElementsByName === 'function') {
    target = doc.getElementsByName(fragment)[0] ?? null;
  }
  if (!target) return null;

  let container: Element = target;
  const targetTag = (target.localName ?? target.tagName ?? '').toLowerCase();
  const targetLen = normalizeInlineText(target.textContent ?? '').length;
  if ((targetTag === 'a' || targetTag === 'span') && targetLen < 24 && typeof target.closest === 'function') {
    const promoted = target.closest('p, li, aside, dd, div');
    if (promoted) container = promoted;
  }

  const containerTag = (container.localName ?? container.tagName ?? '').toLowerCase();
  const clone =
    typeof container.cloneNode === 'function' ? (container.cloneNode(true) as Element) : container;
  stripBacklinks(clone);

  const text = collectNoteParagraphs(clone);
  if (!text || text.length > 2400) return null;
  if ((containerTag === 'section' || containerTag === 'article' || containerTag === 'body') && text.length > 1000) {
    return null;
  }

  const label = deriveFootnoteLabel(fragment, text);
  return { label, text };
}

/**
 * Extracts a footnote from the active chapter document or another file inside the EPUB.
 */
export function extractFootnote(
  book: EpubBook,
  targetHref: string,
  currentDoc?: Document | null,
  currentSpinePath?: string,
): ExtractedFootnote | null {
  const { path, fragment } = splitFragment(targetHref);
  if (!fragment) return null;

  if (
    currentDoc &&
    (!path || (currentSpinePath && path.toLowerCase() === currentSpinePath.toLowerCase()))
  ) {
    const hit = extractFootnoteFromDoc(currentDoc, fragment);
    return hit ? { ...hit, target: targetHref } : null;
  }

  const key = path ? findZipKey(book.files, path) : null;
  const bytes = key ? book.files[key] : null;
  if (!bytes) return null;
  const raw = new TextDecoder().decode(bytes).replace(/^\uFEFF/, '');
  let doc = new DOMParser().parseFromString(raw, 'application/xhtml+xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    doc = new DOMParser().parseFromString(raw, 'text/html');
  }
  const hit = extractFootnoteFromDoc(doc, fragment);
  return hit ? { ...hit, target: targetHref } : null;
}
