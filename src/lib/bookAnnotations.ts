import { randomToken } from './randomId.ts';
/**
 * What a reader adds to a book: marks on passages (highlight, underline, wavy
 * line, with a colour, a note and a favourite flag) and pins on the page
 * (post-its and stickers). They are anchored by character offsets into a
 * chapter's text, as `collectText` reads it, and keep the quoted text so an
 * anchor can be found again if the offsets ever drift.
 */

export type MarkColor = 'yellow' | 'green' | 'blue' | 'pink' | 'purple' | 'orange';
export type MarkStyle = 'highlight' | 'underline' | 'wavy';

export interface BookMark {
  id: string;
  spineIndex: number;
  /** Character offsets into the chapter text, `start` inclusive, `end` exclusive. */
  start: number;
  end: number;
  /** The marked text, to re-find the passage and to list it. */
  quote: string;
  /** Where the passage starts in its chapter, 0 … 1, for the progress shown in lists. */
  fraction: number;
  color: MarkColor;
  style: MarkStyle;
  favorite: boolean;
  note: string;
  chapter: string;
  createdAt: number;
  updatedAt: number;
}

export type PinKind = 'sticky' | 'sticker';

export interface BookPin {
  id: string;
  kind: PinKind;
  spineIndex: number;
  /** Character offset of the text the pin sits by. */
  at: number;
  /** A few words around `at`, to re-find the spot and to list it. */
  quote: string;
  fraction: number;
  /** Where the reader dragged it, from its default place, px. */
  dx: number;
  dy: number;
  color: MarkColor;
  /** A post-it's text. */
  text: string;
  /** A sticker: an emoji, or a token from the icon picker. */
  sticker: string;
  chapter: string;
  createdAt: number;
  updatedAt: number;
}

export const MARK_COLORS: Array<{ id: MarkColor; label: string; hex: string }> = [
  { id: 'yellow', label: 'Amarelo', hex: '#f5c542' },
  { id: 'green', label: 'Verde', hex: '#4cc38a' },
  { id: 'blue', label: 'Azul', hex: '#5aa9ff' },
  { id: 'pink', label: 'Rosa', hex: '#ff6fa8' },
  { id: 'purple', label: 'Roxo', hex: '#a78bfa' },
  { id: 'orange', label: 'Laranja', hex: '#ff9f43' },
];
export const MARK_COLOR_HEX = Object.fromEntries(MARK_COLORS.map((c) => [c.id, c.hex])) as Record<
  MarkColor,
  string
>;

export const MARK_STYLES: Array<{ id: MarkStyle; label: string }> = [
  { id: 'highlight', label: 'Marca-texto' },
  { id: 'underline', label: 'Grifar' },
  { id: 'wavy', label: 'Ondulado' },
];

/** Stickers offered right away; the picker has the rest. */
export const QUICK_STICKERS = ['⭐', '❤️', '💡', '🔥', '❗', '❓', '😂', '😢', '🤯', '👀', '✅', '📌'];

const COLOR_IDS = new Set<string>(MARK_COLORS.map((c) => c.id));
const STYLE_IDS = new Set<string>(MARK_STYLES.map((s) => s.id));

export function newAnnotationId(prefix: 'mk' | 'pin'): string {
  return `${prefix}_${Date.now().toString(36)}${randomToken(4)}`;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown, fallback = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;
const int = (v: unknown) => Math.max(0, Math.floor(num(v)));
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const color = (v: unknown): MarkColor => (COLOR_IDS.has(str(v)) ? (v as MarkColor) : 'yellow');

export function parseMarks(raw: unknown): BookMark[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item): BookMark[] => {
    if (!item || typeof item !== 'object') return [];
    const r = item as Record<string, unknown>;
    const id = str(r.id);
    const start = int(r.start);
    const end = int(r.end);
    if (!id || end <= start) return [];
    const created = num(r.createdAt, Date.now());
    return [
      {
        id,
        spineIndex: int(r.spineIndex),
        start,
        end,
        quote: str(r.quote),
        fraction: clamp01(num(r.fraction)),
        color: color(r.color),
        style: STYLE_IDS.has(str(r.style)) ? (r.style as MarkStyle) : 'highlight',
        favorite: r.favorite === true,
        note: str(r.note),
        chapter: str(r.chapter),
        createdAt: created,
        updatedAt: num(r.updatedAt, created),
      },
    ];
  });
}

export function parsePins(raw: unknown): BookPin[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item): BookPin[] => {
    if (!item || typeof item !== 'object') return [];
    const r = item as Record<string, unknown>;
    const id = str(r.id);
    const kind = r.kind === 'sticker' ? 'sticker' : r.kind === 'sticky' ? 'sticky' : null;
    if (!id || !kind) return [];
    if (kind === 'sticker' && !str(r.sticker)) return [];
    const created = num(r.createdAt, Date.now());
    const clampOffset = (v: unknown) => Math.max(-4000, Math.min(4000, Math.round(num(v))));
    return [
      {
        id,
        kind,
        spineIndex: int(r.spineIndex),
        at: int(r.at),
        quote: str(r.quote),
        fraction: clamp01(num(r.fraction)),
        dx: clampOffset(r.dx),
        dy: clampOffset(r.dy),
        color: color(r.color),
        text: str(r.text),
        sticker: str(r.sticker),
        chapter: str(r.chapter),
        createdAt: created,
        updatedAt: num(r.updatedAt, created),
      },
    ];
  });
}

