/**
 * What a book page stores in `note.content`: the EPUB file reference, the
 * metadata read from it, where the reader stopped, bookmarks and reading
 * statistics. The book's text itself stays in the EPUB file in media storage.
 */

import {
  annotationsToMarkdown,
  parseMarks,
  parsePins,
  type BookMark,
  type BookPin,
} from './bookAnnotations.ts';

export interface BookLocation {
  /** Index into the EPUB spine (the reading order of its chapter files). */
  spineIndex: number;
  /** Position inside that chapter, 0 (start) to 1 (end). */
  fraction: number;
  /**
   * The exact spot: an offset in the chapter's text (see `collectText`). With
   * it, `fraction` is the share of the text before it. Without it (places saved
   * by older versions, pages with pictures only) `fraction` is a share of pages.
   */
  at?: number;
}

export interface BookBookmark extends BookLocation {
  id: string;
  label: string;
  chapter: string;
  createdAt: number;
}

export interface BookStats {
  /** Seconds of active reading, all sessions. */
  totalSeconds: number;
  /** Seconds of active reading per local day (YYYY-MM-DD). */
  days: Record<string, number>;
  /** Book weight (bytes of chapter files) read moving forward, for reading speed. */
  readWeight: number;
  sessions: number;
  startedAt: number | null;
  finishedAt: number | null;
  lastReadAt: number | null;
}

export type BookFormat = 'epub' | 'pdf';

export const BOOK_FILE_ACCEPT = '.epub,.pdf,application/epub+zip,application/pdf';

export function isPdfFile(file: { name: string; type?: string }): boolean {
  return /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
}

export function isEpubFile(file: { name: string; type?: string }): boolean {
  return /\.epub$/i.test(file.name) || file.type === 'application/epub+zip';
}

export function isBookFile(file: { name: string; type?: string }): boolean {
  return isEpubFile(file) || isPdfFile(file);
}

export function stripBookExtension(fileName: string): string {
  return fileName.replace(/\.(epub|pdf)$/i, '');
}

export interface BookData {
  version: 1;
  /** Book file format; omitted defaults to EPUB for backwards compatibility. */
  format?: BookFormat;
  /** Total pages for PDF books (omitted for EPUBs). */
  pageCount?: number;
  /** `media:<id>` reference to the EPUB or PDF file, or '' before a book is chosen. */
  src: string;
  fileName: string;
  fileSize: number;
  /** Tells a PDF from any other when its file is sent again (an EPUB is told by its `spineWeights`). */
  fileHash?: string;
  /** `media:<id>` reference to the cover image saved on import (or an https:// cover URL), or ''. */
  coverSrc: string;
  title: string;
  author: string;
  language: string;
  description: string;
  publisher: string;
  publishedYear: string;
  isbn: string;
  /** Byte size of every spine item, in reading order; weights progress. */
  spineWeights: number[];
  location: BookLocation;
  bookmarks: BookBookmark[];
  /** Passages marked, underlined, starred or annotated. */
  marks: BookMark[];
  /** Post-its and stickers placed on the page. */
  pins: BookPin[];
  /** The page holding this book's reading notes, or '' before one is made. */
  notesNoteId: string;
  stats: BookStats;
}

export function isPdfBook(data: Pick<BookData, 'format' | 'fileName'>): boolean {
  return data.format === 'pdf' || /\.pdf$/i.test(data.fileName);
}

export function getBookFormat(data: Pick<BookData, 'format' | 'fileName'>): BookFormat {
  return isPdfBook(data) ? 'pdf' : 'epub';
}

export function createDefaultBookData(): BookData {
  return {
    version: 1,
    src: '',
    fileName: '',
    fileSize: 0,
    coverSrc: '',
    title: '',
    author: '',
    language: '',
    description: '',
    publisher: '',
    publishedYear: '',
    isbn: '',
    spineWeights: [],
    location: { spineIndex: 0, fraction: 0 },
    bookmarks: [],
    marks: [],
    pins: [],
    notesNoteId: '',
    stats: {
      totalSeconds: 0,
      days: {},
      readWeight: 0,
      sessions: 0,
      startedAt: null,
      finishedAt: null,
      lastReadAt: null,
    },
  };
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown, fallback = 0): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;
const numOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function parseLocation(raw: unknown): BookLocation {
  const r = (raw ?? {}) as Record<string, unknown>;
  const at = numOrNull(r.at);
  return {
    spineIndex: Math.max(0, Math.floor(num(r.spineIndex))),
    fraction: clamp01(num(r.fraction)),
    ...(at !== null && at >= 0 ? { at: Math.floor(at) } : {}),
  };
}

