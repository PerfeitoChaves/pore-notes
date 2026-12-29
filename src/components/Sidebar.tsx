import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type CSSProperties,
} from 'react';
import { useBackLayer } from '../hooks/useBackLayer';
import {
  PAGE_TYPE_LIST,
  getNoteExcerpt,
  getNotePageType,
  getNoteSearchableText,
} from '../lib/pageTypes';
import { getSearchSnippet, splitHighlightParts } from '../lib/search';
import { formatRelativeTime, getFolderDescendantIds } from '../lib/storage';
import type {
  Note,
  PageType,
  SideView,
  WorkspaceCategory,
  WorkspaceFolder,
} from '../types/note';
import { Collapsible } from './Collapsible';
import { EmptyStateArt } from './EmptyStateArt';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  BookOpenIcon,
  CalendarGridIcon,
  CheckIcon,
  CheckSquareIcon,
  ChevronRightIcon,
  CloseIcon,
  CloudIcon,
  DownloadIcon,
  EditIcon,
  FilePlusIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  GraphNetworkIcon,
  HashFeedIcon,
  ImageIcon,
  LayersIcon,
  LockIcon,
  MoreHorizontalIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SparklesIcon,
  TodayIcon,
  TrashIcon,
  UnlockIcon,
  UploadIcon,
  EventsIcon,
  WalletIcon,
} from './Icons';
import { getBookSummaryFromNote, type BookNoteSummary } from '../lib/bookLibrary';
import { BookCover } from './BookCover';
import { useContextMenu, type MenuEntry } from './ContextMenu';
import { NoteIcon } from './NoteIcon';
import { PageTypeIcon } from './PageTypeIcon';
import { animateSwap } from '../lib/motion/runtime';

/** The rail's order of side views, top to bottom. */
const SIDE_VIEW_ORDER: SideView[] = ['pages', 'search', 'books'];

interface SidebarProps {
  open: boolean;
  readOnly?: boolean;
  notes: Note[];
  allNotes: Note[];
  archivedNotes: Note[];
  trashedNotes: Note[];
  folders: WorkspaceFolder[];
  archivedFolders: WorkspaceFolder[];
  categories: WorkspaceCategory[];
  activeNoteId: string | null;
  activeFolderId: string | null;
  myDayOpen: boolean;
  myDayPendingCount: number;
  unlockedProtectedCount: number;
  unlockedIds: Set<string>;
  searchQuery: string;
  selectedTag: string | null;
  allTags: string[];
  createPromptTrigger?: { kind: 'folder' | 'category'; token: number } | null;
  onOpenMyDay: () => void;
  onOpenCalendar: () => void;
  onOpenFinances?: () => void;
  onOpenEvents?: () => void;
  onOpenBooks?: () => void;
  onOpenGallery?: () => void;
  onOpenFiles?: () => void;
  onOpenGraph?: () => void;
  calendarActive: boolean;
  financesActive?: boolean;
  financesPendingCount?: number;
  eventsActive?: boolean;
  eventsPendingCount?: number;
  booksActive?: boolean;
  galleryActive?: boolean;
  filesActive?: boolean;
  graphActive?: boolean;
  onOpenTemplates?: () => void;
  onOpenAppSettings: () => void;
  onLockAll: () => void;
  /** Cloud sync state for the footer indicator; undefined hides it. */
  cloudPhase?: 'off' | 'idle' | 'syncing' | 'error' | 'needs-auth';
  cloudTitle?: string;
  onOpenSync?: () => void;
  onSearchChange: (value: string) => void;
  onSelectTag: (tag: string | null) => void;
  onSelectNote: (id: string) => void;
  onSelectFolder: (id: string) => void;
  onCreateNote: (type?: PageType) => void;
  onOpenCreatePageInFolder: (folderId: string) => void;
  onOpenCreatePageInCategory: (categoryId: string, folderId: string | null) => void;
  onDeleteNote: (id: string) => void;
  onRestoreFromTrash: (id: string) => void;
  onPermanentlyDeleteNote: (id: string) => void;
  onEmptyTrash: () => void;
  onUnarchiveNote: (id: string) => void;
  pageSettingsNoteId?: string | null;
  onOpenPageSettings: (noteId: string, rect: DOMRect) => void;
  onBatchPin: (ids: string[]) => void;
  onBatchExport: (ids: string[]) => void;
  onBatchDelete: (ids: string[]) => void;
  onBatchArchive: (ids: string[]) => void;
  onBatchMove: (ids: string[], folderId: string | null, categoryId: string | null) => void;
  onCreateFolder: (name: string, parentId?: string | null) => void;
  onRenameFolder: (id: string, name: string) => void;
  onOpenFolderIconPicker?: (folderId: string) => void;
  onToggleFolderCollapse: (id: string) => void;
  onMoveFolder: (folderId: string, targetParentId: string | null) => void;
  onDeleteFolder: (id: string) => void;
  onArchiveFolder: (id: string) => void;
  onUnarchiveFolder: (id: string) => void;
  onImportProject?: (targetParentFolderId?: string | null) => void;
  onExportProject?: (folderId: string) => void;
  onCreateCategory: (name: string, folderId?: string | null) => void;
  onRenameCategory: (id: string, name: string) => void;
  onToggleCategoryCollapse: (id: string) => void;
  onMoveCategory: (categoryId: string, targetFolderId: string | null) => void;
  onDeleteCategory: (id: string) => void;
  onMoveNote: (noteId: string, folderId: string | null, categoryId: string | null) => void;
  onCloseMobile: () => void;
  /** Right-click menu for a page, built by the app (same actions everywhere). */
  buildNoteMenu?: (noteId: string) => MenuEntry[];
  /**
   * Desktop with the icon rail: the rail owns search, so the panel drops its
   * own search field, and `sideView` picks what the panel shows.
   */
  railMode?: boolean;
  sideView?: SideView;
  sideViewTitle?: string;
  /** Body for views other than the pages tree. */
  sideViewContent?: ReactNode;
}

interface CreateDraft {
  kind: 'folder' | 'category';
  folderId: string | null;
}

interface RenameDraft {
  kind: 'folder' | 'category';
  id: string;
  value: string;
}

type DragPayload =
  | { type: 'folder'; id: string }
  | { type: 'category'; id: string }
  | { type: 'note'; id: string };

type RowMenuState = {
  kind: 'folder-add' | 'folder-more' | 'cat-more';
  id: string;
  name: string;
  folderId: string | null;
  collapsed: boolean;
  top: number;
  left: number;
} | null;

type RowMenuInput = Omit<NonNullable<RowMenuState>, 'top' | 'left'>;

const WS_DND_MIME = 'application/x-pore-ws';
const LOOSE_COLLAPSED_STORAGE_KEY = 'pore.sidebar.looseCollapsed.v1';

/** How deep a row of the tree is. The stylesheet turns it into the indent, wider on a phone. */
const treeDepth = (depth: number) => ({ '--depth': Math.min(depth, 3) }) as CSSProperties;

