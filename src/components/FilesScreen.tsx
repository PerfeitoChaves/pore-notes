import '../styles/media-library.css';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { useMediaUrl } from '../hooks/useMediaUrl';
import { useWorkspaceMedia } from '../hooks/useWorkspaceMedia';
import { getBookSummaryFromNote, type BookNoteSummary } from '../lib/bookLibrary';
import { extensionOf } from '../lib/fileKinds';
import { useFilePeek } from '../lib/filePeek';
import type { MediaDiagnosticItem } from '../lib/mediaDiagnostics';
import { parseMediaLibraryManifest } from '../lib/mediaLibrary';
import { downloadMediaSrc, formatFileSize } from '../lib/mediaStore';
import { fade, springsOn } from '../lib/motion/runtime';
import { getNotePageType } from '../lib/pageTypes';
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
  plural,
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
const EXPLORER_DND_MIME = 'application/x-pore-explorer';
const EXPANDED_STORAGE_KEY = 'pore.files.treeExpanded.v1';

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

interface FileProps {
  item: MediaDiagnosticItem;
  book: BookNoteSummary | null;
  readOnly: boolean;
  renaming: boolean;
  onStartRename?: () => void;
  onFinishRename?: (nextName: string | null) => void;
  onOpen: () => void;
  onSelectNote: (id: string) => void;
  onOpenPage: LibraryScreenProps['onOpenPage'];
  onDelete?: LibraryScreenProps['onDeleteLibraryMedia'];
  moveSubmenu?: MenuEntry | null;
  onDragStart?: (e: DragEvent<HTMLElement>) => void;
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
      style={bare ? undefined : ({ '--tree-depth': depth } as CSSProperties)}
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
  moveSubmenu,
  onNotify,
}: FileProps) {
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
    entries: (): (MenuEntry | false | null)[] => [
      { label: verb, icon: <EyeIcon size={14} />, onSelect: open },
      !note && pageEntries(item, onOpenPage),
      !readOnly && !item.encrypted && Boolean(onStartRename) && {
        label: 'Renomear',
        icon: <EditIcon size={14} />,
        onSelect: () => onStartRename?.(),
      },
      !readOnly && moveSubmenu ? moveSubmenu : false,
      downloadEntry(item, onNotify),
      deleteLibraryEntry(item, readOnly, onDelete),
    ],
  };
}

/** A frame of the video, or nothing until there is one. */
function VideoFrame({ item, onFrame }: { item: MediaDiagnosticItem; onFrame: () => void }) {
  const { url } = useMediaUrl(item.encrypted ? '' : item.src);
  return url ? (
    <video src={`${url}#t=0.5`} muted playsInline preload="metadata" tabIndex={-1} onLoadedData={onFrame} />
  ) : null;
}

function FileThumb({ item, group, book }: { item: MediaDiagnosticItem; group: FileGroupId; book: BookNoteSummary | null }) {
  const [frame, setFrame] = useState(false);
  if (book?.coverSrc) return <BookCover src={book.coverSrc} title={book.title} size="xs" />;
  return (
    <span className={`file-glyph${frame ? ' has-frame' : ''}`} style={fileTint(group)} aria-hidden="true">
      {group === 'video' && <VideoFrame item={item} onFrame={() => setFrame(true)} />}
      {frame ? <PlayIcon size={16} /> : <FileGlyph item={item} />}
    </span>
  );
}

