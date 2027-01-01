import '../styles/media-library.css';
import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { useMediaUrl } from '../hooks/useMediaUrl';
import { useWorkspaceMedia } from '../hooks/useWorkspaceMedia';
import { getBookSummaryFromNote, type BookNoteSummary } from '../lib/bookLibrary';
import { extensionOf } from '../lib/fileKinds';
import { useFilePeek } from '../lib/filePeek';
import type { MediaDiagnosticItem } from '../lib/mediaDiagnostics';
import { parseMediaLibraryManifest, resolveLibraryFolder } from '../lib/mediaLibrary';
import { downloadMediaSrc, formatFileSize } from '../lib/mediaStore';
import { watchNear } from '../lib/onDemand';
import { getNotePageType } from '../lib/pageTypes';
import { plural } from '../lib/plural';
import { matchesSearch } from '../lib/search';
import {
  FILE_GROUP_LABELS,
  FILE_GROUP_ORDER,
  MEDIA_SORT_LABELS,
  fileBadgeOf,
  fileGroupOf,
  filterMedia,
  listWorkspaceFiles,
  mediaDayLabel,
  sortMedia,
  type FileGroupId,
  type MediaSort,
} from '../lib/sidePanel';
import { getFolderDescendantIds, getFolderPath } from '../lib/storage';
import type { Note, WorkspaceFolder } from '../types/note';
import { BookCover } from './BookCover';
import { useContextMenu, useMenuButton, type MenuEntry } from './ContextMenu';
import { FileGlyph, fileTint } from './FileGlyph';
import { FilePeekView } from './FilePeekView';
import { FileContent, storedFile } from './FilePreview';
import {
  ArrowUpIcon,
  ArrowUpRightIcon,
  BookOpenIcon,
  ChevronRightIcon,
  DownloadIcon,
  EditIcon,
  EyeIcon,
  FilePlusIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  ListPreviewIcon,
  LockIcon,
  MaximizeIcon,
  MoreHorizontalIcon,
  PlayIcon,
  PlusIcon,
  QuadrantIcon,
  RowsIcon,
  SidebarIcon,
  TrashIcon,
} from './Icons';
import {
  EmptyLibrary,
  LibraryFrame,
  MediaColumns,
  MissingMediaBanner,
  SORTS,
  deleteLibraryEntry,
  downloadEntry,
  pageEntries,
  useKept,
  type LibraryScreenProps,
} from './MediaLibraryParts';
import { MediaViewer } from './MediaViewer';
import { NoteIcon } from './NoteIcon';
import { PageTypeIcon } from './PageTypeIcon';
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
const EXPLORER_DND_MIME = 'application/x-pore-explorer';
const EXPANDED_STORAGE_KEY = 'pore.files.treeExpanded.v1';
const TREE_OPEN_STORAGE_KEY = 'pore.files.treeOpen.v1';
const TREE_LEAF_LIMIT = 20;
const LIST_BATCH = 48;
const MAX_TREE_DEPTH = 5;

type ExplorerLocation =
  | { kind: 'all' }
  | { kind: 'notes' }
  | { kind: 'root' }
  | { kind: 'folder'; id: string };

type DragItem =
  | { kind: 'folder'; id: string }
  | { kind: 'note'; id: string }
  | { kind: 'file'; id: string };

type RenameDraft = {
  kind: 'folder' | 'note' | 'file';
  id: string;
  scope: 'tree' | 'main';
};

type CreateFolderDraft = {
  parentId: string | null;
  scope: 'tree' | 'main';
};

export interface FilesScreenProps extends Omit<LibraryScreenProps, 'onAddFiles'> {
  workspaceNotes?: Note[];
  folders?: WorkspaceFolder[];
  libraryContent?: string;
  onAddFiles: (files: File[], targetFolderId?: string | null) => void;
  onMoveMediaToFolder?: (mediaId: string, folderId: string | null) => void;
  onRenameMedia?: (item: MediaDiagnosticItem, nextName: string) => void | Promise<void>;
  onCreateFolder?: (name: string, parentId: string | null) => void;
  onRenameFolder?: (id: string, name: string) => void;
  onMoveFolder?: (folderId: string, targetParentId: string | null) => void;
  onDeleteFolder?: (id: string) => void;
  onCreateNoteInFolder?: (folderId: string | null) => Note | null | void;
  onRenameNote?: (noteId: string, title: string) => void;
  onMoveNote?: (noteId: string, folderId: string | null) => void;
  onDeleteNote?: (noteId: string) => void;
}

interface DropEventHandlers {
  onDragOver: (e: DragEvent<HTMLElement>) => void;
  onDragLeave: (e: DragEvent<HTMLElement>) => void;
  onDrop: (e: DragEvent<HTMLElement>) => void;
}

interface FileFactsInput {
  item: MediaDiagnosticItem;
  book: BookNoteSummary | null;
  readOnly: boolean;
  onStartRename?: () => void;
  onOpen: () => void;
  onSelectNote: (id: string) => void;
  onOpenPage: LibraryScreenProps['onOpenPage'];
  onDelete?: LibraryScreenProps['onDeleteLibraryMedia'];
  getMoveSubmenu?: () => MenuEntry | null;
  onNotify?: (msg: string) => void;
}

interface FileItemProps {
  item: MediaDiagnosticItem;
  book: BookNoteSummary | null;
  readOnly: boolean;
  renaming: boolean;
  canRename: boolean;
  canDrag: boolean;
  onOpenFile: (id: string) => void;
  onStartRenameFile: (id: string) => void;
  onFinishRenameFile: (item: MediaDiagnosticItem, nextName: string | null) => void;
  onSelectNote: (id: string) => void;
  onOpenPage: LibraryScreenProps['onOpenPage'];
  onDelete?: LibraryScreenProps['onDeleteLibraryMedia'];
  getMoveSubmenu?: (item: DragItem) => MenuEntry | null;
  onStartDrag?: (item: DragItem, e: DragEvent<HTMLElement>) => void;
  onNotify?: (msg: string) => void;
}

/** Reads and parses internal explorer drag payloads. */
function readDragItem(e: DragEvent): DragItem | null {
  try {
    const raw = e.dataTransfer.getData(EXPLORER_DND_MIME);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DragItem>;
    if ((parsed.kind === 'folder' || parsed.kind === 'note' || parsed.kind === 'file') && typeof parsed.id === 'string') {
      return { kind: parsed.kind, id: parsed.id };
    }
  } catch {
    // Ignore invalid drag data
  }
  return null;
}

function hasExplorerDrag(e: DragEvent): boolean {
  return Array.from(e.dataTransfer?.types ?? []).includes(EXPLORER_DND_MIME);
}

/** The title a note goes by here. A hidden one is not shown, searched or put in order by. */
function shownTitle(note: Note, unlockedIds: Set<string>): string {
  if (note.lock?.hideTitle && !unlockedIds.has(note.id)) return 'Página privada';
  return note.title.trim() || 'Sem título';
}

/** Inline input for renaming folders, notes, or files (preserves file extensions). */
function InlineRenameInput({
  initialValue,
  preserveExtension,
  label,
  onCommit,
}: {
  initialValue: string;
  preserveExtension?: boolean;
  label: string;
  onCommit: (next: string | null) => void;
}) {
  const ext = preserveExtension ? extensionOf(initialValue) : '';
  const base = ext ? initialValue.slice(0, -ext.length - 1) : initialValue;
  const doneRef = useRef(false);

  const finish = (value: string | null) => {
    if (doneRef.current) return;
    doneRef.current = true;
    const clean = value?.trim();
    if (!clean || clean === base) {
      onCommit(null);
      return;
    }
    onCommit(ext ? `${clean}.${ext}` : clean);
  };

  return (
    <input
      type="text"
      className="explorer-rename-input"
      autoComplete="off"
      autoFocus
      defaultValue={base}
      aria-label={label}
      spellCheck={false}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onFocus={(e) => {
        doneRef.current = false;
        e.target.select();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          finish(e.currentTarget.value);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finish(null);
        }
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  );
}

/** Inline input for creating a new folder or subfolder. */
function InlineFolderDraft({
  placeholder,
  depth = 0,
  bare = false,
  onSubmit,
  onCancel,
}: {
  placeholder: string;
  depth?: number;
  bare?: boolean;
  onSubmit: (name: string) => void;
  onCancel: () => void;
}) {
  const doneRef = useRef(false);
  const finish = (raw: string | null) => {
    if (doneRef.current) return;
    doneRef.current = true;
    const clean = raw?.trim();
    if (clean) onSubmit(clean);
    else onCancel();
  };

  return (
    <div
      className={bare ? 'files-main-draft' : 'files-tree-draft'}
      style={bare ? undefined : ({ '--tree-depth': Math.min(depth, MAX_TREE_DEPTH) } as CSSProperties)}
    >
      {!bare && <FolderIcon size={14} />}
      <input
        type="text"
        className="explorer-rename-input"
        autoComplete="off"
        autoFocus
        placeholder={placeholder}
        aria-label={placeholder}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            finish(e.currentTarget.value);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            finish(null);
          }
        }}
        onBlur={(e) => finish(e.currentTarget.value)}
      />
    </div>
  );
}

/** What a file is called and what opening it does, the same in every view. */
function factsOf({
  item,
  book,
  readOnly,
  onStartRename,
  onOpen,
  onSelectNote,
  onOpenPage,
  onDelete,
  getMoveSubmenu,
  onNotify,
}: FileFactsInput) {
  const group = fileGroupOf(item);
  const first = item.referencedByNotes[0];
  const isBook = group === 'books' || Boolean(book);
  const note = first && (isBook || item.encrypted) ? first.id : undefined;
  const open = note ? () => onSelectNote(note) : onOpen;
  const verb =
    isBook ? 'Ler' : note ? 'Abrir a página' : group === 'audio' || group === 'video' ? 'Tocar' : 'Ver';
  return {
    group,
    note,
    open,
    verb,
    title: book?.title && isBook ? book.title : item.name,
    entries: (): (MenuEntry | false | null)[] => {
      const moveSubmenu = !readOnly ? getMoveSubmenu?.() : null;
      return [
        { label: verb, icon: <EyeIcon size={14} />, onSelect: open },
        !note && pageEntries(item, onOpenPage),
        !readOnly && !item.encrypted && Boolean(onStartRename) && {
          label: 'Renomear',
          icon: <EditIcon size={14} />,
          onSelect: () => onStartRename?.(),
        },
        moveSubmenu ? moveSubmenu : false,
        downloadEntry(item, onNotify),
        deleteLibraryEntry(item, readOnly, onDelete),
      ];
    },
  };
}

/** Resolves a video preview frame only after its container stays near the viewport. */
function VideoFrame({
  hostRef,
  item,
  onFrame,
}: {
  hostRef: RefObject<Element | null>;
  item: MediaDiagnosticItem;
  onFrame: () => void;
}) {
  const [active, setActive] = useState(false);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || item.encrypted) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stop = watchNear(el, (isNear) => {
      if (isNear) {
        if (timer === null) {
          timer = setTimeout(() => {
            timer = null;
            setActive(true);
          }, 150);
        }
      } else if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    });
    return () => {
      if (timer !== null) clearTimeout(timer);
      stop();
    };
  }, [hostRef, item.encrypted, item.id]);

  const { url } = useMediaUrl(active && !item.encrypted ? item.src : '');
  return url ? (
    <video src={`${url}#t=0.5`} muted playsInline preload="metadata" tabIndex={-1} onLoadedData={onFrame} />
  ) : null;
}

function FileThumb({ item, group, book }: { item: MediaDiagnosticItem; group: FileGroupId; book: BookNoteSummary | null }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [frame, setFrame] = useState(false);
  if (book?.coverSrc) return <BookCover src={book.coverSrc} title={book.title} size="xs" />;
  return (
    <span ref={ref} className={`file-glyph${frame ? ' has-frame' : ''}`} style={fileTint(group)} aria-hidden="true">
      {group === 'video' && <VideoFrame hostRef={ref} item={item} onFrame={() => setFrame(true)} />}
      {frame ? <PlayIcon size={16} /> : <FileGlyph item={item} />}
    </span>
  );
}

