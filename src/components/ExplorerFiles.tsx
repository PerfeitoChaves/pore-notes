import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { useMediaUrl } from '../hooks/useMediaUrl';
import type { BookNoteSummary } from '../lib/bookLibrary';
import type { ItemRef } from '../lib/explorer';
import { useFilePeek } from '../lib/filePeek';
import type { MediaDiagnosticItem } from '../lib/mediaDiagnostics';
import { downloadMediaSrc, formatFileSize } from '../lib/mediaStore';
import { watchNear } from '../lib/onDemand';
import { fileBadgeOf, fileGroupOf, mediaDayLabel, type FileGroupId } from '../lib/sidePanel';
import { BookCover } from './BookCover';
import { useContextMenu, useMenuButton } from './ContextMenu';
import {
  InlineRenameInput,
  pickable,
  type ExplorerMenu,
  type PickHandlers,
  type PickState,
} from './ExplorerParts';
import { FileGlyph, fileTint } from './FileGlyph';
import { FilePeekView } from './FilePeekView';
import { FileContent, storedFile } from './FilePreview';
import {
  ArrowUpRightIcon,
  BookOpenIcon,
  DownloadIcon,
  LockIcon,
  MaximizeIcon,
  MoreHorizontalIcon,
  PlayIcon,
  TrashIcon,
} from './Icons';
import type { LibraryScreenProps } from './MediaLibraryParts';

/** The files of the Arquivos screen: as lines, as cards and beside a preview. */

const LIST_BATCH = 48;