export function parseBookData(raw: string): BookData {
  const base = createDefaultBookData();
  if (!raw || !raw.trim()) return base;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return base;
  }
  if (!parsed || typeof parsed !== 'object') return base;

  const stats = (parsed.stats ?? {}) as Record<string, unknown>;
  const daysRaw = (stats.days ?? {}) as Record<string, unknown>;
  const days: Record<string, number> = {};
  for (const [day, secs] of Object.entries(daysRaw)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && typeof secs === 'number' && secs > 0) {
      days[day] = Math.round(secs);
    }
  }

  const bookmarks: BookBookmark[] = Array.isArray(parsed.bookmarks)
    ? (parsed.bookmarks as unknown[]).flatMap((b) => {
        if (!b || typeof b !== 'object') return [];
        const r = b as Record<string, unknown>;
        const id = str(r.id);
        if (!id) return [];
        return [
          {
            id,
            ...parseLocation(r),
            label: str(r.label),
            chapter: str(r.chapter),
            createdAt: num(r.createdAt, Date.now()),
          },
        ];
      })
    : [];

  const format: BookFormat | undefined = parsed.format === 'pdf' ? 'pdf' : undefined;
  const rawPageCount = num(parsed.pageCount, 0);
  const pageCount = rawPageCount > 0 ? Math.floor(rawPageCount) : undefined;

  return {
    version: 1,
    ...(format ? { format } : {}),
    ...(pageCount !== undefined ? { pageCount } : {}),
    src: str(parsed.src),
    fileName: str(parsed.fileName),
    fileSize: Math.max(0, num(parsed.fileSize)),
    ...(str(parsed.fileHash) ? { fileHash: str(parsed.fileHash) } : {}),
    coverSrc: str(parsed.coverSrc),
    title: str(parsed.title),
    author: str(parsed.author),
    language: str(parsed.language),
    description: str(parsed.description),
    publisher: str(parsed.publisher),
    publishedYear: str(parsed.publishedYear),
    isbn: str(parsed.isbn),
    spineWeights: Array.isArray(parsed.spineWeights)
      ? (parsed.spineWeights as unknown[]).map((w) => Math.max(0, num(w)))
      : [],
    location: parseLocation(parsed.location),
    bookmarks,
    marks: parseMarks(parsed.marks),
    pins: parsePins(parsed.pins),
    notesNoteId: str(parsed.notesNoteId),
    stats: {
      totalSeconds: Math.max(0, Math.round(num(stats.totalSeconds))),
      days,
      readWeight: Math.max(0, num(stats.readWeight)),
      sessions: Math.max(0, Math.floor(num(stats.sessions))),
      startedAt: numOrNull(stats.startedAt),
      finishedAt: numOrNull(stats.finishedAt),
      lastReadAt: numOrNull(stats.lastReadAt),
    },
  };
}

/** Weights with a floor, so tiny or empty chapters still count a little. */
function effectiveWeights(weights: number[], spineCount: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < spineCount; i++) out.push(Math.max(1, weights[i] ?? 1));
  return out;
}

/** A location as a position in the whole book, in weight units (0 … total). */
export function locationToWeight(
  weights: number[],
  spineCount: number,
  location: BookLocation,
): { at: number; total: number } {
  const w = effectiveWeights(weights, spineCount);
  const total = w.reduce((a, b) => a + b, 0);
  const index = Math.min(Math.max(0, location.spineIndex), Math.max(0, spineCount - 1));
  let at = 0;
  for (let i = 0; i < index; i++) at += w[i];
  at += (w[index] ?? 0) * clamp01(location.fraction);
  return { at, total };
}

/** Share of the book read at a location, 0 … 1. */
export function bookProgress(
  weights: number[],
  spineCount: number,
  location: BookLocation,
): number {
  if (spineCount <= 0) return 0;
  const { at, total } = locationToWeight(weights, spineCount, location);
  return total > 0 ? clamp01(at / total) : 0;
}

