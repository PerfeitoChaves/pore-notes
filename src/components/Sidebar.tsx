import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  PAGE_TYPE_LIST,
  getNoteExcerpt,
  getNotePageType,
} from '../lib/pageTypes';
import { formatRelativeTime, getFolderDescendantIds } from '../lib/storage';
import type {
  Note,
  PageType,
  WorkspaceCategory,
  WorkspaceFolder,
} from '../types/note';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CheckIcon,
  CheckSquareIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CloseIcon,
  DownloadIcon,
  EditIcon,
  FilePlusIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  LayersIcon,
  LockIcon,
  MoreHorizontalIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  ShieldIcon,
  SmartphoneIcon,
  SunHorizonIcon,
  TrashIcon,
  UnlockIcon,
  UploadIcon,
} from './Icons';
import { PageTypeIcon } from './PageTypeIcon';
import type { PinModalMode } from './PinModal';

interface SidebarProps {
  open: boolean;
  notes: Note[];
  allNotes: Note[];
  archivedNotes: Note[];
  folders: WorkspaceFolder[];
  archivedFolders: WorkspaceFolder[];
  categories: WorkspaceCategory[];
  activeNoteId: string | null;
  activeFolderId: string | null;
  myDayOpen: boolean;
  myDayPendingCount: number;
  autoLockMinutes: number;
  unlockedProtectedCount: number;
  pwaCanInstall: boolean;
  pwaInstalled: boolean;
  unlockedIds: Set<string>;
  searchQuery: string;
  selectedTag: string | null;
  createPromptTrigger?: { kind: 'folder' | 'category'; token: number } | null;
  onOpenMyDay: () => void;
  onExportBackup: () => void;
  onImportBackup: () => void;
  onChangeAutoLockMinutes: (minutes: number) => void;
  onLockAll: () => void;
  onInstallPwa: () => void;
  onSearchChange: (value: string) => void;
  onSelectTag: (tag: string | null) => void;
  onSelectNote: (id: string) => void;
  onSelectFolder: (id: string) => void;
  onCreateNote: (type?: PageType) => void;
  onOpenCreatePageInFolder: (folderId: string) => void;
  onOpenCreatePageInCategory: (categoryId: string, folderId: string | null) => void;
  onCreateSubpage: (parentId: string) => void;
  onTogglePin: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onArchiveNote: (id: string) => void;
  onUnarchiveNote: (id: string) => void;
  onLockNote: (id: string) => void;
  onOpenPinModalForNote: (id: string, mode: PinModalMode) => void;
  onBatchPin: (ids: string[]) => void;
  onBatchExport: (ids: string[]) => void;
  onBatchDelete: (ids: string[]) => void;
  onBatchArchive: (ids: string[]) => void;
  onBatchMove: (ids: string[], folderId: string | null, categoryId: string | null) => void;
  onCreateFolder: (name: string, parentId?: string | null) => void;
  onRenameFolder: (id: string, name: string) => void;
  onToggleFolderCollapse: (id: string) => void;
  onMoveFolder: (folderId: string, targetParentId: string | null) => void;
  onDeleteFolder: (id: string) => void;
  onArchiveFolder: (id: string) => void;
  onUnarchiveFolder: (id: string) => void;
  onCreateCategory: (name: string, folderId?: string | null) => void;
  onRenameCategory: (id: string, name: string) => void;
  onToggleCategoryCollapse: (id: string) => void;
  onMoveCategory: (categoryId: string, targetFolderId: string | null) => void;
  onDeleteCategory: (id: string) => void;
  onMoveNote: (noteId: string, folderId: string | null, categoryId: string | null) => void;
  onCloseMobile: () => void;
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

type RowMenuState =
  | {
      kind: 'folder-add' | 'folder-more' | 'cat-more';
      id: string;
      name: string;
      folderId: string | null;
      collapsed: boolean;
      top: number;
      left: number;
    }
  | {
      kind: 'note-more';
      id: string;
      name: string;
      pinned: boolean;
      isProtected: boolean;
      isLocked: boolean;
      top: number;
      left: number;
    }
  | null;

type RowMenuInput =
  | Omit<Extract<NonNullable<RowMenuState>, { kind: 'folder-add' | 'folder-more' | 'cat-more' }>, 'top' | 'left'>
  | Omit<Extract<NonNullable<RowMenuState>, { kind: 'note-more' }>, 'top' | 'left'>;

const WS_DND_MIME = 'application/x-pore-ws';
const LOOSE_COLLAPSED_STORAGE_KEY = 'pore.sidebar.looseCollapsed.v1';

export function Sidebar({
  open,
  notes,
  allNotes,
  archivedNotes,
  folders,
  archivedFolders,
  categories,
  activeNoteId,
  activeFolderId,
  myDayOpen,
  myDayPendingCount,
  autoLockMinutes,
  unlockedProtectedCount,
  pwaCanInstall,
  pwaInstalled,
  unlockedIds,
  searchQuery,
  selectedTag,
  createPromptTrigger,
  onOpenMyDay,
  onExportBackup,
  onImportBackup,
  onChangeAutoLockMinutes,
  onLockAll,
  onInstallPwa,
  onSearchChange,
  onSelectTag,
  onSelectNote,
  onSelectFolder,
  onCreateNote,
  onOpenCreatePageInFolder,
  onOpenCreatePageInCategory,
  onCreateSubpage,
  onTogglePin,
  onDeleteNote,
  onArchiveNote,
  onUnarchiveNote,
  onLockNote,
  onOpenPinModalForNote,
  onBatchPin,
  onBatchExport,
  onBatchDelete,
  onBatchArchive,
  onBatchMove,
  onCreateFolder,
  onRenameFolder,
  onToggleFolderCollapse,
  onMoveFolder,
  onDeleteFolder,
  onArchiveFolder,
  onUnarchiveFolder,
  onCreateCategory,
  onRenameCategory,
  onToggleCategoryCollapse,
  onMoveCategory,
  onDeleteCategory,
  onMoveNote,
  onCloseMobile,
}: SidebarProps) {
  const [collapsedNoteIds, setCollapsedNoteIds] = useState<Set<string>>(() => new Set());
  const [looseCollapsed, setLooseCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(LOOSE_COLLAPSED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>([]);
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [moveMenuOpen, setMoveMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rowMenu, setRowMenu] = useState<RowMenuState>(null);
  const [createDraft, setCreateDraft] = useState<CreateDraft | null>(null);
  const [createName, setCreateName] = useState('');
  const [renameDraft, setRenameDraft] = useState<RenameDraft | null>(null);
  const [dragItem, setDragItem] = useState<DragPayload | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const dragItemRef = useRef<DragPayload | null>(null);
  const lastSelectionAnchorRef = useRef<string | null>(null);
  const newMenuRef = useRef<HTMLDivElement>(null);
  const moveMenuRef = useRef<HTMLDivElement>(null);
  const settingsMenuRef = useRef<HTMLDivElement>(null);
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
    if (!newMenuOpen) return;
    const handleClickOutside = (e: globalThis.MouseEvent) => {
      if (newMenuRef.current && !newMenuRef.current.contains(e.target as Node)) {
        setNewMenuOpen(false);
      }
    };
    const handleEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setNewMenuOpen(false);
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [newMenuOpen]);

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
    if (!settingsOpen) return;
    const handleClickOutside = (e: globalThis.MouseEvent) => {
      if (settingsMenuRef.current && !settingsMenuRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    const handleEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [settingsOpen]);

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
    const maxOffset = menu.kind === 'note-more' ? 210 : 160;
    const maxTop =
      typeof window !== 'undefined'
        ? Math.max(12, window.innerHeight - maxOffset)
        : rect.bottom + 4;
    const top = Math.min(rect.bottom + 4, maxTop);
    const left = Math.max(10, Math.min(rect.right - 172, 268 - 180));
    setNewMenuOpen(false);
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
    if (selectionMode || e.ctrlKey || e.metaKey || e.shiftKey) {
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
    const padLeft = 8 + Math.min(depth, 3) * 10;
    return (
      <form
        className="ws-inline-form"
        style={{ paddingLeft: `${padLeft}px` }}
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

  const renderNoteRow = (
    note: Note,
    depth: number,
    options: { treeDensity: boolean; showLocationHint?: boolean },
    seen: Set<string>,
  ): ReactNode => {
    if (seen.has(note.id)) return null;
    seen.add(note.id);

    const children = !isFiltered ? treeModel.childrenByNoteId.get(note.id) ?? [] : [];
    const hasChildren = children.length > 0;
    const isActive = note.id === activeNoteId && !activeFolderId;
    const isChecked = selectedNoteIds.includes(note.id);
    const isCollapsed = collapsedNoteIds.has(note.id);
    const hasTitle = note.title.trim().length > 0;
    const isProtected = Boolean(note.lock);
    const isLocked = isProtected && !unlockedIds.has(note.id);
    const pageType = getNotePageType(note);
    const excerpt = isLocked ? 'Conteúdo protegido por PIN' : getNoteExcerpt(note);
    const locLabel = options.showLocationHint ? getNoteLocationLabel(note) : null;

    const padLeft = options.treeDensity
      ? 8 + Math.min(depth, 3) * 10
      : 12 + Math.min(depth, 3) * 12;

    return (
      <div key={note.id} className="ws-note-branch">
        <div
          role="button"
          tabIndex={open ? 0 : -1}
          draggable={!selectionMode}
          aria-selected={isActive}
          className={`note-item${options.treeDensity ? ' note-item--tree' : ''}${
            isActive ? ' note-item--active' : ''
          }${isChecked ? ' note-item--checked' : ''}${depth > 0 ? ' note-item--child' : ''}${
            rowMenu?.kind === 'note-more' && rowMenu.id === note.id ? ' is-menu-open' : ''
          }`}
          style={{ paddingLeft: `${padLeft}px` }}
          onClick={(e) => handleItemClick(e, note.id)}
          onKeyDown={(e) => handleItemKeyDown(e, note.id)}
          onDragStart={(e) => startDrag(e, { type: 'note', id: note.id })}
          onDragEnd={endDrag}
        >
          <div className="note-item-top">
            <div className="note-item-title-row">
              {selectionMode && (
                <span
                  className={`note-batch-check${isChecked ? ' note-batch-check--on' : ''}`}
                  aria-hidden="true"
                >
                  {isChecked && <CheckIcon size={10} />}
                </span>
              )}

              {hasChildren && !isFiltered && (
                <button
                  type="button"
                  className="note-tree-toggle"
                  onClick={(e) => toggleNoteCollapse(e, note.id)}
                  aria-label={isCollapsed ? 'Expandir subpáginas' : 'Recolher subpáginas'}
                  tabIndex={open ? 0 : -1}
                >
                  {isCollapsed ? <ChevronRightIcon size={11} /> : <ChevronDownIcon size={11} />}
                </button>
              )}

              {note.pinned && (
                <span className="note-item-pin" title="Fixada">
                  <PinIcon size={11} filled />
                </span>
              )}

              {isProtected && (
                <span
                  className="note-item-lock"
                  title={isLocked ? 'Protegida por PIN' : 'Desbloqueada'}
                >
                  {isLocked ? <LockIcon size={11} /> : <UnlockIcon size={11} />}
                </span>
              )}

              {note.icon ? (
                <span className="note-item-emoji" aria-hidden="true">
                  {note.icon}
                </span>
              ) : pageType !== 'note' ? (
                <span className="note-item-type-icon" aria-hidden="true">
                  <PageTypeIcon type={pageType} size={12} />
                </span>
              ) : options.treeDensity ? (
                <span className="note-item-type-icon" aria-hidden="true">
                  <PageTypeIcon type="note" size={12} />
                </span>
              ) : null}

              <span className={`note-item-title${hasTitle ? '' : ' note-item-title--untitled'}`}>
                {hasTitle ? note.title : 'Sem título'}
              </span>
            </div>

            <div className="note-item-meta">
              {!options.treeDensity && (
                <span className="note-item-date">{formatRelativeTime(note.updatedAt)}</span>
              )}
              <div className="note-item-actions">
                <button
                  type="button"
                  className="note-item-action"
                  title="Opções da página"
                  aria-label={`Opções da página ${hasTitle ? note.title : 'Sem título'}`}
                  aria-expanded={rowMenu?.kind === 'note-more' && rowMenu.id === note.id}
                  tabIndex={open ? 0 : -1}
                  onClick={(e) =>
                    openRowMenu(e, {
                      kind: 'note-more',
                      id: note.id,
                      name: hasTitle ? note.title : 'Sem título',
                      pinned: note.pinned,
                      isProtected,
                      isLocked,
                    })
                  }
                >
                  <MoreHorizontalIcon size={13} />
                </button>
              </div>
            </div>
          </div>

          {!options.treeDensity && (
            <div className="note-item-excerpt">
              {locLabel ? (
                <span className="note-item-loc-path">{locLabel} · </span>
              ) : null}
              {excerpt || 'Nota vazia'}
            </div>
          )}
        </div>

        {hasChildren && !isFiltered && !isCollapsed && (
          <div className="ws-subpages">
            {children.map((child) => renderNoteRow(child, depth + 1, options, seen))}
          </div>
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
    const padLeft = 6 + Math.min(depth, 3) * 10;

    return (
      <div key={cat.id} className="ws-tree-branch">
        <div
          className={`ws-tree-row ws-cat-row${isDropHere ? ' ws-drop-target' : ''}${
            rowMenu?.kind === 'cat-more' && rowMenu.id === cat.id ? ' is-menu-open' : ''
          }`}
          style={{ paddingLeft: `${padLeft}px` }}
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
        >
          <button
            type="button"
            className="ws-tree-chevron"
            onClick={() => onToggleCategoryCollapse(cat.id)}
            aria-label={collapsed ? `Expandir categoria ${cat.name}` : `Recolher categoria ${cat.name}`}
            tabIndex={open ? 0 : -1}
          >
            {collapsed ? <ChevronRightIcon size={11} /> : <ChevronDownIcon size={11} />}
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
                <PlusIcon size={11} />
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
                <MoreHorizontalIcon size={11} />
              </button>
            </div>
          )}
        </div>

        {!collapsed && (
          <div className="ws-tree-children">
            {catNotes.length === 0 ? (
              <button
                type="button"
                className="ws-empty-hint"
                style={{ paddingLeft: `${padLeft + 18}px` }}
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
        )}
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

    const padLeft = 6 + Math.min(depth, 3) * 10;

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
          style={{ paddingLeft: `${padLeft}px` }}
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
        >
          <button
            type="button"
            className="ws-tree-chevron"
            onClick={() => onToggleFolderCollapse(folder.id)}
            aria-label={collapsed ? `Expandir pasta ${folder.name}` : `Recolher pasta ${folder.name}`}
            tabIndex={open ? 0 : -1}
          >
            {collapsed ? <ChevronRightIcon size={11} /> : <ChevronDownIcon size={11} />}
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
                {collapsed ? <FolderIcon size={13} /> : <FolderOpenIcon size={13} />}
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
                <PlusIcon size={11} />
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
                <MoreHorizontalIcon size={11} />
              </button>
            </div>
          )}
        </div>

        {!collapsed && (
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
                style={{ paddingLeft: `${padLeft + 18}px` }}
                onClick={() => onOpenCreatePageInFolder(folder.id)}
                tabIndex={open ? 0 : -1}
              >
                Pasta vazia — criar página
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const rootFolders = treeModel.subfoldersByParent.get(null) ?? [];
  const rootCategories = treeModel.categoriesByFolder.get(null) ?? [];
  const rootNotes = treeModel.rootNotes;
  const seenTreeNotes = new Set<string>();
  const seenFilteredNotes = new Set<string>();
  const showRootDropZone = !isFiltered && dragItem && canDropOnRoot(dragItem);

  return (
    <>
      {open && (
        <div
          className="sidebar-backdrop"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}
      <aside
        className={`sidebar${open ? '' : ' sidebar--closed'}`}
        aria-label="Notas"
        aria-hidden={!open}
      >
        <div className="sidebar-inner">
          <div className="sidebar-header">
            <span className="wordmark">pore.</span>
            <div className="sidebar-header-actions">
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
                <CheckSquareIcon size={15} />
              </button>
              <div className="sidebar-new-wrap" ref={newMenuRef}>
                <button
                  type="button"
                  className={`icon-btn${newMenuOpen ? ' icon-btn--active' : ''}`}
                  onClick={() => setNewMenuOpen((prev) => !prev)}
                  title="Nova página (Alt+N para nota livre)"
                  aria-label="Nova página"
                  aria-expanded={newMenuOpen}
                  tabIndex={open ? 0 : -1}
                >
                  <PlusIcon size={16} />
                </button>

                {newMenuOpen && (
                  <div className="sidebar-new-popover" role="menu" aria-label="Criar no espaço">
                    <div className="cascade-section-label">Organizar</div>
                    <button
                      type="button"
                      role="menuitem"
                      className="cascade-item"
                      onClick={() => {
                        setNewMenuOpen(false);
                        startCreate('folder', null);
                      }}
                    >
                      <FolderPlusIcon size={13} />
                      <span>Nova pasta / projeto</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="cascade-item"
                      onClick={() => {
                        setNewMenuOpen(false);
                        startCreate('category', null);
                      }}
                    >
                      <LayersIcon size={13} />
                      <span>Nova categoria</span>
                    </button>

                    <div className="cascade-sep" role="separator" />
                    <div className="cascade-section-label">Nova página</div>
                    {PAGE_TYPE_LIST.map((meta) => (
                      <button
                        key={meta.type}
                        type="button"
                        role="menuitem"
                        className="cascade-item"
                        title={meta.description}
                        onClick={() => {
                          setNewMenuOpen(false);
                          onCreateNote(meta.type);
                        }}
                      >
                        <PageTypeIcon type={meta.type} size={13} />
                        <span>{meta.label}</span>
                        {meta.type === 'note' && <span className="kbd-hint">Alt+N</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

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
            </div>
          </div>

          <button
            type="button"
            className={`sidebar-myday-btn${myDayOpen ? ' is-active' : ''}`}
            onClick={onOpenMyDay}
            title="Painel Meu Dia (Alt+H)"
            tabIndex={open ? 0 : -1}
          >
            <span className="sidebar-myday-left">
              <SunHorizonIcon size={14} />
              <span>Meu Dia</span>
            </span>
            {myDayPendingCount > 0 && (
              <span className="ws-tree-count">{myDayPendingCount}</span>
            )}
          </button>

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
                <CloseIcon size={11} />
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
                      {target.kind === 'folder' && <FolderIcon size={11} />}
                      {target.kind === 'category' && <LayersIcon size={11} />}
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
                <div className="sidebar-empty">Nenhuma nota encontrada.</div>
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
                {createDraft && createDraft.folderId === null && renderInlineCreateForm(0)}

                {rootFolders.length === 0 &&
                rootCategories.length === 0 &&
                rootNotes.length === 0 &&
                !createDraft ? (
                  <div className="sidebar-empty">Sem notas nem pastas ainda.</div>
                ) : (
                  <>
                    {rootFolders.map((folder) =>
                      renderFolder(folder, 0, new Set(), seenTreeNotes),
                    )}
                    {rootCategories.map((cat) =>
                      renderCategory(cat, 0, seenTreeNotes),
                    )}
                    {rootNotes.length > 0 && (
                      <div
                        role="button"
                        tabIndex={open ? 0 : -1}
                        aria-expanded={!looseCollapsed}
                        aria-label={
                          looseCollapsed
                            ? 'Expandir páginas avulsas'
                            : 'Minimizar páginas avulsas'
                        }
                        className={`ws-section-divider${
                          dropTarget === 'root-divider' ? ' ws-drop-target' : ''
                        }`}
                        onClick={() => setLooseCollapsed((prev) => !prev)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setLooseCollapsed((prev) => !prev);
                          }
                        }}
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
                        <span>Páginas avulsas</span>
                        <span className="ws-section-divider-right">
                          <span className="ws-tree-count">{rootNotes.length}</span>
                          {looseCollapsed ? (
                            <ChevronRightIcon size={12} />
                          ) : (
                            <ChevronDownIcon size={12} />
                          )}
                        </span>
                      </div>
                    )}
                    {!looseCollapsed &&
                      rootNotes.map((note) =>
                        renderNoteRow(
                          note,
                          0,
                          { treeDensity: false, showLocationHint: false },
                          seenTreeNotes,
                        ),
                      )}
                  </>
                )}
              </>
            )}
          </div>

          {(archivedFolders.length > 0 || archivedNotes.length > 0) && (
            <div className="sidebar-archive-footer">
              <button
                type="button"
                className="sidebar-archive-toggle"
                aria-expanded={archiveOpen}
                onClick={() => setArchiveOpen((prev) => !prev)}
                tabIndex={open ? 0 : -1}
              >
                <span className="sidebar-archive-toggle-left">
                  <ArchiveIcon size={13} />
                  <span>Arquivados</span>
                  <span className="ws-tree-count">
                    {archivedFolders.length + archivedNotes.length}
                  </span>
                </span>
                {archiveOpen ? (
                  <ChevronDownIcon size={12} />
                ) : (
                  <ChevronRightIcon size={12} />
                )}
              </button>

              {archiveOpen && (
                <div className="sidebar-archive-list" role="list" aria-label="Itens arquivados">
                  {archivedFolders.map((folder) => (
                    <div key={folder.id} className="sidebar-archive-item" role="listitem">
                      <span className="sidebar-archive-item-main">
                        <FolderIcon size={12} />
                        <span className="sidebar-archive-item-name">{folder.name}</span>
                      </span>
                      <span className="sidebar-archive-item-actions">
                        <button
                          type="button"
                          className="ws-tree-act-btn"
                          title={`Restaurar pasta ${folder.name}`}
                          aria-label={`Restaurar pasta ${folder.name}`}
                          tabIndex={open ? 0 : -1}
                          onClick={() => onUnarchiveFolder(folder.id)}
                        >
                          <ArchiveRestoreIcon size={11} />
                        </button>
                        <button
                          type="button"
                          className="ws-tree-act-btn"
                          title={`Remover pasta ${folder.name}`}
                          aria-label={`Remover pasta ${folder.name}`}
                          tabIndex={open ? 0 : -1}
                          onClick={() => onDeleteFolder(folder.id)}
                        >
                          <TrashIcon size={11} />
                        </button>
                      </span>
                    </div>
                  ))}
                  {archivedNotes.map((note) => {
                    const pType = getNotePageType(note);
                    const isActiveArchived = note.id === activeNoteId && !activeFolderId;
                    const titleText = note.title.trim() || 'Sem título';
                    return (
                      <div
                        key={note.id}
                        role="button"
                        tabIndex={open ? 0 : -1}
                        className={`sidebar-archive-item sidebar-archive-item--note${
                          isActiveArchived ? ' is-active' : ''
                        }`}
                        onClick={() => onSelectNote(note.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectNote(note.id);
                          }
                        }}
                      >
                        <span className="sidebar-archive-item-main">
                          {note.icon ? (
                            <span className="note-item-emoji" aria-hidden="true">
                              {note.icon}
                            </span>
                          ) : (
                            <PageTypeIcon type={pType} size={12} />
                          )}
                          <span className="sidebar-archive-item-name">{titleText}</span>
                        </span>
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
                            <ArchiveRestoreIcon size={11} />
                          </button>
                          <button
                            type="button"
                            className="ws-tree-act-btn"
                            title={`Excluir permanentemente ${titleText}`}
                            aria-label={`Excluir permanentemente ${titleText}`}
                            tabIndex={open ? 0 : -1}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteNote(note.id);
                            }}
                          >
                            <TrashIcon size={11} />
                          </button>
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="sidebar-utility-footer" ref={settingsMenuRef}>
            {settingsOpen && (
              <div
                className="cascade-menu sidebar-settings-popover"
                role="menu"
                aria-label="Opções do espaço"
              >
                <div className="cascade-section-label">Backup do espaço</div>
                <button
                  type="button"
                  role="menuitem"
                  className="cascade-item"
                  onClick={() => {
                    setSettingsOpen(false);
                    onExportBackup();
                  }}
                >
                  <DownloadIcon size={13} />
                  <span>Exportar backup (.json)</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="cascade-item"
                  onClick={() => {
                    setSettingsOpen(false);
                    onImportBackup();
                  }}
                >
                  <UploadIcon size={13} />
                  <span>Importar backup (.json)</span>
                </button>

                <div className="cascade-sep" role="separator" />
                <div className="cascade-section-label">Trava automática (PIN)</div>
                <div className="sidebar-autolock-pills" role="group" aria-label="Tempo para trava automática">
                  {[
                    { value: 0, label: 'Off' },
                    { value: 5, label: '5m' },
                    { value: 15, label: '15m' },
                    { value: 30, label: '30m' },
                  ].map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`sidebar-autolock-btn${
                        autoLockMinutes === opt.value ? ' is-active' : ''
                      }`}
                      onClick={() => onChangeAutoLockMinutes(opt.value)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {unlockedProtectedCount > 0 && (
                  <button
                    type="button"
                    role="menuitem"
                    className="cascade-item"
                    onClick={() => {
                      setSettingsOpen(false);
                      onLockAll();
                    }}
                  >
                    <ShieldIcon size={13} />
                    <span>Trancar tudo ({unlockedProtectedCount})</span>
                  </button>
                )}

                <div className="cascade-sep" role="separator" />
                {pwaCanInstall ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="cascade-item"
                    onClick={() => {
                      setSettingsOpen(false);
                      onInstallPwa();
                    }}
                  >
                    <SmartphoneIcon size={13} />
                    <span>Instalar pore. como app</span>
                  </button>
                ) : (
                  <div className="sidebar-pwa-status">
                    <SmartphoneIcon size={12} />
                    <span>{pwaInstalled ? 'App instalado' : 'PWA pronto para offline'}</span>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              className={`sidebar-utility-btn${settingsOpen ? ' is-active' : ''}`}
              aria-expanded={settingsOpen}
              aria-haspopup="menu"
              onClick={() => setSettingsOpen((prev) => !prev)}
              tabIndex={open ? 0 : -1}
            >
              <SettingsIcon size={13} />
              <span>Espaço &amp; backup</span>
            </button>
          </div>
        </div>
      </aside>

      {rowMenu && (
        <div
          ref={rowMenuRef}
          className="cascade-menu ws-row-popover"
          style={{ top: `${rowMenu.top}px`, left: `${rowMenu.left}px` }}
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
                <PlusIcon size={13} />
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
                <FolderPlusIcon size={13} />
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
                <LayersIcon size={13} />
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
                <EditIcon size={12} />
                <span>Renomear</span>
              </button>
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
                <ArchiveIcon size={12} />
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
                <TrashIcon size={12} />
                <span>Remover pasta</span>
              </button>
            </>
          )}

          {rowMenu.kind === 'note-more' && (
            <>
              <button
                type="button"
                role="menuitem"
                className="cascade-item"
                onClick={() => {
                  const id = rowMenu.id;
                  setRowMenu(null);
                  onCreateSubpage(id);
                }}
              >
                <FilePlusIcon size={12} />
                <span>Criar subpágina</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="cascade-item"
                onClick={() => {
                  const id = rowMenu.id;
                  setRowMenu(null);
                  onTogglePin(id);
                }}
              >
                <PinIcon size={12} filled={rowMenu.pinned} />
                <span>{rowMenu.pinned ? 'Desafixar' : 'Fixar'}</span>
              </button>
              {(!rowMenu.isProtected || !rowMenu.isLocked) && (
                <button
                  type="button"
                  role="menuitem"
                  className="cascade-item"
                  onClick={() => {
                    const { id, isProtected } = rowMenu;
                    setRowMenu(null);
                    if (isProtected) onLockNote(id);
                    else onOpenPinModalForNote(id, 'set');
                  }}
                >
                  <LockIcon size={12} />
                  <span>{rowMenu.isProtected ? 'Bloquear agora' : 'Proteger com PIN'}</span>
                </button>
              )}
              <div className="cascade-sep" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="cascade-item"
                onClick={() => {
                  const id = rowMenu.id;
                  setRowMenu(null);
                  onArchiveNote(id);
                }}
              >
                <ArchiveIcon size={12} />
                <span>Arquivar</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="cascade-item cascade-item--danger"
                onClick={() => {
                  const id = rowMenu.id;
                  setRowMenu(null);
                  onDeleteNote(id);
                }}
              >
                <TrashIcon size={12} />
                <span>Excluir</span>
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
                <EditIcon size={12} />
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
                <TrashIcon size={12} />
                <span>Remover categoria</span>
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
}
