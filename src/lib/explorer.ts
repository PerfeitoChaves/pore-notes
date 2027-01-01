import type { Note, WorkspaceCategory, WorkspaceFolder } from '../types/note';

/**
 * The app seen as a file explorer: folders with folders, categories, pages and files in them, and
 * pages with pages under them. The rules are those of the sidebar, so both always agree on where a
 * page is. Nothing here draws or stores anything.
 */

/** Somewhere things can be put. */
export type PlaceRef = { kind: 'root' } | { kind: 'folder'; id: string } | { kind: 'category'; id: string };

/** Something that can be picked and moved. */
export interface ItemRef {
  kind: 'folder' | 'category' | 'note' | 'file';
  id: string;
}

export const ROOT: PlaceRef = { kind: 'root' };
export const ROOT_NAME = 'Sem pasta';

export function placeKey(place: PlaceRef): string {
  return place.kind === 'root' ? 'root' : `${place.kind}:${place.id}`;
}

export function itemKey(item: ItemRef): string {
  return `${item.kind}:${item.id}`;
}

export function parseItemKey(key: string): ItemRef | null {
  const at = key.indexOf(':');
  const kind = key.slice(0, at);
  if (at < 0 || (kind !== 'folder' && kind !== 'category' && kind !== 'note' && kind !== 'file')) return null;
  return { kind, id: key.slice(at + 1) };
}

export interface ExplorerPlace {
  key: string;
  place: PlaceRef;
  name: string;
  icon?: string;
  /** The names from the top down to this one. */
  path: string[];
  depth: number;
  /** Keys of the places it is inside of, from the top. */
  parents: string[];
}

export interface ExplorerModel {
  folderById: Map<string, WorkspaceFolder>;
  categoryById: Map<string, WorkspaceCategory>;
  noteById: Map<string, Note>;
  /** All by `placeKey`. */
  foldersIn: Map<string, WorkspaceFolder[]>;
  categoriesIn: Map<string, WorkspaceCategory[]>;
  /** Pages that are not under another page. */
  pagesIn: Map<string, Note[]>;
  subpages: Map<string, Note[]>;
  /** The place of every page; one under another is where that one is. */
  pagePlace: Map<string, PlaceRef>;
  /** Every place, each after the one it is in, with the loose things last. */
  places: ExplorerPlace[];
  placeByKey: Map<string, ExplorerPlace>;
}

const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** The parent each thing is shown under: none when it is gone, or when going up leads back to itself. */
function realParents<T extends { id: string; parentId: string | null }>(byId: Map<string, T>): Map<string, string | null> {
  const parents = new Map<string, string | null>();
  for (const item of byId.values()) {
    const seen = new Set<string>();
    let up = item.parentId;
    while (up && up !== item.id && byId.has(up) && !seen.has(up)) {
      seen.add(up);
      up = byId.get(up)!.parentId;
    }
    parents.set(item.id, up !== item.id && item.parentId && byId.has(item.parentId) ? item.parentId : null);
  }
  return parents;
}