/** What a file is, and the page that opens in its place when it belongs to one. */
export function fileFacts(item: MediaDiagnosticItem, book: BookNoteSummary | null) {
  const group = fileGroupOf(item);
  const first = item.referencedByNotes[0];
  const isBook = group === 'books' || Boolean(book);
  const note = first && (isBook || item.encrypted) ? first.id : undefined;
  return {
    group,
    note,
    verb: isBook ? 'Ler' : note ? 'Abrir a página' : group === 'audio' || group === 'video' ? 'Tocar' : 'Ver',
    title: book?.title && isBook ? book.title : item.name,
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

export interface FileActions {
  canRename: boolean;
  onOpenFile: (item: MediaDiagnosticItem) => void;
  onStartRename: (item: ItemRef) => void;
  onFinishRename: (item: ItemRef, current: string, next: string | null) => void;
  onOpenPage: LibraryScreenProps['onOpenPage'];
  getEntries: (item: MediaDiagnosticItem) => ExplorerMenu;
}

interface FileItemProps extends FileActions, PickState, PickHandlers {
  item: MediaDiagnosticItem;
  book: BookNoteSummary | null;
  renaming: boolean;
}

function FileName({
  item,
  book,
  renaming,
  onOpenFile,
  onFinishRename,
}: Pick<FileItemProps, 'item' | 'book' | 'renaming' | 'onOpenFile' | 'onFinishRename'>) {
  const { note, verb, title } = fileFacts(item, book);
  if (renaming) {
    return (
      <InlineRenameInput
        initialValue={item.name}
        preserveExtension
        label="Renomear arquivo"
        onCommit={(next) => onFinishRename({ kind: 'file', id: item.id }, item.name, next)}
      />
    );
  }
  return (
    <button
      type="button"
      className="file-row-open"
      data-no-press=""
      data-opens={note && `note:${note}`}
      title={item.name}
      aria-label={`${item.encrypted ? 'Abrir a página de' : verb} ${title}`}
      onClick={() => onOpenFile(item)}
    >
      {title}
    </button>
  );
}

/** What a line and a card of a file have in common. */
function useFileItem(props: FileItemProps) {
  const { item, book, renaming, canRename, onStartRename, getEntries } = props;
  const ref: ItemRef = { kind: 'file', id: item.id };
  const { group, title } = fileFacts(item, book);
  const menu = useContextMenu();
  const menuButton = useMenuButton();
  const pick = pickable(ref, title, props, renaming);
  return {
    group,
    pick,
    shared: {
      ...pick.props,
      onContextMenu: menu(() => getEntries(item)),
      onKeyDown: (e: KeyboardEvent) => {
        if (e.key !== 'F2' || !canRename || item.encrypted) return;
        e.preventDefault();
        onStartRename(ref);
      },
    },
    more: (
      <button
        type="button"
        className="side-icon-btn file-row-more"
        aria-haspopup="menu"
        aria-label={`Opções de ${title}`}
        onClick={menuButton(() => getEntries(item))}
      >
        <MoreHorizontalIcon size={16} />
      </button>
    ),
  };
}

/** A file as a line of the list. */
export const FileRow = memo(function FileRow(props: FileItemProps) {
  const { item, book, onOpenPage } = props;
  const { group, pick, shared, more } = useFileItem(props);
  const [first, ...others] = item.referencedByNotes;
  return (
    <li className={`file-row${pick.className}`} {...shared}>
      {pick.box}
      <FileThumb item={item} group={group} book={book} />
      <span className="file-row-main">
        <FileName {...props} />
        {item.encrypted && <LockIcon size={12} className="explorer-row-lock" />}
        <span className="file-row-meta">
          {fileBadgeOf(item)} · {formatFileSize(item.size)} · {first ? first.title : mediaDayLabel(item.createdAt)}
        </span>
        {first && (
          <span className="file-row-page">
            <button type="button" data-no-press="" title={`Ir para “${first.title}”`} onClick={() => onOpenPage(first.id, item.src)}>
              {first.title}
            </button>
            {others.length > 0 && <span title={others.map((ref) => ref.title).join(', ')}>+{others.length}</span>}
          </span>
        )}
      </span>
      <span className="file-row-date">{mediaDayLabel(item.createdAt)}</span>
      <span className="file-row-type">{fileBadgeOf(item)}</span>
      <span className="file-row-size">{formatFileSize(item.size)}</span>
      {more}
    </li>
  );
});

/** A file as a card with its own beginning on it. */
export const FileTile = memo(function FileTile(props: FileItemProps) {
  const { item, book } = props;
  const { group, pick, shared, more } = useFileItem(props);
  const ref = useRef<HTMLLIElement>(null);
  const [frame, setFrame] = useState(false);
  const peek = useFilePeek(ref, item);
  const cover = book ? 'book' : peek ? peek.kind : group === 'video' && !item.encrypted ? 'video' : 'glyph';
  return (
    <li ref={ref} className={`file-tile${pick.className}`} style={fileTint(group)} {...shared}>
      {pick.box}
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
          <FileName {...props} />
          <span className="file-tile-meta">
            {fileBadgeOf(item)} · {formatFileSize(item.size)}
          </span>
        </span>
        {more}
      </div>
    </li>
  );
});

/** Draws a long list a piece at a time, from the top again when what is listed changes. */
export function useProgressiveLimit(total: number, resetKey: string) {
  const [state, setState] = useState({ key: resetKey, limit: LIST_BATCH });
  const limit = Math.min(state.key === resetKey ? state.limit : LIST_BATCH, total);
  const grow = useCallback(
    (by: number) => setState((cur) => ({ key: resetKey, limit: (cur.key === resetKey ? cur.limit : LIST_BATCH) + by })),
    [resetKey],
  );
  const showMore = useCallback(() => grow(LIST_BATCH), [grow]);
  const showAll = useCallback(() => grow(total), [grow, total]);
  return { limit, remaining: total - limit, showMore, showAll };
}

/** What scrolls around this element: the window of the explorer, or on phones the screen. */
export function scrollerOf(el: Element): Element | null {
  for (let up = el.parentElement; up; up = up.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(up).overflowY)) return up;
  }
  return null;
}