/** File row preserving `.file-row` / `.file-row-open` strictly for media files. */
function FileRow(props: FileProps) {
  const { item, book, readOnly, renaming, onStartRename, onFinishRename, onOpenPage, onDragStart } = props;
  const { group, note, open, verb, title, entries } = factsOf(props);
  const menu = useContextMenu();
  const menuButton = useMenuButton();
  const [first, ...others] = item.referencedByNotes;
  return (
    <li
      className="file-row"
      draggable={!readOnly && !renaming && Boolean(onDragStart)}
      onDragStart={onDragStart}
      onContextMenu={menu(entries)}
      onKeyDown={(e) => {
        if (e.key === 'F2' && !readOnly && !item.encrypted && onStartRename) {
          e.preventDefault();
          onStartRename();
        }
      }}
    >
      <FileThumb item={item} group={group} book={book} />
      <span className="file-row-main">
        {renaming && onFinishRename ? (
          <InlineRenameInput
            initialValue={item.name}
            preserveExtension
            label="Renomear arquivo"
            onCommit={onFinishRename}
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
}

/** A file as a card with its own beginning on it. */
function FileTile(props: FileProps) {
  const { item, book, readOnly, renaming, onStartRename, onFinishRename, onDragStart } = props;
  const { group, note, open, verb, title, entries } = factsOf(props);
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
      draggable={!readOnly && !renaming && Boolean(onDragStart)}
      onDragStart={onDragStart}
      onContextMenu={menu(entries)}
      onKeyDown={(e) => {
        if (e.key === 'F2' && !readOnly && !item.encrypted && onStartRename) {
          e.preventDefault();
          onStartRename();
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
            {cover === 'video' && <VideoFrame item={item} onFrame={() => setFrame(true)} />}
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
          {renaming && onFinishRename ? (
            <InlineRenameInput
              initialValue={item.name}
              preserveExtension
              label="Renomear arquivo"
              onCommit={onFinishRename}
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
}

/** The latest value once it stays put, so going down a list does not open every file on the way. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [ms, value]);
  return settled;
}

/** The list at one side and the picked file open at the other. */
function FilesPanel({ files, propsOf }: { files: MediaDiagnosticItem[]; propsOf: (item: MediaDiagnosticItem) => FileProps }) {
  const listRef = useRef<HTMLDivElement>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const picked = files.find((item) => item.id === pickedId) ?? files[0];
  const shownId = useSettled(picked.id, 120);
  const shown = files.find((item) => item.id === shownId) ?? picked;

  const onKeyDown = (e: KeyboardEvent) => {
    const at = files.indexOf(picked);
    const to =
      e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowUp' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? files.length - 1 : -1;
    if (e.key === 'Enter') {
      e.preventDefault();
      factsOf(propsOf(picked)).open();
    }
    if (!files[to]) return;
    e.preventDefault();
    setPickedId(files[to].id);
    listRef.current?.querySelectorAll<HTMLElement>('[role="option"]')[to]?.focus();
  };

  return (
    <div className="files-panel">
      <div ref={listRef} className="files-panel-list" role="listbox" aria-label="Arquivos" onKeyDown={onKeyDown}>
        {files.map((item) => (
          <PanelOption
            key={item.id}
            {...propsOf(item)}
            picked={item === picked}
            onPick={() => setPickedId(item.id)}
          />
        ))}
      </div>
      <PanelPreview key={shown.id} {...propsOf(shown)} />
    </div>
  );
}

function PanelOption({ picked, onPick, ...props }: FileProps & { picked: boolean; onPick: () => void }) {
  const { item, book } = props;
  const { group, open, title, entries } = factsOf(props);
  const menu = useContextMenu();
  return (
    <button
      type="button"
      role="option"
      aria-selected={picked}
      tabIndex={picked ? 0 : -1}
      className="files-panel-option"
      data-no-press=""
      title={item.name}
      onClick={onPick}
      onDoubleClick={open}
      onContextMenu={menu(entries)}
    >
      <FileThumb item={item} group={group} book={book} />
      <span className="file-row-main">
        <span className="files-panel-name">{title}</span>
        <span className="file-row-meta">
          {item.encrypted && <LockIcon size={12} />}
          {fileBadgeOf(item)} · {formatFileSize(item.size)}
        </span>
      </span>
    </button>
  );
}

function PanelPreview(props: FileProps) {
  const { item, book, readOnly, onOpenPage, onDelete, onNotify } = props;
  const { group, note, open, title } = factsOf(props);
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
        ) : (
          <FileContent file={storedFile(item)} onNotify={onNotify} />
        )}
      </div>
    </section>
  );
}

/** Whether the screen is wide enough for two columns, whatever is open beside it. */
function useRoomFor(ref: RefObject<HTMLElement | null>, width: number): boolean {
  const [fits, setFits] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setFits(el.clientWidth >= width);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, width]);
  return fits;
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
  const contentRef = useRef<HTMLDivElement>(null);
  const { items, missingIds, error } = useWorkspaceMedia(notes, unlockedIds);
  const [query, setQuery] = useState('');
  const [type, setType] = useState<FileGroupId | null>(null);
  const [sort, setSort] = useKept<MediaSort>('pore.files.sort', SORTS, 'newest');
  const [openId, setOpenId] = useState<string | null>(null);
  const [kept, setView] = useKept<FilesView>('pore.files.view', VIEW_IDS, 'list');
  const roomy = useRoomFor(scrollRef, PANEL_ROOM);
  const view = kept === 'panel' && !roomy ? 'list' : kept;
  const views = useMemo(() => (roomy ? VIEWS : VIEWS.filter((option) => option.value !== 'panel')), [roomy]);

  const [location, setLocation] = useState<ExplorerLocation>({ kind: 'all' });
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => loadExpandedIds());
  const [mobileTreeOpen, setMobileTreeOpen] = useState(false);
  const [createFolderDraft, setCreateFolderDraft] = useState<CreateFolderDraft | null>(null);
  const [renameDraft, setRenameDraft] = useState<RenameDraft | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);

  const menu = useContextMenu();
  const menuButton = useMenuButton();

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

  // Resolve effective folder for a note (inheriting from parent page if missing).
  const folderOfNote = useCallback(
    (note: Note): string | null => {
      let cur: Note | undefined = note;
      const seen = new Set<string>();
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        if (cur.folderId && validFolderIds.has(cur.folderId)) return cur.folderId;
        cur = cur.parentId ? noteById.get(cur.parentId) : undefined;
      }
      return null;
    },
    [noteById, validFolderIds],
  );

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

  const folderOfMedia = useCallback(
    (item: MediaDiagnosticItem): string | null => {
      const explicit = manifest.folders[item.id];
      if (explicit && validFolderIds.has(explicit)) return explicit;
      const ref = item.referencedByNotes[0];
      if (ref) {
        const ownerNote = noteById.get(ref.id);
        if (ownerNote) return folderOfNote(ownerNote);
      }
      return null;
    },
    [folderOfNote, manifest.folders, noteById, validFolderIds],
  );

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
      const fid = folderOfNote(note);
      const list = map.get(fid) ?? [];
      list.push(note);
      map.set(fid, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => b.updatedAt - a.updatedAt);
    }
    return map;
  }, [folderOfNote, workspaceNotes]);

  const filesByFolder = useMemo(() => {
    const map = new Map<string | null, MediaDiagnosticItem[]>();
    for (const item of all ?? []) {
      const fid = folderOfMedia(item);
      const list = map.get(fid) ?? [];
      list.push(item);
      map.set(fid, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
    }
    return map;
  }, [all, folderOfMedia]);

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

  const kinds = useMemo(
    () =>
      FILE_GROUP_ORDER.map((id) => {
        const own = (all ?? []).filter((item) => fileGroupOf(item) === id);
        return { id, count: own.length, bytes: own.reduce((sum, item) => sum + Math.max(0, item.size || 0), 0) };
      }).filter((kind) => kind.count > 0),
    [all],
  );
  const activeType = kinds.some((kind) => kind.id === type) ? type : null;
  const totalBytes = kinds.reduce((sum, kind) => sum + kind.bytes, 0);

  // Scoped items for the right-hand explorer pane.
  const scopeFolders = useMemo(() => {
    const q = query.trim();
    const list =
      location.kind === 'folder'
        ? foldersByParent.get(location.id) ?? []
        : foldersByParent.get(null) ?? [];
    if (!q) return list;
    return list.filter((f) => matchesSearch(f.name, q));
  }, [foldersByParent, location, query]);

  const scopeNotes = useMemo(() => {
    if (location.kind === 'all') return [];
    const base =
      location.kind === 'notes'
        ? workspaceNotes
        : location.kind === 'root'
          ? notesByFolder.get(null) ?? []
          : notesByFolder.get(location.id) ?? [];
    const q = query.trim();
    const filtered = q ? base.filter((n) => matchesSearch(n.title || 'Sem título', q)) : base;
    const copy = [...filtered];
    if (sort === 'name') {
      return copy.sort((a, b) => (a.title || 'Sem título').localeCompare(b.title || 'Sem título', 'pt-BR', { sensitivity: 'base' }));
    }
    if (sort === 'oldest') return copy.sort((a, b) => a.updatedAt - b.updatedAt);
    return copy.sort((a, b) => b.updatedAt - a.updatedAt);
  }, [location, notesByFolder, query, sort, workspaceNotes]);

  const visibleFiles = useMemo(() => {
    if (location.kind === 'notes') return [];
    const base =
      location.kind === 'all'
        ? all ?? []
        : location.kind === 'root'
          ? filesByFolder.get(null) ?? []
          : filesByFolder.get(location.id) ?? [];
    return sortMedia(
      filterMedia(base, query).filter((item) => !activeType || fileGroupOf(item) === activeType),
      sort,
    );
  }, [activeType, all, filesByFolder, location, query, sort]);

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
        const note = noteById.get(item.id);
        if (!note) return false;
        return folderOfNote(note) !== targetFolderId;
      }
      if (!onMoveMediaToFolder) return false;
      const media = all?.find((m) => m.id === item.id);
      if (!media) return false;
      return folderOfMedia(media) !== targetFolderId;
    },
    [all, folderById, folderOfMedia, folderOfNote, folders, noteById, onMoveFolder, onMoveMediaToFolder, onMoveNote, readOnly, validFolderIds],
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

  const startDrag = useCallback(
    (item: DragItem) => (e: DragEvent<HTMLElement>) => {
      if (readOnly) return;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData(EXPLORER_DND_MIME, JSON.stringify(item));
    },
    [readOnly],
  );

  const dropHandlers = useCallback(
    (targetKey: string, targetFolderId: string | null) => ({
      onDragOver: (e: DragEvent<HTMLElement>) => {
        if (readOnly || !hasExplorerDrag(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (dragOverTarget !== targetKey) setDragOverTarget(targetKey);
      },
      onDragLeave: (e: DragEvent<HTMLElement>) => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) {
          setDragOverTarget((cur) => (cur === targetKey ? null : cur));
        }
      },
      onDrop: (e: DragEvent<HTMLElement>) => {
        if (!hasExplorerDrag(e)) return;
        e.preventDefault();
        e.stopPropagation();
        setDragOverTarget(null);
        const dragged = readDragItem(e);
        if (dragged) performMove(dragged, targetFolderId);
      },
    }),
    [dragOverTarget, performMove, readOnly],
  );

  const buildMoveSubmenu = useCallback(
    (item: DragItem): MenuEntry | null => {
      if (readOnly) return null;
      const canMove =
        item.kind === 'folder'
          ? Boolean(onMoveFolder)
          : item.kind === 'note'
            ? Boolean(onMoveNote)
            : Boolean(onMoveMediaToFolder);
      if (!canMove) return null;
      const excluded = new Set<string>(item.kind === 'folder' ? getFolderDescendantIds(folders, item.id) : []);
      const entries: MenuEntry[] = [
        {
          label: 'Sem pasta (Raiz)',
          icon: <FolderIcon size={14} />,
          onSelect: () => performMove(item, null),
        },
        ...flatFolders
          .filter(({ folder }) => !excluded.has(folder.id))
          .map(({ folder, depth }) => ({
            label: `${'  '.repeat(depth)}${folder.name}`,
            icon: <FolderIcon size={14} />,
            onSelect: () => performMove(item, folder.id),
          })),
      ];
      return {
        label: 'Mover para pasta…',
        icon: <FolderOpenIcon size={14} />,
        submenu: entries,
      };
    },
    [flatFolders, folders, onMoveFolder, onMoveMediaToFolder, onMoveNote, performMove, readOnly],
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

  const handleCreateNoteAction = useCallback(
    (folderId: string | null) => {
      if (!onCreateNoteInFolder) return;
      const created = onCreateNoteInFolder(folderId);
      if (folderId) {
        ensureExpanded(folderId);
      } else if (location.kind === 'all') {
        setLocation({ kind: 'root' });
      }
      if (created && created.id) {
        setRenameDraft({ kind: 'note', id: created.id, scope: 'main' });
      }
    },
    [ensureExpanded, location.kind, onCreateNoteInFolder],
  );

  const folderEntries = useCallback(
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
          setCreateFolderDraft({ parentId: folder.id, scope });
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
      buildMoveSubmenu({ kind: 'folder', id: folder.id }),
      !readOnly && Boolean(onDeleteFolder) && {
        label: 'Excluir pasta',
        icon: <TrashIcon size={14} />,
        danger: true,
        onSelect: () => onDeleteFolder?.(folder.id),
      },
    ],
    [buildMoveSubmenu, ensureExpanded, handleCreateNoteAction, onCreateFolder, onCreateNoteInFolder, onDeleteFolder, onRenameFolder, readOnly],
  );

  const noteEntries = useCallback(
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
        buildMoveSubmenu({ kind: 'note', id: note.id }),
        !readOnly && Boolean(onDeleteNote) && {
          label: 'Excluir',
          icon: <TrashIcon size={14} />,
          danger: true,
          onSelect: () => onDeleteNote?.(note.id),
        },
      ];
    },
    [buildMoveSubmenu, onDeleteNote, onRenameNote, onSelectNote, readOnly, unlockedIds],
  );

  const propsOf = useCallback(
    (item: MediaDiagnosticItem): FileProps => {
      const owner = item.referencedByNotes.find((ref) => books.has(ref.id));
      const isRenaming = renameDraft?.kind === 'file' && renameDraft.id === item.id && renameDraft.scope === 'main';
      return {
        item,
        book: owner ? books.get(owner.id) ?? null : null,
        readOnly,
        renaming: isRenaming,
        onStartRename: onRenameMedia && !item.encrypted ? () => setRenameDraft({ kind: 'file', id: item.id, scope: 'main' }) : undefined,
        onFinishRename: (next) => {
          setRenameDraft(null);
          if (next && next !== item.name) void onRenameMedia?.(item, next);
        },
        onOpen: () => setOpenId(item.id),
        onSelectNote,
        onOpenPage,
        onDelete: onDeleteLibraryMedia,
        moveSubmenu: buildMoveSubmenu({ kind: 'file', id: item.id }),
        onDragStart: onMoveMediaToFolder ? startDrag({ kind: 'file', id: item.id }) : undefined,
        onNotify,
      };
    },
    [books, buildMoveSubmenu, onDeleteLibraryMedia, onMoveMediaToFolder, onNotify, onOpenPage, onRenameMedia, onSelectNote, readOnly, renameDraft, startDrag],
  );

  const renderTreeFolder = (folder: WorkspaceFolder, depth: number): ReactNode => {
    const isExpanded = expandedIds.has(folder.id);
    const isSelected = location.kind === 'folder' && location.id === folder.id;
    const isRenaming = renameDraft?.kind === 'folder' && renameDraft.id === folder.id && renameDraft.scope === 'tree';
    const childrenFolders = foldersByParent.get(folder.id) ?? [];
    const childNotes = notesByFolder.get(folder.id) ?? [];
    const childFiles = filesByFolder.get(folder.id) ?? [];
    const hasChildren = childrenFolders.length > 0 || childNotes.length > 0 || childFiles.length > 0;
    const count = folderItemCounts.get(folder.id) ?? 0;
    const dropKey = `tree:${folder.id}`;

    return (
      <li
        key={folder.id}
        role="treeitem"
        aria-expanded={isExpanded}
        aria-selected={isSelected}
        className="files-tree-branch"
      >
        <div
          className={`files-tree-row${isSelected ? ' is-active' : ''}${dragOverTarget === dropKey ? ' is-drop-target' : ''}`}
          style={{ '--tree-depth': depth } as CSSProperties}
          draggable={!readOnly && !isRenaming && Boolean(onMoveFolder)}
          onDragStart={startDrag({ kind: 'folder', id: folder.id })}
          onContextMenu={menu(() => folderEntries(folder, 'tree'))}
          onKeyDown={(e) => {
            if (e.key === 'F2' && !readOnly && onRenameFolder) {
              e.preventDefault();
              setRenameDraft({ kind: 'folder', id: folder.id, scope: 'tree' });
            }
          }}
          {...dropHandlers(dropKey, folder.id)}
        >
          <button
            type="button"
            className={`files-tree-chevron${isExpanded ? ' is-open' : ''}${hasChildren ? '' : ' is-empty'}`}
            aria-label={isExpanded ? `Recolher ${folder.name}` : `Expandir ${folder.name}`}
            tabIndex={hasChildren ? 0 : -1}
            onClick={(e) => {
              e.stopPropagation();
              toggleExpand(folder.id);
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
                setRenameDraft(null);
                if (next && next !== folder.name) onRenameFolder?.(folder.id, next);
              }}
            />
          ) : (
            <button
              type="button"
              className="files-tree-label"
              onClick={() => {
                setLocation({ kind: 'folder', id: folder.id });
                setMobileTreeOpen(false);
              }}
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
            onClick={menuButton(() => folderEntries(folder, 'tree'))}
          >
            <MoreHorizontalIcon size={12} />
          </button>
        </div>

        {(isExpanded || (createFolderDraft?.scope === 'tree' && createFolderDraft.parentId === folder.id)) && (
          <ul className="files-tree-children" role="group">
            {createFolderDraft?.scope === 'tree' && createFolderDraft.parentId === folder.id && (
              <li>
                <InlineFolderDraft
                  placeholder="Nome da subpasta"
                  depth={depth + 1}
                  onSubmit={(name) => handleCreateFolderSubmit(name, folder.id)}
                  onCancel={() => setCreateFolderDraft(null)}
                />
              </li>
            )}
            {childrenFolders.map((sub) => renderTreeFolder(sub, depth + 1))}
            {childNotes.map((note) => {
              const title = note.lock?.hideTitle && !unlockedIds.has(note.id) ? 'Página privada' : note.title.trim() || 'Sem título';
              const isRenamingNote = renameDraft?.kind === 'note' && renameDraft.id === note.id && renameDraft.scope === 'tree';
              return (
                <li key={note.id} role="treeitem" aria-selected={false}>
                  <div
                    className="files-tree-row files-tree-row--leaf"
                    style={{ '--tree-depth': depth + 1 } as CSSProperties}
                    draggable={!readOnly && !isRenamingNote && Boolean(onMoveNote)}
                    onDragStart={startDrag({ kind: 'note', id: note.id })}
                    onContextMenu={menu(() => noteEntries(note, 'tree'))}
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
                          setRenameDraft(null);
                          if (next && next !== title) onRenameNote?.(note.id, next);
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
                      onClick={menuButton(() => noteEntries(note, 'tree'))}
                    >
                      <MoreHorizontalIcon size={12} />
                    </button>
                  </div>
                </li>
              );
            })}
            {childFiles.map((file) => {
              const isRenamingFile = renameDraft?.kind === 'file' && renameDraft.id === file.id && renameDraft.scope === 'tree';
              const fileProps = propsOf(file);
              const { open, entries } = factsOf(fileProps);
              return (
                <li key={file.id} role="treeitem" aria-selected={false}>
                  <div
                    className="files-tree-row files-tree-row--leaf"
                    style={{ '--tree-depth': depth + 1 } as CSSProperties}
                    draggable={!readOnly && !isRenamingFile && Boolean(onMoveMediaToFolder)}
                    onDragStart={startDrag({ kind: 'file', id: file.id })}
                    onContextMenu={menu(() => [
                      ...entries().filter((entry) => !entry || !('label' in entry) || entry.label !== 'Renomear'),
                      !readOnly && !file.encrypted && Boolean(onRenameMedia) && {
                        label: 'Renomear',
                        icon: <EditIcon size={14} />,
                        onSelect: () => setRenameDraft({ kind: 'file', id: file.id, scope: 'tree' }),
                      },
                    ])}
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
                          setRenameDraft(null);
                          if (next && next !== file.name) void onRenameMedia?.(file, next);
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
          </ul>
        )}
      </li>
    );
  };

  const renderExplorerFolderRow = (folder: WorkspaceFolder) => {
    const isRenaming = renameDraft?.kind === 'folder' && renameDraft.id === folder.id && renameDraft.scope === 'main';
    const count = folderItemCounts.get(folder.id) ?? 0;
    const dropKey = `row:${folder.id}`;
    return (
      <li
        key={`folder-${folder.id}`}
        className={`explorer-row explorer-row--folder${dragOverTarget === dropKey ? ' is-drop-target' : ''}`}
        draggable={!readOnly && !isRenaming && Boolean(onMoveFolder)}
        onDragStart={startDrag({ kind: 'folder', id: folder.id })}
        onContextMenu={menu(() => folderEntries(folder, 'main'))}
        onKeyDown={(e) => {
          if (e.key === 'F2' && !readOnly && onRenameFolder) {
            e.preventDefault();
            setRenameDraft({ kind: 'folder', id: folder.id, scope: 'main' });
          }
        }}
        {...dropHandlers(dropKey, folder.id)}
      >
        <span className="explorer-glyph explorer-glyph--folder" aria-hidden="true">
          {folder.icon ? <NoteIcon value={folder.icon} size={20} /> : <FolderIcon size={20} />}
        </span>
        <span className="explorer-row-main">
          {isRenaming ? (
            <InlineRenameInput
              initialValue={folder.name}
              label="Renomear pasta"
              onCommit={(next) => {
                setRenameDraft(null);
                if (next && next !== folder.name) onRenameFolder?.(folder.id, next);
              }}
            />
          ) : (
            <button
              type="button"
              className="explorer-row-open"
              onClick={() => {
                ensureExpanded(folder.id);
                setLocation({ kind: 'folder', id: folder.id });
              }}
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
          onClick={menuButton(() => folderEntries(folder, 'main'))}
        >
          <MoreHorizontalIcon size={16} />
        </button>
      </li>
    );
  };

  const renderExplorerNoteRow = (note: Note) => {
    const title = note.lock?.hideTitle && !unlockedIds.has(note.id) ? 'Página privada' : note.title.trim() || 'Sem título';
    const isRenaming = renameDraft?.kind === 'note' && renameDraft.id === note.id && renameDraft.scope === 'main';
    const folderId = folderOfNote(note);
    const folderLabel = folderId ? folderById.get(folderId)?.name ?? 'Pasta' : 'Sem pasta';
    return (
      <li
        key={`note-${note.id}`}
        className="explorer-row explorer-row--note"
        draggable={!readOnly && !isRenaming && Boolean(onMoveNote)}
        onDragStart={startDrag({ kind: 'note', id: note.id })}
        onContextMenu={menu(() => noteEntries(note, 'main'))}
        onKeyDown={(e) => {
          if (e.key === 'F2' && !readOnly && onRenameNote) {
            e.preventDefault();
            setRenameDraft({ kind: 'note', id: note.id, scope: 'main' });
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
              onCommit={(next) => {
                setRenameDraft(null);
                if (next && next !== title) onRenameNote?.(note.id, next);
              }}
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
              onClick={() => {
                ensureExpanded(folderId);
                setLocation({ kind: 'folder', id: folderId });
              }}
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
          onClick={menuButton(() => noteEntries(note, 'main'))}
        >
          <MoreHorizontalIcon size={16} />
        </button>
      </li>
    );
  };

  const renderExplorerFolderTile = (folder: WorkspaceFolder) => {
    const isRenaming = renameDraft?.kind === 'folder' && renameDraft.id === folder.id && renameDraft.scope === 'main';
    const count = folderItemCounts.get(folder.id) ?? 0;
    const dropKey = `tile:${folder.id}`;
    return (
      <li
        key={`folder-tile-${folder.id}`}
        className={`explorer-tile explorer-tile--folder${dragOverTarget === dropKey ? ' is-drop-target' : ''}`}
        draggable={!readOnly && !isRenaming && Boolean(onMoveFolder)}
        onDragStart={startDrag({ kind: 'folder', id: folder.id })}
        onContextMenu={menu(() => folderEntries(folder, 'main'))}
        {...dropHandlers(dropKey, folder.id)}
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
                onCommit={(next) => {
                  setRenameDraft(null);
                  if (next && next !== folder.name) onRenameFolder?.(folder.id, next);
                }}
              />
            ) : (
              <button
                type="button"
                className="explorer-row-open"
                onClick={() => {
                  ensureExpanded(folder.id);
                  setLocation({ kind: 'folder', id: folder.id });
                }}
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
            onClick={menuButton(() => folderEntries(folder, 'main'))}
          >
            <MoreHorizontalIcon size={16} />
          </button>
        </div>
      </li>
    );
  };

  const renderExplorerNoteTile = (note: Note) => {
    const title = note.lock?.hideTitle && !unlockedIds.has(note.id) ? 'Página privada' : note.title.trim() || 'Sem título';
    const isRenaming = renameDraft?.kind === 'note' && renameDraft.id === note.id && renameDraft.scope === 'main';
    return (
      <li
        key={`note-tile-${note.id}`}
        className="explorer-tile explorer-tile--note"
        draggable={!readOnly && !isRenaming && Boolean(onMoveNote)}
        onDragStart={startDrag({ kind: 'note', id: note.id })}
        onContextMenu={menu(() => noteEntries(note, 'main'))}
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
                onCommit={(next) => {
                  setRenameDraft(null);
                  if (next && next !== title) onRenameNote?.(note.id, next);
                }}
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
            onClick={menuButton(() => noteEntries(note, 'main'))}
          >
            <MoreHorizontalIcon size={16} />
          </button>
        </div>
      </li>
    );
  };

  const rootFolders = foldersByParent.get(null) ?? [];
  const rootLooseCount = (notesByFolder.get(null)?.length ?? 0) + (filesByFolder.get(null)?.length ?? 0);
  const hasAnyItemsHere = scopeFolders.length > 0 || scopeNotes.length > 0 || visibleFiles.length > 0;
  const showMainCreateDraft = createFolderDraft?.scope === 'main' && createFolderDraft.parentId === activeFolderId;
  const isFiltered = Boolean(query.trim() || activeType);
  const summaryText = !all
    ? 'Lendo arquivos…'
    : `${plural(all.length, 'arquivo', 'arquivos')} · ${plural(workspaceNotes.length, 'nota', 'notas')}${totalBytes > 0 ? ` · ${formatFileSize(totalBytes)}` : ''}`;

  return (
    <LibraryFrame
      title="Arquivos"
      summary={summaryText}
      query={query}
      onQuery={setQuery}
      searchLabel="Buscar por nome ou origem"
      searchHint="Buscar arquivo ou nota…"
      view={view}
      views={views}
      onView={(next) => {
        if (next === view) return;
        if (contentRef.current && springsOn()) fade(contentRef.current, 0, 1, 220);
        setView(next);
      }}
      fixed={view === 'panel' && visibleFiles.length > 0}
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

          <div className={`files-explorer${mobileTreeOpen ? ' is-tree-open' : ''}`}>
            <aside className="files-tree-pane" aria-label="Árvore de pastas e arquivos">
              <div className="files-tree-section">
                <div className="files-tree-heading">Acesso rápido</div>
                <button
                  type="button"
                  className={`files-tree-quick${location.kind === 'all' ? ' is-active' : ''}`}
                  onClick={() => {
                    setLocation({ kind: 'all' });
                    setMobileTreeOpen(false);
                  }}
                >
                  <RowsIcon size={14} />
                  <span>Todos os arquivos</span>
                  {all && <span className="files-tree-count">{all.length}</span>}
                </button>
                <button
                  type="button"
                  className={`files-tree-quick${location.kind === 'notes' ? ' is-active' : ''}`}
                  onClick={() => {
                    setLocation({ kind: 'notes' });
                    setMobileTreeOpen(false);
                  }}
                >
                  <PageTypeIcon type="note" size={14} />
                  <span>Todas as notas</span>
                  <span className="files-tree-count">{workspaceNotes.length}</span>
                </button>
                <button
                  type="button"
                  className={`files-tree-quick${location.kind === 'root' ? ' is-active' : ''}${dragOverTarget === 'tree:root' ? ' is-drop-target' : ''}`}
                  onClick={() => {
                    setLocation({ kind: 'root' });
                    setMobileTreeOpen(false);
                  }}
                  {...dropHandlers('tree:root', null)}
                >
                  <FolderIcon size={14} />
                  <span>Sem pasta</span>
                  <span className="files-tree-count">{rootLooseCount}</span>
                </button>
              </div>

              <div className="files-tree-section">
                <div className="files-tree-heading">
                  <span>Pastas</span>
                  {!readOnly && onCreateFolder && (
                    <button
                      type="button"
                      className="side-icon-btn files-tree-add"
                      title="Nova pasta"
                      aria-label="Nova pasta na árvore"
                      onClick={() => setCreateFolderDraft({ parentId: null, scope: 'tree' })}
                    >
                      <PlusIcon size={14} />
                    </button>
                  )}
                </div>

                <ul className="files-tree" role="tree" aria-label="Pastas e conteúdo">
                  {createFolderDraft?.scope === 'tree' && createFolderDraft.parentId === null && (
                    <li>
                      <InlineFolderDraft
                        placeholder="Nome da pasta"
                        depth={0}
                        onSubmit={(name) => handleCreateFolderSubmit(name, null)}
                        onCancel={() => setCreateFolderDraft(null)}
                      />
                    </li>
                  )}
                  {rootFolders.length === 0 && !(createFolderDraft?.scope === 'tree' && createFolderDraft.parentId === null) ? (
                    <li className="files-tree-empty">Nenhuma pasta ainda</li>
                  ) : (
                    rootFolders.map((folder) => renderTreeFolder(folder, 0))
                  )}
                </ul>
              </div>
            </aside>

            <div className="files-explorer-main">
              <div className="files-explorer-bar">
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
                    {...dropHandlers('crumb:root', null)}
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
                          {...dropHandlers(dropKey, crumb.id)}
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
                        onClick={() => setCreateFolderDraft({ parentId: activeFolderId, scope: 'main' })}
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

              {location.kind === 'all' && all && kinds.length > 1 && (
                <div className="files-space">
                  <div
                    className="files-space-bar"
                    role="img"
                    aria-label={`Espaço usado: ${kinds
                      .map((kind) => `${FILE_GROUP_LABELS[kind.id]} ${formatFileSize(kind.bytes)}`)
                      .join(', ')}`}
                  >
                    {kinds.map((kind) => (
                      <span
                        key={kind.id}
                        className={activeType && activeType !== kind.id ? 'is-dim' : undefined}
                        style={{ ...fileTint(kind.id), flexGrow: Math.max(kind.bytes, totalBytes * 0.004) }}
                        title={`${FILE_GROUP_LABELS[kind.id]}: ${formatFileSize(kind.bytes)}`}
                      />
                    ))}
                  </div>
                  <div className="media-chips" role="group" aria-label="Filtrar por tipo">
                    <button
                      type="button"
                      className={`media-chip${activeType ? '' : ' is-active'}`}
                      aria-pressed={!activeType}
                      onClick={() => setType(null)}
                    >
                      <span className="media-chip-label">Todos</span>
                      <span className="media-chip-count">{all.length}</span>
                    </button>
                    {kinds.map((kind) => (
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
                <div ref={contentRef} className="media-content">
                  {view === 'panel' && visibleFiles.length > 0 ? (
                    <FilesPanel files={visibleFiles} propsOf={propsOf} />
                  ) : view === 'grid' ? (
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
                                onCancel={() => setCreateFolderDraft(null)}
                              />
                            </span>
                          </div>
                        </li>
                      )}
                      {scopeFolders.map(renderExplorerFolderTile)}
                      {scopeNotes.map(renderExplorerNoteTile)}
                      {visibleFiles.map((item) => (
                        <FileTile key={item.id} {...propsOf(item)} />
                      ))}
                    </ul>
                  ) : (
                    <div className="files-table">
                      <MediaColumns sort={sort} onSort={setSort} />
                      <ul className="files-list">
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
                                onCancel={() => setCreateFolderDraft(null)}
                              />
                            </span>
                          </li>
                        )}
                        {scopeFolders.map(renderExplorerFolderRow)}
                        {scopeNotes.map(renderExplorerNoteRow)}
                        {visibleFiles.map((item) => (
                          <FileRow key={item.id} {...propsOf(item)} />
                        ))}
                      </ul>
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