/** File row preserving `.file-row` / `.file-row-open` strictly for media files. */
const FileRow = memo(function FileRow({
  item,
  book,
  readOnly,
  renaming,
  canRename,
  canDrag,
  onOpenFile,
  onStartRenameFile,
  onFinishRenameFile,
  onSelectNote,
  onOpenPage,
  onDelete,
  getMoveSubmenu,
  onStartDrag,
  onNotify,
}: FileItemProps) {
  const { group, note, open, verb, title, entries } = factsOf({
    item,
    book,
    readOnly,
    onStartRename: canRename ? () => onStartRenameFile(item.id) : undefined,
    onOpen: () => onOpenFile(item.id),
    onSelectNote,
    onOpenPage,
    onDelete,
    getMoveSubmenu: getMoveSubmenu ? () => getMoveSubmenu({ kind: 'file', id: item.id }) : undefined,
    onNotify,
  });
  const menu = useContextMenu();
  const menuButton = useMenuButton();
  const [first, ...others] = item.referencedByNotes;
  return (
    <li
      className="file-row"
      draggable={!readOnly && !renaming && canDrag && Boolean(onStartDrag)}
      onDragStart={onStartDrag ? (e) => onStartDrag({ kind: 'file', id: item.id }, e) : undefined}
      onContextMenu={menu(entries)}
      onKeyDown={(e) => {
        if (e.key === 'F2' && !readOnly && !item.encrypted && canRename) {
          e.preventDefault();
          onStartRenameFile(item.id);
        }
      }}
    >
      <FileThumb item={item} group={group} book={book} />
      <span className="file-row-main">
        {renaming ? (
          <InlineRenameInput
            initialValue={item.name}
            preserveExtension
            label="Renomear arquivo"
            onCommit={(next) => onFinishRenameFile(item, next)}
          />
        ) : (
          <button
            type="button"
            className="file-row-open"
            data-no-press=""
            data-opens={note && `note:${note}`}
            title={item.name}
            aria-label={`${item.encrypted ? 'Abrir a página de' : verb} ${title}`}
            onClick={open}
          >
            {title}
          </button>
        )}
        <span className="file-row-meta">
          {item.encrypted && <LockIcon size={12} />}
          {fileBadgeOf(item)}
          <span className="file-row-meta-phone">
            {' · '}
            {formatFileSize(item.size)} · {first ? first.title : item.inLibrary ? 'Arquivos' : mediaDayLabel(item.createdAt)}
          </span>
        </span>
      </span>
      <span className="file-row-page">
        {first ? (
          <button type="button" data-no-press="" title={`Ir para “${first.title}”`} onClick={() => onOpenPage(first.id, item.src)}>
            {first.title}
          </button>
        ) : (
          item.inLibrary && <span className="file-row-origin">Arquivos</span>
        )}
        {others.length > 0 && <span title={others.map((ref) => ref.title).join(', ')}>+{others.length}</span>}
      </span>
      <span className="file-row-date">{mediaDayLabel(item.createdAt)}</span>
      <span className="file-row-size">{formatFileSize(item.size)}</span>
      <button
        type="button"
        className="side-icon-btn file-row-more"
        aria-haspopup="menu"
        aria-label={`Opções de ${title}`}
        onClick={menuButton(entries)}
      >
        <MoreHorizontalIcon size={16} />
      </button>
    </li>
  );
});

/** A file as a card with its own beginning on it. */
const FileTile = memo(function FileTile({
  item,
  book,
  readOnly,
  renaming,
  canRename,
  canDrag,
  onOpenFile,
  onStartRenameFile,
  onFinishRenameFile,
  onSelectNote,
  onOpenPage,
  onDelete,
  getMoveSubmenu,
  onStartDrag,
  onNotify,
}: FileItemProps) {
  const { group, note, open, verb, title, entries } = factsOf({
    item,
    book,
    readOnly,
    onStartRename: canRename ? () => onStartRenameFile(item.id) : undefined,
    onOpen: () => onOpenFile(item.id),
    onSelectNote,
    onOpenPage,
    onDelete,
    getMoveSubmenu: getMoveSubmenu ? () => getMoveSubmenu({ kind: 'file', id: item.id }) : undefined,
    onNotify,
  });
  const ref = useRef<HTMLLIElement>(null);
  const [frame, setFrame] = useState(false);
  const menu = useContextMenu();
  const menuButton = useMenuButton();
  const peek = useFilePeek(ref, item);
  const cover = book ? 'book' : peek ? peek.kind : group === 'video' && !item.encrypted ? 'video' : 'glyph';
  return (
    <li
      ref={ref}
      className="file-tile"
      style={fileTint(group)}
      draggable={!readOnly && !renaming && canDrag && Boolean(onStartDrag)}
      onDragStart={onStartDrag ? (e) => onStartDrag({ kind: 'file', id: item.id }, e) : undefined}
      onContextMenu={menu(entries)}
      onKeyDown={(e) => {
        if (e.key === 'F2' && !readOnly && !item.encrypted && canRename) {
          e.preventDefault();
          onStartRenameFile(item.id);
        }
      }}
    >
      <div className={`file-tile-look${frame ? ' has-frame' : ''}`} data-look={cover} aria-hidden="true" inert>
        {book ? (
          <BookCover src={book.coverSrc} title={book.title} author={book.author} size="md" />
        ) : peek ? (
          <FilePeekView peek={peek} />
        ) : (
          <>
            {cover === 'video' && <VideoFrame hostRef={ref} item={item} onFrame={() => setFrame(true)} />}
            <span className="file-glyph file-glyph--lg">
              {item.encrypted ? <LockIcon size={28} /> : frame ? <PlayIcon size={28} /> : <FileGlyph item={item} size={36} />}
            </span>
          </>
        )}
      </div>
      <div className="file-tile-foot">
        <span className="file-tile-glyph" aria-hidden="true">
          <FileGlyph item={item} size={16} />
        </span>
        <span className="file-row-main">
          {renaming ? (
            <InlineRenameInput
              initialValue={item.name}
              preserveExtension
              label="Renomear arquivo"
              onCommit={(next) => onFinishRenameFile(item, next)}
            />
          ) : (
            <button
              type="button"
              className="file-row-open"
              data-no-press=""
              data-opens={note && `note:${note}`}
              title={item.name}
              aria-label={`${item.encrypted ? 'Abrir a página de' : verb} ${title}`}
              onClick={open}
            >
              {title}
            </button>
          )}
          <span className="file-tile-meta">
            {fileBadgeOf(item)} · {formatFileSize(item.size)}
          </span>
        </span>
        <button
          type="button"
          className="side-icon-btn file-row-more"
          aria-haspopup="menu"
          aria-label={`Opções de ${title}`}
          onClick={menuButton(entries)}
        >
          <MoreHorizontalIcon size={16} />
        </button>
      </div>
    </li>
  );
});

/** Progressive batching to keep large lists/grids fast on view switches. */
function useProgressiveLimit(total: number, resetKey: string, initial = LIST_BATCH, step = LIST_BATCH) {
  const [state, setState] = useState({ key: resetKey, limit: initial });
  const limit = state.key === resetKey ? state.limit : initial;
  const showMore = useCallback(() => {
    setState((cur) => ({
      key: resetKey,
      limit: (cur.key === resetKey ? cur.limit : initial) + step,
    }));
  }, [initial, resetKey, step]);
  const showAll = useCallback(() => {
    setState({ key: resetKey, limit: Math.max(total, initial) });
  }, [initial, resetKey, total]);
  const visibleLimit = Math.min(limit, total);
  return {
    limit: visibleLimit,
    remaining: Math.max(0, total - visibleLimit),
    showMore,
    showAll,
  };
}

