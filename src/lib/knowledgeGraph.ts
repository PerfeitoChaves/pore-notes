import type { Note } from '../types/note';
import { extractWikiLinks, resolveWikiLinkNote } from './storage';

export interface GraphNode {
  id: string;
  label: string;
  icon?: string;
  pinned: boolean;
  locked: boolean;
  degree: number;
  /** Folder the note lives in; subpages inherit their parent page's folder. */
  folderId: string | null;
}

export interface GraphEdge {
  source: string;
  target: string;
  kind: 'wikilink' | 'subpage';
}

export interface KnowledgeGraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface BuildGraphOptions {
  centerNoteId?: string | null;
  localDepth?: number;
  includeOrphans?: boolean;
  query?: string;
}

/**
 * Builds a clean, privacy-safe graph of [[wiki-links]] and parent/child subpage edges.
 */
export function buildKnowledgeGraph(
  notes: Note[],
  unlockedIds: Set<string>,
  options: BuildGraphOptions = {},
): KnowledgeGraphData {
  const {
    centerNoteId = null,
    localDepth = 1,
    includeOrphans = true,
    query = '',
  } = options;

  const activeNotes = notes.filter((n) => !n.trashedAt && !n.archived);
  const noteById = new Map(activeNotes.map((n) => [n.id, n]));

  const effectiveFolderId = (note: Note): string | null => {
    let cur: Note | undefined = note;
    const seen = new Set<string>();
    while (cur && !seen.has(cur.id)) {
      if (cur.folderId) return cur.folderId;
      seen.add(cur.id);
      cur = cur.parentId ? noteById.get(cur.parentId) : undefined;
    }
    return null;
  };
  const rawEdges: GraphEdge[] = [];
  const edgeKeys = new Set<string>();

  const pushEdge = (source: string, target: string, kind: 'wikilink' | 'subpage') => {
    if (source === target) return;
    if (!noteById.has(source) || !noteById.has(target)) return;
    const key = source < target ? `${source}::${target}` : `${target}::${source}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    rawEdges.push({ source, target, kind });
  };

  for (const note of activeNotes) {
    if (note.parentId && noteById.has(note.parentId)) {
      pushEdge(note.parentId, note.id, 'subpage');
    }

    const isLocked = Boolean(note.lock) && !unlockedIds.has(note.id);
    if (!isLocked && note.content) {
      const links = extractWikiLinks(note.content);
      for (const targetTitle of links) {
        const resolved = resolveWikiLinkNote(targetTitle, activeNotes);
        if (resolved) {
          pushEdge(note.id, resolved.id, 'wikilink');
        }
      }
    }
  }

  let allowedIds: Set<string> | null = null;
  if (centerNoteId && noteById.has(centerNoteId)) {
    const adj = new Map<string, string[]>();
    for (const e of rawEdges) {
      const a = adj.get(e.source) ?? [];
      a.push(e.target);
      adj.set(e.source, a);
      const b = adj.get(e.target) ?? [];
      b.push(e.source);
      adj.set(e.target, b);
    }
    const visited = new Set<string>([centerNoteId]);
    let frontier = [centerNoteId];
    const maxSteps = Math.max(1, Math.min(4, localDepth));
    for (let step = 0; step < maxSteps; step += 1) {
      const nextFrontier: string[] = [];
      for (const cur of frontier) {
        for (const neighbor of adj.get(cur) ?? []) {
          if (!visited.has(neighbor)) {
            visited.add(neighbor);
            nextFrontier.push(neighbor);
          }
        }
      }
      frontier = nextFrontier;
    }
    allowedIds = visited;
  }

  const trimmedQuery = query.trim().toLowerCase();
  const degreeCount = new Map<string, number>();
  const filteredEdges = rawEdges.filter((e) => {
    if (allowedIds && (!allowedIds.has(e.source) || !allowedIds.has(e.target))) {
      return false;
    }
    degreeCount.set(e.source, (degreeCount.get(e.source) ?? 0) + 1);
    degreeCount.set(e.target, (degreeCount.get(e.target) ?? 0) + 1);
    return true;
  });

  const nodes: GraphNode[] = [];
  for (const note of activeNotes) {
    if (allowedIds && !allowedIds.has(note.id)) continue;
    const degree = degreeCount.get(note.id) ?? 0;
    if (!includeOrphans && degree === 0 && note.id !== centerNoteId) continue;

    const locked = Boolean(note.lock) && !unlockedIds.has(note.id);
    const hideTitle = locked && Boolean(note.lock?.hideTitle);
    const label = hideTitle ? 'Página privada' : note.title.trim() || 'Sem título';

    if (trimmedQuery && !label.toLowerCase().includes(trimmedQuery)) {
      continue;
    }

    nodes.push({
      id: note.id,
      label,
      icon: hideTitle ? undefined : note.icon,
      pinned: note.pinned,
      locked,
      degree,
      folderId: effectiveFolderId(note),
    });
  }

  const keptIds = new Set(nodes.map((n) => n.id));
  const finalEdges = filteredEdges.filter(
    (e) => keptIds.has(e.source) && keptIds.has(e.target),
  );

  return { nodes, edges: finalEdges };
}
