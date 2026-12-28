import '../styles/media-library.css';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react';
import { useMediaUrl } from '../hooks/useMediaUrl';
import { useWorkspaceMedia } from '../hooks/useWorkspaceMedia';
import { getBookSummaryFromNote, type BookNoteSummary } from '../lib/bookLibrary';
import { useFilePeek } from '../lib/filePeek';
import type { MediaDiagnosticItem } from '../lib/mediaDiagnostics';
import { downloadMediaSrc, formatFileSize } from '../lib/mediaStore';
import { fade, springsOn } from '../lib/motion/runtime';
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
import { BookCover } from './BookCover';
import { useContextMenu, useMenuButton, type MenuEntry } from './ContextMenu';
import { FileGlyph, fileTint } from './FileGlyph';
import { FilePeekView } from './FilePeekView';
import { FileContent, storedFile } from './FilePreview';
import {
  ArrowUpRightIcon,
  BookOpenIcon,
  DownloadIcon,
  EyeIcon,
  ListPreviewIcon,
  LockIcon,
  MaximizeIcon,
  MoreHorizontalIcon,
  PlayIcon,
  QuadrantIcon,
  RowsIcon,
  TrashIcon,
} from './Icons';
import {
  EmptyLibrary,
  LibraryFrame,
  MediaColumns,
  MediaRow,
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

interface FileProps {
  item: MediaDiagnosticItem;
  book: BookNoteSummary | null;
  readOnly: boolean;
  onOpen: () => void;
  onSelectNote: (id: string) => void;
  onOpenPage: LibraryScreenProps['onOpenPage'];
  onDelete?: LibraryScreenProps['onDeleteLibraryMedia'];
  onNotify?: (msg: string) => void;
}

/** What a file is called and what opening it does, the same in every view. */
function factsOf({ item, book, readOnly, onOpen, onSelectNote, onOpenPage, onDelete, onNotify }: FileProps) {
  const group = fileGroupOf(item);
  const first = item.referencedByNotes[0];
  const isBook = group === 'books' || Boolean(book);
  // A book opens in the reader; a protected file, on the page that asks for the PIN.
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

function FileRow(props: FileProps) {
  const { item, book, onOpenPage } = props;
  const { group, note, open, verb, title, entries } = factsOf(props);
  return (
    <MediaRow
      item={item}
      thumb={<FileThumb item={item} group={group} book={book} />}
      title={title}
      badge={fileBadgeOf(item)}
      verb={item.encrypted ? 'Abrir a página de' : verb}
      originLabel="Arquivos"
      opensNote={note}
      onOpen={open}
      entries={entries}
      onOpenPage={onOpenPage}
    />
  );
}

/** A file as a card with its own beginning on it. */
function FileTile(props: FileProps) {
  const { item, book } = props;
  const { group, note, open, verb, title, entries } = factsOf(props);
  const ref = useRef<HTMLLIElement>(null);
  const [frame, setFrame] = useState(false);
  const menu = useContextMenu();
  const menuButton = useMenuButton();
  const peek = useFilePeek(ref, item);
  const cover = book ? 'book' : peek ? peek.kind : group === 'video' && !item.encrypted ? 'video' : 'glyph';
  return (
    <li ref={ref} className="file-tile" style={fileTint(group)} onContextMenu={menu(entries)}>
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

/** Every attachment of the visible pages: books, PDFs, documents, sound and video. */
export function FilesScreen({
  notes,
  unlockedIds,
  readOnly,
  onSelectNote,
  onOpenPage,
  onAddFiles,
  onDeleteLibraryMedia,
  onNotify,
}: LibraryScreenProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { items, missingIds, error } = useWorkspaceMedia(notes, unlockedIds);
  const [query, setQuery] = useState('');
  const [type, setType] = useState<FileGroupId | null>(null);
  const [sort, setSort] = useKept<MediaSort>('pore.files.sort', SORTS, 'newest');
  const [openId, setOpenId] = useState<string | null>(null);
  const [kept, setView] = useKept<FilesView>('pore.files.view', VIEW_IDS, 'list');
  const roomy = useRoomFor(scrollRef, PANEL_ROOM);
  const view = kept === 'panel' && !roomy ? 'list' : kept;
  const views = useMemo(() => (roomy ? VIEWS : VIEWS.filter((option) => option.value !== 'panel')), [roomy]);
  const contentRef = useRef<HTMLDivElement>(null);

  const all = useMemo(() => (items ? listWorkspaceFiles(items) : null), [items]);
  const books = useMemo(() => {
    const byNote = new Map<string, BookNoteSummary>();
    for (const note of notes) {
      const info = getBookSummaryFromNote(note, unlockedIds);
      if (info) byNote.set(note.id, info);
    }
    return byNote;
  }, [notes, unlockedIds]);
  const kinds = useMemo(
    () =>
      FILE_GROUP_ORDER.map((id) => {
        const own = (all ?? []).filter((item) => fileGroupOf(item) === id);
        return { id, count: own.length, bytes: own.reduce((sum, item) => sum + Math.max(0, item.size || 0), 0) };
      }).filter((kind) => kind.count > 0),
    [all],
  );
  const active = kinds.some((kind) => kind.id === type) ? type : null;
  const visible = useMemo(
    () => sortMedia(filterMedia(all ?? [], query).filter((item) => !active || fileGroupOf(item) === active), sort),
    [all, query, active, sort],
  );
  const viewable = useMemo(
    () =>
      visible.filter(
        (item) =>
          !item.encrypted &&
          fileGroupOf(item) !== 'books' &&
          !item.referencedByNotes.some((ref) => books.has(ref.id)),
      ),
    [books, visible],
  );
  const openIndex = openId ? viewable.findIndex((item) => item.id === openId) : -1;
  const total = kinds.reduce((sum, kind) => sum + kind.bytes, 0);
  const propsOf = useCallback(
    (item: MediaDiagnosticItem): FileProps => {
      const owner = item.referencedByNotes.find((ref) => books.has(ref.id));
      return {
        item,
        book: owner ? books.get(owner.id) ?? null : null,
        readOnly,
        onOpen: () => setOpenId(item.id),
        onSelectNote,
        onOpenPage,
        onDelete: onDeleteLibraryMedia,
        onNotify,
      };
    },
    [books, onDeleteLibraryMedia, onNotify, onOpenPage, onSelectNote, readOnly],
  );

  return (
    <LibraryFrame
      title="Arquivos"
      summary={
        !all
          ? 'Lendo arquivos…'
          : all.length === 0
            ? 'Seus arquivos e anexos do sistema'
            : `${plural(all.length, 'arquivo', 'arquivos')} · ${formatFileSize(total)}`
      }
      query={query}
      onQuery={setQuery}
      searchLabel="Buscar por nome ou origem"
      searchHint="Buscar arquivo…"
      view={view}
      views={views}
      onView={(next) => {
        if (next === view) return;
        if (contentRef.current && springsOn()) fade(contentRef.current, 0, 1, 220);
        setView(next);
      }}
      fixed={view === 'panel' && visible.length > 0}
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
      dropHint="Os arquivos ficam salvos na sua biblioteca; livros vão para a estante."
      readOnly={readOnly}
      onAddFiles={onAddFiles}
      scrollRef={scrollRef}
    >
      {(openPicker) => (
        <>
          <MissingMediaBanner missingIds={missingIds} />
          {all && kinds.length > 1 && (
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
                    className={active && active !== kind.id ? 'is-dim' : undefined}
                    style={{ ...fileTint(kind.id), flexGrow: Math.max(kind.bytes, total * 0.004) }}
                    title={`${FILE_GROUP_LABELS[kind.id]}: ${formatFileSize(kind.bytes)}`}
                  />
                ))}
              </div>
              <div className="media-chips" role="group" aria-label="Filtrar por tipo">
                <button
                  type="button"
                  className={`media-chip${active ? '' : ' is-active'}`}
                  aria-pressed={!active}
                  onClick={() => setType(null)}
                >
                  <span className="media-chip-label">Todos</span>
                  <span className="media-chip-count">{all.length}</span>
                </button>
                {kinds.map((kind) => (
                  <button
                    key={kind.id}
                    type="button"
                    className={`media-chip${active === kind.id ? ' is-active' : ''}`}
                    style={fileTint(kind.id)}
                    aria-pressed={active === kind.id}
                    onClick={() => setType(active === kind.id ? null : kind.id)}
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
          ) : !all ? null : all.length === 0 ? (
            <EmptyLibrary
              art="blank-page"
              title="Nenhum arquivo ainda"
              hint="Adicione arquivos direto aqui ou anexe em qualquer página: livros, PDFs, planilhas, slides, áudios, vídeos e código."
              action={readOnly ? undefined : 'Adicionar arquivos'}
              onAction={readOnly ? undefined : openPicker}
            />
          ) : visible.length === 0 ? (
            <EmptyLibrary
              title="Nada com essa busca"
              hint={
                active
                  ? `Só foram procurados arquivos do tipo ${FILE_GROUP_LABELS[active]}.`
                  : 'Tente outra parte do nome ou da origem.'
              }
              action="Limpar filtros"
              onAction={() => {
                setQuery('');
                setType(null);
              }}
            />
          ) : (
            <div ref={contentRef} className="media-content">
              {view === 'panel' ? (
                <FilesPanel files={visible} propsOf={propsOf} />
              ) : view === 'grid' ? (
                <ul className="files-grid">
                  {visible.map((item) => (
                    <FileTile key={item.id} {...propsOf(item)} />
                  ))}
                </ul>
              ) : (
                <div className="files-table">
                  <MediaColumns sort={sort} onSort={setSort} />
                  <ul className="files-list">
                    {visible.map((item) => (
                      <FileRow key={item.id} {...propsOf(item)} />
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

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