export function buildExplorer(
  folders: readonly WorkspaceFolder[],
  categories: readonly WorkspaceCategory[],
  notes: readonly Note[],
): ExplorerModel {
  const folderById = new Map(folders.map((f) => [f.id, f]));
  const categoryById = new Map(categories.map((c) => [c.id, c]));
  const noteById = new Map(notes.map((n) => [n.id, n]));
  const folderKey = (id: string | null | undefined) =>
    placeKey(id && folderById.has(id) ? { kind: 'folder', id } : ROOT);

  const foldersIn = new Map<string, WorkspaceFolder[]>();
  const folderParents = realParents(folderById);
  for (const folder of folderById.values()) push(foldersIn, folderKey(folderParents.get(folder.id)), folder);
  for (const list of foldersIn.values()) list.sort(byName);

  const categoriesIn = new Map<string, WorkspaceCategory[]>();
  for (const category of categoryById.values()) push(categoriesIn, folderKey(category.folderId), category);
  for (const list of categoriesIn.values()) list.sort((a, b) => a.createdAt - b.createdAt);

  const pagesIn = new Map<string, Note[]>();
  const subpages = new Map<string, Note[]>();
  const pagePlace = new Map<string, PlaceRef>();
  const noteParents = realParents(noteById);
  const ownPlace = (note: Note): PlaceRef => {
    if (note.categoryId && categoryById.has(note.categoryId)) return { kind: 'category', id: note.categoryId };
    if (note.folderId && folderById.has(note.folderId)) return { kind: 'folder', id: note.folderId };
    return ROOT;
  };
  for (const note of noteById.values()) {
    const parent = noteParents.get(note.id);
    if (parent) push(subpages, parent, note);
    else push(pagesIn, placeKey(ownPlace(note)), note);
    let top = note;
    for (let up = parent; up; up = noteParents.get(up)) top = noteById.get(up)!;
    pagePlace.set(note.id, ownPlace(top));
  }

  const places: ExplorerPlace[] = [];
  const add = (place: PlaceRef, name: string, above: ExplorerPlace | null, icon?: string): ExplorerPlace => {
    const entry: ExplorerPlace = {
      key: placeKey(place),
      place,
      name,
      icon,
      path: [...(above?.path ?? []), name],
      depth: above ? above.depth + 1 : 0,
      parents: above ? [...above.parents, above.key] : [],
    };
    places.push(entry);
    return entry;
  };
  const walk = (key: string, above: ExplorerPlace | null) => {
    for (const folder of foldersIn.get(key) ?? []) {
      const entry = add({ kind: 'folder', id: folder.id }, folder.name, above, folder.icon);
      walk(entry.key, entry);
    }
    for (const category of categoriesIn.get(key) ?? []) add({ kind: 'category', id: category.id }, category.name, above);
  };
  walk(placeKey(ROOT), null);
  add(ROOT, ROOT_NAME, null);

  return {
    folderById,
    categoryById,
    noteById,
    foldersIn,
    categoriesIn,
    pagesIn,
    subpages,
    pagePlace,
    places,
    placeByKey: new Map(places.map((entry) => [entry.key, entry])),
  };
}

/** The folder something put in this place ends up in. */
export function folderOfPlace(model: ExplorerModel, place: PlaceRef): string | null {
  if (place.kind === 'root') return null;
  if (place.kind === 'folder') return model.folderById.has(place.id) ? place.id : null;
  const folderId = model.categoryById.get(place.id)?.folderId;
  return folderId && model.folderById.has(folderId) ? folderId : null;
}

/** Pages with the ones under them right below, as lines of a tree. */
export function walkPages(
  pages: readonly Note[],
  subpages: ReadonlyMap<string, Note[]>,
  order: (list: readonly Note[]) => readonly Note[],
): { note: Note; depth: number }[] {
  const rows: { note: Note; depth: number }[] = [];
  const walk = (list: readonly Note[], depth: number) => {
    for (const note of order(list)) {
      rows.push({ note, depth });
      walk(subpages.get(note.id) ?? [], depth + 1);
    }
  };
  walk(pages, 0);
  return rows;
}

/** How many pages and files there are in each place, with what is in the places inside it. */
export function countPlaces(
  model: ExplorerModel,
  filesByFolder: ReadonlyMap<string | null, number>,
): Map<string, number> {
  const counts = new Map(model.places.map((entry) => [entry.key, 0]));
  const add = (key: string, amount: number) => {
    for (const at of [key, ...(model.placeByKey.get(key)?.parents ?? [])]) counts.set(at, (counts.get(at) ?? 0) + amount);
  };
  for (const place of model.pagePlace.values()) add(placeKey(place), 1);
  for (const [folderId, amount] of filesByFolder) add(placeKey(folderId ? { kind: 'folder', id: folderId } : ROOT), amount);
  return counts;
}

export interface MovePlan {
  folders: string[];
  categories: string[];
  notes: string[];
  files: string[];
  /** Things that cannot be there: a folder in itself, or anything but a page in a category. */
  refused: number;
}

export function planSize(plan: MovePlan): number {
  return plan.folders.length + plan.categories.length + plan.notes.length + plan.files.length;
}

export function hasMoves(plan: MovePlan): boolean {
  return planSize(plan) > 0;
}

