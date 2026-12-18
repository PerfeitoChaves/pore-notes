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

export interface BookData {
  version: 1;
  /** `media:<id>` reference to the EPUB file, or '' before a book is chosen. */
  src: string;
  fileName: string;
  fileSize: number;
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
  return {
    spineIndex: Math.max(0, Math.floor(num(r.spineIndex))),
    fraction: clamp01(num(r.fraction)),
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

  return {
    version: 1,
    src: str(parsed.src),
    fileName: str(parsed.fileName),
    fileSize: Math.max(0, num(parsed.fileSize)),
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

export function getBookExcerpt(data: BookData): string {
  if (!data.src) {
    if (data.author) return `${data.author} · Sem EPUB ainda`;
    if (data.title || data.coverSrc) return 'Sem EPUB ainda · envie um arquivo';
    return 'Nenhum livro ainda · envie um EPUB';
  }
  const pct = Math.round(
    bookProgress(data.spineWeights, data.spineWeights.length, data.location) * 100,
  );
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
  const pct = Math.round(
    bookProgress(data.spineWeights, data.spineWeights.length, data.location) * 100,
  );
  const lines = [
    `**${data.title || data.fileName}**${data.author ? ` — ${data.author}` : ''}`,
    '',
    `- Progresso: ${pct}%`,
    `- Tempo de leitura: ${formatDuration(data.stats.totalSeconds)}`,
  ];
  if (data.bookmarks.length > 0) {
    lines.push('', '### Marcadores', '');
    for (const b of data.bookmarks) {
      lines.push(`- ${b.chapter ? `${b.chapter}: ` : ''}${b.label || 'marcador'}`);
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
 * Formats chapter page status for single-column and two-page spread modes.
 */
export function formatChapterPageStatus(
  pageIndex: number,
  pageCount: number,
  columns: number,
): { rangeLabel: string; leftLabel: string; leftCount: number } {
  const safeCount = Math.max(1, pageCount);
  const idx = Math.min(safeCount - 1, Math.max(0, pageIndex));
  if (columns === 2) {
    const totalPages = Math.max(1, safeCount * 2);
    const first = idx * 2 + 1;
    const second = Math.min(totalPages, first + 1);
    const rangeLabel =
      first === second
        ? `Página ${first} de ${totalPages}`
        : `Páginas ${first}–${second} de ${totalPages}`;
    const leftCount = Math.max(0, totalPages - second);
    const leftLabel =
      leftCount === 0
        ? 'Última página do capítulo'
        : leftCount === 1
          ? '1 pág. restante no capítulo'
          : `${leftCount} págs. restantes no capítulo`;
    return { rangeLabel, leftLabel, leftCount };
  }
  const rangeLabel = `Página ${idx + 1} de ${safeCount}`;
  const leftCount = Math.max(0, safeCount - 1 - idx);
  const leftLabel =
    leftCount === 0
      ? 'Última página do capítulo'
      : leftCount === 1
        ? '1 pág. restante no capítulo'
        : `${leftCount} págs. restantes no capítulo`;
  return { rangeLabel, leftLabel, leftCount };
}

/** Enriches TOC entries with index, whole-book progress (0…1), and estimated page. */
export function tocProgressEntries<
  T extends { label: string; spineIndex: number; fragment: string; depth: number },
>(
  toc: T[],
  weights: number[],
  spineCount: number,
): Array<T & { index: number; progress: number; page: number }> {
  const total = estimateBookPages(weights, spineCount);
  return toc.map((entry, index) => {
    const progress =
      spineCount > 0 ? bookProgress(weights, spineCount, { spineIndex: entry.spineIndex, fraction: 0 }) : 0;
    const page = Math.min(total, Math.max(1, Math.floor(progress * total) + 1));
    return { ...entry, index, progress, page };
  });
}
