/**
 * Pure aggregation helpers for live project progress summaries in FolderOverview:
 * combines checklist items (structured Checklist pages + Markdown task lists),
 * Kanban board cards across status buckets, and FSRS flashcards (deck + inline)
 * for every unlocked note in a project folder subtree.
 */

import type { Note, WorkspaceCategory, WorkspaceFolder } from '../types/note.ts';
import {
  collectWorkspaceStudyCards,
  getCardMaturity,
  getSubtreeFolderIds,
  isCardDue,
} from './studySystem.ts';

export interface ProjectChecklistProgress {
  done: number;
  total: number;
  pct: number;
}

export interface ProjectKanbanProgress {
  todo: number;
  doing: number;
  done: number;
  total: number;
}

export interface ProjectFlashcardsProgress {
  total: number;
  due: number;
  mature: number;
  deckNoteId: string | null;
}

export interface ProjectProgressSummary {
  checklists: ProjectChecklistProgress;
  kanban: ProjectKanbanProgress;
  flashcards: ProjectFlashcardsProgress;
  /** Overall completion share combining checklists + kanban done items, or null if neither exists. */
  overallPct: number | null;
  hasAnyMetric: boolean;
}

const MD_TASK_RE = /^\s*[-*+]\s+\[([ xX])\]\s+\S/;
const DONE_COL_RE = /conclu|done|feito|finaliz|entregu|complet/i;
const DOING_COL_RE = /andamento|progresso|doing|fazendo|wip|revis|curso|execu/i;
const TODO_COL_RE = /fazer|todo|backlog|pendente|fila|ideia/i;

/**
 * Resolves the effective folder ID of a note, following `categoryId -> folderId`,
 * direct `folderId`, or ancestor `parentId` chain (with cycle protection).
 */
export function resolveNoteEffectiveFolderId(
  note: Note,
  noteMap: ReadonlyMap<string, Note>,
  categoryFolderMap: ReadonlyMap<string, string>,
): string | null {
  let cursor: Note | undefined = note;
  const seen = new Set<string>();
  while (cursor && !seen.has(cursor.id)) {
    seen.add(cursor.id);
    if (cursor.categoryId) {
      const catFolder = categoryFolderMap.get(cursor.categoryId);
      if (catFolder) return catFolder;
    }
    if (cursor.folderId) return cursor.folderId;
    cursor = cursor.parentId ? noteMap.get(cursor.parentId) : undefined;
  }
  return null;
}

/**
 * Collects every active, non-trashed, non-archived, unlocked note belonging to a folder
 * or any of its descendant subfolders (including notes in categories and nested subpages).
 */
export function collectProjectNotes(
  rootFolderId: string,
  allNotes: readonly Note[],
  allFolders: readonly WorkspaceFolder[],
  allCategories: readonly WorkspaceCategory[],
  unlockedIds: ReadonlySet<string>,
): Note[] {
  const folderIds = getSubtreeFolderIds(rootFolderId, [...allFolders]);
  const categoryFolderMap = new Map<string, string>();
  for (const cat of allCategories) {
    if (cat.folderId) categoryFolderMap.set(cat.id, cat.folderId);
  }
  const noteMap = new Map<string, Note>();
  for (const n of allNotes) {
    if (!n.trashedAt && !n.archived) noteMap.set(n.id, n);
  }

  const out: Note[] = [];
  for (const note of noteMap.values()) {
    if (note.lock && !unlockedIds.has(note.id)) continue;
    const effFolder = resolveNoteEffectiveFolderId(note, noteMap, categoryFolderMap);
    if (effFolder && folderIds.has(effFolder)) {
      out.push(note);
    }
  }
  return out;
}

function countMarkdownCheckboxes(content: string): { done: number; total: number } {
  if (!content) return { done: 0, total: 0 };
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  let inFence = false;
  let done = 0;
  let total = 0;
  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = MD_TASK_RE.exec(line);
    if (!match) continue;
    total += 1;
    if (match[1].toLowerCase() === 'x') done += 1;
  }
  return { done, total };
}

function countChecklistJson(content: string): { done: number; total: number } {
  if (!content || !content.trim()) return { done: 0, total: 0 };
  try {
    const parsed = JSON.parse(content) as {
      sections?: Array<{ items?: Array<{ text?: unknown; done?: unknown }> }>;
    };
    if (!parsed || !Array.isArray(parsed.sections)) return { done: 0, total: 0 };
    let done = 0;
    let total = 0;
    for (const sec of parsed.sections) {
      if (!sec || !Array.isArray(sec.items)) continue;
      for (const item of sec.items) {
        if (!item || typeof item.text !== 'string' || !item.text.trim()) continue;
        total += 1;
        if (item.done === true) done += 1;
      }
    }
    return { done, total };
  } catch {
    return { done: 0, total: 0 };
  }
}

