/**
 * Data shaping for the side panel views (search, gallery, files). Pure
 * functions, so the ordering and grouping rules are easy to test.
 */
import type { MediaDiagnosticItem } from './mediaDiagnostics';
import { matchesSearch } from './search.ts';

/**
 * Orders search hits: titles that match come first, then everything else;
 * inside each group the most recently edited page leads.
 */
export function rankSearchResults<T extends { updatedAt: number }>(
  items: readonly T[],
  query: string,
  titleOf: (item: T) => string,
): T[] {
  const q = query.trim();
  const scored = items.map((item) => ({
    item,
    titleHit: q ? matchesSearch(titleOf(item), q) : false,
  }));
  scored.sort((a, b) => {
    if (a.titleHit !== b.titleHit) return a.titleHit ? -1 : 1;
    return b.item.updatedAt - a.item.updatedAt;
  });
  return scored.map((s) => s.item);
}

type MediaLike = Pick<
  MediaDiagnosticItem,
  'id' | 'name' | 'mime' | 'kind' | 'size' | 'createdAt' | 'encrypted' | 'referencedByNotes'
>;

/** Media a page in view still uses; orphans and history-only blobs stay out. */
function isInUse(item: MediaLike): boolean {
  return item.referencedByNotes.length > 0;
}

/** Images used by at least one visible page, newest first. */
export function listGalleryImages<T extends MediaLike>(items: readonly T[]): T[] {
  return items
    .filter((item) => item.kind === 'image' && isInUse(item))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export type FileGroupId = 'books' | 'pdf' | 'docs' | 'audio' | 'video' | 'other';

export const FILE_GROUP_LABELS: Record<FileGroupId, string> = {
  books: 'Livros',
  pdf: 'PDFs',
  docs: 'Documentos',
  audio: 'Áudios',
  video: 'Vídeos',
  other: 'Outros',
};

export const FILE_GROUP_ORDER: FileGroupId[] = ['books', 'pdf', 'docs', 'audio', 'video', 'other'];

export function fileGroupOf(item: { mime: string; name: string }): FileGroupId {
  const mime = item.mime.toLowerCase();
  const name = item.name.toLowerCase();
  if (mime === 'application/epub+zip' || name.endsWith('.epub')) return 'books';
  if (mime === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
  if (mime.startsWith('video/') || /\.(mp4|webm|mov|mkv)$/.test(name)) return 'video';
  if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac|opus)$/.test(name)) return 'audio';
  if (documentKindOf(item) || /\.(doc|pptx?|od[tsp]|rtf)$/.test(name)) return 'docs';
  return 'other';
}

/** The document formats the app itself can show, by the reader that opens them. */
export function documentKindOf(item: { mime: string; name: string }): 'docx' | 'excel' | 'md' | null {
  const mime = item.mime.toLowerCase();
  const name = item.name.toLowerCase();
  if (name.endsWith('.docx') || mime.endsWith('wordprocessingml.document')) return 'docx';
  if (/\.(xlsx?|csv|tsv)$/.test(name) || mime === 'text/csv' || mime.endsWith('spreadsheetml.sheet')) {
    return 'excel';
  }
  if (/\.(md|markdown|txt)$/.test(name) || mime === 'text/plain' || mime === 'text/markdown') return 'md';
  return null;
}

/** Short extension-like tag for a file row, e.g. "EPUB", "PDF", "MP3". */
export function fileBadgeOf(item: { mime: string; name: string }): string {
  const ext = /\.([a-z0-9]{1,5})$/i.exec(item.name)?.[1];
  if (ext) return ext.toUpperCase();
  const sub = item.mime.split('/')[1] ?? '';
  return (sub.split(/[+.;]/)[0] || 'arquivo').toUpperCase().slice(0, 5);
}

export interface FileGroup<T> {
  id: FileGroupId;
  label: string;
  items: T[];
  bytes: number;
}

/**
 * Non-image attachments that pages still use, grouped by kind (books, PDFs,
 * audio, video, other) in a fixed order, each group sorted by name. A
 * filter narrows by file name or by the title of a page that uses the file.
 */
export function groupWorkspaceFiles<T extends MediaLike>(
  items: readonly T[],
  filter = '',
): FileGroup<T>[] {
  const q = filter.trim();
  const groups = new Map<FileGroupId, T[]>();
  for (const item of items) {
    if (item.kind === 'image' || !isInUse(item)) continue;
    if (q) {
      const haystack = `${item.name} ${item.referencedByNotes.map((n) => n.title).join(' ')}`;
      if (!matchesSearch(haystack, q)) continue;
    }
    const id = fileGroupOf(item);
    const list = groups.get(id) ?? [];
    list.push(item);
    groups.set(id, list);
  }
  return FILE_GROUP_ORDER.filter((id) => groups.has(id)).map((id) => {
    const list = groups
      .get(id)!
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
    return {
      id,
      label: FILE_GROUP_LABELS[id],
      items: list,
      bytes: list.reduce(
        (sum, item) => sum + (Number.isFinite(item.size) && item.size > 0 ? item.size : 0),
        0,
      ),
    };
  });
}

