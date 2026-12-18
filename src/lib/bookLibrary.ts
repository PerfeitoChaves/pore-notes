/**
 * Pure helpers for the workspace Bookshelf ("Livros" / Estante): listing book
 * pages, filtering, sorting, status classification, summaries, and cloth cover
 * palettes for books without an image cover.
 */

import type { Note } from '../types/note.ts';
import {
  bookProgress,
  estimateSecondsLeft,
  getBookSearchText,
  parseBookData,
} from './bookData.ts';
import { matchesSearch } from './search.ts';

export type BookShelfStatus = 'all' | 'reading' | 'unread' | 'finished' | 'no-file';
export type BookShelfSort = 'recent' | 'title' | 'author' | 'progress' | 'added';

export interface BookShelfItem {
  noteId: string;
  title: string;
  author: string;
  coverSrc: string;
  hasFile: boolean;
  fileName: string;
  fileSize: number;
  progress: number;
  status: Exclude<BookShelfStatus, 'all'>;
  secondsLeft: number | null;
  totalSeconds: number;
  lastReadAt: number | null;
  updatedAt: number;
  createdAt: number;
  pinned: boolean;
  marksCount: number;
  bookmarksCount: number;
  description: string;
  publisher: string;
  publishedYear: string;
  isbn: string;
  searchText: string;
}

export interface BookNoteSummary {
  noteId: string;
  coverSrc: string;
  title: string;
  author: string;
  progress: number;
  hasFile: boolean;
  finished: boolean;
}

export interface CoverPalette {
  bg: string;
  bgEnd: string;
  ink: string;
  accent: string;
}

const COVER_PALETTES: readonly CoverPalette[] = [
  { bg: '#2f3d4c', bgEnd: '#1e2732', ink: '#f4f1ea', accent: '#c9a96e' }, // Deep slate
  { bg: '#7c3f32', bgEnd: '#52251c', ink: '#f9f2ec', accent: '#e3b888' }, // Terracotta
  { bg: '#2d4a3e', bgEnd: '#1c3028', ink: '#f0f4ef', accent: '#b8cfb0' }, // Forest sage
  { bg: '#23314d', bgEnd: '#151e31', ink: '#eef2f9', accent: '#9bb5e0' }, // Midnight navy
  { bg: '#4f2c42', bgEnd: '#321a29', ink: '#f8eef4', accent: '#d8a6c4' }, // Plum wine
  { bg: '#71552d', bgEnd: '#4a361a', ink: '#faf5ea', accent: '#e4c989' }, // Warm ochre
  { bg: '#323236', bgEnd: '#1d1d20', ink: '#f3f3f4', accent: '#bcbcc2' }, // Charcoal
  { bg: '#234c54', bgEnd: '#153137', ink: '#eef6f8', accent: '#9ad0da' }, // Teal
];

export function deterministicCoverPalette(seed: string): CoverPalette {
  const s = seed.trim() || 'Livro';
  let hash = 2166136261;
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return COVER_PALETTES[(hash >>> 0) % COVER_PALETTES.length];
}

export function getBookSummaryFromNote(
  note: Note,
  unlockedIds: ReadonlySet<string>,
): BookNoteSummary | null {
  if ((note.pageType ?? 'note') !== 'book') return null;
  if (note.lock && !unlockedIds.has(note.id)) return null;
  const data = parseBookData(note.content);
  const spineCount = data.spineWeights.length;
  const hasFile = Boolean(data.src);
  const progress = hasFile && spineCount > 0 ? bookProgress(data.spineWeights, spineCount, data.location) : 0;
  const finished = hasFile && (Boolean(data.stats.finishedAt) || progress >= 0.995);
  return {
    noteId: note.id,
    coverSrc: data.coverSrc,
    title: note.title.trim() || data.title.trim() || data.fileName.replace(/\.epub$/i, '') || 'Livro',
    author: data.author.trim(),
    progress,
    hasFile,
    finished,
  };
}