/** What has to change for these things to be in that place. What is already there stays out of it. */
export function movePlan(
  model: ExplorerModel,
  fileFolder: ReadonlyMap<string, string | null>,
  items: readonly ItemRef[],
  target: PlaceRef,
): MovePlan {
  const plan: MovePlan = { folders: [], categories: [], notes: [], files: [], refused: 0 };
  const targetKey = placeKey(target);
  const place = model.placeByKey.get(targetKey);
  if (!place) return plan;
  const picked = new Set(items.map(itemKey));
  const placeAndAbove = (key: string) => [key, ...(model.placeByKey.get(key)?.parents ?? [])];
  /** Something around it was picked too, and takes it along. */
  const goesAlong = (keys: readonly string[]) => keys.some((key) => picked.has(key));

  for (const item of items) {
    if (item.kind === 'note') {
      const note = model.noteById.get(item.id);
      if (!note) continue;
      const pages: string[] = [];
      const seen = new Set([note.id]);
      for (let up = note.parentId; up && model.noteById.has(up) && !seen.has(up); up = model.noteById.get(up)!.parentId) {
        seen.add(up);
        pages.push(itemKey({ kind: 'note', id: up }));
      }
      const at = placeKey(model.pagePlace.get(note.id) ?? ROOT);
      if (goesAlong([...pages, ...placeAndAbove(at)])) continue;
      if (pages.length > 0 || at !== targetKey) plan.notes.push(note.id);
      continue;
    }
    if (item.kind === 'folder') {
      const entry = model.placeByKey.get(itemKey(item));
      if (!entry || goesAlong(entry.parents)) continue;
      if (target.kind === 'category' || placeAndAbove(targetKey).includes(entry.key)) plan.refused += 1;
      else if ((entry.parents.at(-1) ?? 'root') !== targetKey) plan.folders.push(item.id);
      continue;
    }
    if (item.kind === 'category') {
      const entry = model.placeByKey.get(itemKey(item));
      if (!entry || goesAlong(entry.parents)) continue;
      const here = entry.parents.at(-1) ?? 'root';
      if (target.kind === 'category') plan.refused += entry.key === targetKey ? 0 : 1;
      else if (here !== targetKey) plan.categories.push(item.id);
      continue;
    }
    if (!fileFolder.has(item.id)) continue;
    const folderId = fileFolder.get(item.id) ?? null;
    const at = placeKey(folderId ? { kind: 'folder', id: folderId } : ROOT);
    if (goesAlong(placeAndAbove(at))) continue;
    if (target.kind === 'category') plan.refused += 1;
    else if (at !== targetKey) plan.files.push(item.id);
  }
  return plan;
}

export type NotePlace = Pick<Note, 'id' | 'parentId'> & { folderId: string | null; categoryId: string | null };

/** Where the things of a move were before it. */
export interface MoveBefore {
  folders: { id: string; parentId: string | null }[];
  categories: { id: string; folderId: string | null }[];
  notes: NotePlace[];
  /** `folder` is what was chosen for the file, and null when nothing was and it went with its page. */
  files: { id: string; folder: string | null }[];
}

export function beforeMove(
  plan: MovePlan,
  now: {
    folders: readonly WorkspaceFolder[];
    categories: readonly WorkspaceCategory[];
    notes: readonly Note[];
    fileFolders: Readonly<Record<string, string>>;
  },
): MoveBefore {
  const kids = new Map<string, Note[]>();
  for (const note of now.notes) if (note.parentId) push(kids, note.parentId, note);
  const moving = new Set(plan.notes);
  for (const id of moving) for (const kid of kids.get(id) ?? []) moving.add(kid.id);
  const folders = new Set(plan.folders);
  const categories = new Set(plan.categories);
  return {
    folders: now.folders.filter((f) => folders.has(f.id)).map((f) => ({ id: f.id, parentId: f.parentId })),
    categories: now.categories.filter((c) => categories.has(c.id)).map((c) => ({ id: c.id, folderId: c.folderId })),
    notes: now.notes
      .filter((n) => moving.has(n.id))
      .map((n) => ({ id: n.id, parentId: n.parentId, folderId: n.folderId ?? null, categoryId: n.categoryId ?? null })),
    files: plan.files.map((id) => ({ id, folder: now.fileFolders[id] ?? null })),
  };
}