/* ─────────────────── Full Gallery / Files screens ─────────────────── */

export type MediaSort = 'newest' | 'oldest' | 'largest' | 'name';

export const MEDIA_SORT_LABELS: Record<MediaSort, string> = {
  newest: 'Mais recentes',
  oldest: 'Mais antigos',
  largest: 'Maiores',
  name: 'Nome (A–Z)',
};

export function sortMedia<T extends MediaLike>(items: readonly T[], sort: MediaSort): T[] {
  const list = [...items];
  switch (sort) {
    case 'oldest':
      return list.sort((a, b) => a.createdAt - b.createdAt);
    case 'largest':
      return list.sort((a, b) => b.size - a.size);
    case 'name':
      return list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
    default:
      return list.sort((a, b) => b.createdAt - a.createdAt);
  }
}

/** Matches the file name or the title of any page that uses the file. */
export function filterMedia<T extends MediaLike>(
  items: readonly T[],
  query: string,
  pageId: string | null = null,
): T[] {
  const q = query.trim();
  return items.filter((item) => {
    if (pageId && !item.referencedByNotes.some((n) => n.id === pageId)) return false;
    if (!q) return true;
    return matchesSearch(`${item.name} ${item.referencedByNotes.map((n) => n.title).join(' ')}`, q);
  });
}

/** Non-image attachments that pages still use. */
export function listWorkspaceFiles<T extends MediaLike>(items: readonly T[]): T[] {
  return items.filter((item) => item.kind !== 'image' && isInUse(item));
}

/** Pages that use any of these items, with how many each uses, most first. */
export function pagesUsingMedia(
  items: readonly MediaLike[],
): { id: string; title: string; count: number }[] {
  const byId = new Map<string, { id: string; title: string; count: number }>();
  for (const item of items) {
    for (const ref of item.referencedByNotes) {
      const entry = byId.get(ref.id) ?? { id: ref.id, title: ref.title, count: 0 };
      entry.count += 1;
      byId.set(ref.id, entry);
    }
  }
  return [...byId.values()].sort(
    (a, b) => b.count - a.count || a.title.localeCompare(b.title, 'pt-BR'),
  );
}

/** How far a gallery tile may stretch either way before the picture is cropped. */
const TILE_RATIO_MIN = 0.56;
const TILE_RATIO_MAX = 2.4;

/** Width over height of a gallery tile: the picture's own shape, within reason. */
export function tileRatio(size: { width: number; height: number } | undefined): number {
  if (!size || !(size.width > 0) || !(size.height > 0)) return 1;
  const ratio = Math.min(TILE_RATIO_MAX, Math.max(TILE_RATIO_MIN, size.width / size.height));
  return Math.round(ratio * 1000) / 1000;
}

/** "Hoje", "Ontem", "20 de dez." or, in another year, "20 de dez. de 2025". */
export function mediaDayLabel(ts: number, now: number = Date.now()): string {
  const day = new Date(ts);
  if (!ts || Number.isNaN(day.getTime())) return 'Sem data';
  const today = new Date(now);
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const ago = Math.round((midnight(today) - midnight(day)) / 86_400_000);
  if (ago === 0) return 'Hoje';
  if (ago === 1) return 'Ontem';
  return day.toLocaleDateString('pt-BR', {
    day: 'numeric',
    month: 'short',
    ...(day.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }),
  });
}

const MONTHS_PT = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

/**
 * Splits already-sorted items into runs by the month they were added, keeping
 * the order given ("Dezembro de 2026", "Novembro de 2026", ...).
 */
export function groupByMonth<T extends MediaLike>(
  items: readonly T[],
): { key: string; label: string; items: T[] }[] {
  const groups: { key: string; label: string; items: T[] }[] = [];
  for (const item of items) {
    const ts = Number.isFinite(item.createdAt) ? item.createdAt : NaN;
    const d = new Date(ts);
    const valid = Number.isFinite(ts) && !Number.isNaN(d.getTime());
    const key = valid
      ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      : 'unknown';
    const label = valid
      ? `${MONTHS_PT[d.getMonth()]} de ${d.getFullYear()}`
      : 'Data desconhecida';
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      group = { key, label, items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}
