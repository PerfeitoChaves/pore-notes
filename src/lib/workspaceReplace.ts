import { getNotePageType, getNoteSearchableText } from './pageTypes';
import type { Note, PageType } from '../types/note';

export interface WorkspaceSearchFilters {
  query: string;
  caseSensitive?: boolean;
  includeTitles?: boolean;
  folderId?: string | null;
  tag?: string | null;
  pageType?: PageType | 'all';
}

export interface WorkspaceMatchHit {
  noteId: string;
  title: string;
  pageType: PageType;
  folderId: string | null;
  lockedEdit: boolean;
  canReplace: boolean;
  titleMatchCount: number;
  contentMatchCount: number;
  totalMatches: number;
  snips: { lineNumber: number; text: string }[];
}

export interface BatchReplacePatch {
  noteId: string;
  title: string;
  content: string;
  replacements: number;
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countOccurrences(haystack: string, needle: string, caseSensitive: boolean): number {
  if (!needle) return 0;
  const rx = new RegExp(escapeRegExp(needle), caseSensitive ? 'g' : 'gi');
  return Array.from(haystack.matchAll(rx)).length;
}

function replaceAllPlain(
  haystack: string,
  needle: string,
  replacement: string,
  caseSensitive: boolean,
): { text: string; count: number } {
  if (!needle) return { text: haystack, count: 0 };
  const rx = new RegExp(escapeRegExp(needle), caseSensitive ? 'g' : 'gi');
  let count = 0;
  const text = haystack.replace(rx, () => {
    count += 1;
    return replacement;
  });
  return { text, count };
}

/**
 * Searches all unlocked non-trashed notes with folder, tag, and page-type filtering.
 */
export function searchWorkspaceNotes(
  notes: Note[],
  unlockedIds: Set<string>,
  filters: WorkspaceSearchFilters,
): WorkspaceMatchHit[] {
  const query = filters.query.trim();
  if (!query) return [];

  const caseSensitive = Boolean(filters.caseSensitive);
  const includeTitles = filters.includeTitles !== false;
  const pageTypeFilter = filters.pageType ?? 'all';
  const rx = new RegExp(escapeRegExp(query), caseSensitive ? '' : 'i');

  const results: WorkspaceMatchHit[] = [];

  for (const note of notes) {
    if (note.trashedAt) continue;
    if (note.lock && !unlockedIds.has(note.id)) continue;

    const pType = getNotePageType(note);
    if (pageTypeFilter !== 'all' && pType !== pageTypeFilter) continue;
    if (filters.folderId && note.folderId !== filters.folderId) continue;

    if (filters.tag) {
      const targetTag = `#${filters.tag.toLowerCase()}`;
      const searchable = getNoteSearchableText(note).toLowerCase();
      if (!searchable.includes(targetTag)) continue;
    }

    const title = note.title;
    const titleMatchCount = includeTitles ? countOccurrences(title, query, caseSensitive) : 0;
    const contentSource = pType === 'note' ? note.content : getNoteSearchableText(note);
    const contentMatchCount = countOccurrences(contentSource, query, caseSensitive);
    const totalMatches = titleMatchCount + contentMatchCount;
    if (totalMatches === 0) continue;

    const snips: { lineNumber: number; text: string }[] = [];
    const lines = contentSource.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      if (rx.test(lines[i])) {
        snips.push({
          lineNumber: i + 1,
          text: lines[i].trim().slice(0, 140),
        });
        if (snips.length >= 3) break;
      }
    }

    results.push({
      noteId: note.id,
      title: title.trim() || 'Sem título',
      pageType: pType,
      folderId: note.folderId ?? null,
      lockedEdit: Boolean(note.lockedEdit),
      canReplace: pType === 'note' && !note.lockedEdit,
      titleMatchCount,
      contentMatchCount,
      totalMatches,
      snips,
    });
  }

  return results;
}

/**
 * Computes safe replacements across selected unlocked standard ('note') pages only.
 * Locked notes, edit-locked pages, trashed notes, and structured JSON pages are never modified.
 */
export function replaceAcrossNotes(
  notes: Note[],
  unlockedIds: Set<string>,
  targetNoteIds: Set<string>,
  options: {
    query: string;
    replacement: string;
    caseSensitive?: boolean;
    includeTitles?: boolean;
  },
): BatchReplacePatch[] {
  const query = options.query.trim();
  if (!query) return [];

  const caseSensitive = Boolean(options.caseSensitive);
  const includeTitles = options.includeTitles !== false;
  const patches: BatchReplacePatch[] = [];

  for (const note of notes) {
    if (!targetNoteIds.has(note.id)) continue;
    if (note.trashedAt || note.lockedEdit) continue;
    if (note.lock && !unlockedIds.has(note.id)) continue;
    if (getNotePageType(note) !== 'note') continue;

    let count = 0;
    let nextTitle = note.title;
    if (includeTitles) {
      const titleRes = replaceAllPlain(note.title, query, options.replacement, caseSensitive);
      nextTitle = titleRes.text;
      count += titleRes.count;
    }

    const bodyRes = replaceAllPlain(note.content, query, options.replacement, caseSensitive);
    count += bodyRes.count;

    if (count > 0) {
      patches.push({
        noteId: note.id,
        title: nextTitle,
        content: bodyRes.text,
        replacements: count,
      });
    }
  }

  return patches;
}
