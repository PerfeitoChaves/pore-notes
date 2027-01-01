import '../styles/media-library.css';
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';
import { useBackLayer } from '../hooks/useBackLayer';
import { useExplorerDrag } from '../hooks/useExplorerDrag';
import { useWorkspaceMedia } from '../hooks/useWorkspaceMedia';
import { getBookSummaryFromNote, type BookNoteSummary } from '../lib/bookLibrary';
import {
  ROOT,
  ROOT_NAME,
  buildExplorer,
  countPlaces,
  folderOfPlace,
  hasMoves,
  itemKey,
  movePlan,
  parseItemKey,
  placeKey,
  walkPages,
  type ExplorerModel,
  type ExplorerPlace,
  type ItemRef,
  type MovePlan,
  type PlaceRef,
} from '../lib/explorer';
import type { MediaDiagnosticItem } from '../lib/mediaDiagnostics';
import { parseMediaLibraryManifest, resolveLibraryFolder } from '../lib/mediaLibrary';
import { formatFileSize } from '../lib/mediaStore';
import { neighbour, visit, type PlaceHistory } from '../lib/placeHistory';
import { plural } from '../lib/plural';
import { matchesSearch } from '../lib/search';
import {
  FILE_GROUP_LABELS,
  FILE_GROUP_ORDER,
  MEDIA_SORT_LABELS,
  fileGroupOf,
  filterMedia,
  listWorkspaceFiles,
  sortMedia,
  type FileGroupId,
  type MediaSort,
} from '../lib/sidePanel';
import type { Note, WorkspaceCategory, WorkspaceFolder } from '../types/note';
import { useMenuButton, type MenuEntry } from './ContextMenu';
import { FilesPanel, FileRow, FileTile, LoadMoreSentinel, fileFacts, scrollerOf, useProgressiveLimit } from './ExplorerFiles';
import {
  ExplorerColumns,
  InlinePlaceDraft,
  PageRow,
  PageTile,
  PlaceGroup,
  PlaceIcon,
  PlaceItem,
  shownTitle,
  type ExplorerMenu,
} from './ExplorerParts';
import { ExplorerTree, type CreateDraft, type RenameDraft } from './ExplorerTree';
import { fileTint } from './FileGlyph';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronRightIcon,
  CloseIcon,
  EditIcon,
  EyeIcon,
  FilePlusIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  LayersIcon,
  ListPreviewIcon,
  QuadrantIcon,
  RowsIcon,
  SidebarIcon,
  TrashIcon,
} from './Icons';
import {
  EmptyLibrary,
  LibraryFrame,
  MissingMediaBanner,
  SORTS,
  deleteLibraryEntry,
  downloadEntry,
  pageEntries,
  useKept,
  type LibraryScreenProps,
} from './MediaLibraryParts';
import { MediaViewer } from './MediaViewer';
import type { SegmentedOption } from './SegmentedControl';

type FilesView = 'list' | 'grid' | 'panel';
const VIEWS: readonly SegmentedOption<FilesView>[] = [
  { value: 'list', label: 'Lista', icon: <RowsIcon size={16} /> },
  { value: 'grid', label: 'Grade', icon: <QuadrantIcon size={16} /> },
  { value: 'panel', label: 'Painel', icon: <ListPreviewIcon size={16} /> },
];
const VIEW_IDS = VIEWS.map((view) => view.value);
/** Narrower than this, a list and a preview side by side are both too thin. */
const PANEL_ROOM = 760;
/** Below this width, Painel auto-collapses the desktop folder tree to give the preview room. */
const PANEL_TREE_ROOM = 1100;
const EXPANDED_STORAGE_KEY = 'pore.files.treeExpanded.v2';
const TREE_OPEN_STORAGE_KEY = 'pore.files.treeOpen.v1';
const CLOSED_GROUPS_STORAGE_KEY = 'pore.files.groupsClosed.v1';

/** The lists that go across every place. Anywhere else on screen is the key of a place. */
const LISTS: Record<string, string> = { all: 'Tudo', pages: 'Todas as páginas', files: 'Todos os arquivos' };
const EVERYTHING = 'all';

/** Where the screen was, for whoever opens a page from it and comes back. */
let lastPlaces: PlaceHistory = { stack: [EVERYTHING], index: 0 };

export interface FilesScreenProps extends Omit<LibraryScreenProps, 'onAddFiles'> {
  workspaceNotes: Note[];
  folders: WorkspaceFolder[];
  categories: WorkspaceCategory[];
  libraryContent: string;
  onAddFiles: (files: File[], targetFolderId?: string | null) => void;
  /** None when the app only reads, and then nothing can be picked or dragged either. */
  onMove?: (model: ExplorerModel, plan: MovePlan, target: PlaceRef) => void;
  /** Undoes the last move. False when there is none. */
  onUndoMove: () => boolean;
  onRenameMedia?: (item: MediaDiagnosticItem, nextName: string) => void | Promise<void>;
  onCreateFolder?: (name: string, parentId: string | null) => void;
  onRenameFolder?: (id: string, name: string) => void;
  onDeleteFolder?: (id: string) => void;
  onCreateCategory?: (name: string, folderId: string | null) => void;
  onRenameCategory?: (id: string, name: string) => void;
  onDeleteCategory?: (id: string) => void;
  onCreateNote?: (folderId: string | null, categoryId: string | null) => Note | null | void;
  onRenameNote?: (noteId: string, title: string) => void;
  onDeleteNotes?: (ids: string[]) => void;
}

type ListItem =
  | { kind: 'place'; key: string; entry: ExplorerPlace }
  | { kind: 'page'; key: string; note: Note; depth: number }
  | { kind: 'file'; key: string; item: MediaDiagnosticItem };

/** What is listed together: under the name of its place, or with none where only one thing is listed. */
interface ListGroup {
  entry: ExplorerPlace | null;
  items: ListItem[];
  count: number;
}

/** Measures the container width so Panel and desktop tree auto-collapse adapt to any split width. */
function useRoomWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** The same function at every render, running the latest one: the lines of a long list do not redraw for it. */
function useSteady<Args extends unknown[], Result>(run: (...args: Args) => Result): (...args: Args) => Result {
  const latest = useRef(run);
  useLayoutEffect(() => {
    latest.current = run;
  });
  return useCallback((...args: Args) => latest.current(...args), []);
}

/** A set of keys that is still there the next time the app opens. */
function useKeptKeys(storageKey: string) {
  const [keys, setKeys] = useState<ReadonlySet<string>>(() => {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
      if (Array.isArray(parsed)) return new Set(parsed.filter((v): v is string => typeof v === 'string'));
    } catch {
      // Ignore storage issues
    }
    return new Set<string>();
  });
  const change = useCallback(
    (edit: (next: Set<string>) => void) =>
      setKeys((prev) => {
        const next = new Set(prev);
        edit(next);
        if (next.size === prev.size && [...next].every((key) => prev.has(key))) return prev;
        try {
          localStorage.setItem(storageKey, JSON.stringify([...next]));
        } catch {
          // Ignore storage issues
        }
        return next;
      }),
    [storageKey],
  );
  const toggle = useCallback(
    (key: string) => change((next) => void (next.delete(key) || next.add(key))),
    [change],
  );
  return { keys, change, toggle };
}