export function LoadMoreSentinel({ remaining, onMore }: { remaining: number; onMore: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || remaining <= 0 || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onMore();
      },
      { root: scrollerOf(el), rootMargin: '400px' },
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

interface FilesPanelProps extends FileActions, PickHandlers {
  files: MediaDiagnosticItem[];
  bookOf: (item: MediaDiagnosticItem) => BookNoteSummary | null;
  resetKey: string;
  readOnly: boolean;
  renamingId: string | null;
  cut: ReadonlySet<string>;
  onDelete?: LibraryScreenProps['onDeleteLibraryMedia'];
  onNotify?: (msg: string) => void;
}

/** The list at one side and the picked file open at the other. */
export function FilesPanel(props: FilesPanelProps) {
  const { files, bookOf, resetKey, readOnly, renamingId, cut, onOpenFile, onOpenPage, onDelete, onNotify } = props;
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

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const at = files.indexOf(picked);
    if (e.key === 'Enter') {
      e.preventDefault();
      onOpenFile(picked);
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

  return (
    <div className="files-panel">
      <div ref={listRef} className="files-panel-list" role="listbox" aria-label="Arquivos" onKeyDown={onKeyDown}>
        {shownFiles.map((item) => (
          <PanelOption
            key={item.id}
            item={item}
            book={bookOf(item)}
            open={item.id === picked.id}
            renaming={item.id === renamingId}
            isCut={cut.has(`file:${item.id}`)}
            movable={props.movable}
            onShow={setPickedId}
            onOpenFile={onOpenFile}
            onFinishRename={props.onFinishRename}
            getEntries={props.getEntries}
            onStartDrag={props.onStartDrag}
            onEndDrag={props.onEndDrag}
          />
        ))}
        <LoadMoreSentinel remaining={remaining} onMore={showMore} />
      </div>
      <PanelPreview
        item={picked}
        book={bookOf(picked)}
        ready={shownId === picked.id}
        readOnly={readOnly}
        onOpenFile={onOpenFile}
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
  open,
  renaming,
  isCut,
  movable,
  onShow,
  onOpenFile,
  onFinishRename,
  getEntries,
  onStartDrag,
  onEndDrag,
}: {
  item: MediaDiagnosticItem;
  book: BookNoteSummary | null;
  open: boolean;
  renaming: boolean;
  isCut: boolean;
  onShow: (id: string) => void;
} & Pick<FileActions, 'onOpenFile' | 'onFinishRename' | 'getEntries'> &
  Pick<PickHandlers, 'movable' | 'onStartDrag' | 'onEndDrag'>) {
  const ref: ItemRef = { kind: 'file', id: item.id };
  const { group, title } = fileFacts(item, book);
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
      <div className="files-panel-option" role="option" aria-selected={open}>
        {look}
        <span className="file-row-main">
          <InlineRenameInput
            initialValue={item.name}
            preserveExtension
            label="Renomear arquivo"
            onCommit={(next) => onFinishRename(ref, item.name, next)}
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
      aria-selected={open}
      tabIndex={open ? 0 : -1}
      className={`files-panel-option${isCut ? ' is-cut' : ''}`}
      data-no-press=""
      title={item.name}
      draggable={movable}
      onDragStart={(e) => onStartDrag(ref, e)}
      onDragEnd={onEndDrag}
      onClick={() => onShow(item.id)}
      onDoubleClick={() => onOpenFile(item)}
      onContextMenu={menu(() => getEntries(item))}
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
  onOpenPage,
  onDelete,
  onNotify,
}: {
  item: MediaDiagnosticItem;
  book: BookNoteSummary | null;
  ready: boolean;
} & Pick<FilesPanelProps, 'readOnly' | 'onOpenFile' | 'onOpenPage' | 'onDelete' | 'onNotify'>) {
  const { group, note, title } = fileFacts(item, book);
  const open = () => onOpenFile(item);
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