function classifyKanbanColumn(
  colId: string,
  title: string,
  index: number,
  columnCount: number,
): 'todo' | 'doing' | 'done' {
  if (colId === 'col_done') return 'done';
  if (colId === 'col_doing') return 'doing';
  if (colId === 'col_todo') return 'todo';

  const normalized = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  if (DONE_COL_RE.test(normalized)) return 'done';
  if (DOING_COL_RE.test(normalized)) return 'doing';
  if (TODO_COL_RE.test(normalized)) return 'todo';

  if (index === 0) return 'todo';
  if (columnCount >= 2 && index === columnCount - 1) return 'done';
  return 'doing';
}

function countKanbanJson(content: string): { todo: number; doing: number; done: number } {
  if (!content || !content.trim()) return { todo: 0, doing: 0, done: 0 };
  try {
    const parsed = JSON.parse(content) as {
      columns?: Array<{ id?: unknown; title?: unknown; cards?: unknown[] }>;
    };
    if (!parsed || !Array.isArray(parsed.columns)) return { todo: 0, doing: 0, done: 0 };
    const cols = parsed.columns;
    let todo = 0;
    let doing = 0;
    let done = 0;
    for (let i = 0; i < cols.length; i += 1) {
      const col = cols[i];
      if (!col || !Array.isArray(col.cards)) continue;
      const bucket = classifyKanbanColumn(
        typeof col.id === 'string' ? col.id : '',
        typeof col.title === 'string' ? col.title : '',
        i,
        cols.length,
      );
      if (bucket === 'done') done += col.cards.length;
      else if (bucket === 'doing') doing += col.cards.length;
      else todo += col.cards.length;
    }
    return { todo, doing, done };
  } catch {
    return { todo: 0, doing: 0, done: 0 };
  }
}

export function computeProjectProgress(
  rootFolderId: string,
  allNotes: readonly Note[],
  allFolders: readonly WorkspaceFolder[],
  allCategories: readonly WorkspaceCategory[],
  unlockedIds: ReadonlySet<string>,
  nowMs = Date.now(),
): ProjectProgressSummary {
  const projectNotes = collectProjectNotes(
    rootFolderId,
    allNotes,
    allFolders,
    allCategories,
    unlockedIds,
  );

  let checkDone = 0;
  let checkTotal = 0;
  let kanbanTodo = 0;
  let kanbanDoing = 0;
  let kanbanDone = 0;
  let preferredDeckNoteId: string | null = null;

  for (const note of projectNotes) {
    const pt = note.pageType ?? 'note';
    if (pt === 'checklist') {
      const counts = countChecklistJson(note.content);
      checkDone += counts.done;
      checkTotal += counts.total;
    } else if (pt === 'note') {
      const md = countMarkdownCheckboxes(note.content);
      checkDone += md.done;
      checkTotal += md.total;
    } else if (pt === 'kanban') {
      const counts = countKanbanJson(note.content);
      kanbanTodo += counts.todo;
      kanbanDoing += counts.doing;
      kanbanDone += counts.done;
    } else if (pt === 'flashcards') {
      if (!preferredDeckNoteId || note.folderId === rootFolderId) {
        preferredDeckNoteId = note.id;
      }
    }
  }

  const cards = collectWorkspaceStudyCards(projectNotes, new Set(unlockedIds));
  let due = 0;
  let mature = 0;
  for (const c of cards) {
    if (isCardDue(c.srs, nowMs)) due += 1;
    if (getCardMaturity(c.srs) === 'mature') mature += 1;
  }

  const kanbanTotal = kanbanTodo + kanbanDoing + kanbanDone;
  const combinedTotal = checkTotal + kanbanTotal;
  const combinedDone = checkDone + kanbanDone;
  const overallPct = combinedTotal > 0 ? Math.round((combinedDone / combinedTotal) * 100) : null;

  return {
    checklists: {
      done: checkDone,
      total: checkTotal,
      pct: checkTotal > 0 ? Math.round((checkDone / checkTotal) * 100) : 0,
    },
    kanban: {
      todo: kanbanTodo,
      doing: kanbanDoing,
      done: kanbanDone,
      total: kanbanTotal,
    },
    flashcards: {
      total: cards.length,
      due,
      mature,
      deckNoteId: preferredDeckNoteId,
    },
    overallPct,
    hasAnyMetric: checkTotal > 0 || kanbanTotal > 0 || cards.length > 0,
  };
}