function loadDesktopTreeOpen(): boolean {
  try {
    const raw = localStorage.getItem(TREE_OPEN_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
  } catch {
    // Ignore storage issues
  }
  return true;
}

function saveDesktopTreeOpen(open: boolean) {
  try {
    localStorage.setItem(TREE_OPEN_STORAGE_KEY, open ? '1' : '0');
  } catch {
    // Ignore storage issues
  }
}

const NOTHING: ReadonlySet<string> = new Set();

/** The whole app as a file explorer: every page and file in its place, to open, find and move. */
export function FilesScreen({
  notes,
  workspaceNotes,
  folders,
  categories,
  libraryContent,
  unlockedIds,
  readOnly,
  onSelectNote,
  onOpenPage,
  onAddFiles,
  onDeleteLibraryMedia,
  onMove,
  onUndoMove,
  onRenameMedia,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onCreateCategory,
  onRenameCategory,
  onDeleteCategory,
  onCreateNote,
  onRenameNote,
  onDeleteNotes,
  onNotify,
}: FilesScreenProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const explorerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const menuButton = useMenuButton();
  const { items: media, missingIds, error } = useWorkspaceMedia(notes, unlockedIds);
  const [query, setQuery] = useState('');
  const [type, setType] = useState<FileGroupId | null>(null);
  const [sort, setSort] = useKept<MediaSort>('pore.files.sort', SORTS, 'newest');
  const [openId, setOpenId] = useState<string | null>(null);
  const [kept, setView] = useKept<FilesView>('pore.files.view', VIEW_IDS, 'list');
  const roomWidth = useRoomWidth(scrollRef);
  const roomy = roomWidth >= PANEL_ROOM;
  const view = kept === 'panel' && !roomy ? 'list' : kept;
  const renderedView = useDeferredValue(view);
  const deferredQuery = useDeferredValue(query);
  const isPending = renderedView !== view || deferredQuery !== query;
  const views = useMemo(() => (roomy ? VIEWS : VIEWS.filter((option) => option.value !== 'panel')), [roomy]);
  const search = deferredQuery.trim();

  const [places, setPlaces] = useState<PlaceHistory>(lastPlaces);
  useEffect(() => {
    lastPlaces = places;
  }, [places]);
  const expanded = useKeptKeys(EXPANDED_STORAGE_KEY);
  const closedGroups = useKeptKeys(CLOSED_GROUPS_STORAGE_KEY);
  const [desktopTreeOpen, setDesktopTreeOpen] = useState<boolean>(loadDesktopTreeOpen);
  const [narrowPanelTreeOpen, setNarrowPanelTreeOpen] = useState<boolean | null>(null);
  const [mobileTreeOpen, setMobileTreeOpen] = useState(false);
  const [createDraft, setCreateDraft] = useState<CreateDraft | null>(null);
  const [renameDraft, setRenameDraft] = useState<RenameDraft | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(NOTHING);
  const [cut, setCut] = useState<ReadonlySet<string>>(NOTHING);
  /** Where a range picked with Shift starts. */
  const anchor = useRef<string | null>(null);

  const isNarrowPanel = view === 'panel' && roomWidth < PANEL_TREE_ROOM;
  const treeOpen = isNarrowPanel ? (narrowPanelTreeOpen ?? false) : desktopTreeOpen;
  useEffect(() => {
    if (!isNarrowPanel && narrowPanelTreeOpen !== null) setNarrowPanelTreeOpen(null);
  }, [isNarrowPanel, narrowPanelTreeOpen]);

  /* ─────────────────────────── What there is ─────────────────────────── */

  const model = useMemo(() => buildExplorer(folders, categories, workspaceNotes), [categories, folders, workspaceNotes]);
  const manifest = useMemo(() => parseMediaLibraryManifest(libraryContent), [libraryContent]);

  // All workspace files with synced display-name overrides applied.
  const files = useMemo(() => {
    if (!media) return null;
    return listWorkspaceFiles(media).map((item) => {
      const name = manifest.names[item.id];
      return name && !item.encrypted ? { ...item, name } : item;
    });
  }, [media, manifest.names]);
  const fileById = useMemo(() => new Map((files ?? []).map((item) => [item.id, item])), [files]);

  /** The folder of every file: the one chosen for it, or that of the page it is on. */
  const fileFolder = useMemo(() => {
    const folderIds = new Set(model.folderById.keys());
    return new Map(
      (files ?? []).map((item) => {
        const page = item.referencedByNotes[0];
        const pageFolder = folderOfPlace(model, (page && model.pagePlace.get(page.id)) ?? ROOT);
        return [item.id, resolveLibraryFolder(manifest, item.id, folderIds, pageFolder)];
      }),
    );
  }, [files, manifest, model]);

  const filesByFolder = useMemo(() => {
    const byFolder = new Map<string | null, MediaDiagnosticItem[]>();
    for (const item of files ?? []) {
      const folderId = fileFolder.get(item.id) ?? null;
      const list = byFolder.get(folderId);
      if (list) list.push(item);
      else byFolder.set(folderId, [item]);
    }
    for (const list of byFolder.values()) {
      list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
    }
    return byFolder;
  }, [fileFolder, files]);

  const counts = useMemo(
    () => countPlaces(model, new Map([...filesByFolder].map(([id, list]) => [id, list.length]))),
    [filesByFolder, model],
  );

  const books = useMemo(() => {
    const byNote = new Map<string, BookNoteSummary>();
    for (const note of notes) {
      const info = getBookSummaryFromNote(note, unlockedIds);
      if (info) byNote.set(note.id, info);
    }
    return byNote;
  }, [notes, unlockedIds]);
  const bookOf = useCallback(
    (item: MediaDiagnosticItem): BookNoteSummary | null => {
      const owner = item.referencedByNotes.find((ref) => books.has(ref.id));
      return owner ? books.get(owner.id) ?? null : null;
    },
    [books],
  );

  const orderPages = useCallback(
    (list: readonly Note[]): readonly Note[] =>
      [...list].sort((a, b) => {
        if (sort === 'name') {
          return shownTitle(a, unlockedIds).localeCompare(shownTitle(b, unlockedIds), 'pt-BR', { sensitivity: 'base' });
        }
        return sort === 'oldest' ? a.updatedAt - b.updatedAt : b.updatedAt - a.updatedAt;
      }),
    [sort, unlockedIds],
  );

  /* ─────────────────────────── Where we are ──────────────────────────── */

  const exists = useCallback((key: string) => key in LISTS || model.placeByKey.has(key), [model]);
  const here = places.stack[places.index];
  // A place that is gone, here or on another device, gives way to the list of everything.
  const location = exists(here) ? here : EVERYTHING;
  const place = model.placeByKey.get(location) ?? null;
  const placeFolderId = place ? folderOfPlace(model, place.place) : null;
  const backTo = neighbour(places, 'back', location, exists);
  const forwardTo = neighbour(places, 'forward', location, exists);
  const upTo = place ? place.parents.at(-1) ?? EVERYTHING : location === EVERYTHING ? null : EVERYTHING;

  const clearPicks = useCallback(() => {
    setPicked(NOTHING);
    anchor.current = null;
  }, []);

  const arrive = useCallback(
    (next: (history: PlaceHistory) => PlaceHistory) => {
      setPlaces(next);
      setMobileTreeOpen(false);
      clearPicks();
    },
    [clearPicks],
  );

  const expandTo = useSteady((key: string, itself: boolean) => {
    const entry = model.placeByKey.get(key);
    if (!entry) return;
    expanded.change((next) => {
      for (const parent of entry.parents) next.add(parent);
      if (itself) next.add(key);
    });
  });

  /** Goes to a place, which is open in the tree when the way there was not the tree itself. */
  const go = useCallback(
    (key: string, fromTree = false) => {
      expandTo(key, !fromTree);
      arrive((history) => visit(history, key));
    },
    [arrive, expandTo],
  );
  const openPlace = useCallback((key: string) => go(key), [go]);
  const goFromTree = useCallback((key: string) => go(key, true), [go]);

  // The type chosen is about the place it was chosen at.
  useEffect(() => setType(null), [location]);

  useBackLayer(upTo !== null, () => upTo && go(upTo));
  useBackLayer(picked.size > 0, clearPicks);

  /* ──────────────────────────── What is listed ───────────────────────── */

  const showsPanel = renderedView === 'panel' && location !== 'pages';
  const scopeFiles = useMemo(() => {
    if (!files || location === 'pages') return [];
    if (!place) return files;
    return place.place.kind === 'category' ? [] : filesByFolder.get(placeFolderId) ?? [];
  }, [files, filesByFolder, location, place, placeFolderId]);

  const scopeKinds = useMemo(() => {
    const byKind = new Map<FileGroupId, { count: number; bytes: number }>();
    for (const item of scopeFiles) {
      const id = fileGroupOf(item);
      const cur = byKind.get(id) ?? { count: 0, bytes: 0 };
      cur.count += 1;
      cur.bytes += Math.max(0, item.size || 0);
      byKind.set(id, cur);
    }
    return FILE_GROUP_ORDER
      .map((id) => ({ id, ...(byKind.get(id) ?? { count: 0, bytes: 0 }) }))
      .filter((kind) => kind.count > 0);
  }, [scopeFiles]);
  const showsKinds = (location === 'files' || showsPanel) && scopeKinds.length > 1;
  const activeType = showsKinds && scopeKinds.some((kind) => kind.id === type) ? type : null;
  const scopeBytes = useMemo(() => scopeKinds.reduce((sum, kind) => sum + kind.bytes, 0), [scopeKinds]);

  /** Only files, as the panel and the list of all of them show them. */
  const flatFiles = useMemo(
    () => sortMedia(filterMedia(scopeFiles, search).filter((item) => !activeType || fileGroupOf(item) === activeType), sort),
    [activeType, scopeFiles, search, sort],
  );
  const isPanel = showsPanel && flatFiles.length > 0;

  const groups = useMemo<ListGroup[]>(() => {
    const page = (note: Note, depth = 0): ListItem => ({ kind: 'page', key: `note:${note.id}`, note, depth });
    const file = (item: MediaDiagnosticItem): ListItem => ({ kind: 'file', key: `file:${item.id}`, item });
    if (location === 'files' || isPanel) return [{ entry: null, items: flatFiles.map(file), count: flatFiles.length }];
    const titled = (note: Note, path: string) => matchesSearch(`${shownTitle(note, unlockedIds)} ${path}`, search);
    if (location === 'pages') {
      const pathOf = (note: Note) => model.placeByKey.get(placeKey(model.pagePlace.get(note.id) ?? ROOT))?.path.join(' ') ?? '';
      const items = orderPages(search ? workspaceNotes.filter((note) => titled(note, pathOf(note))) : workspaceNotes).map((note) => page(note));
      return [{ entry: null, items, count: items.length }];
    }

    const filesOf = (entry: ExplorerPlace) =>
      entry.place.kind === 'category' ? [] : filesByFolder.get(entry.place.kind === 'folder' ? entry.place.id : null) ?? [];
    const pagesOf = (entry: ExplorerPlace) => walkPages(model.pagesIn.get(entry.key) ?? [], model.subpages, orderPages);
    if (place && !search) {
      const inside = place.place.kind === 'folder'
        ? [
            ...(model.foldersIn.get(place.key) ?? []).map((f) => placeKey({ kind: 'folder', id: f.id })),
            ...(model.categoriesIn.get(place.key) ?? []).map((c) => placeKey({ kind: 'category', id: c.id })),
          ]
        : [];
      const items: ListItem[] = [
        ...inside.map((key): ListItem => ({ kind: 'place', key, entry: model.placeByKey.get(key)! })),
        ...pagesOf(place).map(({ note, depth }) => page(note, depth)),
        ...sortMedia(filesOf(place), sort).map(file),
      ];
      return [{ entry: null, items, count: items.length }];
    }

    // Everything, each thing under the name of where it is. A search looks inside the places too.
    const shown: ListGroup[] = [];
    for (const entry of model.places) {
      if (place && entry !== place && !entry.parents.includes(place.key)) continue;
      const path = entry.path.join(' ');
      const count = counts.get(entry.key) ?? 0;
      if (search) {
        const pages = pagesOf(entry).filter(({ note }) => titled(note, path)).map(({ note }) => page(note));
        const found = filesOf(entry).filter((item) => matchesSearch(path, search) || filterMedia([item], search).length > 0);
        const items = [...pages, ...sortMedia(found, sort).map(file)];
        if (items.length > 0 || matchesSearch(path, search)) shown.push({ entry, items, count: items.length });
        continue;
      }
      if (entry.parents.some((key) => closedGroups.keys.has(key))) continue;
      if (closedGroups.keys.has(entry.key)) {
        // Closed, it hides the places inside it too, so it says how much is in all of them.
        shown.push({ entry, items: [], count });
        continue;
      }
      const items = [...pagesOf(entry).map(({ note, depth }) => page(note, depth)), ...sortMedia(filesOf(entry), sort).map(file)];
      shown.push({ entry, items, count: items.length });
    }
    return shown;
  }, [closedGroups.keys, counts, filesByFolder, flatFiles, isPanel, location, model, orderPages, place, search, sort, unlockedIds, workspaceNotes]);

  const listed = useMemo(() => groups.flatMap((group) => group.items), [groups]);
  const resetKey = `${location}:${renderedView}:${sort}:${search}:${activeType ?? ''}`;
  const { limit, remaining, showMore } = useProgressiveLimit(listed.length, resetKey);
  // Another list starts at its top, and not as far down as the one before was.
  const listedKey = useRef(resetKey);
  useLayoutEffect(() => {
    if (listedKey.current === resetKey) return;
    listedKey.current = resetKey;
    for (let el: Element | null = listRef.current; el; el = scrollerOf(el)) el.scrollTo({ top: 0, behavior: 'instant' });
  }, [resetKey]);
  const shownGroups = useMemo(() => {
    let left = limit;
    const shown: ListGroup[] = [];
    for (const group of groups) {
      if (left === 0 && remaining > 0) break;
      const items = group.items.length > left ? group.items.slice(0, left) : group.items;
      left -= items.length;
      shown.push(items === group.items ? group : { ...group, items });
    }
    return shown;
  }, [groups, limit, remaining]);

  /* ───────────────────── Picking, cutting and moving ─────────────────── */

  const movable = !readOnly && Boolean(onMove);
  const picking = picked.size > 0;
  const refsOf = (keys: Iterable<string>) => [...keys].map(parseItemKey).filter((item): item is ItemRef => item !== null);
  const pickedItems = useMemo(() => refsOf(picked), [picked]);

  // What is gone, or no longer listed, is not picked either.
  useEffect(() => {
    if (picked.size === 0) return;
    const still = listed.filter((item) => picked.has(item.key)).map((item) => item.key);
    if (still.length !== picked.size) setPicked(new Set(still));
  }, [listed, picked]);

  const pick = useSteady((key: string, range: boolean) => {
    const order = listed.map((item) => item.key);
    const from = range && anchor.current ? order.indexOf(anchor.current) : -1;
    const to = order.indexOf(key);
    setPicked((prev) => {
      const next = new Set(prev);
      if (from >= 0 && to >= 0) for (const one of order.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(one);
      else if (!next.delete(key)) next.add(key);
      return next;
    });
    if (from < 0) anchor.current = key;
  });

  const runMove = useSteady((plan: MovePlan, target: PlaceRef) => {
    onMove?.(model, plan, target);
    expandTo(placeKey(target), true);
    clearPicks();
    setCut(NOTHING);
  });

  const cutItems = useSteady((items: readonly ItemRef[]) => {
    if (!movable || items.length === 0) return;
    setCut(new Set(items.map(itemKey)));
    clearPicks();
  });

  const paste = useSteady((target: PlaceRef | null) => {
    if (!movable || cut.size === 0) return;
    if (!target) {
      onNotify?.('Abra a pasta ou a categoria onde quer colar');
      return;
    }
    const plan = movePlan(model, fileFolder, refsOf(cut), target);
    if (hasMoves(plan)) runMove(plan, target);
    else if (plan.refused > 0) {
      onNotify?.(target.kind === 'category' ? 'Numa categoria só cabem páginas' : 'Uma pasta não cabe dentro dela mesma');
    } else setCut(NOTHING);
  });

  const { dropTarget, startDrag, endDrag, getDropProps } = useExplorerDrag({
    model,
    fileFolder,
    picked: pickedItems,
    movable,
    onMove: runMove,
    onLinger: (key) => {
      if (!key.startsWith('tree:')) return;
      const at = key.slice('tree:'.length);
      if (model.placeByKey.has(at)) expanded.change((next) => void next.add(at));
    },
  });

  /** Every place these things can go to, and none where they already are. */
  const placeChoices = (items: readonly ItemRef[]): MenuEntry[] => {
    if (!movable) return [];
    const choices: MenuEntry[] = [];
    for (const entry of [...model.places.slice(-1), ...model.places.slice(0, -1)]) {
      const plan = movePlan(model, fileFolder, items, entry.place);
      if (!hasMoves(plan)) continue;
      choices.push({
        label: entry.place.kind === 'root' ? ROOT_NAME : `${'\u2003'.repeat(entry.depth)}${entry.name}`,
        icon: <PlaceIcon entry={entry} size={14} />,
        onSelect: () => runMove(plan, entry.place),
      });
    }
    return choices;
  };
  const moveEntry = (items: readonly ItemRef[]): MenuEntry | false => {
    const submenu = placeChoices(items);
    return submenu.length > 0 && { label: 'Mover para…', icon: <FolderOpenIcon size={14} />, submenu };
  };

  /** Pages go to the trash, from where they come back. The rest is deleted one at a time, by its own menu. */
  const deletePicked = useSteady((items: readonly ItemRef[]) => {
    const pages = items.filter((item) => item.kind === 'note');
    if (!onDeleteNotes || items.length === 0) return;
    if (pages.length === 0) {
      onNotify?.('Pastas, categorias e arquivos se excluem um por um, pelo menu de cada um');
      return;
    }
    onDeleteNotes(pages.map((item) => item.id));
    clearPicks();
  });

  /* ───────────────────────── Creating and naming ─────────────────────── */

  const canRename = (item: ItemRef): boolean => {
    if (readOnly) return false;
    if (item.kind === 'folder') return Boolean(onRenameFolder);
    if (item.kind === 'category') return Boolean(onRenameCategory);
    if (item.kind === 'file') return Boolean(onRenameMedia) && !fileById.get(item.id)?.encrypted;
    const note = model.noteById.get(item.id);
    return Boolean(onRenameNote && note && !(note.lock?.hideTitle && !unlockedIds.has(note.id)));
  };
  const canRenameItem = useSteady(canRename);
  const startRename = useCallback((item: ItemRef) => setRenameDraft({ kind: item.kind, id: item.id, scope: 'main' }), []);
  const finishRename = useSteady((item: ItemRef, current: string, next: string | null) => {
    setRenameDraft(null);
    if (!next || next === current) return;
    if (item.kind === 'folder') onRenameFolder?.(item.id, next);
    else if (item.kind === 'category') onRenameCategory?.(item.id, next);
    else if (item.kind === 'note') onRenameNote?.(item.id, next);
    else {
      const file = fileById.get(item.id);
      if (file) void onRenameMedia?.(file, next);
    }
  });

  const showTree = () => {
    if (isNarrowPanel) setNarrowPanelTreeOpen(true);
    else setDesktopTreeOpen(true);
  };

  /** Asks for the name of a new folder or category where it is going to show up. */
  const startCreate = (kind: CreateDraft['kind'], parentId: string | null, scope: 'tree' | 'main' = 'main') => {
    const parent = parentId ? placeKey({ kind: 'folder', id: parentId }) : EVERYTHING;
    if (scope === 'tree' || view === 'panel') {
      // The panel lists files only: there, it is named and shown in the tree.
      showTree();
      if (parentId) expandTo(parent, true);
      setCreateDraft({ kind, parentId, scope: 'tree' });
      return;
    }
    setQuery('');
    if (location !== parent) go(parent);
    setCreateDraft({ kind, parentId, scope: 'main' });
  };
  const submitCreate = useSteady((name: string) => {
    if (!createDraft) return;
    const { kind, parentId } = createDraft;
    setCreateDraft(null);
    if (kind === 'folder') onCreateFolder?.(name, parentId);
    else onCreateCategory?.(name, parentId);
    if (parentId) expandTo(placeKey({ kind: 'folder', id: parentId }), true);
  });

  const createNote = (target: PlaceRef) => {
    const created = onCreateNote?.(folderOfPlace(model, target), target.kind === 'category' ? target.id : null);
    setQuery('');
    if (placeKey(target) !== location) go(placeKey(target));
    if (!created) return;
    // The panel lists files only, so there the new note opens instead of waiting for a name.
    if (view === 'panel') onSelectNote(created.id);
    else setRenameDraft({ kind: 'note', id: created.id, scope: 'main' });
  };

  const openFile = useSteady((item: MediaDiagnosticItem) => {
    const { note } = fileFacts(item, bookOf(item));
    if (note) onSelectNote(note);
    else setOpenId(item.id);
  });

  /* ─────────────────────────────── Menus ─────────────────────────────── */

  /** The menu of anything that is picked along with others is the menu of all of them. */
  const pickedEntries = (items: readonly ItemRef[]): ExplorerMenu => [
    { kind: 'label', label: plural(items.length, 'selecionado', 'selecionados') },
    moveEntry(items),
    { label: 'Recortar', icon: <FolderOpenIcon size={14} />, shortcut: 'Ctrl+X', onSelect: () => cutItems(items) },
    { label: 'Limpar seleção', icon: <CloseIcon size={14} />, shortcut: 'Esc', onSelect: clearPicks },
    Boolean(onDeleteNotes) && items.some((item) => item.kind === 'note') && {
      label: 'Excluir páginas',
      icon: <TrashIcon size={14} />,
      danger: true,
      onSelect: () => deletePicked(items),
    },
  ];
  /** What any line can do besides what is its own. */
  const commonEntries = (item: ItemRef, scope: 'tree' | 'main') => ({
    rename: canRename(item) && {
      label: 'Renomear',
      icon: <EditIcon size={14} />,
      shortcut: 'F2',
      onSelect: () => setRenameDraft({ ...item, scope }),
    },
    move: moveEntry([item]),
    cut: movable && {
      label: 'Recortar',
      icon: <FolderOpenIcon size={14} />,
      shortcut: 'Ctrl+X',
      onSelect: () => cutItems([item]),
    },
    pick: movable && scope === 'main' && listed.some((one) => one.key === itemKey(item)) && {
      label: 'Selecionar',
      icon: <CheckIcon size={14} />,
      onSelect: () => pick(itemKey(item), false),
    },
  });
  const isPickedWithOthers = (key: string, scope: 'tree' | 'main') => scope === 'main' && picked.size > 1 && picked.has(key);

  const getPlaceEntries = useSteady((entry: ExplorerPlace, scope: 'tree' | 'main'): ExplorerMenu => {
    const { place: target, key } = entry;
    if (isPickedWithOthers(key, scope)) return pickedEntries(pickedItems);
    const own = target.kind === 'root' ? null : commonEntries(target, scope);
    return [
      { label: 'Abrir', icon: <FolderOpenIcon size={14} />, onSelect: () => go(key) },
      !readOnly && Boolean(onCreateNote) && {
        label: 'Nova nota aqui',
        icon: <FilePlusIcon size={14} />,
        onSelect: () => createNote(target),
      },
      target.kind === 'folder' && !readOnly && Boolean(onCreateFolder) && {
        label: 'Nova subpasta',
        icon: <FolderPlusIcon size={14} />,
        onSelect: () => startCreate('folder', target.id, scope),
      },
      target.kind === 'folder' && !readOnly && Boolean(onCreateCategory) && {
        label: 'Nova categoria aqui',
        icon: <LayersIcon size={14} />,
        onSelect: () => startCreate('category', target.id, scope),
      },
      cut.size > 0 && {
        label: `Colar aqui (${cut.size})`,
        icon: <CheckIcon size={14} />,
        shortcut: 'Ctrl+V',
        onSelect: () => paste(target),
      },
      own && own.pick,
      own && own.rename,
      own && own.move,
      own && own.cut,
      target.kind === 'folder' && !readOnly && Boolean(onDeleteFolder) && {
        label: 'Excluir pasta',
        icon: <TrashIcon size={14} />,
        danger: true,
        onSelect: () => onDeleteFolder?.(target.id),
      },
      target.kind === 'category' && !readOnly && Boolean(onDeleteCategory) && {
        label: 'Excluir categoria',
        icon: <TrashIcon size={14} />,
        danger: true,
        onSelect: () => onDeleteCategory?.(target.id),
      },
    ];
  });

  const getPageEntries = useSteady((note: Note, scope: 'tree' | 'main'): ExplorerMenu => {
    const item: ItemRef = { kind: 'note', id: note.id };
    if (isPickedWithOthers(itemKey(item), scope)) return pickedEntries(pickedItems);
    const own = commonEntries(item, scope);
    return [
      { label: 'Abrir página', icon: <EyeIcon size={14} />, onSelect: () => onSelectNote(note.id) },
      own.pick,
      own.rename,
      own.move,
      own.cut,
      !readOnly && Boolean(onDeleteNotes) && {
        label: 'Excluir',
        icon: <TrashIcon size={14} />,
        danger: true,
        onSelect: () => onDeleteNotes?.([note.id]),
      },
    ];
  });

  const getFileEntries = useSteady((item: MediaDiagnosticItem, scope: 'tree' | 'main'): ExplorerMenu => {
    const ref: ItemRef = { kind: 'file', id: item.id };
    if (isPickedWithOthers(itemKey(ref), scope)) return pickedEntries(pickedItems);
    const { verb, note } = fileFacts(item, bookOf(item));
    const own = commonEntries(ref, scope);
    return [
      { label: verb, icon: <EyeIcon size={14} />, onSelect: () => openFile(item) },
      !note && pageEntries(item, onOpenPage),
      !isPanel && own.pick,
      own.rename,
      own.move,
      own.cut,
      downloadEntry(item, onNotify),
      deleteLibraryEntry(item, readOnly, onDeleteLibraryMedia),
    ];
  });
  const getPageEntriesHere = useCallback((note: Note) => getPageEntries(note, 'main'), [getPageEntries]);
  const getFileEntriesHere = useCallback((item: MediaDiagnosticItem) => getFileEntries(item, 'main'), [getFileEntries]);
  const getPlaceEntriesHere = useCallback((entry: ExplorerPlace) => getPlaceEntries(entry, 'main'), [getPlaceEntries]);

  /* ────────────────────────────── Keyboard ───────────────────────────── */

  const onShortcut = useSteady((e: KeyboardEvent) => {
    const at = document.activeElement;
    const inside = at instanceof HTMLElement && Boolean(explorerRef.current?.contains(at));
    if (!inside && at !== document.body) return;
    // One that is still fading out (inert) is closed already, and the keys are for the list again.
    const over = [...document.querySelectorAll('.ctx-menu, [aria-modal="true"]')].some((el) => !el.closest('[inert]'));
    if (at instanceof HTMLInputElement || openId || over) return;
    const key = e.key.toLowerCase();
    const focused = inside ? at.closest<HTMLElement>('[data-item]')?.dataset.item : undefined;
    const around = inside ? at.closest<HTMLElement>('[data-place]')?.dataset.place : undefined;
    const chosen = pickedItems.length > 0 ? pickedItems : refsOf(focused ? [focused] : []);
    const run = (): boolean => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
        if (key === 'a' && movable && !isPanel) setPicked(new Set(listed.map((item) => item.key)));
        else if (key === 'x' && chosen.length > 0) cutItems(chosen);
        else if (key === 'v' && cut.size > 0) paste((place ?? model.placeByKey.get(around ?? ''))?.place ?? null);
        // Even with nothing to undo: what the app would undo then is in a page that is not on screen.
        else if (key === 'z') onUndoMove();
        else return false;
        return true;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
      if (key === 'escape' && (picked.size > 0 || cut.size > 0)) {
        clearPicks();
        setCut(NOTHING);
      } else if (key === 'delete' && !readOnly && chosen.length > 0) deletePicked(chosen);
      else if (key === 'backspace' && upTo) go(upTo);
      else if (key === 'f2' && !focused && pickedItems.length === 1 && canRename(pickedItems[0])) startRename(pickedItems[0]);
      else return false;
      return true;
    };
    if (!run()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  });
  useEffect(() => {
    // Before the shortcuts of the app, which are about the open page.
    window.addEventListener('keydown', onShortcut, true);
    return () => window.removeEventListener('keydown', onShortcut, true);
  }, [onShortcut]);

  /** Up and down go from line to line. */
  const onListKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.target instanceof HTMLInputElement || renderedView !== 'list') return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const names = [...e.currentTarget.querySelectorAll<HTMLElement>('.explorer-group-name, .explorer-row-open, .file-row-open')];
    const line = (el: Element | null) => el?.closest('li, header');
    const at = names.findIndex((name) => line(name) === line(document.activeElement));
    const next = names[at < 0 ? 0 : at + (e.key === 'ArrowDown' ? 1 : -1)];
    if (!next) return;
    e.preventDefault();
    next.focus();
  };

  /* ─────────────────────────────── Drawing ───────────────────────────── */

  const viewable = useMemo(
    () =>
      listed
        .flatMap((item) => (item.kind === 'file' ? [item.item] : []))
        .filter((item) => !item.encrypted && !fileFacts(item, bookOf(item)).note && fileGroupOf(item) !== 'books'),
    [bookOf, listed],
  );
  // One opened from the tree may not be among those listed.
  const openItem = openId ? fileById.get(openId) : undefined;
  const viewed = openItem && !viewable.some((item) => item.id === openItem.id) ? [openItem] : viewable;
  const openIndex = openItem ? viewed.findIndex((item) => item.id === openItem.id) : -1;

  const totalBytes = useMemo(() => (files ?? []).reduce((sum, item) => sum + Math.max(0, item.size || 0), 0), [files]);
  const summary = !files
    ? 'Lendo arquivos…'
    : `${plural(workspaceNotes.length, 'página', 'páginas')} · ${plural(files.length, 'arquivo', 'arquivos')}${totalBytes > 0 ? ` · ${formatFileSize(totalBytes)}` : ''}`;

  const isGrouped = groups.some((group) => group.entry);
  const draftHere = createDraft?.scope === 'main' ? createDraft : null;
  const renamingHere = (kind: ItemRef['kind'], id: string) =>
    renameDraft?.scope === 'main' && renameDraft.kind === kind && renameDraft.id === id;
  const pickState = (key: string) => ({ picked: picked.has(key), picking, cut: cut.has(key) });
  const pickHandlers = { movable, onPick: pick, onStartDrag: startDrag, onEndDrag: endDrag };
  const fileActions = {
    onOpenFile: openFile,
    onStartRename: startRename,
    onFinishRename: finishRename,
    onOpenPage,
    getEntries: getFileEntriesHere,
  };
  const isGrid = renderedView === 'grid';

  const renderItem = (item: ListItem) => {
    if (item.kind === 'place') {
      const ref = item.entry.place as ItemRef;
      const dropKey = `row:${item.key}`;
      return (
        <PlaceItem
          key={item.key}
          look={isGrid ? 'tile' : 'row'}
          entry={item.entry}
          count={counts.get(item.key) ?? 0}
          createdAt={(ref.kind === 'folder' ? model.folderById : model.categoryById).get(ref.id)?.createdAt ?? 0}
          renaming={renamingHere(ref.kind, ref.id)}
          canRename={canRename(ref)}
          isDropTarget={dropTarget === dropKey}
          dropProps={getDropProps(dropKey, item.entry.place)}
          onOpenPlace={openPlace}
          onStartRename={startRename}
          onFinishRename={finishRename}
          getEntries={getPlaceEntriesHere}
          {...pickState(item.key)}
          {...pickHandlers}
        />
      );
    }
    if (item.kind === 'page') {
      const Page = isGrid ? PageTile : PageRow;
      const { note } = item;
      return (
        <Page
          key={item.key}
          note={note}
          title={shownTitle(note, unlockedIds)}
          depth={item.depth}
          where={location === 'pages' ? model.placeByKey.get(placeKey(model.pagePlace.get(note.id) ?? ROOT)) ?? null : null}
          renaming={renamingHere('note', note.id)}
          canRename={canRename({ kind: 'note', id: note.id })}
          onSelectNote={onSelectNote}
          onOpenPlace={openPlace}
          onStartRename={startRename}
          onFinishRename={finishRename}
          getEntries={getPageEntriesHere}
          {...pickState(item.key)}
          {...pickHandlers}
        />
      );
    }
    const File = isGrid ? FileTile : FileRow;
    return (
      <File
        key={item.key}
        item={item.item}
        book={bookOf(item.item)}
        renaming={renamingHere('file', item.item.id)}
        canRename={canRename({ kind: 'file', id: item.item.id })}
        {...fileActions}
        {...pickState(item.key)}
        {...pickHandlers}
      />
    );
  };

  const listClass = isGrid ? 'files-grid' : 'files-list files-explorer-list';
  const draftItem = draftHere && (
    <li className={isGrid ? 'explorer-tile explorer-tile--folder' : 'explorer-row explorer-row--folder'}>
      <span className={isGrid ? 'explorer-tile-look' : 'explorer-glyph explorer-glyph--folder'} aria-hidden="true">
        {draftHere.kind === 'category' ? <LayersIcon size={isGrid ? 36 : 20} /> : <FolderIcon size={isGrid ? 36 : 20} />}
      </span>
      <span className="file-row-main">
        <InlinePlaceDraft
          bare
          kind={draftHere.kind}
          inside={draftHere.parentId !== null}
          onSubmit={submitCreate}
          onCancel={() => setCreateDraft(null)}
        />
      </span>
    </li>
  );

  const empty = (openPicker: () => void) => {
    if (search || activeType) {
      return (
        <EmptyLibrary
          title="Nada com essa busca"
          hint={
            activeType
              ? `Só foram procurados arquivos do tipo ${FILE_GROUP_LABELS[activeType]}.`
              : 'Tente outra parte do nome da página, do arquivo ou da pasta.'
          }
          action="Limpar filtros"
          onAction={() => {
            setQuery('');
            setType(null);
          }}
        />
      );
    }
    if (place || location === 'pages') {
      const isCategory = place?.place.kind === 'category';
      const canAdd = !readOnly && Boolean(onCreateNote);
      return (
        <EmptyLibrary
          art="blank-page"
          title={place ? `${isCategory ? 'Categoria' : 'Pasta'} "${place.name}" vazia` : 'Nenhuma página ainda'}
          hint={
            !place
              ? 'Crie a primeira nota aqui.'
              : isCategory
                ? 'Arraste páginas pra cá ou crie uma nota.'
                : 'Arraste páginas e arquivos pra cá ou crie uma nota.'
          }
          action={canAdd ? 'Criar nota aqui' : undefined}
          onAction={canAdd ? () => createNote(place?.place ?? ROOT) : undefined}
        />
      );
    }
    return (
      <EmptyLibrary
        art="blank-page"
        title="Nenhum arquivo ainda"
        hint="Adicione arquivos direto aqui ou anexe em qualquer página: livros, PDFs, planilhas, slides, áudios, vídeos e código."
        action={readOnly ? undefined : 'Adicionar arquivos'}
        onAction={readOnly ? undefined : openPicker}
      />
    );
  };

  const crumbs = place ? [...place.parents, place.key].map((key) => model.placeByKey.get(key)!) : [];
  const rootDrop = getDropProps('crumb:root', ROOT);
  const hereDrop = place ? getDropProps('here', place.place) : undefined;
  const placeCount = place ? counts.get(place.key) ?? 0 : 0;

  return (
    <LibraryFrame
      title="Arquivos"
      summary={summary}
      className="files-screen-library"
      query={query}
      onQuery={setQuery}
      searchLabel="Buscar por nome ou origem"
      searchHint="Buscar página, arquivo ou pasta"
      view={view}
      views={views}
      onView={(next) => {
        if (next === view) return;
        clearPicks();
        setView(next);
      }}
      viewLabel={MEDIA_SORT_LABELS[sort]}
      viewMenu={() => {
        const order: MenuEntry[] = [
          { kind: 'label', label: 'Ordem' },
          ...SORTS.map((key) => ({
            label: MEDIA_SORT_LABELS[key],
            checked: key === sort,
            onSelect: () => setSort(key),
          })),
        ];
        if (location !== EVERYTHING) return order;
        const anyClosed = closedGroups.keys.size > 0;
        return [
          ...order,
          { kind: 'separator' },
          {
            label: anyClosed ? 'Expandir grupos' : 'Recolher grupos',
            onSelect: () =>
              closedGroups.change((next) => {
                next.clear();
                if (!anyClosed) for (const entry of model.places) next.add(entry.key);
              }),
          },
        ];
      }}
      addLabel="Adicionar arquivos"
      dropHint={
        placeFolderId
          ? `Os arquivos entram direto na pasta "${model.folderById.get(placeFolderId)?.name}".`
          : 'Os arquivos ficam salvos na sua biblioteca; livros vão para a estante.'
      }
      readOnly={readOnly}
      onAddFiles={(added) => onAddFiles(added, placeFolderId)}
      scrollRef={scrollRef}
    >
      {(openPicker) => (
        <>
          <MissingMediaBanner missingIds={missingIds} />

          <div
            ref={explorerRef}
            className={`files-explorer${mobileTreeOpen ? ' is-tree-open' : ''}${treeOpen ? '' : ' is-tree-collapsed'}${picking ? ' is-picking' : ''}`}
          >
            <div className="files-explorer-bar">
              <button
                type="button"
                className={`side-icon-btn files-tree-desktop-toggle${treeOpen ? ' is-active' : ''}`}
                aria-pressed={treeOpen}
                title={treeOpen ? 'Ocultar painel de pastas' : 'Mostrar painel de pastas'}
                aria-label={treeOpen ? 'Ocultar painel de pastas' : 'Mostrar painel de pastas'}
                onClick={() => {
                  if (isNarrowPanel) {
                    setNarrowPanelTreeOpen(!treeOpen);
                    return;
                  }
                  saveDesktopTreeOpen(!treeOpen);
                  setDesktopTreeOpen(!treeOpen);
                }}
              >
                <SidebarIcon size={16} />
              </button>
              <button
                type="button"
                className={`library-ghost-btn files-tree-toggle${mobileTreeOpen ? ' is-active' : ''}`}
                aria-expanded={mobileTreeOpen}
                onClick={() => setMobileTreeOpen((open) => !open)}
              >
                <FolderIcon size={14} />
                <span>Pastas</span>
              </button>

              <div className="files-steps">
                <button
                  type="button"
                  className="side-icon-btn files-step-btn"
                  title="Voltar"
                  aria-label="Voltar para a pasta anterior"
                  disabled={backTo < 0}
                  onClick={() => arrive((history) => ({ ...history, index: backTo }))}
                >
                  <ArrowLeftIcon size={14} />
                </button>
                <button
                  type="button"
                  className="side-icon-btn files-step-btn"
                  title="Avançar"
                  aria-label="Avançar para a próxima pasta"
                  disabled={forwardTo < 0}
                  onClick={() => arrive((history) => ({ ...history, index: forwardTo }))}
                >
                  <ArrowRightIcon size={14} />
                </button>
                <button
                  type="button"
                  className="side-icon-btn files-up-btn"
                  title="Subir um nível"
                  aria-label="Subir um nível"
                  disabled={!upTo}
                  onClick={() => upTo && go(upTo)}
                >
                  <ArrowUpIcon size={14} />
                </button>
              </div>

              <nav className="files-breadcrumbs" aria-label="Caminho atual">
                <button
                  type="button"
                  className={`files-crumb${location === EVERYTHING ? ' is-current' : ''}${dropTarget === 'crumb:root' ? ' is-drop-target' : ''}`}
                  onClick={() => go(EVERYTHING)}
                  {...rootDrop}
                >
                  Arquivos
                </button>
                {!place && location !== EVERYTHING && (
                  <span className="files-crumb-seg">
                    <ChevronRightIcon size={12} className="files-crumb-sep" />
                    <span className="files-crumb is-current">{LISTS[location]}</span>
                  </span>
                )}
                {crumbs.map((crumb) => {
                  const dropKey = `crumb:${crumb.key}`;
                  return (
                    <span key={crumb.key} className="files-crumb-seg">
                      <ChevronRightIcon size={12} className="files-crumb-sep" />
                      <button
                        type="button"
                        className={`files-crumb${crumb === place ? ' is-current' : ''}${dropTarget === dropKey ? ' is-drop-target' : ''}`}
                        onClick={() => go(crumb.key)}
                        {...getDropProps(dropKey, crumb.place)}
                      >
                        {crumb.name}
                      </button>
                    </span>
                  );
                })}
              </nav>

              {!readOnly && (
                <div className="files-explorer-actions">
                  {onCreateFolder && (
                    <button
                      type="button"
                      className="library-ghost-btn"
                      title="Nova pasta"
                      aria-label="Nova pasta"
                      onClick={() => startCreate('folder', placeFolderId)}
                    >
                      <FolderPlusIcon size={14} />
                      <span>Nova pasta</span>
                    </button>
                  )}
                  {onCreateCategory && (
                    <button
                      type="button"
                      className="library-ghost-btn"
                      title="Nova categoria"
                      aria-label="Nova categoria"
                      onClick={() => startCreate('category', placeFolderId)}
                    >
                      <LayersIcon size={14} />
                      <span>Nova categoria</span>
                    </button>
                  )}
                  {onCreateNote && (
                    <button
                      type="button"
                      className="library-ghost-btn"
                      title={place ? `Nova nota em ${place.name}` : 'Nova nota'}
                      aria-label="Nova nota"
                      onClick={() => createNote(place?.place ?? ROOT)}
                    >
                      <FilePlusIcon size={14} />
                      <span>Nova nota</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            <ExplorerTree
              model={model}
              location={location}
              counts={counts}
              pageCount={workspaceNotes.length}
              fileCount={files ? files.length : null}
              filesByFolder={filesByFolder}
              orderPages={orderPages}
              expandedIds={expanded.keys}
              dropTarget={dropTarget}
              renameDraft={renameDraft}
              createDraft={createDraft}
              unlockedIds={unlockedIds}
              movable={movable}
              canCreateFolder={!readOnly && Boolean(onCreateFolder)}
              canRename={canRenameItem}
              onGo={goFromTree}
              onToggle={expanded.toggle}
              onExpandAll={() =>
                expanded.change((next) => {
                  for (const entry of model.places) next.add(entry.key);
                })
              }
              onCollapseAll={() => expanded.change((next) => next.clear())}
              onStartRename={setRenameDraft}
              onFinishRename={finishRename}
              onCreate={setCreateDraft}
              onSubmitCreate={submitCreate}
              onSelectNote={onSelectNote}
              onOpenFile={openFile}
              onStartDrag={startDrag}
              onEndDrag={endDrag}
              getDropProps={getDropProps}
              getPlaceEntries={getPlaceEntries}
              getPageEntries={getPageEntries}
              getFileEntries={getFileEntries}
            />

            <div className="files-explorer-main">
              {files && showsKinds && (
                <div className="files-space">
                  {!isPanel && (
                    <div
                      className="files-space-bar"
                      role="img"
                      aria-label={`Espaço usado: ${scopeKinds
                        .map((kind) => `${FILE_GROUP_LABELS[kind.id]} ${formatFileSize(kind.bytes)}`)
                        .join(', ')}`}
                    >
                      {scopeKinds.map((kind) => (
                        <span
                          key={kind.id}
                          className={activeType && activeType !== kind.id ? 'is-dim' : undefined}
                          style={{ ...fileTint(kind.id), flexGrow: Math.max(kind.bytes, scopeBytes * 0.004) }}
                          title={`${FILE_GROUP_LABELS[kind.id]}: ${formatFileSize(kind.bytes)}`}
                        />
                      ))}
                    </div>
                  )}
                  <div className="media-chips" role="group" aria-label="Filtrar por tipo">
                    <button
                      type="button"
                      className={`media-chip${activeType ? '' : ' is-active'}`}
                      aria-pressed={!activeType}
                      onClick={() => setType(null)}
                    >
                      <span className="media-chip-label">Todos</span>
                      <span className="media-chip-count">{scopeFiles.length}</span>
                    </button>
                    {scopeKinds.map((kind) => (
                      <button
                        key={kind.id}
                        type="button"
                        className={`media-chip${activeType === kind.id ? ' is-active' : ''}`}
                        style={fileTint(kind.id)}
                        aria-pressed={activeType === kind.id}
                        onClick={() => setType(activeType === kind.id ? null : kind.id)}
                      >
                        <span className="media-chip-dot" aria-hidden="true" />
                        <span className="media-chip-label">{FILE_GROUP_LABELS[kind.id]}</span>
                        <span className="media-chip-count">{formatFileSize(kind.bytes)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div
                ref={listRef}
                className={`media-content explorer-scroll${isPanel ? ' is-panel' : ''}${isPending ? ' is-pending' : ''}${dropTarget === 'here' ? ' is-drop-target' : ''}`}
                onKeyDown={onListKeyDown}
                {...hereDrop}
              >
                {error ? (
                  <EmptyLibrary title="Não foi possível ler os arquivos" hint="Feche e abra o pore. para tentar de novo." />
                ) : !files ? null : isPanel ? (
                  <FilesPanel
                    files={flatFiles}
                    bookOf={bookOf}
                    resetKey={resetKey}
                    readOnly={readOnly}
                    renamingId={renameDraft?.scope === 'main' && renameDraft.kind === 'file' ? renameDraft.id : null}
                    canRename={!readOnly && Boolean(onRenameMedia)}
                    cut={cut}
                    onDelete={onDeleteLibraryMedia}
                    onNotify={onNotify}
                    {...fileActions}
                    {...pickHandlers}
                  />
                ) : listed.length === 0 && !isGrouped && !draftHere ? (
                  empty(openPicker)
                ) : search && shownGroups.length === 0 ? (
                  empty(openPicker)
                ) : (
                  <div className={isGrid ? 'files-cards' : 'files-table'}>
                    {!isGrid && <ExplorerColumns sort={sort} onSort={setSort} />}
                    {draftItem && <ul className={listClass}>{draftItem}</ul>}
                    {shownGroups.map((group) => {
                      const list = group.items.length > 0 && <ul className={listClass}>{group.items.map(renderItem)}</ul>;
                      const { entry } = group;
                      if (!entry) return <div key="list">{list}</div>;
                      const dropKey = `group:${entry.key}`;
                      return (
                        <PlaceGroup
                          key={entry.key}
                          entry={entry}
                          count={group.count}
                          open={Boolean(search) || !closedGroups.keys.has(entry.key)}
                          empty={(counts.get(entry.key) ?? 0) === 0}
                          renaming={entry.place.kind !== 'root' && renamingHere(entry.place.kind, entry.place.id)}
                          movable={movable}
                          isDropTarget={dropTarget === dropKey}
                          dropProps={getDropProps(dropKey, entry.place)}
                          onToggle={closedGroups.toggle}
                          onOpenPlace={openPlace}
                          onFinishRename={finishRename}
                          onStartDrag={startDrag}
                          onEndDrag={endDrag}
                          getEntries={getPlaceEntriesHere}
                        >
                          {list}
                        </PlaceGroup>
                      );
                    })}
                    <LoadMoreSentinel remaining={remaining} onMore={showMore} />
                  </div>
                )}
              </div>
            </div>

            <footer className={`explorer-status${picking || cut.size > 0 ? ' is-busy' : ''}`}>
              {picking ? (
                <>
                  <strong role="status">{plural(picked.size, 'selecionado', 'selecionados')}</strong>
                  <button type="button" className="library-ghost-btn" aria-haspopup="menu" onClick={menuButton(() => placeChoices(pickedItems))}>
                    <FolderOpenIcon size={14} />
                    <span>Mover para…</span>
                  </button>
                  <button type="button" className="library-ghost-btn explorer-status-cut" title="Recortar (Ctrl+X)" onClick={() => cutItems(pickedItems)}>
                    Recortar
                  </button>
                  {onDeleteNotes && (
                    <button type="button" className="library-ghost-btn explorer-status-delete" title="Excluir (Delete)" aria-label="Excluir selecionados" onClick={() => deletePicked(pickedItems)}>
                      <TrashIcon size={14} />
                    </button>
                  )}
                  <button type="button" className="side-icon-btn explorer-status-close" title="Limpar seleção (Esc)" aria-label="Limpar seleção" onClick={clearPicks}>
                    <CloseIcon size={14} />
                  </button>
                </>
              ) : cut.size > 0 ? (
                <>
                  <strong role="status">{plural(cut.size, 'recortado', 'recortados')}</strong>
                  {place ? (
                    <button type="button" className="library-ghost-btn" title="Colar (Ctrl+V)" onClick={() => paste(place.place)}>
                      <CheckIcon size={14} />
                      <span>Colar em {place.name}</span>
                    </button>
                  ) : (
                    <span className="explorer-status-hint">Abra o destino e cole</span>
                  )}
                  <button type="button" className="side-icon-btn explorer-status-close" title="Cancelar (Esc)" aria-label="Cancelar recorte" onClick={() => setCut(NOTHING)}>
                    <CloseIcon size={14} />
                  </button>
                </>
              ) : (
                <span>
                  {files && plural(isGrouped && !search ? workspaceNotes.length + files.length : listed.length, 'item', 'itens')}
                  {place && !search && placeCount > listed.length && ` · ${plural(placeCount, 'página ou arquivo', 'páginas e arquivos')} ao todo`}
                  {isPanel && ' · as páginas aparecem em Lista e Grade'}
                </span>
              )}
            </footer>
          </div>

          {openIndex >= 0 && (
            <MediaViewer
              items={viewed}
              index={openIndex}
              onIndex={(i) => setOpenId(viewed[i].id)}
              onClose={() => setOpenId(null)}
              onOpenPage={onOpenPage}
              onDelete={onDeleteLibraryMedia}
              onNotify={onNotify}
            />
          )}
        </>
      )}
    </LibraryFrame>
  );
}