export function listWorkspaceBooks(
  notes: readonly Note[],
  unlockedIds: ReadonlySet<string>,
): BookShelfItem[] {
  const out: BookShelfItem[] = [];
  for (const note of notes) {
    if (note.trashedAt || note.archived) continue;
    if ((note.pageType ?? 'note') !== 'book') continue;
    if (note.lock && !unlockedIds.has(note.id)) continue;

    const data = parseBookData(note.content);
    const hasFile = Boolean(data.src);
    const spineCount = data.spineWeights.length;
    const progress = hasFile && spineCount > 0 ? bookProgress(data.spineWeights, spineCount, data.location) : 0;

    let status: BookShelfItem['status'];
    if (!hasFile) {
      status = 'no-file';
    } else if (data.stats.finishedAt || progress >= 0.995) {
      status = 'finished';
    } else if (data.stats.lastReadAt || progress > 0.005) {
      status = 'reading';
    } else {
      status = 'unread';
    }

    const totalWeight = data.spineWeights.reduce((a, b) => a + Math.max(0, b), 0);
    const secondsLeft =
      hasFile && status !== 'finished'
        ? estimateSecondsLeft(data.stats, totalWeight * (1 - progress))
        : null;

    const title =
      note.title.trim() ||
      data.title.trim() ||
      data.fileName.replace(/\.epub$/i, '') ||
      'Livro sem título';

    const searchText = [
      title,
      data.title !== title ? data.title : '',
      data.author,
      data.fileName,
      getBookSearchText(data),
    ]
      .filter(Boolean)
      .join('\n');

    out.push({
      noteId: note.id,
      title,
      author: data.author.trim(),
      coverSrc: data.coverSrc,
      hasFile,
      fileName: data.fileName,
      fileSize: data.fileSize,
      progress,
      status,
      secondsLeft,
      totalSeconds: data.stats.totalSeconds,
      lastReadAt: data.stats.lastReadAt,
      updatedAt: note.updatedAt,
      createdAt: note.createdAt,
      pinned: note.pinned,
      marksCount: data.marks.length + data.pins.length,
      bookmarksCount: data.bookmarks.length,
      description: data.description,
      publisher: data.publisher,
      publishedYear: data.publishedYear,
      isbn: data.isbn,
      searchText,
    });
  }
  return out;
}

export function filterBooks(
  books: readonly BookShelfItem[],
  query: string,
  status: BookShelfStatus = 'all',
): BookShelfItem[] {
  const q = query.trim();
  return books.filter((book) => {
    if (status !== 'all' && book.status !== status) return false;
    if (!q) return true;
    return matchesSearch(book.searchText, q);
  });
}

export function sortBooks(
  books: readonly BookShelfItem[],
  sort: BookShelfSort = 'recent',
): BookShelfItem[] {
  const copy = [...books];
  switch (sort) {
    case 'title':
      return copy.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR', { sensitivity: 'base' }));
    case 'author':
      return copy.sort((a, b) => {
        if (Boolean(a.author) !== Boolean(b.author)) return a.author ? -1 : 1;
        const cmp = a.author.localeCompare(b.author, 'pt-BR', { sensitivity: 'base' });
        return cmp !== 0 ? cmp : a.title.localeCompare(b.title, 'pt-BR', { sensitivity: 'base' });
      });
    case 'progress':
      return copy.sort((a, b) => {
        if (a.hasFile !== b.hasFile) return a.hasFile ? -1 : 1;
        if (Math.abs(b.progress - a.progress) > 0.0001) return b.progress - a.progress;
        return (b.lastReadAt ?? 0) - (a.lastReadAt ?? 0) || b.updatedAt - a.updatedAt;
      });
    case 'added':
      return copy.sort((a, b) => b.createdAt - a.createdAt);
    case 'recent':
    default:
      return copy.sort((a, b) => {
        const ra = a.lastReadAt ?? 0;
        const rb = b.lastReadAt ?? 0;
        if (rb !== ra) return rb - ra;
        return b.updatedAt - a.updatedAt;
      });
  }
}

export function countBookStatuses(
  books: readonly BookShelfItem[],
): Record<BookShelfStatus, number> {
  const counts: Record<BookShelfStatus, number> = {
    all: books.length,
    reading: 0,
    unread: 0,
    finished: 0,
    'no-file': 0,
  };
  for (const b of books) {
    counts[b.status] += 1;
  }
  return counts;
}
