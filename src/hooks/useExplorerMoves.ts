import { useCallback, useRef } from 'react';
import {
  beforeMove,
  folderOfPlace,
  hasMoves,
  planSize,
  type ExplorerModel,
  type MoveBefore,
  type MovePlan,
  type NotePlace,
  type PlaceRef,
} from '../lib/explorer';
import {
  parseMediaLibraryManifest,
  restoreLibraryMediaFolders,
  setLibraryMediaFolder,
} from '../lib/mediaLibrary';
import { plural } from '../lib/plural';
import type { Note, WorkspaceCategory, WorkspaceFolder } from '../types/note';

/** Long enough to read where things went and to change one's mind. */
const UNDO_MS = 7000;

/** What a move says when it is done: how many of what, and where they are now. */
function movedMessage(plan: MovePlan, name: string): string {
  const total = planSize(plan);
  const only = (list: string[]) => list.length === total;
  const what = only(plan.notes)
    ? plural(total, 'página movida', 'páginas movidas')
    : only(plan.files)
      ? plural(total, 'arquivo movido', 'arquivos movidos')
      : only(plan.folders)
        ? plural(total, 'pasta movida', 'pastas movidas')
        : only(plan.categories)
          ? plural(total, 'categoria movida', 'categorias movidas')
          : plural(total, 'item movido', 'itens movidos');
  const left = plan.refused > 0
    ? `. ${plural(plan.refused, 'item ficou', 'itens ficaram')}: não cabe lá`
    : '';
  return `${what} para ${name}${left}`;
}

/** Carries out the moves of the Arquivos screen, each as one thing that can be undone. */
export function useExplorerMoves({
  notes,
  folders,
  categories,
  libraryContent,
  moveNotes,
  restoreNotes,
  moveFolder,
  moveCategory,
  updateLibrary,
  notify,
}: {
  /** Every page, with those archived or in the trash: they go along with the one they are under. */
  notes: readonly Note[];
  folders: readonly WorkspaceFolder[];
  categories: readonly WorkspaceCategory[];
  libraryContent: string;
  moveNotes: (ids: string[], folderId: string | null, categoryId: string | null) => void;
  restoreNotes: (places: readonly NotePlace[]) => void;
  moveFolder: (id: string, parentId: string | null) => void;
  moveCategory: (id: string, folderId: string | null) => void;
  updateLibrary: (change: (content: string) => string) => void;
  notify: (message: string, durationMs?: number, action?: { label: string; run: () => void }) => void;
}) {
  const now = useRef({ notes, folders, categories, libraryContent });
  now.current = { notes, folders, categories, libraryContent };
  const last = useRef<MoveBefore | null>(null);

  const undoMove = useCallback(() => {
    const before = last.current;
    if (!before) return false;
    last.current = null;
    for (const { id, parentId } of before.folders) moveFolder(id, parentId);
    for (const { id, folderId } of before.categories) moveCategory(id, folderId);
    restoreNotes(before.notes);
    if (before.files.length > 0) updateLibrary((content) => restoreLibraryMediaFolders(content, before.files));
    notify('Tudo de volta ao lugar');
    return true;
  }, [moveCategory, moveFolder, notify, restoreNotes, updateLibrary]);

  const moveItems = useCallback(
    (model: ExplorerModel, plan: MovePlan, target: PlaceRef) => {
      if (!hasMoves(plan)) return;
      const { notes: pages, folders: dirs, categories: groups, libraryContent: content } = now.current;
      last.current = beforeMove(plan, {
        folders: dirs,
        categories: groups,
        notes: pages,
        fileFolders: parseMediaLibraryManifest(content).folders,
      });
      const folderId = folderOfPlace(model, target);
      for (const id of plan.folders) moveFolder(id, folderId);
      for (const id of plan.categories) moveCategory(id, folderId);
      moveNotes(plan.notes, folderId, target.kind === 'category' ? target.id : null);
      if (plan.files.length > 0) {
        updateLibrary((prev) => plan.files.reduce((next, id) => setLibraryMediaFolder(next, id, folderId), prev));
      }
      const name = target.kind === 'root'
        ? 'fora das pastas'
        : target.kind === 'folder'
          ? model.folderById.get(target.id)?.name
          : model.categoryById.get(target.id)?.name;
      notify(movedMessage(plan, name ?? 'outro lugar'), UNDO_MS, { label: 'Desfazer', run: undoMove });
    },
    [moveCategory, moveFolder, moveNotes, notify, undoMove, updateLibrary],
  );

  return { moveItems, undoMove };
}