/**
 * Where a stored passage is in the chapter text now: the saved offsets when
 * the text there still matches, otherwise the occurrence of the quote closest
 * to them, or null when the passage is gone.
 */
export function resolveAnchor(
  text: string,
  start: number,
  end: number,
  quote: string,
): { start: number; end: number } | null {
  if (end > start && end <= text.length && (!quote || text.slice(start, end) === quote)) {
    return { start, end };
  }
  if (!quote) return null;
  let best = -1;
  for (let at = text.indexOf(quote); at >= 0; at = text.indexOf(quote, at + 1)) {
    if (best < 0 || Math.abs(at - start) < Math.abs(best - start)) best = at;
  }
  return best < 0 ? null : { start: best, end: best + quote.length };
}

/** Where a pin's spot is now, found the same way from the words around it. */
export function resolvePinOffset(text: string, at: number, quote: string): number | null {
  if (!quote) return at <= text.length ? at : null;
  if (text.slice(at, at + quote.length) === quote) return at;
  const found = resolveAnchor(text, at, at + quote.length, quote);
  return found ? found.start : null;
}

/** Shrinks a selection so it neither starts nor ends on white space. */
export function trimSelection(text: string, start: number, end: number): { start: number; end: number } {
  let s = Math.max(0, start);
  let e = Math.min(text.length, end);
  while (s < e && /\s/.test(text[s])) s++;
  while (e > s && /\s/.test(text[e - 1])) e--;
  return { start: s, end: e };
}

/** A quote for lists: white space collapsed, long passages shortened in the middle. */
export function displayQuote(quote: string, max = 280): string {
  const flat = quote.replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const head = Math.round(max * 0.7);
  return `${flat.slice(0, head).trimEnd()} … ${flat.slice(flat.length - (max - head - 3)).trimStart()}`;
}

export type AnnotationFilter = 'all' | 'marks' | 'favorites' | 'notes' | 'sticky' | 'sticker';

export type AnnotationItem =
  | { type: 'mark'; item: BookMark }
  | { type: 'pin'; item: BookPin };

/** Marks and pins in reading order, narrowed to one kind when asked. */
export function listAnnotations(
  marks: BookMark[],
  pins: BookPin[],
  filter: AnnotationFilter = 'all',
): AnnotationItem[] {
  const out: AnnotationItem[] = [];
  for (const m of marks) {
    if (
      filter === 'all' ||
      filter === 'marks' ||
      (filter === 'favorites' && m.favorite) ||
      (filter === 'notes' && m.note.trim())
    ) {
      out.push({ type: 'mark', item: m });
    }
  }
  for (const p of pins) {
    if (filter === 'all' || filter === p.kind || (filter === 'notes' && p.kind === 'sticky' && p.text.trim())) {
      out.push({ type: 'pin', item: p });
    }
  }
  const pos = (a: AnnotationItem) => (a.type === 'mark' ? a.item.start : a.item.at);
  return out.sort((a, b) => a.item.spineIndex - b.item.spineIndex || pos(a) - pos(b));
}

export function countAnnotations(marks: BookMark[], pins: BookPin[]): Record<AnnotationFilter, number> {
  return {
    all: marks.length + pins.length,
    marks: marks.length,
    favorites: marks.filter((m) => m.favorite).length,
    notes: marks.filter((m) => m.note.trim()).length + pins.filter((p) => p.kind === 'sticky' && p.text.trim()).length,
    sticky: pins.filter((p) => p.kind === 'sticky').length,
    sticker: pins.filter((p) => p.kind === 'sticker').length,
  };
}

/** Marks, notes and post-its as Markdown, for exports and the clipboard. */
export function annotationsToMarkdown(marks: BookMark[], pins: BookPin[]): string[] {
  const lines: string[] = [];
  const items = listAnnotations(marks, pins).filter((a) => a.type === 'mark' || a.item.kind === 'sticky');
  if (items.length === 0) return lines;
  lines.push('### Marcações e notas', '');
  let chapter: string | null = null;
  for (const a of items) {
    if (a.item.chapter && a.item.chapter !== chapter) {
      chapter = a.item.chapter;
      lines.push(`#### ${chapter}`, '');
    }
    if (a.type === 'mark') {
      const m = a.item;
      lines.push(`> ${displayQuote(m.quote, 2000)}${m.favorite ? ' ⭐' : ''}`);
      if (m.note.trim()) lines.push('', m.note.trim());
      lines.push('');
    } else {
      const p = a.item;
      lines.push(`- 🗒️ ${p.text.trim() || '(post-it vazio)'}${p.quote ? ` — _junto a “${displayQuote(p.quote, 60)}”_` : ''}`, '');
    }
  }
  return lines;
}