/** The inverse of `bookProgress`: where in the spine a share of the book falls. */
export function progressToLocation(
  weights: number[],
  spineCount: number,
  progress: number,
): BookLocation {
  if (spineCount <= 0) return { spineIndex: 0, fraction: 0 };
  const w = effectiveWeights(weights, spineCount);
  const total = w.reduce((a, b) => a + b, 0);
  let target = clamp01(progress) * total;
  for (let i = 0; i < spineCount; i++) {
    if (target <= w[i] || i === spineCount - 1) {
      return { spineIndex: i, fraction: clamp01(target / w[i]) };
    }
    target -= w[i];
  }
  return { spineIndex: spineCount - 1, fraction: 1 };
}

/** Local calendar day for a timestamp, as YYYY-MM-DD. */
export function dayKey(ts: number): string {
  const d = new Date(ts);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/**
 * Adds active reading seconds to the stats. Days older than a year are
 * dropped so the record stays small.
 */
export function addReadingTime(stats: BookStats, seconds: number, now: number): BookStats {
  if (seconds <= 0) return stats;
  const key = dayKey(now);
  const days = { ...stats.days, [key]: (stats.days[key] ?? 0) + Math.round(seconds) };
  const cutoff = dayKey(now - 366 * 86_400_000);
  for (const day of Object.keys(days)) if (day < cutoff) delete days[day];
  return {
    ...stats,
    totalSeconds: stats.totalSeconds + Math.round(seconds),
    days,
    lastReadAt: now,
    startedAt: stats.startedAt ?? now,
  };
}

/**
 * Counts forward movement as reading, for the speed estimate. Jumps (the table
 * of contents, the progress bar, a search result) are not reading, so a move
 * of more than `maxStep` of the book or any move backwards adds nothing. When
 * `maxDelta` is given (what a fast reader could cover since the last move), a
 * skim through pages counts only that much.
 */
export function addReadWeight(
  stats: BookStats,
  fromWeight: number,
  toWeight: number,
  totalWeight: number,
  maxStep = 0.03,
  maxDelta = Number.POSITIVE_INFINITY,
): BookStats {
  const delta = toWeight - fromWeight;
  if (delta <= 0 || totalWeight <= 0 || delta / totalWeight > maxStep) return stats;
  const counted = Math.min(delta, Math.max(0, maxDelta));
  if (counted <= 0) return stats;
  return { ...stats, readWeight: stats.readWeight + counted };
}

/**
 * Seconds left to finish at the reader's own pace, or null until there is
 * enough reading (two minutes and a measurable stretch) to estimate it.
 */
export function estimateSecondsLeft(
  stats: BookStats,
  weightLeft: number,
): number | null {
  if (stats.totalSeconds < 120 || stats.readWeight <= 0) return null;
  const perSecond = stats.readWeight / stats.totalSeconds;
  if (perSecond <= 0) return null;
  return Math.max(0, Math.round(weightLeft / perSecond));
}

/** "2 h 05 min", "12 min", "menos de 1 min". */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return 'menos de 1 min';
  const totalMin = Math.round(seconds / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m} min`;
  return `${h} h ${String(m).padStart(2, '0')} min`;
}

/** Consecutive days with reading, ending today or yesterday. */
export function readingStreak(days: Record<string, number>, now: number): number {
  let streak = 0;
  let cursor = now;
  if (!days[dayKey(cursor)]) cursor -= 86_400_000;
  while (days[dayKey(cursor)]) {
    streak++;
    cursor -= 86_400_000;
  }
  return streak;
}

/** Share of the book read, supporting both EPUB spine weights and PDF page counts. */
export function getBookProgress(data: BookData): number {
  if (!data.src) return 0;
  if (isPdfBook(data)) {
    const total = data.pageCount ?? 0;
    if (total <= 0) return 0;
    if (total === 1) return data.stats.finishedAt || data.location.fraction >= 1 ? 1 : 0;
    const pageIdx = Math.min(total - 1, Math.max(0, data.location.spineIndex));
    if (pageIdx >= total - 1 && data.location.fraction >= 1) return 1;
    return clamp01(pageIdx / (total - 1));
  }
  return data.spineWeights.length > 0
    ? bookProgress(data.spineWeights, data.spineWeights.length, data.location)
    : 0;
}

/** Total reading weight: page count for PDFs, byte sum of spine items for EPUBs. */
export function getBookTotalWeight(data: BookData): number {
  if (isPdfBook(data)) return Math.max(0, data.pageCount ?? 0);
  return data.spineWeights.reduce((a, b) => a + Math.max(0, b), 0);
}

/** Current page and total pages (exact for PDFs, estimated for EPUBs). */
export function getBookPageInfo(data: BookData): { page: number; total: number } {
  if (isPdfBook(data)) {
    const total = Math.max(1, data.pageCount ?? 1);
    const page = Math.min(total, Math.max(1, data.location.spineIndex + 1));
    return { page, total };
  }
  return estimateCurrentBookPage(data.spineWeights, data.spineWeights.length, data.location);
}

export function getBookExcerpt(data: BookData): string {
  if (!data.src) {
    if (data.author) return `${data.author} · Sem arquivo ainda`;
    if (data.title || data.coverSrc) return 'Sem arquivo ainda · envie um EPUB ou PDF';
    return 'Nenhum livro ainda · envie um EPUB ou PDF';
  }
  const pct = Math.round(getBookProgress(data) * 100);
  const status = data.stats.finishedAt ? 'Concluído' : pct > 0 ? `${pct}% lido` : 'Não iniciado';
  return data.author ? `${data.author} · ${status}` : status;
}

export function getBookSearchText(data: BookData): string {
  return [
    data.title,
    data.author,
    data.publisher,
    data.publishedYear,
    data.isbn,
    data.description,
    ...data.bookmarks.map((b) => `${b.chapter} ${b.label}`),
    ...data.marks.map((m) => `${m.quote} ${m.note}`),
    ...data.pins.filter((p) => p.kind === 'sticky').map((p) => p.text),
  ]
    .filter(Boolean)
    .join('\n');
}

export function exportBookToMarkdown(data: BookData): string {
  if (!data.src) return '_Nenhum livro enviado._';
  const pct = Math.round(getBookProgress(data) * 100);
  const lines = [
    `**${data.title || data.fileName}**${data.author ? ` — ${data.author}` : ''}`,
    '',
    `- Progresso: ${pct}%`,
    `- Tempo de leitura: ${formatDuration(data.stats.totalSeconds)}`,
  ];
  if (isPdfBook(data) && data.pageCount) {
    lines.push(`- Página atual: ${Math.min(data.pageCount, data.location.spineIndex + 1)} de ${data.pageCount}`);
  }
  if (data.bookmarks.length > 0) {
    lines.push('', '### Marcadores', '');
    for (const b of data.bookmarks) {
      const place = b.chapter || (isPdfBook(data) ? `Página ${b.spineIndex + 1}` : '');
      lines.push(`- ${place ? `${place}: ` : ''}${b.label || 'marcador'}`);
    }
  }
  const notes = annotationsToMarkdown(data.marks, data.pins);
  if (notes.length > 0) lines.push('', ...notes);
  return lines.join('\n').trimEnd();
}

/**
 * Stable whole-book page estimate (ADE / Apple Books style) from chapter XHTML
 * byte weights, floored at the number of chapters.
 */
export function estimateBookPages(
  weights: number[],
  spineCount: number,
  bytesPerPage = 1800,
): number {
  const count = Math.max(0, spineCount);
  const w = effectiveWeights(weights, count);
  const total = w.reduce((a, b) => a + b, 0);
  return Math.max(Math.max(1, count), Math.round(total / Math.max(1, bytesPerPage)));
}

/** Current whole-book estimated page (1 … total) at a location. */
export function estimateCurrentBookPage(
  weights: number[],
  spineCount: number,
  location: BookLocation,
  bytesPerPage = 1800,
): { page: number; total: number } {
  const total = estimateBookPages(weights, spineCount, bytesPerPage);
  const progress = spineCount > 0 ? bookProgress(weights, spineCount, location) : 0;
  const page = Math.min(total, Math.max(1, Math.floor(progress * total) + 1));
  return { page, total };
}

/**
 * Enriches TOC entries with index, whole-book progress (0…1), and estimated
 * page. `fractions[i]` is where entry i starts inside its chapter file.
 */
export function tocProgressEntries<
  T extends { label: string; spineIndex: number; fragment: string; depth: number },
>(
  toc: T[],
  weights: number[],
  spineCount: number,
  fractions: readonly number[] = [],
  pageAt: (place: BookLocation) => number = (place) => estimateCurrentBookPage(weights, spineCount, place).page,
): Array<T & { index: number; progress: number; page: number }> {
  return toc.map((entry, index) => {
    const place = { spineIndex: entry.spineIndex, fraction: fractions[index] ?? 0 };
    const progress = spineCount > 0 ? bookProgress(weights, spineCount, place) : 0;
    return { ...entry, index, progress, page: pageAt(place) };
  });
}