function LoadMoreSentinel({
  remaining,
  onMore,
}: {
  remaining: number;
  onMore: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || remaining <= 0 || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onMore();
      },
      { rootMargin: '400px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [onMore, remaining]);

  if (remaining <= 0) return null;
  return (
    <div ref={ref} className="files-load-more">
      <button type="button" className="library-ghost-btn" onClick={onMore}>
        Mostrar mais {remaining} {remaining === 1 ? 'item' : 'itens'}
      </button>
    </div>
  );
}

/** The list at one side and the picked file open at the other. */
function FilesPanel({
  files,
  books,
  resetKey,
  readOnly,
  renamingId,
  canRename,
  canDrag,
  onOpenFile,
  onStartRenameFile,
  onFinishRenameFile,
  onSelectNote,
  onOpenPage,
  onDelete,
  getMoveSubmenu,
  onStartDrag,
  onNotify,
}: {
  files: MediaDiagnosticItem[];
  books: Map<string, BookNoteSummary>;
  resetKey: string;
  readOnly: boolean;
  renamingId: string | null;
  canRename: boolean;
  canDrag: boolean;
  onOpenFile: (id: string) => void;
  onStartRenameFile: (id: string) => void;
  onFinishRenameFile: (item: MediaDiagnosticItem, nextName: string | null) => void;
  onSelectNote: (id: string) => void;
  onOpenPage: LibraryScreenProps['onOpenPage'];
  onDelete?: LibraryScreenProps['onDeleteLibraryMedia'];
  getMoveSubmenu?: (item: DragItem) => MenuEntry | null;
  onStartDrag?: (item: DragItem, e: DragEvent<HTMLElement>) => void;
  onNotify?: (msg: string) => void;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [shownId, setShownId] = useState<string | null>(null);
  const { limit, remaining, showMore, showAll } = useProgressiveLimit(files.length, resetKey);
  const shownFiles = useMemo(() => files.slice(0, limit), [files, limit]);
  const picked = (pickedId ? files.find((item) => item.id === pickedId) : undefined) ?? files[0];

  useEffect(() => {
    const id = picked.id;
    const timer = window.setTimeout(() => setShownId(id), 120);
    return () => window.clearTimeout(timer);
  }, [picked.id]);

  const bookOf = useCallback(
    (item: MediaDiagnosticItem): BookNoteSummary | null => {
      const owner = item.referencedByNotes.find((ref) => books.has(ref.id));
      return owner ? books.get(owner.id) ?? null : null;
    },
    [books],
  );

  const onKeyDown = (e: KeyboardEvent) => {
    const at = files.indexOf(picked);
    if (e.key === 'Enter') {
      e.preventDefault();
      factsOf({
        item: picked,
        book: bookOf(picked),
        readOnly,
        onOpen: () => onOpenFile(picked.id),
        onSelectNote,
        onOpenPage,
        onDelete,
        onNotify,
      }).open();
      return;
    }
    const to =
      e.key === 'ArrowDown'
        ? at + 1
        : e.key === 'ArrowUp'
          ? at - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? files.length - 1
              : -1;
    if (!files[to]) return;
    e.preventDefault();
    if (to >= limit) showAll();
    setPickedId(files[to].id);
    window.requestAnimationFrame(() => {
      listRef.current?.querySelectorAll<HTMLElement>('[role="option"]')[to]?.focus();
    });
  };

  const pickedBook = bookOf(picked);
  const ready = shownId === picked.id;

  return (
    <div className="files-panel">
      <div ref={listRef} className="files-panel-list" role="listbox" aria-label="Arquivos" onKeyDown={onKeyDown}>
        {shownFiles.map((item) => (
          <PanelOption
            key={item.id}
            item={item}
            book={bookOf(item)}
            picked={item.id === picked.id}
            readOnly={readOnly}
            renaming={item.id === renamingId}
            canRename={canRename}
            canDrag={canDrag}
            onPick={setPickedId}
            onOpenFile={onOpenFile}
            onStartRenameFile={onStartRenameFile}
            onFinishRenameFile={onFinishRenameFile}
            onSelectNote={onSelectNote}
            onOpenPage={onOpenPage}
            onDelete={onDelete}
            getMoveSubmenu={getMoveSubmenu}
            onStartDrag={onStartDrag}
            onNotify={onNotify}
          />
        ))}
        <LoadMoreSentinel remaining={remaining} onMore={showMore} />
      </div>
      <PanelPreview
        item={picked}
        book={pickedBook}
        ready={ready}
        readOnly={readOnly}
        onOpenFile={onOpenFile}
        onSelectNote={onSelectNote}
        onOpenPage={onOpenPage}
        onDelete={onDelete}
        onNotify={onNotify}
      />
    </div>
  );
}

const PanelOption = memo(function PanelOption({
  item,
  book,
  picked,
  readOnly,
  renaming,
  canRename,
  canDrag,
  onPick,
  onOpenFile,
  onStartRenameFile,
  onFinishRenameFile,
  onSelectNote,
  onOpenPage,
  onDelete,
  getMoveSubmenu,
  onStartDrag,
  onNotify,
}: {
  item: MediaDiagnosticItem;
  book: BookNoteSummary | null;
  picked: boolean;
  readOnly: boolean;
  renaming: boolean;
  canRename: boolean;
  canDrag: boolean;
  onPick: (id: string) => void;
  onOpenFile: (id: string) => void;
  onStartRenameFile: (id: string) => void;
  onFinishRenameFile: (item: MediaDiagnosticItem, nextName: string | null) => void;
  onSelectNote: (id: string) => void;
  onOpenPage: LibraryScreenProps['onOpenPage'];
  onDelete?: LibraryScreenProps['onDeleteLibraryMedia'];
  getMoveSubmenu?: (item: DragItem) => MenuEntry | null;
  onStartDrag?: (item: DragItem, e: DragEvent<HTMLElement>) => void;
  onNotify?: (msg: string) => void;
}) {
  const { group, open, title, entries } = factsOf({
    item,
    book,
    readOnly,
    onStartRename: canRename ? () => onStartRenameFile(item.id) : undefined,
    onOpen: () => onOpenFile(item.id),
    onSelectNote,
    onOpenPage,
    onDelete,
    getMoveSubmenu: getMoveSubmenu ? () => getMoveSubmenu({ kind: 'file', id: item.id }) : undefined,
    onNotify,
  });
  const menu = useContextMenu();
  const look = <FileThumb item={item} group={group} book={book} />;
  const meta = (
    <span className="file-row-meta">
      {item.encrypted && <LockIcon size={12} />}
      {fileBadgeOf(item)} · {formatFileSize(item.size)}
    </span>
  );
  if (renaming) {
    return (
      <div className="files-panel-option" role="option" aria-selected={picked}>
        {look}
        <span className="file-row-main">
          <InlineRenameInput
            initialValue={item.name}
            preserveExtension
            label="Renomear arquivo"
            onCommit={(next) => onFinishRenameFile(item, next)}
          />
          {meta}
        </span>
      </div>
    );
  }
  return (
    <button
      type="button"
      role="option"
      aria-selected={picked}
      tabIndex={picked ? 0 : -1}
      className="files-panel-option"
      data-no-press=""
      title={item.name}
      draggable={!readOnly && canDrag && Boolean(onStartDrag)}
      onDragStart={onStartDrag ? (e) => onStartDrag({ kind: 'file', id: item.id }, e) : undefined}
      onClick={() => onPick(item.id)}
      onDoubleClick={open}
      onContextMenu={menu(entries)}
    >
      {look}
      <span className="file-row-main">
        <span className="files-panel-name">{title}</span>
        {meta}
      </span>
    </button>
  );
});

function PanelPreview({
  item,
  book,
  ready,
  readOnly,
  onOpenFile,
  onSelectNote,
  onOpenPage,
  onDelete,
  onNotify,
}: {
  item: MediaDiagnosticItem;
  book: BookNoteSummary | null;
  ready: boolean;
  readOnly: boolean;
  onOpenFile: (id: string) => void;
  onSelectNote: (id: string) => void;
  onOpenPage: LibraryScreenProps['onOpenPage'];
  onDelete?: LibraryScreenProps['onDeleteLibraryMedia'];
  onNotify?: (msg: string) => void;
}) {
  const { group, note, open, title } = factsOf({
    item,
    book,
    readOnly,
    onOpen: () => onOpenFile(item.id),
    onSelectNote,
    onOpenPage,
    onDelete,
    onNotify,
  });
  const [first, ...others] = item.referencedByNotes;
  return (
    <section className="files-panel-preview" aria-label={`Prévia de ${title}`}>
      <header>
        <div className="files-panel-title">
          <strong title={item.name}>{title}</strong>
          <span>
            {mediaDayLabel(item.createdAt)}
            {first ? (
              <>
                {' · '}
                <button type="button" title={`Ir para “${first.title}”`} onClick={() => onOpenPage(first.id, item.src)}>
                  {first.title}
                </button>
                {others.length > 0 && ` +${others.length}`}
              </>
            ) : (
              item.inLibrary && ' · Arquivos'
            )}
          </span>
        </div>
        {!readOnly && onDelete && item.inLibrary && !item.encrypted && (
          <button
            type="button"
            className="reader-btn"
            title={item.referencedByNotes.length > 0 ? 'Remover da biblioteca' : 'Excluir'}
            aria-label={item.referencedByNotes.length > 0 ? `Remover ${item.name} da biblioteca` : `Excluir ${item.name}`}
            onClick={() => void onDelete(item)}
          >
            <TrashIcon size={16} />
          </button>
        )}
        {!item.encrypted && (
          <button
            type="button"
            className="reader-btn"
            title="Baixar"
            aria-label={`Baixar ${item.name}`}
            onClick={() => {
              downloadMediaSrc(item.src, item.name).catch(() => onNotify?.('Não foi possível baixar o arquivo.'));
            }}
          >
            <DownloadIcon size={16} />
          </button>
        )}
        {!note && (
          <button type="button" className="reader-btn" title="Abrir em tela cheia" aria-label="Abrir em tela cheia" onClick={open}>
            <MaximizeIcon size={16} />
          </button>
        )}
      </header>
      <div className="files-panel-body">
        {note ? (
          <div className="file-card" style={fileTint(group)}>
            {book ? (
              <BookCover src={book.coverSrc} title={book.title} author={book.author} size="lg" />
            ) : (
              <span className="file-glyph file-glyph--lg">
                {item.encrypted ? <LockIcon size={36} /> : <FileGlyph item={item} size={36} />}
              </span>
            )}
            <strong className="file-card-name">{title}</strong>
            {item.encrypted && <p className="viewer-note">Está numa página com PIN. Desbloqueie a página para ver.</p>}
            <button type="button" className="primary-mono-btn" data-opens={`note:${note}`} onClick={open}>
              {group === 'books' && !item.encrypted ? <BookOpenIcon size={14} /> : <ArrowUpRightIcon size={14} />}
              <span>{group === 'books' && !item.encrypted ? 'Ler' : 'Abrir a página'}</span>
            </button>
          </div>
        ) : !ready ? (
          <div className="files-panel-loading" role="status">
            Carregando prévia…
          </div>
        ) : (
          <FileContent key={item.id} file={storedFile(item)} onNotify={onNotify} />
        )}
      </div>
    </section>
  );
}

interface ExplorerFolderProps {
  folder: WorkspaceFolder;
  count: number;
  readOnly: boolean;
  isRenaming: boolean;
  isDropTarget: boolean;
  canDrag: boolean;
  canRename: boolean;
  onOpenFolder: (id: string) => void;
  onStartRenameFolder: (id: string) => void;
  onFinishRenameFolder: (folder: WorkspaceFolder, next: string | null) => void;
  onStartDrag?: (item: DragItem, e: DragEvent<HTMLElement>) => void;
  dropProps: DropEventHandlers;
  getFolderEntries: (folder: WorkspaceFolder, scope: 'tree' | 'main') => (MenuEntry | false | null)[];
}

const ExplorerFolderRow = memo(function ExplorerFolderRow({
  folder,
  count,
  readOnly,
  isRenaming,
  isDropTarget,
  canDrag,
  canRename,
  onOpenFolder,
  onStartRenameFolder,
  onFinishRenameFolder,
  onStartDrag,
  dropProps,
  getFolderEntries,
}: ExplorerFolderProps) {
  const menu = useContextMenu();
  const menuButton = useMenuButton();
  return (
    <li
      className={`explorer-row explorer-row--folder${isDropTarget ? ' is-drop-target' : ''}`}
      draggable={!readOnly && !isRenaming && canDrag && Boolean(onStartDrag)}
      onDragStart={onStartDrag ? (e) => onStartDrag({ kind: 'folder', id: folder.id }, e) : undefined}
      onContextMenu={menu(() => getFolderEntries(folder, 'main'))}
      onKeyDown={(e) => {
        if (e.key === 'F2' && !readOnly && canRename) {
          e.preventDefault();
          onStartRenameFolder(folder.id);
        }
      }}
      {...dropProps}
    >
      <span className="explorer-glyph explorer-glyph--folder" aria-hidden="true">
        {folder.icon ? <NoteIcon value={folder.icon} size={20} /> : <FolderIcon size={20} />}
      </span>
      <span className="explorer-row-main">
        {isRenaming ? (
          <InlineRenameInput
            initialValue={folder.name}
            label="Renomear pasta"
            onCommit={(next) => onFinishRenameFolder(folder, next)}
          />
        ) : (
          <button
            type="button"
            className="explorer-row-open"
            onClick={() => onOpenFolder(folder.id)}
          >
            {folder.name}
          </button>
        )}
        <span className="explorer-row-meta">
          Pasta{count > 0 ? ` · ${plural(count, 'item', 'itens')}` : ''}
        </span>
      </span>
      <span className="explorer-row-origin">—</span>
      <span className="explorer-row-date">{mediaDayLabel(folder.createdAt)}</span>
      <span className="explorer-row-size">{count > 0 ? `${count} it.` : '—'}</span>
      <button
        type="button"
        className="side-icon-btn file-row-more"
        aria-haspopup="menu"
        aria-label={`Opções de ${folder.name}`}
        onClick={menuButton(() => getFolderEntries(folder, 'main'))}
      >
        <MoreHorizontalIcon size={16} />
      </button>
    </li>
  );
});

const ExplorerFolderTile = memo(function ExplorerFolderTile({
  folder,
  count,
  readOnly,
  isRenaming,
  isDropTarget,
  canDrag,
  canRename,
  onOpenFolder,
  onStartRenameFolder,
  onFinishRenameFolder,
  onStartDrag,
  dropProps,
  getFolderEntries,
}: ExplorerFolderProps) {
  const menu = useContextMenu();
  const menuButton = useMenuButton();
  return (
    <li
      className={`explorer-tile explorer-tile--folder${isDropTarget ? ' is-drop-target' : ''}`}
      draggable={!readOnly && !isRenaming && canDrag && Boolean(onStartDrag)}
      onDragStart={onStartDrag ? (e) => onStartDrag({ kind: 'folder', id: folder.id }, e) : undefined}
      onContextMenu={menu(() => getFolderEntries(folder, 'main'))}
      onKeyDown={(e) => {
        if (e.key === 'F2' && !readOnly && canRename) {
          e.preventDefault();
          onStartRenameFolder(folder.id);
        }
      }}
      {...dropProps}
    >
      <div className="explorer-tile-look" aria-hidden="true">
        {folder.icon ? <NoteIcon value={folder.icon} size={28} /> : <FolderIcon size={36} />}
      </div>
      <div className="file-tile-foot">
        <span className="file-tile-glyph" aria-hidden="true">
          <FolderIcon size={14} />
        </span>
        <span className="file-row-main">
          {isRenaming ? (
            <InlineRenameInput
              initialValue={folder.name}
              label="Renomear pasta"
              onCommit={(next) => onFinishRenameFolder(folder, next)}
            />
          ) : (
            <button
              type="button"
              className="explorer-row-open"
              onClick={() => onOpenFolder(folder.id)}
            >
              {folder.name}
            </button>
          )}
          <span className="file-tile-meta">
            Pasta{count > 0 ? ` · ${count}` : ''}
          </span>
        </span>
        <button
          type="button"
          className="side-icon-btn file-row-more"
          aria-haspopup="menu"
          aria-label={`Opções de ${folder.name}`}
          onClick={menuButton(() => getFolderEntries(folder, 'main'))}
        >
          <MoreHorizontalIcon size={16} />
        </button>
      </div>
    </li>
  );
});

interface ExplorerNoteProps {
  note: Note;
  title: string;
  folderId: string | null;
  folderLabel: string;
  readOnly: boolean;
  isRenaming: boolean;
  canDrag: boolean;
  canRename: boolean;
  onSelectNote: (id: string) => void;
  onOpenFolder: (id: string) => void;
  onStartRenameNote: (id: string) => void;
  onFinishRenameNote: (note: Note, currentTitle: string, next: string | null) => void;
  onStartDrag?: (item: DragItem, e: DragEvent<HTMLElement>) => void;
  getNoteEntries: (note: Note, scope: 'tree' | 'main') => (MenuEntry | false | null)[];
}

const ExplorerNoteRow = memo(function ExplorerNoteRow({
  note,
  title,
  folderId,
  folderLabel,
  readOnly,
  isRenaming,
  canDrag,
  canRename,
  onSelectNote,
  onOpenFolder,
  onStartRenameNote,
  onFinishRenameNote,
  onStartDrag,
  getNoteEntries,
}: ExplorerNoteProps) {
  const menu = useContextMenu();
  const menuButton = useMenuButton();
  return (
    <li
      className="explorer-row explorer-row--note"
      draggable={!readOnly && !isRenaming && canDrag && Boolean(onStartDrag)}
      onDragStart={onStartDrag ? (e) => onStartDrag({ kind: 'note', id: note.id }, e) : undefined}
      onContextMenu={menu(() => getNoteEntries(note, 'main'))}
      onKeyDown={(e) => {
        if (e.key === 'F2' && !readOnly && canRename) {
          e.preventDefault();
          onStartRenameNote(note.id);
        }
      }}
    >
      <span className="explorer-glyph explorer-glyph--note" aria-hidden="true">
        {note.icon ? (
          <NoteIcon value={note.icon} size={20} />
        ) : (
          <PageTypeIcon type={getNotePageType(note)} size={20} />
        )}
      </span>
      <span className="explorer-row-main">
        {isRenaming ? (
          <InlineRenameInput
            initialValue={title}
            label="Renomear nota"
            onCommit={(next) => onFinishRenameNote(note, title, next)}
          />
        ) : (
          <button
            type="button"
            className="explorer-row-open"
            onClick={() => onSelectNote(note.id)}
          >
            {title}
          </button>
        )}
        <span className="explorer-row-meta">
          {note.lock && <LockIcon size={12} />}
          Nota
          <span className="file-row-meta-phone"> · {folderLabel}</span>
        </span>
      </span>
      <span className="explorer-row-origin">
        {folderId ? (
          <button
            type="button"
            className="explorer-origin-link"
            onClick={() => onOpenFolder(folderId)}
          >
            {folderLabel}
          </button>
        ) : (
          <span>Sem pasta</span>
        )}
      </span>
      <span className="explorer-row-date">{mediaDayLabel(note.updatedAt)}</span>
      <span className="explorer-row-size">—</span>
      <button
        type="button"
        className="side-icon-btn file-row-more"
        aria-haspopup="menu"
        aria-label={`Opções de ${title}`}
        onClick={menuButton(() => getNoteEntries(note, 'main'))}
      >
        <MoreHorizontalIcon size={16} />
      </button>
    </li>
  );
});

const ExplorerNoteTile = memo(function ExplorerNoteTile({
  note,
  title,
  readOnly,
  isRenaming,
  canDrag,
  canRename,
  onSelectNote,
  onStartRenameNote,
  onFinishRenameNote,
  onStartDrag,
  getNoteEntries,
}: ExplorerNoteProps) {
  const menu = useContextMenu();
  const menuButton = useMenuButton();
  return (
    <li
      className="explorer-tile explorer-tile--note"
      draggable={!readOnly && !isRenaming && canDrag && Boolean(onStartDrag)}
      onDragStart={onStartDrag ? (e) => onStartDrag({ kind: 'note', id: note.id }, e) : undefined}
      onContextMenu={menu(() => getNoteEntries(note, 'main'))}
      onKeyDown={(e) => {
        if (e.key === 'F2' && !readOnly && canRename) {
          e.preventDefault();
          onStartRenameNote(note.id);
        }
      }}
    >
      <div className="explorer-tile-look" aria-hidden="true">
        {note.icon ? (
          <NoteIcon value={note.icon} size={28} />
        ) : (
          <PageTypeIcon type={getNotePageType(note)} size={28} />
        )}
      </div>
      <div className="file-tile-foot">
        <span className="file-tile-glyph" aria-hidden="true">
          <PageTypeIcon type={getNotePageType(note)} size={14} />
        </span>
        <span className="file-row-main">
          {isRenaming ? (
            <InlineRenameInput
              initialValue={title}
              label="Renomear nota"
              onCommit={(next) => onFinishRenameNote(note, title, next)}
            />
          ) : (
            <button
              type="button"
              className="explorer-row-open"
              onClick={() => onSelectNote(note.id)}
            >
              {title}
            </button>
          )}
          <span className="file-tile-meta">Nota · {mediaDayLabel(note.updatedAt)}</span>
        </span>
        <button
          type="button"
          className="side-icon-btn file-row-more"
          aria-haspopup="menu"
          aria-label={`Opções de ${title}`}
          onClick={menuButton(() => getNoteEntries(note, 'main'))}
        >
          <MoreHorizontalIcon size={16} />
        </button>
      </div>
    </li>
  );
});

interface TreeFolderBranchProps {
  folder: WorkspaceFolder;
  depth: number;
  expandedIds: Set<string>;
  location: ExplorerLocation;
  dragOverTarget: string | null;
  renameDraft: RenameDraft | null;
  createFolderDraft: CreateFolderDraft | null;
  foldersByParent: Map<string | null, WorkspaceFolder[]>;
  notesByFolder: Map<string | null, Note[]>;
  filesByFolder: Map<string | null, MediaDiagnosticItem[]>;
  folderItemCounts: Map<string, number>;
  books: Map<string, BookNoteSummary>;
  unlockedIds: Set<string>;
  readOnly: boolean;
  canMoveFolder: boolean;
  canRenameFolder: boolean;
  canMoveNote: boolean;
  canMoveMedia: boolean;
  canRenameMedia: boolean;
  onToggleExpand: (folderId: string) => void;
  onSelectFolderLocation: (folderId: string) => void;
  onStartRename: (draft: RenameDraft) => void;
  onClearRename: () => void;
  onFinishRenameFolder: (folder: WorkspaceFolder, next: string | null) => void;
  onFinishRenameNote: (note: Note, currentTitle: string, next: string | null) => void;
  onFinishRenameFile: (item: MediaDiagnosticItem, next: string | null) => void;
  onSubmitCreateFolder: (name: string, parentId: string | null) => void;
  onCancelCreateFolder: () => void;
  onOpenFile: (id: string) => void;
  onSelectNote: (id: string) => void;
  onOpenPage: LibraryScreenProps['onOpenPage'];
  onDeleteMedia?: LibraryScreenProps['onDeleteLibraryMedia'];
  getMoveSubmenu?: (item: DragItem) => MenuEntry | null;
  getFolderEntries: (folder: WorkspaceFolder, scope: 'tree' | 'main') => (MenuEntry | false | null)[];
  getNoteEntries: (note: Note, scope: 'tree' | 'main') => (MenuEntry | false | null)[];
  onStartDrag?: (item: DragItem, e: DragEvent<HTMLElement>) => void;
  getDropProps: (targetKey: string, targetFolderId: string | null) => DropEventHandlers;
  onNotify?: (msg: string) => void;
}

const TreeFolderBranch = memo(function TreeFolderBranch(props: TreeFolderBranchProps) {
  const {
    folder,
    depth,
    expandedIds,
    location,
    dragOverTarget,
    renameDraft,
    createFolderDraft,
    foldersByParent,
    notesByFolder,
    filesByFolder,
    folderItemCounts,
    books,
    unlockedIds,
    readOnly,
    canMoveFolder,
    canRenameFolder,
    canMoveNote,
    canMoveMedia,
    canRenameMedia,
    onToggleExpand,
    onSelectFolderLocation,
    onStartRename,
    onClearRename,
    onFinishRenameFolder,
    onFinishRenameNote,
    onFinishRenameFile,
    onSubmitCreateFolder,
    onCancelCreateFolder,
    onOpenFile,
    onSelectNote,
    onOpenPage,
    onDeleteMedia,
    getMoveSubmenu,
    getFolderEntries,
    getNoteEntries,
    onStartDrag,
    getDropProps,
    onNotify,
  } = props;

  const menu = useContextMenu();
  const menuButton = useMenuButton();
  const [leafLimit, setLeafLimit] = useState(TREE_LEAF_LIMIT);

  const isExpanded = expandedIds.has(folder.id);
  const isSelected = location.kind === 'folder' && location.id === folder.id;
  const isRenaming = renameDraft?.kind === 'folder' && renameDraft.id === folder.id && renameDraft.scope === 'tree';
  const showDraftChild = createFolderDraft?.scope === 'tree' && createFolderDraft.parentId === folder.id;
  const childrenFolders = foldersByParent.get(folder.id) ?? [];
  const childNotes = notesByFolder.get(folder.id) ?? [];
  const childFiles = filesByFolder.get(folder.id) ?? [];
  const totalLeaves = childNotes.length + childFiles.length;
  const hasChildren = childrenFolders.length > 0 || totalLeaves > 0;
  const count = folderItemCounts.get(folder.id) ?? 0;
  const dropKey = `tree:${folder.id}`;
  const cappedDepth = Math.min(depth, MAX_TREE_DEPTH);
  const leafDepth = Math.min(depth + 1, MAX_TREE_DEPTH);

  const shownNotes = childNotes.slice(0, leafLimit);
  const filesBudget = Math.max(0, leafLimit - shownNotes.length);
  const shownFiles = childFiles.slice(0, filesBudget);
  const hiddenLeaves = Math.max(0, totalLeaves - shownNotes.length - shownFiles.length);

  return (
    <li
      role="treeitem"
      data-folder-id={folder.id}
      aria-expanded={isExpanded}
      aria-selected={isSelected}
      className="files-tree-branch"
    >
      <div
        className={`files-tree-row${isSelected ? ' is-active' : ''}${dragOverTarget === dropKey ? ' is-drop-target' : ''}`}
        style={{ '--tree-depth': cappedDepth } as CSSProperties}
        draggable={!readOnly && !isRenaming && canMoveFolder && Boolean(onStartDrag)}
        onDragStart={onStartDrag ? (e) => onStartDrag({ kind: 'folder', id: folder.id }, e) : undefined}
        onDoubleClick={(e) => {
          const onOwnButton = (e.target as Element).closest('.files-tree-chevron, .files-tree-more');
          if (!isRenaming && !onOwnButton) onToggleExpand(folder.id);
        }}
        onContextMenu={menu(() => getFolderEntries(folder, 'tree'))}
        onKeyDown={(e) => {
          if (e.key === 'F2' && !readOnly && canRenameFolder) {
            e.preventDefault();
            onStartRename({ kind: 'folder', id: folder.id, scope: 'tree' });
          }
        }}
        {...getDropProps(dropKey, folder.id)}
      >
        <button
          type="button"
          className={`files-tree-chevron${isExpanded ? ' is-open' : ''}${hasChildren ? '' : ' is-empty'}`}
          aria-label={isExpanded ? `Recolher ${folder.name}` : `Expandir ${folder.name}`}
          tabIndex={hasChildren ? 0 : -1}
          onClick={(e) => {
            e.stopPropagation();
            onToggleExpand(folder.id);
          }}
        >
          <ChevronRightIcon size={12} />
        </button>
        <span className="files-tree-icon" aria-hidden="true">
          {folder.icon ? (
            <NoteIcon value={folder.icon} size={14} />
          ) : isExpanded || isSelected ? (
            <FolderOpenIcon size={14} />
          ) : (
            <FolderIcon size={14} />
          )}
        </span>
        {isRenaming ? (
          <InlineRenameInput
            initialValue={folder.name}
            label="Renomear pasta"
            onCommit={(next) => {
              onClearRename();
              onFinishRenameFolder(folder, next);
            }}
          />
        ) : (
          <button
            type="button"
            className="files-tree-label"
            onClick={() => onSelectFolderLocation(folder.id)}
          >
            {folder.name}
          </button>
        )}
        {!isRenaming && count > 0 && <span className="files-tree-count">{count}</span>}
        <button
          type="button"
          className="side-icon-btn files-tree-more"
          aria-haspopup="menu"
          aria-label={`Opções de ${folder.name}`}
          onClick={menuButton(() => getFolderEntries(folder, 'tree'))}
        >
          <MoreHorizontalIcon size={12} />
        </button>
      </div>

      {(isExpanded || showDraftChild) && (
        <ul className="files-tree-children" role="group">
          {showDraftChild && (
            <li>
              <InlineFolderDraft
                placeholder="Nome da subpasta"
                depth={depth + 1}
                onSubmit={(name) => onSubmitCreateFolder(name, folder.id)}
                onCancel={onCancelCreateFolder}
              />
            </li>
          )}
          {childrenFolders.map((sub) => (
            <TreeFolderBranch
              key={sub.id}
              {...props}
              folder={sub}
              depth={depth + 1}
            />
          ))}
          {shownNotes.map((note) => {
            const title = shownTitle(note, unlockedIds);
            const isRenamingNote =
              renameDraft?.kind === 'note' && renameDraft.id === note.id && renameDraft.scope === 'tree';
            return (
              <li key={note.id} role="treeitem" aria-selected={false}>
                <div
                  className="files-tree-row files-tree-row--leaf"
                  style={{ '--tree-depth': leafDepth } as CSSProperties}
                  draggable={!readOnly && !isRenamingNote && canMoveNote && Boolean(onStartDrag)}
                  onDragStart={onStartDrag ? (e) => onStartDrag({ kind: 'note', id: note.id }, e) : undefined}
                  onContextMenu={menu(() => getNoteEntries(note, 'tree'))}
                >
                  <span className="files-tree-spacer" aria-hidden="true" />
                  <span className="files-tree-icon" aria-hidden="true">
                    {note.icon ? (
                      <NoteIcon value={note.icon} size={14} />
                    ) : (
                      <PageTypeIcon type={getNotePageType(note)} size={14} />
                    )}
                  </span>
                  {isRenamingNote ? (
                    <InlineRenameInput
                      initialValue={title}
                      label="Renomear nota"
                      onCommit={(next) => {
                        onClearRename();
                        onFinishRenameNote(note, title, next);
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      className="files-tree-label"
                      title={title}
                      onClick={() => onSelectNote(note.id)}
                    >
                      {title}
                    </button>
                  )}
                  <button
                    type="button"
                    className="side-icon-btn files-tree-more"
                    aria-haspopup="menu"
                    aria-label={`Opções de ${title}`}
                    onClick={menuButton(() => getNoteEntries(note, 'tree'))}
                  >
                    <MoreHorizontalIcon size={12} />
                  </button>
                </div>
              </li>
            );
          })}
          {shownFiles.map((file) => {
            const isRenamingFile =
              renameDraft?.kind === 'file' && renameDraft.id === file.id && renameDraft.scope === 'tree';
            const owner = file.referencedByNotes.find((ref) => books.has(ref.id));
            const group = fileGroupOf(file);
            const { open, entries } = factsOf({
              item: file,
              book: owner ? books.get(owner.id) ?? null : null,
              readOnly,
              onStartRename: canRenameMedia
                ? () => onStartRename({ kind: 'file', id: file.id, scope: 'tree' })
                : undefined,
              onOpen: () => onOpenFile(file.id),
              onSelectNote,
              onOpenPage,
              onDelete: onDeleteMedia,
              getMoveSubmenu: getMoveSubmenu ? () => getMoveSubmenu({ kind: 'file', id: file.id }) : undefined,
              onNotify,
            });
            return (
              <li key={file.id} role="treeitem" aria-selected={false}>
                <div
                  className="files-tree-row files-tree-row--leaf files-tree-row--file"
                  style={{ '--tree-depth': leafDepth, ...fileTint(group) } as CSSProperties}
                  draggable={!readOnly && !isRenamingFile && canMoveMedia && Boolean(onStartDrag)}
                  onDragStart={onStartDrag ? (e) => onStartDrag({ kind: 'file', id: file.id }, e) : undefined}
                  onContextMenu={menu(entries)}
                >
                  <span className="files-tree-spacer" aria-hidden="true" />
                  <span className="files-tree-icon" aria-hidden="true">
                    <FileGlyph item={file} size={14} />
                  </span>
                  {isRenamingFile ? (
                    <InlineRenameInput
                      initialValue={file.name}
                      preserveExtension
                      label="Renomear arquivo"
                      onCommit={(next) => {
                        onClearRename();
                        onFinishRenameFile(file, next);
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      className="files-tree-label"
                      title={file.name}
                      onClick={open}
                    >
                      {file.name}
                    </button>
                  )}
                  <button
                    type="button"
                    className="side-icon-btn files-tree-more"
                    aria-haspopup="menu"
                    aria-label={`Opções de ${file.name}`}
                    onClick={menuButton(entries)}
                  >
                    <MoreHorizontalIcon size={12} />
                  </button>
                </div>
              </li>
            );
          })}
          {hiddenLeaves > 0 && (
            <li>
              <button
                type="button"
                className="files-tree-show-more"
                style={{ '--tree-depth': leafDepth } as CSSProperties}
                onClick={() => setLeafLimit((n) => n + TREE_LEAF_LIMIT)}
              >
                Ver mais {hiddenLeaves} {hiddenLeaves === 1 ? 'item' : 'itens'}…
              </button>
            </li>
          )}
        </ul>
      )}
    </li>
  );
});

interface FilesTreePaneProps extends Omit<TreeFolderBranchProps, 'folder' | 'depth'> {
  rootFolders: WorkspaceFolder[];
  allCount: number | null;
  workspaceNotesCount: number;
  rootLooseCount: number;
  canCreateFolder: boolean;
  onSelectQuickLocation: (kind: 'all' | 'notes' | 'root') => void;
  onStartCreateRootFolder: () => void;
  onCollapseAll: () => void;
}

const FilesTreePane = memo(function FilesTreePane(props: FilesTreePaneProps) {
  const {
    rootFolders,
    allCount,
    workspaceNotesCount,
    rootLooseCount,
    location,
    dragOverTarget,
    expandedIds,
    createFolderDraft,
    readOnly,
    canCreateFolder,
    onSelectQuickLocation,
    onStartCreateRootFolder,
    onSubmitCreateFolder,
    onCancelCreateFolder,
    onCollapseAll,
    onToggleExpand,
    getDropProps,
  } = props;
  const treeRef = useRef<HTMLUListElement>(null);

  const onTreeKeyDown = useCallback(
    (e: KeyboardEvent<HTMLUListElement>) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const tree = treeRef.current;
      if (!tree) return;
      if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(e.key)) return;

      const items = Array.from(tree.querySelectorAll<HTMLElement>('[role="treeitem"]'));
      // The nearest one: every folder around the focused row contains it too.
      const currentItem = document.activeElement?.closest<HTMLElement>('[role="treeitem"]');
      if (!currentItem) return;
      const currentIdx = items.indexOf(currentItem);
      const focusItem = (el: HTMLElement | undefined) => {
        if (!el) return;
        const target = el.querySelector<HTMLElement>(':scope > .files-tree-row > .files-tree-label');
        target?.focus();
      };

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        focusItem(items[currentIdx + 1]);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        focusItem(items[currentIdx - 1]);
      } else if (e.key === 'ArrowRight') {
        const folderId = currentItem.dataset.folderId;
        if (!folderId) return;
        e.preventDefault();
        if (currentItem.getAttribute('aria-expanded') === 'false') {
          onToggleExpand(folderId);
        } else {
          const child = currentItem.querySelector<HTMLElement>(':scope > ul > [role="treeitem"]');
          focusItem(child ?? undefined);
        }
      } else if (e.key === 'ArrowLeft') {
        const folderId = currentItem.dataset.folderId;
        e.preventDefault();
        if (folderId && currentItem.getAttribute('aria-expanded') === 'true') {
          onToggleExpand(folderId);
        } else {
          const parentItem = currentItem.parentElement?.closest<HTMLElement>('[role="treeitem"]');
          focusItem(parentItem ?? undefined);
        }
      }
    },
    [onToggleExpand],
  );

  return (
    <aside className="files-tree-pane" aria-label="Árvore de pastas e arquivos">
      <div className="files-tree-section">
        <div className="files-tree-heading">Acesso rápido</div>
        <button
          type="button"
          className={`files-tree-quick${location.kind === 'all' ? ' is-active' : ''}`}
          onClick={() => onSelectQuickLocation('all')}
        >
          <RowsIcon size={14} />
          <span>Todos os arquivos</span>
          {allCount !== null && <span className="files-tree-count">{allCount}</span>}
        </button>
        <button
          type="button"
          className={`files-tree-quick${location.kind === 'notes' ? ' is-active' : ''}`}
          onClick={() => onSelectQuickLocation('notes')}
        >
          <PageTypeIcon type="note" size={14} />
          <span>Todas as notas</span>
          <span className="files-tree-count">{workspaceNotesCount}</span>
        </button>
        <button
          type="button"
          className={`files-tree-quick${location.kind === 'root' ? ' is-active' : ''}${dragOverTarget === 'tree:root' ? ' is-drop-target' : ''}`}
          onClick={() => onSelectQuickLocation('root')}
          {...getDropProps('tree:root', null)}
        >
          <FolderIcon size={14} />
          <span>Sem pasta</span>
          <span className="files-tree-count">{rootLooseCount}</span>
        </button>
      </div>

      <div className="files-tree-section">
        <div className="files-tree-heading">
          <span>Pastas</span>
          <div className="files-tree-heading-actions">
            {expandedIds.size > 0 && (
              <button
                type="button"
                className="files-tree-collapse-all"
                title="Recolher todas as pastas"
                aria-label="Recolher todas as pastas"
                onClick={onCollapseAll}
              >
                Recolher
              </button>
            )}
            {!readOnly && canCreateFolder && (
              <button
                type="button"
                className="side-icon-btn files-tree-add"
                title="Nova pasta"
                aria-label="Nova pasta na árvore"
                onClick={onStartCreateRootFolder}
              >
                <PlusIcon size={14} />
              </button>
            )}
          </div>
        </div>

        <ul
          ref={treeRef}
          className="files-tree"
          role="tree"
          aria-label="Pastas e conteúdo"
          onKeyDown={onTreeKeyDown}
        >
          {createFolderDraft?.scope === 'tree' && createFolderDraft.parentId === null && (
            <li>
              <InlineFolderDraft
                placeholder="Nome da pasta"
                depth={0}
                onSubmit={(name) => onSubmitCreateFolder(name, null)}
                onCancel={onCancelCreateFolder}
              />
            </li>
          )}
          {rootFolders.length === 0 && !(createFolderDraft?.scope === 'tree' && createFolderDraft.parentId === null) ? (
            <li className="files-tree-empty">Nenhuma pasta ainda</li>
          ) : (
            rootFolders.map((folder) => (
              <TreeFolderBranch
                key={folder.id}
                {...props}
                folder={folder}
                depth={0}
              />
            ))
          )}
        </ul>
      </div>
    </aside>
  );
});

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

function loadExpandedIds(): Set<string> {
  try {
    const raw = localStorage.getItem(EXPANDED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return new Set(parsed.filter((v): v is string => typeof v === 'string'));
  } catch {
    // Ignore storage issues
  }
  return new Set();
}

function saveExpandedIds(ids: Set<string>) {
  try {
    localStorage.setItem(EXPANDED_STORAGE_KEY, JSON.stringify([...ids]));
  } catch {
    // Ignore storage issues
  }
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

/** Windows Explorer–style Files screen with a collapsible folder/note/file tree. */
export function FilesScreen({
  notes,
  workspaceNotes = [],
  folders = [],
  libraryContent = '',
  unlockedIds,
  readOnly,
  onSelectNote,
  onOpenPage,
  onAddFiles,
  onDeleteLibraryMedia,
  onMoveMediaToFolder,
  onRenameMedia,
  onCreateFolder,
  onRenameFolder,
  onMoveFolder,
  onDeleteFolder,
  onCreateNoteInFolder,
  onRenameNote,
  onMoveNote,
  onDeleteNote,
  onNotify,
}: FilesScreenProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { items, missingIds, error } = useWorkspaceMedia(notes, unlockedIds);
  const [query, setQuery] = useState('');
  const [type, setType] = useState<FileGroupId | null>(null);
  const [sort, setSort] = useKept<MediaSort>('pore.files.sort', SORTS, 'newest');
  const [openId, setOpenId] = useState<string | null>(null);
  const [kept, setView] = useKept<FilesView>('pore.files.view', VIEW_IDS, 'list');
  const roomWidth = useRoomWidth(scrollRef);
  const roomy = roomWidth >= PANEL_ROOM;
  const canKeepTreeInPanel = roomWidth >= PANEL_TREE_ROOM;
  const view = kept === 'panel' && !roomy ? 'list' : kept;
  const renderedView = useDeferredValue(view);
  const deferredQuery = useDeferredValue(query);
  const isPending = renderedView !== view || deferredQuery !== query;
  const views = useMemo(() => (roomy ? VIEWS : VIEWS.filter((option) => option.value !== 'panel')), [roomy]);

  const [location, setLocation] = useState<ExplorerLocation>({ kind: 'all' });
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => loadExpandedIds());
  const [desktopTreeOpen, setDesktopTreeOpen] = useState<boolean>(() => loadDesktopTreeOpen());
  const [narrowPanelTreeOpen, setNarrowPanelTreeOpen] = useState<boolean | null>(null);
  const [mobileTreeOpen, setMobileTreeOpen] = useState(false);
  const [createFolderDraft, setCreateFolderDraft] = useState<CreateFolderDraft | null>(null);
  const [renameDraft, setRenameDraft] = useState<RenameDraft | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);
  const dragOverRef = useRef<string | null>(null);

  const isNarrowPanel = view === 'panel' && !canKeepTreeInPanel;
  const effectiveDesktopTreeOpen = isNarrowPanel ? (narrowPanelTreeOpen ?? false) : desktopTreeOpen;

  useEffect(() => {
    if (!isNarrowPanel && narrowPanelTreeOpen !== null) {
      setNarrowPanelTreeOpen(null);
    }
  }, [isNarrowPanel, narrowPanelTreeOpen]);

  const setDragTarget = useCallback((next: string | null) => {
    if (dragOverRef.current === next) return;
    dragOverRef.current = next;
    setDragOverTarget(next);
  }, []);

  const manifest = useMemo(() => parseMediaLibraryManifest(libraryContent), [libraryContent]);
  const validFolderIds = useMemo(() => new Set(folders.map((f) => f.id)), [folders]);
  const folderById = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders]);
  const noteById = useMemo(() => new Map(workspaceNotes.map((n) => [n.id, n])), [workspaceNotes]);

  // If the currently viewed folder gets deleted elsewhere, fall back to all files.
  useEffect(() => {
    if (location.kind === 'folder' && !validFolderIds.has(location.id)) {
      setLocation({ kind: 'all' });
    }
  }, [location, validFolderIds]);

  const activeFolderId = location.kind === 'folder' && validFolderIds.has(location.id) ? location.id : null;
  const activeFolder = activeFolderId ? folderById.get(activeFolderId) ?? null : null;

  const toggleExpand = useCallback((folderId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      saveExpandedIds(next);
      return next;
    });
  }, []);

  const ensureExpanded = useCallback((folderId: string) => {
    setExpandedIds((prev) => {
      if (prev.has(folderId)) return prev;
      const next = new Set(prev);
      next.add(folderId);
      saveExpandedIds(next);
      return next;
    });
  }, []);

  const collapseAll = useCallback(() => {
    setExpandedIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<string>();
      saveExpandedIds(next);
      return next;
    });
  }, []);

  const toggleDesktopTree = useCallback(() => {
    if (isNarrowPanel) {
      setNarrowPanelTreeOpen((cur) => !(cur ?? false));
      return;
    }
    setDesktopTreeOpen((cur) => {
      const next = !cur;
      saveDesktopTreeOpen(next);
      return next;
    });
  }, [isNarrowPanel]);

  // Precompute effective folder for every note once (inheriting from parent page if missing).
  const noteFolderMap = useMemo(() => {
    const map = new Map<string, string | null>();
    const resolve = (note: Note): string | null => {
      if (map.has(note.id)) return map.get(note.id)!;
      const seen = new Set<string>();
      let cur: Note | undefined = note;
      let resolved: string | null = null;
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        if (map.has(cur.id)) {
          resolved = map.get(cur.id)!;
          break;
        }
        if (cur.folderId && validFolderIds.has(cur.folderId)) {
          resolved = cur.folderId;
          break;
        }
        cur = cur.parentId ? noteById.get(cur.parentId) : undefined;
      }
      map.set(note.id, resolved);
      return resolved;
    };
    for (const note of workspaceNotes) resolve(note);
    return map;
  }, [noteById, validFolderIds, workspaceNotes]);

  // All workspace files with synced display-name overrides applied.
  const all = useMemo(() => {
    if (!items) return null;
    const files = listWorkspaceFiles(items);
    if (Object.keys(manifest.names).length === 0) return files;
    return files.map((item) => {
      const customName = manifest.names[item.id];
      return customName && !item.encrypted ? { ...item, name: customName } : item;
    });
  }, [items, manifest.names]);

  const mediaById = useMemo(() => {
    const map = new Map<string, MediaDiagnosticItem>();
    for (const item of all ?? []) map.set(item.id, item);
    return map;
  }, [all]);

  const mediaFolderMap = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const item of all ?? []) {
      const page = item.referencedByNotes[0];
      const pageFolder = page ? noteFolderMap.get(page.id) ?? null : null;
      map.set(item.id, resolveLibraryFolder(manifest, item.id, validFolderIds, pageFolder));
    }
    return map;
  }, [all, manifest, noteFolderMap, validFolderIds]);

  const books = useMemo(() => {
    const byNote = new Map<string, BookNoteSummary>();
    for (const note of notes) {
      const info = getBookSummaryFromNote(note, unlockedIds);
      if (info) byNote.set(note.id, info);
    }
    return byNote;
  }, [notes, unlockedIds]);

  const foldersByParent = useMemo(() => {
    const map = new Map<string | null, WorkspaceFolder[]>();
    for (const f of folders) {
      const parentKey = f.parentId && validFolderIds.has(f.parentId) ? f.parentId : null;
      const list = map.get(parentKey) ?? [];
      list.push(f);
      map.set(parentKey, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
    }
    return map;
  }, [folders, validFolderIds]);

  const notesByFolder = useMemo(() => {
    const map = new Map<string | null, Note[]>();
    for (const note of workspaceNotes) {
      const fid = noteFolderMap.get(note.id) ?? null;
      const list = map.get(fid) ?? [];
      list.push(note);
      map.set(fid, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => b.updatedAt - a.updatedAt);
    }
    return map;
  }, [noteFolderMap, workspaceNotes]);

  const filesByFolder = useMemo(() => {
    const map = new Map<string | null, MediaDiagnosticItem[]>();
    for (const item of all ?? []) {
      const fid = mediaFolderMap.get(item.id) ?? null;
      const list = map.get(fid) ?? [];
      list.push(item);
      map.set(fid, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
    }
    return map;
  }, [all, mediaFolderMap]);

  // Precompute recursive counts for each folder badge in the tree.
  const folderItemCounts = useMemo(() => {
    const counts = new Map<string, number>();
    const visit = (folderId: string, seen: Set<string>): number => {
      if (counts.has(folderId)) return counts.get(folderId)!;
      if (seen.has(folderId)) return 0;
      seen.add(folderId);
      let total = (notesByFolder.get(folderId)?.length ?? 0) + (filesByFolder.get(folderId)?.length ?? 0);
      for (const child of foldersByParent.get(folderId) ?? []) {
        total += visit(child.id, seen);
      }
      counts.set(folderId, total);
      return total;
    };
    for (const f of folders) visit(f.id, new Set());
    return counts;
  }, [filesByFolder, folders, foldersByParent, notesByFolder]);

  // Flattened folder list for "Mover para pasta…" submenus.
  const flatFolders = useMemo(() => {
    const result: { folder: WorkspaceFolder; depth: number }[] = [];
    const walk = (parentId: string | null, depth: number, seen: Set<string>) => {
      for (const folder of foldersByParent.get(parentId) ?? []) {
        if (seen.has(folder.id)) continue;
        seen.add(folder.id);
        result.push({ folder, depth });
        walk(folder.id, depth + 1, seen);
      }
    };
    walk(null, 0, new Set());
    return result;
  }, [foldersByParent]);

  const totalBytes = useMemo(
    () => (all ?? []).reduce((sum, item) => sum + Math.max(0, item.size || 0), 0),
    [all],
  );

  const scopeBaseFiles = useMemo(() => {
    if (location.kind === 'notes') return [];
    if (location.kind === 'all') return all ?? [];
    if (location.kind === 'root') return filesByFolder.get(null) ?? [];
    return filesByFolder.get(location.id) ?? [];
  }, [all, filesByFolder, location]);

  const scopeKinds = useMemo(() => {
    const byKind = new Map<FileGroupId, { count: number; bytes: number }>();
    for (const item of scopeBaseFiles) {
      const id = fileGroupOf(item);
      const cur = byKind.get(id) ?? { count: 0, bytes: 0 };
      cur.count += 1;
      cur.bytes += Math.max(0, item.size || 0);
      byKind.set(id, cur);
    }
    return FILE_GROUP_ORDER
      .map((id) => ({ id, ...(byKind.get(id) ?? { count: 0, bytes: 0 }) }))
      .filter((kind) => kind.count > 0);
  }, [scopeBaseFiles]);

  const activeType = scopeKinds.some((kind) => kind.id === type) ? type : null;
  const scopeTotalBytes = useMemo(
    () => scopeKinds.reduce((sum, kind) => sum + kind.bytes, 0),
    [scopeKinds],
  );

  // Scoped items for the right-hand explorer pane.
  const scopeFolders = useMemo(() => {
    if (location.kind === 'notes' || (location.kind === 'all' && activeType)) return [];
    const q = deferredQuery.trim();
    const list =
      location.kind === 'folder'
        ? foldersByParent.get(location.id) ?? []
        : foldersByParent.get(null) ?? [];
    if (!q) return list;
    return list.filter((f) => matchesSearch(f.name, q));
  }, [activeType, deferredQuery, foldersByParent, location]);

  const scopeNotes = useMemo(() => {
    if (location.kind === 'all') return [];
    const base =
      location.kind === 'notes'
        ? workspaceNotes
        : location.kind === 'root'
          ? notesByFolder.get(null) ?? []
          : notesByFolder.get(location.id) ?? [];
    const q = deferredQuery.trim();
    const filtered = q ? base.filter((n) => matchesSearch(shownTitle(n, unlockedIds), q)) : base;
    const copy = [...filtered];
    if (sort === 'name') {
      return copy.sort((a, b) =>
        shownTitle(a, unlockedIds).localeCompare(shownTitle(b, unlockedIds), 'pt-BR', { sensitivity: 'base' }),
      );
    }
    if (sort === 'oldest') return copy.sort((a, b) => a.updatedAt - b.updatedAt);
    return copy.sort((a, b) => b.updatedAt - a.updatedAt);
  }, [deferredQuery, location, notesByFolder, sort, unlockedIds, workspaceNotes]);

  const visibleFiles = useMemo(() => {
    if (location.kind === 'notes') return [];
    return sortMedia(
      filterMedia(scopeBaseFiles, deferredQuery).filter((item) => !activeType || fileGroupOf(item) === activeType),
      sort,
    );
  }, [activeType, deferredQuery, location.kind, scopeBaseFiles, sort]);

  const viewable = useMemo(
    () =>
      visibleFiles.filter(
        (item) =>
          !item.encrypted &&
          fileGroupOf(item) !== 'books' &&
          !item.referencedByNotes.some((ref) => books.has(ref.id)),
      ),
    [books, visibleFiles],
  );
  const openIndex = openId ? viewable.findIndex((item) => item.id === openId) : -1;

  const breadcrumbs = useMemo(
    () => (activeFolder ? getFolderPath(folders, activeFolder.id) : []),
    [activeFolder, folders],
  );

  // Move validation and execution (blocks folder self/descendant cycles).
  const canDropInto = useCallback(
    (item: DragItem, targetFolderId: string | null): boolean => {
      if (readOnly) return false;
      if (item.kind === 'folder') {
        if (!onMoveFolder) return false;
        if (targetFolderId === item.id) return false;
        const folder = folderById.get(item.id);
        if (!folder) return false;
        const currentParent = folder.parentId && validFolderIds.has(folder.parentId) ? folder.parentId : null;
        if (currentParent === targetFolderId) return false;
        if (targetFolderId && getFolderDescendantIds(folders, item.id).includes(targetFolderId)) return false;
        return true;
      }
      if (item.kind === 'note') {
        if (!onMoveNote) return false;
        if (!noteById.has(item.id)) return false;
        return (noteFolderMap.get(item.id) ?? null) !== targetFolderId;
      }
      if (!onMoveMediaToFolder) return false;
      if (!mediaById.has(item.id)) return false;
      return (mediaFolderMap.get(item.id) ?? null) !== targetFolderId;
    },
    [
      folderById,
      folders,
      mediaById,
      mediaFolderMap,
      noteById,
      noteFolderMap,
      onMoveFolder,
      onMoveMediaToFolder,
      onMoveNote,
      readOnly,
      validFolderIds,
    ],
  );

  const performMove = useCallback(
    (item: DragItem, targetFolderId: string | null) => {
      if (!canDropInto(item, targetFolderId)) return;
      if (item.kind === 'folder') onMoveFolder?.(item.id, targetFolderId);
      else if (item.kind === 'note') onMoveNote?.(item.id, targetFolderId);
      else onMoveMediaToFolder?.(item.id, targetFolderId);
      if (targetFolderId) ensureExpanded(targetFolderId);
    },
    [canDropInto, ensureExpanded, onMoveFolder, onMoveMediaToFolder, onMoveNote],
  );

  const handleStartDrag = useCallback(
    (item: DragItem, e: DragEvent<HTMLElement>) => {
      if (readOnly) return;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData(EXPLORER_DND_MIME, JSON.stringify(item));
    },
    [readOnly],
  );

  const getDropProps = useCallback(
    (targetKey: string, targetFolderId: string | null): DropEventHandlers => ({
      onDragOver: (e: DragEvent<HTMLElement>) => {
        if (readOnly || !hasExplorerDrag(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setDragTarget(targetKey);
      },
      onDragLeave: (e: DragEvent<HTMLElement>) => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) {
          if (dragOverRef.current === targetKey) setDragTarget(null);
        }
      },
      onDrop: (e: DragEvent<HTMLElement>) => {
        if (!hasExplorerDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
        setDragTarget(null);
        const dragged = readDragItem(e);
        if (dragged) performMove(dragged, targetFolderId);
      },
    }),
    [performMove, readOnly, setDragTarget],
  );

  const getMoveSubmenu = useCallback(
    (item: DragItem): MenuEntry | null => {
      if (readOnly) return null;
      const entries: MenuEntry[] = [
        { id: null as string | null, label: 'Sem pasta (Raiz)' },
        ...flatFolders.map(({ folder, depth }) => ({ id: folder.id, label: `${'  '.repeat(depth)}${folder.name}` })),
      ]
        .filter((place) => canDropInto(item, place.id))
        .map((place) => ({
          label: place.label,
          icon: <FolderIcon size={14} />,
          onSelect: () => performMove(item, place.id),
        }));
      if (entries.length === 0) return null;
      return {
        label: 'Mover para pasta…',
        icon: <FolderOpenIcon size={14} />,
        submenu: entries,
      };
    },
    [canDropInto, flatFolders, performMove, readOnly],
  );

  const handleCreateFolderSubmit = useCallback(
    (name: string, parentId: string | null) => {
      setCreateFolderDraft(null);
      if (!onCreateFolder) return;
      onCreateFolder(name, parentId);
      if (parentId) ensureExpanded(parentId);
    },
    [ensureExpanded, onCreateFolder],
  );

  const handleCancelCreateFolder = useCallback(() => {
    setCreateFolderDraft(null);
  }, []);

  const handleStartCreateRootFolder = useCallback(() => {
    setCreateFolderDraft({ parentId: null, scope: 'tree' });
  }, []);

  const handleClearRename = useCallback(() => {
    setRenameDraft(null);
  }, []);

  const handleFinishRenameFolder = useCallback(
    (folder: WorkspaceFolder, next: string | null) => {
      setRenameDraft(null);
      if (next && next !== folder.name) onRenameFolder?.(folder.id, next);
    },
    [onRenameFolder],
  );

  const handleFinishRenameNote = useCallback(
    (note: Note, currentTitle: string, next: string | null) => {
      setRenameDraft(null);
      if (next && next !== currentTitle) onRenameNote?.(note.id, next);
    },
    [onRenameNote],
  );

  const handleFinishRenameFile = useCallback(
    (item: MediaDiagnosticItem, next: string | null) => {
      setRenameDraft(null);
      if (next && next !== item.name) void onRenameMedia?.(item, next);
    },
    [onRenameMedia],
  );

  const handleStartRenameFileMain = useCallback((id: string) => {
    setRenameDraft({ kind: 'file', id, scope: 'main' });
  }, []);

  const handleStartRenameFolderMain = useCallback((id: string) => {
    setRenameDraft({ kind: 'folder', id, scope: 'main' });
  }, []);

  const handleStartRenameNoteMain = useCallback((id: string) => {
    setRenameDraft({ kind: 'note', id, scope: 'main' });
  }, []);

  const handleOpenFolderFromMain = useCallback(
    (id: string) => {
      ensureExpanded(id);
      setLocation({ kind: 'folder', id });
    },
    [ensureExpanded],
  );

  const handleSelectFolderLocation = useCallback((folderId: string) => {
    setLocation({ kind: 'folder', id: folderId });
    setMobileTreeOpen(false);
  }, []);

  const handleSelectQuickLocation = useCallback((kind: 'all' | 'notes' | 'root') => {
    setLocation({ kind });
    setMobileTreeOpen(false);
  }, []);

  const handleOpenFile = useCallback((id: string) => {
    setOpenId(id);
  }, []);

  const handleCreateNoteAction = useCallback(
    (folderId: string | null) => {
      if (!onCreateNoteInFolder) return;
      const created = onCreateNoteInFolder(folderId);
      if (folderId) {
        ensureExpanded(folderId);
        setLocation({ kind: 'folder', id: folderId });
      } else if (location.kind === 'all') {
        setLocation({ kind: 'root' });
      }
      if (!created || !created.id) return;
      // The panel lists files only, so there the new note opens instead of waiting for a name.
      if (view === 'panel') onSelectNote(created.id);
      else setRenameDraft({ kind: 'note', id: created.id, scope: 'main' });
    },
    [ensureExpanded, location.kind, onCreateNoteInFolder, onSelectNote, view],
  );

  /** Asks for the name of a new folder where it is going to show up. */
  const handleStartCreateFolder = useCallback(
    (parentId: string | null) => {
      if (view === 'panel') {
        // The panel lists files only: the folder is named and shown in the tree.
        if (isNarrowPanel) setNarrowPanelTreeOpen(true);
        else setDesktopTreeOpen(true);
        if (parentId) for (const step of getFolderPath(folders, parentId)) ensureExpanded(step.id);
        setCreateFolderDraft({ parentId, scope: 'tree' });
        return;
      }
      setQuery('');
      setType(null);
      if (parentId) setLocation({ kind: 'folder', id: parentId });
      else if (location.kind === 'notes') setLocation({ kind: 'root' });
      setCreateFolderDraft({ parentId, scope: 'main' });
    },
    [ensureExpanded, folders, isNarrowPanel, location.kind, view],
  );

  const getFolderEntries = useCallback(
    (folder: WorkspaceFolder, scope: 'tree' | 'main'): (MenuEntry | false | null)[] => [
      {
        label: 'Abrir',
        icon: <FolderOpenIcon size={14} />,
        onSelect: () => {
          setLocation({ kind: 'folder', id: folder.id });
          setMobileTreeOpen(false);
        },
      },
      !readOnly && Boolean(onCreateFolder) && {
        label: 'Nova subpasta',
        icon: <FolderPlusIcon size={14} />,
        onSelect: () => {
          ensureExpanded(folder.id);
          if (scope === 'tree') setCreateFolderDraft({ parentId: folder.id, scope });
          else handleStartCreateFolder(folder.id);
        },
      },
      !readOnly && Boolean(onCreateNoteInFolder) && {
        label: 'Nova nota aqui',
        icon: <FilePlusIcon size={14} />,
        onSelect: () => handleCreateNoteAction(folder.id),
      },
      !readOnly && Boolean(onRenameFolder) && {
        label: 'Renomear',
        icon: <EditIcon size={14} />,
        onSelect: () => setRenameDraft({ kind: 'folder', id: folder.id, scope }),
      },
      getMoveSubmenu({ kind: 'folder', id: folder.id }),
      !readOnly && Boolean(onDeleteFolder) && {
        label: 'Excluir pasta',
        icon: <TrashIcon size={14} />,
        danger: true,
        onSelect: () => onDeleteFolder?.(folder.id),
      },
    ],
    [
      ensureExpanded,
      getMoveSubmenu,
      handleCreateNoteAction,
      handleStartCreateFolder,
      onCreateFolder,
      onCreateNoteInFolder,
      onDeleteFolder,
      onRenameFolder,
      readOnly,
    ],
  );

  const getNoteEntries = useCallback(
    (note: Note, scope: 'tree' | 'main'): (MenuEntry | false | null)[] => {
      const titleHidden = Boolean(note.lock?.hideTitle && !unlockedIds.has(note.id));
      return [
        {
          label: 'Abrir nota',
          icon: <EyeIcon size={14} />,
          onSelect: () => onSelectNote(note.id),
        },
        !readOnly && !titleHidden && Boolean(onRenameNote) && {
          label: 'Renomear',
          icon: <EditIcon size={14} />,
          onSelect: () => setRenameDraft({ kind: 'note', id: note.id, scope }),
        },
        getMoveSubmenu({ kind: 'note', id: note.id }),
        !readOnly && Boolean(onDeleteNote) && {
          label: 'Excluir',
          icon: <TrashIcon size={14} />,
          danger: true,
          onSelect: () => onDeleteNote?.(note.id),
        },
      ];
    },
    [getMoveSubmenu, onDeleteNote, onRenameNote, onSelectNote, readOnly, unlockedIds],
  );

  const rootFolders = foldersByParent.get(null) ?? [];
  const rootLooseCount = (notesByFolder.get(null)?.length ?? 0) + (filesByFolder.get(null)?.length ?? 0);
  const totalScopeItems = scopeFolders.length + scopeNotes.length + visibleFiles.length;
  const resetKey = `${location.kind}:${location.kind === 'folder' ? location.id : ''}:${renderedView}:${sort}:${deferredQuery.trim()}:${activeType ?? ''}`;
  const { limit, remaining, showMore } = useProgressiveLimit(totalScopeItems, resetKey);

  const shownFolders = scopeFolders.slice(0, limit);
  const notesBudget = Math.max(0, limit - shownFolders.length);
  const shownNotes = scopeNotes.slice(0, notesBudget);
  const filesBudget = Math.max(0, notesBudget - shownNotes.length);
  const shownFiles = visibleFiles.slice(0, filesBudget);

  const hasAnyItemsHere = totalScopeItems > 0;
  const showMainCreateDraft = createFolderDraft?.scope === 'main' && createFolderDraft.parentId === activeFolderId;
  const isFiltered = Boolean(deferredQuery.trim() || activeType);
  const summaryText = !all
    ? 'Lendo arquivos…'
    : `${plural(all.length, 'arquivo', 'arquivos')} · ${plural(workspaceNotes.length, 'nota', 'notas')}${totalBytes > 0 ? ` · ${formatFileSize(totalBytes)}` : ''}`;

  const canMoveFolder = Boolean(onMoveFolder);
  const canRenameFolder = Boolean(onRenameFolder);
  const canMoveNote = Boolean(onMoveNote);
  const canRenameNote = Boolean(onRenameNote);
  const canMoveMedia = Boolean(onMoveMediaToFolder);
  const canRenameMedia = Boolean(onRenameMedia);

  const explorerClassName = `files-explorer${mobileTreeOpen ? ' is-tree-open' : ''}${effectiveDesktopTreeOpen ? '' : ' is-tree-collapsed'}`;

  return (
    <LibraryFrame
      title="Arquivos"
      summary={summaryText}
      className="files-screen-library"
      query={query}
      onQuery={setQuery}
      searchLabel="Buscar por nome ou origem"
      searchHint="Buscar arquivo ou nota…"
      view={view}
      views={views}
      onView={(next) => {
        if (next === view) return;
        setView(next);
      }}
      fixed={renderedView === 'panel' && visibleFiles.length > 0}
      viewLabel={MEDIA_SORT_LABELS[sort]}
      viewMenu={() => [
        { kind: 'label', label: 'Ordem' },
        ...SORTS.map((key) => ({
          label: MEDIA_SORT_LABELS[key],
          checked: key === sort,
          onSelect: () => setSort(key),
        })),
      ]}
      addLabel="Adicionar arquivos"
      dropHint={
        activeFolder
          ? `Os arquivos entram direto na pasta "${activeFolder.name}".`
          : 'Os arquivos ficam salvos na sua biblioteca; livros vão para a estante.'
      }
      readOnly={readOnly}
      onAddFiles={(files) => onAddFiles(files, activeFolderId)}
      scrollRef={scrollRef}
    >
      {(openPicker) => (
        <>
          <MissingMediaBanner missingIds={missingIds} />

          <div className={explorerClassName}>
            <FilesTreePane
              rootFolders={rootFolders}
              allCount={all ? all.length : null}
              workspaceNotesCount={workspaceNotes.length}
              rootLooseCount={rootLooseCount}
              expandedIds={expandedIds}
              location={location}
              dragOverTarget={dragOverTarget}
              renameDraft={renameDraft}
              createFolderDraft={createFolderDraft}
              foldersByParent={foldersByParent}
              notesByFolder={notesByFolder}
              filesByFolder={filesByFolder}
              folderItemCounts={folderItemCounts}
              books={books}
              unlockedIds={unlockedIds}
              readOnly={readOnly}
              canCreateFolder={Boolean(onCreateFolder)}
              canMoveFolder={canMoveFolder}
              canRenameFolder={canRenameFolder}
              canMoveNote={canMoveNote}
              canMoveMedia={canMoveMedia}
              canRenameMedia={canRenameMedia}
              onSelectQuickLocation={handleSelectQuickLocation}
              onStartCreateRootFolder={handleStartCreateRootFolder}
              onCollapseAll={collapseAll}
              onToggleExpand={toggleExpand}
              onSelectFolderLocation={handleSelectFolderLocation}
              onStartRename={setRenameDraft}
              onClearRename={handleClearRename}
              onFinishRenameFolder={handleFinishRenameFolder}
              onFinishRenameNote={handleFinishRenameNote}
              onFinishRenameFile={handleFinishRenameFile}
              onSubmitCreateFolder={handleCreateFolderSubmit}
              onCancelCreateFolder={handleCancelCreateFolder}
              onOpenFile={handleOpenFile}
              onSelectNote={onSelectNote}
              onOpenPage={onOpenPage}
              onDeleteMedia={onDeleteLibraryMedia}
              getMoveSubmenu={getMoveSubmenu}
              getFolderEntries={getFolderEntries}
              getNoteEntries={getNoteEntries}
              onStartDrag={handleStartDrag}
              getDropProps={getDropProps}
              onNotify={onNotify}
            />

            <div className="files-explorer-main">
              <div className="files-explorer-bar">
                <button
                  type="button"
                  className={`side-icon-btn files-tree-desktop-toggle${effectiveDesktopTreeOpen ? ' is-active' : ''}`}
                  aria-pressed={effectiveDesktopTreeOpen}
                  title={effectiveDesktopTreeOpen ? 'Ocultar painel de pastas' : 'Mostrar painel de pastas'}
                  aria-label={effectiveDesktopTreeOpen ? 'Ocultar painel de pastas' : 'Mostrar painel de pastas'}
                  onClick={toggleDesktopTree}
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

                {activeFolder && (
                  <button
                    type="button"
                    className="side-icon-btn files-up-btn"
                    title="Subir um nível"
                    aria-label="Subir um nível"
                    onClick={() => {
                      const parent = activeFolder.parentId && validFolderIds.has(activeFolder.parentId) ? activeFolder.parentId : null;
                      setLocation(parent ? { kind: 'folder', id: parent } : { kind: 'root' });
                    }}
                  >
                    <ArrowUpIcon size={14} />
                  </button>
                )}

                <nav className="files-breadcrumbs" aria-label="Caminho atual">
                  <button
                    type="button"
                    className={`files-crumb${location.kind === 'all' ? ' is-current' : ''}${dragOverTarget === 'crumb:root' ? ' is-drop-target' : ''}`}
                    onClick={() => setLocation({ kind: 'all' })}
                    {...getDropProps('crumb:root', null)}
                  >
                    Arquivos
                  </button>
                  {location.kind === 'notes' && (
                    <>
                      <ChevronRightIcon size={12} className="files-crumb-sep" />
                      <span className="files-crumb is-current">Todas as notas</span>
                    </>
                  )}
                  {location.kind === 'root' && (
                    <>
                      <ChevronRightIcon size={12} className="files-crumb-sep" />
                      <span className="files-crumb is-current">Sem pasta</span>
                    </>
                  )}
                  {breadcrumbs.map((crumb, idx) => {
                    const isLast = idx === breadcrumbs.length - 1;
                    const dropKey = `crumb:${crumb.id}`;
                    return (
                      <span key={crumb.id} className="files-crumb-seg">
                        <ChevronRightIcon size={12} className="files-crumb-sep" />
                        <button
                          type="button"
                          className={`files-crumb${isLast ? ' is-current' : ''}${dragOverTarget === dropKey ? ' is-drop-target' : ''}`}
                          onClick={() => setLocation({ kind: 'folder', id: crumb.id })}
                          {...getDropProps(dropKey, crumb.id)}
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
                        title={activeFolder ? `Nova subpasta em ${activeFolder.name}` : 'Nova pasta'}
                        aria-label="Nova pasta"
                        onClick={() => handleStartCreateFolder(activeFolderId)}
                      >
                        <FolderPlusIcon size={14} />
                        <span>Nova pasta</span>
                      </button>
                    )}
                    {onCreateNoteInFolder && (
                      <button
                        type="button"
                        className="library-ghost-btn"
                        title={activeFolder ? `Nova nota em ${activeFolder.name}` : 'Nova nota'}
                        aria-label="Nova nota"
                        onClick={() => handleCreateNoteAction(activeFolderId)}
                      >
                        <FilePlusIcon size={14} />
                        <span>Nova nota</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {all && scopeKinds.length > 1 && (
                <div className="files-space">
                  {location.kind === 'all' && renderedView !== 'panel' && (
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
                          style={{ ...fileTint(kind.id), flexGrow: Math.max(kind.bytes, scopeTotalBytes * 0.004) }}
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
                      <span className="media-chip-count">{scopeBaseFiles.length}</span>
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

              {error ? (
                <EmptyLibrary title="Não foi possível ler os arquivos" hint="Feche e abra o pore. para tentar de novo." />
              ) : !all ? null : !hasAnyItemsHere && !showMainCreateDraft ? (
                isFiltered ? (
                  <EmptyLibrary
                    title="Nada com essa busca"
                    hint={
                      activeType
                        ? `Só foram procurados arquivos do tipo ${FILE_GROUP_LABELS[activeType]}.`
                        : 'Tente outra parte do nome ou da origem.'
                    }
                    action="Limpar filtros"
                    onAction={() => {
                      setQuery('');
                      setType(null);
                    }}
                  />
                ) : location.kind === 'folder' && activeFolder ? (
                  <EmptyLibrary
                    art="blank-page"
                    title={`Pasta "${activeFolder.name}" vazia`}
                    hint="Crie subpastas, notas ou adicione arquivos direto nesta pasta."
                    action={readOnly ? undefined : 'Adicionar arquivos'}
                    onAction={readOnly ? undefined : openPicker}
                  />
                ) : location.kind === 'notes' ? (
                  <EmptyLibrary
                    art="blank-page"
                    title="Nenhuma nota ainda"
                    hint="Crie uma nota aqui ou organize suas páginas existentes em pastas."
                    action={readOnly || !onCreateNoteInFolder ? undefined : 'Nova nota'}
                    onAction={readOnly || !onCreateNoteInFolder ? undefined : () => handleCreateNoteAction(null)}
                  />
                ) : (
                  <EmptyLibrary
                    art="blank-page"
                    title="Nenhum arquivo ainda"
                    hint="Adicione arquivos direto aqui ou anexe em qualquer página: livros, PDFs, planilhas, slides, áudios, vídeos e código."
                    action={readOnly ? undefined : 'Adicionar arquivos'}
                    onAction={readOnly ? undefined : openPicker}
                  />
                )
              ) : (
                <div className={`media-content${isPending ? ' is-pending' : ''}`}>
                  {renderedView === 'panel' && visibleFiles.length > 0 ? (
                    <FilesPanel
                      files={visibleFiles}
                      books={books}
                      resetKey={resetKey}
                      readOnly={readOnly}
                      renamingId={
                        renameDraft?.kind === 'file' && renameDraft.scope === 'main' ? renameDraft.id : null
                      }
                      canRename={canRenameMedia}
                      canDrag={canMoveMedia}
                      onOpenFile={handleOpenFile}
                      onStartRenameFile={handleStartRenameFileMain}
                      onFinishRenameFile={handleFinishRenameFile}
                      onSelectNote={onSelectNote}
                      onOpenPage={onOpenPage}
                      onDelete={onDeleteLibraryMedia}
                      getMoveSubmenu={getMoveSubmenu}
                      onStartDrag={handleStartDrag}
                      onNotify={onNotify}
                    />
                  ) : renderedView === 'grid' ? (
                    <>
                      <ul className="files-grid">
                        {showMainCreateDraft && (
                          <li className="explorer-tile explorer-tile--folder">
                            <div className="explorer-tile-look" aria-hidden="true">
                              <FolderIcon size={36} />
                            </div>
                            <div className="file-tile-foot">
                              <span className="file-row-main">
                                <InlineFolderDraft
                                  bare
                                  placeholder={activeFolder ? 'Nome da subpasta' : 'Nome da pasta'}
                                  onSubmit={(name) => handleCreateFolderSubmit(name, activeFolderId)}
                                  onCancel={handleCancelCreateFolder}
                                />
                              </span>
                            </div>
                          </li>
                        )}
                        {shownFolders.map((folder) => (
                          <ExplorerFolderTile
                            key={`folder-tile-${folder.id}`}
                            folder={folder}
                            count={folderItemCounts.get(folder.id) ?? 0}
                            readOnly={readOnly}
                            isRenaming={
                              renameDraft?.kind === 'folder' &&
                              renameDraft.id === folder.id &&
                              renameDraft.scope === 'main'
                            }
                            isDropTarget={dragOverTarget === `tile:${folder.id}`}
                            canDrag={canMoveFolder}
                            canRename={canRenameFolder}
                            onOpenFolder={handleOpenFolderFromMain}
                            onStartRenameFolder={handleStartRenameFolderMain}
                            onFinishRenameFolder={handleFinishRenameFolder}
                            onStartDrag={handleStartDrag}
                            dropProps={getDropProps(`tile:${folder.id}`, folder.id)}
                            getFolderEntries={getFolderEntries}
                          />
                        ))}
                        {shownNotes.map((note) => {
                          const title = shownTitle(note, unlockedIds);
                          const folderId = noteFolderMap.get(note.id) ?? null;
                          const folderLabel = folderId ? folderById.get(folderId)?.name ?? 'Pasta' : 'Sem pasta';
                          return (
                            <ExplorerNoteTile
                              key={`note-tile-${note.id}`}
                              note={note}
                              title={title}
                              folderId={folderId}
                              folderLabel={folderLabel}
                              readOnly={readOnly}
                              isRenaming={
                                renameDraft?.kind === 'note' &&
                                renameDraft.id === note.id &&
                                renameDraft.scope === 'main'
                              }
                              canDrag={canMoveNote}
                              canRename={canRenameNote && !(note.lock?.hideTitle && !unlockedIds.has(note.id))}
                              onSelectNote={onSelectNote}
                              onOpenFolder={handleOpenFolderFromMain}
                              onStartRenameNote={handleStartRenameNoteMain}
                              onFinishRenameNote={handleFinishRenameNote}
                              onStartDrag={handleStartDrag}
                              getNoteEntries={getNoteEntries}
                            />
                          );
                        })}
                        {shownFiles.map((item) => {
                          const owner = item.referencedByNotes.find((ref) => books.has(ref.id));
                          return (
                            <FileTile
                              key={item.id}
                              item={item}
                              book={owner ? books.get(owner.id) ?? null : null}
                              readOnly={readOnly}
                              renaming={
                                renameDraft?.kind === 'file' &&
                                renameDraft.id === item.id &&
                                renameDraft.scope === 'main'
                              }
                              canRename={canRenameMedia}
                              canDrag={canMoveMedia}
                              onOpenFile={handleOpenFile}
                              onStartRenameFile={handleStartRenameFileMain}
                              onFinishRenameFile={handleFinishRenameFile}
                              onSelectNote={onSelectNote}
                              onOpenPage={onOpenPage}
                              onDelete={onDeleteLibraryMedia}
                              getMoveSubmenu={getMoveSubmenu}
                              onStartDrag={handleStartDrag}
                              onNotify={onNotify}
                            />
                          );
                        })}
                      </ul>
                      <LoadMoreSentinel remaining={remaining} onMore={showMore} />
                    </>
                  ) : (
                    <div className="files-table">
                      <MediaColumns sort={sort} onSort={setSort} />
                      <ul className="files-list files-explorer-list">
                        {showMainCreateDraft && (
                          <li className="explorer-row explorer-row--folder">
                            <span className="explorer-glyph explorer-glyph--folder" aria-hidden="true">
                              <FolderIcon size={20} />
                            </span>
                            <span className="explorer-row-main">
                              <InlineFolderDraft
                                bare
                                placeholder={activeFolder ? 'Nome da subpasta' : 'Nome da pasta'}
                                onSubmit={(name) => handleCreateFolderSubmit(name, activeFolderId)}
                                onCancel={handleCancelCreateFolder}
                              />
                            </span>
                          </li>
                        )}
                        {shownFolders.map((folder) => (
                          <ExplorerFolderRow
                            key={`folder-${folder.id}`}
                            folder={folder}
                            count={folderItemCounts.get(folder.id) ?? 0}
                            readOnly={readOnly}
                            isRenaming={
                              renameDraft?.kind === 'folder' &&
                              renameDraft.id === folder.id &&
                              renameDraft.scope === 'main'
                            }
                            isDropTarget={dragOverTarget === `row:${folder.id}`}
                            canDrag={canMoveFolder}
                            canRename={canRenameFolder}
                            onOpenFolder={handleOpenFolderFromMain}
                            onStartRenameFolder={handleStartRenameFolderMain}
                            onFinishRenameFolder={handleFinishRenameFolder}
                            onStartDrag={handleStartDrag}
                            dropProps={getDropProps(`row:${folder.id}`, folder.id)}
                            getFolderEntries={getFolderEntries}
                          />
                        ))}
                        {shownNotes.map((note) => {
                          const title = shownTitle(note, unlockedIds);
                          const folderId = noteFolderMap.get(note.id) ?? null;
                          const folderLabel = folderId ? folderById.get(folderId)?.name ?? 'Pasta' : 'Sem pasta';
                          return (
                            <ExplorerNoteRow
                              key={`note-${note.id}`}
                              note={note}
                              title={title}
                              folderId={folderId}
                              folderLabel={folderLabel}
                              readOnly={readOnly}
                              isRenaming={
                                renameDraft?.kind === 'note' &&
                                renameDraft.id === note.id &&
                                renameDraft.scope === 'main'
                              }
                              canDrag={canMoveNote}
                              canRename={canRenameNote && !(note.lock?.hideTitle && !unlockedIds.has(note.id))}
                              onSelectNote={onSelectNote}
                              onOpenFolder={handleOpenFolderFromMain}
                              onStartRenameNote={handleStartRenameNoteMain}
                              onFinishRenameNote={handleFinishRenameNote}
                              onStartDrag={handleStartDrag}
                              getNoteEntries={getNoteEntries}
                            />
                          );
                        })}
                        {shownFiles.map((item) => {
                          const owner = item.referencedByNotes.find((ref) => books.has(ref.id));
                          return (
                            <FileRow
                              key={item.id}
                              item={item}
                              book={owner ? books.get(owner.id) ?? null : null}
                              readOnly={readOnly}
                              renaming={
                                renameDraft?.kind === 'file' &&
                                renameDraft.id === item.id &&
                                renameDraft.scope === 'main'
                              }
                              canRename={canRenameMedia}
                              canDrag={canMoveMedia}
                              onOpenFile={handleOpenFile}
                              onStartRenameFile={handleStartRenameFileMain}
                              onFinishRenameFile={handleFinishRenameFile}
                              onSelectNote={onSelectNote}
                              onOpenPage={onOpenPage}
                              onDelete={onDeleteLibraryMedia}
                              getMoveSubmenu={getMoveSubmenu}
                              onStartDrag={handleStartDrag}
                              onNotify={onNotify}
                            />
                          );
                        })}
                      </ul>
                      <LoadMoreSentinel remaining={remaining} onMore={showMore} />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {openIndex >= 0 && (
            <MediaViewer
              items={viewable}
              index={openIndex}
              onIndex={(i) => setOpenId(viewable[i].id)}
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