export function Sidebar({
  open,
  readOnly = false,
  notes,
  allNotes,
  archivedNotes,
  trashedNotes,
  folders,
  archivedFolders,
  categories,
  activeNoteId,
  activeFolderId,
  myDayOpen,
  myDayPendingCount,
  unlockedProtectedCount,
  unlockedIds,
  searchQuery,
  selectedTag,
  allTags,
  createPromptTrigger,
  onOpenMyDay,
  onOpenCalendar,
  onOpenFinances,
  onOpenEvents,
  onOpenBooks,
  onOpenGallery,
  onOpenFiles,
  onOpenGraph,
  calendarActive,
  financesActive = false,
  financesPendingCount = 0,
  eventsActive = false,
  eventsPendingCount = 0,
  booksActive = false,
  galleryActive = false,
  filesActive = false,
  graphActive = false,
  onOpenTemplates,
  onOpenAppSettings,
  onLockAll,
  cloudPhase,
  cloudTitle,
  onOpenSync,
  onSearchChange,
  onSelectTag,
  onSelectNote,
  onSelectFolder,
  onCreateNote,
  onOpenCreatePageInFolder,
  onOpenCreatePageInCategory,
  onDeleteNote,
  onRestoreFromTrash,
  onPermanentlyDeleteNote,
  onEmptyTrash,
  onUnarchiveNote,
  pageSettingsNoteId = null,
  onOpenPageSettings,
  onBatchPin,
  onBatchExport,
  onBatchDelete,
  onBatchArchive,
  onBatchMove,
  onCreateFolder,
  onRenameFolder,
  onOpenFolderIconPicker,
  onToggleFolderCollapse,
  onMoveFolder,
  onDeleteFolder,
  onArchiveFolder,
  onUnarchiveFolder,
  onImportProject,
  onExportProject,
  onCreateCategory,
  onRenameCategory,
  onToggleCategoryCollapse,
  onMoveCategory,
  onDeleteCategory,
  onMoveNote,
  onCloseMobile,
  buildNoteMenu,
  railMode = false,
  sideView = 'pages',
  sideViewTitle,
  sideViewContent,
}: SidebarProps) {
  const pagesView = !railMode || sideView === 'pages';
  const bookCoverById = useMemo(() => {
    const map = new Map<string, BookNoteSummary>();
    for (const n of allNotes) {
      const info = getBookSummaryFromNote(n, unlockedIds);
      if (info) map.set(n.id, info);
    }
    return map;
  }, [allNotes, unlockedIds]);
  const innerRef = useRef<HTMLDivElement>(null);
  const shownViewRef = useRef({ view: sideView, open });
  // Switching views while the panel is open: the new content slides in from
  // the side of the rail the user moved towards (down the rail → from below).
  useLayoutEffect(() => {
    const shown = shownViewRef.current;
    shownViewRef.current = { view: sideView, open };
    if (!railMode || !open || !shown.open || shown.view === sideView) return;
    const inner = innerRef.current;
    if (!inner) return;
    const direction = SIDE_VIEW_ORDER.indexOf(sideView) > SIDE_VIEW_ORDER.indexOf(shown.view) ? 1 : -1;
    animateSwap(
      Array.from(inner.children).filter(
        (el): el is HTMLElement => el instanceof HTMLElement && !el.classList.contains('sidebar-header'),
      ),
      direction,
    );
  }, [open, railMode, sideView]);
  const ctx = useContextMenu();
  const [collapsedNoteIds, setCollapsedNoteIds] = useState<Set<string>>(() => new Set());
  const [looseCollapsed, setLooseCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(LOOSE_COLLAPSED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [tagsDrawerOpen, setTagsDrawerOpen] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>([]);
  const [newMenu, setNewMenu] = useState<null | 'folders' | 'pages'>(null);
  const [moveMenuOpen, setMoveMenuOpen] = useState(false);
  const [rowMenu, setRowMenu] = useState<RowMenuState>(null);
  // Android's back closes these menus, like Escape, before the drawer.
  useBackLayer(newMenu !== null, () => setNewMenu(null));
  useBackLayer(moveMenuOpen, () => setMoveMenuOpen(false));
  useBackLayer(rowMenu !== null, () => setRowMenu(null));
  const [createDraft, setCreateDraft] = useState<CreateDraft | null>(null);
  const [createName, setCreateName] = useState('');
  const [renameDraft, setRenameDraft] = useState<RenameDraft | null>(null);
  const [dragItem, setDragItem] = useState<DragPayload | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const dragItemRef = useRef<DragPayload | null>(null);
  const lastSelectionAnchorRef = useRef<string | null>(null);
  const newMenuRef = useRef<HTMLDivElement>(null);
  const moveMenuRef = useRef<HTMLDivElement>(null);
  const rowMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(LOOSE_COLLAPSED_STORAGE_KEY, String(looseCollapsed));
    } catch {
      // Ignore storage errors
    }
  }, [looseCollapsed]);

  useEffect(() => {
    if (!createPromptTrigger) return;
    setCreateDraft({ kind: createPromptTrigger.kind, folderId: null });
    setCreateName('');
    setRenameDraft(null);
  }, [createPromptTrigger]);

  useEffect(() => {
    if (!newMenu) return;
    const handleClickOutside = (e: globalThis.MouseEvent) => {
      if (newMenuRef.current && !newMenuRef.current.contains(e.target as Node)) {
        setNewMenu(null);
      }
    };
    const handleEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setNewMenu(null);
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [newMenu]);

  useEffect(() => {
    if (!moveMenuOpen) return;
    const handleClickOutside = (e: globalThis.MouseEvent) => {
      if (moveMenuRef.current && !moveMenuRef.current.contains(e.target as Node)) {
        setMoveMenuOpen(false);
      }
    };
    const handleEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setMoveMenuOpen(false);
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [moveMenuOpen]);

  useEffect(() => {
    if (!rowMenu) return;
    const handleClickOutside = (e: globalThis.MouseEvent) => {
      if (rowMenuRef.current && !rowMenuRef.current.contains(e.target as Node)) {
        setRowMenu(null);
      }
    };
    const handleEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setRowMenu(null);
    };
    const handleResize = () => setRowMenu(null);
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
      window.removeEventListener('resize', handleResize);
    };
  }, [rowMenu]);

  const openRowMenu = (
    e: MouseEvent<HTMLButtonElement>,
    menu: RowMenuInput,
  ) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const isSame =
      rowMenu && rowMenu.kind === menu.kind && rowMenu.id === menu.id;
    if (isSame) {
      setRowMenu(null);
      return;
    }
    const maxOffset = 160;
    const maxTop =
      typeof window !== 'undefined'
        ? Math.max(12, window.innerHeight - maxOffset)
        : rect.bottom + 4;
    const top = Math.min(rect.bottom + 4, maxTop);
    const left = Math.max(10, Math.min(rect.right - 172, 268 - 180));
    setNewMenu(null);
    setMoveMenuOpen(false);
    setRowMenu({ ...menu, top, left } as NonNullable<RowMenuState>);
  };

  const isFiltered = Boolean(searchQuery.trim() || selectedTag);

  const folderMap = useMemo(
    () => new Map(folders.map((f) => [f.id, f])),
    [folders],
  );
  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const treeModel = useMemo(() => {
    const validFolderIds = new Set(folders.map((f) => f.id));
    const validCatIds = new Set(categories.map((c) => c.id));
    const allNoteIds = new Set(allNotes.map((n) => n.id));

    const subfoldersByParent = new Map<string | null, WorkspaceFolder[]>();
    for (const folder of folders) {
      const parentKey =
        folder.parentId && validFolderIds.has(folder.parentId) && folder.parentId !== folder.id
          ? folder.parentId
          : null;
      const list = subfoldersByParent.get(parentKey) ?? [];
      list.push(folder);
      subfoldersByParent.set(parentKey, list);
    }
    for (const [, list] of subfoldersByParent) {
      list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    }

    const categoriesByFolder = new Map<string | null, WorkspaceCategory[]>();
    for (const cat of categories) {
      const folderKey = cat.folderId && validFolderIds.has(cat.folderId) ? cat.folderId : null;
      const list = categoriesByFolder.get(folderKey) ?? [];
      list.push(cat);
      categoriesByFolder.set(folderKey, list);
    }
    for (const [, list] of categoriesByFolder) {
      list.sort((a, b) => a.createdAt - b.createdAt);
    }

    const childrenByNoteId = new Map<string, Note[]>();
    const directNotesByFolder = new Map<string, Note[]>();
    const notesByCategory = new Map<string, Note[]>();
    const rootNotes: Note[] = [];

    for (const note of allNotes) {
      if (note.parentId && allNoteIds.has(note.parentId)) {
        const kids = childrenByNoteId.get(note.parentId) ?? [];
        kids.push(note);
        childrenByNoteId.set(note.parentId, kids);
        continue;
      }

      if (note.categoryId && validCatIds.has(note.categoryId)) {
        const list = notesByCategory.get(note.categoryId) ?? [];
        list.push(note);
        notesByCategory.set(note.categoryId, list);
      } else if (note.folderId && validFolderIds.has(note.folderId)) {
        const list = directNotesByFolder.get(note.folderId) ?? [];
        list.push(note);
        directNotesByFolder.set(note.folderId, list);
      } else {
        rootNotes.push(note);
      }
    }

    const folderCountCache = new Map<string, number>();
    const countFolder = (fid: string, trail = new Set<string>()): number => {
      if (folderCountCache.has(fid)) return folderCountCache.get(fid)!;
      if (trail.has(fid)) return 0;
      const nextTrail = new Set(trail);
      nextTrail.add(fid);
      let total = (directNotesByFolder.get(fid) ?? []).length;
      for (const cat of categoriesByFolder.get(fid) ?? []) {
        total += (notesByCategory.get(cat.id) ?? []).length;
      }
      for (const sub of subfoldersByParent.get(fid) ?? []) {
        total += countFolder(sub.id, nextTrail);
      }
      folderCountCache.set(fid, total);
      return total;
    };
    for (const folder of folders) {
      countFolder(folder.id);
    }

    // Build visible flat note ID list for Shift-click multi-selection
    const visibleNoteIds: string[] = [];
    const collectSubpages = (noteId: string, seen: Set<string>) => {
      if (collapsedNoteIds.has(noteId)) return;
      for (const child of childrenByNoteId.get(noteId) ?? []) {
        if (seen.has(child.id)) continue;
        seen.add(child.id);
        visibleNoteIds.push(child.id);
        collectSubpages(child.id, seen);
      }
    };
    const collectNoteList = (list: Note[], seen: Set<string>) => {
      for (const n of list) {
        if (seen.has(n.id)) continue;
        seen.add(n.id);
        visibleNoteIds.push(n.id);
        collectSubpages(n.id, seen);
      }
    };
    const collectCategory = (cat: WorkspaceCategory, seen: Set<string>) => {
      if (cat.collapsed) return;
      collectNoteList(notesByCategory.get(cat.id) ?? [], seen);
    };
    const collectFolder = (folder: WorkspaceFolder, trail: Set<string>, seen: Set<string>) => {
      if (folder.collapsed || trail.has(folder.id)) return;
      const nextTrail = new Set(trail);
      nextTrail.add(folder.id);
      for (const sub of subfoldersByParent.get(folder.id) ?? []) {
        collectFolder(sub, nextTrail, seen);
      }
      for (const cat of categoriesByFolder.get(folder.id) ?? []) {
        collectCategory(cat, seen);
      }
      collectNoteList(directNotesByFolder.get(folder.id) ?? [], seen);
    };

    if (isFiltered) {
      for (const n of notes) visibleNoteIds.push(n.id);
    } else {
      const seenNotes = new Set<string>();
      for (const f of subfoldersByParent.get(null) ?? []) {
        collectFolder(f, new Set(), seenNotes);
      }
      for (const c of categoriesByFolder.get(null) ?? []) {
        collectCategory(c, seenNotes);
      }
      if (!looseCollapsed) {
        collectNoteList(rootNotes, seenNotes);
      }
    }

    return {
      subfoldersByParent,
      categoriesByFolder,
      childrenByNoteId,
      directNotesByFolder,
      notesByCategory,
      rootNotes,
      folderCountCache,
      visibleNoteIds,
    };
  }, [allNotes, categories, collapsedNoteIds, folders, isFiltered, looseCollapsed, notes]);

  // Flat list of destination folders/categories for the batch Move popover
  const batchMoveTargets = useMemo(() => {
    const items: {
      key: string;
      label: string;
      kind: 'root' | 'folder' | 'category';
      depth: number;
      folderId: string | null;
      categoryId: string | null;
    }[] = [
      {
        key: 'root',
        label: 'Raiz (sem pasta)',
        kind: 'root',
        depth: 0,
        folderId: null,
        categoryId: null,
      },
    ];

    const appendFolder = (folder: WorkspaceFolder, depth: number, visited: Set<string>) => {
      if (visited.has(folder.id)) return;
      visited.add(folder.id);
      items.push({
        key: `folder:${folder.id}`,
        label: folder.name,
        kind: 'folder',
        depth,
        folderId: folder.id,
        categoryId: null,
      });
      for (const cat of treeModel.categoriesByFolder.get(folder.id) ?? []) {
        items.push({
          key: `cat:${cat.id}`,
          label: cat.name,
          kind: 'category',
          depth: depth + 1,
          folderId: folder.id,
          categoryId: cat.id,
        });
      }
      for (const sub of treeModel.subfoldersByParent.get(folder.id) ?? []) {
        appendFolder(sub, depth + 1, visited);
      }
    };

    const visited = new Set<string>();
    for (const rootFolder of treeModel.subfoldersByParent.get(null) ?? []) {
      appendFolder(rootFolder, 0, visited);
    }
    for (const rootCat of treeModel.categoriesByFolder.get(null) ?? []) {
      items.push({
        key: `cat:${rootCat.id}`,
        label: rootCat.name,
        kind: 'category',
        depth: 0,
        folderId: null,
        categoryId: rootCat.id,
      });
    }
    return items;
  }, [treeModel]);

  const toggleNoteCollapse = (e: MouseEvent, id: string) => {
    e.stopPropagation();
    setCollapsedNoteIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleNoteSelection = (id: string, shiftKey = false) => {
    if (shiftKey && lastSelectionAnchorRef.current) {
      const visible = treeModel.visibleNoteIds;
      const aIdx = visible.indexOf(lastSelectionAnchorRef.current);
      const bIdx = visible.indexOf(id);
      if (aIdx !== -1 && bIdx !== -1) {
        const [start, end] = aIdx <= bIdx ? [aIdx, bIdx] : [bIdx, aIdx];
        const range = visible.slice(start, end + 1);
        setSelectedNoteIds((prev) => Array.from(new Set([...prev, ...range])));
        return;
      }
    }

    lastSelectionAnchorRef.current = id;
    setSelectedNoteIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleItemClick = (e: MouseEvent, id: string) => {
    if (!readOnly && (selectionMode || e.ctrlKey || e.metaKey || e.shiftKey)) {
      e.preventDefault();
      if (!selectionMode) setSelectionMode(true);
      toggleNoteSelection(id, e.shiftKey);
      return;
    }
    onSelectNote(id);
  };

  const handleItemKeyDown = (e: KeyboardEvent<HTMLDivElement>, id: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (selectionMode) {
        toggleNoteSelection(id, e.shiftKey);
      } else {
        onSelectNote(id);
      }
    }
  };

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedNoteIds([]);
    setMoveMenuOpen(false);
  };

  const startCreate = (kind: 'folder' | 'category', folderId: string | null) => {
    setCreateDraft({ kind, folderId });
    setCreateName('');
    setRenameDraft(null);
  };

  const handleSubmitCreate = (e: FormEvent) => {
    e.preventDefault();
    const clean = createName.trim();
    if (!clean || !createDraft) {
      setCreateDraft(null);
      setCreateName('');
      return;
    }
    if (createDraft.kind === 'folder') {
      onCreateFolder(clean, createDraft.folderId);
    } else {
      onCreateCategory(clean, createDraft.folderId);
    }
    setCreateDraft(null);
    setCreateName('');
  };

  const handleSubmitRename = (e: FormEvent) => {
    e.preventDefault();
    if (!renameDraft) return;
    const clean = renameDraft.value.trim();
    if (clean) {
      if (renameDraft.kind === 'folder') {
        onRenameFolder(renameDraft.id, clean);
      } else {
        onRenameCategory(renameDraft.id, clean);
      }
    }
    setRenameDraft(null);
  };

  /* ───────────── Drag & Drop ───────────── */

  const startDrag = (e: DragEvent, payload: DragPayload) => {
    e.stopPropagation();
    dragItemRef.current = payload;
    setDragItem(payload);
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData(WS_DND_MIME, JSON.stringify(payload));
      e.dataTransfer.setData('text/plain', `${payload.type}:${payload.id}`);
    } catch {
      // Some environments ignore setData
    }
  };

  const endDrag = () => {
    dragItemRef.current = null;
    setDragItem(null);
    setDropTarget(null);
  };

  const resolvePayload = (e: DragEvent): DragPayload | null => {
    if (dragItemRef.current) return dragItemRef.current;
    try {
      const raw = e.dataTransfer.getData(WS_DND_MIME);
      if (raw) return JSON.parse(raw) as DragPayload;
    } catch {
      // Ignore parse failure
    }
    return dragItem;
  };

  const canDropOnFolder = (payload: DragPayload | null, targetFolderId: string): boolean => {
    if (!payload) return false;
    if (payload.type === 'folder') {
      if (payload.id === targetFolderId) return false;
      const folder = folderMap.get(payload.id);
      if (folder?.parentId === targetFolderId) return false;
      const descendants = new Set(getFolderDescendantIds(folders, payload.id));
      return !descendants.has(targetFolderId);
    }
    if (payload.type === 'category') {
      const cat = categoryMap.get(payload.id);
      return Boolean(cat && cat.folderId !== targetFolderId);
    }
    const note = allNotes.find((n) => n.id === payload.id);
    if (!note) return false;
    return (
      note.folderId !== targetFolderId ||
      note.categoryId !== null ||
      note.parentId !== null
    );
  };

  const handleDropOnFolder = (e: DragEvent, targetFolderId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const payload = resolvePayload(e);
    if (!canDropOnFolder(payload, targetFolderId)) {
      endDrag();
      return;
    }
    if (payload!.type === 'folder') {
      onMoveFolder(payload!.id, targetFolderId);
    } else if (payload!.type === 'category') {
      onMoveCategory(payload!.id, targetFolderId);
    } else {
      onMoveNote(payload!.id, targetFolderId, null);
    }
    endDrag();
  };

  const canDropOnCategory = (payload: DragPayload | null, targetCatId: string): boolean => {
    if (!payload || payload.type !== 'note') return false;
    const note = allNotes.find((n) => n.id === payload.id);
    if (!note) return false;
    return note.categoryId !== targetCatId || note.parentId !== null;
  };

  const handleDropOnCategory = (e: DragEvent, cat: WorkspaceCategory) => {
    e.preventDefault();
    e.stopPropagation();
    const payload = resolvePayload(e);
    if (canDropOnCategory(payload, cat.id)) {
      onMoveNote(payload!.id, cat.folderId ?? null, cat.id);
    }
    endDrag();
  };

  const canDropOnRoot = (payload: DragPayload | null): boolean => {
    if (!payload) return false;
    if (payload.type === 'folder') {
      return Boolean(folderMap.get(payload.id)?.parentId);
    }
    if (payload.type === 'category') {
      return Boolean(categoryMap.get(payload.id)?.folderId);
    }
    const note = allNotes.find((n) => n.id === payload.id);
    return Boolean(note && (note.folderId || note.categoryId || note.parentId));
  };

  const handleDropOnRoot = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const payload = resolvePayload(e);
    if (!canDropOnRoot(payload)) {
      endDrag();
      return;
    }
    if (payload!.type === 'folder') {
      onMoveFolder(payload!.id, null);
    } else if (payload!.type === 'category') {
      onMoveCategory(payload!.id, null);
    } else {
      onMoveNote(payload!.id, null, null);
    }
    endDrag();
  };

  const getNoteLocationLabel = (note: Note): string | null => {
    const cat = note.categoryId ? categoryMap.get(note.categoryId) ?? null : null;
    const folderId = cat ? cat.folderId : note.folderId ?? null;
    const folder = folderId ? folderMap.get(folderId) ?? null : null;
    const parts = [folder?.name, cat?.name].filter(Boolean);
    return parts.length > 0 ? parts.join(' / ') : null;
  };

  const renderInlineCreateForm = (depth: number) => {
    if (!createDraft) return null;
    return (
      <form
        className="ws-inline-form"
        style={treeDepth(depth)}
        onSubmit={handleSubmitCreate}
      >
        <input
          type="text"
          autoFocus
          placeholder={createDraft.kind === 'folder' ? 'Nome da pasta...' : 'Nome da categoria...'}
          value={createName}
          onChange={(e) => setCreateName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setCreateDraft(null);
              setCreateName('');
            }
          }}
          onBlur={() => {
            if (!createName.trim()) {
              setCreateDraft(null);
            }
          }}
        />
      </form>
    );
  };

  const buildBatchMenu = (ids: string[]): MenuEntry[] => [
    { kind: 'label', label: `${ids.length} páginas selecionadas` },
    { label: 'Fixar / desafixar', icon: <PinIcon size={14} />, onSelect: () => onBatchPin(ids) },
    { label: 'Exportar .md', icon: <DownloadIcon size={14} />, onSelect: () => onBatchExport(ids) },
    { label: 'Arquivar', icon: <ArchiveIcon size={14} />, onSelect: () => onBatchArchive(ids) },
    {
      label: 'Mover para a lixeira',
      icon: <TrashIcon size={14} />,
      danger: true,
      onSelect: () => onBatchDelete(ids),
    },
    { kind: 'separator' },
    { label: 'Sair da seleção', onSelect: exitSelectionMode },
  ];

  const buildFolderMenu = (folder: WorkspaceFolder): MenuEntry[] => {
    const collapsed = Boolean(folder.collapsed);
    const expandThen = (fn: () => void) => () => {
      if (collapsed) onToggleFolderCollapse(folder.id);
      fn();
    };
    return [
      { label: 'Abrir projeto', icon: <FolderOpenIcon size={14} />, onSelect: () => onSelectFolder(folder.id) },
      { kind: 'separator' },
      !readOnly && {
        label: 'Nova página…',
        icon: <PlusIcon size={14} />,
        onSelect: () => onOpenCreatePageInFolder(folder.id),
      },
      !readOnly && {
        label: 'Nova subpasta',
        icon: <FolderPlusIcon size={14} />,
        onSelect: expandThen(() => startCreate('folder', folder.id)),
      },
      !readOnly && {
        label: 'Nova categoria',
        icon: <LayersIcon size={14} />,
        onSelect: expandThen(() => startCreate('category', folder.id)),
      },
      !readOnly &&
        onImportProject && {
          label: 'Importar projeto aqui…',
          icon: <UploadIcon size={14} />,
          onSelect: expandThen(() => onImportProject(folder.id)),
        },
      { kind: 'separator' },
      !readOnly && {
        label: 'Renomear',
        icon: <EditIcon size={14} />,
        onSelect: () => setRenameDraft({ kind: 'folder', id: folder.id, value: folder.name }),
      },
      !readOnly &&
        onOpenFolderIconPicker && {
          label: 'Escolher ícone…',
          icon: <SparklesIcon size={14} />,
          onSelect: () => onOpenFolderIconPicker(folder.id),
        },
      onExportProject && {
        label: 'Exportar projeto',
        icon: <DownloadIcon size={14} />,
        onSelect: () => onExportProject(folder.id),
      },
      {
        label: collapsed ? 'Expandir' : 'Recolher',
        onSelect: () => onToggleFolderCollapse(folder.id),
      },
      { kind: 'separator' },
      !readOnly && {
        label: 'Arquivar pasta',
        icon: <ArchiveIcon size={14} />,
        onSelect: () => onArchiveFolder(folder.id),
      },
      !readOnly && {
        label: 'Remover pasta',
        icon: <TrashIcon size={14} />,
        danger: true,
        onSelect: () => onDeleteFolder(folder.id),
      },
    ].filter(Boolean) as MenuEntry[];
  };

  const buildCategoryMenu = (cat: WorkspaceCategory): MenuEntry[] =>
    [
      !readOnly && {
        label: 'Nova página…',
        icon: <PlusIcon size={14} />,
        onSelect: () => onOpenCreatePageInCategory(cat.id, cat.folderId),
      },
      { kind: 'separator' },
      !readOnly && {
        label: 'Renomear',
        icon: <EditIcon size={14} />,
        onSelect: () => setRenameDraft({ kind: 'category', id: cat.id, value: cat.name }),
      },
      {
        label: cat.collapsed ? 'Expandir' : 'Recolher',
        onSelect: () => onToggleCategoryCollapse(cat.id),
      },
      { kind: 'separator' },
      !readOnly && {
        label: 'Remover categoria',
        icon: <TrashIcon size={14} />,
        danger: true,
        onSelect: () => onDeleteCategory(cat.id),
      },
    ].filter(Boolean) as MenuEntry[];

  const renderNoteRow = (
    note: Note,
    depth: number,
    options: {
      treeDensity: boolean;
      showLocationHint?: boolean;
      flat?: boolean;
      shortcut?: boolean;
    },
    seen: Set<string>,
  ): ReactNode => {
    if (seen.has(note.id)) return null;
    seen.add(note.id);

    const children =
      !isFiltered && !options.flat ? treeModel.childrenByNoteId.get(note.id) ?? [] : [];
    const hasChildren = children.length > 0;
    // A pinned row is a shortcut to a page that also sits in the tree: only the
    // tree row is marked, so the panel never shows two current pages.
    const isActive =
      !options.shortcut && note.id === activeNoteId && !activeFolderId && !myDayOpen;
    const isChecked = selectedNoteIds.includes(note.id);
    const isCollapsed = collapsedNoteIds.has(note.id);
    const hasTitle = note.title.trim().length > 0;
    const isProtected = Boolean(note.lock);
    const isLocked = isProtected && !unlockedIds.has(note.id);
    const hideTitle = isLocked && Boolean(note.lock?.hideTitle);
    const pageType = getNotePageType(note);
    const excerpt = isLocked ? 'Conteúdo protegido por senha/PIN' : getNoteExcerpt(note);
    const locLabel = options.showLocationHint ? getNoteLocationLabel(note) : null;
    const rawTitle = hideTitle ? 'Página privada' : hasTitle ? note.title : 'Sem título';
    const trimmedSearch = searchQuery.trim();
    const titleParts =
      isFiltered && trimmedSearch && !hideTitle
        ? splitHighlightParts(rawTitle, trimmedSearch)
        : null;
    const searchSnippet =
      isFiltered && trimmedSearch && !isLocked
        ? getSearchSnippet(getNoteSearchableText(note), trimmedSearch, 36)
        : null;


    return (
      <div key={note.id} className="ws-note-branch">
        <div
          role="button"
          tabIndex={open ? 0 : -1}
          draggable={!selectionMode && !readOnly}
          data-opens={`note:${note.id}`}
          aria-selected={isActive}
          className={`note-item${options.treeDensity ? ' note-item--tree' : ''}${
            isActive ? ' note-item--active' : ''
          }${isChecked ? ' note-item--checked' : ''}${
            depth > 0 && !options.treeDensity ? ' note-item--child' : ''
          }${
            pageSettingsNoteId === note.id ? ' is-menu-open' : ''
          }`}
          style={options.treeDensity ? treeDepth(depth) : { paddingLeft: `${12 + Math.min(depth, 3) * 12}px` }}
          onClick={(e) => handleItemClick(e, note.id)}
          onKeyDown={(e) => handleItemKeyDown(e, note.id)}
          onDragStart={(e) => startDrag(e, { type: 'note', id: note.id })}
          onDragEnd={endDrag}
          onContextMenu={ctx(() =>
            selectionMode && selectedNoteIds.length > 1 && selectedNoteIds.includes(note.id)
              ? buildBatchMenu(selectedNoteIds)
              : buildNoteMenu?.(note.id) ?? [],
          )}
        >
          <div className="note-item-top">
            <div className="note-item-title-row">
              {selectionMode && (
                <span
                  className={`note-batch-check${isChecked ? ' note-batch-check--on' : ''}`}
                  aria-hidden="true"
                >
                  {isChecked && <CheckIcon size={12} />}
                </span>
              )}

              {hasChildren && !isFiltered ? (
                <button
                  type="button"
                  className="note-tree-toggle"
                  onClick={(e) => toggleNoteCollapse(e, note.id)}
                  aria-label={isCollapsed ? 'Expandir subpáginas' : 'Recolher subpáginas'}
                  aria-expanded={!isCollapsed}
                  tabIndex={open ? 0 : -1}
                >
                  <span className={`pore-chevron${!isCollapsed ? ' pore-chevron--open' : ''}`}>
                    <ChevronRightIcon size={12} />
                  </span>
                </button>
              ) : (
                options.treeDensity && <span className="note-tree-toggle" aria-hidden="true" />
              )}

              {note.pinned && (
                <span className="note-item-pin" title="Fixada">
                  <PinIcon size={12} filled />
                </span>
              )}

              {isProtected && (
                <span
                  className="note-item-lock"
                  title={isLocked ? 'Protegida por PIN' : 'Desbloqueada'}
                >
                  {isLocked ? <LockIcon size={12} /> : <UnlockIcon size={12} />}
                </span>
              )}

              {!hideTitle && note.icon ? (
                <span className="note-item-emoji" aria-hidden="true">
                  <NoteIcon value={note.icon} size={14} />
                </span>
              ) : !hideTitle && pageType === 'book' && bookCoverById.get(note.id)?.coverSrc ? (
                <span className="note-item-book-cover" aria-hidden="true">
                  <BookCover
                    src={bookCoverById.get(note.id)!.coverSrc}
                    title={bookCoverById.get(note.id)!.title}
                    size="xs"
                  />
                </span>
              ) : pageType !== 'note' ? (
                <span className="note-item-type-icon" aria-hidden="true">
                  <PageTypeIcon type={pageType} size={options.treeDensity ? 14 : 12} />
                </span>
              ) : options.treeDensity ? (
                <span className="note-item-type-icon" aria-hidden="true">
                  <PageTypeIcon type="note" size={14} />
                </span>
              ) : null}

              <span
                className={`note-item-title${hasTitle || hideTitle ? '' : ' note-item-title--untitled'}`}
              >
                {titleParts
                  ? titleParts.map((part, pIdx) =>
                      part.highlight ? (
                        <mark key={pIdx} className="search-hit">
                          {part.text}
                        </mark>
                      ) : (
                        <span key={pIdx}>{part.text}</span>
                      ),
                    )
                  : rawTitle}
              </span>
            </div>

            <div className="note-item-meta">
              {!options.treeDensity && (
                <span className="note-item-date">{formatRelativeTime(note.updatedAt)}</span>
              )}
              {!readOnly && (
                <div className="note-item-actions">
                  <button
                    type="button"
                    className="note-item-action"
                    data-page-dots-trigger={note.id}
                    title="Opções da página"
                    aria-label={`Opções da página ${rawTitle}`}
                    aria-expanded={pageSettingsNoteId === note.id}
                    tabIndex={open ? 0 : -1}
                    onClick={(e) => {
                      e.stopPropagation();
                      setRowMenu(null);
                      onOpenPageSettings(note.id, e.currentTarget.getBoundingClientRect());
                    }}
                  >
                    <MoreHorizontalIcon size={14} />
                  </button>
                </div>
              )}
            </div>
          </div>

          {!options.treeDensity && isFiltered && (
            <div className="note-item-excerpt">
              {locLabel ? (
                <span className="note-item-loc-path">{locLabel} · </span>
              ) : null}
              {searchSnippet ? (
                <>
                  {searchSnippet.before}
                  <mark className="search-hit">{searchSnippet.match}</mark>
                  {searchSnippet.after}
                </>
              ) : (
                excerpt || 'Nota vazia'
              )}
            </div>
          )}
        </div>

        {hasChildren && !isFiltered && (
          <Collapsible open={!isCollapsed}>
            <div className="ws-subpages">
              {children.map((child) => renderNoteRow(child, depth + 1, options, seen))}
            </div>
          </Collapsible>
        )}
      </div>
    );
  };

  const renderCategory = (
    cat: WorkspaceCategory,
    depth: number,
    seenNotes: Set<string>,
  ) => {
    const catNotes = treeModel.notesByCategory.get(cat.id) ?? [];
    const collapsed = Boolean(cat.collapsed);
    const isRenaming = renameDraft?.kind === 'category' && renameDraft.id === cat.id;
    const isDropHere =
      dropTarget === `category:${cat.id}` && canDropOnCategory(dragItem, cat.id);

    return (
      <div key={cat.id} className="ws-tree-branch">
        <div
          className={`ws-tree-row ws-cat-row${isDropHere ? ' ws-drop-target' : ''}${
            rowMenu?.kind === 'cat-more' && rowMenu.id === cat.id ? ' is-menu-open' : ''
          }`}
          style={treeDepth(depth)}
          onDragOver={(e) => {
            const payload = resolvePayload(e);
            if (!canDropOnCategory(payload, cat.id)) return;
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'move';
            if (dropTarget !== `category:${cat.id}`) {
              setDropTarget(`category:${cat.id}`);
            }
          }}
          onDragLeave={(e) => {
            if (e.currentTarget.contains(e.relatedTarget as Node)) return;
            if (dropTarget === `category:${cat.id}`) setDropTarget(null);
          }}
          onDrop={(e) => handleDropOnCategory(e, cat)}
          onContextMenu={ctx(() => buildCategoryMenu(cat))}
        >
          <button
            type="button"
            className="ws-tree-chevron"
            onClick={() => onToggleCategoryCollapse(cat.id)}
            aria-label={collapsed ? `Expandir categoria ${cat.name}` : `Recolher categoria ${cat.name}`}
            aria-expanded={!collapsed}
            tabIndex={open ? 0 : -1}
          >
            <span className={`pore-chevron${!collapsed ? ' pore-chevron--open' : ''}`}>
              <ChevronRightIcon size={12} />
            </span>
          </button>

          {isRenaming ? (
            <form className="ws-inline-rename" onSubmit={handleSubmitRename}>
              <input
                type="text"
                autoFocus
                value={renameDraft.value}
                onChange={(e) => setRenameDraft({ ...renameDraft, value: e.target.value })}
                onBlur={() => setRenameDraft(null)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setRenameDraft(null);
                }}
              />
            </form>
          ) : (
            <div
              role="button"
              tabIndex={open ? 0 : -1}
              draggable={!selectionMode}
              className="ws-tree-select ws-tree-select--cat"
              onClick={() => onToggleCategoryCollapse(cat.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onToggleCategoryCollapse(cat.id);
                }
              }}
              onDragStart={(e) => startDrag(e, { type: 'category', id: cat.id })}
              onDragEnd={endDrag}
              title={cat.name}
            >
              <span className="ws-tree-icon" aria-hidden="true">
                <LayersIcon size={14} />
              </span>
              <span className="ws-tree-label">{cat.name}</span>
              {catNotes.length > 0 && <span className="ws-tree-count">{catNotes.length}</span>}
            </div>
          )}

          {!isRenaming && (
            <div className="ws-tree-actions">
              <button
                type="button"
                className="ws-tree-act-btn"
                title={`Nova página em ${cat.name}`}
                aria-label={`Nova página em ${cat.name}`}
                tabIndex={open ? 0 : -1}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenCreatePageInCategory(cat.id, cat.folderId);
                }}
              >
                <PlusIcon size={12} />
              </button>
              <button
                type="button"
                className="ws-tree-act-btn"
                title={`Opções da categoria ${cat.name}`}
                aria-label={`Opções da categoria ${cat.name}`}
                aria-expanded={rowMenu?.kind === 'cat-more' && rowMenu.id === cat.id}
                tabIndex={open ? 0 : -1}
                onClick={(e) =>
                  openRowMenu(e, {
                    kind: 'cat-more',
                    id: cat.id,
                    name: cat.name,
                    folderId: cat.folderId,
                    collapsed,
                  })
                }
              >
                <MoreHorizontalIcon size={12} />
              </button>
            </div>
          )}
        </div>

        <Collapsible open={!collapsed}>
          <div className="ws-tree-children">
            {catNotes.length === 0 ? (
              <button
                type="button"
                className="ws-empty-hint"
                style={treeDepth(depth + 1)}
                onClick={() => onOpenCreatePageInCategory(cat.id, cat.folderId)}
                tabIndex={open ? 0 : -1}
              >
                + Adicionar página em {cat.name}
              </button>
            ) : (
              catNotes.map((n) =>
                renderNoteRow(n, depth + 1, { treeDensity: true }, seenNotes),
              )
            )}
          </div>
        </Collapsible>
      </div>
    );
  };

  const renderFolder = (
    folder: WorkspaceFolder,
    depth: number,
    trail: Set<string>,
    seenNotes: Set<string>,
  ): ReactNode => {
    if (trail.has(folder.id)) return null;
    const nextTrail = new Set(trail);
    nextTrail.add(folder.id);

    const collapsed = Boolean(folder.collapsed);
    const isActive = activeFolderId === folder.id;
    const isRenaming = renameDraft?.kind === 'folder' && renameDraft.id === folder.id;
    const isDropHere =
      dropTarget === `folder:${folder.id}` && canDropOnFolder(dragItem, folder.id);
    const count = treeModel.folderCountCache.get(folder.id) ?? 0;

    const childFolders = treeModel.subfoldersByParent.get(folder.id) ?? [];
    const childCats = treeModel.categoriesByFolder.get(folder.id) ?? [];
    const directNotes = treeModel.directNotesByFolder.get(folder.id) ?? [];
    const showDraftHere = createDraft?.folderId === folder.id;
    const isEmpty =
      childFolders.length === 0 &&
      childCats.length === 0 &&
      directNotes.length === 0 &&
      !showDraftHere;


    return (
      <div key={folder.id} className="ws-tree-branch">
        <div
          className={`ws-tree-row ws-folder-row${isActive ? ' is-active' : ''}${
            isDropHere ? ' ws-drop-target' : ''
          }${
            (rowMenu?.kind === 'folder-add' || rowMenu?.kind === 'folder-more') &&
            rowMenu.id === folder.id
              ? ' is-menu-open'
              : ''
          }`}
          style={treeDepth(depth)}
          onDragOver={(e) => {
            const payload = resolvePayload(e);
            if (!canDropOnFolder(payload, folder.id)) return;
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'move';
            if (dropTarget !== `folder:${folder.id}`) {
              setDropTarget(`folder:${folder.id}`);
            }
          }}
          onDragLeave={(e) => {
            if (e.currentTarget.contains(e.relatedTarget as Node)) return;
            if (dropTarget === `folder:${folder.id}`) setDropTarget(null);
          }}
          onDrop={(e) => handleDropOnFolder(e, folder.id)}
          onContextMenu={ctx(() => buildFolderMenu(folder))}
        >
          <button
            type="button"
            className="ws-tree-chevron"
            onClick={() => onToggleFolderCollapse(folder.id)}
            aria-label={collapsed ? `Expandir pasta ${folder.name}` : `Recolher pasta ${folder.name}`}
            aria-expanded={!collapsed}
            tabIndex={open ? 0 : -1}
          >
            <span className={`pore-chevron${!collapsed ? ' pore-chevron--open' : ''}`}>
              <ChevronRightIcon size={12} />
            </span>
          </button>

          {isRenaming ? (
            <form className="ws-inline-rename" onSubmit={handleSubmitRename}>
              <input
                type="text"
                autoFocus
                value={renameDraft.value}
                onChange={(e) => setRenameDraft({ ...renameDraft, value: e.target.value })}
                onBlur={() => setRenameDraft(null)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setRenameDraft(null);
                }}
              />
            </form>
          ) : (
            <div
              role="button"
              tabIndex={open ? 0 : -1}
              draggable={!selectionMode}
              className="ws-tree-select"
              data-opens={`folder:${folder.id}`}
              onClick={() => onSelectFolder(folder.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectFolder(folder.id);
                }
              }}
              onDragStart={(e) => startDrag(e, { type: 'folder', id: folder.id })}
              onDragEnd={endDrag}
              title={`Abrir projeto ${folder.name}`}
            >
              <span className="ws-tree-icon" aria-hidden="true">
                {folder.icon ? (
                  <NoteIcon value={folder.icon} size={14} />
                ) : collapsed ? (
                  <FolderIcon size={14} />
                ) : (
                  <FolderOpenIcon size={14} />
                )}
              </span>
              <span className="ws-tree-label">{folder.name}</span>
              {count > 0 && <span className="ws-tree-count">{count}</span>}
            </div>
          )}

          {!isRenaming && (
            <div className="ws-tree-actions">
              <button
                type="button"
                className="ws-tree-act-btn"
                title={`Adicionar em ${folder.name}`}
                aria-label={`Adicionar em ${folder.name}`}
                aria-expanded={rowMenu?.kind === 'folder-add' && rowMenu.id === folder.id}
                tabIndex={open ? 0 : -1}
                onClick={(e) =>
                  openRowMenu(e, {
                    kind: 'folder-add',
                    id: folder.id,
                    name: folder.name,
                    folderId: folder.parentId,
                    collapsed,
                  })
                }
              >
                <PlusIcon size={12} />
              </button>
              <button
                type="button"
                className="ws-tree-act-btn"
                title={`Opções da pasta ${folder.name}`}
                aria-label={`Opções da pasta ${folder.name}`}
                aria-expanded={rowMenu?.kind === 'folder-more' && rowMenu.id === folder.id}
                tabIndex={open ? 0 : -1}
                onClick={(e) =>
                  openRowMenu(e, {
                    kind: 'folder-more',
                    id: folder.id,
                    name: folder.name,
                    folderId: folder.parentId,
                    collapsed,
                  })
                }
              >
                <MoreHorizontalIcon size={12} />
              </button>
            </div>
          )}
        </div>

        <Collapsible open={!collapsed}>
          <div className="ws-tree-children">
            {showDraftHere && renderInlineCreateForm(depth + 1)}
            {childFolders.map((sub) =>
              renderFolder(sub, depth + 1, nextTrail, seenNotes),
            )}
            {childCats.map((cat) => renderCategory(cat, depth + 1, seenNotes))}
            {directNotes.map((note) =>
              renderNoteRow(note, depth + 1, { treeDensity: true }, seenNotes),
            )}
            {isEmpty && (
              <button
                type="button"
                className="ws-empty-hint"
                style={treeDepth(depth + 1)}
                onClick={() => onOpenCreatePageInFolder(folder.id)}
                tabIndex={open ? 0 : -1}
              >
                Pasta vazia — criar página
              </button>
            )}
          </div>
        </Collapsible>
      </div>
    );
  };

  const renderSectionAdd = (kind: 'folders' | 'pages') => {
    if (readOnly) return null;
    const isOpen = newMenu === kind;
    const label = kind === 'folders' ? 'Nova pasta ou categoria' : 'Nova página';
    return (
      <div className="sidebar-new-wrap" ref={isOpen ? newMenuRef : undefined}>
        <button
          type="button"
          className={`sidebar-section-add${isOpen ? ' is-active' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            setRowMenu(null);
            setNewMenu(isOpen ? null : kind);
          }}
          title={label}
          aria-label={label}
          aria-expanded={isOpen}
          tabIndex={open ? 0 : -1}
        >
          <PlusIcon size={14} />
        </button>
        {isOpen && (
          <div className="sidebar-new-popover" role="menu" aria-label={label}>
            {kind === 'folders' ? (
              <>
                <button
                  type="button"
                  role="menuitem"
                  className="cascade-item"
                  onClick={() => {
                    setNewMenu(null);
                    startCreate('folder', null);
                  }}
                >
                  <FolderPlusIcon size={14} />
                  <span>Nova pasta / projeto</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="cascade-item"
                  onClick={() => {
                    setNewMenu(null);
                    startCreate('category', null);
                  }}
                >
                  <LayersIcon size={14} />
                  <span>Nova categoria</span>
                </button>
                {onImportProject && (
                  <button
                    type="button"
                    role="menuitem"
                    className="cascade-item"
                    onClick={() => {
                      setNewMenu(null);
                      onImportProject();
                    }}
                  >
                    <UploadIcon size={14} />
                    <span>Importar projeto…</span>
                  </button>
                )}
              </>
            ) : (
              <>
                {PAGE_TYPE_LIST.map((meta) => (
                  <button
                    key={meta.type}
                    type="button"
                    role="menuitem"
                    className="cascade-item"
                    title={meta.description}
                    onClick={() => {
                      setNewMenu(null);
                      onCreateNote(meta.type);
                    }}
                  >
                    <PageTypeIcon type={meta.type} size={14} />
                    <span>{meta.label}</span>
                    {meta.type === 'note' && <span className="kbd-hint">Alt+N</span>}
                  </button>
                ))}
                {onOpenTemplates && (
                  <>
                    <div className="cascade-sep" role="separator" />
                    <button
                      type="button"
                      role="menuitem"
                      className="cascade-item"
                      onClick={() => {
                        setNewMenu(null);
                        onOpenTemplates();
                      }}
                    >
                      <SparklesIcon size={14} />
                      <span>A partir de template…</span>
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>
    );
  };

  const rootFolders = treeModel.subfoldersByParent.get(null) ?? [];
  const rootCategories = treeModel.categoriesByFolder.get(null) ?? [];
  const rootNotes = treeModel.rootNotes;
  const pinnedNotes = notes.filter((n) => n.pinned);
  const seenTreeNotes = new Set<string>();
  const seenFilteredNotes = new Set<string>();
  const showRootDropZone = !isFiltered && dragItem && canDropOnRoot(dragItem);

  return (
    <>
      {/* Always present on phones so it can fade with the drawer (and follow a
          drag); CSS hides it on wider screens. */}
      <div
        className={`sidebar-backdrop${open ? ' is-open' : ''}`}
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <aside
        className={`sidebar${open ? '' : ' sidebar--closed'}`}
        aria-label="Notas"
        aria-hidden={!open}
      >
        <div ref={innerRef} className="sidebar-inner">
          <div className="sidebar-header">
            <span className="wordmark">pore.</span>
            <span className="sidebar-panel-title">
              {pagesView ? 'Páginas' : sideViewTitle}
            </span>
            <div className="sidebar-header-actions">
              {railMode && pagesView && !readOnly && (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => onCreateNote()}
                  title="Nova página (Alt+N)"
                  aria-label="Nova página"
                  tabIndex={open ? 0 : -1}
                >
                  <PlusIcon size={16} />
                </button>
              )}
              {pagesView && !readOnly && (
                <button
                  type="button"
                  className={`icon-btn${selectionMode ? ' icon-btn--active' : ''}`}
                  onClick={() => {
                    if (selectionMode) exitSelectionMode();
                    else setSelectionMode(true);
                  }}
                  title="Selecionar notas em grupo"
                  aria-label="Selecionar notas em grupo"
                  tabIndex={open ? 0 : -1}
                >
                  <CheckSquareIcon size={16} />
                </button>
              )}
              <button
                type="button"
                className="icon-btn sidebar-mobile-close-btn"
                onClick={onCloseMobile}
                aria-label="Fechar menu lateral"
                tabIndex={open ? 0 : -1}
              >
                <CloseIcon size={16} />
              </button>
            </div>
          </div>

          {!railMode && (<>
          <div className="sidebar-search-wrap">
            <div className="sidebar-search">
              <span className="sidebar-search-icon">
                <SearchIcon size={14} />
              </span>
              <input
                type="text"
                className="sidebar-search-input"
                placeholder="Buscar notas..."
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                aria-label="Buscar notas"
                tabIndex={open ? 0 : -1}
              />
              {searchQuery && (
                <button
                  type="button"
                  className="sidebar-clear-btn"
                  onClick={() => onSearchChange('')}
                  aria-label="Limpar busca"
                  tabIndex={open ? 0 : -1}
                >
                  <CloseIcon size={12} />
                </button>
              )}
              {allTags.length > 0 && (
                <button
                  type="button"
                  className={`sidebar-clear-btn sidebar-search-tag-btn${
                    tagsDrawerOpen || selectedTag ? ' is-active' : ''
                  }`}
                  onClick={() => setTagsDrawerOpen((prev) => !prev)}
                  title="Filtrar por #tags"
                  aria-label="Filtrar por tags"
                  aria-expanded={tagsDrawerOpen}
                  tabIndex={open ? 0 : -1}
                >
                  <HashFeedIcon size={14} />
                </button>
              )}
            </div>
          </div>

          {allTags.length > 0 && (
            <Collapsible open={tagsDrawerOpen}>
              <div className="sidebar-tags-bar" aria-label="Tags do espaço">
                {allTags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    className={`sidebar-tag-chip${selectedTag === tag ? ' is-active' : ''}`}
                    onClick={() => onSelectTag(selectedTag === tag ? null : tag)}
                    tabIndex={open && tagsDrawerOpen ? 0 : -1}
                  >
                    #{tag}
                  </button>
                ))}
              </div>
            </Collapsible>
          )}

          </>)}

          {pagesView ? (<>
          <nav className="sidebar-nav" aria-label="Atalhos">
            {!readOnly && (
              <button
                type="button"
                className="sidebar-nav-item"
                data-opens="*new"
                onClick={() => onCreateNote('note')}
                title="Criar uma nota em branco (Alt+N)"
                tabIndex={open ? 0 : -1}
              >
                <FilePlusIcon size={14} />
                <span className="sidebar-nav-label">Nova nota</span>
                <span className="kbd-hint">Alt+N</span>
              </button>
            )}
            <button
              type="button"
              className={`sidebar-nav-item${myDayOpen && !booksActive && !galleryActive && !filesActive && !financesActive && !eventsActive ? ' is-active' : ''}`}
              data-opens="screen:myday"
              onClick={onOpenMyDay}
              title="Painel Meu Dia (Alt+H)"
              tabIndex={open ? 0 : -1}
            >
              <TodayIcon size={14} />
              <span className="sidebar-nav-label">Meu Dia</span>
              {myDayPendingCount > 0 && (
                <span className="sidebar-nav-badge">{myDayPendingCount}</span>
              )}
            </button>
            {onOpenFinances && (
              <button
                type="button"
                className={`sidebar-nav-item${financesActive ? ' is-active' : ''}`}
                data-opens="screen:finances"
                onClick={onOpenFinances}
                title="Finanças: assinaturas, contas, orçamento e metas (Alt+F)"
                tabIndex={open ? 0 : -1}
              >
                <WalletIcon size={14} />
                <span className="sidebar-nav-label">Finanças</span>
                {financesPendingCount > 0 && (
                  <span className="sidebar-nav-badge">{financesPendingCount}</span>
                )}
              </button>
            )}
            {onOpenEvents && (
              <button
                type="button"
                className={`sidebar-nav-item${eventsActive ? ' is-active' : ''}`}
                data-opens="screen:events"
                onClick={onOpenEvents}
                title="Eventos: casamento, datas, cronograma, fornecedores e orçamento (Alt+E)"
                tabIndex={open ? 0 : -1}
              >
                <EventsIcon size={14} />
                <span className="sidebar-nav-label">Eventos</span>
                {eventsPendingCount > 0 && (
                  <span className="sidebar-nav-badge">{eventsPendingCount}</span>
                )}
              </button>
            )}
            <button
              type="button"
              className={`sidebar-nav-item${calendarActive ? ' is-active' : ''}`}
              data-opens="*calendar"
              onClick={onOpenCalendar}
              title="Calendário: eventos, tarefas e rotinas (Alt+C)"
              tabIndex={open ? 0 : -1}
            >
              <CalendarGridIcon size={14} />
              <span className="sidebar-nav-label">Calendário</span>
            </button>
            {onOpenBooks && (
              <button
                type="button"
                className={`sidebar-nav-item${booksActive ? ' is-active' : ''}`}
                data-opens="screen:books"
                onClick={onOpenBooks}
                title="Estante de livros e capas"
                tabIndex={open ? 0 : -1}
              >
                <BookOpenIcon size={14} />
                <span className="sidebar-nav-label">Livros</span>
              </button>
            )}
            {onOpenGallery && (
              <button
                type="button"
                className={`sidebar-nav-item${galleryActive ? ' is-active' : ''}`}
                data-opens="screen:gallery"
                onClick={onOpenGallery}
                title="Galeria de imagens"
                tabIndex={open ? 0 : -1}
              >
                <ImageIcon size={14} />
                <span className="sidebar-nav-label">Galeria</span>
              </button>
            )}
            {onOpenFiles && (
              <button
                type="button"
                className={`sidebar-nav-item${filesActive ? ' is-active' : ''}`}
                data-opens="screen:files"
                onClick={onOpenFiles}
                title="Arquivos anexados"
                tabIndex={open ? 0 : -1}
              >
                <FolderIcon size={14} />
                <span className="sidebar-nav-label">Arquivos</span>
              </button>
            )}
            {onOpenGraph && (
              <button
                type="button"
                className={`sidebar-nav-item${graphActive ? ' is-active' : ''}`}
                onClick={onOpenGraph}
                title="Galáxia de notas (Ctrl+Shift+G)"
                tabIndex={open ? 0 : -1}
              >
                <GraphNetworkIcon size={14} />
                <span className="sidebar-nav-label">Galáxia</span>
              </button>
            )}
          </nav>

          {selectedTag && (
            <div className="sidebar-active-tag">
              <span>Filtrando: #{selectedTag}</span>
              <button
                type="button"
                className="sidebar-clear-btn"
                onClick={() => onSelectTag(null)}
                aria-label="Limpar filtro de tag"
                tabIndex={open ? 0 : -1}
              >
                <CloseIcon size={12} />
              </button>
            </div>
          )}

          {selectionMode && (
            <div className="sidebar-batch-bar" ref={moveMenuRef}>
              <span>{selectedNoteIds.length} sel.</span>
              <div className="sidebar-batch-actions">
                <button
                  type="button"
                  disabled={selectedNoteIds.length === 0}
                  onClick={() => setMoveMenuOpen((prev) => !prev)}
                  title="Mover selecionadas para pasta ou categoria"
                  aria-label="Mover selecionadas"
                  aria-expanded={moveMenuOpen}
                >
                  <FolderIcon size={12} />
                </button>

                <button
                  type="button"
                  disabled={selectedNoteIds.length === 0}
                  onClick={() => onBatchPin(selectedNoteIds)}
                  title="Fixar/desafixar selecionadas"
                  aria-label="Fixar selecionadas"
                >
                  <PinIcon size={12} />
                </button>
                <button
                  type="button"
                  disabled={selectedNoteIds.length === 0}
                  onClick={() => onBatchExport(selectedNoteIds)}
                  title="Exportar selecionadas (.md)"
                  aria-label="Exportar selecionadas"
                >
                  <DownloadIcon size={12} />
                </button>
                <button
                  type="button"
                  disabled={selectedNoteIds.length === 0}
                  onClick={() => {
                    onBatchArchive(selectedNoteIds);
                    exitSelectionMode();
                  }}
                  title="Arquivar selecionadas"
                  aria-label="Arquivar selecionadas"
                >
                  <ArchiveIcon size={12} />
                </button>
                <button
                  type="button"
                  disabled={selectedNoteIds.length === 0}
                  onClick={() => {
                    onBatchDelete(selectedNoteIds);
                    exitSelectionMode();
                  }}
                  title="Excluir selecionadas"
                  aria-label="Excluir selecionadas"
                >
                  <TrashIcon size={12} />
                </button>
                <button
                  type="button"
                  onClick={exitSelectionMode}
                  title="Fechar seleção"
                  aria-label="Sair da seleção em grupo"
                >
                  <CloseIcon size={12} />
                </button>
              </div>

              {moveMenuOpen && (
                <div className="sidebar-move-popover" role="menu" aria-label="Mover para">
                  <div className="fmt-popover-title">Mover para…</div>
                  {batchMoveTargets.map((target) => (
                    <button
                      key={target.key}
                      type="button"
                      role="menuitem"
                      className="sidebar-move-option"
                      style={{ paddingLeft: `${10 + target.depth * 12}px` }}
                      onClick={() => {
                        onBatchMove(
                          selectedNoteIds,
                          target.folderId,
                          target.categoryId,
                        );
                        exitSelectionMode();
                      }}
                    >
                      {target.kind === 'folder' && <FolderIcon size={12} />}
                      {target.kind === 'category' && <LayersIcon size={12} />}
                      <span>{target.label}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {showRootDropZone && (
            <div
              className={`ws-root-dropzone${dropTarget === 'root' ? ' ws-drop-target' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dropTarget !== 'root') setDropTarget('root');
              }}
              onDragLeave={(e) => {
                if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                if (dropTarget === 'root') setDropTarget(null);
              }}
              onDrop={handleDropOnRoot}
            >
              Soltar na raiz
            </div>
          )}

          <div
            className="sidebar-list"
            role="listbox"
            aria-label="Lista de notas e pastas"
            onScroll={() => {
              if (rowMenu) setRowMenu(null);
            }}
          >

            {isFiltered ? (
              notes.length === 0 ? (
                <div className="sidebar-empty sidebar-empty--illustrated">
                  <EmptyStateArt kind="search-empty" size={76} />
                  <span>Nenhuma nota encontrada.</span>
                </div>
              ) : (
                notes.map((note) =>
                  renderNoteRow(
                    note,
                    0,
                    { treeDensity: false, showLocationHint: true },
                    seenFilteredNotes,
                  ),
                )
              )
            ) : (
              <>
                {pinnedNotes.length > 0 && (
                  <section className="sidebar-section" aria-label="Fixadas">
                    <div className="sidebar-section-head">
                      <span className="sidebar-section-title">Fixadas</span>
                    </div>
                    {pinnedNotes.map((note) =>
                      renderNoteRow(note, 0, { treeDensity: true, flat: true, shortcut: true }, new Set()),
                    )}
                  </section>
                )}

                <section className="sidebar-section" aria-label="Pastas">
                  <div
                    className="sidebar-section-head"
                    onContextMenu={ctx(() =>
                      readOnly
                        ? []
                        : [
                            {
                              label: 'Nova pasta / projeto',
                              icon: <FolderPlusIcon size={14} />,
                              onSelect: () => startCreate('folder', null),
                            },
                            {
                              label: 'Nova categoria',
                              icon: <LayersIcon size={14} />,
                              onSelect: () => startCreate('category', null),
                            },
                            ...(onImportProject
                              ? [
                                  {
                                    label: 'Importar projeto…',
                                    icon: <UploadIcon size={14} />,
                                    onSelect: () => onImportProject(),
                                  },
                                ]
                              : []),
                          ],
                    )}
                  >
                    <span className="sidebar-section-title">Pastas</span>
                    {renderSectionAdd('folders')}
                  </div>
                  {createDraft && createDraft.folderId === null && renderInlineCreateForm(0)}
                  {rootFolders.map((folder) =>
                    renderFolder(folder, 0, new Set(), seenTreeNotes),
                  )}
                  {rootCategories.map((cat) => renderCategory(cat, 0, seenTreeNotes))}
                  {rootFolders.length === 0 && rootCategories.length === 0 && !createDraft && (
                    <div className="sidebar-section-empty">
                      Pastas agrupam projetos. Use o + para criar.
                    </div>
                  )}
                </section>

                <section
                  className={`sidebar-section${dropTarget === 'root-divider' ? ' ws-drop-target' : ''}`}
                  aria-label="Páginas"
                  onDragOver={(e) => {
                    const payload = resolvePayload(e);
                    if (!canDropOnRoot(payload)) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dropTarget !== 'root-divider') setDropTarget('root-divider');
                  }}
                  onDragLeave={(e) => {
                    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                    if (dropTarget === 'root-divider') setDropTarget(null);
                  }}
                  onDrop={handleDropOnRoot}
                >
                  <div
                    className="sidebar-section-head"
                    onContextMenu={ctx(() => [
                      !readOnly && { kind: 'label', label: 'Criar página' },
                      ...(readOnly
                        ? []
                        : PAGE_TYPE_LIST.map(
                            (meta): MenuEntry => ({
                              label: meta.label,
                              icon: <PageTypeIcon type={meta.type} size={14} />,
                              onSelect: () => onCreateNote(meta.type),
                            }),
                          )),
                      { kind: 'separator' },
                      {
                        label: looseCollapsed ? 'Mostrar páginas' : 'Esconder páginas',
                        onSelect: () => setLooseCollapsed((prev) => !prev),
                      },
                    ])}
                  >
                    <button
                      type="button"
                      className="sidebar-section-title sidebar-section-toggle"
                      aria-expanded={!looseCollapsed}
                      onClick={() => setLooseCollapsed((prev) => !prev)}
                      title={looseCollapsed ? 'Mostrar páginas' : 'Esconder páginas'}
                      tabIndex={open ? 0 : -1}
                    >
                      <span>Páginas</span>
                      <span className={`pore-chevron${!looseCollapsed ? ' pore-chevron--open' : ''}`}>
                        <ChevronRightIcon size={12} />
                      </span>
                    </button>
                    {renderSectionAdd('pages')}
                  </div>
                  <Collapsible open={!looseCollapsed}>
                    <div className="ws-tree-children">
                      {rootNotes.map((note) =>
                        renderNoteRow(note, 0, { treeDensity: true }, seenTreeNotes),
                      )}
                      {rootNotes.length === 0 && (
                        <div className="sidebar-section-empty">
                          Páginas fora de pastas aparecem aqui.
                        </div>
                      )}
                    </div>
                  </Collapsible>
                </section>
              </>
            )}
          </div>

          <div className="sidebar-bottom">
            <Collapsible open={archiveOpen}>
              <div className="sidebar-archive-list" role="list" aria-label="Itens arquivados">
                {archivedFolders.length === 0 && archivedNotes.length === 0 && (
                  <div className="sidebar-section-empty sidebar-section-empty--illustrated">
                    <EmptyStateArt kind="archive-box" size={62} />
                    <span>Nada arquivado.</span>
                  </div>
                )}
                {archivedFolders.map((folder) => (
                  <div
                    key={folder.id}
                    className="sidebar-archive-item"
                    role="listitem"
                    onContextMenu={ctx(() =>
                      readOnly
                        ? []
                        : [
                            {
                              label: 'Restaurar pasta',
                              icon: <ArchiveRestoreIcon size={14} />,
                              onSelect: () => onUnarchiveFolder(folder.id),
                            },
                            {
                              label: 'Remover pasta',
                              icon: <TrashIcon size={14} />,
                              danger: true,
                              onSelect: () => onDeleteFolder(folder.id),
                            },
                          ],
                    )}
                  >
                    <span className="sidebar-archive-item-main">
                      {folder.icon ? (
                        <NoteIcon value={folder.icon} size={14} />
                      ) : (
                        <FolderIcon size={12} />
                      )}
                      <span className="sidebar-archive-item-name">{folder.name}</span>
                    </span>
                    {!readOnly && (
                      <span className="sidebar-archive-item-actions">
                        <button
                          type="button"
                          className="ws-tree-act-btn"
                          title={`Restaurar pasta ${folder.name}`}
                          aria-label={`Restaurar pasta ${folder.name}`}
                          tabIndex={open ? 0 : -1}
                          onClick={() => onUnarchiveFolder(folder.id)}
                        >
                          <ArchiveRestoreIcon size={12} />
                        </button>
                        <button
                          type="button"
                          className="ws-tree-act-btn"
                          title={`Remover pasta ${folder.name}`}
                          aria-label={`Remover pasta ${folder.name}`}
                          tabIndex={open ? 0 : -1}
                          onClick={() => onDeleteFolder(folder.id)}
                        >
                          <TrashIcon size={12} />
                        </button>
                      </span>
                    )}
                  </div>
                ))}
                {archivedNotes.map((note) => {
                  const pType = getNotePageType(note);
                  const isActiveArchived = note.id === activeNoteId && !activeFolderId;
                  const hideTitle = Boolean(note.lock?.hideTitle && !unlockedIds.has(note.id));
                  const titleText = hideTitle ? 'Página privada' : note.title.trim() || 'Sem título';
                  return (
                    <div
                      key={note.id}
                      role="button"
                      tabIndex={open ? 0 : -1}
                      className={`sidebar-archive-item sidebar-archive-item--note${
                        isActiveArchived ? ' is-active' : ''
                      }`}
                      data-opens={`note:${note.id}`}
                      onClick={() => onSelectNote(note.id)}
                      onContextMenu={ctx(() => [
                        { label: 'Abrir', onSelect: () => onSelectNote(note.id) },
                        !readOnly && { kind: 'separator' },
                        !readOnly && {
                          label: 'Desarquivar',
                          icon: <ArchiveRestoreIcon size={14} />,
                          onSelect: () => onUnarchiveNote(note.id),
                        },
                        !readOnly && {
                          label: 'Mover para a lixeira',
                          icon: <TrashIcon size={14} />,
                          danger: true,
                          onSelect: () => onDeleteNote(note.id),
                        },
                      ])}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectNote(note.id);
                        }
                      }}
                    >
                      <span className="sidebar-archive-item-main">
                        {!hideTitle && note.icon ? (
                          <span className="note-item-emoji" aria-hidden="true">
                            <NoteIcon value={note.icon} size={14} />
                          </span>
                        ) : (
                          <PageTypeIcon type={pType} size={12} />
                        )}
                        <span className="sidebar-archive-item-name">{titleText}</span>
                      </span>
                      {!readOnly && (
                        <span className="sidebar-archive-item-actions">
                          <button
                            type="button"
                            className="ws-tree-act-btn"
                            title={`Restaurar ${titleText}`}
                            aria-label={`Restaurar ${titleText}`}
                            tabIndex={open ? 0 : -1}
                            onClick={(e) => {
                              e.stopPropagation();
                              onUnarchiveNote(note.id);
                            }}
                          >
                            <ArchiveRestoreIcon size={12} />
                          </button>
                          <button
                            type="button"
                            className="ws-tree-act-btn"
                            title={`Mover ${titleText} para a lixeira`}
                            aria-label={`Mover ${titleText} para a lixeira`}
                            tabIndex={open ? 0 : -1}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteNote(note.id);
                            }}
                          >
                            <TrashIcon size={12} />
                          </button>
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </Collapsible>
            <Collapsible open={trashOpen}>
              <div className="sidebar-archive-list" role="list" aria-label="Notas na lixeira">
                {trashedNotes.length === 0 && (
                  <div className="sidebar-section-empty sidebar-section-empty--illustrated">
                    <EmptyStateArt kind="clean-trash" size={62} />
                    <span>A lixeira está vazia.</span>
                  </div>
                )}
                {!readOnly && trashedNotes.length > 0 && (
                  <div className="sidebar-trash-head">
                    <span>Retenção de 30 dias</span>
                    <button
                      type="button"
                      className="sidebar-trash-empty-btn"
                      onClick={() => {
                        if (
                          window.confirm(
                            `Esvaziar a lixeira? ${trashedNotes.length} ${
                              trashedNotes.length === 1 ? 'página será excluída' : 'páginas serão excluídas'
                            } permanentemente.`,
                          )
                        ) {
                          onEmptyTrash();
                        }
                      }}
                    >
                      Esvaziar
                    </button>
                  </div>
                )}
                {trashedNotes.map((note) => {
                  const pType = getNotePageType(note);
                  const isActiveTrashed = note.id === activeNoteId && !activeFolderId;
                  const hideTitle = Boolean(note.lock?.hideTitle && !unlockedIds.has(note.id));
                  const titleText = hideTitle ? 'Página privada' : note.title.trim() || 'Sem título';
                  return (
                    <div
                      key={note.id}
                      role="button"
                      tabIndex={open ? 0 : -1}
                      className={`sidebar-archive-item sidebar-archive-item--note${
                        isActiveTrashed ? ' is-active' : ''
                      }`}
                      data-opens={`note:${note.id}`}
                      onClick={() => onSelectNote(note.id)}
                      onContextMenu={ctx(() => [
                        { label: 'Ver conteúdo', onSelect: () => onSelectNote(note.id) },
                        !readOnly && { kind: 'separator' },
                        !readOnly && {
                          label: 'Restaurar',
                          icon: <ArchiveRestoreIcon size={14} />,
                          onSelect: () => onRestoreFromTrash(note.id),
                        },
                        !readOnly && {
                          label: 'Excluir permanentemente…',
                          icon: <TrashIcon size={14} />,
                          danger: true,
                          onSelect: () => {
                            if (window.confirm(`Excluir "${titleText}" permanentemente?`)) {
                              onPermanentlyDeleteNote(note.id);
                            }
                          },
                        },
                      ])}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectNote(note.id);
                        }
                      }}
                    >
                      <span className="sidebar-archive-item-main">
                        {!hideTitle && note.icon ? (
                          <span className="note-item-emoji" aria-hidden="true">
                            <NoteIcon value={note.icon} size={14} />
                          </span>
                        ) : (
                          <PageTypeIcon type={pType} size={12} />
                        )}
                        <span className="sidebar-archive-item-name">{titleText}</span>
                      </span>
                      {!readOnly && (
                        <span className="sidebar-archive-item-actions">
                          <button
                            type="button"
                            className="ws-tree-act-btn"
                            title={`Restaurar ${titleText}`}
                            aria-label={`Restaurar ${titleText}`}
                            tabIndex={open ? 0 : -1}
                            onClick={(e) => {
                              e.stopPropagation();
                              onRestoreFromTrash(note.id);
                            }}
                          >
                            <ArchiveRestoreIcon size={12} />
                          </button>
                          <button
                            type="button"
                            className="ws-tree-act-btn"
                            title={`Excluir permanentemente ${titleText}`}
                            aria-label={`Excluir permanentemente ${titleText}`}
                            tabIndex={open ? 0 : -1}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (window.confirm(`Excluir "${titleText}" permanentemente?`)) {
                                onPermanentlyDeleteNote(note.id);
                              }
                            }}
                          >
                            <TrashIcon size={12} />
                          </button>
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </Collapsible>
            <div className="sidebar-footer-bar">
              <button
                type="button"
                className={`sidebar-footer-btn${archiveOpen ? ' is-active' : ''}`}
                aria-expanded={archiveOpen}
                onClick={() => {
                  setTrashOpen(false);
                  setArchiveOpen((prev) => !prev);
                }}
                title="Páginas e pastas arquivadas"
                tabIndex={open ? 0 : -1}
              >
                <ArchiveIcon size={14} />
                <span>Arquivo</span>
                {archivedFolders.length + archivedNotes.length > 0 && (
                  <span className="sidebar-footer-count">{archivedFolders.length + archivedNotes.length}</span>
                )}
              </button>
              <button
                type="button"
                className={`sidebar-footer-btn${trashOpen ? ' is-active' : ''}`}
                aria-expanded={trashOpen}
                onClick={() => {
                  setArchiveOpen(false);
                  setTrashOpen((prev) => !prev);
                }}
                title="Lixeira (guarda por 30 dias)"
                tabIndex={open ? 0 : -1}
              >
                <TrashIcon size={14} />
                <span>Lixeira</span>
                {trashedNotes.length > 0 && (
                  <span className="sidebar-footer-count">{trashedNotes.length}</span>
                )}
              </button>
              <span className="sidebar-footer-spacer" />
              {unlockedProtectedCount > 0 && (
                <button
                  type="button"
                  className="icon-btn sidebar-footer-railed"
                  onClick={onLockAll}
                  title={`Trancar tudo (${unlockedProtectedCount})`}
                  aria-label={
                    unlockedProtectedCount === 1
                      ? 'Trancar 1 página protegida'
                      : `Trancar todas as ${unlockedProtectedCount} páginas protegidas`
                  }
                  tabIndex={open ? 0 : -1}
                >
                  <LockIcon size={14} />
                </button>
              )}
              {onOpenSync && cloudPhase && cloudPhase !== 'off' && (
                <button
                  type="button"
                  className={`icon-btn sidebar-cloud sidebar-cloud--${cloudPhase} sidebar-footer-railed`}
                  onClick={onOpenSync}
                  title={cloudTitle ?? 'Sincronização'}
                  aria-label={cloudTitle ?? 'Sincronização'}
                  tabIndex={open ? 0 : -1}
                >
                  <CloudIcon size={14} />
                </button>
              )}
              <button
                type="button"
                className="icon-btn sidebar-footer-railed"
                onClick={onOpenAppSettings}
                title="Configurações (Ctrl+,)"
                aria-label="Configurações"
                tabIndex={open ? 0 : -1}
              >
                <SettingsIcon size={14} />
              </button>
            </div>
          </div>
          </>) : (
            <div className="side-view-body">{sideViewContent}</div>
          )}
        </div>
      </aside>

      {rowMenu && (
        <>
          <div
            className="mobile-sheet-backdrop mobile-only-backdrop"
            onClick={() => setRowMenu(null)}
            aria-hidden="true"
          />
          <div
            ref={rowMenuRef}
            className="cascade-menu ws-row-popover"
            style={
              typeof window !== 'undefined' && window.innerWidth <= 767
                ? undefined
                : { top: `${rowMenu.top}px`, left: `${rowMenu.left}px` }
            }
            role="menu"
            aria-label={`Ações de ${rowMenu.name}`}
          >
          {rowMenu.kind === 'folder-add' && (
            <>
              <button
                type="button"
                role="menuitem"
                className="cascade-item"
                onClick={() => {
                  const id = rowMenu.id;
                  setRowMenu(null);
                  onOpenCreatePageInFolder(id);
                }}
              >
                <PlusIcon size={14} />
                <span>Nova página…</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="cascade-item"
                onClick={() => {
                  const id = rowMenu.id;
                  const wasCollapsed = rowMenu.collapsed;
                  setRowMenu(null);
                  if (wasCollapsed) onToggleFolderCollapse(id);
                  startCreate('folder', id);
                }}
              >
                <FolderPlusIcon size={14} />
                <span>Nova subpasta</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="cascade-item"
                onClick={() => {
                  const id = rowMenu.id;
                  const wasCollapsed = rowMenu.collapsed;
                  setRowMenu(null);
                  if (wasCollapsed) onToggleFolderCollapse(id);
                  startCreate('category', id);
                }}
              >
                <LayersIcon size={14} />
                <span>Nova categoria</span>
              </button>
            </>
          )}

          {rowMenu.kind === 'folder-more' && (
            <>
              <button
                type="button"
                role="menuitem"
                className="cascade-item"
                onClick={() => {
                  const { id, name } = rowMenu;
                  setRowMenu(null);
                  setRenameDraft({ kind: 'folder', id, value: name });
                }}
              >
                <EditIcon size={14} />
                <span>Renomear</span>
              </button>
              {!readOnly && onOpenFolderIconPicker && (
                <button
                  type="button"
                  role="menuitem"
                  className="cascade-item"
                  onClick={() => {
                    const id = rowMenu.id;
                    setRowMenu(null);
                    onOpenFolderIconPicker(id);
                  }}
                >
                  <SparklesIcon size={14} />
                  <span>Escolher ícone…</span>
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className="cascade-item"
                onClick={() => {
                  const id = rowMenu.id;
                  setRowMenu(null);
                  onArchiveFolder(id);
                }}
              >
                <ArchiveIcon size={14} />
                <span>Arquivar pasta</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="cascade-item cascade-item--danger"
                onClick={() => {
                  const id = rowMenu.id;
                  setRowMenu(null);
                  onDeleteFolder(id);
                }}
              >
                <TrashIcon size={14} />
                <span>Remover pasta</span>
              </button>
            </>
          )}

          {rowMenu.kind === 'cat-more' && (
            <>
              <button
                type="button"
                role="menuitem"
                className="cascade-item"
                onClick={() => {
                  const { id, name } = rowMenu;
                  setRowMenu(null);
                  setRenameDraft({ kind: 'category', id, value: name });
                }}
              >
                <EditIcon size={14} />
                <span>Renomear</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="cascade-item cascade-item--danger"
                onClick={() => {
                  const id = rowMenu.id;
                  setRowMenu(null);
                  onDeleteCategory(id);
                }}
              >
                <TrashIcon size={14} />
                <span>Remover categoria</span>
              </button>
            </>
          )}
          </div>
        </>
      )}
    </>
  );
}
